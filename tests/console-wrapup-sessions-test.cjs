const assert = require('node:assert/strict');
const { selectWrapupSessionIds } = require('./console-wrapup-sessions.build.cjs');
const conf = { conference_id: 'conf-1' };
const ended = (id, at, extra = {}) => ({ id, status: 'ended', hasAnswered: true, startedAt: at - 10, endedAt: at, ...extra });
const live = (id, at, extra = {}) => ({ id, status: 'confirmed', hasAnswered: true, startedAt: at, ...extra });

assert.deepEqual(selectWrapupSessionIds([ended('sk', 10), ended('sk720', 20)]), ['sk', 'sk720']);
assert.deepEqual(selectWrapupSessionIds([ended('original', 10, { conferenceData: conf }), live('conference', 5, { conferenceData: conf })]), []);
assert.deepEqual(selectWrapupSessionIds([ended('original', 10, { conferenceData: conf }), ended('conference', 30, { conferenceData: conf })]), ['conference']);
assert.deepEqual(selectWrapupSessionIds([ended('ordinary', 5), ended('original', 10, { conferenceData: conf }), ended('conference', 30, { conferenceData: conf })]), ['ordinary', 'conference']);
console.log('console-wrapup-sessions: 4 passed, 0 failed');
