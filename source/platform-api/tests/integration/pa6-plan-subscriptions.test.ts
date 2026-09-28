// Plan versions, subscriptions, grandfathering and the W3.2 proof with its control.
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { control } from '../../src/db/pool';
import { exec as run } from '../../src/db/query';
import { LEGACY_SYNC_FLAG } from '../../src/modules/subscriptions/legacy-sync';
import {
  call,
  createCompany,
  main,
  makeAdminAndSignIn,
  resetWithPa6Fixtures,
  row1,
  seedPlan,
  seedRateCard,
  setCompanyPlan,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa6-harness';

let server: TestServer;
let owner: TestAdmin;
let approver: TestAdmin;
let planUuid: string;
let cardUuid: string;
let testCompany: string;
let otherCompany: string;
let v1Uuid: string;
let v2Uuid: string;

interface PlanVersionBody {
  data: {
    uuid: string;
    version_no: number;
    status: string;
    price_micros: number;
    price: string;
    immutable: boolean;
    entitlements: { code: string; value_numeric: number | null }[];
    rate_bindings: { service: string; rate_card_version_uuid: string | null; bound_to_a_version: boolean }[];
    subscriptions: number;
    grandfathering?: { subscriptions_left_where_they_were: number; note: string };
  };
}

/** Publishing a plan version is two-person, like a rate card. */
async function publishPlan(versionUuid: string, effectiveFrom?: string): Promise<PlanVersionBody['data']> {
  const body = effectiveFrom === undefined ? {} : { effective_from: effectiveFrom };
  const pending = await call<{ data: { approval_request_uuid: string } }>(
    server,
    'POST',
    `/plans/versions/${versionUuid}/publish`,
    { token: owner.token, body, headers: { 'x-approval-reason': 'New price list agreed' } },
  );
  assert.equal(pending.status, 202, 'publishing a plan must ask for a second person');
  const approved = await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
    token: approver.token,
    body: { note: 'Agreed at the pricing review' },
  });
  assert.equal(approved.status, 200);
  const done = await call<PlanVersionBody>(server, 'POST', `/plans/versions/${versionUuid}/publish`, {
    token: owner.token,
    body,
  });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return done.body.data;
}

describe('plan versions and subscriptions (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-plans@example.test', roleKey: 'platform_owner' });
    approver = await makeAdminAndSignIn(server, {
      email: 'pa6-plans-2@example.test',
      roleKey: 'platform_owner',
    });

    cardUuid = await seedRateCard({
      name: 'Call',
      service: 'CALL',
      rates: [{ dialprefix: '44', destination: 'United Kingdom', rate: '0.5670' }],
    });
    planUuid = await seedPlan({
      name: 'Test Growth',
      monthlyPrice: 18,
      freeCalls: 1000,
      licenses: 5,
      outboundCardUuid: cardUuid,
      features: { call_recording: 'yes' },
    });
    testCompany = await createCompany({ name: 'Unified Testing 345' });
    otherCompany = await createCompany({ name: 'Another Customer' });
    await setCompanyPlan(testCompany, planUuid);
    await setCompanyPlan(otherCompany, planUuid);
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('a plan with no version says so', async () => {
    const list = await call<{ data: { uuid: string; versions: number; versioned: boolean; legacy_monthly_price_micros: number }[] }>(
      server,
      'GET',
      '/plans',
      { token: owner.token },
    );
    assert.equal(list.status, 200);
    const plan = list.body.data.find((p) => p.uuid === planUuid);
    assert.ok(plan);
    assert.equal(plan.versions, 0);
    assert.equal(plan.versioned, false);
    assert.equal(plan.legacy_monthly_price_micros, 18_000_000);
  });

  it('the plan snapshot importer is a dry run by default', async () => {
    const dry = await call<{ data: { dry_run: boolean; plans_snapshotted: number; rows: { price_micros: number; entitlements: number }[] } }>(
      server,
      'POST',
      '/plans/snapshot',
      { token: owner.token, body: {} },
    );
    assert.equal(dry.status, 200);
    assert.equal(dry.body.data.dry_run, true);
    assert.equal(dry.body.data.plans_snapshotted, 1);
    assert.equal(dry.body.data.rows[0]?.price_micros, 18_000_000);
    assert.ok((dry.body.data.rows[0]?.entitlements ?? 0) > 0);
    const none = await row1(control(), 'SELECT * FROM plan_version LIMIT 1');
    assert.equal(none, null, 'a dry run must write nothing');
  });

  it('applying it makes version 1 of each plan, published', async () => {
    const applied = await call<{ data: { plans_snapshotted: number; rows: { version_uuid: string; status: string }[] } }>(
      server,
      'POST',
      '/plans/snapshot',
      { token: owner.token, body: { apply: true, effective_from: '2026-01-01T00:00:00.000Z' } },
    );
    assert.equal(applied.status, 201);
    assert.equal(applied.body.data.plans_snapshotted, 1);
    assert.equal(applied.body.data.rows[0]?.status, 'published');
    v1Uuid = applied.body.data.rows[0]?.version_uuid ?? '';
    assert.ok(v1Uuid.length > 0);

    const detail = await call<PlanVersionBody>(server, 'GET', `/plans/versions/${v1Uuid}`, {
      token: owner.token,
    });
    assert.equal(detail.body.data.price_micros, 18_000_000);
    assert.equal(detail.body.data.immutable, true);
    const codes = detail.body.data.entitlements.map((e) => e.code);
    assert.ok(codes.includes('free_calls'));
    assert.ok(codes.includes('licenses'));
    assert.ok(codes.includes('feature:call_recording'));
    const binding = detail.body.data.rate_bindings.find((b) => b.service === 'CALL_OUT');
    assert.ok(binding, 'the outbound rate card should be bound');
    assert.equal(binding.bound_to_a_version, false, 'that card has no published version, and the API says so');
  });

  it('a second run of the plan snapshot changes nothing', async () => {
    const again = await call<{ data: { plans_snapshotted: number; plans_already_done: number } }>(
      server,
      'POST',
      '/plans/snapshot',
      { token: owner.token, body: { apply: true } },
    );
    assert.equal(again.body.data.plans_snapshotted, 0);
    assert.equal(again.body.data.plans_already_done, 1);
  });

  it('the database refuses to change a published plan version or its entitlements', async () => {
    await assert.rejects(
      run(control(), 'UPDATE plan_version SET price_micros = 1 WHERE uuid = ?', [v1Uuid]),
      /immutable/,
    );
    await assert.rejects(
      run(control(), 'UPDATE plan_entitlement SET value_numeric = 1 WHERE plan_version_uuid = ?', [v1Uuid]),
      /immutable/,
    );
    await assert.rejects(
      run(control(), 'DELETE FROM plan_rate_binding WHERE plan_version_uuid = ?', [v1Uuid]),
      /immutable/,
    );
    await assert.rejects(run(control(), 'DELETE FROM plan_version WHERE uuid = ?', [v1Uuid]), /cannot be deleted/);
  });

  it('the subscription snapshot puts every live company on the version in force', async () => {
    const dry = await call<{ data: { dry_run: boolean; would_create: number; created: number } }>(
      server,
      'POST',
      '/subscriptions/snapshot',
      { token: owner.token, body: {} },
    );
    assert.equal(dry.body.data.dry_run, true);
    assert.equal(dry.body.data.would_create, 2);
    assert.equal(dry.body.data.created, 0);

    const applied = await call<{ data: { created: number; already_present: number } }>(
      server,
      'POST',
      '/subscriptions/snapshot',
      { token: owner.token, body: { apply: true } },
    );
    assert.equal(applied.status, 201);
    assert.equal(applied.body.data.created, 2);

    const again = await call<{ data: { created: number; already_present: number } }>(
      server,
      'POST',
      '/subscriptions/snapshot',
      { token: owner.token, body: { apply: true } },
    );
    assert.equal(again.body.data.created, 0);
    assert.equal(again.body.data.already_present, 2);

    const one = await call<{ data: { plan_version_uuid: string; legacy_in_step: boolean; seats: number } }>(
      server,
      'GET',
      `/subscriptions/company/${testCompany}`,
      { token: owner.token },
    );
    assert.equal(one.body.data.plan_version_uuid, v1Uuid);
    assert.equal(one.body.data.legacy_in_step, true);
  });

  // W3.2 PROOF. Put the disposable company on v1, publish v2 at a higher price:
  // its next bill still uses v1.
  it('W3.2 proof: publishing v2 at a higher price leaves the company on v1', async () => {
    const draft = await call<PlanVersionBody>(server, 'POST', `/plans/${planUuid}/versions`, {
      token: owner.token,
      body: {
        copy_from_version_uuid: v1Uuid,
        name: 'Test Growth v2',
        price: '25.00',
        note: 'Price rise',
      },
    });
    assert.equal(draft.status, 201);
    v2Uuid = draft.body.data.uuid;

    const published = await publishPlan(v2Uuid, '2026-08-01T00:00:00.000Z');
    assert.equal(published.price_micros, 25_000_000);
    assert.equal(published.status, 'published');
    assert.equal(published.subscriptions, 0, 'publishing moves nobody');
    assert.equal(published.grandfathering?.subscriptions_left_where_they_were, 2);
    assert.match(published.grandfathering?.note ?? '', /Publishing a version moves nobody/);

    const still = await call<{ data: { plan_version_uuid: string; price_micros: number; price: string } }>(
      server,
      'GET',
      `/subscriptions/company/${testCompany}`,
      { token: owner.token },
    );
    assert.equal(still.body.data.plan_version_uuid, v1Uuid, 'the company is still on version 1');
    assert.equal(still.body.data.price_micros, 18_000_000);
    assert.equal(still.body.data.price, '18.00', 'its next bill is still eighteen');
  });

  it('shows who a migration would move and what it would do to their bill, before moving anybody', async () => {
    const preview = await call<{
      data: {
        companies_affected: number;
        raises_price_for: number;
        total_monthly_bill_change_micros: number;
        requires_two_person: boolean;
        rows: { company_uuid: string; price_change: string; monthly_bill_change: string }[];
      };
    }>(server, 'POST', '/subscriptions/migrate/preview', {
      token: owner.token,
      body: { to_plan_version_uuid: v2Uuid, company_uuids: [testCompany] },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.data.companies_affected, 1);
    assert.equal(preview.body.data.raises_price_for, 1);
    assert.equal(preview.body.data.total_monthly_bill_change_micros, 7_000_000);
    assert.equal(preview.body.data.rows[0]?.price_change, '7.00');
    assert.equal(preview.body.data.requires_two_person, true);

    // And it moved nobody.
    const still = await call<{ data: { plan_version_uuid: string } }>(
      server,
      'GET',
      `/subscriptions/company/${testCompany}`,
      { token: owner.token },
    );
    assert.equal(still.body.data.plan_version_uuid, v1Uuid);
  });

  it('a migration that raises a price asks for a second person first', async () => {
    const pending = await call<{
      data: { approval_request_uuid: string; reason: string; message: string; permission_key: string };
    }>(server, 'POST', '/subscriptions/migrate', {
      token: owner.token,
      body: {
        to_plan_version_uuid: v2Uuid,
        company_uuids: [testCompany],
        reason: 'Moved to the new price list at renewal',
      },
    });
    assert.equal(pending.status, 202);
    assert.equal(pending.headers.get('x-platform-gate'), 'pending');
    // This lane asked for the second person in its own handler. plan.migrate is
    // now a conditional two-person key in the catalogue, so the GATE asks, with
    // the same 202 and the same approval row every other two-person key uses.
    assert.equal(pending.body.data.permission_key, 'plan.migrate');
    assert.equal(pending.body.data.reason, 'SECOND_APPROVER_REQUIRED');
    assert.match(pending.body.data.message, /raises the price/);

    const still = await call<{ data: { plan_version_uuid: string } }>(
      server,
      'GET',
      `/subscriptions/company/${testCompany}`,
      { token: owner.token },
    );
    assert.equal(still.body.data.plan_version_uuid, v1Uuid, 'nothing moved while it waits');

    // W3.2 CONTROL. After running the migration tool it bills at v2, and the
    // change log names the approver.
    const approved = await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
      token: approver.token,
      body: { note: 'Customer was told on 1 August' },
    });
    assert.equal(approved.status, 200);

    const moved = await call<{ data: { moved: number; batch_uuid: string; legacy_sync: { enabled: boolean; note: string } } }>(
      server,
      'POST',
      '/subscriptions/migrate',
      {
        token: owner.token,
        body: {
          to_plan_version_uuid: v2Uuid,
          company_uuids: [testCompany],
          reason: 'Moved to the new price list at renewal',
        },
      },
    );
    assert.equal(moved.status, 201);
    assert.equal(moved.body.data.moved, 1);

    const now = await call<{ data: { plan_version_uuid: string; price: string } }>(
      server,
      'GET',
      `/subscriptions/company/${testCompany}`,
      { token: owner.token },
    );
    assert.equal(now.body.data.plan_version_uuid, v2Uuid);
    assert.equal(now.body.data.price, '25.00', 'and now it bills at twenty-five');

    const changes = await call<{
      data: { company_uuid: string; changed_by: string; approved_by: string; reason: string; from_price_micros: number; to_price_micros: number }[];
    }>(server, 'GET', `/subscriptions/changes?company_uuid=${testCompany}`, { token: owner.token });
    const migration = changes.body.data.find((c) => c.to_price_micros === 25_000_000);
    assert.ok(migration, 'the migration must be in the change log');
    assert.equal(migration.changed_by, owner.uuid);
    assert.equal(migration.approved_by, approver.uuid, 'the change log names the approver');
    assert.equal(migration.reason, 'Moved to the new price list at renewal');
    assert.equal(migration.from_price_micros, 18_000_000);
  });

  it('the other company was not moved, because nobody asked for it to be', async () => {
    const other = await call<{ data: { plan_version_uuid: string; price: string } }>(
      server,
      'GET',
      `/subscriptions/company/${otherCompany}`,
      { token: owner.token },
    );
    assert.equal(other.body.data.plan_version_uuid, v1Uuid);
    assert.equal(other.body.data.price, '18.00');
  });

  it('a migration that lowers a price needs only one person', async () => {
    const down = await call<PlanVersionBody>(server, 'POST', `/plans/${planUuid}/versions`, {
      token: owner.token,
      body: { copy_from_version_uuid: v2Uuid, name: 'Test Growth v3', price: '15.00' },
    });
    const v3 = await publishPlan(down.body.data.uuid, '2026-09-01T00:00:00.000Z');

    const moved = await call<{ data: { moved: number; preview: { requires_two_person: boolean } } }>(
      server,
      'POST',
      '/subscriptions/migrate',
      {
        token: owner.token,
        body: { to_plan_version_uuid: v3.uuid, company_uuids: [otherCompany], reason: 'Goodwill reduction' },
      },
    );
    assert.equal(moved.status, 201, 'a price cut does not need a second person');
    assert.equal(moved.body.data.preview.requires_two_person, false);
    assert.equal(moved.body.data.moved, 1);
  });

  it('the legacy column is left alone while the flag is off, and the drift report says so', async () => {
    assert.notEqual(
      (process.env[LEGACY_SYNC_FLAG] ?? '').toLowerCase(),
      'on',
      'the legacy sync flag must be off by default',
    );
    const company = await row1<{ plan_uuid: string }>(main(), 'SELECT plan_uuid FROM companies WHERE uuid = ?', [
      testCompany,
    ]);
    assert.equal(company?.plan_uuid, planUuid, 'companies.plan_uuid still names the same plan');

    const drift = await call<{ data: { enabled: boolean; subscriptions: number; out_of_step: number; note: string } }>(
      server,
      'GET',
      '/subscriptions/legacy-drift',
      { token: owner.token },
    );
    assert.equal(drift.body.data.enabled, false);
    // Every version here belongs to the same plan, so nothing is out of step yet.
    assert.equal(drift.body.data.out_of_step, 0);
    assert.equal(drift.body.data.subscriptions, 2);
  });

  it('a customer is never put on a draft', async () => {
    const draft = await call<PlanVersionBody>(server, 'POST', `/plans/${planUuid}/versions`, {
      token: owner.token,
      body: { copy_from_version_uuid: v1Uuid, name: 'Not published yet' },
    });
    const refused = await call<{ error: { code: string; message: string } }>(
      server,
      'POST',
      `/subscriptions/company/${testCompany}`,
      { token: owner.token, body: { plan_version_uuid: draft.body.data.uuid } },
    );
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error.code, 'PLAN_VERSION_IS_DRAFT');
    assert.match(refused.body.error.message, /cannot change under them/);
    await call(server, 'DELETE', `/plans/versions/${draft.body.data.uuid}`, { token: owner.token });
  });

  describe('a quote for one customer (pack B8)', () => {
    let quoteUuid: string;

    it('is private to the company it was made for', async () => {
      const quote = await call<PlanVersionBody>(server, 'POST', `/plans/versions/${v2Uuid}/quote`, {
        token: owner.token,
        body: { company_uuid: testCompany, price: '12.50', name: 'Special terms' },
      });
      assert.equal(quote.status, 201);
      assert.equal(quote.body.data.price_micros, 12_500_000);
      quoteUuid = quote.body.data.uuid;

      const listed = await call<{ data: { uuid: string; is_private: boolean; private_company_uuid: string }[] }>(
        server,
        'GET',
        `/plans/quotes?company_uuid=${testCompany}`,
        { token: owner.token },
      );
      assert.equal(listed.body.data.length, 1);
      assert.equal(listed.body.data[0]?.is_private, true);
      assert.equal(listed.body.data[0]?.private_company_uuid, testCompany);
    });

    it('another customer cannot be put on it', async () => {
      const published = await publishPlan(quoteUuid, '2026-10-01T00:00:00.000Z');
      assert.equal(published.status, 'published');

      const refused = await call<{ error: { code: string } }>(
        server,
        'POST',
        `/subscriptions/company/${otherCompany}`,
        { token: owner.token, body: { plan_version_uuid: quoteUuid } },
      );
      assert.equal(refused.status, 400);
      assert.equal(refused.body.error.code, 'PLAN_VERSION_IS_PRIVATE');
    });

    it('control: the customer it was made for can be put on it', async () => {
      const put = await call<{ data: { subscription: { plan_version_uuid: string; price: string } } }>(
        server,
        'POST',
        `/subscriptions/company/${testCompany}`,
        { token: owner.token, body: { plan_version_uuid: quoteUuid, reason: 'Agreed quote' } },
      );
      assert.equal(put.status, 200);
      assert.equal(put.body.data.subscription.plan_version_uuid, quoteUuid);
      assert.equal(put.body.data.subscription.price, '12.50');
    });

    it('a private version is not the version in force for everybody else', async () => {
      const list = await call<{ data: { uuid: string; version_in_force_uuid: string | null }[] }>(
        server,
        'GET',
        '/plans',
        { token: owner.token },
      );
      const plan = list.body.data.find((p) => p.uuid === planUuid);
      assert.notEqual(plan?.version_in_force_uuid, quoteUuid);
    });
  });
});
