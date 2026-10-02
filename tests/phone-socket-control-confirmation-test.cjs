const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const read = (relative) => readFileSync(join(__dirname, '..', relative), 'utf8');
const add = read('src/pages/phone/console/add-participant.tsx');
const stage = read('src/pages/phone/console/stage-column.tsx');

const conferenceBranch = add.slice(add.indexOf('if (inConference) {'), add.indexOf('const originalId'));
assert.match(conferenceBranch, /!socketEventsManager\?\.connected/, 'conference invite requires a connected socket');
assert.match(conferenceBranch, /setPendingInvite\(/, 'conference invite enters a pending state');
assert.doesNotMatch(conferenceBranch, /onClose\(\)/, 'conference invite panel stays open until confirmation');
assert.match(add, /presentParticipantKeys\.has\(pendingInvite\.targetKey\)/, 'roster membership confirms an invite');
assert.match(add, /did not confirm[\s\S]*setPendingInvite\(null\)/, 'unconfirmed invite times out and becomes retryable');
assert.match(
  add,
  /aria-label="Close"[\s\S]*disabled=\{Boolean\(pendingInvite\)\}/,
  'an in-flight conference invite cannot be hidden and duplicated before confirmation',
);
assert.match(
  add,
  /className="dial-display num console-add-display"[\s\S]*disabled=\{isFull \|\| Boolean\(pendingInvite\)\}/,
  'invite inputs stay fixed while awaiting the authoritative roster update',
);

const park = stage.slice(stage.indexOf("const parkCall = (slot = '') => {"), stage.indexOf('const parkedCallsStrip'));
assert.match(park, /!socketEventsManager\?\.connected/, 'Park requires a connected socket');
assert.match(park, /if \(!parkRowsReady\)/, 'Park waits for an initial authoritative lot snapshot');
assert.match(park, /if \(!sipCallId\)/, 'Park refuses a request without an exact call ID');
assert.match(park, /setParkPending\(/, 'Park waits for confirmation');
assert.match(park, /\.\.\.\(slot \? \{ slot \} : \{\}\)/, 'Park sends the chosen slot and nothing when auto-assigning');
assert.match(park, /already holds a call/, 'Park refuses a slot that already holds a call');
assert.match(stage, /onClick=\{\(\) => \(parkPanelOpen \? setParkPanelOpen\(false\) : openParkPanel\(\)\)\}/, 'the Park button opens the Call Park panel instead of parking blind');
assert.match(stage, /observedParkedRows\.find[\s\S]*baseline\.has\(rowKey\)[\s\S]*row\.slot\) === parkPending\.slot[\s\S]*row\.caller_number[\s\S]*is parked/, 'a new switch park row in the chosen slot, or for this caller, confirms Park');
assert.match(stage, /onRowsChange=\{handleParkRowsChange\}/, 'fresh park lot rows feed confirmation state');
assert.match(stage, /did not confirm Park[\s\S]*setParkPending\(null\)/, 'unconfirmed Park times out and becomes retryable');
assert.match(stage, /state === 'idle'[\s\S]*?\{parkedCallsStrip\}/, 'parked calls remain visible after the active leg ends');
const activeBranch = stage.slice(stage.indexOf('/* --------------------------------------------------------------- active ---- */'));
assert.equal((activeBranch.match(/\{parkedCallsStrip\}/g) || []).length, 1, 'active stage renders the parked strip once');

console.log('phone-socket-control-confirmation: 17 passed, 0 failed');
