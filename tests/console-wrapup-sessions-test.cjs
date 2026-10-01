const assert = require('node:assert/strict');
const {
  FINAL_DISCONNECT_SETTLE_MS,
  selectWrapupSessionIds,
  wrapupSettleDelay,
} = require('./console-wrapup-sessions.build.cjs');
const conf = { conference_id: 'conf-1' };
const ended = (id, at, extra = {}) => ({ id, status: 'ended', hasAnswered: true, startedAt: at - 10, endedAt: at, ...extra });
const live = (id, at, extra = {}) => ({ id, status: 'confirmed', hasAnswered: true, startedAt: at, ...extra });

assert.deepEqual(selectWrapupSessionIds([ended('sk', 10), ended('sk720', 20)]), ['sk', 'sk720']);
assert.deepEqual(selectWrapupSessionIds([ended('original', 10, { conferenceData: conf }), live('conference', 5, { conferenceData: conf })]), []);
assert.deepEqual(selectWrapupSessionIds([ended('original', 10, { conferenceData: conf }), ended('conference', 30, { conferenceData: conf })]), ['conference']);
assert.deepEqual(selectWrapupSessionIds([ended('ordinary', 5), ended('original', 10, { conferenceData: conf }), ended('conference', 30, { conferenceData: conf })]), ['ordinary', 'conference']);

// Wrap-up must never start while any leg is live, including a held/ringing
// second call or the replacement leg created by merge/transfer.
assert.equal(wrapupSettleDelay([ended('first', 1000), live('second', 900)], 5000), null);
assert.equal(
  wrapupSettleDelay([
    ended('original', 1000, { conferenceData: conf }),
    live('conference', 900, { conferenceData: conf }),
  ], 5000),
  null,
);

// A final disconnect settles briefly before ACW, preventing a one-render flash
// during the event gap. Once settled, wrap-up is ready immediately.
assert.equal(
  wrapupSettleDelay([ended('last', 1000)], 1000),
  FINAL_DISCONNECT_SETTLE_MS,
);
assert.equal(wrapupSettleDelay([ended('last', 1000)], 5000), 0);
assert.equal(wrapupSettleDelay([{ id: 'missed', status: 'failed', hasAnswered: false, endedAt: 1000 }], 5000), null);

console.log('console-wrapup-sessions: 9 passed, 0 failed');
