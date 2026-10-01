const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const read = (relative) => readFileSync(join(__dirname, '..', relative), 'utf8');
const stage = read('src/pages/phone/console/stage-column.tsx');
const consoleIndex = read('src/pages/phone/console/index.tsx');
const panel = read('src/pages/phone/console/panel-column.tsx');
const notes = read('src/pages/phone/console/panes/notes-pane.tsx');
const ended = read('src/components/dialpad/components/dialpad-ended-screen.tsx');
const callback = read('src/components/dialpad/components/dialpad-schedule-callback.tsx');

assert.match(stage, /onOpenNotes:\s*\(\) => void;/, 'stage accepts a Notes panel request');
assert.match(stage, /<DialpadEndedScreen[\s\S]*?onAddNotes=\{onOpenNotes\}/, 'ended screen routes Add Notes through the stage callback');
assert.match(consoleIndex, /onOpenNotes=\{\(\) => setPanelRequest\(\{ tab: 'notes', at: Date\.now\(\) \}\)\}/, 'phone console requests the Notes tab');
assert.match(panel, /props\.panelRequest\?\.tab === 'notes'[\s\S]*?props\.panelRequest\.at/, 'Notes pane receives the latest focus request');
assert.match(notes, /composerRef\.current\?\.focus\(\)/, 'Notes composer receives focus');
assert.match(notes, /<textarea\s+ref=\{composerRef\}/, 'focus ref belongs to the note composer');
assert.match(ended, /!isExtensionCallSession && !shouldShowWrapupPanel[\s\S]*?Schedule Callback/, 'direct-call callback scheduling remains available');
assert.equal((ended.match(/onCancel=\{\(\) => setIsScheduleCallbackOpen\(false\)\}/g) || []).length, 2, 'both callback editors can close without saving');
assert.match(callback, /onClick=\{onCancel\}[\s\S]*?>\s*Cancel\s*<\/button>/, 'callback editor renders an explicit Cancel action');

console.log('phone-wrapup-notes-route: 9 passed, 0 failed');
