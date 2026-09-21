/* C1 / C2 / C3 / PE-5 / PE-6 / MA-4 — the two-axis role model, driven.
 *
 * Every refusal in this file has its ALLOWED control on the same call with the
 * same body shape. That pairing is the point: the previous attempt at this
 * work shipped guards that returned 403 on the attack AND 403 on the control,
 * and 361 assertions passed anyway because the fixtures used the wrong id
 * shape. So:
 *
 *   - contact-centre ids are 24-hex ObjectIds, taken from the live esl-manager
 *     journal on 181 (the same two ids the S-3 correction used)
 *   - office and person ids are dashed uuids, because sites.uuid and
 *     users.uuid are varchar(36) on 181
 *   - §1 proves the two shapes are genuinely different, so a future change
 *     cannot quietly collapse them again
 *
 * Run: node tests/account-role-model-test.cjs   (exit 0 = pass)
 */

const assert = require('node:assert');
const path = require('node:path');

const M = require(path.join(__dirname, 'account-role-model.build.cjs'));

let checks = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, `${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
};
const isTrue = (label, value) => ok(label, value === true, true);
const isFalse = (label, value) => ok(label, value === false, true);

/* Contact centres: real shapes, read from the live journal on 181. */
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';
/* Offices and people: dashed uuids, the shape sites.uuid and users.uuid hold. */
const DELHI = '11111111-1111-4111-8111-111111111111';
const MUMBAI = '22222222-2222-4222-8222-222222222222';
const LONDON = '33333333-3333-4333-8333-333333333333';
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const THEM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DEPT = '44444444-4444-4444-8444-444444444444';

const person = (over = {}) => ({
  uuid: ME,
  is_account_owner: false,
  is_admin: false,
  admin_office_ids: [],
  memberships: [],
  ...over,
});

const cc = (group_id, role) => ({ group_id, group_type: 'contact_centre', role });

/* ================================================================== */
console.log('\n§1  Id shapes — the defect that made every earlier assertion vacuous');
/* ================================================================== */

isTrue('1.1  a 24-hex ObjectId is a group id', M.isGroupIdLike(SALES));
isTrue('1.2  a dashed uuid is a group id too (departments are uuid-keyed)', M.isGroupIdLike(DELHI));
isFalse('1.3  REGRESSION: a 24-hex ObjectId is NOT an office id', M.isOfficeIdLike(SALES));
isTrue('1.4  a dashed uuid is an office id', M.isOfficeIdLike(DELHI));
isFalse('1.5  23 hex is not a group id', M.isGroupIdLike(SALES.slice(0, 23)));
isFalse('1.6  25 hex is not a group id', M.isGroupIdLike(SALES + 'a'));
isFalse('1.7  free text is not a group id', M.isGroupIdLike('Sales'));
isFalse('1.8  empty is not a group id', M.isGroupIdLike(''));
isFalse('1.9  null does not throw', M.isGroupIdLike(null));
/* The pair that proves the office list cannot silently swallow a queue id. */
ok('1.10 office list keeps a uuid', M.cleanIdList([DELHI], M.isOfficeIdLike), [DELHI]);
ok('1.11 CONTROL: office list drops a queue id', M.cleanIdList([SALES], M.isOfficeIdLike), []);
ok('1.12 group list keeps a queue id', M.cleanIdList([SALES], M.isGroupIdLike), [SALES]);
ok('1.13 duplicates collapse, order kept', M.cleanIdList([DELHI, MUMBAI, DELHI], M.isOfficeIdLike), [DELHI, MUMBAI]);

/* ================================================================== */
console.log('§2  Reading what is stored — ALL is a choice, empty is nobody');
/* ================================================================== */

ok('2.1  the explicit ALL token', M.readOfficeScope('ALL'), 'ALL');
ok('2.2  ALL is case-insensitive', M.readOfficeScope('all'), 'ALL');
ok('2.3  ALL inside a list still means ALL', M.readOfficeScope(['ALL']), 'ALL');
ok('2.4  a real list', M.readOfficeScope([DELHI, MUMBAI]), [DELHI, MUMBAI]);
ok('2.5  an EMPTY list is an empty list', M.readOfficeScope([]), []);
ok('2.6  absent reads as NOBODY, never as ALL', M.readOfficeScope(undefined), []);
ok('2.7  junk reads as NOBODY, never as ALL', M.readOfficeScope('every office please'), []);
ok('2.8  null reads as NOBODY', M.readOfficeScope(null), []);
ok('2.9  a blob with a stray queue id keeps only offices', M.readOfficeScope([DELHI, SALES]), [DELHI]);

ok('2.10 a membership row reads', M.readMembership({ group_id: SALES, group_type: 'contact_centre', role: 'supervisor' }), cc(SALES, 'supervisor'));
ok('2.11 the reference spelling callcenter maps to contact_centre', M.readMembership({ group_id: SALES, group_type: 'callcenter', role: 'admin' }), cc(SALES, 'admin'));
ok('2.12 an unknown role reads as none, it does not throw', M.readMembership({ group_id: SALES, group_type: 'contact_centre', role: 'wizard' }), cc(SALES, null));
ok('2.13 an unknown group type is unusable', M.readMembership({ group_id: SALES, group_type: 'coven', role: 'admin' }), null);
ok('2.14 a bad group id is unusable', M.readMembership({ group_id: 'Sales', group_type: 'contact_centre', role: 'admin' }), null);
ok('2.15 a JSON string parses', M.readMembership(JSON.stringify({ group_id: SALES, group_type: 'contact_centre', role: 'operator' })), cc(SALES, 'operator'));

/* ================================================================== */
console.log('§3  C6 server half — Supervisor does not belong on a department');
/* ================================================================== */

ok('3.1  supervisor on a contact centre fits', M.checkRoleFitsGroup('contact_centre', 'supervisor'), null);
ok('3.2  supervisor on a coaching team fits', M.checkRoleFitsGroup('coaching_team', 'supervisor'), null);
ok('3.3  REFUSED: supervisor on a department', M.checkRoleFitsGroup('department', 'supervisor').field, 'role');
ok('3.4  REFUSED: supervisor on an office', M.checkRoleFitsGroup('office', 'supervisor').field, 'role');
ok('3.5  CONTROL: admin on a department fits', M.checkRoleFitsGroup('department', 'admin'), null);
ok('3.6  CONTROL: operator on a department fits', M.checkRoleFitsGroup('department', 'operator'), null);
ok('3.7  CONTROL: operator on an office fits (main-line answerer)', M.checkRoleFitsGroup('office', 'operator'), null);
ok('3.8  no role at all is allowed', M.checkRoleFitsGroup('department', null), null);
ok('3.9  an unknown group type is refused on group_type', M.checkRoleFitsGroup('coven', 'admin').field, 'group_type');
ok('3.10 an unknown role is refused on role', M.checkRoleFitsGroup('contact_centre', 'wizard').field, 'role');
ok('3.11 the picker hides Supervisor for a department', M.rolesOfferedFor('department'), ['admin', 'operator']);
ok('3.12 CONTROL: the picker offers it for a contact centre', M.rolesOfferedFor('contact_centre'), ['admin', 'operator', 'supervisor']);

/* ================================================================== */
console.log('§4  C3 — the office axis, every refusal with its control');
/* ================================================================== */

const delhiAdmin = person({ is_admin: true, admin_office_ids: [DELHI] });
const regional = person({ is_admin: true, admin_office_ids: [DELHI, MUMBAI] });
const companyAdmin = person({ is_admin: true, admin_office_ids: 'ALL' });
const owner = person({ is_account_owner: true, is_admin: true, admin_office_ids: [] });
const emptyAdmin = person({ is_admin: true, admin_office_ids: [] });
const plainUser = person({});

const inDelhi = { uuid: THEM, office_id: DELHI };
const inMumbai = { uuid: THEM, office_id: MUMBAI };
const inLondon = { uuid: THEM, office_id: LONDON };
const nowhere = { uuid: THEM, office_id: null };

ok('4.1  ATTACK  office admin -> another office is REFUSED', M.decideOfficeAccess(delhiAdmin, inMumbai).reason, 'outside_office');
isFalse('4.2  ... and it really is a refusal', M.decideOfficeAccess(delhiAdmin, inMumbai).ok);
ok('4.3  CONTROL their own office is ALLOWED', M.decideOfficeAccess(delhiAdmin, inDelhi).reason, 'office');
isTrue('4.4  ... and it really is allowed', M.decideOfficeAccess(delhiAdmin, inDelhi).ok);

ok('4.5  ATTACK  a target with NO office is REFUSED, never guessed', M.decideOfficeAccess(delhiAdmin, nowhere).reason, 'target_has_no_office');
ok('4.6  CONTROL the same admin, a target WITH an office, allowed', M.decideOfficeAccess(delhiAdmin, inDelhi).reason, 'office');

ok('4.7  ATTACK  an EMPTY office list covers NOBODY', M.decideOfficeAccess(emptyAdmin, inDelhi).reason, 'empty_office_list');
ok('4.8  ... even for a target with no office', M.decideOfficeAccess(emptyAdmin, nowhere).reason, 'empty_office_list');
ok('4.9  CONTROL the explicit ALL choice covers everybody', M.decideOfficeAccess(companyAdmin, inLondon).reason, 'all_offices');
ok('4.10 ... including a target with no office', M.decideOfficeAccess(companyAdmin, nowhere).reason, 'all_offices');

ok('4.11 a regional admin reaches office one', M.decideOfficeAccess(regional, inDelhi).reason, 'office');
ok('4.12 ... and office two', M.decideOfficeAccess(regional, inMumbai).reason, 'office');
ok('4.13 CONTROL ... and not a third', M.decideOfficeAccess(regional, inLondon).reason, 'outside_office');

ok('4.14 the account owner is never scoped', M.decideOfficeAccess(owner, inLondon).reason, 'account_owner');
ok('4.15 ... even with an empty list on the row', M.decideOfficeAccess(owner, nowhere).reason, 'account_owner');
ok('4.16 acting on yourself is never scoped', M.decideOfficeAccess(emptyAdmin, { uuid: ME, office_id: null }).reason, 'self');
ok('4.17 someone who administers nothing reaches nobody', M.decideOfficeAccess(plainUser, inDelhi).reason, 'not_an_admin');
ok('4.18 CONTROL ... but still reaches themselves', M.decideOfficeAccess(plainUser, { uuid: ME }).reason, 'self');

/* The sentences a person reads are part of the contract. */
ok('4.19 the refusal says which rule fired', M.decideOfficeAccess(delhiAdmin, nowhere).message, M.OFFICE_DENY_MESSAGES.target_has_no_office);
ok('4.20 ... and the empty-list one says so plainly', M.decideOfficeAccess(emptyAdmin, inDelhi).message, M.OFFICE_DENY_MESSAGES.empty_office_list);

/* ================================================================== */
console.log('§5  C2 — a supervisor of A is refused on B, for all three surfaces');
/* ================================================================== */

const salesSupervisor = person({ memberships: [cc(SALES, 'supervisor')] });
const salesCcAdmin = person({ memberships: [cc(SALES, 'admin')] });
const salesAgent = person({ memberships: [cc(SALES, 'operator')] });
const attachedToNothing = person({ memberships: [] });

const surfaces = ['listen', 'analytics', 'duty'];
for (const capability of surfaces) {
  const attack = M.decideGroupAccess({ caller: salesSupervisor, group_id: SUPPORT, capability });
  const control = M.decideGroupAccess({ caller: salesSupervisor, group_id: SALES, capability });
  ok(`5.a  ATTACK  supervisor of SALES, ${capability} on SUPPORT -> refused`, attack.reason, 'not_a_member');
  isTrue(`5.b  CONTROL supervisor of SALES, ${capability} on SALES -> allowed`, control.ok);
}
/* Recordings are the surface the S-3 correction explicitly left company-scoped. */
ok('5.1  ATTACK  recordings of another queue refused (listen)', M.decideGroupAccess({ caller: salesSupervisor, group_id: SUPPORT, capability: 'listen' }).reason, 'not_a_member');
isTrue('5.2  CONTROL recordings of their own queue allowed', M.decideGroupAccess({ caller: salesSupervisor, group_id: SALES, capability: 'listen' }).ok);

ok('5.3  ATTACK  a supervisor CONFIGURES NOTHING, even their own queue', M.decideGroupAccess({ caller: salesSupervisor, group_id: SALES, capability: 'configure' }).reason, 'role_may_not');
isTrue('5.4  CONTROL a contact-centre admin configures their own queue', M.decideGroupAccess({ caller: salesCcAdmin, group_id: SALES, capability: 'configure' }).ok);
ok('5.5  CONTROL ... and is refused on a queue that is not theirs', M.decideGroupAccess({ caller: salesCcAdmin, group_id: SUPPORT, capability: 'configure' }).reason, 'not_a_member');

/* CONFIGURE and LISTEN are separate grants — the over-grant this closes. */
isTrue('5.6  a cc admin may configure', M.decideGroupAccess({ caller: salesCcAdmin, group_id: SALES, capability: 'configure' }).ok);
isTrue('5.7  ... and listen', M.decideGroupAccess({ caller: salesCcAdmin, group_id: SALES, capability: 'listen' }).ok);
isFalse('5.8  PAIR: a supervisor may NOT configure', M.decideGroupAccess({ caller: salesSupervisor, group_id: SALES, capability: 'configure' }).ok);
isTrue('5.9  PAIR: ... but may listen. Two grants, not one', M.decideGroupAccess({ caller: salesSupervisor, group_id: SALES, capability: 'listen' }).ok);
ok('5.10 the two keys are genuinely different strings', M.GROUP_CONFIGURE_KEY === M.GROUP_LISTEN_KEY, false);
ok('5.11 the mailbox split C10 needs is prepared too', M.MAILBOX_CONFIGURE_KEY === M.MAILBOX_LISTEN_KEY, false);

ok('5.12 an agent answers calls', M.decideGroupAccess({ caller: salesAgent, group_id: SALES, capability: 'answer' }).reason, 'membership');
ok('5.13 CONTROL ... and does not listen to recordings', M.decideGroupAccess({ caller: salesAgent, group_id: SALES, capability: 'listen' }).reason, 'role_may_not');
ok('5.14 ... and does not see analytics', M.decideGroupAccess({ caller: salesAgent, group_id: SALES, capability: 'analytics' }).reason, 'role_may_not');

ok('5.15 attached to NOTHING reaches NOTHING. Empty is not everything', M.decideGroupAccess({ caller: attachedToNothing, group_id: SALES, capability: 'listen' }).reason, 'not_a_member');
ok('5.16 CONTROL an owner reaches it without a membership', M.decideGroupAccess({ caller: owner, group_id: SALES, capability: 'configure' }).reason, 'account_owner');
ok('5.17 CONTROL a company-wide admin too', M.decideGroupAccess({ caller: companyAdmin, group_id: SALES, capability: 'configure' }).reason, 'company_admin');
ok('5.18 ATTACK an office admin is NOT company-wide here', M.decideGroupAccess({ caller: delhiAdmin, group_id: SALES, capability: 'configure' }).reason, 'not_a_member');

ok('5.19 a failed membership lookup FAILS CLOSED', M.decideGroupAccess({ caller: salesSupervisor, group_id: SALES, capability: 'listen', reachUnresolved: true }).reason, 'reach_unresolved');
ok('5.20 CONTROL the same lookup failure does not lock out an owner', M.decideGroupAccess({ caller: owner, group_id: SALES, capability: 'listen', reachUnresolved: true }).reason, 'account_owner');

ok('5.21 a department membership does not answer a contact-centre question',
  M.decideGroupAccess({ caller: person({ memberships: [{ group_id: DEPT, group_type: 'department', role: 'admin' }] }), group_id: DEPT, capability: 'configure', expectGroupType: 'contact_centre' }).reason,
  'wrong_group_type');
isTrue('5.22 CONTROL ... and does answer a department question',
  M.decideGroupAccess({ caller: person({ memberships: [{ group_id: DEPT, group_type: 'department', role: 'admin' }] }), group_id: DEPT, capability: 'configure', expectGroupType: 'department' }).ok);

ok('5.23 the queues a supervisor reaches for analytics', M.groupsReachedFor(salesSupervisor, 'analytics'), [SALES]);
ok('5.24 CONTROL ... and for configure: none', M.groupsReachedFor(salesSupervisor, 'configure'), []);
isFalse('5.25 a supervisor does not reach every group', M.reachesEveryGroup(salesSupervisor));
isTrue('5.26 CONTROL an owner does', M.reachesEveryGroup(owner));

/* ================================================================== */
console.log('§5a Recordings — queue-scoped, and the column that does not exist');
/* ================================================================== */

isTrue('5a.0 RECORDED: call_history has no queue_uuid column on any of 83 schemas', M.CALL_ROW_HAS_NO_QUEUE_UUID_COLUMN);
ok('5a.1 so the filter is the forward_type/forward_value PAIR',
  M.recordingQueueFilter([SALES]), { forward_type: 'QUEUE', forward_value: [SALES] });
ok('5a.2 CONTROL company-wide reach means no narrowing at all', M.recordingQueueFilter(null), null);
ok('5a.3 ATTACK  an EMPTY list narrows to NOTHING, never to everything', M.recordingQueueFilter([]), 'none');
ok('5a.4 ... and a list of junk ids is also nothing', M.recordingQueueFilter(['Sales']), 'none');

const rec = (caller, over = {}) => M.decideRecordingAccess({
  caller, action: 'play', callForwardType: 'QUEUE', callForwardValue: SALES, ...over,
});

for (const action of ['list', 'play', 'download']) {
  isTrue(`5a.5 CONTROL supervisor of SALES opens a SALES recording: ${action}`, rec(salesSupervisor, { action }).ok);
  ok(`5a.6 ATTACK  ... and is refused on SUPPORT's: ${action}`, rec(salesSupervisor, { action, callForwardValue: SUPPORT }).reason, 'not_your_queue');
}
isTrue('5a.7 CONTROL a contact-centre admin gets both queues it runs', rec(salesCcAdmin).ok);
ok('5a.8 ATTACK  ... and not a queue it does not', rec(salesCcAdmin, { callForwardValue: SUPPORT }).reason, 'not_your_queue');

ok('5a.9 ATTACK  an agent is refused somebody else\'s call', rec(salesAgent).reason, 'not_your_call');
isTrue('5a.10 CONTROL ... and allowed their OWN call', rec(salesAgent, { isOwnCall: true }).ok);
ok('5a.11 ATTACK  ... but may not DELETE even their own call', rec(salesAgent, { isOwnCall: true, action: 'delete' }).reason, 'role_may_not');
isTrue('5a.12 CONTROL a supervisor may delete in their own queue', rec(salesSupervisor, { action: 'delete' }).ok);

isTrue('5a.13 CONTROL the owner opens anything', rec(owner, { callForwardValue: SUPPORT }).ok);
isTrue('5a.14 CONTROL a company-wide admin too', rec(companyAdmin, { callForwardValue: SUPPORT }).ok);
ok('5a.15 ATTACK  an office admin is not company-wide here', rec(delhiAdmin).reason, 'not_your_call');

ok('5a.16 a direct call belongs to no queue, so a supervisor is refused',
  rec(salesSupervisor, { callForwardType: 'EXTENSION', callForwardValue: '1001' }).reason, 'not_your_queue');
isTrue('5a.17 CONTROL ... unless it was their own call', rec(salesSupervisor, { callForwardType: 'EXTENSION', isOwnCall: true }).ok);
ok('5a.18 a failed queue lookup FAILS CLOSED', rec(salesSupervisor, { queueUnresolved: true }).reason, 'queue_unresolved');
isTrue('5a.19 CONTROL the same failure does not lock out an owner', rec(owner, { queueUnresolved: true }).ok);

/* ================================================================== */
console.log('§5c C10 — a mailbox: configure and listen are two grants');
/* ================================================================== */

ok('5c.1 the two keys are different strings', M.VOICEMAIL_KEYS.configure === M.VOICEMAIL_KEYS.listen, false);
ok('5c.2 ATTACK  configure-only is REFUSED on listen', M.decideMailboxAccess({ configure: true }, 'listen').reason, 'no_grant');
isTrue('5c.3 CONTROL configure-only is allowed on configure', M.decideMailboxAccess({ configure: true }, 'configure').ok);
isTrue('5c.4 CONTROL listen grant is allowed on listen', M.decideMailboxAccess({ listen: true }, 'listen').ok);
ok('5c.5 ATTACK  listen-only is REFUSED on configure', M.decideMailboxAccess({ listen: true }, 'configure').reason, 'no_grant');
isTrue('5c.6 CONTROL holding both works for both',
  M.decideMailboxAccess({ configure: true, listen: true }, 'listen').ok && M.decideMailboxAccess({ configure: true, listen: true }, 'configure').ok);
ok('5c.7 ATTACK  no grant at all is refused', M.decideMailboxAccess(null, 'listen').reason, 'no_grant');
ok('5c.8 ... and the sentence explains that they are two permissions', M.decideMailboxAccess({}, 'listen').message, M.MAILBOX_DENY_MESSAGE);

/* ================================================================== */
console.log('§5b Live monitoring — the hole measured on 181, and its gate');
/* ================================================================== */

isTrue('5b.0 the live path has NO server check today, recorded as a fact', M.MONITORING_HAS_NO_SERVER_CHECK_TODAY);

const mon = (caller, over = {}) => M.decideMonitorAccess({ caller, mode: 'listen', channelQueueId: SALES, ...over });

ok('5b.1 ATTACK  an ordinary AGENT is refused, on their ROLE', mon(salesAgent).reason, 'role_may_not');
ok('5b.2 ... even for a call in their OWN queue', mon(salesAgent, { channelQueueId: SALES }).reason, 'role_may_not');
ok('5b.3 ATTACK  somebody in no contact centre at all is refused', mon(attachedToNothing).reason, 'role_may_not');
ok('5b.4 ATTACK  an office admin is not a supervisor', mon(delhiAdmin).reason, 'role_may_not');
isTrue('5b.5 CONTROL a supervisor of SALES may listen to a SALES call', mon(salesSupervisor).ok);
isTrue('5b.6 CONTROL a contact-centre admin may too', mon(salesCcAdmin).ok);
ok('5b.7 ATTACK  the supervisor is refused on a SUPPORT call', mon(salesSupervisor, { channelQueueId: SUPPORT }).reason, 'not_your_queue');
ok('5b.8 ATTACK  ... and on a direct call, which is in no queue', mon(salesSupervisor, { channelQueueId: null }).reason, 'not_your_queue');
isTrue('5b.9 CONTROL an owner reaches a direct call', mon(owner, { channelQueueId: null }).ok);
isTrue('5b.10 CONTROL a company-wide admin too', mon(companyAdmin, { channelQueueId: null }).ok);

ok('5b.11 the role half fires BEFORE the queue is read', mon(salesAgent, { channelQueueId: SUPPORT }).reason, 'role_may_not');
ok('5b.12 ... so a refusal never confirms which queue a call is in',
  mon(salesAgent, { channelQueueId: SUPPORT }).message, M.MONITOR_DENY_MESSAGES.role_may_not);

ok('5b.13 a failed queue lookup FAILS CLOSED', mon(salesSupervisor, { queueUnresolved: true }).reason, 'queue_unresolved');
isTrue('5b.14 CONTROL the same failure does not lock out an owner', mon(owner, { queueUnresolved: true }).ok);
ok('5b.15 your own call is refused', mon(salesSupervisor, { isOwnCall: true }).reason, 'own_call');
ok('5b.16 a nonsense mode is a bad request, not a 403', mon(salesSupervisor, { mode: 'record' }).reason, 'bad_mode');
for (const mode of ['listen', 'whisper', 'barge', 'takeover']) {
  isTrue(`5b.17 CONTROL every real mode is allowed for a supervisor of that queue: ${mode}`, mon(salesSupervisor, { mode }).ok);
  ok(`5b.18 ATTACK  ... and refused for an agent: ${mode}`, mon(salesAgent, { mode }).reason, 'role_may_not');
}

ok('5b.19 the minted scope for a supervisor is their queues', M.monitorScopeFor(salesSupervisor), [SALES]);
ok('5b.20 CONTROL ... for an agent it is EMPTY, not everything', M.monitorScopeFor(salesAgent), []);
ok('5b.21 CONTROL ... and for an owner it is null, meaning every queue', M.monitorScopeFor(owner), null);
ok('5b.22 empty and null are genuinely different', M.monitorScopeFor(salesAgent) === null, false);

/* ================================================================== */
console.log('§6  PE-5 — duty is scoped AND switched, off by default');
/* ================================================================== */

const targetInSales = { uuid: THEM, office_id: DELHI, memberships: [cc(SALES, 'operator')] };
const targetInSupport = { uuid: THEM, office_id: DELHI, memberships: [cc(SUPPORT, 'operator')] };
const ON = { [M.DUTY_SWITCH_FIELD]: true };
const OFF = { [M.DUTY_SWITCH_FIELD]: false };

isFalse('6.1  the switch is OFF when absent', M.readDutySwitch(undefined));
isFalse('6.2  ... and when the blob has no such field', M.readDutySwitch({ announce_position: true }));
isTrue('6.3  CONTROL ... and ON when it says so', M.readDutySwitch(ON));
isTrue('6.4  ... including nested under advanced_settings', M.readDutySwitch({ advanced_settings: ON }));
isTrue('6.5  ... and as the string "true"', M.readDutySwitch({ [M.DUTY_SWITCH_FIELD]: 'true' }));
isFalse('6.6  CONTROL ... but not as the string "false"', M.readDutySwitch({ [M.DUTY_SWITCH_FIELD]: 'false' }));

ok('6.7  ATTACK  supervisor of SALES changes duty in SUPPORT -> refused',
  M.decideDutyChange({ caller: salesSupervisor, target: targetInSupport, group_id: SUPPORT, queueSettings: ON }).reason, 'not_a_member');
isTrue('6.8  CONTROL ... inside SALES, switch ON -> allowed',
  M.decideDutyChange({ caller: salesSupervisor, target: targetInSales, group_id: SALES, queueSettings: ON }).ok);

ok('6.9  ATTACK  the SAME call with the switch OFF -> refused',
  M.decideDutyChange({ caller: salesSupervisor, target: targetInSales, group_id: SALES, queueSettings: OFF }).reason, 'switch_off');
ok('6.10 ... and the default (no settings at all) is OFF',
  M.decideDutyChange({ caller: salesSupervisor, target: targetInSales, group_id: SALES }).reason, 'switch_off');

isTrue('6.11 CONTROL a contact-centre ADMIN is not held by the switch',
  M.decideDutyChange({ caller: salesCcAdmin, target: targetInSales, group_id: SALES, queueSettings: OFF }).ok);
isTrue('6.12 CONTROL ... nor is the account owner',
  M.decideDutyChange({ caller: owner, target: targetInSales, group_id: SALES, queueSettings: OFF }).ok);

ok('6.13 ATTACK  the target must be IN the contact centre',
  M.decideDutyChange({ caller: salesSupervisor, target: targetInSupport, group_id: SALES, queueSettings: ON }).reason, 'target_not_in_group');
isTrue('6.14 CONTROL ... same caller, same queue, a target who is in it',
  M.decideDutyChange({ caller: salesSupervisor, target: targetInSales, group_id: SALES, queueSettings: ON }).ok);

ok('6.15 an agent does not change anybody else\'s duty',
  M.decideDutyChange({ caller: salesAgent, target: targetInSales, group_id: SALES, queueSettings: ON }).reason, 'role_may_not');

/* ================================================================== */
console.log('§7  PE-6 — a group admin keeps membership and duty, loses the rest');
/* ================================================================== */

const EDIT = 'account_setting.access.USER.action.edit';
isTrue('7.1  ATTACK  delete is beyond a group admin', M.isBeyondGroupAdmin({ key: 'account_setting.access.USER.action.delete' }));
isTrue('7.2  ATTACK  suspend is beyond a group admin', M.isBeyondGroupAdmin({ key: 'person.suspend' }));
isTrue('7.3  ATTACK  reactivate too', M.isBeyondGroupAdmin({ key: 'person.reactivate' }));
isTrue('7.4  ATTACK  signing somebody out too', M.isBeyondGroupAdmin({ key: 'person.signout' }));
isTrue('7.5  ATTACK  assigning a licence too', M.isBeyondGroupAdmin({ key: 'licence.assign' }));
isTrue('7.6  ATTACK  moving somebody to another office too', M.isBeyondGroupAdmin({ key: 'office.assign' }));
isTrue('7.7  ATTACK  re-roling, via the body', M.isBeyondGroupAdmin({ key: EDIT, body: { role_uuid: DELHI } }));
isTrue('7.8  ATTACK  changing an e-mail, via the body', M.isBeyondGroupAdmin({ key: EDIT, body: { email: 'new@example.com' } }));
isTrue('7.9  ATTACK  changing an office, via the body', M.isBeyondGroupAdmin({ key: EDIT, body: { site_uuid: MUMBAI } }));
isTrue('7.10 ATTACK  handing out the admin flag, via the body', M.isBeyondGroupAdmin({ key: EDIT, body: { is_admin: true } }));
isTrue('7.11 ATTACK  widening an office list, via the body', M.isBeyondGroupAdmin({ key: EDIT, body: { admin_office_ids: 'ALL' } }));

isFalse('7.12 CONTROL an edit carrying no such field is a membership verb', M.isBeyondGroupAdmin({ key: EDIT, body: { socket_status: 'away' } }));
isFalse('7.13 CONTROL adding somebody to a group is not', M.isBeyondGroupAdmin({ key: 'group.member.add' }));
isFalse('7.14 CONTROL removing them from a group is not', M.isBeyondGroupAdmin({ key: 'group.member.remove' }));
isFalse('7.15 CONTROL changing duty is not', M.isBeyondGroupAdmin({ key: 'duty.others' }));
isFalse('7.16 CONTROL a duty call carrying an extension is still duty', M.isBeyondGroupAdmin({ key: 'duty.others', body: { extension: '1001' } }));
isFalse('7.17 CONTROL a blank field is not "sent"', M.isBeyondGroupAdmin({ key: EDIT, body: { email: '   ' } }));
ok('7.18 the reason names every field it objected to', M.forbiddenFieldsIn({ email: 'a@b.c', site_uuid: DELHI, socket_status: 'away' }), ['email', 'site_uuid']);

/* ================================================================== */
console.log('§8  MA-4 — you may only sign yourself out');
/* ================================================================== */

isTrue('8.1  CONTROL signing yourself out works', M.decideSignOut({ caller: plainUser, requestedUuid: ME }).ok);
isTrue('8.2  CONTROL ... and naming nobody means yourself', M.decideSignOut({ caller: plainUser }).ok);
ok('8.3  ATTACK  naming a colleague is REFUSED', M.decideSignOut({ caller: plainUser, requestedUuid: THEM }).reason, 'not_self');
ok('8.4  ... the body is ignored, it is not obeyed', M.decideSignOut({ caller: plainUser, requestedUuid: THEM }).message, M.SIGN_OUT_MESSAGES.not_self);
ok('8.5  ATTACK  even an OWNER is refused on the ordinary route', M.decideSignOut({ caller: owner, requestedUuid: THEM }).reason, 'not_self');
isTrue('8.6  CONTROL ... and uses the explicit admin action instead',
  M.decideSignOut({ caller: owner, requestedUuid: THEM, target: { uuid: THEM, office_id: LONDON }, adminAction: true }).ok);

ok('8.7  ATTACK  the admin action is office-scoped: another office refused',
  M.decideSignOut({ caller: delhiAdmin, requestedUuid: THEM, target: inMumbai, adminAction: true }).reason, 'outside_office');
isTrue('8.8  CONTROL ... their own office allowed',
  M.decideSignOut({ caller: delhiAdmin, requestedUuid: THEM, target: inDelhi, adminAction: true }).ok);
ok('8.9  ATTACK  a target with no office is refused there too',
  M.decideSignOut({ caller: delhiAdmin, requestedUuid: THEM, target: nowhere, adminAction: true }).reason, 'outside_office');
ok('8.10 ATTACK  a non-admin cannot use the admin action',
  M.decideSignOut({ caller: plainUser, requestedUuid: THEM, target: inDelhi, adminAction: true }).reason, 'not_an_admin');
isTrue('8.11 CONTROL ... but can still sign themselves out through it',
  M.decideSignOut({ caller: plainUser, requestedUuid: ME, target: { uuid: ME }, adminAction: true }).ok);

/* ================================================================== */
console.log('§9  The grant rule — nobody hands out what they do not hold');
/* ================================================================== */

isTrue('9.1  CONTROL a cc admin makes somebody a supervisor of their queue',
  M.decideMembershipGrant({ caller: salesCcAdmin, group_id: SALES, group_type: 'contact_centre', role: 'supervisor' }).ok);
ok('9.2  ATTACK  ... and not of a queue that is not theirs',
  M.decideMembershipGrant({ caller: salesCcAdmin, group_id: SUPPORT, group_type: 'contact_centre', role: 'supervisor' }).reason, 'outside_scope');
ok('9.3  ATTACK  a supervisor grants nothing, even in their own queue',
  M.decideMembershipGrant({ caller: salesSupervisor, group_id: SALES, group_type: 'contact_centre', role: 'operator' }).reason, 'not_held');
ok('9.4  ATTACK  supervisor on a department is refused whoever asks',
  M.decideMembershipGrant({ caller: owner, group_id: DEPT, group_type: 'department', role: 'supervisor' }).reason, 'role_misfit');
isTrue('9.5  CONTROL an owner grants admin on a department',
  M.decideMembershipGrant({ caller: owner, group_id: DEPT, group_type: 'department', role: 'admin' }).ok);

ok('9.6  ATTACK  only the owner makes an account owner',
  M.decideAdminFlagGrant({ caller: companyAdmin, wants: { is_account_owner: true } }).reason, 'owner_only');
isTrue('9.7  CONTROL the owner may',
  M.decideAdminFlagGrant({ caller: owner, wants: { is_account_owner: true } }).ok);
ok('9.8  ATTACK  an office admin cannot hand out ALL offices',
  M.decideAdminFlagGrant({ caller: delhiAdmin, wants: { is_admin: true, admin_office_ids: 'ALL' } }).reason, 'not_held');
isTrue('9.9  CONTROL ... but can hand out their own office',
  M.decideAdminFlagGrant({ caller: delhiAdmin, wants: { is_admin: true, admin_office_ids: [DELHI] } }).ok);
ok('9.10 ATTACK  ... and not somebody else\'s office',
  M.decideAdminFlagGrant({ caller: delhiAdmin, wants: { is_admin: true, admin_office_ids: [MUMBAI] } }).reason, 'outside_scope');
isTrue('9.11 CONTROL a company-wide admin may hand out ALL',
  M.decideAdminFlagGrant({ caller: companyAdmin, wants: { is_admin: true, admin_office_ids: 'ALL' } }).ok);
ok('9.12 ATTACK  a plain user grants nothing',
  M.decideAdminFlagGrant({ caller: plainUser, wants: { is_admin: true, admin_office_ids: [DELHI] } }).reason, 'not_held');

/* ================================================================== */
console.log('§10 The migration fingerprint — "unchanged" has to be checkable');
/* ================================================================== */

const before = M.fingerprintPerson(person({ uuid: THEM, is_admin: true, admin_office_ids: [MUMBAI, DELHI], memberships: [cc(SALES, 'supervisor')] }));
const afterSameOrder = M.fingerprintPerson(person({ uuid: THEM, is_admin: true, admin_office_ids: [DELHI, MUMBAI], memberships: [cc(SALES, 'supervisor')] }));
ok('10.1 the fingerprint does not move when only the order does', before, afterSameOrder);
ok('10.2 CONTROL it DOES move when a role changes',
  before === M.fingerprintPerson(person({ uuid: THEM, is_admin: true, admin_office_ids: [DELHI], memberships: [cc(SALES, 'admin')] })), false);
ok('10.3 CONTROL it moves when an office is added',
  before === M.fingerprintPerson(person({ uuid: THEM, is_admin: true, admin_office_ids: [DELHI, MUMBAI, LONDON], memberships: [cc(SALES, 'supervisor')] })), false);
ok('10.4 ALL is distinguishable from a list of every office',
  M.fingerprintPerson(person({ is_admin: true, admin_office_ids: 'ALL' })) === M.fingerprintPerson(person({ is_admin: true, admin_office_ids: [DELHI, MUMBAI] })), false);
ok('10.5 a person with nothing fingerprints without throwing',
  M.fingerprintPerson(person({})), `${ME}|-|-|-|-`);

console.log(`\naccount-role-model: ${checks} checks passed, 0 failed.\n`);
