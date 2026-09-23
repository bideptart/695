/* C10 TEST 1 — the voicemail PIN rule cascades, and an office may except itself.
 *
 * The specification's words: "A company PIN minimum of 6, an office exception of
 * 4, and a person in that office is held to 4. CONTROL: a person in a different
 * office is held to 6."
 *
 * The control is not decoration. Without it, an implementation that simply
 * ignores the company rule and answers 4 for everybody passes the first half.
 * The second office is the same shape, the same company, the same feature key,
 * one different office row — which is exactly the shape the rule is supposed to
 * distinguish.
 *
 * STORAGE SHAPES ARE REAL, NOT INVENTED. The company minimum is read on 181 at
 * `company_policies.voicemail.min_pin_length` by
 * `dist/middlewares/VoicemailPinPolicy.js:57` and by
 * `dialplan_service.py:1912-1923`; to-text at
 * `settings.voicemail_pin.voicemail_to_text` by
 * `dist/controllers/VoicemailProcess/index.js:79`. Both read 21 September 2026.
 *
 * THE OFFICE LEVEL IS FIXTURE-ONLY AND SAYS SO. `site_policy_sections` held 0
 * rows across all 82 tenants, so the office rows here are built to the deployed
 * `policyRegistry.js` contract and have never been exercised against a real
 * saved policy. C4 is what changes that.
 *
 * MUTANT RUN: `MCM_C10_MUTANT=1` drops the office level out of the cascade. Every
 * assertion that depends on the exception must then fail, and no CONTROL may.
 */

const {
  DEFAULT_PIN_POLICY,
  checkPin,
  describePinPolicy,
  normaliseCompanyVoicemail,
  normaliseOfficeVoicemail,
  describePinRequirement,
  pinPolicyHasUnenforcedParts,
  readPinPolicy,
  resolvePinPolicyFor,
  resolveVoicemailToText,
  writePinPolicy,
  asYesNo,
  VOICEMAIL_OFFICE_SECTION,
} = require('./voicemail-cascade.build.cjs');

const { featureFor, levelMaySet } = require('./settings-features.build.cjs');

const MUTANT = process.env.MCM_C10_MUTANT === '1';

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ================================================== THE THREE LEVELS ===== */

/* The company, in the SHAPE READ OFF 181 on 21 September 2026 (tenant
   mcm_1787817157170.company_settings, read-only):

     company_policies   {"version":1,"voicemail":{"min_pin_length":4,
                         "max_message_minutes":3,"transcription_default":true},…}
     voicemail_pin      {"users":[],"value":"","override":false,
                         "voicemail_to_text":"YES"}

   Both are real sections of `company_settings`, and the PIN minimum really
   does live in the first while everything else about voicemail lives in the
   second. That split is why `normaliseCompanyVoicemail` exists at all. The
   minimum is 6 here rather than the live 4 so the office exception below has
   something to except itself from. */
const companySixDigits = {
  company_policies: { voicemail: { min_pin_length: 6 } },
  voicemail_pin: { apply: true, locked: false, users: [], value: '', voicemail_to_text: 'YES' },
};

/* One office's `voicemail_pin` policy row settings, to the deployed contract. */
const officeException = { pin_policy: { min_length: 4 } };

/* The other office. It has a row — it saved a to-text choice — and states no
   PIN rule, which is the control's whole point: a row exists, and the company
   rule still reaches through it. */
const officeNoException = { voicemail_to_text: 'NO' };

/* The mutant: the office level never arrives. */
const office = (settings) => (MUTANT ? null : settings);

const personNothing = {};

/* ======================================== 1 · THE CASCADE, AND CONTROL === */

const inException = resolvePinPolicyFor({
  company: companySixDigits,
  officeSection: office(officeException),
  person: personNothing,
});

is('1 · a person in the excepted office is held to 4', inException.value.minLength, 4);
is('1 · and the screen can say which level decided it', inException.source, 'office');

const elsewhere = resolvePinPolicyFor({
  company: companySixDigits,
  officeSection: office(officeNoException),
  person: personNothing,
});

is('1 · CONTROL: a person in the other office is held to 6', elsewhere.value.minLength, 6);
is('1 · CONTROL: and that answer came from the company', elsewhere.source, 'company');

/* The two answers must DIFFER. An implementation returning one number for
   everybody satisfies neither assertion above in both directions. */
ok(
  '1 · the two offices really get different answers',
  inException.value.minLength !== elsewhere.value.minLength,
);

/* And the rule bites where it matters: the same PIN is accepted in one office
   and refused in the other. */
is('1 · "1379" is accepted in the excepted office', checkPin('1379', inException.value).ok, true);
is('1 · CONTROL: "1379" is refused in the other one', checkPin('1379', elsewhere.value).ok, false);
is('1 · and the refusal says why', checkPin('1379', elsewhere.value).code, 'too_short');
is('1 · CONTROL: six digits pass there', checkPin('137942', elsewhere.value).ok, true);

/* ====================================== 2 · A RULE IS NEVER THE PERSON'S = */

ok('2 · the PIN rule has no person level at all', levelMaySet('voicemail_pin_policy', 'person') === false);
is('2 · but an office may set one', levelMaySet('voicemail_pin_policy', 'office'), true);
is('2 · the resolved rule is always locked', inException.locked, true);
is('2 · so nobody edits it from their own settings page', inException.editable, false);
is('2 · and it says which level locked it', inException.lockedAt, 'office');
is('2 · CONTROL: the unexcepted office is locked by the company', elsewhere.lockedAt, 'company');

/* ================================ 3 · WITH NO RULE ANYWHERE, THE FLOOR === */

const noRule = resolvePinPolicyFor({ company: {}, officeSection: null, person: null });
is('3 · with nothing set anywhere the platform floor applies', noRule.value.minLength, 4);
is('3 · and the tag says nobody set it', noRule.source, 'default');
is('3 · CONTROL: a company that HAS set one is not "default"', elsewhere.source, 'company');

/* ============================================== 4 · THE PIN CHECK ITSELF = */

const strict = {
  minLength: 6,
  noRepeats: true,
  noSequences: true,
  expiryDays: 90,
  lockoutAttempts: 5,
};

is('4 · letters are refused', checkPin('12a456', strict).code, 'not_digits');
is('4 · too short is refused', checkPin('12345', strict).code, 'too_short');
is('4 · too long is refused', checkPin('12345678901', strict).code, 'too_long');
is('4 · one digit repeated is refused', checkPin('111111', strict).code, 'repeats');
is('4 · counting up is refused', checkPin('123456', strict).code, 'sequence');
is('4 · counting down is refused', checkPin('654321', strict).code, 'sequence');
is('4 · an ordinary PIN passes', checkPin('194736', strict).ok, true);

/* CONTROL: with the two extra rules off, the same PINs pass. Without this, a
   check that refused everything would look like a working rule. */
const lenient = { ...strict, noRepeats: false, noSequences: false };
is('4 · CONTROL: repeats pass when the rule is off', checkPin('111111', lenient).ok, true);
is('4 · CONTROL: a run passes when the rule is off', checkPin('123456', lenient).ok, true);
is('4 · CONTROL: but the length rule still bites', checkPin('11111', lenient).code, 'too_short');

/* A run has to be the WHOLE PIN. A PIN that merely starts with two rising
   digits is every second PIN, and refusing it would be a rule nobody could
   satisfy. The platform floor is 4, so both of these are four digits. */
const short = { ...strict, minLength: 4 };
is('4 · a PIN that only starts with a run is fine', checkPin('1245', short).ok, true);
is('4 · CONTROL: a PIN that IS a run is not', checkPin('1234', short).code, 'sequence');

/* ============ 5 · EXPIRY AND LOCKOUT ARE STORED AND ENFORCED BY NOTHING = */
/* AUDIT D-1. `pinHasExpired()` and `pinIsLockedOut()` were exported, correct,
   and called by this file and nothing else. On 181 there is no attempt counter
   and no expiry anywhere: `grep -rln "lockout_attempts|expiry_days|pin_expires"
   /var/www/prod/default-api/dist` -> 0 files, CONTROL `min_pin_length` -> 4
   files; `grep -nE "lockout|attempts|expiry"
   /etc/freeswitch/scripts/verify-voicemail-pin.lua` -> 0, CONTROL `pepper` -> 7.
   Both functions are deleted. What a stored value may still do is be DESCRIBED
   honestly, and that is what is asserted here. */

ok('5 · a rule that states expiry or lockout is flagged as not enforced',
  pinPolicyHasUnenforcedParts(strict) === true);
ok('5 · CONTROL: a rule that states neither is not flagged',
  pinPolicyHasUnenforcedParts(DEFAULT_PIN_POLICY) === false);
ok('5 · and the sentence says nothing asks for the change yet',
  describePinPolicy(strict).includes('nothing asks for it yet'));
ok('5 · and that no mailbox locks',
  describePinPolicy(strict).includes('no mailbox locks'));
ok('5 · CONTROL: it never states either flatly, as though the phone system did it',
  !/It has to be changed every|The mailbox locks after/.test(describePinPolicy(strict)));

/* ================================= 6 · READING AND WRITING THE NODE ===== */

is('6 · a node with no policy keys reads as nothing set', readPinPolicy({ other: 1 }), null);
is('6 · a stored minimum is read back', readPinPolicy({ min_length: 8 }).minLength, 8);
is('6 · below the floor is clamped up', readPinPolicy({ min_length: 1 }).minLength, 4);
is('6 · above the ceiling is clamped down', readPinPolicy({ min_length: 99 }).minLength, 10);
is('6 · a write round-trips', readPinPolicy(writePinPolicy(strict)), strict);

/* ================================ 7 · VOICEMAIL-TO-TEXT, SAME LADDER ==== */

const personSaysNo = { voicemail_pin: { voicemail_to_text: 'NO' } };

const textPersonWins = resolveVoicemailToText({
  company: companySixDigits,
  officeSection: office(officeNoException),
  person: personSaysNo,
});
is('7 · the person may opt out when nothing is locked', asYesNo(textPersonWins.value), false);
is('7 · and the tag says they did', textPersonWins.source, 'person');

const companyLocksText = {
  ...companySixDigits,
  voicemail_pin: { apply: true, locked: true, voicemail_to_text: 'YES' },
};
const textLocked = resolveVoicemailToText({
  company: companyLocksText,
  officeSection: office(officeNoException),
  person: personSaysNo,
});
is('7 · a company lock takes the choice away', asYesNo(textLocked.value), true);
is('7 · which the screen reports as the company deciding', textLocked.source, 'company');
is('7 · and the control is read-only', textLocked.editable, false);

/* CONTROL for the office tier of to-text: no company lock, an office that says
   NO, a person who has said nothing. */
const textOffice = resolveVoicemailToText({
  company: companySixDigits,
  officeSection: office({ apply: true, locked: false, voicemail_to_text: 'NO' }),
  person: {},
});
is('7 · an office default reaches a person with no choice of their own',
  asYesNo(textOffice.value), MUTANT ? true : false);
is('7 · and is reported as the office', textOffice.source, MUTANT ? 'company' : 'office');

/* ============================================= 8 · THE TABLE AND WORDS == */

/* EVERY HOME IS LISTED. "A governed value with a second home the table does
   not list" is the defect class the C5 audit found, and voicemail is where it
   bites hardest: the PIN minimum that is actually enforced lives under
   `company_policies` and not under `voicemail_pin` at all. These assertions are
   what stops a home being added in code and not in the table. */
const HOMES = {
  voicemail_pin_policy: ['company_policies.voicemail.min_pin_length', 'voicemail_pin.pin_policy'],
  voicemail_to_email: ['voicemail_notify'],
  voicemail_to_text: ['voicemail_pin.voicemail_to_text', 'voicemail_pin.voicemail_to_text_chosen'],
  voicemail_retention: ['company_policies.data_retention.voicemails', 'voicemail_pin.retention'],
};

Object.keys(HOMES).forEach((key) => {
  const listed = (featureFor(key).homes || []).map((home) => home.path);
  HOMES[key].forEach((path) => {
    ok(`8 · ${key} lists its home ${path}`, listed.includes(path));
  });
  ok(`8 · and every one of them names a writer`,
    (featureFor(key).homes || []).every((home) => String(home.writer || '').length > 10));
});

/* The live PIN minimum is NOT under the voicemail_pin node. Stated as an
   assertion because it is the fact that makes this whole field necessary. */
ok('8 · the enforced PIN minimum lives outside the voicemail node',
  (featureFor('voicemail_pin_policy').homes || []).some(
    (home) => home.path === 'company_policies.voicemail.min_pin_length',
  ));

/* Two homes at the person for to-text, and the second is the one that tells a
   stored "NO" from a seeded one. A cascade that ignores it reads every new
   person as having opted out. */
is('8 · to-text has three writers at the person level',
  (featureFor('voicemail_to_text').homes || []).filter((home) => home.level === 'person').length, 3);

/* CONTROL: the field is optional and append-only, so the nine features that
   were here before C10 are unchanged and carry none. */
is('8 · CONTROL: recording still has no homes list', featureFor('recording').homes, undefined);
is('8 · CONTROL: nor does the voicemail rule row that was already here',
  featureFor('voicemail').homes, undefined);

is('8 · all four voicemail settings share one office section',
  ['voicemail_pin_policy', 'voicemail_to_email', 'voicemail_to_text', 'voicemail_retention']
    .map((key) => featureFor(key).officeSection),
  [VOICEMAIL_OFFICE_SECTION, VOICEMAIL_OFFICE_SECTION, VOICEMAIL_OFFICE_SECTION, VOICEMAIL_OFFICE_SECTION]);

ok('8 · the PIN rule is lockable', featureFor('voicemail_pin_policy').lockable === true);

is('8 · the rule reads as a plain sentence',
  describePinPolicy({ minLength: 6, noRepeats: true, noSequences: false, expiryDays: null, lockoutAttempts: null }),
  'A voicemail PIN must be at least 6 numbers, not the same number repeated.');

/* AUDIT D-1. `pinMinimumDivergence()` explained a disagreement between two
   rules. There is one rule now, so there is no disagreement to explain, and the
   sentence a screen shows is the requirement itself. */
is('8 · the requirement names the office that set it',
  describePinRequirement({ value: { ...DEFAULT_PIN_POLICY, minLength: 4 }, source: 'office' }, 'Head office'),
  'At least 4 digits \u2014 set by the Head office office.');
is('8 · or the company',
  describePinRequirement({ value: { ...DEFAULT_PIN_POLICY, minLength: 6 }, source: 'company' }),
  'At least 6 digits \u2014 set by your company.');
ok('8 · CONTROL: with nobody stating one it says so rather than naming a level',
  describePinRequirement({ value: DEFAULT_PIN_POLICY, source: 'default' })
    .includes('has not set its own'));

/* =============================== 9 · THE NORMALISERS READ THE LIVE KEYS = */

ok('9 · the company normaliser finds the live minimum',
  normaliseCompanyVoicemail(companySixDigits).voicemail_pin_policy.value.minLength === 6);
ok('9 · and the live to-text key',
  normaliseCompanyVoicemail(companySixDigits).voicemail_to_text.value === 'YES');
ok('9 · the office normaliser finds the policy row',
  normaliseOfficeVoicemail(officeException).voicemail_pin_policy.value.minLength === 4);
is('9 · CONTROL: an empty office row yields nothing at all',
  Object.keys(normaliseOfficeVoicemail({})), []);

console.log(
  `voicemail-cascade${MUTANT ? ' [MUTANT]' : ''}: ${passed} passed, ${failed} failed`,
);
if (!MUTANT && failed > 0) process.exitCode = 1;
if (MUTANT && failed === 0) {
  console.error('MUTANT RUN PASSED — the suite cannot tell the office level is gone.');
  process.exitCode = 1;
}
