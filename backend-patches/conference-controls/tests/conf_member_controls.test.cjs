/* The DECISION behind "mute or hold one person on a conference".
 *
 * Every refusal here is a way somebody could otherwise act on a call they have
 * no business touching. The function under test is the exact text the patch
 * injects into the bundle - printed by `--print-snippet`, not a copy of it - so
 * what passes here is what runs on the switch.
 *
 *   node tests/conf_member_controls.test.cjs
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');

const snippet = execFileSync('python3', [path.join(__dirname, '..', 'patch_esl_manager_conf_member_controls.py'), '--print-snippet'], { encoding: 'utf-8' });
const __mcmConfCtl = new Function(`${snippet}; return __mcmConfCtl;`)();

const members = () => [
  { uniqueId: 'u-owner', confId: 'c1', domain: 'acme.example', userNumber: '1000_web', userName: 'Sunil', memberId: '1', fsServer: 'fs-a' },
  { uniqueId: 'u-hanif', confId: 'c1', domain: 'acme.example', userNumber: '1852', userName: 'Hanif', memberId: '2', fsServer: 'fs-a' },
  { uniqueId: 'u-outside', confId: 'c1', domain: 'acme.example', userNumber: '+919004583988', userName: 'Customer', memberId: 3, fsServer: 'fs-a' },
];
const ask = (over = {}) => ({ confId: 'c1', uniqueId: 'u-hanif', action: 'mute', domain: 'acme.example', requested_extension: '1000', ...over });

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`  ok  ${name}`); };

console.log('allowed');
check('a member mutes another member', () => {
  const d = __mcmConfCtl.decide(members(), ask());
  assert.equal(d.ok, true);
  assert.deepEqual(d.commands, ['c1 mute 2']);
  assert.deepEqual(d.state, { isMuted: true });
  assert.equal(d.fsServer, 'fs-a');
});
check('hold is mute AND deaf, and says so in state', () => {
  const d = __mcmConfCtl.decide(members(), ask({ action: 'hold' }));
  assert.deepEqual(d.commands, ['c1 mute 2', 'c1 deaf 2']);
  assert.deepEqual(d.state, { isMuted: true, isOnHold: true });
});
check('unhold undoes both', () => {
  const d = __mcmConfCtl.decide(members(), ask({ action: 'unhold' }));
  assert.deepEqual(d.commands, ['c1 unmute 2', 'c1 undeaf 2']);
  assert.deepEqual(d.state, { isMuted: false, isOnHold: false });
});
check('the requester is matched with or without a _web / _hw / _p1 suffix', () => {
  for (const who of ['1000', '1000_web', '1000_hw', '1000_p1']) {
    assert.equal(__mcmConfCtl.decide(members(), ask({ requested_extension: who })).ok, true, who);
  }
});
check('a numeric member id from the switch is accepted as well as a string', () => {
  assert.deepEqual(__mcmConfCtl.decide(members(), ask({ uniqueId: 'u-outside' })).commands, ['c1 mute 3']);
});
check('the FreeSWITCH node comes from the member record, never the request', () => {
  assert.equal(__mcmConfCtl.decide(members(), ask({ fsServer: 'evil-node' })).fsServer, 'fs-a');
});

console.log('refused');
const refused = (name, over, reason, list = members()) => check(name, () => {
  const d = __mcmConfCtl.decide(list, ask(over));
  assert.equal(d.ok, false);
  assert.equal(d.reason, reason);
  assert.equal(d.commands, undefined);
});
refused('an action that is not one of the four', { action: 'kick' }, 'bad-request');
refused('"constructor" is not an action (no prototype lookups)', { action: 'constructor' }, 'bad-request');
refused('no conference id', { confId: '' }, 'bad-request');
refused('a uuid that is not on this conference', { uniqueId: 'u-someone-elses-call' }, 'not-a-member');
refused('ANOTHER TENANT: the member belongs to a different company', { domain: 'rival.example' }, 'wrong-tenant');
refused('no tenant on the request - socket-api has not been patched yet, so fail closed', { domain: '' }, 'no-tenant-on-request');
refused('no requester on the request - same', { requested_extension: '' }, 'no-requester-on-request');
refused('the requester is not on this conference', { requested_extension: '4444' }, 'requester-not-in-conference');
refused('the switch never reported a member id', {}, 'no-member-id',
  members().map((m) => (m.uniqueId === 'u-hanif' ? { ...m, memberId: undefined } : m)));
refused('a member id that is not a number cannot reach the command line', {}, 'no-member-id',
  members().map((m) => (m.uniqueId === 'u-hanif' ? { ...m, memberId: '2 kick all' } : m)));
refused('no members at all', {}, 'not-a-member', []);
refused('members is not even a list', {}, 'not-a-member', null);

console.log('drop - the fix for the cross-tenant hangup hole');
check('a member drops another member', () => {
  const d = __mcmConfCtl.decide(members(), ask({ action: 'drop' }));
  assert.equal(d.ok, true);
  // `decide` builds a commands array for every valid action alike, including
  // drop - it is the HANDLER (patch_esl_manager_conf_member_controls.py,
  // section B) that special-cases action==="drop" BEFORE using d.commands and
  // runs uuid_kill instead. "KICK" here is a sentinel the decision layer
  // produces for uniformity; it is never sent to ESL as a real conference
  // sub-command, and this test does not claim it is.
  assert.deepEqual(d.commands, ['c1 KICK 2']);
  assert.equal(d.action, 'drop');
});
refused('drop refuses a uuid from ANOTHER conference, cross-tenant, same as mute/hold', {
  action: 'drop', uniqueId: 'u-someone-elses-call',
}, 'not-a-member');
refused('drop refuses across tenants - the actual hole this closes', {
  action: 'drop', domain: 'rival.example',
}, 'wrong-tenant');
refused('drop refuses when the requester is not on the call either', {
  action: 'drop', requested_extension: '4444',
}, 'requester-not-in-conference');
check('drop is matched case-sensitively as a real action, not a prototype trick', () => {
  const d = __mcmConfCtl.decide(members(), ask({ action: 'Drop' }));
  assert.equal(d.ok, false);
  assert.equal(d.reason, 'bad-request');
});

console.log('the ceiling');
check('defaults to 5, the number the browser already shows', () => {
  delete process.env.MCM_MAX_CONFERENCE_MEMBERS;
  assert.equal(__mcmConfCtl.max(), 5);
});
check('is configurable, and rubbish falls back to 5', () => {
  process.env.MCM_MAX_CONFERENCE_MEMBERS = '20'; assert.equal(__mcmConfCtl.max(), 20);
  process.env.MCM_MAX_CONFERENCE_MEMBERS = 'lots'; assert.equal(__mcmConfCtl.max(), 5);
  process.env.MCM_MAX_CONFERENCE_MEMBERS = '1'; assert.equal(__mcmConfCtl.max(), 5);
  delete process.env.MCM_MAX_CONFERENCE_MEMBERS;
});

console.log(`\n${passed} passed, 0 failed`);
