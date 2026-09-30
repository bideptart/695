/* src/lib/c12-api.ts - the probe, and the envelope every C12 screen reads
 * its answer out of.
 *
 * WHY THIS EXISTS
 *
 * Two silent failures live in this one file, and neither shows up anywhere
 * else:
 *
 *   1. THE PROBE'S STATUS MAP. A 404 means "not deployed" and a 403 means
 *      "deployed, and your role may not read it". Getting those the wrong way
 *      round is either six screens greyed out after a successful deploy, or
 *      six controls that look live and die in a 404 an admin cannot act on.
 *
 *   2. THE ENVELOPE. default-api's BaseController.sendSuccess answers
 *      `{ success, data: { message, result } }` - the payload is TWO levels
 *      down. Reading `response.data.data` gets `{ message, result }`, an
 *      object with none of the fields asked for, and every read comes back
 *      `undefined` with no error raised anywhere. This lane found exactly that
 *      in the shipped `readCompanyCallerIdName` and `readNextFreeExtension`:
 *      the company caller-ID screen would have shown an empty field however
 *      many times the name had been saved.
 *
 * The envelope below is not invented. It is the shape read off
 * /var/www/prod/default-api/dist/controllers/BaseController.js on
 * 104.194.8.181, read-only, 21 September 2026, lines 127-138.
 *
 * The module is compiled by esbuild at the moment this runs, with
 * @/services/api aliased to a stub that records what was called and answers
 * what the test says to - so what is under test is the real file, not a copy
 * of its logic.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const SOURCE = path.join(REPO, 'src/lib/c12-api.ts');

if (!fs.existsSync(SOURCE)) {
  console.error('REFUSED: src/lib/c12-api.ts is missing.');
  process.exit(2);
}
const esbuild = path.join(REPO, 'node_modules/.bin/esbuild');
if (!fs.existsSync(esbuild)) {
  console.error('REFUSED: no esbuild to compile c12-api.ts with.');
  process.exit(2);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'c12-api-'));

/* The stub for @/services/api. Every C12 call records itself and answers from
   `next`, so a test sets the server's reply and then reads what the module
   made of it. */
const stubPath = path.join(scratch, 'api-stub.js');

/* Named one by one rather than through a Proxy: esbuild's interop copies the
   module's OWN property names, and a Proxy with no ownKeys trap has none - so
   every import would arrive undefined and every test would fail for the wrong
   reason. This list is also a check in itself: c12-api.ts importing something
   that is not here fails the build below. */
const API_NAMES = [
  'c12GetCompanyCallerIdName', 'c12SaveCompanyCallerIdName', 'c12SaveNumberCallerIdName',
  'c12NextFreeExtension', 'c12CheckExtension', 'c12SetExtension', 'c12ExtensionPool',
  'c12SetPersonManager', 'c12SearchManagers', 'c12PeopleByManager',
  'c12SaveOfficeRange', 'c12MakeDefaultOffice',
  'c12ContactCentreLicences', 'c12CheckRoster', 'c12Rooms',
];
fs.writeFileSync(stubPath, `
global.__C12API = global.__C12API || { calls: [], next: null, fail: null };
const S = global.__C12API;
const call = (name) => async (...args) => {
  S.calls.push({ name, args });
  if (S.fail) { const error = S.fail; S.fail = null; throw error; }
  const answer = S.next;
  S.next = null;
  return answer;
};
${API_NAMES.map((name) => `exports.${name} = call('${name}');`).join('\n')}
`);

const built = path.join(scratch, 'c12-api.build.cjs');
execFileSync(esbuild, [
  SOURCE,
  '--bundle',
  '--platform=node',
  '--format=cjs',
  `--alias:@/services/api=${stubPath}`,
  `--outfile=${built}`,
], { stdio: 'pipe' });

const api = require(built);
const S = global.__C12API;

let passed = 0;
let failed = 0;
const ok = (label, fn) => {
  try {
    const result = fn();
    if (result && typeof result.then === 'function') return result.then(
      () => { passed += 1; console.log(`  ok   ${label}`); },
      (error) => { failed += 1; console.log(`  FAIL ${label}: ${error && error.message}`); },
    );
    passed += 1;
    console.log(`  ok   ${label}`);
    return Promise.resolve();
  } catch (error) {
    failed += 1;
    console.log(`  FAIL ${label}: ${error && error.message}`);
    return Promise.resolve();
  }
};

/** default-api's real success envelope, from BaseController.sendSuccess. */
const envelope = (payload) => ({ data: { success: true, data: { message: 'Success', result: payload } } });
/** A refusal, as sendError builds it. */
const refusal = (status, message, data) => ({ response: { status, data: { success: false, message, data } } });

(async () => {
  console.log('c12-api: the probe and the envelope');

  /* ---- The envelope ------------------------------------------------------ */

  await ok('the payload comes out of the REAL envelope, two levels down', () => {
    const payload = api.c12Payload(envelope({ name: 'Acme Telecom', source: 'company' }));
    assert.strictEqual(payload.name, 'Acme Telecom');
    assert.strictEqual(payload.source, 'company');
  });

  await ok('MUTANT: reading one level down, the way the shipped code did, finds nothing', () => {
    /* This is the bug, written out. If `c12Payload` ever regresses to this,
       the assertions above start failing rather than quietly returning ''. */
    const wrong = envelope({ name: 'Acme Telecom' })?.data?.data;
    assert.strictEqual(wrong.name, undefined, 'the envelope no longer has the shape this bug needed');
    assert.ok('result' in wrong, 'the envelope is not the BaseController one');
  });

  await ok('an answer with no wrapper still reads', () => {
    assert.strictEqual(api.c12Payload({ data: { name: 'Plain' } }).name, 'Plain');
    assert.strictEqual(api.c12Payload({ name: 'Barest' }).name, 'Barest');
  });

  await ok('readCompanyCallerIdName gets the name the server sent', async () => {
    S.next = envelope({ name: 'Acme Telecom UK', source: 'company', caveat: 'x' });
    const read = await api.readCompanyCallerIdName();
    assert.strictEqual(read.name, 'Acme Telecom UK');
    assert.strictEqual(read.source, 'company');
  });

  await ok('readNextFreeExtension gets the number, and null when there is none', async () => {
    S.next = envelope({ extension: '1207', partial: false });
    assert.strictEqual(await api.readNextFreeExtension(null), '1207');
    S.next = envelope({ extension: null, partial: true, message: 'x' });
    assert.strictEqual(await api.readNextFreeExtension(null), null);
  });

  await ok('searchManagers reads the candidates, and an empty answer is an empty list', async () => {
    S.next = envelope({ candidates: [{ uuid: 'u-1', name: 'Ada', is_current: true }], total: 1, truncated: false });
    const found = await api.searchManagers('u-2', '');
    assert.strictEqual(found.candidates.length, 1);
    assert.strictEqual(found.candidates[0].name, 'Ada');
    S.next = envelope({});
    assert.deepStrictEqual((await api.searchManagers('u-2', 'zzz')).candidates, []);
  });

  await ok('readPeopleByManager keeps the Unassigned label the server chose', async () => {
    S.next = envelope({ groups: [{ manager_uuid: null, label: 'Unassigned', people: [] }], unassigned_label: 'Unassigned', total: 4 });
    const grouped = await api.readPeopleByManager();
    assert.strictEqual(grouped.unassigned_label, 'Unassigned');
    assert.strictEqual(grouped.total, 4);
    /* CONTROL: the label is read, not hard-coded - a server that renamed it
       would be followed. */
    S.next = envelope({ groups: [], unassigned_label: 'Nobody yet', total: 0 });
    assert.strictEqual((await api.readPeopleByManager()).unassigned_label, 'Nobody yet');
  });

  await ok('readRooms and readContactCentreLicences read their own shapes', async () => {
    S.next = envelope({ rooms: [{ uuid: 'dev-1', label: 'Boardroom', sip_username: '2050_p1' }] });
    assert.strictEqual((await api.readRooms(null)).length, 1);
    S.next = envelope({ summary: '3 of 5 contact-centre licences in use.', used: 3, licensed: 5 });
    const seats = await api.readContactCentreLicences();
    assert.strictEqual(seats.summary, '3 of 5 contact-centre licences in use.');
    assert.strictEqual(seats.licensed, 5);
  });

  /* ---- The probe --------------------------------------------------------- */

  await ok('the probe reads 404 and 501 as NOT DEPLOYED', async () => {
    for (const status of [404, 501]) {
      api.resetC12Probe();
      S.fail = refusal(status, 'Not found');
      const answer = await api.probeC12();
      assert.strictEqual(answer.present, false, `a ${status} read as present`);
      assert.strictEqual(answer.reason, 'not_deployed');
    }
  });

  await ok('the probe reads 401 and 403 as PRESENT - the route is plainly there', async () => {
    for (const status of [401, 403]) {
      api.resetC12Probe();
      S.fail = refusal(status, 'Your role does not allow this.');
      const answer = await api.probeC12();
      assert.strictEqual(answer.present, true, `a ${status} read as absent`);
      assert.strictEqual(answer.reason, 'present');
    }
  });

  await ok('the probe reads a 500 and a network failure as ABSENT, which understates on purpose', async () => {
    api.resetC12Probe();
    S.fail = refusal(500, 'Internal');
    assert.strictEqual((await api.probeC12()).reason, 'unreachable');
    api.resetC12Probe();
    S.fail = Object.assign(new Error('Network Error'), { response: undefined });
    const answer = await api.probeC12();
    assert.strictEqual(answer.present, false);
    assert.strictEqual(answer.reason, 'unreachable');
  });

  await ok('a success is PRESENT', async () => {
    api.resetC12Probe();
    S.next = envelope({ name: '', source: 'none' });
    assert.deepStrictEqual(await api.probeC12(), { present: true, reason: 'present' });
  });

  await ok('the probe asks once and is remembered until it is reset', async () => {
    api.resetC12Probe();
    S.calls.length = 0;
    S.next = envelope({ name: '' });
    await api.probeC12();
    await api.probeC12();
    await api.probeC12();
    assert.strictEqual(S.calls.length, 1, `the probe asked ${S.calls.length} times`);
    /* CONTROL: after a reset it really does ask again. */
    api.resetC12Probe();
    S.next = envelope({ name: '' });
    await api.probeC12();
    assert.strictEqual(S.calls.length, 2);
  });

  /* ---- Refusals ---------------------------------------------------------- */

  await ok('409 is a conflict, 422 is a bad value, 404 is absent - and they do not overlap', () => {
    const conflict = refusal(409, 'x', { code: 'IN_USE' });
    const invalid = refusal(422, 'x', { code: 'RESERVED' });
    const absent = refusal(404, 'x');
    assert.strictEqual(api.isC12Conflict(conflict), true);
    assert.strictEqual(api.isC12Invalid(conflict), false);
    assert.strictEqual(api.isC12Absent(conflict), false);
    assert.strictEqual(api.isC12Invalid(invalid), true);
    assert.strictEqual(api.isC12Conflict(invalid), false);
    assert.strictEqual(api.isC12Absent(absent), true);
    assert.strictEqual(api.isC12Conflict(absent), false);
  });

  await ok('the refusal code and the holder come back off the server\'s own answer', () => {
    const error = refusal(409, '1200 is already used by Ada Adams.', {
      code: 'IN_USE',
      holder: { kind: 'person', name: 'Ada Adams', extension: '1200' },
    });
    assert.strictEqual(api.c12RefusalCode(error), 'IN_USE');
    assert.deepStrictEqual(api.c12RefusalHolder(error), { kind: 'person', name: 'Ada Adams', extension: '1200' });
    /* CONTROL: a refusal with no holder answers null rather than a blank
       person, which a screen would render as an unnamed accusation. */
    assert.strictEqual(api.c12RefusalHolder(refusal(422, 'x', { code: 'RESERVED' })), null);
    assert.strictEqual(api.c12RefusalCode(refusal(422, 'x')), null);
  });

  await ok('describeC12Error prefers the SERVER\'s sentence over anything written here', () => {
    const named = refusal(409, 'That would make a loop in the reporting line: Cara → Ada → Ben.');
    assert.strictEqual(
      api.describeC12Error(named, 'The manager could not be saved.'),
      'That would make a loop in the reporting line: Cara → Ada → Ben.',
    );
    /* A status with no message falls back, and says which status. */
    assert.strictEqual(
      api.describeC12Error({ response: { status: 500, data: {} } }, 'The manager could not be saved.'),
      'The manager could not be saved. (500)',
    );
    /* No status at all is a connection, not a refusal, and must not read as
       one: "nothing was changed" is the part an admin needs. */
    assert.match(api.describeC12Error(new Error('Network Error'), 'x'), /Nothing was changed/);
  });

  await ok('checkRoster turns the server\'s 409 into an answer rather than a throw', async () => {
    S.fail = refusal(409, 'No contact-centre licences left — 5 of 5 in use. Adding 1 more would need 6.', {
      code: 'NO_LICENCES', used: 5, licensed: 5,
    });
    const verdict = await api.checkRoster('q-1', ['u-6']);
    assert.strictEqual(verdict.ok, false);
    assert.strictEqual(verdict.message, 'No contact-centre licences left — 5 of 5 in use. Adding 1 more would need 6.');
    assert.strictEqual(verdict.licensed, 5);
    /* CONTROL: an allowed roster answers ok. */
    S.next = envelope({ ok: true, used: 3, licensed: 5, summary: '3 of 5 contact-centre licences in use.' });
    assert.strictEqual((await api.checkRoster('q-1', ['u-6'])).ok, true);
  });

  await ok('a 500 from checkRoster is NOT turned into a refusal', async () => {
    S.fail = refusal(500, 'Internal');
    await assert.rejects(() => api.checkRoster('q-1', ['u-6']));
  });

  /* ---- The label --------------------------------------------------------- */

  await ok('the not-yet label is in ONE place, so no screen can write a softer one', () => {
    assert.strictEqual(api.NOT_YET_LABEL, 'Available after the next release');
    const screens = execFileSync('grep', ['-rl', 'NOT_YET_LABEL', path.join(REPO, 'src')], { encoding: 'utf8' })
      .trim().split('\n').filter(Boolean);
    assert.ok(screens.length >= 2, 'no screen imports the label');
  });

  fs.rmSync(scratch, { recursive: true, force: true });
  console.log(`c12-api: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(`REFUSED: ${error && error.stack}`);
  process.exit(2);
});
