const {
  showValue, diffSettings, entriesForSection, entriesForSecurityAudit,
  buildChangeLog, filterChangeLog, changeLogToCsv, sectionLabel,
  entriesForAuditLog, auditArea, NOT_RECORDED,
  readOutcome, isRefusal, outcomeLabel,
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


console.log('  --- the server audit log ---');
const audit = entriesForAuditLog([
  { action: 'people.update', entity_type: 'person', entity_uuid: 'u1', summary: 'Edited a person', changes: { first_name: { from: null, to: 'Sam' }, password: { from: null, to: '[hidden]' } }, actor_uuid: 'a1', actor_name: 'Priya', created_at: '2026-09-14T12:00:00Z' },
  { action: 'recordings.play', entity_type: 'recording', entity_uuid: 'call-1.wav', summary: 'Opened recording call-1.wav', changes: null, actor_uuid: 'a2', created_at: '2026-09-14T12:01:00Z' },
  { action: '', created_at: 'x' },
]);
t('one line per changed field', audit.filter((e) => e.section === 'people').length === 2);
t('a generic-trail before reads as not recorded', audit[0].before === NOT_RECORDED && audit[0].after === 'Sam');
t('a row with no changes is one line naming the entity', audit.some((e) => e.section === 'recordings' && e.after === 'recording call-1.wav'));
t('rows without an action are dropped', audit.length === 3);
t('the area comes from the action key', auditArea('desk-phones.add') === 'desk-phones' && sectionLabel('desk-phones') === 'Desk phones');
t('an actor without a name falls back to the uuid', audit.find((e) => e.section === 'recordings').actor === 'a2');
const merged = buildChangeLog({}, [], [{ action: 'sites.upsert', created_at: '2026-09-14T13:00:00Z', changes: { name: { from: null, to: 'Delhi' } } }]);
t('audit rows merge into the log with source audit', merged.length === 1 && merged[0].source === 'audit' && merged[0].section === 'sites');
const legacy = entriesForSection('recording', [{version:1,changed_at:'2026-09-18T01:00:00Z',changed_by:'id',changed_by_name:'Recorded actor',settings:{}}])[0];
t('actual changed_* history metadata is recognized',legacy.at==='2026-09-18T01:00:00Z' && legacy.actor==='Recorded actor' && legacy.actor_uuid==='id');
const central=entriesForAuditLog([{uuid:'event',action:'user_profile.updated',source:'central',before_recorded:true,version:'7',correlation_id:'correlation-42',entity_uuid:'person-42',evidence:'transactional_history',changes:{job_title:{from:null,to:'Manager'}}}]);
t('central recorded null is empty, not an invented missing value',central[0].before==='empty');
t('central evidence and version survive',central[0].source==='central' && central[0].version==='7' && central[0].event_id==='event');
t('correlation and subject searchable',filterChangeLog(central,{text:'correlation-42'}).length===1 && filterChangeLog(central,{text:'person-42'}).length===1);
t('CSV includes central correlation, subject and evidence',changeLogToCsv(central).includes('correlation-42') && changeLogToCsv(central).includes('transactional_history'));
t('CSV neutralizes spreadsheet formula prefixes',changeLogToCsv([{...central[0],actor:' =HYPERLINK("bad")',after:'\t=cmd'}]).includes("' =HYPERLINK") && changeLogToCsv([{...central[0],after:'@SUM(1)'}]).includes("'@SUM(1)"));

console.log('  --- C9: what happened, not just that something did ---');
const outcomes = entriesForAuditLog([
  { action: 'people.role.bulk', summary: 'Changed the role of 2 people — refused: Only an administrator can change a role.', outcome: 'rejected', status_code: 422, created_at: '2026-09-21T09:00:00Z' },
  { action: 'recordings.play', summary: 'Opened recording call-9.wav', outcome: 'denied', status_code: 403, created_at: '2026-09-21T09:01:00Z' },
  { action: 'sites.upsert', summary: 'Saved location Delhi', outcome: 'succeeded', status_code: 200, created_at: '2026-09-21T09:02:00Z' },
  { action: 'numbers.assign', summary: 'Assigned a number', outcome: 'failed', status_code: 500, created_at: '2026-09-21T09:03:00Z' },
  { action: 'people.add', summary: 'Added sam@example.com', created_at: '2026-09-21T09:04:00Z' },
]);
t('the outcome is carried onto the entry', outcomes[0].outcome === 'rejected' && outcomes[0].status_code === 422);
t('a row with no outcome is undefined, not a success', outcomes[4].outcome === undefined);
t('an unknown word is not read as a success', readOutcome('probably fine') === undefined);
t('a missing outcome reads as not recorded', outcomeLabel(undefined) === NOT_RECORDED);
t('denied and rejected are both refusals', isRefusal('denied') && isRefusal('rejected'));
t('a success is not a refusal, and neither is a 5xx failure', !isRefusal('succeeded') && !isRefusal('failed'));
t('"Refusals only" keeps the 403 and the 422 and nothing else', filterChangeLog(outcomes, { outcome: 'refusals' }).length === 2);
t('and a row with no outcome is NOT counted as a refusal', !filterChangeLog(outcomes, { outcome: 'refusals' }).some((e) => e.outcome === undefined));
t('one outcome word can be filtered on its own', filterChangeLog(outcomes, { outcome: 'failed' }).length === 1);
t('no outcome filter shows everything', filterChangeLog(outcomes, { outcome: '' }).length === 5);
t('the reason the guard gave is in the row and searchable',
  outcomes[0].field.includes('refused: Only an administrator')
  && filterChangeLog(outcomes, { text: 'only an administrator' }).length === 1);
t('the outcome word is searchable', filterChangeLog(outcomes, { text: 'refused' }).length >= 1);
const outcomeCsv = changeLogToCsv(outcomes);
t('CSV has an Outcome and a Status column', outcomeCsv.startsWith('"When","Section","Setting","Outcome","Status"'));
t('CSV writes the refusal and its status code', outcomeCsv.includes('"Rejected","422"'));
t('CSV says not recorded where the server did not record one', outcomeCsv.includes('"' + NOT_RECORDED + '",""'));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
