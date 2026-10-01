import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REACH_WORDS,
  countReach,
  countsAsLeadOutcome,
  emptyReachCounts,
  gotThroughToThePerson,
  neverGotThrough,
  reachOf,
  reachOfStatus,
  reachRates,
  reachWords,
  storedAnswerRate,
} from './campaign-reach';

/* The rows below are real. They were read off 104 on 15 Sep 2026 from
   campaign_call_logs in the tenant that places most of the calls,
   mcm_1787400463485, and from the all-tenant status census. Nothing here is
   invented, so a change that breaks a test breaks a real screen. */

/** The refusal that started this: 414 rows all time, every one billsec 0. */
const CARRIER_REFUSED = {
  status: 'NORMAL_TEMPORARY_FAILURE',
  billsec: 0,
  duration: 1,
  isVoicemail: false,
};

/** A real answered call: SUCCESS with talk time. */
const TALKED = { status: 'SUCCESS', billsec: 59, isVoicemail: false };

/* ── the distinction the whole file exists for ────────────────────────── */

test('a carrier refusal is never reached the network, not a lead outcome', () => {
  assert.equal(reachOf(CARRIER_REFUSED), 'network_refused');
  assert.equal(gotThroughToThePerson('network_refused'), false);
  assert.equal(countsAsLeadOutcome('network_refused'), false);
});

test('the carrier refusal is worded as the network, never as the lead', () => {
  const words = reachWords(CARRIER_REFUSED);
  assert.equal(words.label, 'Not dialled — the phone network refused the call');
  assert.equal(words.short, 'Network refused');
  assert.match(words.explain, /not the lead/i);
  /* Amber, not red: red beside a person's name reads as "dead lead". */
  assert.equal(words.tone, 'warn');
});

test('no screen word carries a SIP cause or the word FAILED', () => {
  for (const [reach, words] of Object.entries(REACH_WORDS)) {
    for (const text of [words.label, words.short, words.explain]) {
      assert.ok(!/_/.test(text), `${reach} leaks a raw cause: ${text}`);
      assert.ok(!/\bfail(ed|ure)?\b/i.test(text), `${reach} says failed: ${text}`);
      assert.ok(!/\bSIP\b/.test(text), `${reach} says SIP: ${text}`);
    }
  }
});

test('the other three carrier faults in the live log read the same way', () => {
  /* The 10 Sep outbound outage (44 rows), the media refusal (16), no route (1). */
  assert.equal(reachOfStatus('MANDATORY_IE_MISSING'), 'network_refused');
  assert.equal(reachOfStatus('INCOMPATIBLE_DESTINATION'), 'network_refused');
  assert.equal(reachOfStatus('NO_ROUTE_DESTINATION'), 'network_refused');
});

test("FreeSWITCH's own refusal marker is trusted when a caller has it", () => {
  assert.equal(
    reachOf({ status: 'SOMETHING_NEW', sipDisposition: 'recv_refuse', billsec: 0 }),
    'network_refused',
  );
  /* But not over talk time: if they spoke, they were reached. */
  assert.equal(reachOf({ status: 'ANSWERED', sipDisposition: 'recv_refuse', billsec: 30 }), 'reached');
});

/* ── the outcomes that DO reach the person ────────────────────────────── */

test('talk time is the fact no writer disagrees about', () => {
  assert.equal(reachOf(TALKED), 'reached');
  assert.equal(reachOf({ status: 'ANSWERED', billsec: 1 }), 'reached');
  assert.equal(gotThroughToThePerson('reached'), true);
});

test('an answered word with a stated talk time of zero is not an answer', () => {
  /* 23 SUCCESS + 2 ANSWERED rows with billsec 0 in the 5-day window: the
     early-media case. Honest answer is "not known", not "answered". */
  assert.equal(reachOf({ status: 'SUCCESS', billsec: 0 }), 'unclear');
  assert.equal(reachOf({ status: 'ANSWERED', billsec: 0 }), 'unclear');
  assert.equal(countsAsLeadOutcome('unclear'), false);
});

test('a record that does not mention talk time is taken at its word', () => {
  /* An absence is not a fact. Only a stated zero demotes an answered call. */
  assert.equal(reachOf({ status: 'ANSWERED' }), 'reached');
  assert.equal(reachOf({ status: 'SUCCESS', billsec: null }), 'reached');
  assert.equal(reachOfStatus('ANSWERED'), 'reached');
});

test('a machine is a machine whether or not it let us leave a message', () => {
  assert.equal(reachOf({ status: 'ANSWERING_MACHINE', billsec: 0 }), 'machine');
  assert.equal(reachOf({ status: 'VOICEMAIL_LEFT', billsec: 12 }), 'machine');
  assert.equal(reachOf({ status: 'ANSWERED', billsec: 12, isVoicemail: true }), 'machine');
  assert.equal(gotThroughToThePerson('machine'), true);
});

test('an abandoned call reached the person and says so in whose fault it was', () => {
  assert.equal(reachOf({ status: 'ABANDONED' }), 'abandoned');
  assert.equal(reachOf({ status: 'AGENT_ABANDONED' }), 'abandoned');
  assert.equal(gotThroughToThePerson('abandoned'), true);
  assert.match(REACH_WORDS.abandoned.label, /by us/i);
});

test('"USER BUSY" with a space is busy, which neither server list gets right', () => {
  /* 24 rows in the live log. campaign-api's BUSY list has only USER_BUSY, so
     today these are counted as failures. Written up for lane carrier. */
  assert.equal(reachOf({ status: 'USER BUSY' }), 'busy');
  assert.equal(reachOf({ status: 'USER_BUSY' }), 'busy');
  assert.equal(reachOf({ status: 'CALL_REJECTED' }), 'busy');
});

test('an unallocated number is a wrong number, not a person who did not answer', () => {
  assert.equal(reachOf({ status: 'UNALLOCATED_NUMBER' }), 'bad_number');
  /* It is still a real finding about the lead, so it counts as an attempt. */
  assert.equal(countsAsLeadOutcome('bad_number'), true);
  assert.equal(gotThroughToThePerson('bad_number'), false);
});

test('an empty or unknown record says nothing rather than guessing', () => {
  assert.equal(reachOf(null), 'unclear');
  assert.equal(reachOf({ status: '' }), 'unclear');
  assert.equal(reachOf({ status: 'SOMETHING_NOBODY_HAS_SEEN' }), 'unclear');
  assert.equal(reachOfStatus('FAILURE'), 'unclear');
  assert.match(REACH_WORDS.unclear.explain, /does not say/i);
});

test('the hangup cause is read when the status field is empty', () => {
  assert.equal(reachOf({ status: '', hangupCause: 'NORMAL_TEMPORARY_FAILURE' }), 'network_refused');
});

/* ── counting ─────────────────────────────────────────────────────────── */

test('counting a page reads every row and keeps the total', () => {
  const counts = countReach([
    CARRIER_REFUSED,
    CARRIER_REFUSED,
    TALKED,
    { status: 'NO_ANSWER' },
    { status: 'ABANDONED' },
  ]);
  assert.equal(counts.placed, 5);
  assert.equal(counts.network_refused, 2);
  assert.equal(counts.reached, 1);
  assert.equal(counts.no_answer, 1);
  assert.equal(counts.abandoned, 1);
  assert.equal(emptyReachCounts().placed, 0);
});

/* ── the denominator, which is the point ──────────────────────────────── */

test('the answer rate leaves carrier refusals out of the bottom of the fraction', () => {
  /* 10 placed, 5 refused by the network, 2 answered of the 5 that got
     through. The old reading was 20%; the true one is 40%. */
  const rates = reachRates({ placed: 10, reached: 2, network_refused: 5 });
  assert.equal(rates.gotThrough, 5);
  assert.equal(rates.pct, 40);
});

test('the denominator is always named on the screen', () => {
  const withRefusals = reachRates({ placed: 10, reached: 2, network_refused: 5 });
  assert.match(withRefusals.note, /out of 5 calls that got through/);
  assert.match(withRefusals.note, /5 the phone network refused are left out/);
  const clean = reachRates({ placed: 4, reached: 1, network_refused: 0 });
  assert.equal(clean.note, 'out of 4 calls that got through');
});

test('no calls through means no percentage at all, not zero percent', () => {
  const rates = reachRates({ placed: 6, reached: 0, network_refused: 6 });
  assert.equal(rates.gotThrough, 0);
  assert.equal(rates.pct, null);
});

/* ── the stored report, whose buckets do not add up ───────────────────── */

/* The real five-day window on mcm_1787400463485, the figures that made the
   owner read every test campaign wrong: 738 calls, 107 answered with talk
   time, 50 abandoned, 41 machine, 17 busy, 130 no answer. The 393 left over
   are 367 carrier refusals plus 26 rows with an answered word and no talk. */
const REAL_WINDOW = {
  calls: 738,
  answered: 107,
  abandoned: 50,
  machine: 41,
  busy: 17,
  noAnswer: 130,
};

test('the leftover the stored report will not place is found exactly', () => {
  const miss = neverGotThrough(REAL_WINDOW);
  assert.equal(miss.count, 393);
  assert.equal(miss.gotThrough, 345);
});

test('the leftover is never called a carrier count, because it is a subtraction', () => {
  const miss = neverGotThrough(REAL_WINDOW);
  assert.equal(miss.exact, false);
  assert.match(miss.note, /Nearly all/);
  assert.match(miss.note, /not the leads/);
  assert.match(miss.note, /does not yet break them down/);
});

test('a clean window says so instead of showing a nought', () => {
  const miss = neverGotThrough({ calls: 9, answered: 4, abandoned: 0, machine: 1, busy: 1, noAnswer: 3 });
  assert.equal(miss.count, 0);
  assert.match(miss.note, /got through/);
});

test('the stored answer rate is the honest one and carries its denominator', () => {
  const rate = storedAnswerRate(REAL_WINDOW);
  /* What the screen used to show: 107/738 = 14.5%. What is true of calls that
     got through: 107/345 = 31%. */
  assert.equal(rate.gotThrough, 345);
  assert.equal(rate.neverGotThrough, 393);
  assert.equal(rate.pct, 31);
  assert.match(rate.note, /of the 345 calls that got through/);
  assert.match(rate.note, /393 that never got through are left out/);
});

test('with nothing missing the rate says it covers every call placed', () => {
  const rate = storedAnswerRate({ calls: 10, answered: 5, abandoned: 0, machine: 0, busy: 2, noAnswer: 3 });
  assert.equal(rate.pct, 50);
  assert.match(rate.note, /of all 10 calls placed/);
});

test('an empty report shows no percentage rather than a nought', () => {
  assert.equal(storedAnswerRate(null).pct, null);
  assert.equal(neverGotThrough(null).count, 0);
});

test('a report whose buckets somehow exceed its total never goes negative', () => {
  const miss = neverGotThrough({ calls: 3, answered: 2, abandoned: 2, machine: 0, busy: 0, noAnswer: 0 });
  assert.equal(miss.count, 0);
  assert.equal(miss.gotThrough, 3);
});
