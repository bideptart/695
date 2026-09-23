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

const transferStart = source.indexOf('const started = dialpad.handleTransfer(type, target);');
assert.ok(transferStart > transferPanel, 'transfer start result is checked by the stage');
const transferStartBlock = source.slice(transferStart, transferStart + 300);
assert.match(transferStartBlock, /if \(started\)[\s\S]*setTransfer\(null\)/, 'panel closes only after transfer starts');

const transferSource = readFileSync(join(__dirname, '../src/pages/phone/console/transfer-panel.tsx'), 'utf8');
assert.match(transferSource, /const started = onTransfer\(t, type\);\s*if \(!started\) return false;/, 'failed transfer start does not announce success');
assert.match(source, /dialpad\.cancelSpeakFirstTransfer\(\)/, 'consult Cancel uses the tracked consult session instead of raw number matching');
assert.match(bar, /recordingStatusError[\s\S]*'Recording unavailable'/, 'record button exposes an unavailable switch status');
assert.match(bar, /recordingStatusError !== null[\s\S]*'Checking recording…'/, 'record button does not claim Off before switch confirmation');
const adapter = readFileSync(join(__dirname, '../src/pages/phone/console/copilot-adapter.ts'), 'utf8');
assert.match(adapter, /k: 'Recording'[\s\S]*'Unavailable'[\s\S]*'Checking…'/, 'line health does not claim recording is Off when status is unknown');
console.log('phone-panel-nonblocking: 19 passed, 0 failed');
