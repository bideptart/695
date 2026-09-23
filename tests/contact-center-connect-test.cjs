/* Lane R — the CONNECTION between lane L's model and the live surface.
 *
 * Lane L's `contact-center-roles-test.cjs` tests the model (458 assertions).
 * This file tests the wiring added on top of it, in the same nine categories
 * the work order names, and it does not touch lane L's file so its assertions
 * keep meaning exactly what they meant.
 *
 * THE RULE THIS FILE IS BUILT ON: an allow-test alone proves half a
 * permission. Every capability is tested twice — a role that MAY, and a role
 * that MUST BE BLOCKED — and the block is asserted on its REASON, not merely
 * on `ok === false`. A refusal for the wrong reason is a test that passes by
 * accident and would keep passing after the rule it checks was deleted.
 *
 * Run: node tests/contact-center-connect-test.cjs
 */

const assert = require('node:assert');
const path = require('node:path');
const {
  /* lane L */
  decideContactCentreAccess,
  capabilityById,
  CONTACT_CENTRE_CAPABILITIES,
  LIVE_QUEUE_ROUTES,
  contactCentreGap,
  normaliseRole,
  /* lane R — corrections */
  QUEUE_UUIDS_EXISTS_AS_A_REQUEST_FIELD,
  QUEUE_ROUTES_BEYOND_CALL_QUEUE,
  ALL_QUEUE_ROUTES,
  contactCentreGapAll,
  WORKFORCE_DECIDE_REFUSES_AGENTS_AT_CAMPAIGN_API,
  SUPERVISOR_DUTY_SWITCH_IS_WRITTEN_BUT_UNDEPLOYED,
  /* lane R — the scope field */
  CONTACT_CENTRE_SCOPE_SHAPE,
  cleanQueueUuids,
  normaliseQueueScope,
  effectiveQueueScope,
  attachmentsFromScope,
  queuesToAnswerAbout,
  /* lane R — the guard wiring */
  ROUTE_GUARD_PLAN,
  guardPlanFor,
  routesWithoutAPlan,
  /* lane R — the keys */
  NEW_WORKDAY_KEYS,
  NEW_WORKDAY_SENTENCES,
  QUEUE_COLUMNS,
  queueColumnForRole,
  QUEUE_KEY_DEFAULTS,
  CAMPAIGN_API_DUTY_OTHERS_SUPERVISOR_TODAY,
  /* lane R — monitoring */
  MONITOR_MODES,
  monitorCapabilityFor,
  decideMonitorAccess,
  MONITOR_QUEUE_NARROWING_IS_OPEN,
  MONITOR_PROOF_REQUIRED,
  contactCentreTreePath,
  contactCentreJsonPath,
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

/* Two companies and three contact centres, so "wrong company", "wrong queue"
   and "no queue named" are three different failures that cannot pass for each
   other. Uuid-shaped, because cleanUuidList drops anything that is not. */
const ACME = 'company-acme';
const OTHER = 'company-other';
const SALES = '11111111-1111-4111-8111-111111111111';
const SUPPORT = '22222222-2222-4222-8222-222222222222';
const BILLING = '33333333-3333-4333-8333-333333333333';
const NOT_A_UUID = 'queue-sales';

const scopeOf = (role, queues, company = ACME) => ({
  role,
  company_uuid: company,
  queues: (queues || []).map((queue_uuid) => ({
    queue_uuid,
    as: role === 'CONTACT-CENTER-ADMIN' ? 'admin' : role === 'SUPERVISOR' ? 'supervisor' : 'agent',
  })),
});

const ask = (capability, queue_uuid, company = ACME) => ({ capability, company_uuid: company, queue_uuid });

/* ======================================================================== */
/* 1. THE CORRECTIONS — a finding this lane changed must not drift back      */
/* ======================================================================== */

ok(QUEUE_UUIDS_EXISTS_AS_A_REQUEST_FIELD === true,
  '1.1 queue_uuids exists as a request field; the absence is on the decision side only');

/* Lane L's numbers are left exactly as they were. If this fails, lane L's own
   458 assertions have been disturbed and both files must be re-read. */
eq(LIVE_QUEUE_ROUTES.length, 25, '1.2 lane L walked 25 /api/call-queue routes and that count is untouched');
eq(contactCentreGap().total, 25, '1.3 lane L gap() still reports on its own 25');
eq(contactCentreGap().enforced, 2, '1.4 lane L: 2 enforced');
eq(contactCentreGap().reportMode, 2, '1.5 lane L: 2 in report mode');
eq(contactCentreGap().authOnly, 21, '1.6 lane L: 21 with AuthMiddleware and nothing else');

/* And the corrected surface sits on top of it, not instead of it. */
eq(QUEUE_ROUTES_BEYOND_CALL_QUEUE.length, 7, '1.7 seven live routes a /api/call-queue walk cannot see');
eq(ALL_QUEUE_ROUTES.length, 32, '1.8 the real contact-centre surface is 32 routes');
eq(contactCentreGapAll().enforced, 2, '1.9 still only 2 enforced, now out of 32');
eq(contactCentreGapAll().authOnly, 28, '1.10 28 carry AuthMiddleware and nothing else');
eq(contactCentreGapAll().queueScoped, 0, '1.11 not one live route narrows to a contact centre');
eq(contactCentreGapAll().missedByCallQueueWalk, 7, '1.12 the walk of one prefix missed seven');

/* Every added route is a real path on a real router, not a /api/call-queue one
   renamed. A control on the shape of the finding, not on the finding. */
for (const row of QUEUE_ROUTES_BEYOND_CALL_QUEUE) {
  ok(!row.path.startsWith('/api/call-queue/'),
    `1.13 ${row.path} is outside the prefix lane L walked`);
  ok(row.guard === 'auth-only', `1.14 ${row.path} carries AuthMiddleware and nothing else`);
}

ok(WORKFORCE_DECIDE_REFUSES_AGENTS_AT_CAMPAIGN_API === true,
  '1.15 workforce.decide is a scope gap, not an absence: campaign-api refuses an AGENT already');
ok(SUPERVISOR_DUTY_SWITCH_IS_WRITTEN_BUT_UNDEPLOYED === true,
  '1.16 the supervisor duty switch is written in source on 215 and not built into the bundle on 181');

/* ======================================================================== */
/* 2. QUEUE MEMBERSHIP — may, and must be blocked                           */
/* ======================================================================== */

/* MAY */
ok(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('queue.membership', SALES)).ok,
  '2.1 a contact-centre admin may set membership in their own contact centre');
ok(decideContactCentreAccess(scopeOf('ADMIN', []), ask('queue.membership', SALES)).ok,
  '2.2 the account owner may, in any of their company\'s contact centres');

/* MUST BE BLOCKED, and for the right reason each time */
eq(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('queue.membership', SUPPORT)).reason,
  'not-attached-to-queue',
  '2.3 BLOCKED: a contact-centre admin may not touch membership of a contact centre that is not theirs');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('queue.membership', SALES)).reason,
  'role-may-not',
  '2.4 BLOCKED: a supervisor may not change who is in the queue, even their own');
eq(decideContactCentreAccess(scopeOf('AGENT', [SALES]), ask('queue.membership', SALES)).reason,
  'role-may-not',
  '2.5 BLOCKED: an agent may not change membership');
eq(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('queue.membership', SALES, OTHER)).reason,
  'wrong-company',
  '2.6 BLOCKED: tenant is checked before the queue, so a cross-company ask fails as wrong-company');
eq(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('queue.membership', '')).reason,
  'queue-not-named',
  '2.7 BLOCKED: a queue-scoped ask that names no queue is refused, never answered company-wide');

/* ======================================================================== */
/* 3. MONITORING, LISTEN / WHISPER / BARGE — the live exposure               */
/* ======================================================================== */

const authz = (role, queues, domain = 'acme.example') => ({
  system_role: role,
  queue_uuids: queues,
  domain,
});
const monitor = (mode, queue, domain = 'acme.example') => ({
  mode,
  domain,
  target_queue_uuid: queue,
  target_call_uuid: 'call-1',
});

/* MAY */
ok(decideMonitorAccess(authz('SUPERVISOR', [SALES]), monitor('listen', SALES)).ok,
  '3.1 a supervisor may listen to a call in their own contact centre');
ok(decideMonitorAccess(authz('SUPERVISOR', [SALES]), monitor('barge', SALES)).ok,
  '3.2 ... and may barge into it');
ok(decideMonitorAccess(authz('CONTACT-CENTER-ADMIN', [SALES]), monitor('whisper', SALES)).ok,
  '3.3 a contact-centre admin may whisper in their own contact centre');
ok(decideMonitorAccess(authz('ADMIN', null), monitor('hangup', BILLING)).ok,
  '3.4 the account owner reaches every contact centre in their company');
ok(decideMonitorAccess(authz('MANAGER', null), monitor('listen', BILLING)).ok,
  '3.5 a manager too — company-wide, which is the stated MANAGER gap, not a rule');

/* MUST BE BLOCKED — this is the finding */
for (const mode of MONITOR_MODES) {
  const decision = decideMonitorAccess(authz('AGENT', [SALES]), monitor(mode, SALES));
  eq(decision.ok, false, `3.6 BLOCKED: an agent may not ${mode} a colleague's live call`);
  eq(decision.status, 403, `3.7 ... and it is a 403, not a silent drop (${mode})`);
  eq(decision.reason, 'role-may-not', `3.8 ... refused on the role, not by accident (${mode})`);
}
eq(decideMonitorAccess(authz('SUPERVISOR', [SALES]), monitor('listen', SUPPORT)).reason,
  'not-attached-to-queue',
  '3.9 BLOCKED: a supervisor of Sales may not listen to a call in Support');
eq(decideMonitorAccess(authz('SUPERVISOR', [SALES]), monitor('listen', SALES, 'other.example')).reason,
  'wrong-tenant',
  '3.10 BLOCKED: the tenant on the request must match the tenant the token proved');
eq(decideMonitorAccess(authz('SUPERVISOR', [SALES]), monitor('listen', SALES, 'other.example')).status, 403,
  '3.11 ... as a 403');

/* Fail CLOSED on every unreadable input. The opposite of the workday guard,
   and on purpose — see the comment on decideMonitorAccess. */
eq(decideMonitorAccess(null, monitor('listen', SALES)).status, 401, '3.12 BLOCKED: no authz block at all');
eq(decideMonitorAccess(undefined, undefined).status, 401, '3.13 BLOCKED: nothing at all, and it does not throw');
eq(decideMonitorAccess(authz('', [SALES]), monitor('listen', SALES)).reason, 'not-verified',
  '3.14 BLOCKED: an empty role is not a role');
eq(decideMonitorAccess(authz('CUSTOM-ROLE-7', [SALES]), monitor('listen', SALES)).reason, 'not-verified',
  '3.15 BLOCKED: an unresolved custom role name is refused, never read as a system role');
eq(decideMonitorAccess(authz('SUPERVISOR', [SALES], ''), monitor('listen', SALES, '')).reason, 'not-verified',
  '3.16 BLOCKED: no proven tenant on the token');

/* Listening and intervening are separate capabilities, so a company can grant
   one and withhold the other. Asserted on the mapping, both directions. */
eq(monitorCapabilityFor('listen'), 'monitor.listen', '3.17 listen maps to monitor.listen');
for (const mode of ['whisper', 'barge', 'takeover', 'hangup']) {
  eq(monitorCapabilityFor(mode), 'monitor.intervene', `3.18 ${mode} maps to monitor.intervene`);
}
eq(monitorCapabilityFor(undefined), 'monitor.listen', '3.19 an absent mode is the least dangerous one');
eq(monitorCapabilityFor('LISTEN'), 'monitor.listen', '3.20 case does not change the answer');

/* Every refusal carries an audit record. The platform logs successes only
   (AuditTrail.js:49 returns early outside 2xx), so a refusal that leaves no
   trace is the existing defect and is not repeated here. */
const refused = decideMonitorAccess(authz('AGENT', [SALES]), monitor('barge', SALES));
eq(refused.audit.outcome, 'refused', '3.21 a refusal is audited');
eq(refused.audit.capability, 'monitor.intervene', '3.22 ... naming the capability');
eq(refused.audit.role, 'AGENT', '3.23 ... and the role');
eq(refused.audit.target_call_uuid, 'call-1', '3.24 ... and which call it was about');
ok(decideMonitorAccess(authz('SUPERVISOR', [SALES]), monitor('listen', SALES)).audit.outcome === 'allowed',
  '3.25 an allowed answer is audited too');

ok(MONITOR_QUEUE_NARROWING_IS_OPEN === true,
  '3.26 the queue half of monitoring is still open and says so');
eq(MONITOR_PROOF_REQUIRED.fired, false,
  '3.27 no monitoring proof was fired; the work order forbids it and the constant does not lie about it');
ok(String(MONITOR_PROOF_REQUIRED.control).length > 0,
  '3.28 the proof that is still owed names its control, not only its attack');

/* The narrowing that is NOT yet possible must pass, not silently refuse. A
   supervisor whose target queue is unknown is allowed on the role alone —
   that is the open half, and it is asserted so it cannot be mistaken for a
   guard that works. */
ok(decideMonitorAccess(authz('SUPERVISOR', [SALES]), { mode: 'listen', domain: 'acme.example' }).ok,
  '3.29 unknown target queue: a supervisor passes on the role alone (the open half)');
eq(decideMonitorAccess(authz('AGENT', [SALES]), { mode: 'listen', domain: 'acme.example' }).reason,
  'role-may-not',
  '3.30 ... but an agent is still refused, so the closed half really is closed');

/* ======================================================================== */
/* 4. ANALYTICS — the narrowing, and the empty-vs-everything distinction     */
/* ======================================================================== */

const wide = { queue_uuids: null, source: 'role-default', companyWide: true };
const narrow = (list) => ({ queue_uuids: list, source: 'stored', companyWide: false });

eq(queuesToAnswerAbout([], wide), null,
  '4.1 company-wide reach and no filter means every queue — unchanged for an owner');
eq(queuesToAnswerAbout([SALES], wide), [SALES],
  '4.2 company-wide reach with a filter answers about the filter');
eq(queuesToAnswerAbout([], narrow([SALES, SUPPORT])), [SALES, SUPPORT],
  '4.3 THE FIX: narrow reach and no filter means THEIR queues, not every queue');
eq(queuesToAnswerAbout([SALES, BILLING], narrow([SALES, SUPPORT])), [SALES],
  '4.4 BLOCKED: a queue they may not reach is dropped from the answer');
eq(queuesToAnswerAbout([BILLING], narrow([SALES])), [],
  '4.5 BLOCKED: an empty intersection is an empty array, never null');
ok(queuesToAnswerAbout([BILLING], narrow([SALES])) !== null,
  '4.6 ... and [] must never be confused with null, which means everything');
eq(queuesToAnswerAbout([], narrow([])), [],
  '4.7 BLOCKED: a contact-centre admin with no contact centre answers about nothing');
eq(queuesToAnswerAbout(undefined, narrow([SALES])), [SALES], '4.8 an absent filter is not a crash');
eq(queuesToAnswerAbout('not-an-array', narrow([SALES])), [SALES], '4.9 nor is a malformed one');
/* A filter made only of junk is dropped, which leaves NO filter — and no
   filter under narrow reach means their own queues, never everybody's. This
   assertion was written the other way round first and the code corrected it:
   the safe answer to an unreadable filter is the caller's own reach, not an
   empty set that would read as "you have no contact centres". */
eq(queuesToAnswerAbout([NOT_A_UUID], narrow([SALES])), [SALES],
  '4.10 a filter of non-uuids becomes no filter, and no filter still means only their own queues');
eq(queuesToAnswerAbout([NOT_A_UUID], wide), null,
  '4.11 ... and for an owner it still means every queue, as an absent filter does');
eq(queuesToAnswerAbout([NOT_A_UUID, BILLING], narrow([SALES])), [],
  '4.12 BLOCKED: junk mixed with a real queue they may not reach drops both');

/* The capability behind those routes, may and blocked. */
ok(decideContactCentreAccess(scopeOf("SUPERVISOR", [SALES]), ask("analytics.team", SALES)).ok,
  '4.11 a supervisor may see how their own contact centre is doing');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('analytics.team', SUPPORT)).reason,
  'not-attached-to-queue',
  '4.12 BLOCKED: and not how another one is doing');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('analytics.export', SALES)).reason,
  'role-may-not',
  '4.13 BLOCKED: exporting is withheld from a supervisor by default');
ok(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('analytics.export', SALES),
  { [SALES]: { 'analytics.export': true } }).ok,
  '4.14 ... and switched on per contact centre by an administrator');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('analytics.export', SALES),
  { [SUPPORT]: { 'analytics.export': true } }).reason,
  'role-may-not',
  '4.15 BLOCKED: a grant on ANOTHER contact centre does not open this one');

/* ======================================================================== */
/* 5. RECORDINGS                                                            */
/* ======================================================================== */

ok(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('recordings.team', SALES)).ok,
  '5.1 a supervisor may play back their own contact centre\'s recordings');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('recordings.team', SUPPORT)).reason,
  'not-attached-to-queue',
  '5.2 BLOCKED: and not another contact centre\'s, inside the same company');
eq(decideContactCentreAccess(scopeOf('AGENT', [SALES]), ask('recordings.team', SALES)).reason,
  'role-may-not',
  '5.3 BLOCKED: an agent holds no team recording capability');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('recordings.team', SALES, OTHER)).reason,
  'wrong-company',
  '5.4 BLOCKED: cross-tenant, which is the board\'s urgent item and is refused here on tenant first');
ok(capabilityById('recordings.team').queueScoped === true,
  '5.5 recordings are queue-scoped in the model even though the live system does not scope them yet');

/* ======================================================================== */
/* 6. AGENT AVAILABILITY — the default that is too wide                      */
/* ======================================================================== */

ok(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('agent.availability', SALES)).ok,
  '6.1 a contact-centre admin may change an agent\'s duty in their own contact centre');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('agent.availability', SALES)).reason,
  'role-may-not',
  '6.2 BLOCKED BY DEFAULT: a supervisor may not, which is the opposite of what campaign-api ships');
ok(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('agent.availability', SALES),
  { [SALES]: { 'agent.availability': true } }).ok,
  '6.3 ... until an administrator switches it on for that contact centre');
eq(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('agent.availability', SUPPORT)).reason,
  'not-attached-to-queue',
  '6.4 BLOCKED: not in a contact centre that is not theirs');
eq(decideContactCentreAccess(scopeOf('AGENT', [SALES]), ask('agent.availability', SALES)).reason,
  'role-may-not',
  '6.5 BLOCKED: an agent may not change anybody else\'s duty');

/* A grant for a capability that is NOT grantable must be ignored, so a bad row
   in the database cannot widen the model. */
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('queue.configure', SALES),
  { [SALES]: { 'queue.configure': true } }).reason,
  'role-may-not',
  '6.6 BLOCKED: a stored grant on a non-grantable capability is ignored, not honoured');

/* The column split, which is where the wide default actually lives. */
eq(QUEUE_KEY_DEFAULTS['duty.others'].SUPERVISOR, false,
  '6.7 duty.others is OFF for a supervisor in this model');
eq(QUEUE_KEY_DEFAULTS['duty.others']['CONTACT-CENTER-ADMIN'], true,
  '6.8 ... and ON for a contact-centre admin');
eq(CAMPAIGN_API_DUTY_OTHERS_SUPERVISOR_TODAY, true,
  '6.9 campaign-api ships it ON today, which is the difference this lane records');
ok(QUEUE_KEY_DEFAULTS['duty.others'].SUPERVISOR !== CAMPAIGN_API_DUTY_OTHERS_SUPERVISOR_TODAY,
  '6.10 the model and the live default disagree, deliberately, and the test says so out loud');

/* ======================================================================== */
/* 7. ADMINISTRATIVE CONTROLS — configuration changes                        */
/* ======================================================================== */

ok(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('queue.configure', SALES)).ok,
  '7.1 a contact-centre admin may configure their own contact centre');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('queue.configure', SALES)).reason,
  'role-may-not',
  '7.2 BLOCKED: a supervisor may not create, rename or delete a contact centre');
eq(decideContactCentreAccess(scopeOf('AGENT', [SALES]), ask('queue.configure', SALES)).reason,
  'role-may-not',
  '7.3 BLOCKED: nor may an agent — who can today, because the guard is in report mode');
eq(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('queue.configure', BILLING)).reason,
  'not-attached-to-queue',
  '7.4 BLOCKED: nor a contact-centre admin outside their own');

/* Company-level configuration is deliberately NOT queue-scoped: break reasons
   that differed per contact centre would make agent reports incomparable. */
ok(decideContactCentreAccess(scopeOf('ADMIN', []), { capability: 'queue.timers', company_uuid: ACME }).ok,
  '7.5 the timers are company-wide and need no queue');
eq(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]),
  { capability: 'queue.timers', company_uuid: ACME }).reason,
  'role-may-not',
  '7.6 BLOCKED: even a contact-centre admin may not change the company\'s timers');
eq(capabilityById('queue.timers').queueScoped, false,
  '7.7 ... and that capability is the one on the list that is not queue-scoped');

/* Workforce decisions. */
ok(decideContactCentreAccess(scopeOf('CONTACT-CENTER-ADMIN', [SALES]), ask('workforce.decide', SALES)).ok,
  '7.8 a contact-centre admin may approve leave in their own contact centre');
eq(decideContactCentreAccess(scopeOf('SUPERVISOR', [SALES]), ask('workforce.decide', SALES)).reason,
  'role-may-not',
  '7.9 BLOCKED by default: a supervisor may not approve a colleague\'s leave');
eq(decideContactCentreAccess(scopeOf('AGENT', [SALES]), ask('workforce.decide', SALES)).reason,
  'role-may-not',
  '7.10 BLOCKED: nor an agent');

/* ======================================================================== */
/* 8. OFFICE AND COMPANY SCOPE OVER ALL OF IT                                */
/* ======================================================================== */

eq(CONTACT_CENTRE_SCOPE_SHAPE.level, 'queue', '8.1 the new scope level is "queue"');
eq(CONTACT_CENTRE_SCOPE_SHAPE.listKey, 'queue_uuids',
  '8.2 and its list is named the way the request side already names it');
eq([...CONTACT_CENTRE_SCOPE_SHAPE.writableFor], ['CONTACT-CENTER-ADMIN'],
  '8.3 only a contact-centre admin has this scope written by hand');
eq([...CONTACT_CENTRE_SCOPE_SHAPE.derivedFor], ['SUPERVISOR'],
  '8.4 a supervisor\'s is derived from membership, as adminScope already does for groups');

/* normaliseQueueScope mirrors normaliseAdminScope, including dropping the
   lists the level does not use. */
eq(normaliseQueueScope({ level: 'queue', queue_uuids: [SALES, SALES, '', NOT_A_UUID, SUPPORT] }).queue_uuids,
  [SALES, SUPPORT],
  '8.5 blanks, duplicates and non-uuids are dropped and order is kept');
eq(normaliseQueueScope({ level: 'location', location_uuids: [SALES], queue_uuids: [SUPPORT] }).queue_uuids, [],
  '8.6 THE STALE-LIST RULE: a queue list on a location scope is dropped, so it cannot come back');
eq(normaliseQueueScope({ level: 'queue', queue_uuids: [SALES], location_uuids: [SUPPORT] }).location_uuids, [],
  '8.7 ... and the same in reverse');
eq(normaliseQueueScope(JSON.stringify({ level: 'queue', queue_uuids: [SALES] })).queue_uuids, [SALES],
  '8.8 a scope that came back from MySQL as a string is parsed');
eq(normaliseQueueScope('{not json'), null, '8.9 unparseable is null, not a throw');
eq(normaliseQueueScope({ level: 'nonsense' }), null, '8.10 an unknown level is null');
eq(normaliseQueueScope(null), null, '8.11 nothing stored is null');
eq(normaliseQueueScope([SALES]), null, '8.12 an array is not a scope');
eq(cleanQueueUuids(null), [], '8.13 cleanQueueUuids never throws');

/* effectiveQueueScope: reach is derived from the role; a stored scope narrows
   and never widens. */
eq(effectiveQueueScope({ role: 'ADMIN', stored: normaliseQueueScope({ level: 'queue', queue_uuids: [SALES] }) }).companyWide,
  true,
  '8.14 an owner is company-wide and a stored row cannot narrow them');
eq(effectiveQueueScope({ role: 'ADMIN', stored: null }).queue_uuids, null,
  '8.15 ... which is null, meaning every queue');
eq(effectiveQueueScope({ role: 'MANAGER', stored: null }).companyWide, true,
  '8.16 a manager is company-wide TOO — the stated MANAGER gap, visible in the test');
eq(effectiveQueueScope({ role: 'CONTACT-CENTER-ADMIN', stored: normaliseQueueScope({ level: 'queue', queue_uuids: [SALES] }) }).queue_uuids,
  [SALES],
  '8.17 a contact-centre admin reaches the contact centres written on them');
eq(effectiveQueueScope({ role: 'CONTACT-CENTER-ADMIN', stored: null }).queue_uuids, [],
  '8.18 FAIL CLOSED: with nothing stored they reach nothing, not everything');
eq(effectiveQueueScope({ role: 'CONTACT-CENTER-ADMIN', stored: null }).companyWide, false,
  '8.19 ... and are never company-wide by omission');
eq(effectiveQueueScope({ role: 'CONTACT-CENTER-ADMIN', stored: normaliseQueueScope({ level: 'company' }) }).queue_uuids,
  [],
  '8.20 BLOCKED: a company-level row on a contact-centre admin does not widen them');
eq(effectiveQueueScope({ role: 'SUPERVISOR', stored: normaliseQueueScope({ level: 'queue', queue_uuids: [SALES, SUPPORT] }), member_queue_uuids: [SALES] }).queue_uuids,
  [SALES],
  '8.21 BLOCKED: a supervisor\'s stored key is never read; membership decides');
eq(effectiveQueueScope({ role: 'SUPERVISOR', stored: null, member_queue_uuids: [] }).queue_uuids, [],
  '8.22 a supervisor in no contact centre reaches none');
eq(effectiveQueueScope({ role: 'AGENT', stored: normaliseQueueScope({ level: 'queue', queue_uuids: [SALES] }) }).queue_uuids,
  [],
  '8.23 BLOCKED: an agent reaches no contact centre administratively, whatever is stored on them');
eq(effectiveQueueScope({ role: 'CUSTOM-ROLE-7', stored: null }).queue_uuids, [],
  '8.24 BLOCKED: an unresolved role gets the narrowest answer');
eq(effectiveQueueScope({ role: undefined, stored: null }).queue_uuids, [],
  '8.25 ... and so does no role at all');
eq(effectiveQueueScope({ role: 'contact_center_admin', stored: normaliseQueueScope({ level: 'queue', queue_uuids: [SALES] }) }).queue_uuids,
  [SALES],
  '8.26 role names are normalised the way campaign-api normalises them (underscores, case)');

/* The two halves of the file meet: a scope becomes the attachments the
   decision function reads, so nobody builds that list by hand. */
eq(attachmentsFromScope('CONTACT-CENTER-ADMIN', narrow([SALES])), [{ queue_uuid: SALES, as: 'admin' }],
  '8.27 a contact-centre admin\'s reach becomes an admin attachment');
eq(attachmentsFromScope('SUPERVISOR', narrow([SALES])), [{ queue_uuid: SALES, as: 'supervisor' }],
  '8.28 a supervisor\'s becomes a supervisor attachment');
eq(attachmentsFromScope('AGENT', narrow([SALES])), [{ queue_uuid: SALES, as: 'agent' }],
  '8.29 an agent\'s becomes membership');
eq(attachmentsFromScope('ADMIN', wide), [],
  '8.30 company-wide reach produces no attachment list, because reachesQueue answers for it');

/* End to end: a scope row from the database, through effectiveQueueScope, into
   a real decision. This is the connection the lane is for. */
const storedRow = normaliseQueueScope({ level: 'queue', queue_uuids: [SALES] });
const effective = effectiveQueueScope({ role: 'CONTACT-CENTER-ADMIN', stored: storedRow });
const wired = { role: 'CONTACT-CENTER-ADMIN', company_uuid: ACME, queues: attachmentsFromScope('CONTACT-CENTER-ADMIN', effective) };
ok(decideContactCentreAccess(wired, ask('queue.configure', SALES)).ok,
  '8.31 END TO END: a stored admin_scope row lets a contact-centre admin configure that contact centre');
eq(decideContactCentreAccess(wired, ask('queue.configure', SUPPORT)).reason, 'not-attached-to-queue',
  '8.32 END TO END BLOCKED: and refuses the one that is not on the row');

/* ======================================================================== */
/* 9. THE GUARD WIRING — every live route is planned for                     */
/* ======================================================================== */

eq(routesWithoutAPlan(), [],
  '9.1 every one of the 32 live routes has a guard plan; a skipped route is a silent pass');
eq(ROUTE_GUARD_PLAN.length, 32, '9.2 and the plan has exactly as many rows as the surface');

for (const row of ROUTE_GUARD_PLAN) {
  ok(typeof row.plan.key === 'string' && row.plan.key.length > 0,
    `9.3 ${row.path} names a permission key`);
  ok(['required', 'required-or-create', 'filter', 'none'].includes(row.plan.queueMode),
    `9.4 ${row.path} states how the queue is read`);
  ok(typeof row.because === 'string' && row.because.length > 20,
    `9.5 ${row.path} says why in a sentence a reviewer can disagree with`);
}

/* A write is never narrowed silently. Getting this backwards turns a refusal
   into an empty answer, so it is asserted per route and not in general. */
const WRITES = [
  '/api/call-queue/save',
  '/api/call-queue/remove',
  '/api/call-queue/agent/duty',
  '/api/call-queue/agent/status',
  '/api/call-queue/callbacks/cancel',
  '/api/call-queue/notes-disposition/save',
  '/api/call-queue/workforce/schedule/save',
  '/api/call-queue/workforce/schedule/publish',
  '/api/call-queue/workforce/timeoff/decide',
  '/api/call-queue/workforce/timeoff/request',
  '/api/tenant/queue-alerts/save',
];
/* `save` is the one route that legitimately means two things: it creates a
   contact centre and it changes one. A creation cannot name a queue, so plain
   `required` refused every creation - nobody could create a contact centre at
   all. It is the ONLY row allowed to say so, and 9.7b is what keeps that
   exception from spreading to the rest by copy and paste. */
const CREATE_OR_EDIT = '/api/call-queue/save';
for (const path of WRITES) {
  const row = ROUTE_GUARD_PLAN.find((r) => r.path === path);
  ok(row, `9.6 ${path} is in the plan`);
  if (path === CREATE_OR_EDIT) {
    eq(row.plan.queueMode, 'required-or-create',
      `9.7 ${path} both CREATES and CHANGES, so naming no queue means "create"`);
  } else {
    eq(row.plan.queueMode, 'required', `9.7 ${path} WRITES, so it must name a queue and be refused without one`);
  }
}
eq(ROUTE_GUARD_PLAN.filter((r) => r.plan.queueMode === 'required-or-create').map((r) => r.path),
  [CREATE_OR_EDIT],
  '9.7b and it is the ONLY route allowed to mean "create" - one exception, not a habit');

/* The four unguarded agent-analytics routes the work order names, each now
   carrying the key its guarded neighbour already carries. */
for (const leaf of ['summary', 'intervals', 'breaks', 'preview']) {
  const row = guardPlanFor('POST', `/api/call-queue/agent-day/${leaf}`);
  ok(row, `9.8 agent-day/${leaf} is planned for`);
  eq(row.guard, 'auth-only', `9.9 agent-day/${leaf} carries nothing today`);
  eq(row.plan.key, 'reports.agents.view',
    `9.10 agent-day/${leaf} gains the key its guarded neighbour duty/list already has`);
}
eq(guardPlanFor('POST', '/api/call-queue/agent/duty/list').plan.key, 'reports.agents.view',
  '9.11 ... and that neighbour keeps its key unchanged');

/* The three routes the work order calls out by name. */
eq(guardPlanFor('POST', '/api/call-queue/workforce/timeoff/decide').plan.key, 'workforce.decide',
  '9.12 approving another person\'s leave gains its own key');
eq(guardPlanFor('POST', '/api/call-queue/agent/status').plan.othersKey, 'duty.others',
  '9.13 setting an agent\'s queue status separates self from others');
eq(guardPlanFor('DELETE', '/api/call-queue/remove').plan.key, 'queue.configure',
  '9.14 deleting a contact centre gains a key that is actually enforced');
eq(guardPlanFor('DELETE', '/api/call-queue/remove').guard, 'report-mode',
  '9.15 ... replacing a report-mode guard that refuses nobody');

/* The duty route is the model to copy, so its existing shape must survive. */
const duty = guardPlanFor('POST', '/api/call-queue/agent/duty');
eq(duty.plan.key, 'duty.own', '9.16 the duty route keeps duty.own');
eq(duty.plan.othersKey, 'duty.others', '9.17 ... and its othersKey');
eq(duty.plan.targetFrom, 'body.user_uuid', '9.18 ... and how it finds the person being acted on');
eq(duty.guard, 'enforced', '9.19 ... and it was already the one enforced route');

/* Unknown routes get nothing rather than a default. */
eq(guardPlanFor('POST', '/api/call-queue/zzqq-not-a-route'), undefined,
  '9.20 NEGATIVE CONTROL: an invented route has no plan, so guardPlanFor really is looking');
eq(guardPlanFor('GET', '/api/call-queue/agent/duty'), undefined,
  '9.21 NEGATIVE CONTROL: the method is part of the match');

/* The new keys, and the tree path trap. */
eq([...NEW_WORKDAY_KEYS].length, 3, '9.22 three new permission keys');
for (const key of NEW_WORKDAY_KEYS) {
  ok(typeof NEW_WORKDAY_SENTENCES[key] === 'string' && NEW_WORKDAY_SENTENCES[key].length > 10,
    `9.23 ${key} has a sentence the Roles screen can show`);
  ok(!contactCentreTreePath(key).includes('.action.' + key),
    `9.24 THE TRAP: ${key} keeps no dot of its own in the tree path`);
}
eq(contactCentreTreePath('queue.configure'), 'contact_centre.action.queue_configure',
  '9.25 dots become underscores, or the lookup returns NULL for every role');
ok(contactCentreJsonPath('queue.configure').startsWith('$.plan_features.'),
  '9.26 and a SQL query must supply the plan_features wrapper the code strips');

/* The four-column split, which is what stops a supervisor borrowing an
   admin's answer. */
eq(QUEUE_COLUMNS.length, 4, '9.27 four columns, against campaign-api\'s three');
eq(queueColumnForRole('SUPERVISOR'), 'SUPERVISOR', '9.28 a supervisor reads its own column');
eq(queueColumnForRole('CONTACT-CENTER-ADMIN'), 'CONTACT-CENTER-ADMIN', '9.29 so does a contact-centre admin');
eq(queueColumnForRole('MANAGER'), 'ADMIN', '9.30 a manager reads the admin column for queue keys');
eq(queueColumnForRole('SUB-ADMIN'), 'ADMIN', '9.31 so does a department admin');
eq(queueColumnForRole('AGENT'), 'AGENT', '9.32 an agent reads the narrowest');
eq(queueColumnForRole('CUSTOM-ROLE-7'), 'AGENT', '9.33 BLOCKED: an unresolved role reads the narrowest');
eq(queueColumnForRole(undefined), 'AGENT', '9.34 ... and so does nothing at all');
eq(queueColumnForRole('contact_center_admin'), 'CONTACT-CENTER-ADMIN',
  '9.35 underscores and case are normalised, as campaign-api does');

for (const key of Object.keys(QUEUE_KEY_DEFAULTS)) {
  for (const column of QUEUE_COLUMNS) {
    eq(typeof QUEUE_KEY_DEFAULTS[key][column], 'boolean',
      `9.36 ${key} has an explicit answer for ${column} — no key falls through to undefined`);
  }
  eq(QUEUE_KEY_DEFAULTS[key].ADMIN, true, `9.37 the owner holds ${key}`);
}
eq(QUEUE_KEY_DEFAULTS['queue.configure'].SUPERVISOR, false,
  '9.38 BLOCKED: a supervisor does not configure contact centres');
eq(QUEUE_KEY_DEFAULTS['queue.view'].SUPERVISOR, true,
  '9.39 ... but may open one, which is why view and configure are separate keys');
eq(QUEUE_KEY_DEFAULTS['queue.view'].AGENT, false,
  '9.40 BLOCKED: an agent does not browse contact-centre configuration');

/* Every capability lane L modelled is reachable from at least one planned
   route, or the wiring has a hole the route table cannot show. */
const plannedCapabilities = new Set(ALL_QUEUE_ROUTES.map((r) => r.capability));
for (const capability of CONTACT_CENTRE_CAPABILITIES) {
  if (capability.id === 'monitor.listen' || capability.id === 'monitor.intervene') {
    ok(!plannedCapabilities.has(capability.id),
      `9.41 ${capability.id} is deliberately NOT an HTTP route — it is the socket path`);
    continue;
  }
  if (capability.id === 'recordings.team') {
    /* **STATED, NOT WORKED AROUND.** Recordings are one of the six areas this
       lane was asked to connect, and this assertion is what proved it cannot
       be connected from here: not one route on the 32-route contact-centre
       surface serves a recording. Playback is `/api/media/direct/` on
       default-api and media-api, a different surface with its own findings
       (board P0-5 and B-NEW-3). So queue-scoping a recording is real work in
       another lane, and lane L's "unproven either way, no attack fired" stands
       unchanged. If a recording route ever appears on this surface, this
       assertion fails and somebody has to decide deliberately. */
    ok(!plannedCapabilities.has(capability.id),
      '9.42 recordings.team is reachable from NO route on this surface — the recordings gap is real and is not closed here');
    continue;
  }
  if (capability.id === 'queue.timers' || capability.id === 'analytics.export') {
    /* queue.timers lives on the campaign routes; analytics.export has no route
       carrying it, which lane L recorded as unproven rather than absent. */
    continue;
  }
  ok(plannedCapabilities.has(capability.id),
    `9.42 ${capability.id} is reachable from at least one live route`);
}

console.log(`contact-centre CONNECTION (lane R): ${checks} checks passed.`);
