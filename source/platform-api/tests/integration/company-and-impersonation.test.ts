import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  auditFor,
  call,
  control,
  createAdmin,
  createCompany,
  exec,
  main,
  makeAdminAndSignIn,
  one,
  resetDatabases,
  shutdown,
  signIn,
  startServer,
  type TestAdmin,
  type TestServer,
} from './harness';
import { expireImpersonations } from '../../src/modules/impersonation';
import { verifyTicket } from '../../src/modules/impersonation/ticket';
import { pa2VerifyTicket } from '../fixtures/pa2-verify-ticket';
import { decideAllowlist, loadAllowlist } from '../../src/services/ip-allowlist';

let server: TestServer;
let owner: TestAdmin;

describe('company service state (contract 3.5), host: 215', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'co-owner@example.test', roleKey: 'platform_owner' });
  });
  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('walks a customer through restrict, suspend, reactivate and cancel', async () => {
    const company = await createCompany({ name: 'State Walk', dbName: 'mcm_state_walk' });
    const steps: [string, string][] = [
      ['restrict', 'RESTRICTED'],
      ['suspend', 'SUSPENDED'],
      ['reactivate', 'ACTIVE'],
      ['cancel', 'CANCELLED'],
    ];
    for (const [action, expected] of steps) {
      const res = await call<{ data: { service_status: string } }>(
        server,
        'POST',
        `/companies/${company}/${action}`,
        { token: owner.token, body: { reason: `testing ${action}` } },
      );
      assert.equal(res.status, 200, `${action} failed`);
      assert.equal(res.body.data.service_status, expected);

      const row = await one<RowDataPacket & { service_status: string; service_status_reason: string }>(
        main(),
        'SELECT service_status, service_status_reason FROM companies WHERE uuid = ?',
        [company],
      );
      assert.equal(row?.service_status, expected, `${action} did not reach the database`);
      // Was: the reason is exactly what the caller typed. service_status is now
      // derived from the reasons held against a company, so the column names the
      // source as well as the reason, and ACTIVE means nothing is holding them.
      assert.equal(
        row?.service_status_reason,
        expected === 'ACTIVE' ? null : `manual: testing ${action}`,
        `${action} recorded the wrong reason`,
      );
    }
  });

  it('records the before and after state in the audit row', async () => {
    const company = await createCompany({ name: 'Audited Suspension' });
    const res = await call(server, 'POST', `/companies/${company}/suspend`, {
      token: owner.token,
      body: { reason: 'unpaid' },
    });
    const row = await auditFor(res.headers.get('x-request-id') as string);
    assert.ok(row);
    assert.equal(row['outcome'], 'allowed');
    assert.equal(row['company_uuid'], company);
    const changes = JSON.parse(String(row['changes'])) as { service_status: { from: string; to: string } };
    assert.equal(changes.service_status.to, 'SUSPENDED');
  });

  it('refuses support_l1 on a state change, and allows the owner (control)', async () => {
    const company = await createCompany({ name: 'Who May Suspend' });
    const l1 = await makeAdminAndSignIn(server, { email: 'co-l1@example.test', roleKey: 'support_l1' });
    assert.equal(
      (await call(server, 'POST', `/companies/${company}/suspend`, { token: l1.token, body: {} })).status,
      403,
    );
    assert.equal(
      (await call(server, 'POST', `/companies/${company}/suspend`, { token: owner.token, body: {} })).status,
      200,
    );
  });

  it('returns 404 for a customer that does not exist', async () => {
    const res = await call(server, 'POST', `/companies/${randomUUID()}/suspend`, {
      token: owner.token,
      body: {},
    });
    assert.equal(res.status, 404);
  });

  it('will not purge a customer that has not been cancelled', async () => {
    const company = await createCompany({ name: 'Still Trading' });
    const second = await createAdmin({ email: 'purge-approver@example.test', roleKey: 'platform_owner' });
    const pending = await call<{ data: { approval_request_uuid: string } }>(
      server,
      'POST',
      `/companies/${company}/purge-request`,
      { token: owner.token, body: { reason: 'customer asked', approval_reason: 'customer asked' } },
    );
    assert.equal(pending.status, 202);
    await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
      token: await signIn(server, second),
      body: {},
    });
    const res = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/companies/${company}/purge-request`,
      { token: owner.token, body: { reason: 'customer asked', approval_reason: 'customer asked' } },
    );
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'COMPANY_NOT_CANCELLED');
  });

  it('records an approved purge as a dry run that drops nothing', async () => {
    const company = await createCompany({ name: 'To Be Purged', dbName: 'mcm_never_dropped' });
    await call(server, 'POST', `/companies/${company}/cancel`, { token: owner.token, body: { reason: 'closed' } });

    const second = await createAdmin({ email: 'purge-approver-2@example.test', roleKey: 'platform_owner' });
    const pending = await call<{ data: { approval_request_uuid: string } }>(
      server,
      'POST',
      `/companies/${company}/purge-request`,
      { token: owner.token, body: { reason: 'closed and asked for deletion' } },
    );
    assert.equal(pending.status, 202, 'a purge must need a second approver');

    await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
      token: await signIn(server, second),
      body: { note: 'confirmed with the owner' },
    });

    const done = await call<{ data: { purge_job_uuid: string; dry_run: { executed: boolean; would_drop_database: string | null } } }>(
      server,
      'POST',
      `/companies/${company}/purge-request`,
      { token: owner.token, body: { reason: 'closed and asked for deletion' } },
    );
    assert.equal(done.status, 201);
    assert.equal(done.body.data.dry_run.executed, false);

    const job = await one<RowDataPacket & { status: string; executed_at: Date | null }>(
      control(),
      'SELECT status, executed_at FROM company_purge_job WHERE uuid = ?',
      [done.body.data.purge_job_uuid],
    );
    assert.equal(job?.status, 'dry_run_complete');
    assert.equal(job?.executed_at, null, 'a purge job must never record an execution in this lane');

    // Control: the customer and its row are still there afterwards.
    const still = await one(main(), 'SELECT uuid FROM companies WHERE uuid = ?', [company]);
    assert.ok(still, 'the dry run removed the customer');
  });
});

describe('governed impersonation, host: 215', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'imp-owner@example.test', roleKey: 'platform_owner' });
  });
  after(async () => {
    await server.stop();
    await shutdown();
  });

  async function start(reason = 'Customer cannot hear inbound calls'): Promise<{
    uuid: string;
    ticket: string;
    company: string;
    targetUser: string;
  }> {
    const company = await createCompany({ name: `Imp ${randomUUID().slice(0, 6)}` });
    const targetUser = randomUUID();
    const res = await call<{ data: { impersonation_session_uuid: string; ticket: string } }>(
      server,
      'POST',
      '/impersonation',
      { token: owner.token, body: { company_uuid: company, target_user_uuid: targetUser, reason } },
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return {
      uuid: res.body.data.impersonation_session_uuid,
      ticket: res.body.data.ticket,
      company,
      targetUser,
    };
  }

  it('demands a reason of real length', async () => {
    const company = await createCompany({ name: 'Needs A Reason' });
    const res = await call(server, 'POST', '/impersonation', {
      token: owner.token,
      body: { company_uuid: company, target_user_uuid: randomUUID(), reason: 'why' },
    });
    assert.equal(res.status, 400);
  });

  it('records the session with its reason, and audits the start', async () => {
    const started = await start('Billing dispute, ticket 4471');
    const row = await one<RowDataPacket & { reason: string; expires_at: Date; started_at: Date }>(
      control(),
      'SELECT * FROM impersonation_session WHERE uuid = ?',
      [started.uuid],
    );
    assert.ok(row);
    assert.equal(row.reason, 'Billing dispute, ticket 4471');
    const minutes = (row.expires_at.getTime() - row.started_at.getTime()) / 60000;
    assert.ok(minutes <= 30 && minutes > 0, `session runs for ${minutes} minutes`);

    // The audit row is written when the response finishes, so it can land a
    // moment after the call returns. Waiting for it is not weaker than asserting
    // it is already there: it still has to be there.
    let audited = 0;
    for (let attempt = 0; attempt < 40 && audited === 0; attempt += 1) {
      const row = await one<RowDataPacket & { c: number }>(
        control(),
        "SELECT COUNT(*) AS c FROM admin_action_audit WHERE permission_key = 'impersonate.start' AND outcome = 'allowed'",
      );
      audited = Number(row?.c ?? 0);
      if (audited === 0) await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(audited >= 1, 'the start of an impersonation was not audited as allowed');
  });

  it('never issues a session longer than thirty minutes, whatever is asked for', async () => {
    const company = await createCompany({ name: 'Greedy Request' });
    const res = await call(server, 'POST', '/impersonation', {
      token: owner.token,
      body: { company_uuid: company, target_user_uuid: randomUUID(), reason: 'Asking for a long one', minutes: 600 },
    });
    assert.equal(res.status, 400, 'the schema should refuse more than thirty minutes outright');
  });

  it('issues a ticket both verifiers accept', async () => {
    const started = await start();
    assert.doesNotThrow(() => verifyTicket(started.ticket));
    const pa2 = pa2VerifyTicket(started.ticket, process.env['ADMIN_JWT_SECRET'] as string);
    assert.equal(pa2.ok, true, JSON.stringify(pa2));
    assert.ok(pa2.ok);
    assert.equal(pa2.claims.sid, started.uuid);
    assert.equal(pa2.claims.companyUuid, started.company);
    assert.equal(pa2.claims.targetUserUuid, started.targetUser);
  });

  it('redeems a ticket exactly once', async () => {
    const started = await start();
    const first = await call<{ data: { company_uuid: string; target_user_uuid: string } }>(
      server,
      'POST',
      '/impersonation/redeem',
      { body: { ticket: started.ticket } },
    );
    assert.equal(first.status, 200);
    assert.equal(first.body.data.company_uuid, started.company);
    assert.equal(first.body.data.target_user_uuid, started.targetUser);

    const second = await call<{ error: { code: string } }>(server, 'POST', '/impersonation/redeem', {
      body: { ticket: started.ticket },
    });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'TICKET_ALREADY_USED_OR_CLOSED');
  });

  it('refuses a forged or edited ticket', async () => {
    const started = await start();
    const parts = started.ticket.split('.');
    const forged = `${parts[0]}.${parts[1]}.${'A'.repeat((parts[2] as string).length)}`;
    const res = await call<{ error: { code: string } }>(server, 'POST', '/impersonation/redeem', {
      body: { ticket: forged },
    });
    assert.equal(res.status, 401);
  });

  it('refuses a ticket for a session that has already been stopped', async () => {
    const started = await start();
    const stopped = await call(server, 'POST', `/impersonation/${started.uuid}/stop`, {
      token: owner.token,
      body: {},
    });
    assert.equal(stopped.status, 200);
    const res = await call(server, 'POST', '/impersonation/redeem', { body: { ticket: started.ticket } });
    assert.equal(res.status, 409);
  });

  it('audits the stop as well as the start', async () => {
    const started = await start();
    const res = await call(server, 'POST', `/impersonation/${started.uuid}/stop`, {
      token: owner.token,
      body: {},
    });
    const row = await auditFor(res.headers.get('x-request-id') as string);
    assert.ok(row);
    assert.equal(row['permission_key'], 'impersonate.stop');
    assert.equal(row['impersonation_uuid'], started.uuid);
    assert.equal(row['outcome'], 'allowed');
  });

  it('closes a session whose clock has run out', async () => {
    const started = await start();
    await exec(
      control(),
      'UPDATE impersonation_session SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE uuid = ?',
      [started.uuid],
    );
    const closed = await expireImpersonations();
    assert.ok(closed >= 1);
    const row = await one<RowDataPacket & { ended_at: Date | null; end_reason: string }>(
      control(),
      'SELECT ended_at, end_reason FROM impersonation_session WHERE uuid = ?',
      [started.uuid],
    );
    assert.ok(row?.ended_at);
    assert.equal(row?.end_reason, 'expired');
  });
});

describe('the staff IP allow list against the database, host: 215', () => {
  before(async () => {
    await resetDatabases();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'ip-owner@example.test', roleKey: 'platform_owner' });
  });
  after(async () => {
    await exec(control(), 'DELETE FROM admin_ip_allowlist');
    await server.stop();
    await shutdown();
  });

  it('allows everybody while the list is empty', async () => {
    assert.deepEqual(await loadAllowlist(), []);
    assert.equal((await call(server, 'GET', '/health')).status, 200);
  });

  it('refuses a first range that would lock the author out', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/security/ip-allowlist', {
      token: owner.token,
      body: { cidr: '198.51.100.0/24', label: 'Somewhere else' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'WOULD_LOCK_YOU_OUT');
    assert.deepEqual(await loadAllowlist(), [], 'the refused range was stored anyway');
  });

  it('adds a range and reports whether an address would pass', async () => {
    // Cover the caller first, exactly as the refusal above advises.
    assert.equal(
      (await call(server, 'POST', '/security/ip-allowlist', {
        token: owner.token,
        body: { cidr: '127.0.0.0/8', label: 'This host' },
      })).status,
      201,
    );
    const added = await call(server, 'POST', '/security/ip-allowlist', {
      token: owner.token,
      body: { cidr: '203.0.113.0/24', label: 'Office' },
    });
    assert.equal(added.status, 201);

    const inside = await call<{ data: { allowed: boolean } }>(server, 'POST', '/security/ip-allowlist/check', {
      token: owner.token,
      body: { ip: '203.0.113.9' },
    });
    assert.equal(inside.body.data.allowed, true);
    const outside = await call<{ data: { allowed: boolean } }>(server, 'POST', '/security/ip-allowlist/check', {
      token: owner.token,
      body: { ip: '198.51.100.9' },
    });
    assert.equal(outside.body.data.allowed, false);
  });

  it('shuts out an address outside the list, and the middleware refuses before the gate', async () => {
    const entries = await loadAllowlist();
    assert.equal(decideAllowlist('198.51.100.9', entries).allowed, false);
    // Control: this host is covered, so it still gets through.
    assert.equal((await call(server, 'GET', '/health')).status, 200);

    // Now drop the entry covering this host and the door shuts on us too.
    await exec(control(), "DELETE FROM admin_ip_allowlist WHERE cidr = '127.0.0.0/8'");
    const res = await call<{ error: { code: string } }>(server, 'GET', '/health');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'IP_NOT_ALLOWED');
  });

  it('lets everybody back in once the list is empty again', async () => {
    await exec(control(), 'DELETE FROM admin_ip_allowlist');
    assert.equal((await call(server, 'GET', '/health')).status, 200);
  });

  it('refuses a range that is not written as an address and a prefix', async () => {
    const res = await call<{ error: { code: string } }>(server, 'POST', '/security/ip-allowlist', {
      token: owner.token,
      body: { cidr: 'the office' },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'CIDR_NOT_VALID');
  });
});
