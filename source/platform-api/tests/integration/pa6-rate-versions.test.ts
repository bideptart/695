// Rate card versions: draft, publish, immutability, "the rate at 14:32" (pack B6).
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  control,
  exec,
  main,
  makeAdminAndSignIn,
  resetWithPa6Fixtures,
  row1,
  seedRateCard,
  shutdown,
  startServer,
  type TestAdmin,
  type TestServer,
} from './pa6-harness';

let server: TestServer;
let owner: TestAdmin;
let approver: TestAdmin;
let cardUuid: string;

interface VersionBody {
  data: {
    uuid: string;
    version_no: number;
    status: string;
    rate_count: number;
    checksum: string | null;
    immutable: boolean;
    effective_from: string | null;
    rounding: { first_block_sec: number; next_block_sec: number; round: string };
  };
}

/** Publishing is two-person, so this walks the whole path and returns the published version. */
async function publish(versionUuid: string, effectiveFrom?: string): Promise<VersionBody['data']> {
  const body = effectiveFrom === undefined ? {} : { effective_from: effectiveFrom };
  const pending = await call<{ data: { approval_request_uuid: string } }>(
    server,
    'POST',
    `/rates/versions/${versionUuid}/publish`,
    { token: owner.token, body, headers: { 'x-approval-reason': 'Quarterly rate review' } },
  );
  assert.equal(pending.status, 202, 'publishing a rate card must ask for a second person');
  const approved = await call(server, 'POST', `/approvals/${pending.body.data.approval_request_uuid}/approve`, {
    token: approver.token,
    body: { note: 'Checked against the carrier notice' },
  });
  assert.equal(approved.status, 200);
  const done = await call<VersionBody>(server, 'POST', `/rates/versions/${versionUuid}/publish`, {
    token: owner.token,
    body,
  });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return done.body.data;
}

describe('rate card versions (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-rates@example.test', roleKey: 'platform_owner' });
    approver = await makeAdminAndSignIn(server, {
      email: 'pa6-rates-2@example.test',
      roleKey: 'platform_owner',
    });
    cardUuid = await seedRateCard({
      name: 'Call',
      service: 'CALL',
      type: 'Sell',
      rates: [
        { dialprefix: '1', destination: 'USA.', rate: '0.0050', alpha2code: 'US' },
        { dialprefix: '1204', destination: 'Canada', rate: '0.0413', alpha2code: 'CA' },
        { dialprefix: '44', destination: 'United Kingdom', rate: '0.5670', alpha2code: 'GB' },
        { dialprefix: '91', destination: 'India', rate: '0.0200', alpha2code: 'IN' },
        { dialprefix: '99', destination: 'Switched off', rate: '9.9900', status: 'D' },
      ],
    });
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('a card with no version says so rather than pretending to have one', async () => {
    const list = await call<{ data: { uuid: string; versions: number; version_in_force_uuid: string | null }[] }>(
      server,
      'GET',
      '/rates/cards',
      { token: owner.token },
    );
    assert.equal(list.status, 200);
    const card = list.body.data.find((c) => c.uuid === cardUuid);
    assert.ok(card);
    assert.equal(card.versions, 0);
    assert.equal(card.version_in_force_uuid, null);
  });

  it('the snapshot importer is a dry run by default and writes nothing', async () => {
    const dry = await call<{ data: { dry_run: boolean; rates_written: number; version_uuid: string | null } }>(
      server,
      'POST',
      `/rates/cards/${cardUuid}/snapshot`,
      { token: owner.token, body: {} },
    );
    assert.equal(dry.status, 200);
    assert.equal(dry.body.data.dry_run, true);
    assert.equal(dry.body.data.rates_written, 4, 'the deactivated rate is not copied');
    assert.equal(dry.body.data.version_uuid, null);
    assert.equal(
      await row1(control(), 'SELECT * FROM rate_card_version WHERE card_uuid = ?', [cardUuid]),
      null,
      'a dry run must leave the table empty',
    );
  });

  it('applying it makes version 1, published and immutable', async () => {
    const applied = await call<{
      data: { dry_run: boolean; rates_written: number; version_uuid: string; version_no: number; version_status: string };
    }>(server, 'POST', `/rates/cards/${cardUuid}/snapshot`, {
      token: owner.token,
      body: { apply: true, effective_from: '2026-01-01T00:00:00.000Z' },
    });
    assert.equal(applied.status, 201);
    assert.equal(applied.body.data.dry_run, false);
    assert.equal(applied.body.data.version_no, 1);
    assert.equal(applied.body.data.version_status, 'published');
    assert.equal(applied.body.data.rates_written, 4);
  });

  it('running it a second time changes nothing at all', async () => {
    const before = await row1<{ n: number }>(
      control(),
      'SELECT COUNT(*) AS n FROM rate_card_version_rate',
    );
    const again = await call<{ data: { already_snapshotted: boolean; rates_written: number; note: string } }>(
      server,
      'POST',
      `/rates/cards/${cardUuid}/snapshot`,
      { token: owner.token, body: { apply: true } },
    );
    assert.equal(again.status, 200);
    assert.equal(again.body.data.already_snapshotted, true);
    assert.equal(again.body.data.rates_written, 0);
    const after = await row1<{ n: number }>(control(), 'SELECT COUNT(*) AS n FROM rate_card_version_rate');
    assert.equal(Number(after?.n), Number(before?.n), 'a second run must be a no-op');
  });

  it('the in-place rates in mycountrymobile_db were not touched', async () => {
    const row = await row1<{ rate: string }>(
      main(),
      `SELECT rate FROM call_rates WHERE ratecard_uuid = ? AND dialprefix = '44'`,
      [cardUuid],
    );
    assert.equal(row?.rate, '0.5670');
  });

  describe('a published version is immutable', () => {
    let publishedUuid: string;

    before(async () => {
      const row = await row1<{ uuid: string }>(
        control(),
        `SELECT uuid FROM rate_card_version WHERE card_uuid = ? AND status = 'published'`,
        [cardUuid],
      );
      assert.ok(row);
      publishedUuid = row.uuid;
    });

    it('the database refuses a raw UPDATE of a published version', async () => {
      await assert.rejects(
        exec(control(), `UPDATE rate_card_version SET rate_count = 999 WHERE uuid = ?`, [publishedUuid]),
        /immutable/,
      );
    });

    it('the database refuses a raw UPDATE of one of its rates', async () => {
      await assert.rejects(
        exec(control(), 'UPDATE rate_card_version_rate SET rate_micros = 1 WHERE version_uuid = ?', [
          publishedUuid,
        ]),
        /immutable/,
      );
    });

    it('the database refuses an INSERT of a new rate into it', async () => {
      await assert.rejects(
        exec(
          control(),
          'INSERT INTO rate_card_version_rate (version_uuid, dialprefix, rate_micros) VALUES (?, ?, ?)',
          [publishedUuid, '7', 1000],
        ),
        /immutable/,
      );
    });

    it('the database refuses a DELETE of one of its rates', async () => {
      await assert.rejects(
        exec(control(), 'DELETE FROM rate_card_version_rate WHERE version_uuid = ?', [publishedUuid]),
        /immutable/,
      );
    });

    it('the database refuses a DELETE of the version itself', async () => {
      await assert.rejects(
        exec(control(), 'DELETE FROM rate_card_version WHERE uuid = ?', [publishedUuid]),
        /cannot be deleted/,
      );
    });

    it('the service refuses to amend it, with a reason a person can read', async () => {
      const refused = await call<{ error: { code: string; message: string } }>(
        server,
        'POST',
        `/rates/versions/${publishedUuid}/rates`,
        { token: owner.token, body: { dialprefix: '33', rate: '0.10' } },
      );
      assert.equal(refused.status, 409);
      assert.equal(refused.body.error.code, 'VERSION_IMMUTABLE');
      assert.match(refused.body.error.message, /A published version never changes/);
    });

    // Control: the same statements succeed against a draft, so the refusals above
    // are the trigger doing its job and not the table being read-only.
    it('control: a draft of the same card accepts all four', async () => {
      const draft = await call<VersionBody>(server, 'POST', `/rates/cards/${cardUuid}/versions`, {
        token: owner.token,
        body: { copy_from_version_uuid: publishedUuid },
      });
      assert.equal(draft.status, 201);
      const draftUuid = draft.body.data.uuid;

      await exec(control(), 'UPDATE rate_card_version SET note = ? WHERE uuid = ?', ['edited', draftUuid]);
      await exec(
        control(),
        'INSERT INTO rate_card_version_rate (version_uuid, dialprefix, rate_micros) VALUES (?,?,?)',
        [draftUuid, '7', 1000],
      );
      await exec(control(), 'UPDATE rate_card_version_rate SET rate_micros = 2000 WHERE version_uuid = ? AND dialprefix = ?', [
        draftUuid,
        '7',
      ]);
      await exec(control(), 'DELETE FROM rate_card_version_rate WHERE version_uuid = ? AND dialprefix = ?', [
        draftUuid,
        '7',
      ]);

      const discarded = await call(server, 'DELETE', `/rates/versions/${draftUuid}`, { token: owner.token });
      assert.equal(discarded.status, 200);
    });
  });

  describe('the rate in force at a moment', () => {
    let v2Uuid: string;

    before(async () => {
      const draft = await call<VersionBody>(server, 'POST', `/rates/cards/${cardUuid}/versions`, {
        token: owner.token,
        body: {
          copy_from_version_uuid: (
            await row1<{ uuid: string }>(
              control(),
              `SELECT uuid FROM rate_card_version WHERE card_uuid = ? AND version_no = 1`,
              [cardUuid],
            )
          )?.uuid,
          rounding: { first_block_sec: 60, next_block_sec: 60, round: 'up' },
        },
      });
      assert.equal(draft.status, 201);
      v2Uuid = draft.body.data.uuid;
      // The UK rate doubles from 1 June 2026.
      const changed = await call(server, 'POST', `/rates/versions/${v2Uuid}/rates`, {
        token: owner.token,
        body: { dialprefix: '44', rate: '1.1340', destination: 'United Kingdom' },
      });
      assert.equal(changed.status, 200);
      await publish(v2Uuid, '2026-06-01T00:00:00.000Z');
    });

    it('a call made in March rates against version 1', async () => {
      const found = await call<{
        data: { rated: boolean; version: { version_no: number }; rate: { rate: string }; matched_prefix: string };
      }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=441234567890&at=2026-03-15T10:00:00.000Z`,
        { token: owner.token },
      );
      assert.equal(found.status, 200);
      assert.equal(found.body.data.rated, true);
      assert.equal(found.body.data.version.version_no, 1);
      assert.equal(found.body.data.rate.rate, '0.5670');
      assert.equal(found.body.data.matched_prefix, '44');
    });

    it('the same call made in July rates against version 2', async () => {
      const found = await call<{ data: { version: { version_no: number }; rate: { rate: string } } }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=441234567890&at=2026-07-15T10:00:00.000Z`,
        { token: owner.token },
      );
      assert.equal(found.body.data.version.version_no, 2);
      assert.equal(found.body.data.rate.rate, '1.1340');
    });

    it('the longest prefix wins', async () => {
      const canada = await call<{ data: { matched_prefix: string; rate: { rate: string } } }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=12045551234&at=2026-07-15T10:00:00.000Z`,
        { token: owner.token },
      );
      assert.equal(canada.body.data.matched_prefix, '1204', 'Canada is 1204, not the United States 1');
      assert.equal(canada.body.data.rate.rate, '0.0413');

      const usa = await call<{ data: { matched_prefix: string; rate: { rate: string } } }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=13125551234&at=2026-07-15T10:00:00.000Z`,
        { token: owner.token },
      );
      assert.equal(usa.body.data.matched_prefix, '1');
      assert.equal(usa.body.data.rate.rate, '0.0050');
    });

    it('applies the card’s rounding rule to a 62-second call', async () => {
      const found = await call<{ data: { billed_seconds: number; cost: string } }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=441234567890&at=2026-03-15T10:00:00.000Z&billsec=62`,
        { token: owner.token },
      );
      assert.equal(found.body.data.billed_seconds, 120);
      // 0.5670 per minute, two minutes, is 1.134000.
      assert.equal(found.body.data.cost, '1.134000');
    });

    it('says UNRATED rather than guessing when no prefix matches', async () => {
      const found = await call<{ data: { rated: boolean; reason: string; note: string } }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=99988877766&at=2026-07-15T10:00:00.000Z`,
        { token: owner.token },
      );
      assert.equal(found.body.data.rated, false);
      assert.equal(found.body.data.reason, 'UNRATED');
      assert.match(found.body.data.note, /a guessed rate is not/);
    });

    it('says there is no version rather than guessing, before the first one took effect', async () => {
      const found = await call<{ data: { rated: boolean; reason: string } }>(
        server,
        'GET',
        `/rates/in-force?card_uuid=${cardUuid}&number=441234567890&at=2020-01-01T00:00:00.000Z`,
        { token: owner.token },
      );
      assert.equal(found.body.data.rated, false);
      assert.equal(found.body.data.reason, 'NO_VERSION_IN_FORCE');
    });

    it('two drafts of one card cannot be open at once', async () => {
      const first = await call<VersionBody>(server, 'POST', `/rates/cards/${cardUuid}/versions`, {
        token: owner.token,
        body: {},
      });
      assert.equal(first.status, 201);
      const second = await call<{ error: { code: string } }>(
        server,
        'POST',
        `/rates/cards/${cardUuid}/versions`,
        { token: owner.token, body: {} },
      );
      assert.equal(second.status, 409);
      assert.equal(second.body.error.code, 'DRAFT_ALREADY_OPEN');
      await call(server, 'DELETE', `/rates/versions/${first.body.data.uuid}`, { token: owner.token });
    });

    it('the checksum changes when a rate changes, so a silent edit is visible', async () => {
      const v1 = await row1<{ checksum: string }>(
        control(),
        `SELECT checksum FROM rate_card_version WHERE card_uuid = ? AND version_no = 1`,
        [cardUuid],
      );
      const v2 = await row1<{ checksum: string }>(
        control(),
        `SELECT checksum FROM rate_card_version WHERE uuid = ?`,
        [v2Uuid],
      );
      assert.ok(v1?.checksum);
      assert.ok(v2?.checksum);
      assert.notEqual(v1.checksum, v2.checksum);
    });
  });
});
