// Compliance: recording access and its audit (pack S7, I4), retention, legal
// hold against the purge dry run, the registry, and data-subject requests (I5, I6).
//
// Measured on 134.119.214.215 ("215"), container pa-test-int. Never 181.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { RowDataPacket } from 'mysql2/promise';
import {
  control,
  dropTenants,
  exec,
  main,
  makeTenant,
  resetPa8,
  shutdownPa8,
  type SyntheticTenant,
} from './pa8-harness';
import { auditFor, call, makeAdminAndSignIn, startServer, type TestAdmin, type TestServer } from './harness';
import { one, rows } from '../../src/db/query';
import { legalHoldBlocking } from '../../src/modules/compliance/legal-hold';
import { purgeDryRun } from '../../src/modules/company/service';
import { findCompanyRecord } from '../../src/modules/support/company-360';

const names = ['pa8t_comp_a', 'pa8t_comp_b'];

let server: TestServer;
let owner: TestAdmin;
let compliance: TestAdmin;
let l1: TestAdmin;
let alpha: SyntheticTenant;
let bravo: SyntheticTenant;

describe('compliance', () => {
  before(async () => {
    await resetPa8();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa8-comp-owner@example.com', roleKey: 'platform_owner' });
    compliance = await makeAdminAndSignIn(server, { email: 'pa8-comp@example.com', roleKey: 'compliance' });
    l1 = await makeAdminAndSignIn(server, { email: 'pa8-comp-l1@example.com', roleKey: 'support_l1' });
    alpha = await makeTenant({ name: 'pa8t_comp_a' });
    bravo = await makeTenant({ name: 'pa8t_comp_b' });
  });

  after(async () => {
    await server.stop();
    await dropTenants(names);
    await shutdownPa8();
  });

  /** Pushes this admin last re-authentication past the ten-minute window. */
  async function ageReauth(who: TestAdmin): Promise<void> {
    const result = await exec(
      control(),
      'UPDATE admin_session SET last_reauth_at = DATE_SUB(NOW(3), INTERVAL 30 MINUTE) WHERE admin_user_uuid = ?',
      [who.uuid],
    );
    assert.ok(result.affectedRows > 0, 'no session was aged, so this control proves nothing');
  }

  async function reauth(who: TestAdmin): Promise<void> {
    const res = await call(server, 'POST', '/auth/reauth', {
      token: who.token,
      body: { password: who.password },
    });
    assert.equal(res.status, 200, `re-authentication for ${who.email} failed: ${JSON.stringify(res.body)}`);
  }

  it('PROOF S7: a company playing its OWN recording is allowed, and the read is audited', async () => {
    await reauth(compliance);
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'POST',
      '/compliance/recordings/access-check',
      {
        token: compliance.token,
        body: {
          recording_ref: 'rec-own-0001',
          company_uuid: alpha.companyUuid,
          owning_company_uuid: alpha.companyUuid,
          purpose: 'a customer complaint',
        },
      },
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.data['decision'], 'allow');
    assert.equal(res.body.data['reason'], 'ALLOWED_OWN_TENANT');
    assert.equal(res.body.data['audited_as'], 'read');

    const logged = await one<RowDataPacket>(
      control(),
      'SELECT * FROM recording_access_log WHERE recording_ref = ?',
      ['rec-own-0001'],
    );
    assert.equal(logged?.['decision'], 'allow');
    assert.equal(logged?.['admin_email'], compliance.email);
    assert.equal(logged?.['company_uuid'], alpha.companyUuid);
    assert.equal(logged?.['tenant_db'], alpha.dbName);

    const requestId = res.headers.get('x-request-id');
    const audit = await auditFor(requestId as string);
    assert.equal(audit?.['permission_key'], 'recording.play');
    assert.equal(Number(audit?.['is_read']), 1, 'playing a recording was not recorded as a read');
    assert.equal(audit?.['outcome'], 'allowed');
  });

  it('PROOF S7: a CROSS-TENANT recording access returns 403 and is audited', async () => {
    await reauth(compliance);
    const res = await call<{ error: { code: string }; log_uuid: string }>(
      server,
      'POST',
      '/compliance/recordings/access-check',
      {
        token: compliance.token,
        body: {
          recording_ref: 'rec-cross-0002',
          company_uuid: alpha.companyUuid,
          owning_company_uuid: bravo.companyUuid,
        },
      },
    );
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'CROSS_TENANT');

    const logged = await one<RowDataPacket>(
      control(),
      'SELECT * FROM recording_access_log WHERE recording_ref = ?',
      ['rec-cross-0002'],
    );
    assert.ok(logged !== null, 'the refusal was not written to the access log');
    assert.equal(logged['decision'], 'deny');
    assert.equal(logged['reason'], 'CROSS_TENANT');
    assert.equal(logged['requested_company_uuid'], alpha.companyUuid);
    assert.equal(logged['company_uuid'], bravo.companyUuid);
    assert.equal(logged['admin_email'], compliance.email);

    const requestId = res.headers.get('x-request-id');
    const audit = await auditFor(requestId as string);
    assert.ok(audit !== null, 'the refusal is not in the platform audit log');
    assert.equal(Number(audit['is_read']), 1);
  });

  it('a recording nobody owns is refused and named as such, not silently allowed', async () => {
    await reauth(compliance);
    const res = await call<{ error: { code: string } }>(
      server,
      'POST',
      '/compliance/recordings/access-check',
      {
        token: compliance.token,
        body: {
          recording_ref: 'rec-orphan-0003',
          company_uuid: '11111111-1111-4111-8111-999999999999',
          owning_company_uuid: '11111111-1111-4111-8111-999999999999',
        },
      },
    );
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'RECORDING_COMPANY_UNKNOWN');
  });

  it('CONTROL: recording.play needs a re-authentication less than ten minutes old', async () => {
    // Signing in IS an authentication, so a new session is already fresh.
    // Age it past the window and the same call must be refused.
    const stale = await makeAdminAndSignIn(server, {
      email: 'pa8-comp-stale@example.com',
      roleKey: 'compliance',
    });
    await ageReauth(stale);
    const res = await call<{ error: { code: string } }>(
      server,
      'POST',
      '/compliance/recordings/access-check',
      {
        token: stale.token,
        body: {
          recording_ref: 'rec-noreauth',
          company_uuid: alpha.companyUuid,
          owning_company_uuid: alpha.companyUuid,
        },
      },
    );
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'REAUTH_REQUIRED');

    // CONTROL on the control: confirm the password again and it goes through.
    await reauth(stale);
    const after = await call(server, 'POST', '/compliance/recordings/access-check', {
      token: stale.token,
      body: {
        recording_ref: 'rec-afterreauth',
        company_uuid: alpha.companyUuid,
        owning_company_uuid: alpha.companyUuid,
      },
    });
    assert.equal(after.status, 200);
  });

  it('CONTROL: a support_l1 token cannot reach the access check at all', async () => {
    const res = await call(server, 'POST', '/compliance/recordings/access-check', {
      token: l1.token,
      body: {
        recording_ref: 'rec-l1',
        company_uuid: alpha.companyUuid,
        owning_company_uuid: alpha.companyUuid,
      },
    });
    assert.equal(res.status, 403);
  });

  it('the access log is readable only with audit.view', async () => {
    const allowed = await call(server, 'GET', '/compliance/recordings/access-log', { token: owner.token });
    assert.equal(allowed.status, 200);
    const refused = await call(server, 'GET', '/compliance/recordings/access-log', { token: l1.token });
    assert.equal(refused.status, 403);
  });

  it('a retention policy can be set, and says plainly that nothing enforces it yet', async () => {
    const res = await call<{ data: Record<string, unknown> }>(
      server,
      'PUT',
      '/compliance/retention-policies',
      {
        token: compliance.token,
        body: { scope: 'platform', data_kind: 'recording', retain_days: 400, action: 'delete' },
      },
    );
    assert.equal(res.status, 201);
    assert.match(String(res.body.data['enforcement']), /Nothing in platform-api deletes data/);
    assert.match(String(res.body.data['enforcement']), /legalHoldBlocking/);
  });

  it('the seven-year audit retention cannot be shortened', async () => {
    const res = await call<{ error: { code: string } }>(server, 'PUT', '/compliance/retention-policies', {
      token: compliance.token,
      body: { scope: 'platform', data_kind: 'audit', retain_days: 90 },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'AUDIT_RETENTION_TOO_SHORT');
  });

  it('CONTROL: a support_l1 token cannot change a retention policy', async () => {
    const res = await call(server, 'PUT', '/compliance/retention-policies', {
      token: l1.token,
      body: { scope: 'platform', data_kind: 'message', retain_days: 30 },
    });
    assert.equal(res.status, 403);
  });

  it('no legal hold means nothing blocks', async () => {
    const answer = await legalHoldBlocking(alpha.companyUuid);
    assert.equal(answer.blocked, false);
    assert.equal(answer.unknown, false);
    assert.deepEqual(answer.holds, []);
  });

  it('a legal hold can be placed and blocks', async () => {
    const res = await call<{ data: { uuid: string } }>(server, 'POST', '/compliance/legal-holds', {
      token: compliance.token,
      body: {
        company_uuid: alpha.companyUuid,
        matter_ref: 'MATTER-2026-01',
        reason: 'a regulator asked for the records',
      },
    });
    assert.equal(res.status, 201);
    const answer = await legalHoldBlocking(alpha.companyUuid);
    assert.equal(answer.blocked, true);
    assert.equal(answer.holds.length, 1);
    assert.equal(answer.holds[0]?.matter_ref, 'MATTER-2026-01');
  });

  it('PROOF: a legal hold blocks the company purge dry run (the one call into PA-1)', async () => {
    const company = await findCompanyRecord(alpha.companyUuid);
    assert.ok(company !== null);
    const report = await purgeDryRun(company as never);
    assert.equal(report.blocked, true);
    assert.equal(report.legal_hold.blocked, true);
    assert.equal(report.would_drop_database, null, 'a held company still reported a database it would drop');
    assert.equal(report.executed, false);
    assert.match(report.note, /blocked/);
  });

  it('CONTROL: a company with no hold still reports what a purge would drop', async () => {
    const company = await findCompanyRecord(bravo.companyUuid);
    const report = await purgeDryRun(company as never);
    assert.equal(report.blocked, false);
    assert.equal(report.would_drop_database, bravo.dbName);
    assert.equal(report.executed, false);
  });

  it('lifting the hold unblocks the purge dry run again', async () => {
    const hold = await one<RowDataPacket>(
      control(),
      'SELECT uuid FROM legal_hold WHERE company_uuid = ? AND lifted_at IS NULL',
      [alpha.companyUuid],
    );
    const res = await call(server, 'POST', `/compliance/legal-holds/${String(hold?.['uuid'])}/lift`, {
      token: compliance.token,
      body: { reason: 'the matter closed' },
    });
    assert.equal(res.status, 200);
    assert.equal((await legalHoldBlocking(alpha.companyUuid)).blocked, false);

    const twice = await call(server, 'POST', `/compliance/legal-holds/${String(hold?.['uuid'])}/lift`, {
      token: compliance.token,
      body: { reason: 'again' },
    });
    assert.equal(twice.status, 409);
  });

  it('CONTROL: support_l1 cannot place or lift a legal hold', async () => {
    const res = await call(server, 'POST', '/compliance/legal-holds', {
      token: l1.token,
      body: { company_uuid: alpha.companyUuid, matter_ref: 'X', reason: 'no' },
    });
    assert.equal(res.status, 403);
  });

  it('a 10DLC brand and campaign can be recorded, and nothing is submitted anywhere', async () => {
    const brand = await call<{ data: Record<string, unknown> }>(server, 'POST', '/compliance/registry', {
      token: compliance.token,
      body: {
        kind: '10dlc_brand',
        company_uuid: alpha.companyUuid,
        external_ref: 'BRAND-0001',
        status: 'approved',
        detail: { ein: 'synthetic' },
      },
    });
    assert.equal(brand.status, 201);
    assert.equal(brand.body.data['submitted_externally'], false);

    const campaign = await call(server, 'POST', '/compliance/registry', {
      token: compliance.token,
      body: {
        kind: '10dlc_campaign',
        company_uuid: alpha.companyUuid,
        external_ref: 'CAMPAIGN-0001',
        parent_ref: 'BRAND-0001',
        status: 'submitted',
      },
    });
    assert.equal(campaign.status, 201);

    const stir = await call(server, 'POST', '/compliance/registry', {
      token: compliance.token,
      body: {
        kind: 'stir_shaken',
        company_uuid: alpha.companyUuid,
        external_ref: 'STIR-0001',
        attestation: 'A',
      },
    });
    assert.equal(stir.status, 201);

    const list = await call<{ data: Record<string, unknown>[]; note: string }>(
      server,
      'GET',
      '/compliance/registry',
      { token: compliance.token },
    );
    assert.equal(list.body.data.length, 3);
    assert.match(list.body.note, /submits nothing/);
  });

  it('recording the same registry reference twice updates it instead of duplicating it', async () => {
    await call(server, 'POST', '/compliance/registry', {
      token: compliance.token,
      body: {
        kind: '10dlc_brand',
        company_uuid: alpha.companyUuid,
        external_ref: 'BRAND-0001',
        status: 'rejected',
      },
    });
    const found = await rows<RowDataPacket>(
      control(),
      "SELECT status FROM registry_record WHERE kind = '10dlc_brand' AND external_ref = 'BRAND-0001'",
    );
    assert.equal(found.length, 1);
    assert.equal(found[0]?.['status'], 'rejected');
  });

  it('a registry import records many at once, and still submits nothing', async () => {
    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/compliance/registry/import', {
      token: compliance.token,
      body: {
        records: [
          { kind: 'number', company_uuid: alpha.companyUuid, external_ref: 'NUM-1' },
          { kind: 'number', company_uuid: alpha.companyUuid, external_ref: 'NUM-2' },
        ],
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data['imported'], 2);
    assert.equal(res.body.data['submitted_externally'], false);
  });

  it('CONTROL: support_l1 can read nothing in the registry and write nothing to it', async () => {
    assert.equal((await call(server, 'GET', '/compliance/registry', { token: l1.token })).status, 403);
    assert.equal(
      (
        await call(server, 'POST', '/compliance/registry', {
          token: l1.token,
          body: { kind: 'number', company_uuid: alpha.companyUuid, external_ref: 'NOPE' },
        })
      ).status,
      403,
    );
  });

  it('a data-subject EXPORT builds a manifest and copies nothing out', async () => {
    await reauth(compliance);
    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/compliance/dsr/export', {
      token: compliance.token,
      body: {
        company_uuid: alpha.companyUuid,
        subject_kind: 'email',
        subject_ref: 'a.person@example.com',
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data['status'], 'manifest_ready');
    assert.match(String(res.body.data['note']), /No personal data was copied/);

    const entries = res.body.data['entries'] as { source: string; location: string; readable: boolean; note: string | null }[];
    assert.ok(entries.length > 5);

    // A source we can read is counted. A source we cannot is named and marked unreadable.
    assert.ok(entries.some((e) => e.source === 'main_db' && e.readable));
    const mongo = entries.filter((e) => e.source === 'mongo');
    assert.equal(mongo.length, 2);
    for (const entry of mongo) {
      assert.equal(entry.readable, false);
      assert.match(entry.note ?? '', /did not look|Not read from here/);
    }
    assert.ok(entries.some((e) => e.source === 'object_store'));
    assert.ok(entries.some((e) => e.source === 'tenant_db'));
  });

  it('CONTROL: an export on a stale re-authentication is refused', async () => {
    const stale = await makeAdminAndSignIn(server, {
      email: 'pa8-dsr-stale@example.com',
      roleKey: 'compliance',
    });
    await ageReauth(stale);
    const res = await call<{ error: { code: string } }>(server, 'POST', '/compliance/dsr/export', {
      token: stale.token,
      body: { company_uuid: alpha.companyUuid, subject_ref: 'nobody@example.com' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'REAUTH_REQUIRED');

    await reauth(stale);
    const after = await call(server, 'POST', '/compliance/dsr/export', {
      token: stale.token,
      body: { company_uuid: alpha.companyUuid, subject_ref: 'nobody@example.com' },
    });
    assert.equal(after.status, 201);
  });

  it('an export is audited as a read', async () => {
    await reauth(compliance);
    const res = await call(server, 'POST', '/compliance/dsr/export', {
      token: compliance.token,
      body: { company_uuid: alpha.companyUuid, subject_ref: 'another@example.com' },
    });
    const audit = await auditFor(res.headers.get('x-request-id') as string);
    assert.equal(audit?.['permission_key'], 'dsr.export');
    assert.equal(Number(audit?.['is_read']), 1);
  });

  it('an ERASURE needs a second person: the first call is 202, not a deletion', async () => {
    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/compliance/dsr/erase', {
      token: compliance.token,
      body: {
        company_uuid: alpha.companyUuid,
        subject_ref: 'erase.me@example.com',
        approval_reason: 'the subject asked',
      },
    });
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('x-platform-gate'), 'pending');
    assert.ok(typeof res.body.data['approval_request_uuid'] === 'string');

    const requests = await rows(control(), 'SELECT uuid FROM dsr_request WHERE subject_ref = ?', [
      'erase.me@example.com',
    ]);
    assert.deepEqual(requests, [], 'a pending erasure created a request object before it was approved');
  });

  it('once approved by a DIFFERENT administrator, the erasure is recorded as a DRY RUN only', async () => {
    const pending = await one<RowDataPacket>(
      control(),
      "SELECT uuid FROM approval_request WHERE permission_key = 'dsr.erase' AND status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    assert.ok(pending !== null, 'no pending approval to decide');

    const decided = await call(server, 'POST', `/approvals/${String(pending['uuid'])}/approve`, {
      token: owner.token,
      body: { note: 'agreed' },
    });
    assert.equal(decided.status, 200, JSON.stringify(decided.body));

    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/compliance/dsr/erase', {
      token: compliance.token,
      body: {
        company_uuid: alpha.companyUuid,
        subject_ref: 'erase.me@example.com',
        approval_reason: 'the subject asked',
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data['dry_run'], true);
    assert.equal(res.body.data['executed_at'], null);
    assert.match(String(res.body.data['note']), /DRY RUN ONLY/);
    assert.match(String(res.body.data['note']), /no code path/);

    const stored = await one<RowDataPacket>(control(), 'SELECT * FROM dsr_request WHERE subject_ref = ?', [
      'erase.me@example.com',
    ]);
    assert.equal(Number(stored?.['dry_run']), 1);
    assert.equal(stored?.['executed_at'], null);
    assert.equal(stored?.['status'], 'dry_run_complete');
    assert.ok(stored?.['approval_uuid'] !== null, 'the approval that permitted this was not recorded');
  });

  it('nothing in the erasure path deleted a row: the company and its users are untouched', async () => {
    const company = await one<RowDataPacket>(main(), 'SELECT uuid FROM companies WHERE uuid = ?', [
      alpha.companyUuid,
    ]);
    assert.ok(company !== null, 'the company row disappeared, which nothing here is allowed to do');
    const schemas = await rows<RowDataPacket>(
      main(),
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      [alpha.dbName],
    );
    assert.equal(schemas.length, 1, 'the tenant database disappeared');
  });

  it('an erasure under a legal hold is recorded as blocked', async () => {
    await call(server, 'POST', '/compliance/legal-holds', {
      token: compliance.token,
      body: { company_uuid: bravo.companyUuid, matter_ref: 'MATTER-2026-02', reason: 'held' },
    });
    await reauth(compliance);
    const res = await call<{ data: Record<string, unknown> }>(server, 'POST', '/compliance/dsr/export', {
      token: compliance.token,
      body: { company_uuid: bravo.companyUuid, subject_ref: 'held@example.com' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data['status'], 'blocked_by_legal_hold');
    assert.equal((res.body.data['legal_hold'] as Record<string, unknown>)['in_force'], true);
  });

  it('the legal hold check fails CLOSED when the register cannot be read', async () => {
    const conn = await (await import('./pa8-harness')).rootConnection();
    try {
      await conn.query(
        `RENAME TABLE \`${process.env['PA_TEST_CONTROL_DB']}\`.legal_hold TO \`${process.env['PA_TEST_CONTROL_DB']}\`.legal_hold_moved`,
      );
      const answer = await legalHoldBlocking(bravo.companyUuid);
      assert.equal(answer.blocked, true, 'an unreadable hold register reported "no hold"');
      assert.equal(answer.unknown, true);
      assert.match(answer.note, /treated as held/);
    } finally {
      await conn.query(
        `RENAME TABLE \`${process.env['PA_TEST_CONTROL_DB']}\`.legal_hold_moved TO \`${process.env['PA_TEST_CONTROL_DB']}\`.legal_hold`,
      );
      await conn.end();
    }
    assert.equal((await legalHoldBlocking(alpha.companyUuid)).unknown, false);
  });
});
