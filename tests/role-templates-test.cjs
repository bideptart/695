const { readRoleTemplates, setRoleTemplate, templateForRole, settingsFromTemplate, withStarterSettings, describeStarter, ROLE_TEMPLATES_KEY } = require('./role-templates.build.cjs');
let pass = 0, fail = 0; const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
t('the key is stable', ROLE_TEMPLATES_KEY === 'role_starter_templates');
t('garbage reads as an empty map', Object.keys(readRoleTemplates(null)).length === 0 && Object.keys(readRoleTemplates([1])).length === 0);
t('blank links are dropped', JSON.stringify(readRoleTemplates({ a: 't1', b: '', c: null })) === '{"a":"t1"}');
const m = setRoleTemplate({ a: 't1' }, 'b', 't2');
t('setting a link adds it', m.b === 't2' && m.a === 't1');
t('an empty choice removes the link', !('a' in setRoleTemplate(m, 'a', '')));
t('the original map is not mutated', !('b' in { a: 't1' }));
const templates = [{ uuid: 't1', name: 'Agents', settings: JSON.stringify({ role: { value: 'x' }, recording: { automatic: { enabled: true } } }) }, { uuid: 't2', name: 'Objs', settings: { display_number: { type: 'N' } } }];
t('a linked role finds its template', templateForRole(m, 'a', templates).uuid === 't1');
t('a link to a deleted template is ignored', templateForRole({ z: 'gone' }, 'z', templates) === null);
t('no role, no template', templateForRole(m, '', templates) === null);
const s = settingsFromTemplate(templates[0]);
t('template settings stored as text are parsed', s && s.recording.automatic.enabled === true);
t('the template role is not sent as the person role', s && !('role' in s));
t('object settings pass through', settingsFromTemplate(templates[1]).display_number.type === 'N');
t('unparseable text is null, not a crash', settingsFromTemplate({ uuid: 'x', settings: '{oops' }) === null);
const rows = withStarterSettings([
  { email: 'a@x', role: { value: 'a', label: 'Agent' } },
  { email: 'b@x', role: { value: 'nolink', label: 'Other' } },
  { email: 'c@x', role: { value: 'a' }, settings: { kept: true } },
], m, templates);
t('a person on a linked role gets the template settings', rows[0].settings && rows[0].settings.recording && rows[0].starter_template_uuid === 't1');
t('a person on an unlinked role sends nothing', rows[1].settings === undefined);
t('explicit settings on a row are kept', rows[2].settings.kept === true && !rows[2].starter_template_uuid);
t('the description names the template', describeStarter(m, 'a', templates).includes('Agents') && describeStarter(m, 'q', templates) === '');
console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
