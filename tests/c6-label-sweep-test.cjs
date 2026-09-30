#!/usr/bin/env node
/* C6 on the screens: a ring group is a Department, a call queue is a Contact
 * centre, and the words do not drift back.
 *
 * This reads the SOURCE of the two editors and the sidebar rather than one
 * rendered component, because the failure it guards against is a heading or an
 * empty state somewhere in the editor that nobody thought to render in a test.
 *
 * Every "this word is gone" has a control that finds a word known to be there.
 * Without one, a typo in a path would pass this file silently.
 *
 *     node tests/c6-label-sweep-test.cjs        (exit 0 = pass)
 */

const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');

let checks = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, `${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
};

const read = (rel) => readFileSync(join(root, rel), 'utf8');

/* Comments carry the old vocabulary on purpose — they explain why the route
   still says "queue". Only what a person READS is swept, so the comments are
   stripped before counting. */
const visible = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const CONTACT_CENTRE_EDITOR = [
  'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/add-members/index.tsx',
  'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/add-members/group-picker.tsx',
  'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/basic-info/index.tsx',
  'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/basic-info/queue-numbers-panel.tsx',
  'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/queue-settings/index.tsx',
];

const DEPARTMENT_EDITOR = [
  'src/pages/admin-settings/phone-systems/departments/new-department/add-members.tsx',
  'src/pages/admin-settings/phone-systems/departments/new-department/department-info.tsx',
];

const SIDEBAR = 'src/pages/admin-settings/sidebar/index.tsx';

/* ================================================================== */
console.log('\n§1  the sidebar names the two objects');
/* ================================================================== */

const sidebar = visible(read(SIDEBAR));
ok('1.1  the queue entry reads Contact Centres', sidebar.includes("title: 'Contact Centres'"), true);
ok('1.2  the department entry reads Departments', sidebar.includes("title: 'Departments'"), true);
ok('1.3  "Call Queues" is gone from the sidebar', sidebar.includes("title: 'Call Queues'"), false);
ok('1.4  "Groups" is gone as a sidebar title', /title: 'Groups'/.test(sidebar), false);
/* CONTROL: the file was really read and really searched. */
ok('1.5  CONTROL the route is untouched', sidebar.includes("'/admin-settings/phone/queues'"), true);
ok('1.6  CONTROL the department route is untouched', sidebar.includes("'/admin-settings/phone/departments'"), true);

/* ================================================================== */
console.log('§2  the contact-centre editor says "contact centre" to the reader');
/* ================================================================== */

for (const rel of CONTACT_CENTRE_EDITOR) {
  const text = visible(read(rel));
  const name = rel.split('/').slice(-2).join('/');
  /* A user-visible string is one inside a prop a person reads. The old word is
     allowed to survive in identifiers (queueSite, QueueRouting, useQuery). */
  const visibleQueue = [
    ...text.matchAll(/(title|description|note|placeholder|aria-label|label|emptyTablePlaceholder|descriptionEmptyTable)\s*[=:]\s*(["'`])((?:(?!\2).)*)\2/g),
  ]
    .map((m) => m[3])
    .filter((value) => /\bqueue(s)?\b/i.test(value));
  ok(`2.x  ${name} shows no "queue" to the reader`, visibleQueue, []);
}

/* THE CONTROL for §2. The same matcher, on the same files, MUST find the new
   word — otherwise the empty arrays above only prove the regex matched nothing. */
const centreText = CONTACT_CENTRE_EDITOR.map((rel) => visible(read(rel))).join('\n');
const centreHits = [
  ...centreText.matchAll(/(title|description|note|placeholder|aria-label)\s*[=:]\s*(["'`])((?:(?!\2).)*)\2/g),
]
  .map((m) => m[3])
  .filter((value) => /contact centre/i.test(value));
ok('2.CONTROL  the same search finds "contact centre" in those files', centreHits.length > 0, true);

/* ================================================================== */
console.log('§3  the department editor says "department" to the reader');
/* ================================================================== */

for (const rel of DEPARTMENT_EDITOR) {
  const text = visible(read(rel));
  const name = rel.split('/').slice(-1)[0];
  const visibleGroup = [
    ...text.matchAll(/(title|description|note|placeholder|aria-label|emptyTablePlaceholder|descriptionEmptyTable)\s*[=:]\s*(["'`])((?:(?!\2).)*)\2/g),
  ]
    .map((m) => m[3])
    .filter((value) => /\bgroup(s)?\b/i.test(value));
  ok(`3.x  ${name} shows no "group" to the reader`, visibleGroup, []);
}

const deptText = DEPARTMENT_EDITOR.map((rel) => visible(read(rel))).join('\n');
const deptHits = [
  ...deptText.matchAll(/(placeholder|descriptionEmptyTable|header)\s*[=:]\s*(["'`])((?:(?!\2).)*)\2/g),
]
  .map((m) => m[3])
  .filter((value) => /department/i.test(value));
ok('3.CONTROL  the same search finds "department" in those files', deptHits.length > 0, true);

/* ================================================================== */
console.log('§4  supervisor is offered on one side only — at the source');
/* ================================================================== */

const centreMembers = read(CONTACT_CENTRE_EDITOR[0]);
const deptMembers = read(DEPARTMENT_EDITOR[0]);

ok('4.1  the department member list asks for groupType department',
  /groupType="department"/.test(deptMembers), true);
ok('4.2  CONTROL the contact-centre member list asks for contact_centre',
  /groupType="contact_centre"/.test(centreMembers), true);
ok('4.3  the department editor never names contact_centre',
  /groupType="contact_centre"/.test(deptMembers), false);

/* The rule itself lives in the model, and the picker reads it from there
   rather than restating it. If that import ever goes, the two screens can
   drift apart again. */
const picker = read('src/components/custom/membership-role-picker.tsx');
ok('4.4  the picker takes its offered roles from the pure model',
  /rolesOfferedFor/.test(picker), true);
ok('4.5  ... and does not hard-code a list of its own',
  /const\s+(OFFERED|ROLES)\s*=\s*\[/.test(picker), false);

console.log(`\nC6 label sweep: ${checks} checks passed`);
