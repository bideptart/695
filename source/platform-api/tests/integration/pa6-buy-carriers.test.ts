// Buy-side cards (pack D1) and the dangling carrier references (defect D-3).
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  main,
  makeAdminAndSignIn,
  resetWithPa6Fixtures,
  row1,
  seedProvider,
  seedRateCard,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa6-harness';

let server: TestServer;
let owner: TestAdmin;
let sellCardUuid: string;
let carrierA: string;
let carrierB: string;

interface BindingReportBody {
  data: {
    providers: number;
    dangling: number;
    bound_to_sell_card: number;
    cost_available: number;
    control: { card_uuid: string; join_returns_a_row: boolean; note: string };
    bindings: {
      provider_uuid: string;
      card_exists: boolean;
      card_type: string | null;
      buy_rate_count: number;
      cost_available: boolean;
      problem: string | null;
    }[];
    note: string;
  };
}

describe('buy cards and carrier bindings (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-buy@example.test', roleKey: 'platform_owner' });
    sellCardUuid = await seedRateCard({
      name: 'Call',
      service: 'CALL',
      type: 'Sell',
      rates: [{ dialprefix: '44', destination: 'United Kingdom', rate: '0.5670' }],
    });
    // Reproducing what is on 181: every carrier names a card that does not exist.
    carrierA = await seedProvider({ name: 'Carrier A', ratecardUuid: 'a1b005f6-f568-11ed-a05b-0242ac120003' });
    carrierB = await seedProvider({ name: 'Carrier B', ratecardUuid: '593EECD0-FD3F-4819-A934-0AC00726F46A' });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('reports every carrier whose rate card does not exist, and the control that proves it', async () => {
    const report = await call<BindingReportBody>(server, 'GET', '/rates/carrier-bindings', {
      token: owner.token,
    });
    assert.equal(report.status, 200);
    assert.equal(report.body.data.providers, 2);
    assert.equal(report.body.data.dangling, 2);
    assert.equal(report.body.data.cost_available, 0);
    assert.match(report.body.data.note, /That is defect D-3/);

    for (const binding of report.body.data.bindings) {
      assert.equal(binding.card_exists, false);
      assert.match(binding.problem ?? '', /does not exist \(defect D-3\)/);
    }

    // The control the pack's rule about zeros demands: a card that DOES exist
    // resolves through the same lookup, so the two nulls above are real.
    assert.equal(report.body.data.control.join_returns_a_row, true);
    assert.equal(report.body.data.control.card_uuid, sellCardUuid);
    assert.match(report.body.data.control.note, /so the missing ones above are really missing/);
  });

  it('refuses to bind a carrier to a Sell card, and says why in plain words', async () => {
    const refused = await call<{ error: { code: string; message: string } }>(
      server,
      'POST',
      `/rates/carrier-bindings/${carrierA}`,
      { token: owner.token, body: { card_uuid: sellCardUuid } },
    );
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error.code, 'NOT_A_BUY_CARD');
    assert.match(refused.body.error.message, /A carrier is bound to what it charges us/);
  });

  it('makes an empty Buy card, and says out loud that it is empty on purpose', async () => {
    const created = await call<{
      data: { card_uuid: string; type: string; note: string; version: { status: string; rate_count: number } };
    }>(server, 'POST', '/rates/buy-cards', {
      token: owner.token,
      body: { name: 'Carrier A buy', service: 'CALL', provider_uuid: carrierA, bind_provider: true },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.type, 'Buy');
    assert.equal(created.body.data.version.status, 'draft');
    assert.equal(created.body.data.version.rate_count, 0);
    assert.match(created.body.data.note, /inventing them would put a false margin on a screen/);

    const row = await row1<{ type: string; total_rates: number }>(
      main(),
      'SELECT type, total_rates FROM ratecards WHERE uuid = ?',
      [created.body.data.card_uuid],
    );
    assert.equal(row?.type, 'Buy');

    const provider = await row1<{ ratecard_uuid: string }>(
      main(),
      'SELECT ratecard_uuid FROM providers WHERE uuid = ?',
      [carrierA],
    );
    assert.equal(provider?.ratecard_uuid, created.body.data.card_uuid);
  });

  it('the D-3 report now shows one carrier fixed and one still dangling', async () => {
    const report = await call<BindingReportBody>(server, 'GET', '/rates/carrier-bindings', {
      token: owner.token,
    });
    assert.equal(report.body.data.dangling, 1, 'only carrier B is still pointing at nothing');
    const fixed = report.body.data.bindings.find((b) => b.provider_uuid === carrierA);
    assert.ok(fixed);
    assert.equal(fixed.card_exists, true);
    assert.equal(fixed.card_type, 'Buy');
    assert.equal(fixed.cost_available, false, 'the card exists but holds no rates yet');
    assert.match(fixed.problem ?? '', /no published version yet/);
  });

  it('binds the second carrier to the same Buy card through the fix path', async () => {
    const card = await row1<{ uuid: string }>(
      main(),
      `SELECT uuid FROM ratecards WHERE type = 'Buy' ORDER BY id DESC LIMIT 1`,
    );
    assert.ok(card);
    const bound = await call<{ data: { from: string; to: string } }>(
      server,
      'POST',
      `/rates/carrier-bindings/${carrierB}`,
      { token: owner.token, body: { card_uuid: card.uuid } },
    );
    assert.equal(bound.status, 200);
    assert.equal(bound.body.data.to, card.uuid);

    const report = await call<BindingReportBody>(server, 'GET', '/rates/carrier-bindings', {
      token: owner.token,
    });
    assert.equal(report.body.data.dangling, 0);
    assert.match(report.body.data.note, /Every carrier points at a rate card that exists/);
    // But cost is still not available, and the report still says so.
    assert.equal(report.body.data.cost_available, 0);
  });

  it('a staff member with read-only carrier access can see the report and not change it', async () => {
    const readOnly = await makeAdminAndSignIn(server, {
      email: 'pa6-readonly@example.test',
      roleKey: 'read_only',
    });
    const seen = await call(server, 'GET', '/rates/carrier-bindings', { token: readOnly.token });
    assert.equal(seen.status, 200);
    const refused = await call<{ error: { code: string } }>(
      server,
      'POST',
      `/rates/carrier-bindings/${carrierB}`,
      { token: readOnly.token, body: { card_uuid: sellCardUuid } },
    );
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get('x-platform-gate'), 'refuse');
  });
});
