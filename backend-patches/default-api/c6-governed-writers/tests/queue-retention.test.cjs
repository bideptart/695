/* Contact-centre voicemail retention, driven against C10's REAL module.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE
 *
 * `voicemailRetentionRules.js` is not a stand-in: it is the file C10's own
 * patcher installs, found by reading RULES_SOURCE out of that patcher rather
 * than by a second hard-coded path, and md5 checked on the way in. Nothing
 * here reads another branch: a fresh single-branch clone has every byte.
 *
 * The RetentionSweepService bytes are real too: the suite runs C10's patcher
 * and then this package's over a copy of the live file off 181, and asserts the
 * result parses and carries both markers.
 *
 * MongoDB is a stand-in, because the fail-safe case is "the database is
 * unreachable" and a test that needs a reachable database cannot express it.
 *
 * -----------------------------------------------------------------------------
 * THE SPECIFICATION'S OWN TEST, WITH ITS CONTROL
 *
 *   company 30 days, one contact centre 365  -> its message survives day 31
 *   CONTROL: a personal mailbox message on the same day               -> purged
 *   legal hold                                          -> beats both of those
 *
 * Every kept case is paired with a purged case of the same shape, because a
 * resolver that keeps everything passes a suite of keeps.
 */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const PKG = path.join(__dirname, '..');
const REPO = path.join(PKG, '..', '..', '..');

const C10_DIR = path.join(REPO, 'backend-patches', 'c10-voicemail-levels');
const C10_PATCHER = path.join(C10_DIR, 'patchers', 'patch_default_api_retention_sweep.py');
const C10_RULES_MD5 = '7987759224da77813ec04901128988f5';
const C10_SWEEP_MD5 = 'a5a6899d99ba40c902a0b7999b9c4db6';
const POST_C10_SWEEP_MD5 = 'f0ab7a38c5f7c4330a054e0b45ddf961';

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const md5 = (buffer) => crypto.createHash('md5').update(buffer).digest('hex');

/** A file out of the C10 package in THIS tree. No other branch is read. */
const fromC10 = (rel) => fs.readFileSync(path.join(C10_DIR, rel));

/* The rules module is found by reading the patcher's own RULES_SOURCE, so the
   file proved here is by construction the file the patcher installs. */
const rulesSourcePath = (() => {
  const text = fs.readFileSync(C10_PATCHER, 'utf8');
  const line = /^RULES_SOURCE\s*=\s*os\.path\.join\(\s*HERE\s*,\s*([^)]+)\)/m.exec(text);
  if (!line) throw new Error(`no RULES_SOURCE in ${C10_PATCHER}`);
  const parts = [...line[1].matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] ?? m[2]);
  return path.resolve(path.dirname(C10_PATCHER), ...parts);
})();

/* ---- 1. C10's module, loaded as C10 installs it ------------------------- */

const c10Source = fs.readFileSync(rulesSourcePath);
ok('the rules module is read from the path C10’s patcher installs from', rulesSourcePath.startsWith(C10_DIR + path.sep));
is('C10’s rules module is the one this package was written against', md5(c10Source), C10_RULES_MD5);

/* Both modules are CommonJS written for default-api's dist, and THIS repository
   is "type": "module" - so they are compiled as CommonJS explicitly rather than
   required, which would make node read them as ES modules on their extension.
   default-api has no "type": "module", so plain `require` is right there. */
const loadCommonJs = (where, source) => {
  const module_ = new Module(where, null);
  module_.filename = where;
  module_.paths = Module._nodeModulePaths(path.dirname(where));
  module_._compile(source, where);
  return module_.exports;
};

const c10 = loadCommonJs(path.join(os.tmpdir(), 'voicemailRetentionRules.js'), c10Source.toString('utf8'));
ok('and it exports the half this package delegates to', typeof c10.shouldPurge === 'function' && typeof c10.levelsForMailbox === 'function');

const QUEUE_PATH = path.join(PKG, 'src', 'queueMailboxRetention.js');
const queue = loadCommonJs(QUEUE_PATH, fs.readFileSync(QUEUE_PATH, 'utf8'));

/* ---- 2. The snapshot the specification's test describes ---------------- */

const DAYS = (n) => ({ mode: 'days', days: n });
const now = new Date('2026-09-21T00:00:00Z');
const ageDays = (n) => new Date(now.getTime() - n * 86400 * 1000).toISOString();

/** company 30 days; one office; one contact centre on 365; one person. */
const snapshotWith = ({ queues, unreadable = null, companyLocked = false, officeRetention = null } = {}) =>
  queue.mergeQueues(
    {
      company: DAYS(30),
      companyLocked,
      offices: { 'site-1': { retention: officeRetention, locked: false } },
      groups: {},
      people: { 200: { site_uuid: 'site-1', retention: null } },
      companyHold: null,
      mailboxHolds: {},
      unreadable: [],
    },
    { queues: queues ?? { 700: { site_uuid: 'site-1', retention: DAYS(365), hold: null } }, unreadable },
  );

const message = (extension, days) => ({ id: `${extension}-${days}`, vm_target_extension: extension, start_stamp: ageDays(days) });

/* ---- 3. THE SPECIFICATION'S TEST --------------------------------------- */

{
  const snapshot = snapshotWith();

  const centre = queue.shouldPurge(message('700', 31), snapshot, c10, now);
  ok('THE SPEC: a contact centre on 365 keeps its day-31 message', centre.purge === false);
  is('THE SPEC: and the contact centre is named as the level that decided', centre.source, 'contact_centre');
  is('THE SPEC: with its own rule', centre.rule, DAYS(365));

  /* THE CONTROL, same day, same company, a PERSONAL mailbox. If this one were
     kept too, the case above would prove nothing about the contact centre. */
  const person = queue.shouldPurge(message('200', 31), snapshot, c10, now);
  ok('THE CONTROL: a personal mailbox message on day 31 IS purged', person.purge === true);
  is('THE CONTROL: decided at the company level', person.source, 'company');

  /* And the contact centre is not simply keeping everything. */
  const old = queue.shouldPurge(message('700', 400), snapshot, c10, now);
  ok('a contact centre message past 365 days IS purged', old.purge === true);
  is('also named as the contact centre', old.source, 'contact_centre');
}

/* ---- 4. LEGAL HOLD BEATS BOTH ------------------------------------------ */

{
  const held = snapshotWith({
    queues: {
      700: { site_uuid: 'site-1', retention: DAYS(365), hold: { scope: 'mailbox', mailbox: '700', reason: 'a claim' } },
    },
  });
  const verdict = queue.shouldPurge(message('700', 400), held, c10, now);
  ok('a legal hold keeps a contact-centre message past its own retention', verdict.purge === false);
  is('and says so', verdict.source, 'hold');
  ok('naming the reason', verdict.reason.includes('a claim'));

  /* CONTROL: the identical mailbox with the hold released IS purged. */
  const released = snapshotWith();
  ok('CONTROL: with the hold released the same message is purged', queue.shouldPurge(message('700', 400), released, c10, now).purge === true);

  /* A hold on a PERSONAL mailbox works the same way, through C10's own path. */
  const personHeld = snapshotWith();
  personHeld.mailboxHolds['200'] = { scope: 'mailbox', mailbox: '200', reason: 'a claim' };
  ok('a hold on a personal mailbox keeps its day-31 message too', queue.shouldPurge(message('200', 31), personHeld, c10, now).purge === false);
}

/* ---- 5. THE FAIL-SAFE: Mongo unreachable ------------------------------- */

{
  const dark = snapshotWith({ queues: {}, unreadable: 'connection timed out', officeRetention: DAYS(90) });

  const unknown = queue.shouldPurge(message('700', 400), dark, c10, now);
  ok('FAIL-SAFE: an unknown mailbox is NOT purged while Mongo is dark', unknown.purge === false);
  is('FAIL-SAFE: and it is reported as skipped', unknown.skipped, true);
  is('FAIL-SAFE: at the LONGER of office and company, not the shorter', unknown.rule, DAYS(90));
  ok('FAIL-SAFE: the reason names Mongo', unknown.reason.includes('connection timed out'));
  ok('FAIL-SAFE: and says it was skipped this run', unknown.reason.includes('skipped this run'));

  /* THE CONTROL, and the thing that makes this a NARROW fail-safe rather than a
     company-wide halt: a KNOWN person's mailbox still resolves and is still
     purged. Mongo has nothing to say about it. Its office is left unset here,
     because person 200 DOES belong to site-1 and a 90-day office rule would
     keep its day-31 message for an honest reason that has nothing to do with
     the fail-safe this case is about. */
  const darkNoOffice = snapshotWith({ queues: {}, unreadable: 'connection timed out' });
  const person = queue.shouldPurge(message('200', 31), darkNoOffice, c10, now);
  ok('CONTROL: a known person is still judged while Mongo is dark', person.purge === true);
  ok('CONTROL: and is not marked skipped', !person.skipped);
  /* And the same person IS kept when their own office says so, which proves the
     purge above is a decision and not an inability to see the office at all. */
  ok(
    'CONTROL: the same person is kept when their office keeps longer',
    queue.shouldPurge(message('200', 31), dark, c10, now).purge === false,
  );

  /* A hold still wins over the uncertainty, so a held mailbox reports the hold
     rather than "rules unreadable". */
  const heldDark = snapshotWith({ queues: {}, unreadable: 'connection timed out' });
  heldDark.mailboxHolds['700'] = { scope: 'mailbox', mailbox: '700', reason: 'a claim' };
  is('a hold is reported ahead of the uncertainty', queue.shouldPurge(message('700', 400), heldDark, c10, now).source, 'hold');

  /* The longer-of rule, on its own, in both directions. */
  is('longerOf: indefinite beats days', queue.longerOf(DAYS(365), { mode: 'indefinite', days: null }), { mode: 'indefinite', days: null });
  is('longerOf: more days beats fewer', queue.longerOf(DAYS(30), DAYS(365)), DAYS(365));
  is('longerOf: anything beats immediate', queue.longerOf({ mode: 'immediate', days: null }, DAYS(1)), DAYS(1));
  is('longerOf: nothing set is indefinite, NOT immediate', queue.longerOf(null, null), { mode: 'indefinite', days: null });
}

/* ---- 6. The selection cutoff sees a contact centre that keeps LESS ------ */

{
  /* A contact centre on 7 days inside a company on 30. Without this, its
     messages would never reach the batch at all: C10 selects on the shortest
     rule it knows, and it does not know this one. */
  const short = snapshotWith({ queues: { 700: { site_uuid: 'site-1', retention: DAYS(7), hold: null } } });
  const withQueues = queue.selectionCutoff(short, c10, now);
  const c10Only = c10.selectionCutoff(short, now);
  ok('the cutoff moves later when a contact centre keeps less', withQueues.getTime() > c10Only.getTime());
  is('and it is the contact centre’s own 7 days', withQueues.toISOString(), ageDays(7));

  /* CONTROL: a contact centre that keeps MORE cannot widen the selection. */
  const long = snapshotWith();
  is('CONTROL: a longer contact centre leaves the cutoff where C10 put it', queue.selectionCutoff(long, c10, now).toISOString(), c10.selectionCutoff(long, now).toISOString());

  /* And a message inside that 7-day window really is purged, so the wider
     selection is not just a date that nothing uses. */
  ok('a contact-centre message past its own 7 days is purged', queue.shouldPurge(message('700', 10), short, c10, now).purge === true);
  ok('and one inside it is kept', queue.shouldPurge(message('700', 3), short, c10, now).purge === false);
}

/* ---- 7. A company lock still stops everything below it ----------------- */

{
  const locked = snapshotWith({ companyLocked: true });
  const verdict = queue.shouldPurge(message('700', 400), locked, c10, now);
  is('a company lock overrides the contact centre', verdict.source, 'company');
  ok('CONTROL: unlocked, the contact centre decides', queue.shouldPurge(message('700', 400), snapshotWith(), c10, now).source === 'contact_centre');
}

/* ---- 8. The Mongo read itself ------------------------------------------ */

(async () => {
  const rows = [
    { extension: '700', site_uuid: 'site-1', settings: { voicemail: { retention: { mode: 'days', days: 365 } } } },
    { extension: '701', site_uuid: 'site-1', settings: { voicemail: { legal_hold: { active: true, reason: 'a claim' } } } },
    { extension: '', site_uuid: 'site-1', settings: {} },
  ];
  const fakeQueue = { find: () => ({ lean: async () => rows }) };
  const load = await queue.loadQueueRules({ uuid: 'company-1' }, fakeQueue, c10);
  is('the reader found both contact centres', Object.keys(load.queues).sort(), ['700', '701']);
  ok('a queue with no extension is skipped, not crashed on', !Object.keys(load.queues).includes(''));
  is('the retention came through', load.queues['700'].retention, DAYS(365));
  is('and the hold', load.queues['701'].hold.reason, 'a claim');
  is('a successful read is not unreadable', load.unreadable, null);

  /* THE CONTROL that matters most: a read that THROWS is unreadable, and an
     EMPTY read is not. A company with no contact centres is ordinary. */
  const broken = { find: () => ({ lean: async () => { throw new Error('connection timed out'); } }) };
  const failedLoad = await queue.loadQueueRules({ uuid: 'company-1' }, broken, c10);
  is('a read that throws is unreadable', failedLoad.unreadable, 'connection timed out');
  is('and contributes no queues', failedLoad.queues, {});

  const emptyLoad = await queue.loadQueueRules({ uuid: 'company-1' }, { find: () => ({ lean: async () => [] }) }, c10);
  is('CONTROL: an empty read is NOT unreadable', emptyLoad.unreadable, null);

  /* ---- 9. The chain, against the real sweep bytes ---------------------- */

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c6-queue-'));
  try {
    fs.mkdirSync(path.join(root, 'dist/services'), { recursive: true });
    const sweep = fromC10('live/services_RetentionSweepService.js');
    is('the live sweep is the file C10 read off 181', md5(sweep), C10_SWEEP_MD5);
    fs.writeFileSync(path.join(root, 'dist/services/RetentionSweepService.js'), sweep);

    /* C10's patcher finds its module at `<its own dir>/../src`, so the package
       is laid out the way C10 ships it rather than flattened. */
    fs.mkdirSync(path.join(root, 'c10/patchers'), { recursive: true });
    fs.mkdirSync(path.join(root, 'c10/src'), { recursive: true });
    const c10Patcher = path.join(root, 'c10/patchers/patch_default_api_retention_sweep.py');
    fs.writeFileSync(c10Patcher, fromC10('patchers/patch_default_api_retention_sweep.py'));
    fs.writeFileSync(path.join(root, 'c10/src/voicemailRetentionRules.js'), c10Source);

    /* C6 BEFORE C10 must refuse, naming the order. */
    const early = runPatcher(root);
    is('C6 refuses to run before C10', early.status, 3);
    ok('and names the patcher to run first', early.out.includes('patch_default_api_retention_sweep.py'));

    execFileSync('python3', [c10Patcher, '--root', root, '--apply'], { stdio: 'ignore' });
    const target = path.join(root, 'dist/services/RetentionSweepService.js');
    is('C10 leaves the md5 this package pins', md5(fs.readFileSync(target)), POST_C10_SWEEP_MD5);

    const applied = runPatcher(root, ['--apply']);
    is('C6 applies on top of C10', applied.status, 0);
    const text = fs.readFileSync(target, 'utf8');
    ok('both markers are in the file', text.includes('MCM_C10_RETENTION_PER_MAILBOX') && text.includes('MCM_C6_QUEUE_RETENTION'));
    ok('the reader was installed', fs.existsSync(path.join(root, 'dist/services/queueMailboxRetention.js')));
    let parses = true;
    try {
      execFileSync(process.execPath, ['--check', target], { stdio: 'ignore' });
    } catch (error) {
      parses = false;
    }
    ok('and the result parses', parses);

    const again = runPatcher(root, ['--apply']);
    is('a second --apply is a no-op', again.status, 0);
    ok('and says so', again.out.includes('already patched'));

    const back = runPatcher(root, ['--rollback']);
    is('--rollback exits 0', back.status, 0);
    is('PHASE ONE+TWO: C10’s file is back, not the original', md5(fs.readFileSync(target)), POST_C10_SWEEP_MD5);
    ok('the C6 marker is gone', !fs.readFileSync(target, 'utf8').includes('MCM_C6_QUEUE_RETENTION'));
    ok('C10’s marker is untouched', fs.readFileSync(target, 'utf8').includes('MCM_C10_RETENTION_PER_MAILBOX'));
    ok('and the reader C6 installed was removed', !fs.existsSync(path.join(root, 'dist/services/queueMailboxRetention.js')));
    ok('while C10’s own module stayed', fs.existsSync(path.join(root, 'dist/services/voicemailRetentionRules.js')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  console.log(`c6 queue retention: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
})();

function runPatcher(root, flags = []) {
  try {
    const out = execFileSync(
      'python3',
      [path.join(PKG, 'patchers', 'patch_c6_queue_retention.py'), '--root', root, ...flags],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { status: 0, out };
  } catch (error) {
    return { status: error.status ?? -1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}
