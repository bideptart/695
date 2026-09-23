'use strict';
/* AUDIT D-8 — the voicemail writer sweep, kept honest by a test rather than by
 * somebody remembering to re-read a JSON file.
 *
 * The C5 defect class, recurring: a feature table whose `writer` column names
 * SCREENS and ENDPOINTS, so every middleware and service that mutates the same
 * node is invisible to it. The sweep lives at
 * backend-patches/c10-voicemail-levels/live/voicemail-writers-c10.json; this
 * asserts it is complete, graded and evidenced, and that it has not drifted
 * from the feature table beside it.
 */

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

/* Read as TEXT, not as a bundle: this file is spawned from the repo root so it
   can reach the sweep JSON in backend-patches, and there is no compiled fixture
   beside it. A regex over the source is enough for a control. */
const FEATURE_TABLE = readFileSync(join(__dirname, '..', 'src', 'lib', 'settings-features.ts'), 'utf8');

const SWEEP = JSON.parse(readFileSync(
  join(__dirname, '..', 'backend-patches', 'c10-voicemail-levels', 'live', 'voicemail-writers-c10.json'),
  'utf8',
));

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? `\n      ${detail}` : ''}`); }
};
const is = (name, actual, expected) => {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  ok(name, same, same ? '' : `got ${JSON.stringify(actual)} want ${JSON.stringify(expected)}`);
};

/* ---- the sweep is a sweep, not a list somebody typed --------------------- */

ok('the sweep names its host', String(SWEEP._host || '').includes('104.194.8.181'));
ok('and when it was read', /^2026-\d\d-\d\dT/.test(String(SWEEP._read_on || '')));
ok('and that it was read-only', /nothing was left behind/i.test(String(SWEEP._read_only || '')));
ok('it searched more than one token', Array.isArray(SWEEP._tokens) && SWEEP._tokens.length >= 6);
ok('CONTROL: including the one the first sweep used', SWEEP._tokens.includes('voicemail_pin'));
ok('and the five the first sweep did not',
  ['voicemail_notify', 'vm_target_extension', 'is_voicemail', 'voicemail_to_text', 'data_retention']
    .every((token) => SWEEP._tokens.includes(token)));

/* A zero proves nothing without a control of the same shape. The sweep's own
   A-pass returned zero, so it has to carry the control that says why. */
ok('every zero in the sweep is paired with a control', Array.isArray(SWEEP._controls) && SWEEP._controls.length >= 3);
ok('and the controls say what they discriminate between',
  SWEEP._controls.some((line) => /app\.js/.test(line))
  && SWEEP._controls.some((line) => /sequelize/.test(line) && /35 files/.test(line)));

/* ---- every file has a verdict, and none is "unaudited" ------------------- */

const rows = SWEEP.writers || [];
ok('the sweep found writers', rows.length >= 15);
is('nothing is left unaudited', SWEEP._unaudited, []);

const ungraded = rows.filter((row) => !row.verdict || !String(row.verdict).trim());
is('every row has a verdict', ungraded.map((row) => row.file), []);

const unevidenced = rows.filter((row) => !row.evidence || !String(row.evidence).trim());
is('every row has evidence', unevidenced.map((row) => row.file), []);

const unpinned = rows.filter((row) => !row.md5 || !String(row.md5).trim());
is('every row names the bytes it was graded from', unpinned.map((row) => row.file), []);

const unclaimed = rows.filter((row) => row.in_feature_table !== true);
is('and every row is claimed by the feature table', unclaimed.map((row) => row.file), []);

const vague = rows.filter((row) => /unaudited|unknown|tbd|\?\?/i.test(String(row.verdict)));
is('no verdict is a shrug', vague.map((row) => row.file), []);

/* ---- the grades the audit argued about ---------------------------------- */

const byFile = Object.fromEntries(rows.map((row) => [row.file, row]));

ok('SitePolicyService is graded a WRITER - it is the office rung itself',
  /WRITER/.test(byFile['services/SitePolicyService.js'].verdict));
ok('CommonHelper is graded a WRITER, not the passing reference the narrow grep implied',
  /WRITER/.test(byFile['helpers/CommonHelper.js'].verdict));
ok('and the row says how many write sites',
  /25|24/.test(byFile['helpers/CommonHelper.js'].verdict + byFile['helpers/CommonHelper.js'].evidence));
ok('CompanyPolicyLock is graded a REQUEST MUTATOR, which is neither reader nor db writer',
  /MUTATOR/.test(byFile['middlewares/CompanyPolicyLock.js'].verdict));
ok('CONTROL: and that row says explicitly it writes no database',
  /not a database writer/i.test(byFile['middlewares/CompanyPolicyLock.js'].verdict));
ok('VoicemailPinPolicy is graded a VALIDATOR',
  /VALIDATOR/.test(byFile['middlewares/VoicemailPinPolicy.js'].verdict));
ok('the rollout service is named as the owner of three storage paths',
  /three storage paths/.test(byFile['services/VoicemailPinRolloutService.js'].verdict));
ok('and its byte-identical twin is named as NOT loaded',
  /NOT loaded/.test(byFile['services/VoicemailPinRolloutService.candidate.js'].verdict));
ok('CONTROL: the twin really is byte-identical, so patching one is not patching both',
  byFile['services/VoicemailPinRolloutService.js'].md5
    === byFile['services/VoicemailPinRolloutService.candidate.js'].md5);
ok('the five the wider sweep found are all present',
  ['controllers/Recording/index.js', 'helpers/removalRouting.js', 'services/policyResponse.js',
    'validators/CRMValidator.js', 'services/SettingsHierarchyService.js']
    .every((file) => byFile[file] !== undefined));
ok('RetentionSweepService is named as the one that DELETES',
  /DELETER/.test(byFile['services/RetentionSweepService.js'].verdict));
ok('and its row says the live mode removes nothing today',
  /dry-run/.test(byFile['services/RetentionSweepService.js'].why_it_matters || ''));

/* ---- the two mounts ------------------------------------------------------ */

ok('the sweep records that the PIN validator is mounted TWICE',
  SWEEP._mounts['userRoute.js:52'] !== undefined && SWEEP._mounts['authRoute.js:104'] !== undefined);
ok('and that one middleware patch therefore governs both',
  /one edit governs both/i.test(SWEEP._mounts.consequence || ''));
ok('CONTROL: the claim of two is backed by a same-shape search for another middleware',
  SWEEP._controls.some((line) => /CompanyPolicyLock/.test(line)));

/* ---- and the table it is meant to complete ------------------------------- */

const C10_KEYS = ['voicemail_pin_policy', 'voicemail_to_text', 'voicemail_to_email', 'voicemail_retention'];
const missing = C10_KEYS.filter((key) => !new RegExp(`\\b${key}: definition\\(`).test(FEATURE_TABLE));
is('CONTROL: the four C10 feature rows are still in the table', missing, []);
ok('CONTROL: and the same search finds a row that was never C10\'s',
  /\bdisplay_number: definition\(/.test(FEATURE_TABLE));
ok('CONTROL: while a key that does not exist is not found',
  !/\bvoicemail_hologram: definition\(/.test(FEATURE_TABLE));

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed === 0 ? 0 : 1;
