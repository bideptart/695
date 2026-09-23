/* The feature probe that keeps four screens honest.
 *
 * The question this answers is not "is the code right" but "can this module
 * ever say YES when it should say NO". Every absent case below has a present
 * control beside it, because a reader that always returned false would pass
 * half of this file without doing anything at all.
 *
 * Run: node tests/role-model-capability-test.cjs   (exit 0 = pass)
 */

const assert = require('node:assert');
const path = require('node:path');

const C = require(path.join(__dirname, 'role-model-capability.build.cjs'));
const W = require(path.join(__dirname, 'group-words.build.cjs'));

let checks = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, `${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
};
const isTrue = (label, v) => ok(label, v === true, true);
const isFalse = (label, v) => ok(label, v === false, true);

const ALL_ON = {
  office_scope: true,
  per_company_roles: true,
  membership_roles: true,
  supervisor_duty_switch: true,
};

/* ================================================================== */
console.log('\n§1  absent unless the server says present');
/* ================================================================== */

ok('1.1  undefined is absent', C.readRoleModelCapability(undefined), C.NO_ROLE_MODEL);
ok('1.2  null is absent', C.readRoleModelCapability(null), C.NO_ROLE_MODEL);
ok('1.3  an empty body is absent', C.readRoleModelCapability({}), C.NO_ROLE_MODEL);
ok('1.4  a 404 body is absent', C.readRoleModelCapability({ status: 404, data: { message: 'Not Found' } }), C.NO_ROLE_MODEL);
ok('1.5  a body with no capability block is absent',
  C.readRoleModelCapability({ data: { data: { result: { rows: [] } } } }), C.NO_ROLE_MODEL);
ok('1.6  a thrown request is absent', C.capabilityFromProbeError(new Error('Network Error')), C.NO_ROLE_MODEL);

/* THE CONTROL. Without this the five zeros above prove nothing — a reader
   hard-wired to false would pass every one of them. */
ok('1.7  CONTROL a real block at the top level IS read',
  C.readRoleModelCapability({ role_model: ALL_ON }), ALL_ON);
ok('1.8  CONTROL the same block nested where axios really puts it',
  C.readRoleModelCapability({ data: { data: { result: { capabilities: { role_model: ALL_ON } } } } }), ALL_ON);
ok('1.9  CONTROL one feature on, three off',
  C.readRoleModelCapability({ capabilities: { role_model: { membership_roles: true } } }),
  { office_scope: false, per_company_roles: false, membership_roles: true, supervisor_duty_switch: false });

/* ================================================================== */
console.log('§2  only a real boolean true is a yes');
/* ================================================================== */

const truthy = (value) => C.readRoleModelCapability({ role_model: { office_scope: value } }).office_scope;
isFalse('2.1  the string "true" is not a yes', truthy('true'));
isFalse('2.2  the number 1 is not a yes', truthy(1));
isFalse('2.3  the string "yes" is not a yes', truthy('yes'));
isFalse('2.4  an object is not a yes', truthy({}));
isTrue('2.5  CONTROL a real true IS a yes', truthy(true));

/* A block that is not an object is not a block. */
ok('2.6  a string where the block should be is absent',
  C.readRoleModelCapability({ role_model: 'enabled' }), C.NO_ROLE_MODEL);
ok('2.7  an array where the block should be is absent',
  C.readRoleModelCapability({ role_model: ['office_scope'] }), C.NO_ROLE_MODEL);

/* ================================================================== */
console.log('§3  nothing enforced yet');
/* ================================================================== */

isTrue('3.1  all four off means nothing is enforced', C.nothingEnforcedYet(C.NO_ROLE_MODEL));
isFalse('3.2  CONTROL one on means something is', C.nothingEnforcedYet({ ...C.NO_ROLE_MODEL, office_scope: true }));
isFalse('3.3  CONTROL all on', C.nothingEnforcedYet(ALL_ON));

/* ================================================================== */
console.log('§4  a refusal is not an absence');
/* ================================================================== */

const forbidden = { response: { status: 403, data: {} } };
const missing = { response: { status: 404, data: {} } };

isTrue('4.1  403 is a refusal', C.isRefusal(forbidden));
isTrue('4.2  a bare status works too', C.isRefusal({ status: 403 }));
isFalse('4.3  CONTROL 404 is not a refusal', C.isRefusal(missing));
isFalse('4.4  CONTROL 500 is not a refusal', C.isRefusal({ response: { status: 500 } }));
isFalse('4.5  CONTROL a network error is not a refusal', C.isRefusal(new Error('offline')));

ok('4.6  the refusal says who can, in the owner\'s words',
  C.refusalMessage(forbidden, C.WHO_CAN.office_scope),
  "You don't have permission to change this — the account owner or an account admin can.");
ok('4.7  the server\'s own message wins when it sent one',
  C.refusalMessage({ response: { status: 403, data: { message: 'That person is at a location you do not manage.' } } }, C.WHO_CAN.office_scope),
  'That person is at a location you do not manage.');
ok('4.8  a blank server message does not win',
  C.refusalMessage({ response: { status: 403, data: { message: '   ' } } }, C.WHO_CAN.membership_roles),
  "You don't have permission to change this — an admin of this group can.");

ok('4.9  describeError marks a 403 as refused',
  C.describeError(forbidden, C.WHO_CAN.office_scope),
  { refused: true, message: "You don't have permission to change this — the account owner or an account admin can." });
ok('4.10 CONTROL describeError marks a 500 as retryable',
  C.describeError({ response: { status: 500, data: {} } }, C.WHO_CAN.office_scope),
  { refused: false, message: 'That could not be saved. Try again.' });

/* The honesty label is one string, in one place, so a screen cannot invent a
   softer version of it. */
ok('4.11 the label is the one the brief asked for', C.UNAVAILABLE_LABEL, 'Available after the next release');

/* ================================================================== */
console.log('§5  C6: two objects, two words');
/* ================================================================== */

ok('5.1  a ring group is a Department', W.wordsFor('department').one, 'Department');
ok('5.2  a call queue is a Contact centre', W.wordsFor('contact_centre').one, 'Contact centre');
ok('5.3  a department member is a member', W.wordsFor('department').member, 'member');
ok('5.4  a contact-centre member is an agent', W.wordsFor('contact_centre').member, 'agent');
ok('5.5  the two are never the same word', W.wordsFor('department').one === W.wordsFor('contact_centre').one, false);
ok('5.6  an unknown type gets the neutral word, not an invented one',
  W.wordsFor('nonsense_type').one, 'Group');
ok('5.7  CONTROL a known type does NOT get the neutral word',
  W.wordsFor('contact_centre').one === 'Group', false);

/* The retired words list is what the sweep test reads. An empty list would
   make that test pass without checking anything. */
ok('5.8  the retired list is not empty', W.RETIRED_WORDS.length > 0, true);
ok('5.9  every retired word has a replacement, and they differ',
  W.RETIRED_WORDS.every((row) => row.was && row.now && row.was !== row.now), true);

console.log(`\nrole-model-capability + group-words: ${checks} checks passed`);
