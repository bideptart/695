/* C10 — ring time and where the call lands are ONE decision.
 *
 * §6.1 rule 1, and §7 of the handover pack: "How long a phone rings before the
 * call gives up, and where it lands when it does, must be set on the same
 * screen. Split them and an admin sets half a rule and believes they set all of
 * it."
 *
 * The half that makes a combined control honest is the pre-emption warning. A
 * ring time is a maximum, not a guarantee: when the carrier or a queue gives up
 * first, "Ring for 60 seconds, then voicemail" is a sentence the system does not
 * perform, and nothing on the platform says so today.
 *
 * ON THE BOUND: C10 specifies 5 to 120 seconds; `company-ring-time.ts` has
 * always used 5 to 60, and says why in its own comments. Both are kept — see
 * the header of `src/lib/ring-and-voicemail.ts` — and the assertions below pin
 * the disagreement rather than hiding it.
 */

const {
  AFTER_RING_NOUN,
  RING_SECONDS_ADVISORY_ABOVE,
  RING_SECONDS_MAX,
  RING_SECONDS_MIN,
  checkRingSeconds,
  clampRingSeconds,
  describeRingAndVoicemail,
  preemption,
  ringAndVoicemailGroup,
  ringCount,
  ringTimeAdvisory,
} = require('./ring-and-voicemail.build.cjs');

const { MAX_RING_SECONDS, MIN_RING_SECONDS } = require('./company-ring-time.build.cjs');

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

const resolved = (source, locked = false) => ({
  key: 'x',
  value: null,
  source,
  locked,
  lockedAt: locked ? 'company' : null,
  lockedBy: null,
  editable: !locked,
  freezesOwnValue: false,
  lockable: true,
});

/* ==================== 1 · ONE SENTENCE, NOT TWO CONTROLS ================ */

is('1 · the two halves read as one sentence',
  describeRingAndVoicemail({ seconds: 30, after: { kind: 'voicemail' } }),
  'Ring for 30 seconds — about 6 rings — then go to voicemail.');

/* Hanging up is a destination too, and it is the one an admin most needs to
   see. A split screen is exactly where it goes unnoticed. */
is('1 · hanging up is said out loud',
  describeRingAndVoicemail({ seconds: 20, after: { kind: 'hang_up' } }),
  'Ring for 20 seconds — about 4 rings — then the call ends.');

is('1 · a named destination is used when there is one',
  describeRingAndVoicemail({ seconds: 15, after: { kind: 'department', label: 'Support' } }),
  'Ring for 15 seconds — about 3 rings — then go to Support.');

ok('1 · every destination has a noun a screen can use',
  Object.keys(AFTER_RING_NOUN).every((kind) => AFTER_RING_NOUN[kind].length > 0));

is('1 · rings are counted at five seconds each', ringCount(30), 6);

/* ============================ 2 · THE BOUNDS =========================== */

/* AUDIT D-7. There is ONE bound now. This module used to declare 5..120 while
   `company-ring-time.ts` declared 5..60 and clamped silently, so a value one
   screen offered another would refuse - and `readCompanyRingTime` clamps on the
   way IN, so a stored 90 was DISPLAYED as 60 on the band that claims to say
   what the two editors add up to. The 60 is what the server validates and what
   the only writer offers, so 60 is the bound, imported rather than restated. */

is('2 · there is ONE bound, and it is the company editor\'s',
  [RING_SECONDS_MIN, RING_SECONDS_MAX], [MIN_RING_SECONDS, MAX_RING_SECONDS]);
is('2 · which is 5 to 60', [RING_SECONDS_MIN, RING_SECONDS_MAX], [5, 60]);
is('2 · four seconds is refused', checkRingSeconds(4).ok, false);
is('2 · so is 61', checkRingSeconds(61).ok, false);
is('2 · and half a second', checkRingSeconds(30.5).ok, false);
is('2 · CONTROL: 5, 30 and 60 all save',
  [checkRingSeconds(5).ok, checkRingSeconds(30).ok, checkRingSeconds(60).ok],
  [true, true, true]);
is('2 · a refusal says the number, not the rule name',
  checkRingSeconds(200).message, 'Ring time cannot be more than 60 seconds.');

is('2 · anything out of range clamps into it', [clampRingSeconds(1), clampRingSeconds(999)], [5, 60]);
is('2 · nonsense takes the safe default', clampRingSeconds('banana'), 30);

/* 3 · THE DISAGREEMENT IS GONE, AND THAT IS WHAT IS PINNED. A value this
   module accepts must be a value the company editor accepts, and the other way
   round - checked across the whole range rather than at three points. */
const everySecond = [];
for (let seconds = 0; seconds <= 130; seconds += 1) everySecond.push(seconds);
const disagreements = everySecond.filter(
  (seconds) => checkRingSeconds(seconds).ok !== (seconds >= MIN_RING_SECONDS && seconds <= MAX_RING_SECONDS),
);
is('3 · no value is accepted by one bound and refused by the other', disagreements, []);
is('3 · nothing in range is advisory any more', ringTimeAdvisory(60), '');
is('3 · CONTROL: a value above the bound is refused outright, not warned about',
  [checkRingSeconds(90).ok, ringTimeAdvisory(90)], [false, '']);
is('3 · and a stored value can no longer be displayed as a different number',
  clampRingSeconds(MAX_RING_SECONDS), MAX_RING_SECONDS);

/* ==================== 4 · WHAT WOULD CUT THE RING SHORT ================= */

const carrier = { source: 'carrier', seconds: 25 };
const queueWait = { source: 'queue_wait', seconds: 45 };

const cut = preemption(60, [queueWait, carrier]);
is('4 · the SHORTEST pre-empting timeout is the one named', cut.by.seconds, 25);
ok('4 · and the sentence says what to do about it',
  cut.message.includes('never reach what you chose here'));
ok('4 · naming the seconds the admin has to match', cut.message.includes('25 seconds or less'));

/* CONTROL: nothing shorter than the ring time is not a warning. A control that
   fired on every queue would be ignored within a week. */
is('4 · CONTROL: a longer timeout is not a problem', preemption(20, [carrier]).by, null);
is('4 · CONTROL: and neither is an equal one', preemption(25, [carrier]).by, null);
is('4 · CONTROL: with no timeouts at all there is nothing to say', preemption(60, []).message, '');

is('4 · a named queue is called by its name',
  preemption(60, [{ source: 'queue_member', seconds: 10, label: 'Support queue' }]).message.startsWith('Support queue'),
  true);

/* ================ 5 · THE TWO HALVES CAN COME FROM DIFFERENT LEVELS ===== */

const split = ringAndVoicemailGroup(
  { seconds: 30, after: { kind: 'voicemail' } },
  resolved('company'),
  resolved('office'),
  { office: 'London' },
);
is('5 · a split decision is flagged', split.split, true);
is('5 · and explained in the words a person uses',
  split.splitNote,
  'How long it rings comes from the company; where the call goes comes from London.');

const together = ringAndVoicemailGroup(
  { seconds: 30, after: { kind: 'voicemail' } },
  resolved('office'),
  resolved('office'),
  { office: 'London' },
);
is('5 · CONTROL: one level deciding both says nothing', together.split, false);
is('5 · CONTROL: and carries no note', together.splitNote, '');

/* The lock travels with each half, so a screen can grey one and not the other. */
const halfLocked = ringAndVoicemailGroup(
  { seconds: 30, after: { kind: 'voicemail' } },
  resolved('company', true),
  resolved('person'),
);
is('5 · a locked ring time is still locked inside the group', halfLocked.ringTime.editable, false);
is('5 · CONTROL: while the destination stays editable', halfLocked.destination.editable, true);

console.log(`ring-and-voicemail: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
