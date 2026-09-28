// The vendor price book, DID cost, and the W3.1 cost proof with its control.
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { control } from '../../src/db/pool';
import { exec as run } from '../../src/db/query';
import { FixtureAiUsageSource, setAiUsageSource } from '../../src/modules/cost/ai-source';
import { formatMicrosFixed } from '../../src/modules/cost/money';
import {
  call,
  createCompany,
  makeAdminAndSignIn,
  resetWithPa6Fixtures,
  row1,
  seedDidPackageCost,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa6-harness';

let server: TestServer;
let owner: TestAdmin;
let companyUuid: string;

const SKU = 'gpt-4o:blended';

describe('price book and AI cost (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-cost@example.test', roleKey: 'platform_owner' });
    companyUuid = await createCompany({ name: 'Cost Test Ltd' });

    // The document SHAPE is the one measured on 181; the identifiers are invented.
    setAiUsageSource(
      new FixtureAiUsageSource([
        {
          company_uuid: companyUuid,
          agent_id: 'agent-a',
          agent_name: 'Reception',
          channel: 'chat',
          date: '2026-07-31',
          total_sessions: 6,
          total_duration_seconds: 900,
          total_tokens: 49_084,
          total_cost_usd: 0.12,
        },
        {
          company_uuid: companyUuid,
          agent_id: 'agent-a',
          agent_name: 'Reception',
          channel: 'chat',
          date: '2026-09-10',
          total_sessions: 2,
          total_duration_seconds: 300,
          total_tokens: 12_000,
          total_cost_usd: 0.03,
        },
      ]),
    );
  });

  after(async () => {
    setAiUsageSource(null);
    await server.stop();
    await shutdown();
  });

  it('says there is no price rather than costing nothing, before the book has one', async () => {
    const found = await call<{ data: { priced: boolean; reason: string; note: string } }>(
      server,
      'GET',
      `/pricebook/in-force?vendor=openai&sku=${encodeURIComponent(SKU)}&on=2026-07-31`,
      { token: owner.token },
    );
    assert.equal(found.status, 200);
    assert.equal(found.body.data.priced, false);
    assert.equal(found.body.data.reason, 'NO_PRICE_IN_FORCE');
    assert.match(found.body.data.note, /Nothing was guessed/);
  });

  it('adds a dated price', async () => {
    const added = await call<{ data: { price: { uuid: string; price_micros: number }; affects_history: boolean } }>(
      server,
      'POST',
      '/pricebook/entries',
      {
        token: owner.token,
        body: {
          vendor: 'openai',
          sku: SKU,
          unit: '1k_tokens',
          price: '0.0025',
          effective_from: '2026-07-01',
          note: 'Opening figure for the proof',
        },
      },
    );
    assert.equal(added.status, 201);
    assert.equal(added.body.data.price.price_micros, 2500);
    assert.equal(added.body.data.affects_history, false);
  });

  it('refuses a second price on the same day rather than editing the first', async () => {
    const refused = await call<{ error: { code: string; message: string } }>(
      server,
      'POST',
      '/pricebook/entries',
      {
        token: owner.token,
        body: { vendor: 'openai', sku: SKU, unit: '1k_tokens', price: '0.0030', effective_from: '2026-07-01' },
      },
    );
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'PRICE_ALREADY_DATED');
    assert.match(refused.body.error.message, /A price is never edited/);
  });

  it('the database refuses an edit of a price row, and refuses to delete one', async () => {
    const row = await row1<{ uuid: string }>(control(), 'SELECT uuid FROM vendor_price_book LIMIT 1');
    assert.ok(row);
    await assert.rejects(
      run(control(), 'UPDATE vendor_price_book SET price_micros = 1 WHERE uuid = ?', [row.uuid]),
      /never edited in place/,
    );
    await assert.rejects(
      run(control(), 'DELETE FROM vendor_price_book WHERE uuid = ?', [row.uuid]),
      /never deleted/,
    );
  });

  // W3.1 PROOF. For one named company on one named day, the stated cost of one
  // AI session equals a hand calculation from total_tokens times the price book.
  it('W3.1 proof: the stated cost equals the hand calculation to four decimal places', async () => {
    const recomputed = await call<{
      data: {
        days_read: number;
        days_priced: number;
        rows_written: number;
        days: {
          usage_date: string;
          total_tokens: number;
          recomputed_cost_micros: number;
          vendor_cost_micros: number;
          variance_micros: number;
        }[];
      };
    }>(server, 'POST', '/cost/ai/recompute', {
      token: owner.token,
      body: { company_uuid: companyUuid, from: '2026-07-01', to: '2026-07-31', apply: true },
    });
    assert.equal(recomputed.status, 201);
    assert.equal(recomputed.body.data.days_read, 1);
    assert.equal(recomputed.body.data.days_priced, 1);

    const july = recomputed.body.data.days[0];
    assert.ok(july);
    assert.equal(july.usage_date, '2026-07-31');
    assert.equal(july.total_tokens, 49_084);

    // By hand: 49,084 / 1,000 = 49.084 blocks, times 0.0025 = 0.12271 USD.
    assert.equal(july.recomputed_cost_micros, 122_710);
    assert.equal(formatMicrosFixed(july.recomputed_cost_micros, 4), '0.1227');
    // The vendor's own figure is kept, and the difference is stated.
    assert.equal(july.vendor_cost_micros, 120_000);
    assert.equal(july.variance_micros, 2_710);

    const stored = await row1<{ recomputed_cost_micros: number; variance_micros: number; priced: number }>(
      control(),
      'SELECT recomputed_cost_micros, variance_micros, priced FROM ai_cost_recompute WHERE company_uuid = ? AND usage_date = ?',
      [companyUuid, '2026-07-31'],
    );
    assert.equal(Number(stored?.recomputed_cost_micros), 122_710);
    assert.equal(Number(stored?.variance_micros), 2_710);
    assert.equal(Number(stored?.priced), 1);
  });

  // W3.1 CONTROL. Change one price in the price book: the recomputed figure
  // moves by the expected amount and the historical figure does not.
  it('W3.1 control: a price dated later moves new figures and not historical ones', async () => {
    // Price doubles from 1 September.
    const added = await call(server, 'POST', '/pricebook/entries', {
      token: owner.token,
      body: {
        vendor: 'openai',
        sku: SKU,
        unit: '1k_tokens',
        price: '0.0050',
        effective_from: '2026-09-01',
        note: 'Vendor raised the price',
      },
    });
    assert.equal(added.status, 201);

    // September, at the new price: 12,000 / 1,000 x 0.0050 = 0.06 USD.
    const september = await call<{ data: { days: { usage_date: string; recomputed_cost_micros: number }[] } }>(
      server,
      'POST',
      '/cost/ai/recompute',
      {
        token: owner.token,
        body: { company_uuid: companyUuid, from: '2026-09-01', to: '2026-09-30', apply: true },
      },
    );
    assert.equal(september.body.data.days[0]?.recomputed_cost_micros, 60_000);

    // July, recomputed again after the change, is exactly what it was.
    const julyAgain = await call<{ data: { days: { recomputed_cost_micros: number }[] } }>(
      server,
      'POST',
      '/cost/ai/recompute',
      {
        token: owner.token,
        body: { company_uuid: companyUuid, from: '2026-07-01', to: '2026-07-31', apply: true },
      },
    );
    assert.equal(
      julyAgain.body.data.days[0]?.recomputed_cost_micros,
      122_710,
      'a price dated September must not move a figure from July',
    );

    const stored = await row1<{ recomputed_cost_micros: number }>(
      control(),
      'SELECT recomputed_cost_micros FROM ai_cost_recompute WHERE company_uuid = ? AND usage_date = ?',
      [companyUuid, '2026-07-31'],
    );
    assert.equal(Number(stored?.recomputed_cost_micros), 122_710);
  });

  it('the totals put our figure and the vendor’s side by side', async () => {
    const totals = await call<{
      data: { rows: number; priced_rows: number; recomputed_micros: number; vendor_micros: number; variance_micros: number };
    }>(server, 'GET', `/cost/ai/totals?company_uuid=${companyUuid}&from=2026-07-01&to=2026-09-30`, {
      token: owner.token,
    });
    assert.equal(totals.status, 200);
    assert.equal(totals.body.data.rows, 2);
    assert.equal(totals.body.data.priced_rows, 2);
    assert.equal(totals.body.data.recomputed_micros, 122_710 + 60_000);
    assert.equal(totals.body.data.vendor_micros, 120_000 + 30_000);
    assert.equal(totals.body.data.variance_micros, 32_710);
  });

  it('a day with no price in force is recorded as unpriced, not as free', async () => {
    const before2026 = await call<{
      data: { days_read: number; days_priced: number; days_unpriced: number; days: { priced: boolean; unpriced_reason: string }[] };
    }>(server, 'POST', '/cost/ai/recompute', {
      token: owner.token,
      body: { company_uuid: companyUuid, from: '2026-07-01', to: '2026-09-30', sku: 'a-sku-nobody-priced', apply: false },
    });
    assert.equal(before2026.body.data.days_read, 2);
    assert.equal(before2026.body.data.days_priced, 0);
    assert.equal(before2026.body.data.days_unpriced, 2);
    assert.match(before2026.body.data.days[0]?.unpriced_reason ?? '', /was in force on/);
  });

  it('says so when the source has nothing for a period, instead of showing a zero bill', async () => {
    const empty = await call<{ data: { days_read: number; note: string } }>(server, 'POST', '/cost/ai/recompute', {
      token: owner.token,
      body: { company_uuid: companyUuid, from: '2025-01-01', to: '2025-01-31' },
    });
    assert.equal(empty.body.data.days_read, 0);
    assert.match(empty.body.data.note, /not the same as a zero bill/);
  });
});

describe('DID cost and its honesty flag (host: 215, container pa-test-int)', () => {
  let didServer: TestServer;
  let didOwner: TestAdmin;

  before(async () => {
    await resetWithPa6Fixtures();
    didServer = await startServer();
    didOwner = await makeAdminAndSignIn(didServer, {
      email: 'pa6-did@example.test',
      roleKey: 'platform_owner',
    });
    // The placeholder values measured on 181: local 1, mobile 0, tollfree 1.
    await seedDidPackageCost({ iso2: 'AT', name: 'Austria', dialCode: '+43', local: 1, mobile: 0, tollfree: 1 });
    await seedDidPackageCost({ iso2: 'BE', name: 'Belgium', dialCode: '+32', local: 1, mobile: 0, tollfree: 1 });
  });

  after(async () => {
    await didServer.stop();
    await shutdown();
  });

  it('the importer is a dry run by default', async () => {
    const dry = await call<{ data: { dry_run: boolean; rows_would_write: number; rows_written: number } }>(
      didServer,
      'POST',
      '/pricebook/did/import',
      { token: didOwner.token, body: { effective_from: '2026-09-21' } },
    );
    assert.equal(dry.status, 200);
    assert.equal(dry.body.data.dry_run, true);
    assert.equal(dry.body.data.rows_would_write, 6, 'two countries, three types each');
    assert.equal(dry.body.data.rows_written, 0);
  });

  it('applying it marks every row a placeholder, and the API says so', async () => {
    const applied = await call<{ data: { rows_written: number; note: string } }>(
      didServer,
      'POST',
      '/pricebook/did/import',
      { token: didOwner.token, body: { apply: true, effective_from: '2026-09-21' } },
    );
    assert.equal(applied.status, 201);
    assert.equal(applied.body.data.rows_written, 6);
    assert.match(applied.body.data.note, /every one marked a placeholder/);

    const listed = await call<{ data: { is_placeholder: boolean; honesty_label: string | null }[] }>(
      didServer,
      'GET',
      '/pricebook/did?country=AT',
      { token: didOwner.token },
    );
    assert.equal(listed.status, 200);
    assert.equal(listed.body.data.length, 3);
    for (const row of listed.body.data) {
      assert.equal(row.is_placeholder, true);
      assert.match(row.honesty_label ?? '', /Do not show this as cost without saying so/);
    }
  });

  it('a second run writes nothing', async () => {
    const again = await call<{ data: { rows_written: number; rows_already_present: number } }>(
      didServer,
      'POST',
      '/pricebook/did/import',
      { token: didOwner.token, body: { apply: true, effective_from: '2026-09-21' } },
    );
    assert.equal(again.body.data.rows_written, 0);
    assert.equal(again.body.data.rows_already_present, 6);
  });

  it('the coverage figure says plainly that none of it is real', async () => {
    const coverage = await call<{ data: { rows: number; placeholders: number; real: number; note: string } }>(
      didServer,
      'GET',
      '/pricebook/did/coverage',
      { token: didOwner.token },
    );
    assert.equal(coverage.body.data.rows, 6);
    assert.equal(coverage.body.data.placeholders, 6);
    assert.equal(coverage.body.data.real, 0);
    assert.match(coverage.body.data.note, /No number cost on any screen is a real figure yet/);
  });

  // Control: a real figure is marked as real, so the flag above is not stuck on.
  it('control: a real vendor price is not marked a placeholder', async () => {
    const added = await call<{ data: { is_placeholder: boolean; honesty_label: string | null } }>(
      didServer,
      'POST',
      '/pricebook/did',
      {
        token: didOwner.token,
        body: {
          country_iso2: 'AT',
          did_type: 'LOCAL',
          monthly_cost: '1.4500',
          setup_cost: '2.0000',
          effective_from: '2026-10-01',
          is_placeholder: false,
          note: 'From the carrier invoice',
        },
      },
    );
    assert.equal(added.status, 201);
    assert.equal(added.body.data.is_placeholder, false);
    assert.equal(added.body.data.honesty_label, null);

    const inForce = await call<{ data: { priced: boolean; cost: { monthly_cost: string; is_placeholder: boolean } } }>(
      didServer,
      'GET',
      '/pricebook/did/in-force?country=AT&did_type=LOCAL&on=2026-10-15',
      { token: didOwner.token },
    );
    assert.equal(inForce.body.data.priced, true);
    assert.equal(inForce.body.data.cost.monthly_cost, '1.4500');
    assert.equal(inForce.body.data.cost.is_placeholder, false);

    // And a date before it still gets the placeholder, not the new figure.
    const earlier = await call<{ data: { cost: { monthly_cost: string; is_placeholder: boolean } } }>(
      didServer,
      'GET',
      '/pricebook/did/in-force?country=AT&did_type=LOCAL&on=2026-09-25',
      { token: didOwner.token },
    );
    assert.equal(earlier.body.data.cost.monthly_cost, '1.0000');
    assert.equal(earlier.body.data.cost.is_placeholder, true);
  });
});
