/* C1 on the /roles screen: copy-on-write, reset, the diff badge, reserved names.
 *
 * The acceptance test for C1 is "two companies' trees can be made to differ,
 * where today they cannot". The database half is proven in the sandbox
 * (backend-patches/c1-role-model/sandbox/run-sandbox-proof.sh §6). This is the
 * behaviour on top of it, and every refusal has its allowed control.
 *
 * Run: node tests/per-company-role-tree-test.cjs   (exit 0 = pass)
 */

const assert = require('node:assert');
const path = require('node:path');

const T = require(path.join(__dirname, 'per-company-role-tree.build.cjs'));

let checks = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, `${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
};
const isTrue = (label, v) => ok(label, v === true, true);
const isFalse = (label, v) => ok(label, v === false, true);

const CO_A = 'c0000000-0000-4000-8000-00000000000a';
const CO_B = 'c0000000-0000-4000-8000-00000000000b';
const LISTEN = 'plan_features.monitoring.action.listen';

/* The shape read off 181: one shared row per role, no company rows at all. */
const sharedAgent = () => ({
  company_uuid: 'PREDEFINED',
  name: 'AGENT',
  permission: { plan_features: { monitoring: { access: { ALL_CALLS: true }, action: { listen: true, barge: true } }, chat: { action: { add: true } } } },
});
const rows = () => [sharedAgent(), { company_uuid: 'PREDEFINED', name: 'ADMIN', permission: { plan_features: { chat: { action: { add: true } } } } }];

/* ================================================================== */
console.log('\n§1  today: one shared tree, and the control that proves it');
/* ================================================================== */

const start = rows();
ok('1.1  the row in force for company A is the shared one', T.treeInForce(start, CO_A, 'AGENT').source, 'shared-default');
ok('1.2  ... and for company B, the same one', T.treeInForce(start, CO_B, 'AGENT').source, 'shared-default');
ok('1.3  so they read the same value', [T.readLeaf(T.treeInForce(start, CO_A, 'AGENT').row.permission, LISTEN), T.readLeaf(T.treeInForce(start, CO_B, 'AGENT').row.permission, LISTEN)], [true, true]);
ok('1.4  CONTROL a role nobody has is null, not a crash', T.treeInForce(start, CO_A, 'NOSUCH').row, null);

/* ================================================================== */
console.log('§2  copy on write — the first edit makes the company its own row');
/* ================================================================== */

const edit = T.editCompanyTree(start, CO_A, 'AGENT', LISTEN, false);
isTrue('2.1  the first edit COPIED the shared default', edit.copied);
ok('2.2  the new row belongs to company A', edit.row.company_uuid, CO_A);
ok('2.3  the leaf changed', edit.change, { path: LISTEN, from: true, to: false });
ok('2.4  THE ACCEPTANCE TEST: A now differs from the shared default',
  T.readLeaf(edit.row.permission, LISTEN), false);
ok('2.5  CONTROL: the shared row is UNTOUCHED', T.readLeaf(start[0].permission, LISTEN), true);
ok('2.6  CONTROL: company B still reads the default', T.readLeaf(T.treeInForce(start, CO_B, 'AGENT').row.permission, LISTEN), true);
ok('2.7  CONTROL: an unrelated leaf came across intact', T.readLeaf(edit.row.permission, 'plan_features.chat.action.add'), true);

const withA = [...start, edit.row];
const second = T.editCompanyTree(withA, CO_A, 'AGENT', 'plan_features.monitoring.action.barge', false);
isFalse('2.8  the SECOND edit does not copy again', second.copied);
ok('2.9  ... and keeps the first edit', T.readLeaf(second.row.permission, LISTEN), false);

const noop = T.editCompanyTree(start, CO_B, 'AGENT', LISTEN, true);
ok('2.10 ATTACK  setting a leaf to the value it already has writes NOTHING', noop.row, null);
isFalse('2.11 ... so B does not silently stop tracking the default', noop.copied);
ok('2.12 CONTROL a real change for B does write', T.editCompanyTree(start, CO_B, 'AGENT', LISTEN, false).row.company_uuid, CO_B);

/* The whole point of C1, stated as one check. */
const withBoth = [...withA, T.editCompanyTree(withA, CO_B, 'AGENT', LISTEN, true).row].filter(Boolean);
const aVal = T.readLeaf(T.treeInForce(withBoth, CO_A, 'AGENT').row.permission, LISTEN);
const bVal = T.readLeaf(T.treeInForce(withBoth, CO_B, 'AGENT').row.permission, LISTEN);
ok('2.13 TWO COMPANIES\' TREES DIFFER, which today they cannot', aVal === bVal, false);

/* ================================================================== */
console.log('§3  reset — back to tracking the default, not frozen at today');
/* ================================================================== */

const reset = T.resetToDefault(withA, CO_A, 'AGENT');
ok('3.1  reset deletes the company row', reset.deleteRow.company_uuid, CO_A);
const afterReset = withA.filter((r) => r !== reset.deleteRow);
ok('3.2  ... and the company reads the shared default again', T.treeInForce(afterReset, CO_A, 'AGENT').source, 'shared-default');
ok('3.3  ... at its CURRENT value, so later improvements still reach them', T.readLeaf(T.treeInForce(afterReset, CO_A, 'AGENT').row.permission, LISTEN), true);
ok('3.4  CONTROL resetting a company that never edited deletes nothing', T.resetToDefault(start, CO_B, 'AGENT').deleteRow, null);

/* ================================================================== */
console.log('§4  the diff-from-default badge');
/* ================================================================== */

ok('4.1  no copy means no differences', T.diffFromDefault(sharedAgent().permission, sharedAgent().permission), []);
ok('4.2  CONTROL ... and no badge', T.differenceBadge([]), '');
const diffs = T.diffFromDefault(sharedAgent().permission, edit.row.permission);
ok('4.3  one changed leaf is found, and named', diffs, [{ path: LISTEN, default: true, company: false }]);
ok('4.4  the badge counts it', T.differenceBadge(diffs), '1 change from the default');
ok('4.5  ... and pluralises', T.differenceBadge([{}, {}]), '2 changes from the default');
const added = T.writeLeaf(sharedAgent().permission, 'plan_features.newthing.action.go', true);
ok('4.6  a leaf the default does not have at all is a difference',
  T.diffFromDefault(sharedAgent().permission, added), [{ path: 'plan_features.newthing.action.go', default: undefined, company: true }]);

/* ================================================================== */
console.log('§5  reserved names — the C14 lane\'s list, imported not restated');
/* ================================================================== */

ok('5.1  ATTACK  a role may not be called ADMIN', T.checkRoleName('ADMIN').field, 'name');
ok('5.2  ATTACK  nor Super Admin', T.checkRoleName('Super Admin').field, 'name');
ok('5.3  ATTACK  nor super_admin, separators removed', T.checkRoleName('super_admin').field, 'name');
ok('5.4  ATTACK  nor SUPERVISOR', T.checkRoleName('SUPERVISOR').field, 'name');
ok('5.5  CONTROL "Billing Admin" is deliberately NOT reserved', T.checkRoleName('Billing Admin'), null);
ok('5.6  CONTROL an ordinary name is fine', T.checkRoleName('Night shift'), null);
ok('5.7  ATTACK  an empty name is refused', T.checkRoleName('  ').message, T.NAME_MESSAGES.EMPTY);
ok('5.8  ATTACK  over 20 characters is refused, not truncated', T.checkRoleName('x'.repeat(21)).message, T.NAME_MESSAGES.TOO_LONG);
ok('5.9  CONTROL exactly 20 is fine', T.checkRoleName('x'.repeat(20)), null);
ok('5.10 ATTACK  a duplicate in the same company is refused', T.checkRoleName('Night shift', ['night SHIFT']).message, T.NAME_MESSAGES.DUPLICATE);
ok('5.11 CONTROL ... and a name another company uses is fine', T.checkRoleName('Night shift', ['Day shift']), null);

console.log(`\nper-company-role-tree: ${checks} checks passed, 0 failed.\n`);
