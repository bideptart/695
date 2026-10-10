const { readRoleTemplates, setRoleTemplate, templateForRole, settingsFromTemplate, withStarterSettings, describeStarter, offerStarterOnRoleChange, describeStarterOffer, ROLE_TEMPLATES_KEY } = require('./role-templates.build.cjs');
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

/* ---- The EDIT path: a role change on an EXISTING person ------------------
   The audit reported this file missing; it was not - it was shipped in
   efc7fd93 and wired to ADD only. These are the assertions for the half that
   really was missing. Every "it would set this" is paired with a case where the
   person already chose, because a template that overwrites a choice is worse
   than no template at all. */
const editTemplates = [
  { uuid: 't1', name: 'Agents', settings: { recording: { automatic: { enabled: true } }, transcription: true } },
  { uuid: 't3', name: 'Empty', settings: {} },
];
const editMap = { supervisor: 't1', blank: 't3', gone: 'missing' };

const fresh = offerStarterOnRoleChange({ currentSettings: { group: { label: '' } }, map: editMap, roleId: 'supervisor', templates: editTemplates });
t('EDIT: a person with no answers is offered both keys', fresh.adds.length === 2 && fresh.keeps.length === 0);
t('EDIT: and the merged settings carry them', fresh.settings.transcription === true && fresh.settings.recording.automatic.enabled === true);
t('EDIT: and keep what the person already had', fresh.settings.group.label === '');
t('EDIT: the template is named', fresh.template.uuid === 't1');

const chose = offerStarterOnRoleChange({ currentSettings: { recording: { automatic: { enabled: false } } }, map: editMap, roleId: 'supervisor', templates: editTemplates });
t('EDIT: a key the person chose is KEPT, not overwritten', chose.keeps.length === 1 && chose.keeps[0].key === 'recording');
t('EDIT: their own value survives into the merged settings', chose.settings.recording.automatic.enabled === false);
t('EDIT: only the unanswered key is added', chose.adds.length === 1 && chose.adds[0].key === 'transcription');

const explicitFalse = offerStarterOnRoleChange({ currentSettings: { transcription: false }, map: editMap, roleId: 'supervisor', templates: editTemplates });
t('EDIT: an explicit false is a choice and is kept', explicitFalse.settings.transcription === false && explicitFalse.keeps.some((c) => c.key === 'transcription'));

const storedNull = offerStarterOnRoleChange({ currentSettings: { transcription: null }, map: editMap, roleId: 'supervisor', templates: editTemplates });
t('EDIT: a stored null is not a choice', storedNull.adds.some((c) => c.key === 'transcription') && storedNull.settings.transcription === true);

const allChosen = offerStarterOnRoleChange({ currentSettings: { recording: { automatic: { enabled: false } }, transcription: false }, map: editMap, roleId: 'supervisor', templates: editTemplates });
t('EDIT: nothing to add means nothing to send', allChosen.adds.length === 0 && allChosen.settings === null);
t('EDIT: and it says so rather than offering an empty apply', describeStarterOffer(allChosen).includes('Nothing would change'));

t('EDIT: a role with no template offers nothing', offerStarterOnRoleChange({ currentSettings: {}, map: editMap, roleId: 'other', templates: editTemplates }).template === null);
t('EDIT: a link to a deleted template offers nothing', offerStarterOnRoleChange({ currentSettings: {}, map: editMap, roleId: 'gone', templates: editTemplates }).settings === null);
t('EDIT: an empty template offers nothing', offerStarterOnRoleChange({ currentSettings: {}, map: editMap, roleId: 'blank', templates: editTemplates }).settings === null);
t('EDIT: no settings at all is not a crash', offerStarterOnRoleChange({ currentSettings: null, map: editMap, roleId: 'supervisor', templates: editTemplates }).adds.length === 2);

t('EDIT: the preview names the template and the settings in plain English', describeStarterOffer(fresh).includes('Agents') && describeStarterOffer(fresh).includes('call recording'));
t('EDIT: and says how many of their own choices are left alone', describeStarterOffer(chose).includes('1 setting they chose themselves'));
t('EDIT: no template, no sentence', describeStarterOffer({ template: null, adds: [], keeps: [], settings: null }) === '');

const beforeEdit = JSON.stringify({ recording: { automatic: { enabled: false } } });
const subject = { recording: { automatic: { enabled: false } } };
offerStarterOnRoleChange({ currentSettings: subject, map: editMap, roleId: 'supervisor', templates: editTemplates });
t('EDIT: the person record handed in is not mutated', JSON.stringify(subject) === beforeEdit);


/* ===== RE-AUDIT R-9. The offer must respect locks ======================== */
/* The defect, in one sentence: under a VALUELESS company lock the person has no
   value of their own, which is exactly the condition this function used to read
   as "safe to add". So a role change offered to write a person-level value for
   a rule the company had locked, previewed it as an ordinary addition, and the
   save went through because the admin path is allowed by design. The person's
   own screen then read "Set by you" for a setting they never touched and cannot
   change. */

const locks = (...keys) => (key) => keys.indexOf(key) !== -1;

const lockedOffer = offerStarterOnRoleChange({
  currentSettings: {},                       /* THE VALUELESS LOCK CASE: no value at all */
  map: editMap, roleId: 'supervisor', templates: editTemplates,
  isLocked: locks('recording'),
});
t('R-9: a locked key is NOT offered as an add', !lockedOffer.adds.some((c) => c.key === 'recording'));
t('R-9: it is reported in its own bucket instead', lockedOffer.locked.length === 1 && lockedOffer.locked[0].key === 'recording');
t('R-9: and it never reaches the settings blob that would be saved',
  lockedOffer.settings !== null && lockedOffer.settings.recording === undefined);
t('R-9: the unlocked key in the same template is still offered',
  lockedOffer.adds.length === 1 && lockedOffer.adds[0].key === 'transcription');

/* CONTROL: the same call with nothing locked DOES offer it, so the assertions
   above are about the lock and not about the fixture. */
const unlockedControl = offerStarterOnRoleChange({
  currentSettings: {}, map: editMap, roleId: 'supervisor', templates: editTemplates,
  isLocked: locks(),
});
t('R-9 CONTROL: with nothing locked, the same key IS offered',
  unlockedControl.adds.some((c) => c.key === 'recording') && unlockedControl.locked.length === 0);
t('R-9 CONTROL: and it does reach the blob', unlockedControl.settings.recording !== undefined);

/* A locked key the person DOES hold is a keep, not an add, and not a lie: it is
   still reported as held by the rule rather than as their own choice. */
const lockedAndHeld = offerStarterOnRoleChange({
  currentSettings: { recording: { automatic: { enabled: false } } },
  map: editMap, roleId: 'supervisor', templates: editTemplates,
  isLocked: locks('recording'),
});
t('R-9: a locked key the person holds is still not offered',
  !lockedAndHeld.adds.some((c) => c.key === 'recording') && lockedAndHeld.locked.length === 1);
t('R-9: and their stored value is untouched', lockedAndHeld.settings.recording.automatic.enabled === false);

/* Everything locked: nothing to offer, and it says the right reason. */
const allLocked = offerStarterOnRoleChange({
  currentSettings: {}, map: editMap, roleId: 'supervisor', templates: editTemplates,
  isLocked: locks('recording', 'transcription'),
});
t('R-9: everything locked means nothing to send', allLocked.adds.length === 0 && allLocked.settings === null);
t('R-9: and the sentence says it is the company rule, not their own choice',
  describeStarterOffer(allLocked).includes('set by a company rule'));

t('R-9: the preview names the locked settings',
  describeStarterOffer(lockedOffer).includes('call recording') &&
  describeStarterOffer(lockedOffer).includes('set by a company rule'));

/* THE HONESTY LABEL. A caller that supplies no reader has not checked anything,
   and must not be read as "nothing is locked". */
const unchecked = offerStarterOnRoleChange({
  currentSettings: {}, map: editMap, roleId: 'supervisor', templates: editTemplates,
});
t('R-9: no reader means the check was NOT performed', unchecked.lockCheck === 'not-performed');
t('R-9: and the preview says so out loud',
  describeStarterOffer(unchecked).includes('has not been checked against your company rules'));
t('R-9: a supplied reader reports its reach', lockedOffer.lockCheck === 'full');

const companyOnly = offerStarterOnRoleChange({
  currentSettings: {}, map: editMap, roleId: 'supervisor', templates: editTemplates,
  isLocked: locks('recording'), lockCheck: 'company-only',
});
t('R-9: a company-only check says which tier it could not see',
  companyOnly.lockCheck === 'company-only' &&
  describeStarterOffer(companyOnly).includes('Office rules for this person were not read'));

/* And the screen really does supply one. A library that can be honest and a
   caller that never asks it to is the same defect wearing a better coat. */
const screenSource = require('fs').readFileSync(
  require('path').join(__dirname, '..', 'src/pages/admin-settings/people/update-forwarding/index.tsx'), 'utf8');
t('R-9: the role-change screen passes a lock reader', screenSource.includes('isLocked: isFeatureLocked'));
t('R-9: and declares how far it can see', screenSource.includes("lockCheck: 'company-only'"));
t('R-9: and reads the rule at the path the record really uses', screenSource.includes('ruleNodePath('));

console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
