/* Company > Phone rules > voicemail: the summary must say what is stored, and must
   never turn a missing value into a claim. Run: node tests/company-voicemail-rules-test.cjs */
const fs = require('fs'); const path = require('path'); const ts = require('typescript');
const src = fs.readFileSync(path.join(__dirname, '../src/lib/company-voicemail-rules.ts'), 'utf8');
const mod = { exports: {} };
new Function('module', 'exports', ts.transpileModule(src, { compilerOptions: { module: 'CommonJS', target: 'ES2020' } }).outputText)(mod, mod.exports);
const { summariseVoicemailRules, describeRetention } = mod.exports;
let passed = 0, failed = 0;
const is = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) passed++; else { failed++; console.error(`FAIL ${name}\n  expected ${JSON.stringify(b)}\n  actual   ${JSON.stringify(a)}`); } };
const by = (rows, id) => rows.find((r) => r.id === id);

// 1. nothing saved: every row present, defaults named as defaults
const empty = summariseVoicemailRules(null);
is('six rows', empty.map((r) => r.id), ['greeting', 'max_length', 'pin_minimum', 'pin_rollout', 'retention', 'new_people_text']);
is('empty greeting', by(empty, 'greeting').value, 'The standard greeting');
is('empty length says not set', by(empty, 'max_length').value.startsWith('Not set'), true);
is('empty pin says not set', by(empty, 'pin_minimum').value.startsWith('Not set'), true);
is('empty retention', by(empty, 'retention').value, 'Kept until somebody deletes them');
is('empty new people', by(empty, 'new_people_text').value, 'Off');

// 2. stored values, settings as a JSON string (older records)
const full = summariseVoicemailRules({
  settings: JSON.stringify({ company_policies: { voicemail: { max_message_minutes: 1, min_pin_length: '6', transcription_default: true }, data_retention: { voicemails: { mode: 'days', days: 90 } } } }),
  greetings: { voicemail: { enabled: true, label: 'Main', value: 'abc-123', apply: true } },
});
is('own greeting', by(full, 'greeting').value, 'Your own recording');
is('singular minute', by(full, 'max_length').value, '1 minute');
is('pin from string', by(full, 'pin_minimum').value, '6 digits');
is('retention days', by(full, 'retention').value, 'Deleted after 90 days');
is('new people on', by(full, 'new_people_text').value, 'On');

// 3. edge cases that must not read as a rule
is('flags alone are not a greeting', by(summariseVoicemailRules({ greetings: { voicemail: { enabled: false, value: '', apply: true, locked: true } } }), 'greeting').value, 'The standard greeting');
is('switched-off greeting', by(summariseVoicemailRules({ greetings: { voicemail: { enabled: false, value: 'abc' } } }), 'greeting').value, 'The standard greeting');
is('days mode without days', describeRetention({ mode: 'days', days: null }), 'Kept until somebody deletes them');
is('immediate', describeRetention({ mode: 'immediate' }), 'Not kept');
is('one day', describeRetention({ mode: 'days', days: 1 }), 'Deleted after 1 day');
is('broken JSON', by(summariseVoicemailRules({ settings: '{oops' }), 'pin_minimum').value, 'Not set — 4 digits');
is('zero minutes is not a limit', by(summariseVoicemailRules({ settings: { company_policies: { voicemail: { max_message_minutes: 0 } } } }), 'max_length').value.startsWith('Not set'), true);
is('every row links inside company settings', full.every((r) => r.editPath.startsWith('/admin-settings/company/')), true);

console.log(`${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
