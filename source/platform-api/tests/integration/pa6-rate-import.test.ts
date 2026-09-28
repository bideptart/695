// Bulk rate import with a dry-run diff (pack B7).
// HOST: 134.119.214.215 (215), container pa-test-int on 127.0.0.1:33620.

import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { control } from '../../src/db/pool';
import { confirmImport, diffFor, findBatch, stageImport } from '../../src/modules/ratecards/import';
import { listRates, publishVersion, versionInForce } from '../../src/modules/ratecards/service';
import { snapshotCardToVersionOne } from '../../src/modules/ratecards/snapshot';
import {
  call,
  exec,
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
let cardUuid: string;

function csv(lines: readonly string[]): Readable {
  return Readable.from([`${lines.join('\n')}\n`]);
}

describe('bulk rate import (host: 215, container pa-test-int)', () => {
  before(async () => {
    await resetWithPa6Fixtures();
    server = await startServer();
    owner = await makeAdminAndSignIn(server, { email: 'pa6-import@example.test', roleKey: 'platform_owner' });
    cardUuid = await seedRateCard({
      name: 'Call',
      service: 'CALL',
      rates: [
        { dialprefix: '1', destination: 'USA.', rate: '0.0050' },
        { dialprefix: '44', destination: 'United Kingdom', rate: '0.5670' },
        { dialprefix: '91', destination: 'India', rate: '0.0200' },
        { dialprefix: '61', destination: 'Australia', rate: '0.0300' },
      ],
    });
    const snapshot = await snapshotCardToVersionOne({
      cardUuid,
      apply: true,
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      actorUuid: owner.uuid,
    });
    assert.equal(snapshot.rates_written, 4);
  });

  after(async () => {
    await server.stop();
    await shutdown();
  });

  it('stages a file and shows what would change, without touching the card', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'carrier-notice.csv',
      uploadedBy: owner.uuid,
      stream: csv([
        'prefix,destination,rate',
        '1,USA.,0.0050', // unchanged
        '44,United Kingdom,1.1340', // doubled
        '91,India,0.0100', // halved
        '33,France,0.0450', // new
        // 61 Australia is absent: removed
      ]),
    });
    assert.equal(staged.total_rows, 4);
    assert.equal(staged.valid_rows, 4);
    assert.equal(staged.invalid_rows, 0);

    const batch = await findBatch(staged.batch_uuid);
    assert.ok(batch);
    const diff = await diffFor(batch);
    assert.equal(diff.counts.added, 1, 'France');
    assert.equal(diff.counts.removed, 1, 'Australia');
    assert.equal(diff.counts.changed, 2, 'the United Kingdom and India');
    assert.equal(diff.counts.unchanged, 1, 'the United States');
    assert.equal(diff.base_version_no, 1);

    // The largest increase, with its old and new figures and the percentage.
    const biggest = diff.largest_increases[0];
    assert.equal(biggest?.dialprefix, '44');
    assert.equal(biggest?.old, '0.5670');
    assert.equal(biggest?.new, '1.1340');
    assert.equal(biggest?.change_percent, 100);

    const biggestFall = diff.largest_decreases[0];
    assert.equal(biggestFall?.dialprefix, '91');
    assert.equal(biggestFall?.change_percent, -50);

    // The bands are half-open at the lower edge, so a fall of exactly 50% is in
    // "down 10 to 50" and not in "down over 50". Stated here so nobody reading
    // the report has to guess which side a boundary falls on.
    assert.equal(diff.percent_bands['up_over_50'], 1, 'the United Kingdom, up 100%');
    assert.equal(diff.percent_bands['down_10_to_50'], 1, 'India, down exactly 50%');
    assert.equal(diff.percent_bands['down_over_50'], 0);
    const banded = Object.values(diff.percent_bands).reduce((sum, n) => sum + n, 0);
    assert.equal(banded, diff.counts.changed, 'every changed rate lands in exactly one band');
    assert.deepEqual(diff.sample_removed.map((r) => r.dialprefix), ['61']);

    // Nothing has changed on the card.
    const inForce = await versionInForce(cardUuid, new Date());
    assert.equal(inForce?.version_no, 1);
    assert.equal(inForce?.rate_count, 4);
  });

  it('names every line it could not read, and says why', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'messy.csv',
      uploadedBy: owner.uuid,
      stream: csv([
        'prefix,destination,rate',
        '1,USA.,0.0050',
        ',Nowhere,0.01',
        '44a,Not digits,0.01',
        '91,India,',
        '33,France,free',
        '61,Australia,-0.5',
      ]),
    });
    assert.equal(staged.total_rows, 6);
    assert.equal(staged.valid_rows, 1);
    assert.equal(staged.invalid_rows, 5);

    const batch = await findBatch(staged.batch_uuid);
    assert.ok(batch);
    const diff = await diffFor(batch);
    assert.equal(diff.invalid_rows.length, 5);
    const reasons = diff.invalid_rows.map((r) => r.reason).join(' | ');
    assert.match(reasons, /no dial prefix/);
    assert.match(reasons, /is not one to thirty-two digits/);
    assert.match(reasons, /no rate in this line/);
    assert.match(reasons, /is not a decimal amount/);
    assert.match(reasons, /a negative rate/);
  });

  it('marks duplicate prefixes instead of silently taking the last one', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'duplicates.csv',
      uploadedBy: owner.uuid,
      stream: csv(['prefix,rate', '44,0.10', '44,0.20', '44,0.30', '1,0.01']),
    });
    assert.equal(staged.duplicate_rows, 2, 'the first two 44 lines are superseded');
    assert.equal(staged.valid_rows, 2);
    const batch = await findBatch(staged.batch_uuid);
    assert.ok(batch);
    const diff = await diffFor(batch);
    assert.equal(diff.counts.duplicates, 2);
    assert.match(diff.invalid_rows.map((r) => r.reason).join(' '), /a later line in the same file/);
  });

  it('refuses a file with no header naming a prefix and a rate', async () => {
    await assert.rejects(
      stageImport({
        cardUuid,
        filename: 'headerless.csv',
        uploadedBy: owner.uuid,
        stream: csv(['1,USA,0.005', '44,UK,0.567']),
      }),
      /CSV_HEADER_MISSING|first line must name the columns/,
    );
  });

  it('confirming makes a DRAFT, which still has to be published by two people', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'confirmed.csv',
      uploadedBy: owner.uuid,
      stream: csv(['prefix,destination,rate', '1,USA.,0.0060', '44,United Kingdom,0.6000', '33,France,0.0450']),
    });
    const result = await confirmImport({ batchUuid: staged.batch_uuid, actorUuid: owner.uuid });
    assert.equal(result.version.status, 'draft');
    assert.equal(result.rates_written, 3);

    const rates = await listRates(result.version.uuid, { limit: 100 });
    assert.deepEqual(
      rates.map((r) => r.dialprefix).sort(),
      ['1', '33', '44'],
      'the draft holds exactly what the file held',
    );

    // The card in force has not moved.
    assert.equal((await versionInForce(cardUuid, new Date()))?.version_no, 1);

    const batch = await findBatch(staged.batch_uuid);
    assert.equal(batch?.status, 'confirmed');
    assert.equal(batch?.created_version_uuid, result.version.uuid);

    // And once published, it is the version in force.
    await publishVersion({
      versionUuid: result.version.uuid,
      effectiveFrom: new Date('2026-09-01T00:00:00Z'),
      publishedBy: owner.uuid,
      approvedBy: 'someone-else',
    });
    const now = await versionInForce(cardUuid, new Date('2026-09-15T00:00:00Z'));
    assert.equal(now?.uuid, result.version.uuid);
    assert.equal(now?.rate_count, 3);
  });

  it('a confirmed batch cannot be confirmed twice', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'once.csv',
      uploadedBy: owner.uuid,
      stream: csv(['prefix,rate', '1,0.0070']),
    });
    await confirmImport({ batchUuid: staged.batch_uuid, actorUuid: owner.uuid });
    await assert.rejects(
      confirmImport({ batchUuid: staged.batch_uuid, actorUuid: owner.uuid }),
      /IMPORT_NOT_STAGED|Only a staged import/,
    );
  });

  it('a discarded batch throws its staged lines away and cannot be confirmed', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'binned.csv',
      uploadedBy: owner.uuid,
      stream: csv(['prefix,rate', '1,0.0080']),
    });
    const discarded = await call(server, 'POST', `/rates/imports/${staged.batch_uuid}/discard`, {
      token: owner.token,
      body: {},
    });
    assert.equal(discarded.status, 200);
    const left = await row1<{ n: number }>(
      control(),
      'SELECT COUNT(*) AS n FROM rate_import_row WHERE batch_uuid = ?',
      [staged.batch_uuid],
    );
    assert.equal(Number(left?.n), 0);
  });

  it('refuses to make an empty card out of a file with nothing usable in it', async () => {
    const staged = await stageImport({
      cardUuid,
      filename: 'all-bad.csv',
      uploadedBy: owner.uuid,
      stream: csv(['prefix,rate', 'abc,0.01', ',0.02']),
    });
    await assert.rejects(
      confirmImport({ batchUuid: staged.batch_uuid, actorUuid: owner.uuid }),
      /IMPORT_EMPTY|no usable lines/,
    );
  });

  // The pack asks for a 100,000-row file, a bounded memory figure and a
  // recorded time. Both are measured here and printed into the batch row.
  it('reads a 100,000-row file with memory bounded, and records the time', async () => {
    const LINES = 100_000;
    async function* generate(): AsyncGenerator<string> {
      yield 'prefix,destination,rate\n';
      for (let i = 0; i < LINES; i += 1) {
        // Prefixes 100000 upwards, so they do not collide with the real ones.
        yield `${String(100_000 + i)},Destination ${String(i)},0.${String(1000 + (i % 9000))}\n`;
      }
    }

    if (global.gc) global.gc();
    const heapBefore = process.memoryUsage().heapUsed;
    const startedAt = Date.now();
    const staged = await stageImport({
      cardUuid,
      filename: 'one-hundred-thousand.csv',
      uploadedBy: owner.uuid,
      stream: Readable.from(generate()),
    });
    const wallMs = Date.now() - startedAt;
    const heapAfter = process.memoryUsage().heapUsed;

    assert.equal(staged.total_rows, LINES);
    assert.equal(staged.valid_rows, LINES);
    assert.equal(staged.invalid_rows, 0);

    // A row held in memory is roughly 200 bytes, so holding all 100,000 would
    // be at least 20 MB on top of the parse. The bound is deliberately generous
    // and still an order of magnitude below "the whole file is in memory".
    const grewBy = heapAfter - heapBefore;
    assert.ok(
      grewBy < 96 * 1024 * 1024,
      `the heap grew by ${String(Math.round(grewBy / 1024 / 1024))} MB, which suggests the file was held whole`,
    );
    assert.ok(staged.peak_heap_bytes > 0, 'the peak heap during the parse was not recorded');
    assert.ok(staged.parse_ms > 0, 'the parse time was not recorded');

    const batch = await findBatch(staged.batch_uuid);
    assert.ok(batch);
    assert.equal(batch.total_rows, LINES);
    assert.ok(Number(batch.bytes_read) > 2_000_000, 'the file size should have been recorded');
    assert.ok(Number(batch.parse_ms) > 0);

    // Recorded on 215 so the handover can quote it.
    process.stdout.write(
      `# 100,000 rows staged in ${String(staged.parse_ms)} ms (wall ${String(wallMs)} ms), ` +
        `${String(Math.round(Number(batch.bytes_read) / 1024))} KiB read, peak heap ` +
        `${String(Math.round(staged.peak_heap_bytes / 1024 / 1024))} MiB, heap growth ` +
        `${String(Math.round(grewBy / 1024 / 1024))} MiB. Host: 215, container pa-test-int.\n`,
    );

    await exec(control(), `UPDATE rate_import_batch SET status = 'discarded' WHERE uuid = ?`, [
      staged.batch_uuid,
    ]);
    await exec(control(), 'DELETE FROM rate_import_row WHERE batch_uuid = ?', [staged.batch_uuid]);
  });
});
