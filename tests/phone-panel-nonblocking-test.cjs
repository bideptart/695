const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '../src/pages/phone/console/stage-column.tsx'), 'utf8');
const barStart = source.indexOf('<section className="console-live-bar"');
assert.notEqual(barStart, -1, 'live control bar exists');
const barEnd = source.indexOf('</section>', barStart);
assert.notEqual(barEnd, -1, 'live control bar closes');
const bar = source.slice(barStart, barEnd);
const transferPanel = source.indexOf('{transfer ? (', barEnd);
const addPanel = source.indexOf("{panel === 'add-user' ? (", barEnd);
assert.ok(transferPanel > barEnd, 'transfer panel is a sibling below the live control bar');
assert.ok(addPanel > barEnd, 'add-call panel is a sibling below the live control bar');
assert.doesNotMatch(bar, /disabled=\{[^}]*\btransfer\b/, 'opening transfer does not disable live controls');
assert.match(bar, /'Unmute'\s*:\s*'Mute'/, 'mute remains in the live control bar');
assert.match(bar, /'Resume'\s*:\s*'Hold'/, 'hold remains in the live control bar');
assert.match(bar, />Keypad</, 'keypad remains in the live control bar');
assert.match(bar, /Stop recording|Starting…|Record/, 'record remains in the live control bar');
assert.match(bar, />Add call</, 'add call remains in the live control bar');
assert.match(bar, /'Parking…'\s*:\s*'Park'/, 'park remains in the live control bar');
assert.match(bar, />More</, 'more remains in the live control bar');
assert.match(bar, /Hang up/, 'hang up remains in the live control bar');

const cardsStart = source.indexOf('const LiveCallCards =');
assert.notEqual(cardsStart, -1, 'live call card renderer exists');
const cardsEnd = source.indexOf('/* ------------------------------------------------------------ enrichment', cardsStart);
const cards = source.slice(cardsStart, cardsEnd);
assert.match(cards, /ordered\.map\(\(leg, index\)/, 'every genuine live session receives its own card');
assert.match(cards, /dialpad\.unmuteCall\(leg\.id\)[\s\S]*dialpad\.muteCall\(leg\.id\)/, 'each call card owns mute and unmute controls');
assert.match(cards, /dialpad\.endCall\(leg\.id\)/, 'each call card owns its hang-up control');
assert.match(cards, /dialpad\.switchActiveSession\(leg\.id\)[\s\S]*dialpad\.holdCall\(leg\.id\)/, 'each call card can be selected or held independently');

const conferenceSource = readFileSync(join(__dirname, '../src/pages/phone/console/conference-participants.tsx'), 'utf8');
assert.match(conferenceSource, /const callers = present\.filter\(\(member\) => !isMe\(member\)\)/, 'conference cards exclude the agent and keep every caller');
assert.match(conferenceSource, /callers\.map\(\(member, index\)/, 'each merged caller receives a separate card');
assert.match(conferenceSource, /className="console-live-leg"/, 'merged callers use the same call-card layout');
assert.match(conferenceSource, /controlMember\(member, 'drop'\)/, 'each merged caller has an individual hang-up action');
assert.doesNotMatch(source, /<CallerBlock session=\{primaryConferenceSession\}/, 'a merged conference no longer collapses into one current-call card');

const transferStart = source.indexOf('const started = dialpad.handleTransfer(type, target);');
assert.ok(transferStart > transferPanel, 'transfer start result is checked by the stage');
const transferStartBlock = source.slice(transferStart, transferStart + 300);
assert.match(transferStartBlock, /if \(started\)[\s\S]*setTransfer\(null\)/, 'panel closes only after transfer starts');

const transferSource = readFileSync(join(__dirname, '../src/pages/phone/console/transfer-panel.tsx'), 'utf8');
assert.match(transferSource, /const started = onTransfer\(t, type\);\s*if \(!started\) return false;/, 'failed transfer start does not announce success');
assert.match(source, /dialpad\.cancelSpeakFirstTransfer\(\)/, 'consult Cancel uses the tracked consult session instead of raw number matching');
assert.match(bar, /recordingControl\.recording[\s\S]*console-recording-pill/, 'automatic recording is visible in the live bar');
assert.match(bar, /className=\{recordingControl\.recording \? 'recording'/, 'record button turns red from effective recording state');
assert.doesNotMatch(bar, /Recording unavailable|Checking recording/, 'transient status errors do not replace the recording control');
assert.match(bar, />Transfer<\/button>[\s\S]*className="merge"/, 'transfer and the single top merge control remain available together');
const adapter = readFileSync(join(__dirname, '../src/pages/phone/console/copilot-adapter.ts'), 'utf8');
assert.match(adapter, /k: 'Recording'[\s\S]*effectiveRecording \? 'On' : 'Off'/, 'line health uses the effective policy-aware recording state');
console.log('phone-panel-nonblocking: 30 passed, 0 failed');
