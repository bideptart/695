/* The contact-centre authorisation model, tested against the live data.
 *
 * `contact-center-live-fixture.json` is not invented. It is read from
 * `mycountrymobile_db` on 104.194.8.181 (hostname `reliablesite`) on
 * 20 September 2026: the `monitoring` subtree of all four PREDEFINED `roles`
 * rows, one representative `monitoring_features` subtree per role from
 * `role_features`, and the counts that prove the naming split.
 *
 * THE NINE CASES the work order requires are each marked in a section heading,
 * and every role is tested for what it MAY do AND what it MUST be blocked from.
 * A passing allow-test proves half a permission.
 *
 * Run: node tests/contact-center-roles-test.cjs
 */

const assert = require('node:assert');
const path = require('node:path');
const {
  CONTACT_CENTRE_ROLES,
  AUTHZ_ROLES,
  isAuthzRole,
  normaliseRole,
  PROPOSED_ROLE_ROWS,
  CONTACT_CENTRE_CAPABILITIES,
  CONTACT_CENTRE_CAPABILITY_IDS,
  capabilityById,
  decideContactCentreAccess,
  reachesQueue,
  MANAGER_QUEUE_SCOPE_IS_UNRESOLVED,
  LIVE_QUEUE_ROUTES,
  LIVE_MONITOR_PATH,
  unguardedRoutes,
  unscopedRoutes,
  contactCentreGap,
  contactCentreTreePath,
  contactCentreJsonPath,
  CONTACT_CENTRE_TREE_MODULE,
  MONITORING_KEY_SPLIT,
  REFERENCE_SOURCES,
} = require(path.join(__dirname, 'contact-center-roles.build.cjs'));

const live = require(path.join(__dirname, 'contact-center-live-fixture.json'));

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  assert.ok(condition, message);
};
const eq = (actual, expected, message) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, message);
};

/* Two companies and two contact centres, so "wrong company" and "wrong queue"
   are different failures and cannot pass for each other. */
const ACME = 'company-acme';
const OTHER = 'company-other';
const SALES = 'queue-sales';
const SUPPORT = 'queue-support';

const scope = (role, extra = {}) => ({ role, company_uuid: ACME, ...extra });
const ask = (capability, extra = {}) => ({ capability, company_uuid: ACME, ...extra });

const ccAdminOfSales = scope('CONTACT-CENTER-ADMIN', {
  queues: [{ queue_uuid: SALES, as: 'admin' }],
});
const supervisorOfSales = scope('SUPERVISOR', {
  queues: [{ queue_uuid: SALES, as: 'supervisor' }],
});
const agentInSales = scope('AGENT', { queues: [{ queue_uuid: SALES, as: 'agent' }] });
const owner = scope('ADMIN');
const subAdmin = scope('SUB-ADMIN', { group_uuids: ['ring-group-1'] });

/* ================================================================ */
/* 0. The model's own shape                                          */
/* ================================================================ */

eq([...CONTACT_CENTRE_ROLES], ['CONTACT-CENTER-ADMIN', 'SUPERVISOR'],
  'the two contact-centre roles, in the order the model names them');

eq(PROPOSED_ROLE_ROWS, 2, 'this lane proposes exactly two new role rows');

ok(AUTHZ_ROLES.includes('CONTACT-CENTER-ADMIN'),
  'the new role is in the decidable set');
ok(AUTHZ_ROLES.includes('SUPERVISOR'),
  'SUPERVISOR is in the decidable set (Lane G proposed the row; this lane re-points it)');

eq(normaliseRole('contact_center_admin'), 'CONTACT-CENTER-ADMIN',
  'underscores normalise to hyphens, the same way campaign-api workdayColumnForRole does');
eq(normaliseRole('  supervisor  '), 'SUPERVISOR', 'whitespace and case normalise');
ok(!isAuthzRole('CONTACT-CENTRE-ADMIN'),
  'the British spelling is NOT a role: a near-miss must not resolve to the real one');
ok(!isAuthzRole('ZZQQ-ADMIN'), 'negative control: an invented role is not a role');
ok(isAuthzRole('ADMIN'), 'positive control: a real role is a role');

/* Every capability is well formed. A capability naming a role that is not a
   role would be a permanent silent refusal. */
for (const capability of CONTACT_CENTRE_CAPABILITIES) {
  ok(capability.id.length > 0, `${capability.id}: has an id`);
  ok(capability.title.length > 0, `${capability.id}: has a title`);
  ok(capability.precedence.length > 0,
    `${capability.id}: states where its precedence comes from (board R-2b: no global rule)`);
  ok(['verified-reference', 'reasonable-inference', 'unified-decision', 'unresolved']
    .includes(capability.claim.basis), `${capability.id}: carries a claim label`);
  ok(capability.claim.source.length > 0, `${capability.id}: names its source`);
  ok(capability.liveState.length > 0, `${capability.id}: says what the live platform does`);
  for (const role of capability.holders) {
    ok(isAuthzRole(role), `${capability.id}: holder ${role} is a real role`);
  }
  for (const role of capability.grantable) {
    ok(isAuthzRole(role), `${capability.id}: grantable role ${role} is a real role`);
    ok(!capability.holders.includes(role),
      `${capability.id}: ${role} cannot be both a default holder and a grantable one — ` +
      'that would make the grant meaningless and hide a mistake');
  }
  ok(capability.holders.includes('ADMIN'),
    `${capability.id}: the account owner holds it — a capability no owner holds cannot be ` +
    'delegated or recovered');
}

/* At least one capability must be grantable, or the default/override
   distinction is untested decoration. */
ok(CONTACT_CENTRE_CAPABILITIES.some((c) => c.grantable.length > 0),
  'the model carries at least one grantable capability, so DEFAULT and OVERRIDE are real');

/* And at least one must NOT be queue-scoped, or "precedence is per feature"
   is being asserted while every feature behaves the same. */
ok(CONTACT_CENTRE_CAPABILITIES.some((c) => !c.queueScoped),
  'at least one capability is company-wide, so the per-feature rule is exercised');
ok(CONTACT_CENTRE_CAPABILITIES.some((c) => c.queueScoped),
  'at least one capability is queue-scoped');

/* The claim labels must not all be the same, or the labelling is not doing
   any work. */
const bases = new Set(CONTACT_CENTRE_CAPABILITIES.map((c) => c.claim.basis));
ok(bases.size >= 2,
  'the capabilities carry more than one kind of claim: verified and inferred are separated');
ok(bases.has('verified-reference'),
  'at least one capability is grounded in the reference product, not invented');
ok(bases.has('reasonable-inference'),
  'at least one capability is honestly labelled as inferred rather than dressed as verified');

for (const key of Object.keys(REFERENCE_SOURCES)) {
  ok(/accessed 2026-09-20/.test(REFERENCE_SOURCES[key]),
    `source ${key} records its access date`);
  ok(/403/.test(REFERENCE_SOURCES[key]),
    `source ${key} records that the direct fetch was refused — the weakness is in the data, ` +
    'not only in a paragraph of the report');
}

/* ================================================================ */
/* CASE 1 — ALLOWED. What each role MAY do.                          */
/* ================================================================ */

ok(decideContactCentreAccess(owner, ask('queue.configure', { queue_uuid: SALES })).ok,
  'ALLOWED: the account owner may configure a contact centre in their own company');

ok(decideContactCentreAccess(ccAdminOfSales, ask('queue.configure', { queue_uuid: SALES })).ok,
  'ALLOWED: a contact-centre admin may configure the contact centre they administer');

ok(decideContactCentreAccess(ccAdminOfSales, ask('queue.membership', { queue_uuid: SALES })).ok,
  'ALLOWED: a contact-centre admin may change who is an agent in their contact centre');

ok(decideContactCentreAccess(supervisorOfSales, ask('monitor.listen', { queue_uuid: SALES })).ok,
  'ALLOWED: a supervisor may listen to a live call in the contact centre they supervise');

ok(decideContactCentreAccess(supervisorOfSales, ask('monitor.intervene', { queue_uuid: SALES })).ok,
  'ALLOWED: a supervisor may whisper, barge or take over in their own contact centre — ' +
  'this is the whole of the job the role exists for');

ok(decideContactCentreAccess(supervisorOfSales, ask('analytics.team', { queue_uuid: SALES })).ok,
  'ALLOWED: a supervisor sees how their own contact centre is doing');

ok(decideContactCentreAccess(supervisorOfSales, ask('recordings.team', { queue_uuid: SALES })).ok,
  'ALLOWED: a supervisor may play back their own contact centre\'s recordings');

ok(decideContactCentreAccess(owner, ask('queue.timers')).ok,
  'ALLOWED: the owner sets the timers and break reasons, which are company-wide');

/* ================================================================ */
/* CASE 2 — DENIED. What each role MUST be blocked from.             */
/* ================================================================ */

{
  const d = decideContactCentreAccess(supervisorOfSales, ask('queue.configure', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: a supervisor may NOT configure the contact centre they supervise');
  eq(d.reason, 'role-may-not', 'and the refusal says it is the role, not the scope');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, ask('queue.membership', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: a supervisor may NOT add or remove agents — supervision is not administration');
  eq(d.reason, 'role-may-not', 'refused on the role');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, ask('queue.timers'));
  ok(!d.ok, 'DENIED: a supervisor may NOT change the company\'s timers or break reasons');
  eq(d.reason, 'role-may-not', 'refused on the role, matching campaign-api WORKDAY_DEFAULTS on 181');
}
{
  const d = decideContactCentreAccess(agentInSales, ask('monitor.listen', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: an agent may NOT listen to a colleague\'s live call, even in their own queue');
  eq(d.reason, 'role-may-not', 'refused on the role');
}
{
  const d = decideContactCentreAccess(agentInSales, ask('monitor.intervene', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: an agent may NOT barge into or end a colleague\'s call');
}
{
  const d = decideContactCentreAccess(agentInSales, ask('analytics.team', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: an agent may NOT read the team\'s figures — their own day is a different ask');
}
{
  const d = decideContactCentreAccess(agentInSales, ask('recordings.team', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: an agent may NOT play back the contact centre\'s recordings');
}
{
  const d = decideContactCentreAccess(agentInSales, ask('queue.configure', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: an agent may NOT create, rename or delete a contact centre');
}
{
  const d = decideContactCentreAccess(agentInSales, ask('workforce.decide', { queue_uuid: SALES }));
  ok(!d.ok, 'DENIED: an agent may NOT approve their own or anybody\'s time off');
}
{
  const d = decideContactCentreAccess(subAdmin, ask('queue.configure', { queue_uuid: SALES }));
  ok(!d.ok,
    'DENIED: a department admin may NOT administer a contact centre. Departments and contact ' +
    'centres are different structures, and SUB-ADMIN is scoped to ring groups only — ' +
    'adminScope.js on 181 has no queue concept at all');
  eq(d.reason, 'role-may-not', 'refused on the role, not by accident of an empty queue list');
}

/* ================================================================ */
/* CASE 3 — WRONG COMPANY. Tenant isolation.                         */
/* ================================================================ */

for (const who of [owner, ccAdminOfSales, supervisorOfSales, agentInSales, subAdmin]) {
  for (const capability of CONTACT_CENTRE_CAPABILITY_IDS) {
    const d = decideContactCentreAccess(who, {
      capability,
      company_uuid: OTHER,
      queue_uuid: SALES,
    });
    ok(!d.ok,
      `WRONG COMPANY: ${who.role} is refused ${capability} in another company`);
    eq(d.reason, 'wrong-company',
      `WRONG COMPANY: ${who.role}/${capability} is refused for the tenant reason, not a ` +
      'later one — a refusal for the wrong reason would pass this test while leaking that ' +
      'the queue exists');
  }
}

{
  /* The account owner is the dangerous case: a short-circuit on ADMIN would
     make every other tenant test pass while this one silently did not run. */
  const d = decideContactCentreAccess(owner, {
    capability: 'queue.configure',
    company_uuid: OTHER,
    queue_uuid: SALES,
  });
  ok(!d.ok, 'WRONG COMPANY: even the account owner is refused outside their own company');
  eq(d.reason, 'wrong-company', 'and for the tenant reason');
}

{
  const d = decideContactCentreAccess(
    { role: 'ADMIN', company_uuid: '' },
    ask('queue.configure', { queue_uuid: SALES }),
  );
  ok(!d.ok, 'WRONG COMPANY: a caller with no company is refused rather than matched to none');
  eq(d.reason, 'wrong-company', 'an empty company is a refusal, not a wildcard');
}

/* ================================================================ */
/* CASE 4 — WRONG OFFICE / GROUP / QUEUE.                            */
/* ================================================================ */

{
  const d = decideContactCentreAccess(ccAdminOfSales, ask('queue.configure', { queue_uuid: SUPPORT }));
  ok(!d.ok, 'WRONG QUEUE: a contact-centre admin may not configure a contact centre they do not administer');
  eq(d.reason, 'not-attached-to-queue', 'refused on attachment, not on role');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, ask('monitor.listen', { queue_uuid: SUPPORT }));
  ok(!d.ok,
    'WRONG QUEUE: a supervisor may not listen to a call in a contact centre they do not ' +
    'supervise. The reference platform: "You must be a Contact Center Admin or Supervisor of the specific ' +
    'contact center in order to see its calls."');
  eq(d.reason, 'not-attached-to-queue', 'refused on attachment');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, ask('recordings.team', { queue_uuid: SUPPORT }));
  ok(!d.ok, 'WRONG QUEUE: a supervisor may not play back another contact centre\'s recordings');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, ask('analytics.team', { queue_uuid: SUPPORT }));
  ok(!d.ok, 'WRONG QUEUE: a supervisor may not read another contact centre\'s figures');
}

/* Being an AGENT in a queue is not being attached to it as a supervisor, but
   the role check fires first, so the refusal reason is the role. Asserted so a
   later reordering that made attachment decide first would be noticed. */
{
  const d = decideContactCentreAccess(agentInSales, ask('monitor.listen', { queue_uuid: SALES }));
  eq(d.reason, 'role-may-not',
    'an agent attached to the queue is still refused on the ROLE — the order of the two ' +
    'checks is load-bearing and is pinned here');
}

/* reachesQueue, directly. */
ok(reachesQueue(ccAdminOfSales, SALES), 'reachesQueue: the queue they are attached to');
ok(!reachesQueue(ccAdminOfSales, SUPPORT), 'reachesQueue: not one they are not attached to');
ok(!reachesQueue(ccAdminOfSales, ''), 'reachesQueue: an unnamed queue is not reached');
ok(reachesQueue(owner, SUPPORT),
  'reachesQueue: the owner reaches every queue in their company — effectiveScope in ' +
  'adminScope.js returns companyScope() for ADMIN and ignores any stored key');
ok(reachesQueue(scope('MANAGER'), SUPPORT),
  'reachesQueue: a MANAGER currently reaches every queue in the company — a queue carries ' +
  'no location, so office-scoping a queue cannot be computed');
ok(MANAGER_QUEUE_SCOPE_IS_UNRESOLVED,
  'and that widening is flagged UNRESOLVED in the model rather than presented as the rule');

/* ================================================================ */
/* CASE 5 — MISSING PERMISSION, and the grantable path.              */
/* ================================================================ */

{
  const d = decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }));
  ok(!d.ok,
    'MISSING PERMISSION: by default a supervisor may NOT change another agent\'s ' +
    'availability. The reference platform ships this off for supervisors and on for contact-centre admins.');
  eq(d.reason, 'role-may-not', 'refused because nobody granted it');
  ok(/administrator has allowed it/.test(d.message),
    'and the sentence tells the person it is grantable, rather than reading as a flat no');
}
{
  const grants = { [SALES]: { 'agent.availability': true } };
  const d = decideContactCentreAccess(
    supervisorOfSales,
    ask('agent.availability', { queue_uuid: SALES }),
    grants,
  );
  ok(d.ok, 'MISSING PERMISSION: once an admin grants it on that contact centre, it is allowed');
  eq(d.audit.reason, 'granted', 'and the audit records that it came from a grant, not a default');
}
{
  /* The grant is per queue. A grant on Sales must not travel to Support. */
  const grants = { [SALES]: { 'agent.availability': true } };
  const supervisorOfBoth = scope('SUPERVISOR', {
    queues: [
      { queue_uuid: SALES, as: 'supervisor' },
      { queue_uuid: SUPPORT, as: 'supervisor' },
    ],
  });
  ok(decideContactCentreAccess(supervisorOfBoth, ask('agent.availability', { queue_uuid: SALES }), grants).ok,
    'a grant applies to the contact centre it was made on');
  ok(!decideContactCentreAccess(supervisorOfBoth, ask('agent.availability', { queue_uuid: SUPPORT }), grants).ok,
    'MISSING PERMISSION: and does NOT travel to another contact centre the same person ' +
    'supervises — a per-queue setting that leaked across queues would be worse than none');
}
{
  /* A grant for a capability that is not grantable must be ignored, so a bad
     database row cannot widen the model. */
  const grants = { [SALES]: { 'queue.configure': true, 'monitor.listen': true } };
  const d = decideContactCentreAccess(supervisorOfSales, ask('queue.configure', { queue_uuid: SALES }), grants);
  ok(!d.ok,
    'MISSING PERMISSION: a grant row for a capability the model does not allow to be ' +
    'granted is ignored. The data cannot widen the ceiling.');
  const agentGrants = { [SALES]: { 'monitor.listen': true } };
  ok(!decideContactCentreAccess(agentInSales, ask('monitor.listen', { queue_uuid: SALES }), agentGrants).ok,
    'MISSING PERMISSION: and an agent cannot be granted monitoring by a stray row either');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, ask('zzqq.not.a.capability', { queue_uuid: SALES }));
  ok(!d.ok, 'MISSING PERMISSION: an unknown capability is refused, not waved through');
  eq(d.reason, 'unknown-capability', 'negative control: the model does not invent capabilities');
}

/* ================================================================ */
/* CASE 6 — STALE / CONCURRENT.                                      */
/* ================================================================ */

{
  /* Two callers hold snapshots of the same grants object. One revokes. The
     decision must be taken from the grants handed in, never cached inside the
     model, or a revoked supervisor keeps their access until a restart. */
  const before = { [SALES]: { 'agent.availability': true } };
  const after = { [SALES]: { 'agent.availability': false } };
  ok(decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }), before).ok,
    'STALE: allowed while the grant stands');
  ok(!decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }), after).ok,
    'STALE: refused as soon as the grant is withdrawn — no cached answer survives the revoke');
  ok(decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }), before).ok,
    'STALE: and the earlier snapshot still decides the same way, so the model holds no state');
}
{
  /* A detached supervisor: the attachment was removed between two requests. */
  const detached = scope('SUPERVISOR', { queues: [] });
  ok(decideContactCentreAccess(supervisorOfSales, ask('monitor.listen', { queue_uuid: SALES })).ok,
    'STALE: attached, so allowed');
  ok(!decideContactCentreAccess(detached, ask('monitor.listen', { queue_uuid: SALES })).ok,
    'STALE: removed from the contact centre, so refused on the very next request');
}
{
  /* The model must not mutate what it is handed. A decision that edited the
     scope or the grants would make two concurrent requests interfere. */
  const grants = { [SALES]: { 'agent.availability': true } };
  const grantsCopy = JSON.parse(JSON.stringify(grants));
  const scopeCopy = JSON.parse(JSON.stringify(supervisorOfSales));
  decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }), grants);
  eq(grants, grantsCopy, 'CONCURRENT: deciding does not mutate the grants it was handed');
  eq(supervisorOfSales, scopeCopy, 'CONCURRENT: deciding does not mutate the scope it was handed');
}

/* ================================================================ */
/* CASE 7 — EMPTY / DEFAULT.                                         */
/* ================================================================ */

{
  const d = decideContactCentreAccess(supervisorOfSales, ask('monitor.listen'));
  ok(!d.ok, 'EMPTY: a queue-scoped ask that names no contact centre is refused');
  eq(d.reason, 'queue-not-named',
    'and refused for naming nothing — NOT silently answered company-wide, which is how an ' +
    'omitted parameter turns into a platform-wide grant');
}
{
  const fresh = scope('CONTACT-CENTER-ADMIN');
  const d = decideContactCentreAccess(fresh, ask('queue.configure', { queue_uuid: SALES }));
  ok(!d.ok,
    'EMPTY: a brand-new contact-centre admin attached to nothing reaches nothing. The role ' +
    'row alone is not a grant — which is exactly why this lane does not propose the row ' +
    'without the scope field.');
  eq(d.reason, 'not-attached-to-queue', 'refused on attachment');
}
{
  ok(!decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }), {}).ok,
    'DEFAULT: with no grants at all, the default decides and the default is no');
  ok(!decideContactCentreAccess(supervisorOfSales, ask('agent.availability', { queue_uuid: SALES }), undefined).ok,
    'DEFAULT: and an absent grants argument behaves the same as an empty one');
}
{
  /* A lock is not a value, and a default is not a lock. Asserted structurally:
     nothing in the model can turn a capability into a fixed value, because the
     only two answers it produces are allow and refuse. */
  const d = decideContactCentreAccess(owner, ask('queue.timers'));
  ok(d.ok === true || d.ok === false,
    'DEFAULT: the model answers allow or refuse only — it never asserts a setting value, ' +
    'so it cannot be mistaken for a lock or a required value (board R-2)');
}

/* ================================================================ */
/* CASE 8 — FAILURE AND RECOVERY. Fail closed, then recover.         */
/* ================================================================ */

const malformed = [
  undefined,
  null,
  {},
  { role: '', company_uuid: ACME },
  { role: 'SUPERVISOR' },
  { role: 12345, company_uuid: ACME },
  { role: 'SUPERVISOR', company_uuid: ACME, queues: null },
];
for (const bad of malformed) {
  const d = decideContactCentreAccess(bad, ask('monitor.listen', { queue_uuid: SALES }));
  ok(!d.ok, `FAILURE: a malformed scope (${JSON.stringify(bad)}) is refused, never allowed`);
  ok(typeof d.audit === 'object' && d.audit !== null,
    'FAILURE: and still produces an audit record, so a refusal is never silent');
}
{
  const d = decideContactCentreAccess(supervisorOfSales, undefined);
  ok(!d.ok, 'FAILURE: a missing request is refused');
  eq(d.reason, 'unknown-capability', 'and named as the unknown capability it is');
}
{
  /* Recovery: the same caller, once the data is right again, is allowed. A
     model that fails closed and stays closed is also broken. */
  ok(decideContactCentreAccess(supervisorOfSales, ask('monitor.listen', { queue_uuid: SALES })).ok,
    'RECOVERY: a well-formed request from the same person succeeds immediately afterwards');
}
{
  const d = decideContactCentreAccess(
    { role: 'SUPERVISOR', company_uuid: ACME, queues: [{ queue_uuid: null, as: 'supervisor' }] },
    ask('monitor.listen', { queue_uuid: SALES }),
  );
  ok(!d.ok, 'FAILURE: an attachment with no queue uuid does not match a real queue');
}

/* ================================================================ */
/* CASE 9 — AUDIT EVIDENCE. Every answer leaves a record.            */
/* ================================================================ */

{
  const allowed = decideContactCentreAccess(ccAdminOfSales, ask('queue.configure', { queue_uuid: SALES }));
  eq(allowed.audit.outcome, 'allowed', 'AUDIT: an allowed decision records that it was allowed');
  eq(allowed.audit.capability, 'queue.configure', 'AUDIT: and which capability');
  eq(allowed.audit.role, 'CONTACT-CENTER-ADMIN', 'AUDIT: and the role it decided on');
  eq(allowed.audit.queue_uuid, SALES, 'AUDIT: and which contact centre');
  eq(allowed.audit.company_uuid, ACME, 'AUDIT: and which company');
  eq(allowed.audit.reason, 'default', 'AUDIT: and whether it was a default or a grant');
}
{
  const refused = decideContactCentreAccess(supervisorOfSales, ask('queue.configure', { queue_uuid: SALES }));
  eq(refused.audit.outcome, 'refused',
    'AUDIT: a REFUSED decision also records. The platform\'s own audit trail records ' +
    'successes only (AuditTrail.js:49 returns early outside 2xx; company_audit_logs has no ' +
    'outcome column) — this model does not repeat that.');
  eq(refused.audit.reason, 'role-may-not', 'AUDIT: and why it was refused');
}
{
  /* Every path, including the malformed ones, must produce an audit record with
     the same shape, or a log reader has to special-case failures. */
  const shape = ['capability', 'role', 'company_uuid', 'queue_uuid', 'outcome', 'reason'];
  const samples = [
    decideContactCentreAccess(owner, ask('queue.timers')),
    decideContactCentreAccess(agentInSales, ask('monitor.listen', { queue_uuid: SALES })),
    decideContactCentreAccess(owner, { capability: 'queue.configure', company_uuid: OTHER, queue_uuid: SALES }),
    decideContactCentreAccess(null, ask('monitor.listen', { queue_uuid: SALES })),
    decideContactCentreAccess(supervisorOfSales, ask('zzqq.nope')),
  ];
  for (const sample of samples) {
    eq(Object.keys(sample.audit).sort(), [...shape].sort(),
      'AUDIT: every decision, allowed or refused or malformed, carries the same record shape');
    ok(['allowed', 'refused'].includes(sample.audit.outcome),
      'AUDIT: and an outcome that is one of exactly two words');
  }
}
{
  /* A refusal message must never name another tenant's data. */
  const d = decideContactCentreAccess(owner, {
    capability: 'queue.configure',
    company_uuid: OTHER,
    queue_uuid: SALES,
  });
  ok(!new RegExp(OTHER).test(String(d.message)),
    'AUDIT: the sentence shown to a person does not echo the other company\'s identifier');
}

/* ================================================================ */
/* The live platform, as measured. These assert the DEFECT.          */
/* They fail once the gap is closed, which is the point.             */
/* ================================================================ */

eq(LIVE_QUEUE_ROUTES.length, 25,
  'the live /api/call-queue/* surface, as read from callQueueRoute.js on 181 on 20 Sep 2026');

{
  const gap = contactCentreGap();
  eq(gap.enforced, 2,
    'DEFECT: exactly two live queue routes carry an always-enforced guard ' +
    '(agent/duty and agent/duty/list, both RequireWorkdayPermission)');
  eq(gap.reportMode, 2,
    'DEFECT: two more carry a guard in report mode, which refuses nobody (save, remove)');
  eq(gap.authOnly, 21,
    'DEFECT: the remaining twenty-one are AuthMiddleware and nothing else');
  eq(gap.queueScoped, 0,
    'DEFECT: not one live queue route narrows its answer to the contact centre the caller ' +
    'is attached to. There is no queue scope anywhere on the platform.');
  eq(gap.monitorRoleChecked, false,
    'DEFECT: and the monitoring path checks no role at all');
}

ok(unguardedRoutes().length > 0,
  'DEFECT: there are routes with no enforcing guard — this assertion fails when they are fixed');

eq(unscopedRoutes().map((r) => r.path), [
  '/api/call-queue/agent/duty',
  '/api/call-queue/agent/duty/list',
], 'DEFECT: the two properly guarded routes are still not queue-scoped, so a supervisor ' +
   'reaches every agent in the company rather than every agent in their contact centres');

eq(LIVE_MONITOR_PATH.authenticated, true,
  'the monitoring path DOES authenticate — stated, so the finding is not overstated');
eq(LIVE_MONITOR_PATH.tenantChecked, true,
  'and DOES prove the target call is in the caller\'s own tenant, from the channel\'s own ' +
  'X-Domain rather than from anything the browser said');
eq(LIVE_MONITOR_PATH.roleChecked, false,
  'DEFECT: and checks no role, so any signed-in person may listen to, whisper on, barge ' +
  'into or take over any live call in their own company');
eq(LIVE_MONITOR_PATH.queueChecked, false,
  'DEFECT: and no contact centre');

/* Every route maps to a capability the model knows. A route mapped to a
   capability that does not exist would silently never be enforceable. */
for (const route of LIVE_QUEUE_ROUTES) {
  ok(capabilityById(route.capability),
    `${route.path} maps to a capability the model carries (${route.capability})`);
  ok(['auth-only', 'report-mode', 'enforced'].includes(route.guard),
    `${route.path} carries a known guard kind`);
}

/* Every capability corresponds to something that actually exists on this
   platform, so the model does not invent structure — the mirror image of Lane
   G's mistake, which invented an absence. Each exemption below names the live
   thing it stands on, so "it exists elsewhere" cannot become a blanket excuse.

   analytics.export is the interesting one: it has NO live route. It is kept
   because `reports.agents.export` is a real key in campaign-api's live
   WORKDAY_KEYS and WORKDAY_DEFAULTS on 181. That is a capability the platform
   has defined and, as far as this audit could see, wired to nothing — which is
   worth modelling and worth saying, not worth deleting. */
const CAPABILITIES_WITHOUT_A_QUEUE_ROUTE = {
  'monitor.listen': 'socket event "call-monitor" -> NATS callcenter.monitor -> esl-manager',
  'monitor.intervene': 'the same monitoring path, modes *86 / *88 / *89',
  'recordings.team': '/api/media/* — proved server-side authorised by board P0-5',
  'analytics.export': 'campaign-api WORKDAY_KEYS "reports.agents.export" on 181, route not found',
  'queue.timers':
    'campaign-api WORKDAY_DEFAULTS on 181 — "breaks.reasons.manage", "breaks.limits.manage" ' +
    'and "campaign.timers.manage", all ADMIN-only — plus the live campaign-api endpoint ' +
    'queue/agent/duty/idle-settings. It is company-wide, so it is deliberately not one of ' +
    'the per-queue routes.',
};
for (const capability of CONTACT_CENTRE_CAPABILITIES) {
  const onARoute = LIVE_QUEUE_ROUTES.some((r) => r.capability === capability.id);
  const elsewhere = CAPABILITIES_WITHOUT_A_QUEUE_ROUTE[capability.id];
  ok(onARoute || !!elsewhere,
    `${capability.id} corresponds to something that actually exists on the platform`);
  if (!onARoute) {
    ok(elsewhere.length > 0,
      `${capability.id}: the exemption names where it lives (${elsewhere})`);
  }
}
eq(
  Object.keys(CAPABILITIES_WITHOUT_A_QUEUE_ROUTE)
    .filter((id) => LIVE_QUEUE_ROUTES.some((r) => r.capability === id)),
  [],
  'no capability claims an off-route home while also sitting on a queue route — a stale ' +
  'exemption would hide a route being removed',
);

/* ================================================================ */
/* The live permission data, from the fixture                        */
/* ================================================================ */

eq(live.captured_from, 'mycountrymobile_db on 104.194.8.181 (reliablesite)',
  'the fixture names the host it was read from — five tracker rows on this project were ' +
  'evidenced against a retired machine and had to be thrown away');
eq(live.captured_at, '2026-09-20', 'and the date');

eq(live.supervisor_rows, 0,
  'LIVE: there is still no SUPERVISOR row in `roles` (Lane G\'s row is written, not applied)');
eq(live.agent_rows_POSCTRL, 1,
  'positive control: the same query finds AGENT, so the zero above discriminates');
eq(live.zzqq_rows_NEGCTRL, 0,
  'negative control: an invented role name also returns zero');

{
  const roles = Object.keys(live.roles_monitoring).sort();
  eq(roles, ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN'],
    'LIVE: four predefined roles carry a monitoring subtree');
  const asJson = roles.map((r) => JSON.stringify(live.roles_monitoring[r]));
  ok(new Set(asJson).size === 1,
    'DEFECT: all four monitoring subtrees are identical — an AGENT is granted barge, ' +
    'hangup and listen over ALL_CALLS exactly as the account owner is');
  for (const role of roles) {
    eq(live.roles_monitoring[role].action.barge, true,
      `DEFECT: ${role} is granted barge in the live data`);
    eq(live.roles_monitoring[role].access.ALL_CALLS, true,
      `DEFECT: ${role} is granted ALL_CALLS in the live data`);
  }
  eq(live.roles_monitoring.AGENT.action.hangup, true,
    'DEFECT: an agent is granted the power to end anybody\'s call');
}

{
  eq(live.roles_monitoring_features_present, 0,
    'DEFECT: not one `roles` row carries the `monitoring_features` module the screens read');
  eq(MONITORING_KEY_SPLIT.rolesModule, 'monitoring', 'the roles rows call it `monitoring`');
  eq(MONITORING_KEY_SPLIT.planModule, 'monitoring_features',
    'the plan and custom-role trees call it `monitoring_features`');
  eq(MONITORING_KEY_SPLIT.frontendReads, 'plan_features.monitoring_features.action',
    'and the screens read the second name — so a company falling back to the `roles` row ' +
    'sees no monitoring buttons at all, including the account owner');
  ok(Object.keys(live.role_features_monitoring_features).length >= 3,
    'positive control: `monitoring_features` IS present in role_features, so the zero above ' +
    'is a real absence and not a broken query');
}

{
  eq(live.whisper_spelling.roles_wishper, 4,
    'DEFECT: all four `roles` rows spell it `wishper`');
  eq(live.whisper_spelling.roles_whisper, 0,
    'and none of them spells it `whisper`, which is what the screens read');
  eq(live.whisper_spelling.role_features_whisper, 24,
    'positive control: role_features spells it correctly 24 times, so the query works');
  eq(live.whisper_spelling.role_features_wishper, 0, 'and never misspells it');
  eq(MONITORING_KEY_SPLIT.rolesWhisperSpelling, 'wishper',
    'the model records the misspelling rather than quietly correcting it');
}

eq(live.custom_roles_with_agent_workday, 12,
  'LIVE: twelve custom roles carry an explicit agent_workday box');
ok(live.custom_roles_rows >= live.custom_roles_with_agent_workday,
  'sanity: not more boxes than rows');

/* ================================================================ */
/* The tree paths, and the wrapper trap                              */
/* ================================================================ */

eq(CONTACT_CENTRE_TREE_MODULE, 'contact_centre', 'the module these keys would live under');
eq(contactCentreTreePath('monitor.listen'), 'contact_centre.action.monitor_listen',
  'a capability id\'s own dots become underscores, because the tree reader splits on dots — ' +
  'leaving them in produces a lookup that returns NULL for every role and reads as a clean ' +
  '"nobody has it"');
eq(contactCentreJsonPath('monitor.listen'),
  '$.plan_features.contact_centre.action.monitor_listen',
  'and a SQL query must supply the plan_features wrapper the code strips for itself');
for (const id of CONTACT_CENTRE_CAPABILITY_IDS) {
  ok(!contactCentreTreePath(id).split('.').slice(2).join('.').includes('.'),
    `${id}: its tree path has no leftover dots past contact_centre.action`);
}

console.log(`contact-centre authorisation: ${checks} assertions passed.`);
