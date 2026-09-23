/* The server twin must answer exactly as the tested module does.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS TEST EXISTS
 *
 * `personOfficeTransfer.js` is a hand-written CommonJS twin of the lane P half
 * of `src/lib/person-transfer.ts`. A twin is the right shape here — the dist is
 * compiled JavaScript and cannot import a .ts file — but a hand-written twin
 * is also the classic way two halves of one rule drift apart, and when they do
 * the screen offers a move the server refuses, or refuses one the server would
 * have allowed. Both are the failure this lane exists to remove.
 *
 * So the twin is not reviewed by eye. Every case below is run through BOTH
 * implementations and the two answers are compared field for field. A drift in
 * the order of the checks, in a status code, or in a single sentence fails
 * here.
 *
 * Run:  node backend-patches/default-api/person-office-transfer/tests/parity.test.cjs
 * It compiles the TypeScript into a scratch directory itself, so it never reads
 * a checked-in build artefact.
 */
const { mkdtempSync, rmSync, copyFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');

const root = resolve(__dirname, '../../../..');
const scratch = mkdtempSync(join(tmpdir(), 'person-office-transfer-parity-'));

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  ts   ${b}\n  dist ${a}`);
  }
};
const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

try {
  const build = join(scratch, 'person-transfer.build.cjs');
  const esbuild = spawnSync(
    join(root, 'node_modules/.bin/esbuild'),
    ['src/lib/person-transfer.ts', '--bundle', '--platform=node', '--format=cjs', `--outfile=${build}`],
    { cwd: root, stdio: 'inherit' },
  );
  if (esbuild.status !== 0) throw new Error('esbuild failed');

  const ts = require(build);

  /* The twin is named `.js` because that is what it is called in the dist on
     181, where default-api's package.json is CommonJS. THIS repository sets
     "type": "module", so a `.js` file here is read as an ES module and
     `exports` is not defined. Copying it to a `.cjs` name in scratch loads the
     exact same bytes under the module system it was written for — it is not a
     second copy to keep in step. */
  const twinSource = join(__dirname, '..', 'personOfficeTransfer.js');
  const twin = join(scratch, 'personOfficeTransfer.cjs');
  copyFileSync(twinSource, twin);
  const dist = require(twin);

  /* ------------------------------------------------------------- fixtures */

  const CO = 'company-acme';
  const LONDON = { uuid: 'site-london', name: 'London', country: 'GB', price_level: '1', company_uuid: CO };
  const LEEDS = { uuid: 'site-leeds', name: 'Leeds', country: 'GB', price_level: '1', company_uuid: CO };
  const AUSTIN = { uuid: 'site-austin', name: 'Austin', country: 'US', price_level: '1', company_uuid: CO };
  const RIVAL = { uuid: 'site-rival', name: 'Rival', country: 'GB', company_uuid: 'company-rival' };

  const SAM = {
    uuid: 'user-sam',
    first_name: 'Sam',
    last_name: 'Okoro',
    email: 'sam@example.com',
    site_uuid: 'site-london',
    status: 'ACTIVE',
    deleted_at: null,
    company_uuid: CO,
    updated_at: '2026-09-20T09:00:00Z',
  };
  const FRESH = { site_uuid: 'site-london', updated_at: '2026-09-20T09:00:00Z' };
  const NUMBER = [{ did_number: '+442071234567', site_uuid: 'site-london', country: 'GB' }];

  const owner = { uuid: 'user-owner', company_uuid: CO, systemRole: 'ADMIN' };
  const mgr = (...sites) => ({
    uuid: 'user-manager',
    company_uuid: CO,
    systemRole: 'MANAGER',
    scope: { level: 'location', location_uuids: sites },
  });

  /* Every branch of decideOfficeTransfer, named by the branch it exercises, so
     a failure says which rule drifted rather than "case 7". */
  const CASES = {
    'allowed, owner': { caller: owner, person: SAM, destination: LEEDS, expected: FRESH },
    'allowed, manager holding both ends': { caller: mgr('site-london', 'site-leeds'), person: SAM, destination: LEEDS, expected: FRESH },
    'allowed, manager made company-wide': { caller: { ...mgr(), scope: { level: 'company' } }, person: SAM, destination: LEEDS, expected: FRESH },
    'unresolved caller': { caller: { ...owner, systemRole: '' }, person: SAM, destination: LEEDS, expected: FRESH },
    'no person': { caller: owner, person: {}, destination: LEEDS, expected: FRESH },
    'no destination': { caller: owner, person: SAM, destination: null, expected: FRESH },
    'destination with blank uuid': { caller: owner, person: SAM, destination: { uuid: '  ', company_uuid: CO }, expected: FRESH },
    'caller with no company': { caller: { ...owner, company_uuid: '' }, person: SAM, destination: LEEDS, expected: FRESH },
    'person in another company': { caller: owner, person: { ...SAM, company_uuid: 'company-rival' }, destination: LEEDS, expected: FRESH },
    'destination in another company': { caller: owner, person: SAM, destination: RIVAL, expected: FRESH },
    'destination with no company established': { caller: owner, person: SAM, destination: { uuid: 'site-x', name: 'X' }, expected: FRESH },
    'agent': { caller: { ...owner, systemRole: 'AGENT' }, person: SAM, destination: LEEDS, expected: FRESH },
    'supervisor': { caller: { ...owner, systemRole: 'SUPERVISOR' }, person: SAM, destination: LEEDS, expected: FRESH },
    'moving yourself': { caller: { ...owner, uuid: 'user-sam' }, person: SAM, destination: LEEDS, expected: FRESH },
    'manager with no scope': { caller: { uuid: 'm', company_uuid: CO, systemRole: 'MANAGER' }, person: SAM, destination: LEEDS, expected: FRESH },
    'manager with null scope': { caller: { uuid: 'm', company_uuid: CO, systemRole: 'MANAGER', scope: null }, person: SAM, destination: LEEDS, expected: FRESH },
    'scope at an unknown level': { caller: { uuid: 'm', company_uuid: CO, systemRole: 'MANAGER', scope: { level: 'galaxy' } }, person: SAM, destination: LEEDS, expected: FRESH },
    'group admin': { caller: { uuid: 'g', company_uuid: CO, systemRole: 'SUB-ADMIN', scope: { level: 'group', group_uuids: ['g1'] } }, person: SAM, destination: LEEDS, expected: FRESH },
    'scope covering nowhere': { caller: mgr(), person: SAM, destination: LEEDS, expected: FRESH },
    'source outside scope': { caller: mgr('site-leeds'), person: SAM, destination: LEEDS, expected: FRESH },
    'destination outside scope': { caller: mgr('site-london'), person: SAM, destination: LEEDS, expected: FRESH },
    'person with no office, location admin': { caller: mgr('site-london', 'site-leeds'), person: { ...SAM, site_uuid: '' }, destination: LEEDS, expected: { site_uuid: '', updated_at: SAM.updated_at } },
    'plan excludes': { caller: owner, person: SAM, destination: LEEDS, expected: FRESH, planAllowsTransfer: false },
    'person removed': { caller: owner, person: { ...SAM, deleted_at: '2026-09-19T10:00:00Z' }, destination: LEEDS, expected: FRESH },
    'same office': { caller: owner, person: SAM, destination: LONDON, expected: FRESH },
    'cross-border unconfirmed': { caller: owner, person: SAM, destination: AUSTIN, source: LONDON, numbers: NUMBER, expected: FRESH },
    'cross-border confirmed': { caller: owner, person: SAM, destination: AUSTIN, source: LONDON, numbers: NUMBER, expected: FRESH, confirmReleaseNumbers: true },
    'cross-border with no number': { caller: owner, person: SAM, destination: AUSTIN, source: LONDON, numbers: [], expected: FRESH },
    'destination with no country recorded': { caller: owner, person: SAM, destination: { uuid: 'site-x', name: 'X', company_uuid: CO }, source: LONDON, numbers: NUMBER, expected: FRESH },
    'stale office': { caller: owner, person: SAM, destination: LEEDS, expected: { site_uuid: 'site-leeds' } },
    'stale timestamp': { caller: owner, person: SAM, destination: LEEDS, expected: { site_uuid: 'site-london', updated_at: '2026-09-19T00:00:00Z' } },
    'no precondition at all': { caller: owner, person: SAM, destination: LEEDS, expected: null },
    'precondition waived on purpose': { caller: owner, person: SAM, destination: LEEDS, expected: null, requirePrecondition: false },
    'office alone is enough': { caller: owner, person: SAM, destination: LEEDS, expected: { site_uuid: 'site-london' } },
    'timestamp alone is enough': { caller: owner, person: SAM, destination: LEEDS, expected: { updated_at: SAM.updated_at } },
    'permission is named before staleness': { caller: mgr('site-london'), person: SAM, destination: LEEDS, expected: { site_uuid: 'site-leeds' } },
  };

  const reasons = new Set();
  Object.entries(CASES).forEach(([name, input]) => {
    const a = ts.decideOfficeTransfer(input);
    const b = dist.decideOfficeTransfer(input);
    is(`decide: ${name}`, b, a);
    reasons.add(a.reason);
  });

  /* The cases above are not vacuous: they reach most of the reason table, and
     they reach BOTH an allowed answer and a refused one. A parity suite that
     only ever compared two refusals would pass on a twin that refuses
     everything. */
  ok('the cases reach an allowed answer', reasons.has('allowed'));
  ok('and many distinct refusals', reasons.size >= 15);

  /* The refusal sentences are the user-visible half and drift most easily. */
  is('every refusal sentence is identical', dist.TRANSFER_DENY_MESSAGES, ts.TRANSFER_DENY_MESSAGES);
  is('the history sentence is identical', dist.TRANSFER_HISTORY_NOTE, ts.TRANSFER_HISTORY_NOTE);
  is('the settings key list is identical', dist.PERSON_SETTINGS_KEYS, [...ts.PERSON_SETTINGS_KEYS]);
  is('the write order is identical', dist.TRANSFER_STAGE_ORDER, ts.TRANSFER_STAGE_ORDER);

  /* Idempotency. */
  [
    {},
    { transferRequestUuid: 'r1', priorSucceeded: true, personAtDestination: true },
    { transferRequestUuid: 'r2', priorSucceeded: false, personAtDestination: true },
    { transferRequestUuid: 'r3', priorSucceeded: false, personAtDestination: false },
    { transferRequestUuid: 'r4', priorSucceeded: true, personAtDestination: false },
  ].forEach((input, index) => {
    is(`idempotency case ${index}`, dist.decideTransferIdempotency(input), ts.decideTransferIdempotency(input));
  });

  /* Failure reporting, including the rollback that fails. */
  [null, 'numbers', 'devices', 'person', 'audit'].forEach((stage) => {
    [false, true].forEach((rollbackFailed) => {
      const options = { rollbackFailed, who: 'Sam Okoro' };
      is(
        `failure: ${stage || 'clean'}${rollbackFailed ? ' with a failed rollback' : ''}`,
        dist.reportTransferFailure(stage, options),
        ts.reportTransferFailure(stage, options),
      );
    });
  });

  /* The preview. The TS takes a TransferContext; the twin takes the flat shape
     the controller already has to hand. Same answer either way. */
  {
    const devices = [
      { uuid: 'dev-1', label: 'Sam desk phone', site_uuid: 'site-london' },
      { uuid: 'dev-2', label: 'Spare handset', site_uuid: 'site-london' },
    ];
    const memberships = [{ uuid: 'q1', name: 'London Sales', site_uuid: 'site-london', kind: 'queue' }];
    const tsPreview = ts.previewTransfer(
      { person: SAM, from: LONDON, to: LEEDS, numbers: NUMBER, devices, memberships },
      ['dev-1'],
    );
    const distPreview = dist.previewTransfer({
      person: SAM,
      source: LONDON,
      destination: LEEDS,
      numbers: NUMBER,
      devices,
      memberships,
      movingDeviceUuids: ['dev-1'],
    });
    is('the preview is identical', distPreview, tsPreview);
    ok('and it is not an empty preview', tsPreview.rows.length >= 5);
  }

  /* A NEGATIVE CONTROL for the whole suite: a deliberately wrong answer must
     fail the same comparison the cases above pass. Without this, a comparison
     bug would make every assertion above pass silently. */
  {
    const before = failed;
    const original = console.error;
    console.error = () => {};
    is('NEGATIVE CONTROL (expected to fail)', { ok: true }, { ok: false });
    console.error = original;
    if (failed === before + 1) {
      failed -= 1;
      passed += 1;
    } else {
      console.error('FAIL the comparison does not detect a difference at all');
    }
  }

  console.log(`person-office-transfer parity: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
