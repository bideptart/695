/* CORRECTION S-3 — queue-level authorization on the monitoring path.
 *
 * The audit's sentence: "S-3 is partial: role-level monitoring is not
 * queue-level authorization." Lane L (458 assertions) tests the model, lane R
 * (361) tests the wiring, and neither is touched here. This file tests the
 * thing they did not close, in the shape the work order asked for:
 *
 *   ALLOWED   a supervisor of contact centre X, against a call in X.
 *   DENIED    the same supervisor, the same call shape, in contact centre Y.
 *
 * A denial without an allow control proves only that something is broken, so
 * every refusal below is paired with an allow of the same shape, and every
 * refusal is asserted on its REASON. A test that only checks `ok === false`
 * keeps passing after the rule it checks has been deleted.
 *
 * THE SHAPE RULE, which is the whole reason this file exists.
 * Lane R's fixtures used dashed uuids for queue ids. Every one of its 361
 * assertions passed while `cleanQueueUuids` would have dropped every real
 * queue id on the platform, because a contact centre's identity is a MongoDB
 * ObjectId — 24 hex characters, no dashes. So the ids below are REAL-SHAPED,
 * taken from the live switch journal on 181, and the dashed-uuid case is kept
 * as its own separate assertion rather than as the default.
 *
 * Run: node tests/contact-center-queue-authz-test.cjs
 */

const assert = require('node:assert');
const path = require('node:path');
const {
  /* the shape correction */
  QUEUE_ID_LIKE,
  isQueueIdLike,
  QUEUE_ID_SHAPES,
  cleanQueueUuids,
  cleanSiblingUuids,
  normaliseQueueScope,
  effectiveQueueScope,
  queuesToAnswerAbout,
  decideQueueWrite,
  /* the monitoring correction */
  MONITOR_QUEUE_RESOLUTION,
  resolveTargetQueue,
  decideMonitorQueue,
  decideMonitorAccess,
  decideMonitorAccessWithQueue,
  CROSS_QUEUE_PROOF_REQUIRED,
  MONITOR_QUEUE_NARROWING_IS_OPEN,
  /* recordings */
  RECORDING_SURFACE,
  /* route coverage */
  ALL_QUEUE_ROUTES,
  ROUTE_GUARD_PLAN,
  routesWithoutAPlan,
} = require(path.join(__dirname, 'contact-center-roles.build.cjs'));

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  assert.ok(condition, message);
};
const eq = (actual, expected, message) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, message);
};

/* Two contact centres in one company, both ObjectId-shaped. SALES and SUPPORT
   are verbatim from `journalctl -u esl-manager` on 181 (QUEUE CALL BRIDGE
   DETECTED / QUEUE CALL HANGUP DETECTED, 48 hours to 2026-09-20). Using a made
   up 24-hex string would test the regex; using these tests the platform. */
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';
const OTHER_COMPANY_QUEUE = '6aaa7fed7adc6367743aec7a';
/* Kept so the dashed shape is covered as an explicit case, not as the default. */
const DASHED = '11111111-1111-4111-8111-111111111111';
const DOMAIN = '1788355756574.mycountrymobile.com';
const OTHER_DOMAIN = '1789460911794.mycountrymobile.com';

const authz = (role, queues, domain = DOMAIN) => ({
  system_role: role,
  queue_uuids: queues,
  domain,
});
const monitor = (mode, domain = DOMAIN, callUuid = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa') => ({
  mode,
  domain,
  target_call_uuid: callUuid,
});
/* What esl-manager reads back off the target channel. `_undef_` is what
   FreeSWITCH answers for a variable that is not set, so it is "absent" here
   too and must not be mistaken for a value — which is the point of 2.4. */
const isAbsent = (value) => !value || value === '_undef_' || String(value).startsWith('-ERR');
const channel = (queueId, extra = {}) => ({
  cc_queue_id: queueId,
  cc_queue_call: isAbsent(queueId) ? '_undef_' : 'true',
  ...extra,
});

/* ---------------------------------------------------------------------- */
/* 1. The shape correction — the defect that made the old guard useless     */
/* ---------------------------------------------------------------------- */

ok(isQueueIdLike(SALES), '1.1 a real live queue id (24-hex ObjectId) is accepted');
ok(isQueueIdLike(SUPPORT), '1.2 the second live queue id is accepted');
ok(isQueueIdLike(DASHED), '1.3 a dashed uuid is still accepted, in case a queue ever carries one');
ok(!isQueueIdLike('queue-sales'), '1.4 BLOCKED: a free-text name is not an id');
ok(!isQueueIdLike(''), '1.5 BLOCKED: empty is not an id');
ok(!isQueueIdLike('6aab941a7adc636774859aa'), '1.6 BLOCKED: 23 hex is not an ObjectId');
ok(!isQueueIdLike('6aab941a7adc636774859aa55'), '1.7 BLOCKED: 25 hex is not an ObjectId');
ok(!isQueueIdLike('6aab941a7adc636774859aaZ'), '1.8 BLOCKED: 24 chars but not hex');
ok(!isQueueIdLike(null), '1.9 BLOCKED: null is not an id and does not throw');

/* THE REGRESSION. Before the correction this returned [] and the guard refused
   the legitimate supervisor as readily as the attacker. */
eq(cleanQueueUuids([SALES, SUPPORT]), [SALES, SUPPORT],
  '1.10 REGRESSION: real queue ids survive cleanQueueUuids');
ok(cleanQueueUuids([SALES]).length === 1,
  '1.11 REGRESSION: a supervisor with one real contact centre has reach, not an empty list');
eq(cleanQueueUuids([SALES, SALES, SUPPORT]), [SALES, SUPPORT],
  '1.12 duplicates are dropped, order kept');
eq(cleanQueueUuids([' ' + SALES + ' ']), [SALES], '1.13 whitespace is trimmed');
eq(cleanQueueUuids('not a list'), [], '1.14 BLOCKED: a non-list is an empty reach');
eq(cleanQueueUuids([SALES, 'queue-sales', 42]), [SALES],
  '1.15 BLOCKED: rubbish beside a real id is dropped, the real id survives');

/* The sibling lists MUST NOT be widened. An ObjectId is not a site uuid. */
eq(cleanSiblingUuids([DASHED]), [DASHED], '1.16 location/group lists still accept a dashed uuid');
eq(cleanSiblingUuids([SALES]), [],
  '1.17 BLOCKED: location/group lists still refuse an ObjectId — adminScope\'s rule is unchanged');

eq(QUEUE_ID_SHAPES.liveShape, 'objectId',
  '1.18 the library records which shape the live platform actually uses');
ok(QUEUE_ID_LIKE.test(SUPPORT) && !/^[0-9a-f]{8}-/i.test(SUPPORT),
  '1.19 the live shape is genuinely not a uuid, so the old rule genuinely dropped it');

/* Scope reading, end to end, with real-shaped ids. */
const storedSales = normaliseQueueScope({ level: 'queue', queue_uuids: [SALES] });
eq(storedSales.queue_uuids, [SALES], '1.20 a stored queue scope survives normalisation');
eq(effectiveQueueScope({ role: 'CONTACT-CENTER-ADMIN', stored: storedSales }).queue_uuids, [SALES],
  '1.21 a contact-centre admin reaches the contact centre written on their scope');
eq(effectiveQueueScope({ role: 'SUPERVISOR', stored: null, member_queue_uuids: [SUPPORT] }).queue_uuids, [SUPPORT],
  '1.22 a supervisor reaches the contact centres they belong to');
eq(effectiveQueueScope({ role: 'AGENT', stored: null, member_queue_uuids: [SALES] }).queue_uuids, [],
  '1.23 BLOCKED: an agent reaches no contact centre, even one they work in');
eq(effectiveQueueScope({ role: 'ADMIN', stored: storedSales }).queue_uuids, null,
  '1.24 an admin is company-wide and a stale stored row does not narrow them');

/* The analytics gap, with real ids: an empty ask is NOT every queue. */
eq(queuesToAnswerAbout([], effectiveQueueScope({ role: 'SUPERVISOR', stored: null, member_queue_uuids: [SALES] })), [SALES],
  '1.25 an empty queue_uuids answers about the supervisor\'s own contact centres');
eq(queuesToAnswerAbout([SUPPORT], effectiveQueueScope({ role: 'SUPERVISOR', stored: null, member_queue_uuids: [SALES] })), [],
  '1.26 BLOCKED: asking about somebody else\'s contact centre answers about nothing');
eq(queuesToAnswerAbout([], effectiveQueueScope({ role: 'ADMIN', stored: null })), null,
  '1.27 an admin asking for nothing still means every queue — null, not []');

/* ---------------------------------------------------------------------- */
/* 2. Resolving the target's queue off the channel                          */
/* ---------------------------------------------------------------------- */

eq(MONITOR_QUEUE_RESOLUTION.resolvedIn, 'esl-manager, MonitorController.monitorCall',
  '2.1 the decision point is named, not implied');
eq(MONITOR_QUEUE_RESOLUTION.resolvedFrom, 'uuid_getvar <target channel uuid> cc_queue_id',
  '2.2 and so is the exact call that reads it');

const onSales = resolveTargetQueue(channel(SALES));
eq(onSales, { resolved: true, isQueueCall: true, queue_uuid: SALES },
  '2.3 a queue call resolves to its contact centre');

/* FreeSWITCH's two non-answers are answers about the channel, not values. */
eq(resolveTargetQueue(channel('_undef_')), { resolved: true, isQueueCall: false, queue_uuid: null },
  '2.4 _undef_ means the variable is not set — a real answer, not a failure');
eq(resolveTargetQueue({ cc_queue_id: '-ERR No such channel!', cc_queue_call: '-ERR No such channel!' }),
  { resolved: true, isQueueCall: false, queue_uuid: null },
  '2.5 -ERR is read as absent, not as a queue named "-ERR No such channel!"');
eq(resolveTargetQueue({ lookupFailed: true }), { resolved: false, isQueueCall: false, queue_uuid: null },
  '2.6 a FAILED lookup is resolved:false — a different thing from "no queue"');
eq(resolveTargetQueue(null), { resolved: false, isQueueCall: false, queue_uuid: null },
  '2.7 nothing at all is a failed lookup, and it does not throw');
eq(resolveTargetQueue(channel('queue-sales')).queue_uuid, null,
  '2.8 BLOCKED: a malformed queue id is treated as no id, never compared against a reach list');

ok(resolveTargetQueue(channel('_undef_')).resolved !== resolveTargetQueue({ lookupFailed: true }).resolved,
  '2.9 "no queue" and "could not tell" are distinguishable, which is the point of two fields');

/* ---------------------------------------------------------------------- */
/* 3. THE CROSS-QUEUE PAIR — what the audit asked for                       */
/* ---------------------------------------------------------------------- */

const supervisorOfSales = authz('SUPERVISOR', [SALES]);

/* ALLOWED. Without this the 403 below means nothing. */
const allowed = decideMonitorAccessWithQueue(supervisorOfSales, monitor('listen'), onSales);
ok(allowed.ok, '3.1 ALLOWED: a supervisor of SALES may listen to a call in SALES');
eq(allowed.status, 200, '3.2 ALLOWED: and the status says 200');
eq(allowed.audit.target_queue_uuid, SALES, '3.3 ALLOWED: the audit line records which contact centre');
eq(allowed.audit.outcome, 'allowed', '3.4 ALLOWED: an allowed answer is audited too');

/* DENIED. Same supervisor, same mode, same request shape, other contact centre. */
const denied = decideMonitorAccessWithQueue(supervisorOfSales, monitor('listen'), resolveTargetQueue(channel(SUPPORT)));
ok(!denied.ok, '3.5 DENIED: the same supervisor may NOT listen to a call in SUPPORT');
eq(denied.status, 403, '3.6 DENIED: 403, not 401 — they are signed in and their role is fine');
eq(denied.reason, 'not-attached-to-queue', '3.7 DENIED: refused for the QUEUE, not for the role');
eq(denied.message, 'That contact centre is not one of yours.', '3.8 DENIED: and the sentence says so');
eq(denied.audit.target_queue_uuid, SUPPORT, '3.9 DENIED: the audit records the contact centre refused');
eq(denied.audit.outcome, 'refused', '3.10 DENIED: audited as refused');

/* The pair, made explicit: one role, one mode, two contact centres, two answers. */
ok(allowed.ok !== denied.ok,
  '3.11 THE PAIR: identical caller and identical request shape, opposite answers, and the only difference is the contact centre');

/* Every mode, both halves. Barge and hangup change a live customer call, so a
   scope hole there is worse than one on listen — they are not assumed to
   follow from listen. */
for (const mode of ['listen', 'whisper', 'barge', 'takeover', 'hangup']) {
  ok(decideMonitorAccessWithQueue(supervisorOfSales, monitor(mode), onSales).ok,
    `3.12 ALLOWED: supervisor of SALES may ${mode} in SALES`);
  const refused = decideMonitorAccessWithQueue(supervisorOfSales, monitor(mode), resolveTargetQueue(channel(SUPPORT)));
  ok(!refused.ok, `3.13 DENIED: supervisor of SALES may not ${mode} in SUPPORT`);
  eq(refused.reason, 'not-attached-to-queue', `3.14 DENIED: ${mode} is refused on the queue, not by accident`);
}

/* A contact-centre admin gets the same treatment from their stored scope. */
const ccAdminOfSupport = authz('CONTACT-CENTER-ADMIN', [SUPPORT]);
ok(decideMonitorAccessWithQueue(ccAdminOfSupport, monitor('whisper'), resolveTargetQueue(channel(SUPPORT))).ok,
  '3.15 ALLOWED: a contact-centre admin in their own contact centre');
eq(decideMonitorAccessWithQueue(ccAdminOfSupport, monitor('whisper'), onSales).reason, 'not-attached-to-queue',
  '3.16 DENIED: a contact-centre admin in somebody else\'s');

/* Company-wide reach is not narrowed. Without this the fix would break owners. */
for (const role of ['ADMIN', 'MANAGER']) {
  ok(decideMonitorAccessWithQueue(authz(role, null), monitor('listen'), onSales).ok,
    `3.17 ALLOWED: ${role} has company-wide reach in SALES`);
  ok(decideMonitorAccessWithQueue(authz(role, null), monitor('listen'), resolveTargetQueue(channel(SUPPORT))).ok,
    `3.18 ALLOWED: ${role} has company-wide reach in SUPPORT too`);
  ok(decideMonitorAccessWithQueue(authz(role, null), monitor('listen'), resolveTargetQueue(channel('_undef_'))).ok,
    `3.19 ALLOWED: ${role} may monitor a direct call that is in no contact centre`);
}

/* The role half still fires FIRST, so an agent who is a member of the target's
   own contact centre is still refused, and refused for their role. */
const agentInSales = authz('AGENT', [SALES]);
const agentRefused = decideMonitorAccessWithQueue(agentInSales, monitor('barge'), onSales);
ok(!agentRefused.ok, '3.20 DENIED: an AGENT may not barge even inside their own contact centre');
eq(agentRefused.reason, 'role-may-not', '3.21 DENIED: and the reason is the role, not the queue');

/* Cross-tenant, which esl-manager already enforces and which must not regress. */
const crossTenant = decideMonitorAccessWithQueue(supervisorOfSales, monitor('listen', OTHER_DOMAIN), resolveTargetQueue(channel(OTHER_COMPANY_QUEUE)));
ok(!crossTenant.ok, '3.22 DENIED: another company\'s call');
eq(crossTenant.reason, 'wrong-tenant', '3.23 DENIED: and it is refused as the wrong tenant, before any queue is read');

/* ---------------------------------------------------------------------- */
/* 4. Fail closed where the queue cannot be established                     */
/* ---------------------------------------------------------------------- */

const unresolved = decideMonitorQueue(supervisorOfSales, resolveTargetQueue({ lookupFailed: true }));
ok(!unresolved.ok, '4.1 DENIED: a supervisor is refused when the switch cannot say which contact centre');
eq(unresolved.reason, 'queue-unresolved', '4.2 DENIED: refused as unresolved, which is a switch problem to chase');
ok(decideMonitorQueue(authz('ADMIN', null), resolveTargetQueue({ lookupFailed: true })).ok,
  '4.3 ALLOWED: the same failed lookup does not lock an owner out — the control for 4.1');

const directCall = decideMonitorQueue(supervisorOfSales, resolveTargetQueue(channel('_undef_')));
ok(!directCall.ok, '4.4 DENIED: a supervisor may not monitor a direct call that is in no contact centre');
eq(directCall.reason, 'not-a-queue-call', '4.5 DENIED: and that is its own reason, not "not attached"');
ok(unresolved.reason !== directCall.reason,
  '4.6 the two refusals are distinguishable in the log, which is why they are two reasons');

eq(decideMonitorQueue(supervisorOfSales, resolveTargetQueue(channel(SALES))).reason, 'allowed',
  '4.7 ALLOWED: and the ordinary case is still a plain allow');
eq(decideMonitorQueue(authz('SUPERVISOR', []), resolveTargetQueue(channel(SALES))).reason, 'not-attached-to-queue',
  '4.8 DENIED: a supervisor attached to nothing reaches nothing — empty is not everything');

/* The two-argument form is lane R's and is deliberately unchanged. */
ok(decideMonitorAccess(supervisorOfSales, monitor('listen')).ok,
  '4.9 lane R\'s two-argument form still passes on the role alone when no queue is supplied');
ok(!decideMonitorAccessWithQueue(supervisorOfSales, monitor('listen'), resolveTargetQueue({ lookupFailed: true })).ok,
  '4.10 and the three-argument form is the one that refuses — that is the whole correction');
eq(MONITOR_QUEUE_NARROWING_IS_OPEN, true,
  '4.11 the constant still says the LIVE system is open, because nothing here has been deployed');

eq(CROSS_QUEUE_PROOF_REQUIRED.fired, false,
  '4.12 no live cross-queue proof was fired; it needs two real calls and the work order forbids them');
ok(CROSS_QUEUE_PROOF_REQUIRED.shapeRule.includes('ObjectId'),
  '4.13 the proof spec names the id shape, so the live proof cannot repeat lane R\'s fixture mistake');

/* ---------------------------------------------------------------------- */
/* 5. Recordings — the separate surface                                     */
/* ---------------------------------------------------------------------- */

eq(RECORDING_SURFACE.isContactCentreRoute, false,
  '5.1 recordings are not on the contact-centre route surface — lane R\'s 9.42 restated');
eq(RECORDING_SURFACE.browserOnly, false,
  '5.2 recording playback is no longer enforced in the browser only');
eq(RECORDING_SURFACE.running, true, '5.3 and the enforcement is running, not merely written');
eq(RECORDING_SURFACE.scope, 'company', '5.4 the reach is company-scoped');
eq(RECORDING_SURFACE.queueScoped, false,
  '5.5 and it is NOT queue-scoped — stated plainly rather than left to be inferred');
eq(RECORDING_SURFACE.queueScopingIsExpressible, true,
  '5.6 a queue-scoped recording rule is expressible, because a call row carries both the queue and the recording');
eq(RECORDING_SURFACE.firedProof.denied.recording, 401,
  '5.7 DENIED: an unauthenticated direct fetch of a recording is refused 401');
eq(RECORDING_SURFACE.firedProof.allowedPastTheGate.fax, 404,
  '5.8 ALLOWED past the gate: fax reaches the handler and 404s — the control that makes the 401 mean something');
ok(RECORDING_SURFACE.firedProof.denied.recording !== RECORDING_SURFACE.firedProof.allowedPastTheGate.fax,
  '5.9 THE PAIR: same route, same shape, two types, two answers');
ok(RECORDING_SURFACE.checks.includes('RequirePermission reports.action.call_recording_listen'),
  '5.10 the permission key is recorded, so an auditor can find the box in the tree');

/* ---------------------------------------------------------------------- */
/* 6. Route coverage — every live route has a plan                          */
/* ---------------------------------------------------------------------- */

eq(ALL_QUEUE_ROUTES.length, 32, '6.1 the live surface is 32 routes, as lane R corrected it');
eq(routesWithoutAPlan().length, 0, '6.2 every one of the 32 has a guard plan');
eq(ROUTE_GUARD_PLAN.length, 32, '6.3 and the plan has no rows for routes that do not exist');

const writes = ROUTE_GUARD_PLAN.filter((r) => r.plan.queueMode === 'required');
const lists = ROUTE_GUARD_PLAN.filter((r) => r.plan.queueMode === 'filter');
ok(writes.length > 0 && lists.length > 0,
  '6.4 both modes are used — a plan that was all "filter" would refuse nobody');
eq(ROUTE_GUARD_PLAN.filter((r) => r.plan.queueMode === 'none').length, 0,
  '6.5 no contact-centre route opts out of the queue question');
for (const row of ROUTE_GUARD_PLAN) {
  ok(typeof row.because === 'string' && row.because.length > 20,
    `6.6 ${row.method} ${row.path} says why it gets its key`);
  ok(row.plan.queueFrom && row.plan.queueFrom.startsWith('body.'),
    `6.7 ${row.method} ${row.path} names where the queue comes from`);
}

/* ---------------------------------------------------------------------- */
/* 7. Creating a contact centre — the 23 September defect                   */
/* ---------------------------------------------------------------------- */

/* POST /api/call-queue/save creates a contact centre AND changes one. It was
   given queueMode "required", which refuses any body naming no queue. A
   creation cannot name one, so from the moment the guard went live on 181
   nobody could create a contact centre, the account owner included; editing
   still worked, which is why it read as a working guard.
   Every refusal below is paired with the allow of the same shape. */

const adminScope = effectiveQueueScope({ role: 'ADMIN' });
const attachedScope = effectiveQueueScope({
  role: 'CONTACT-CENTER-ADMIN',
  stored: { level: 'queue', queue_uuids: [SALES] },
});

eq(decideQueueWrite([], adminScope, 'required').status, 422,
  '7.1 THE DEFECT: on a plain "required" route, naming no queue is 422 for an account owner too');
eq(decideQueueWrite([], adminScope, 'required').outcome, 'queue-not-named',
  '7.2 ... and the reason says the queue was not named, not that the role may not');

eq(decideQueueWrite([], adminScope, 'required-or-create').outcome, 'creating',
  '7.3 FIXED: on the create-or-edit route, naming no queue is a CREATE');
ok(decideQueueWrite([], adminScope, 'required-or-create').ok,
  '7.4 ... and an account owner may do it');
eq(decideQueueWrite([SALES], adminScope, 'required-or-create').outcome, 'named',
  '7.5 CONTROL: the same route with a uuid is still an edit, decided as before');

eq(decideQueueWrite([], attachedScope, 'required-or-create').status, 403,
  '7.6 DENIED: somebody attached to particular contact centres may not create a new one');
eq(decideQueueWrite([], attachedScope, 'required-or-create').outcome, 'create-needs-company-wide',
  '7.7 ... refused on reach, and it is creating specifically that is refused');
ok(decideQueueWrite([SALES], attachedScope, 'required-or-create').ok,
  '7.8 THE PAIR: the same caller editing the contact centre they ARE attached to is allowed');
eq(decideQueueWrite([SUPPORT], attachedScope, 'required-or-create').outcome, 'not-attached-to-queue',
  '7.9 ... and a contact centre they are not attached to is still refused');

eq(decideQueueWrite([], attachedScope, 'required-or-create').message,
  'You can change your own contact centres, but not create a new one.',
  '7.10 the sentence tells the person what they may do, not just what they may not');

eq(decideQueueWrite([], adminScope, 'required', { routeNamesAPerson: true, isSelf: true }).outcome,
  'self-action',
  '7.11 UNCHANGED: changing your own duty names no contact centre and still needs none');
eq(decideQueueWrite([], adminScope, 'required', { isSelf: true }).status, 422,
  '7.12 ... but "isSelf" alone is not that exception — a route that names no person is not a self-action');

eq(decideQueueWrite([], adminScope, 'required-or-create').scope, null,
  '7.13 a company-wide creator is scoped to null — every queue, which is NOT the same as []');

/* ---------------------------------------------------------------------- */
/* 8. SUB-ADMIN reaches its own company's contact centres                   */
/* ---------------------------------------------------------------------- */

/* The roles the users table on 181 actually holds are ADMIN (84), MANAGER
   (4,011), SUB-ADMIN (75) and AGENT (28). SUB-ADMIN was missing from
   effectiveQueueScope, so it fell through to the fail-closed default and
   reached NO contact centre - while the live workdayColumnForRole gives it the
   same column as MANAGER, so it passed the role half first. The result on
   screen was "That contact centre is not one of yours" about a queue the
   person administers. Each assertion below is paired with the control that
   makes it mean something. */

const REAL_ROLES = ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'AGENT'];
eq(REAL_ROLES.map((role) => effectiveQueueScope({ role }).companyWide),
  [true, true, true, false],
  '8.1 the three administrator roles are company-wide for queues; an AGENT is not');
eq(effectiveQueueScope({ role: 'SUB-ADMIN' }).queue_uuids, null,
  '8.2 SUB-ADMIN reaches every queue in its own company - null, not []');
eq(effectiveQueueScope({ role: 'AGENT' }).queue_uuids, [],
  '8.3 CONTROL: an AGENT still reaches nothing, so 8.2 is not "everybody passes"');
eq(effectiveQueueScope({ role: 'SUB_ADMIN' }).companyWide, true,
  '8.4 the underscore spelling normalises to the same role');

/* A stored GROUP scope must not narrow a queue decision, because a queue
   carries no group. Stated as a test so the widening cannot be undone by
   accident and called a fix. */
eq(effectiveQueueScope({ role: 'SUB-ADMIN', stored: { level: 'group', group_uuids: ['g-1'] } }).companyWide,
  true,
  '8.5 a stored group scope does not narrow it - a queue carries no group');

const subAdmin = effectiveQueueScope({ role: 'SUB-ADMIN' });
ok(decideQueueWrite([], subAdmin, 'required-or-create').ok,
  '8.6 so a SUB-ADMIN may create a contact centre');
ok(decideQueueWrite([SALES], subAdmin, 'required-or-create').ok,
  '8.7 ... and may edit one, which is what broke on the live platform first');
eq(decideQueueWrite([SALES], effectiveQueueScope({ role: 'AGENT' }), 'required-or-create').outcome,
  'not-attached-to-queue',
  '8.8 CONTROL: a role with no reach is still refused the same edit');

console.log(`contact-centre QUEUE-LEVEL authorisation (S-3 correction): ${checks} checks passed.`);
