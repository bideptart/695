const { groupLiveSessions } = require('./console-live-session-groups.build.cjs');

let passed = 0;
const check = (condition, message) => {
  if (!condition) throw new Error(message);
  passed += 1;
};

const conferenceData = { conference_id: 'conf-123' };
const grouped = groupLiveSessions([
  { id: 'conference-browser-leg', conferenceData },
  { id: 'same-conference-shadow', conferenceData: { conference_id: 'conf-123' } },
  { id: 'separate-call' },
]);

check(grouped.conferenceSessions.length === 1, 'one roster represents duplicate browser legs for the same conference');
check(grouped.conferenceSessions[0].id === 'conference-browser-leg', 'first associated browser leg owns the roster');
check(grouped.independentSessions.length === 1, 'independent live call remains visible');
check(grouped.independentSessions[0].id === 'separate-call', 'correct independent call is retained');

const separateOnly = groupLiveSessions([{ id: 'first' }, { id: 'second' }]);
check(separateOnly.conferenceSessions.length === 0, 'ordinary calls do not become a conference');
check(separateOnly.independentSessions.length === 2, 'both ordinary calls remain visible');

console.log(`console-live-session-groups: ${passed} passed, 0 failed`);
