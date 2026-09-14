const {
  showValue, diffSettings, entriesForSection, entriesForSecurityAudit,
  buildChangeLog, filterChangeLog, changeLogToCsv, sectionLabel,
} = require('./change-log.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- showing a value ---');
t('undefined is a dash', showValue(undefined) === '—');
t('null is empty', showValue(null) === 'empty');
t('booleans read as on/off', showValue(true) === 'on' && showValue(false) === 'off');
t('an empty string says empty', showValue('') === 'empty');
t('objects are compact JSON', showValue({ a: 1 }) === '{"a":1}');
t('long values are clipped', showValue('x'.repeat(300)).length === 120);

console.log('  --- diffing two versions ---');
const v1 = { language: 'en', hours: { type: 'weekly', value: { monday: { open: true } } }, list: [1, 2] };
const v2 = { language: 'fr', hours: { type: 'weekly', value: { monday: { open: false } } }, list: [1, 2, 3] };
const d = diffSettings(v1, v2);
t('a changed leaf is one row', d.some((c) => c.field === 'language' && c.before === 'en' && c.after === 'fr'));
t('nested leaves are dotted paths', d.some((c) => c.field === 'hours.value.monday.open'));
t('an array counts as one change', d.filter((c) => c.field === 'list').length === 1);
t('unchanged leaves are not listed', !d.some((c) => c.field === 'hours.type'));
t('identical versions diff to nothing', diffSettings(v1, JSON.parse(JSON.stringify(v1))).length === 0);
t('a key added is reported with an undefined before', diffSettings({}, { a: 1 })[0].before === undefined);

console.log('  --- history rows for a section ---');
const rows = [
  { section: 'policies', version: 2, updated_at: '2026-09-14T10:00:00Z', updated_by: 'u2', updated_by_name: 'Priya', settings: v2 },
  { section: 'policies', version: 1, updated_at: '2026-09-13T10:00:00Z', updated_by: 'u1', updated_by_name: 'Sam', settings: v1 },
];
const e = entriesForSection('policies', rows);
t('the earliest version is reported as saved, not diffed', e[0].field === '' && e[0].actor === 'Sam');
t('later versions produce one line per changed field', e.filter((x) => x.version === 2).length === 3);
t('the actor is the display name', e.find((x) => x.field === 'language').actor === 'Priya');
t('a save with nothing changed says so', entriesForSection('x', [
  { version: 1, updated_at: '2026-09-01T00:00:00Z', settings: { a: 1 } },
  { version: 2, updated_at: '2026-09-02T00:00:00Z', settings: { a: 1 } },
])[1].after === 'Saved with no field changed');
t('a missing name falls back to the uuid, then Unknown',
  entriesForSection('x', [{ version: 1, updated_at: 't', updated_by: 'abc', settings: {} }])[0].actor === 'abc' &&
  entriesForSection('x', [{ version: 1, updated_at: 't', settings: {} }])[0].actor === 'Unknown');

console.log('  --- security audit rows ---');
const s = entriesForSecurityAudit([{ at: '2026-09-14T11:00:00Z', actor_name: 'Priya', action: 'add', detail: '1.2.3.4/32 Head office' }, { at: '', action: 'add', detail: 'dropped' }]);
t('an allowlist action reads as a sentence', s[0].field === 'IP allowlist entry added' && s[0].after.includes('Head office'));
t('rows without a time are dropped', s.length === 1);

console.log('  --- the whole log ---');
const all = buildChangeLog({ policies: rows }, [{ at: '2026-09-14T11:00:00Z', actor_name: 'Priya', action: 'add', detail: 'x' }]);
t('newest first', all[0].source === 'security' && all[all.length - 1].actor === 'Sam');
t('filter by section', filterChangeLog(all, { section: 'security' }).length === 1);
t('filter by actor', filterChangeLog(all, { actor: 'Sam' }).length === 1);
t('free text matches a value', filterChangeLog(all, { text: 'fr' }).some((x) => x.field === 'language'));
t('free text matches the section label', filterChangeLog(all, { text: 'policies' }).length >= 3);
const csv = changeLogToCsv(all.slice(0, 1));
t('csv has a header and quoted cells', csv.split('\r\n').length === 2 && csv.startsWith('"When","Section"'));
t('a quote inside a value is doubled', changeLogToCsv([{ ...all[0], after: 'say "hi"' }]).includes('"say ""hi"""'));
t('section labels are human', sectionLabel('operational_hours').startsWith('Phone rules') && sectionLabel('some_new_key') === 'Some new key');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
