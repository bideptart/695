/* MCM_PREVIEW_RING_CAP_V1 - the patched outcome expression of esl-manager's
   bundle, driven with the 3 Nov 2026 call shapes.

   MCM_PATCHED_BUNDLE / MCM_ORIGINAL_BUNDLE: the patched copy and the original.
   The browser-dialled branch of the bundle is cut out by its anchor and run as
   a function of the event headers, so the test drives the code that ships,
   not a re-typed copy of it. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const ANCHOR_START = 'S=l(e,"variable_originate_disposition")';
const END_MARK = '/*MCM_PREVIEW_RING_CAP_V1:A_END*/';
const ORIGINAL_END = 'N=E>0&&("SUCCESS"===S||"NORMAL_CLEARING"===S||!!h&&Number(h)>0)';

const segment = (file, endMark) => {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf(ANCHOR_START);
  assert.ok(start >= 0, `anchor not found in ${file}`);
  const end = text.indexOf(endMark, start);
  assert.ok(end > start, `end mark not found in ${file}`);
  return text.slice(start, end + endMark.length);
};

/* (headers, billsec) -> {cause, answered}; h is Caller-Channel-Answered-Time. */
const compile = (code) => {
  // eslint-disable-next-line no-new-func
  const fn = new Function('l', 'e', 'h', 'E', `let S,N;${code};return {cause:S,answered:N};`);
  return (headers, billsec = 0) => {
    const l = (ev, name) => (ev[name] === undefined ? '' : ev[name]);
    return fn(l, headers, headers['Caller-Channel-Answered-Time'] || '0', billsec);
  };
};

const patched = compile(segment(process.env.MCM_PATCHED_BUNDLE, END_MARK));
const original = compile(segment(process.env.MCM_ORIGINAL_BUNDLE, ORIGINAL_END));

test('3 Nov QA Exhaust d63e38f8: 3 min of early media, agent hung up -> ORIGINATOR_CANCEL, not SUCCESS', () => {
  const ev = {
    variable_originate_disposition: 'SUCCESS',
    variable_hangup_cause: 'ORIGINATOR_CANCEL',
    variable_last_bridge_hangup_cause: 'ORIGINATOR_CANCEL',
  };
  assert.deepEqual(original(ev), { cause: 'SUCCESS', answered: false });
  assert.deepEqual(patched(ev), { cause: 'ORIGINATOR_CANCEL', answered: false });
});

test('3 Nov QA Busy ffbe4cc8: 5 x 183 then carrier 500 -> NO_ANSWER (it rang, so it counts)', () => {
  const ev = {
    variable_originate_disposition: 'SUCCESS',
    variable_hangup_cause: 'NORMAL_CLEARING',
    variable_last_bridge_hangup_cause: 'NORMAL_TEMPORARY_FAILURE',
  };
  assert.equal(original(ev).cause, 'SUCCESS');
  assert.deepEqual(patched(ev), { cause: 'NO_ANSWER', answered: false });
});

test('the ring cap of this kit (answer timeout on the agent leg) keeps its own cause', () => {
  for (const cause of ['ALLOTTED_TIMEOUT', 'NO_ANSWER']) {
    const ev = {
      variable_originate_disposition: 'SUCCESS',
      variable_hangup_cause: cause,
      variable_last_bridge_hangup_cause: 'ORIGINATOR_CANCEL',
    };
    assert.equal(patched(ev).cause, cause);
  }
});

test('busy during early media is reported busy', () => {
  const ev = {
    variable_originate_disposition: 'SUCCESS',
    variable_hangup_cause: 'NORMAL_CLEARING',
    variable_last_bridge_hangup_cause: 'USER_BUSY',
  };
  assert.equal(patched(ev).cause, 'USER_BUSY');
});

test('nothing at all on the leg -> NO_ANSWER', () => {
  assert.equal(patched({ variable_originate_disposition: 'SUCCESS' }).cause, 'NO_ANSWER');
});

test('an answered call is untouched (3 Nov QA Answer 3fac3813, billsec 51)', () => {
  const ev = {
    variable_originate_disposition: 'SUCCESS',
    variable_hangup_cause: 'NORMAL_CLEARING',
    'Caller-Channel-Answered-Time': '1793703517962573',
  };
  assert.deepEqual(patched(ev, 51), original(ev, 51));
  assert.deepEqual(patched(ev, 51), { cause: 'SUCCESS', answered: true });
});

test('a leg answered with billsec 0 still keeps SUCCESS (answer time set)', () => {
  const ev = { variable_originate_disposition: 'SUCCESS', 'Caller-Channel-Answered-Time': '1793703517962573' };
  assert.equal(patched(ev, 0).cause, 'SUCCESS');
});

test('a real originate failure is untouched (refused by the dialplan, busy, no answer)', () => {
  for (const cause of ['CALL_REJECTED', 'USER_BUSY', 'NO_ANSWER', 'NORMAL_TEMPORARY_FAILURE', 'ORIGINATOR_CANCEL']) {
    const ev = { variable_originate_disposition: cause, variable_hangup_cause: 'NORMAL_CLEARING' };
    assert.deepEqual(patched(ev), original(ev));
    assert.equal(patched(ev).cause, cause);
  }
});

test('no originate_disposition at all: untouched', () => {
  const ev = { variable_hangup_cause: 'CALL_REJECTED' };
  assert.deepEqual(patched(ev), original(ev));
});
