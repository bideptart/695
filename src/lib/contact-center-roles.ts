/* The contact-centre authorisation model: who may do what, to which queue.
 *
 * WHY THIS FILE EXISTS, AND WHY IT IS NOT A SECOND QUEUE SYSTEM
 * ------------------------------------------------------------
 * Lane G concluded this platform has no contact-centre structure. It searched
 * for a MySQL table named `call_queues` and a static `callcenter.conf.xml`,
 * found neither, and read the two absences as proof. **That conclusion was
 * wrong and is corrected on the board.** The structure was never stored the way
 * the search assumed: the queues live in MongoDB and in campaign-api, and the
 * FreeSWITCH configuration is generated from a template, which is exactly why
 * no static file exists.
 *
 * Re-verified here, first-hand, on 104.194.8.181 (hostname `reliablesite`),
 * 20 September 2026, running `default-api/dist/app.js` as pid 3205044 started
 * 07:46:18 UTC:
 *
 *   dist/models/QueueModel.js, QueueAgentModel.js, QueueMemberModel.js,
 *   QueueTierModel.js, QueueAlertEventModel.js  -- all present
 *   dist/services/QueueMembershipService.js      -- present
 *   dist/routers/callQueueRoute.js               -- 25 live routes
 *   negative control dist/models/ZzqqNotAModel.js -- absent
 *
 * So this file ADDS NOTHING to that structure. It is the authorisation layer
 * over what is already there, and every rule below cites the live file it was
 * read from.
 *
 * WHAT THE LIVE SYSTEM ACTUALLY ENFORCES TODAY
 * -------------------------------------------
 * Read from `dist/routers/callQueueRoute.js` (mtime 2026-09-19 13:50:19, older
 * than the process, so this is the running content). The commented-out block at
 * the top of that file is the PREVIOUS generation of the same routes and is
 * excluded -- counting it would produce a `/monitoring` route that does not
 * exist. Of the 25 live `/api/call-queue/*` routes:
 *
 *   2   carry an always-enforced guard   (RequireWorkdayPermission)
 *   2   carry a guard in `{ mode: "report" }`, which refuses nobody
 *   21  carry AuthMiddleware and nothing else
 *   0   narrow their answer to the contact centre the caller is attached to
 *
 * The controller behind them, `controllers/CallQueue/CallQueueControllerNew.js`,
 * is a pass-through to campaign-api: it forwards `request.auth` as identity
 * headers and makes no decision of its own. This was checked rather than
 * assumed, because Lane G nearly mis-reported a people route for the same
 * reason and was saved by reading the handler.
 *
 * So the answer to "are Contact Center Admin and Supervisor permissions
 * correctly attached to queue membership, monitoring, analytics, recordings,
 * agent availability, configuration and scope?" is: **only agent availability
 * is attached at all, and even that is not scoped to a queue.**
 *
 * THE THREE THINGS THIS FILE KEEPS APART
 * --------------------------------------
 * A default, a lock and a required value are three separate instructions
 * (board R-2). This file is only the first kind of thing:
 *
 *   - a CEILING: the widest set of actions a kind of person may ever hold.
 *   - NOT a default: it never says what a new contact centre starts with.
 *   - NOT a lock: withholding an action refuses it. It freezes no value and
 *     makes no screen read-only.
 *   - NOT a required value: nothing here writes a setting.
 *
 * Two of the capabilities below are GRANTABLE — the reference product ships
 * them switched off for a supervisor and lets an Office or Company Admin turn
 * them on per contact centre. A grantable capability is a default plus a
 * per-queue override, and is modelled as exactly that. It is still not a lock.
 *
 * PRECEDENCE IS PER FEATURE (board R-2b)
 * --------------------------------------
 * No global rule is encoded. `CONTACT_CENTRE_CAPABILITIES[].precedence` states,
 * per capability, where the answer comes from and whether that was verified
 * against the reference product's documentation or inferred. Read that column
 * before assuming any capability behaves like its neighbour.
 *
 * Pure: no React, no network, no database.
 */

import type { SystemRole } from './role-model';
import { isSystemRole } from './role-model';

/* ------------------------------------------------------------------------ */
/* How a claim in this file is labelled                                      */
/* ------------------------------------------------------------------------ */

/**
 * Every rule carries one of these. The project's named failure mode is an
 * assumption presented as a finding, so the label is part of the data rather
 * than a note in a document nobody opens next to the code.
 */
export type ClaimBasis =
  /** Read from the reference product's own documentation. `source` names it. */
  | 'verified-reference'
  /** Follows from something verified, but the documentation does not say it. */
  | 'reasonable-inference'
  /** This platform's own choice, made because the two products differ. */
  | 'unified-decision'
  /** Stated so it is not silently decided. Nobody has answered it. */
  | 'unresolved';

export interface Claim {
  basis: ClaimBasis;
  /** Where it came from: a URL and access date, or a file and line on 181. */
  source: string;
}

/**
 * THE SOURCES.
 *
 * **A limitation stated up front, because it changes how much these are worth.**
 * the reference help centre refused every direct fetch from this host — HTTP 403 to
 * both the fetch tool and curl with a browser user-agent, on 20 September 2026.
 * The reference platform's wording below therefore comes from **search-engine extracts of
 * those pages**, not from opening them. That is weaker than reading the page,
 * and it is labelled `verified-reference` only where two independent extracts
 * agreed. Anyone who can open these pages should re-check them and correct this
 * file where it is wrong.
 */
export const REFERENCE_SOURCES = {
  adminPermissions: 'reference help centre docs/admin-permissions (accessed 2026-09-20, via search extract; direct fetch 403)',
  adminTypes: 'reference help centre docs/admin-types (accessed 2026-09-20, via search extract; direct fetch 403)',
  supervisor: 'reference help centre docs/working-as-a-contact-center-supervisor (accessed 2026-09-20, via search extract; direct fetch 403)',
  manageContactCentre: 'reference help centre docs/manage-a-contact-center (accessed 2026-09-20, via search extract; direct fetch 403)',
  realTime: 'reference help centre docs/real-time-contact-center-management (accessed 2026-09-20, via search extract; direct fetch 403)',
  agentState: 'reference help centre docs/agent-state-behavior-change (accessed 2026-09-20, via search extract; direct fetch 403)',
  departmentsVsCc: 'reference help centre docs/differences-between-departments-contact-centers (accessed 2026-09-20, via search extract; direct fetch 403)',
} as const;

/* ------------------------------------------------------------------------ */
/* The roles                                                                 */
/* ------------------------------------------------------------------------ */

/**
 * The two contact-centre roles, as role-name strings.
 *
 * `SUPERVISOR` is Lane G's proposed row, kept under its existing name so the
 * eight live files that already handle the string keep working. It IS the reference platform's
 * Contact Center Supervisor; Lane G scoped it to departments only because it
 * believed queues did not exist.
 *
 * `CONTACT-CENTER-ADMIN` is new. The hyphenated, upper-case shape matches
 * `SUB-ADMIN` in `helpers/roleGuard.js` on 181, which is the only precedent for
 * a two-word system role on this platform.
 */
export const CONTACT_CENTRE_ROLES = ['CONTACT-CENTER-ADMIN', 'SUPERVISOR'] as const;

export type ContactCentreRole = (typeof CONTACT_CENTRE_ROLES)[number];

/** Every role that may appear in a contact-centre decision: the five system
    roles Lane G models, plus the new contact-centre admin. */
export type AuthzRole = SystemRole | 'CONTACT-CENTER-ADMIN';

export const AUTHZ_ROLES: AuthzRole[] = [
  'ADMIN',
  'MANAGER',
  'SUB-ADMIN',
  'CONTACT-CENTER-ADMIN',
  'SUPERVISOR',
  'AGENT',
];

export const isAuthzRole = (value: unknown): value is AuthzRole => {
  const key = normaliseRole(value);
  return key === 'CONTACT-CENTER-ADMIN' || isSystemRole(key);
};

/** Upper-cased and underscore-normalised, matching `workdayColumnForRole` in
    campaign-api, which does `.trim().toUpperCase().replace(/_/g, "-")`. */
export const normaliseRole = (value: unknown): string =>
  String(value ?? '').trim().toUpperCase().replace(/_/g, '-');

/**
 * HOW MANY ROLE ROWS THIS LANE PROPOSES: **two**, taking the platform from
 * four to six, and NEITHER is worth creating on its own.
 *
 *   Reference concept          This platform                   Row?
 *   ------------------------   -----------------------------   ----
 *   Company Admin              ADMIN                           exists
 *   Regional Admin             MANAGER + several location uuids exists (Lane G)
 *   Office Admin               MANAGER, one location            exists
 *   Department Admin           SUB-ADMIN (ring groups)          exists
 *   Contact Center Admin       CONTACT-CENTER-ADMIN             **NEW**
 *   Contact Center Supervisor  SUPERVISOR (call queues)         **NEW** (Lane G)
 *   Standard User              AGENT                            exists
 *
 * **Why two and not one.** The two structures are separate in this platform's
 * own data: ring groups live in each tenant's MySQL database and are reached
 * through tenant-api `department/listing`; call queues live in MongoDB and are
 * reached through campaign-api `queue/*`. `helpers/adminScope.js` on 181 scopes
 * SUB-ADMIN to the first and has **no concept of the second at all** — `queue`,
 * `QUEUE` and `Queue` each appear 0 times in that file, against positive
 * controls `group_uuids` 17, `location_uuids` 19, `department` 2, `ring_group`
 * 1, and a negative control of 0. Collapsing contact-centre administration into
 * SUB-ADMIN would therefore hand every department admin every contact centre,
 * which is the opposite of the reference product's per-contact-centre
 * assignment.
 *
 * **Why neither row is worth creating alone, stated because Lane G's own
 * warning applies here in reverse.** A role row with nothing to scope it to
 * reaches everything or nothing. `admin_scope` has no `queue_uuids`, so
 * CONTACT-CENTER-ADMIN created today would be a company-wide contact-centre
 * administrator — wider than SUB-ADMIN, which is not what it is for. The two
 * rows and `CONTACT_CENTRE_SCOPE_SHAPE` below are one change, not three.
 *
 * **The unresolved question, recorded rather than decided.** The reference platform's own
 * admin-permissions page appears to say a Contact Center Admin "is also
 * referred to as Department Administrator", while its departments-vs-contact-
 * centres page and its manage-a-contact-centre page treat them as separate
 * things with separate assignment screens. The direct fetch was refused, so
 * this could not be read in context. Board R-3 says two roles; the extracts
 * disagree with themselves. **This file models two and says so.**
 */
export const PROPOSED_ROLE_ROWS = 2;

/* ------------------------------------------------------------------------ */
/* The capabilities                                                          */
/* ------------------------------------------------------------------------ */

/**
 * `default` is what the role holds when nobody has said otherwise.
 * `grantable` means an Office or Company Admin may switch it on for a role that
 * does not hold it by default — a DEFAULT plus an OVERRIDE, never a lock.
 *
 * A role absent from `holders` and not `grantable` can never hold the
 * capability, whatever a tree says.
 */
export interface ContactCentreCapability {
  id: string;
  /** What it protects, in the words a person would use. */
  title: string;
  /** Roles that hold it with no configuration. */
  holders: AuthzRole[];
  /** Roles an admin may switch it on for. Empty means the default is final. */
  grantable: AuthzRole[];
  /** Is the answer narrowed to the queues the caller is attached to? */
  queueScoped: boolean;
  /** Where the precedence answer comes from, per feature. Board R-2b. */
  precedence: string;
  claim: Claim;
  /** What the live platform does about this today, read on 181. */
  liveState: string;
}

export const CONTACT_CENTRE_CAPABILITIES: ContactCentreCapability[] = [
  {
    id: 'queue.configure',
    title: 'Creating, changing and deleting a contact centre',
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN'],
    grantable: [],
    queueScoped: true,
    precedence:
      'The queue record itself. A contact-centre admin reaches only the queues they are ' +
      'attached to; a company or office admin reaches every queue inside their own scope. ' +
      'No user-level override exists for this and none is proposed.',
    claim: {
      basis: 'verified-reference',
      source: REFERENCE_SOURCES.manageContactCentre,
    },
    liveState:
      'POST /api/call-queue/save and DELETE /api/call-queue/remove carry ' +
      'RequirePermission(..., { mode: "report" }) on 181. Report mode refuses nobody, so ' +
      'any signed-in person may create, rename or delete their company\'s contact centres.',
  },
  {
    id: 'queue.membership',
    title: 'Who is an agent in this contact centre',
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN'],
    grantable: [],
    queueScoped: true,
    precedence:
      'The queue record. Membership is part of the queue document, so it inherits ' +
      'queue.configure exactly — splitting them would let somebody edit the member list ' +
      'of a queue they may not open.',
    claim: {
      basis: 'reasonable-inference',
      source:
        'The reference platform documents assigning agents and supervisors per contact centre ' +
        `(${REFERENCE_SOURCES.manageContactCentre}); it does not state a separate permission ` +
        'for membership alone. Inferred, not read.',
    },
    liveState:
      'Membership is the `members` array inside the queue document, written through the ' +
      'same POST /api/call-queue/save. It therefore carries the same report-mode guard. ' +
      'QueueMembershipService.js is a person-lifecycle hook (suspend / restore / remove), ' +
      'not an administrator-facing membership API, and is not the gap.',
  },
  {
    id: 'monitor.listen',
    title: 'Listening to a live call',
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN', 'SUPERVISOR'],
    grantable: [],
    queueScoped: true,
    precedence:
      'The live call\'s own queue, resolved at request time — not a stored setting. The ' +
      'caller must be attached to the queue the call is in. The reference platform: "You must be a ' +
      'Contact Center Admin or Supervisor of the specific contact center in order to see ' +
      'its calls under Live Calls and Hold Queue."',
    claim: { basis: 'verified-reference', source: REFERENCE_SOURCES.realTime },
    liveState:
      'NOT ENFORCED ANYWHERE ON THE SERVER. The browser emits socket event "call-monitor"; ' +
      'socket-api authenticates the caller and takes domain and extension from the verified ' +
      'token, then forwards to esl-manager over NATS `callcenter.monitor`. esl-manager ' +
      'proves the target channel is in the caller\'s tenant and refuses a mismatch. Neither ' +
      'service checks a role, a permission or a queue.',
  },
  {
    id: 'monitor.intervene',
    title: 'Whispering, barging into, taking over or ending a live call',
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN', 'SUPERVISOR'],
    grantable: [],
    queueScoped: true,
    precedence:
      'Same as monitor.listen: the call\'s queue at request time. Kept as its own ' +
      'capability because intervening changes the customer\'s call and listening does not, ' +
      'so a company may reasonably grant one and withhold the other.',
    claim: { basis: 'verified-reference', source: REFERENCE_SOURCES.supervisor },
    liveState: 'Identical to monitor.listen: no role check exists on the path.',
  },
  {
    id: 'agent.availability',
    title: "Changing another agent's availability or duty",
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN'],
    grantable: ['SUPERVISOR'],
    queueScoped: true,
    precedence:
      'A per-contact-centre setting, overriding the role default. The reference platform ships this ON ' +
      'for Contact Center Admins and OFF for Contact Center Supervisors, and lets an ' +
      'Office or Company Admin turn it on per contact centre ("Allow contact centre ' +
      'supervisor to change agent global status"). **This is the clearest case on this ' +
      'list that precedence is per feature**: for this one capability a per-queue setting ' +
      'outranks the role default, which is not true of monitor.listen next to it.',
    claim: { basis: 'verified-reference', source: REFERENCE_SOURCES.agentState },
    liveState:
      'PARTLY ENFORCED, AND WIDER THAN THE DEFAULT SHOULD BE. POST /api/call-queue/agent/duty ' +
      'carries RequireWorkdayPermission("duty.own", { othersKey: "duty.others" }) — always ' +
      'enforced, no report mode, resolves the caller\'s real system role, and campaign-api ' +
      'decides again so the tree can narrow but never widen. That guard is the model the ' +
      'rest of this surface should copy. TWO GAPS: (1) campaign-api\'s workdayColumnForRole ' +
      'collapses MANAGER, SUB-ADMIN and SUPERVISOR into one "SUPERVISOR" column, and ' +
      'WORKDAY_DEFAULTS gives that column "duty.others": true — so a supervisor holds by ' +
      'default what the reference product withholds by default. (2) the guard has no queue ' +
      'scope, so it is company-wide: a supervisor may change the duty of a colleague in a ' +
      'contact centre they have nothing to do with. Separately, POST /api/call-queue/agent/status ' +
      'sets queue status with AuthMiddleware only and no guard at all.',
  },
  {
    id: 'analytics.team',
    title: "Seeing how the contact centre and its agents are doing",
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN', 'SUPERVISOR'],
    grantable: [],
    queueScoped: true,
    precedence:
      'The queues the caller is attached to, narrowed at read time. An agent sees their ' +
      'own day and no further, which is what campaign-api\'s comment on ' +
      '"reports.agents.view" already says: "AGENT: true here means their own day; the ' +
      'report route scopes it."',
    claim: { basis: 'verified-reference', source: REFERENCE_SOURCES.supervisor },
    liveState:
      'SPLIT, AND THE SPLIT IS THE DEFECT. POST /api/call-queue/agent/duty/list carries ' +
      'RequireWorkdayPermission("reports.agents.view"). The four ' +
      'POST /api/call-queue/agent-day/* routes — summary, intervals, breaks, preview — carry ' +
      'AuthMiddleware and nothing else, and they read the same duty history. So the one ' +
      'guarded listing has four unguarded neighbours over the same data.',
  },
  {
    id: 'analytics.export',
    title: 'Exporting agent figures out of the platform',
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN'],
    grantable: ['SUPERVISOR'],
    queueScoped: true,
    precedence:
      'Role default, overridable per contact centre. Kept apart from analytics.team ' +
      'because an export leaves the platform and a screen does not.',
    claim: {
      basis: 'reasonable-inference',
      source:
        'campaign-api WORKDAY_DEFAULTS already separates "reports.agents.view" from ' +
        '"reports.agents.export" on 181. The reference platform\'s documentation was not read on this ' +
        'point; the separation is this platform\'s and is kept.',
    },
    liveState:
      '"reports.agents.export" exists in WORKDAY_KEYS and WORKDAY_DEFAULTS on 181 and is ' +
      'granted to the SUPERVISOR column. No route was found carrying it — so the key is ' +
      'defined and, as far as this audit could see, unused. Stated as unproven rather than ' +
      'as absent: the search was for the key string in dist, not an exhaustive route walk.',
  },
  {
    id: 'recordings.team',
    title: "Playing back the contact centre's call recordings",
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN', 'SUPERVISOR'],
    grantable: [],
    queueScoped: true,
    precedence:
      'The recording\'s own call, and through it the queue that call was in. A recording ' +
      'is the most sensitive thing on this list and is the one capability where a wrong ' +
      'answer is a data-protection incident rather than a nuisance.',
    claim: { basis: 'verified-reference', source: REFERENCE_SOURCES.supervisor },
    liveState:
      'TENANT-SAFE, QUEUE-UNSCOPED. Board P0-5 proved server-side authorisation holds at ' +
      'default-api with real tokens: minted-token attack 403 with a permission key, control ' +
      '302, cross-tenant 403, no token 401. What P0-5 did not test, because it was not its ' +
      'question, is whether a supervisor of one contact centre can play back a recording ' +
      'from another contact centre in the same company. Nothing in the queue-scope evidence ' +
      'suggests they cannot. **Unproven either way by this lane — no attack was fired.**',
  },
  {
    id: 'workforce.decide',
    title: 'Approving or refusing an agent\'s time off, and publishing a schedule',
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN'],
    grantable: ['SUPERVISOR'],
    queueScoped: true,
    precedence:
      'Role default, overridable per contact centre, mirroring agent.availability — both ' +
      'decide what an agent\'s day looks like.',
    claim: {
      basis: 'reasonable-inference',
      source:
        'The reference platform sells workforce management as a separate product with its own roles ' +
        `(${REFERENCE_SOURCES.adminPermissions} references WFM roles). Those were not read. ` +
        'This capability is modelled from the routes this platform already ships.',
    },
    liveState:
      'NOT ENFORCED. All seven POST /api/call-queue/workforce/* routes carry AuthMiddleware ' +
      'and nothing else — including /workforce/timeoff/decide, which approves or refuses ' +
      'somebody else\'s leave, and /workforce/schedule/publish.',
  },
  {
    id: 'queue.timers',
    title: 'Changing the timers, break reasons and limits everyone works to',
    holders: ['ADMIN'],
    grantable: [],
    queueScoped: false,
    precedence:
      'Company-wide, and deliberately not queue-scoped: a break reason list that differed ' +
      'per contact centre would make the agent reports incomparable. This is the one ' +
      'capability on this list where the company level wins outright, which is why the ' +
      'per-feature rule matters.',
    claim: {
      basis: 'unified-decision',
      source:
        'campaign-api WORKDAY_DEFAULTS on 181 already gives "breaks.reasons.manage", ' +
        '"breaks.limits.manage" and "campaign.timers.manage" to ADMIN only, withholding ' +
        'them from the SUPERVISOR column. That decision is read off the running code and ' +
        'kept, not re-made here.',
    },
    liveState:
      'ENFORCED where a route carries the key. This is the part of the contact-centre ' +
      'surface that is already right, and it is why RequireWorkdayPermission is the pattern ' +
      'to extend rather than replace.',
  },
];

const CAPABILITY_BY_ID = new Map(CONTACT_CENTRE_CAPABILITIES.map((c) => [c.id, c]));

export const capabilityById = (id: string): ContactCentreCapability | undefined =>
  CAPABILITY_BY_ID.get(id);

export const CONTACT_CENTRE_CAPABILITY_IDS = CONTACT_CENTRE_CAPABILITIES.map((c) => c.id);

/* ------------------------------------------------------------------------ */
/* The decision                                                              */
/* ------------------------------------------------------------------------ */

/** A queue the caller is attached to, and in what part. */
export interface QueueAttachment {
  queue_uuid: string;
  /** `admin` and `supervisor` are attachments; `agent` is membership. */
  as: 'admin' | 'supervisor' | 'agent';
}

/**
 * What the caller is, where they sit, and which queues they touch.
 *
 * `location_uuids` and `group_uuids` mirror `normaliseAdminScope` in
 * `helpers/adminScope.js` on 181 exactly, so this shape can be merged into that
 * one rather than living beside it. `queue_uuids` is the addition, and it is
 * the whole of the data-model change this lane proposes.
 */
export interface ContactCentreScope {
  role: AuthzRole;
  company_uuid: string;
  /** MANAGER's reach. Empty means "their own site only", as adminScope reads it. */
  location_uuids?: string[];
  /** SUB-ADMIN's reach: ring groups / departments. Not contact centres. */
  group_uuids?: string[];
  /** The contact centres this person administers, supervises or works in. */
  queues?: QueueAttachment[];
}

/** What is being asked about. `queue_uuid` is absent for a company-wide ask. */
export interface ContactCentreRequest {
  capability: string;
  company_uuid: string;
  queue_uuid?: string;
  /** The person being acted on, for capabilities that name one. */
  target_user_uuid?: string;
  /** The caller, so "myself" can be separated from "somebody else". */
  self_user_uuid?: string;
}

/**
 * The per-queue overrides an Office or Company Admin has turned on, keyed by
 * queue uuid then capability id. Only `grantable` capabilities may appear; a
 * grant for anything else is ignored rather than honoured, so a bad row in the
 * database cannot widen the model.
 *
 * This is a DEFAULT being overridden. It is not a lock and it asserts no value.
 */
export type QueueGrants = Record<string, Record<string, boolean>>;

export type RefusalReason =
  | 'unknown-capability'
  | 'unknown-role'
  | 'wrong-company'
  | 'not-attached-to-queue'
  | 'queue-not-named'
  | 'role-may-not';

export interface Decision {
  ok: boolean;
  reason?: RefusalReason;
  /** A sentence a person can act on. Never names another tenant's data. */
  message?: string;
  /** What the audit trail records, whether the answer was yes or no. */
  audit: {
    capability: string;
    role: string;
    company_uuid: string;
    queue_uuid: string;
    outcome: 'allowed' | 'refused';
    reason: string;
  };
}

/* Every field is read defensively. A decision function that throws on a
   malformed request fails OPEN wherever the caller has a try/catch that logs
   and continues, which is the failure mode this whole file exists to prevent.
   The test suite passes `undefined` deliberately for exactly this reason. */
const auditOf = (
  request: ContactCentreRequest | null | undefined,
  role: string,
  outcome: 'allowed' | 'refused',
  reason: string,
) => ({
  capability: String(request?.capability ?? ''),
  role,
  company_uuid: String(request?.company_uuid ?? ''),
  queue_uuid: String(request?.queue_uuid ?? ''),
  outcome,
  reason,
});

const refuse = (
  request: ContactCentreRequest | null | undefined,
  role: string,
  reason: RefusalReason,
  message: string,
): Decision => ({
  ok: false,
  reason,
  message,
  audit: auditOf(request, role, 'refused', reason),
});

/**
 * May this person do this, to this contact centre?
 *
 * Deliberately total: every path returns a Decision carrying an audit record,
 * including the refusals. The platform's audit trail records successes only
 * (`AuditTrail.js:49` returns early outside 2xx, and `company_audit_logs` has
 * no outcome column — board, 20 Sep), so a refusal that leaves no trace is the
 * existing defect and is not repeated here.
 *
 * ADMIN is not short-circuited to "yes" the way `modelAllows` short-circuits it
 * in role-model.ts. An account owner still has to be in the right company, and
 * a capability they do not hold — there are none today, but the table may grow
 * — is still refused. A short-circuit would make the wrong-company test pass
 * for the wrong reason.
 */
export const decideContactCentreAccess = (
  scope: ContactCentreScope | null | undefined,
  request: ContactCentreRequest | null | undefined,
  grants: QueueGrants = {},
): Decision => {
  const role = normaliseRole(scope?.role);
  const capability = capabilityById(String(request?.capability ?? ''));

  if (!capability) {
    return refuse(
      request,
      role,
      'unknown-capability',
      'That is not something this platform can decide about.',
    );
  }
  if (!isAuthzRole(role)) {
    return refuse(request, role, 'unknown-role', 'This person has no role this platform knows.');
  }

  /* Tenant first, and before anything that could leak whether a queue exists. */
  const callerCompany = String(scope?.company_uuid ?? '').trim();
  const askedCompany = String(request?.company_uuid ?? '').trim();
  if (!callerCompany || !askedCompany || callerCompany !== askedCompany) {
    return refuse(
      request,
      role,
      'wrong-company',
      'That belongs to another company.',
    );
  }

  /* Does the role hold it at all — by default, or by a grant on this queue? */
  const queueUuid = String(request?.queue_uuid ?? '').trim();
  const byDefault = capability.holders.includes(role as AuthzRole);
  const grantable = capability.grantable.includes(role as AuthzRole);
  const granted =
    grantable && !!queueUuid && grants?.[queueUuid]?.[capability.id] === true;

  if (!byDefault && !granted) {
    return refuse(
      request,
      role,
      'role-may-not',
      grantable
        ? `A ${role.toLowerCase()} may do this only in a contact centre where an administrator has allowed it.`
        : `A ${role.toLowerCase()} may not ${capability.title.toLowerCase()}.`,
    );
  }

  /* Then the queue. A capability that is queue-scoped and names no queue is a
     caller bug, not a permission: refusing it is what stops a company-wide
     answer being returned by omission. */
  if (capability.queueScoped) {
    if (!queueUuid) {
      return refuse(
        request,
        role,
        'queue-not-named',
        'Say which contact centre this is about.',
      );
    }
    if (!reachesQueue(scope, queueUuid)) {
      return refuse(
        request,
        role,
        'not-attached-to-queue',
        'That contact centre is not one of yours.',
      );
    }
  }

  return { ok: true, audit: auditOf(request, role, 'allowed', byDefault ? 'default' : 'granted') };
};

/**
 * Does this scope reach this queue?
 *
 * ADMIN reaches every queue in their own company — `effectiveScope` in
 * `adminScope.js` returns `companyScope()` for ADMIN and ignores any stored
 * key, so a stored queue list must not narrow the owner. MANAGER is treated the
 * same way **within their locations**, and that is a stated gap rather than a
 * rule: a queue does not currently record which location it belongs to, so
 * "the queues in my offices" cannot be computed. Until it can, a MANAGER
 * reaches their company's queues, and `MANAGER_QUEUE_SCOPE_IS_UNRESOLVED`
 * below says so where a reader will see it.
 */
export const reachesQueue = (
  scope: ContactCentreScope | null | undefined,
  queueUuid: string,
): boolean => {
  const role = normaliseRole(scope?.role);
  if (role === 'ADMIN' || role === 'MANAGER') return true;
  const wanted = String(queueUuid ?? '').trim();
  if (!wanted) return false;
  return (scope?.queues ?? []).some((q) => String(q?.queue_uuid ?? '').trim() === wanted);
};

/**
 * **UNRESOLVED, and named here so it is not decided by accident.**
 *
 * A call queue carries no location, and no group either. So neither an office
 * admin's nor a department admin's contact-centre reach can be derived, and
 * this model widens MANAGER **and SUB-ADMIN** to the whole company for queue
 * decisions. That is wider than the reference product, where an Office
 * Admin administers one office.
 *
 * Three ways out, none chosen here: give a queue a `site_uuid`; derive the
 * queue's location from its members' locations; or require a MANAGER to be
 * attached to a queue like a contact-centre admin. The first is a schema
 * change, the second is ambiguous when a queue spans offices, and the third
 * changes what MANAGER means. **This is the owner's, and it is the single
 * biggest open question in this lane.**
 */
export const MANAGER_QUEUE_SCOPE_IS_UNRESOLVED = true;

/* ------------------------------------------------------------------------ */
/* Reading what the live routes get wrong                                    */
/* ------------------------------------------------------------------------ */

/** How a live route is guarded today. */
export type GuardKind =
  /** AuthMiddleware and nothing else: signed in is the whole check. */
  | 'auth-only'
  /** A permission guard in `{ mode: "report" }`: it logs and refuses nobody. */
  | 'report-mode'
  /** An always-enforced guard that decides on the caller's resolved role. */
  | 'enforced';

export interface RouteGuardRow {
  method: string;
  path: string;
  guard: GuardKind;
  /** Which capability above the route belongs to. */
  capability: string;
  /** Is the guard, where one exists, narrowed to a queue? */
  queueScoped: boolean;
}

/**
 * Every live `/api/call-queue/*` route, read from
 * `/var/www/prod/default-api/dist/routers/callQueueRoute.js` on 181 on
 * 20 September 2026. File mtime 2026-09-19 13:50:19; the running process
 * (pid 3205044) started 2026-09-20 07:46:18, so the process is newer and this
 * is the content it loaded.
 *
 * The commented-out block at the top of that file is the previous generation of
 * the same routes and is NOT included — reading it as live would have produced
 * a `/monitoring` route that does not exist.
 */
export const LIVE_QUEUE_ROUTES: RouteGuardRow[] = [
  { method: 'POST',   path: '/api/call-queue/save',                     guard: 'report-mode', capability: 'queue.configure',     queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/list',                     guard: 'auth-only',   capability: 'queue.configure',     queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/info',                     guard: 'auth-only',   capability: 'queue.configure',     queueScoped: false },
  { method: 'DELETE', path: '/api/call-queue/remove',                   guard: 'report-mode', capability: 'queue.configure',     queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/role-based-queue',         guard: 'auth-only',   capability: 'queue.membership',    queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/queue-involvement',        guard: 'auth-only',   capability: 'queue.membership',    queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/callbacks/list',           guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/callbacks/cancel',         guard: 'auth-only',   capability: 'queue.configure',     queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent/status',             guard: 'auth-only',   capability: 'agent.availability',  queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent/duty',               guard: 'enforced',    capability: 'agent.availability',  queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent/duty/list',          guard: 'enforced',    capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent-day/summary',        guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent-day/intervals',      guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent-day/breaks',         guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/agent-day/preview',        guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/schedule/list',  guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/schedule/save',  guard: 'auth-only',   capability: 'workforce.decide',    queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/schedule/publish', guard: 'auth-only', capability: 'workforce.decide',    queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/timeoff/list',   guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/timeoff/request', guard: 'auth-only',  capability: 'agent.availability',  queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/timeoff/decide', guard: 'auth-only',   capability: 'workforce.decide',    queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/workforce/coverage',       guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/notes-disposition/save',   guard: 'auth-only',   capability: 'queue.configure',     queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/notes/list',               guard: 'auth-only',   capability: 'analytics.team',      queueScoped: false },
  { method: 'POST',   path: '/api/call-queue/notes-disposition/summary', guard: 'auth-only',  capability: 'analytics.team',      queueScoped: false },
];

/**
 * The monitoring path, which is not an HTTP route on default-api at all and so
 * is missed by any audit that only reads routers. Recorded separately because
 * "we checked every route" was true and still missed the biggest hole.
 */
export const LIVE_MONITOR_PATH = {
  transport: 'socket.io event "call-monitor" on socket-api, then NATS subject "callcenter.monitor" to esl-manager',
  authenticated: true,
  tenantChecked: true,
  roleChecked: false,
  queueChecked: false,
  evidence:
    'socket-api/dist/src/index.js on 181: ensureVerifiedUser 4, supervisor_extension 5 ' +
    '(positive controls) against SUPERVISOR 0, ADMIN 0, MANAGER 0, AGENT 0, permission 0, ' +
    'RequirePermission 0, and a negative control of 0. esl-manager/lib/index.js: ' +
    'MonitorController.monitorCall proves the target channel\'s X-Domain matches the ' +
    'caller\'s tenant and refuses a mismatch, and checks nothing else.',
} as const;

/** Routes whose guard does not enforce anything. */
export const unguardedRoutes = (): RouteGuardRow[] =>
  LIVE_QUEUE_ROUTES.filter((r) => r.guard !== 'enforced');

/** Routes that enforce something but not the queue the model requires. */
export const unscopedRoutes = (): RouteGuardRow[] =>
  LIVE_QUEUE_ROUTES.filter(
    (r) => r.guard === 'enforced' && !r.queueScoped && capabilityById(r.capability)?.queueScoped,
  );

/**
 * The gap, counted. Returned as data so the report and the tests read the same
 * numbers and cannot drift apart.
 */
export const contactCentreGap = () => {
  const total = LIVE_QUEUE_ROUTES.length;
  const enforced = LIVE_QUEUE_ROUTES.filter((r) => r.guard === 'enforced').length;
  const reportMode = LIVE_QUEUE_ROUTES.filter((r) => r.guard === 'report-mode').length;
  const authOnly = LIVE_QUEUE_ROUTES.filter((r) => r.guard === 'auth-only').length;
  return {
    total,
    enforced,
    reportMode,
    authOnly,
    queueScoped: LIVE_QUEUE_ROUTES.filter((r) => r.queueScoped).length,
    monitorRoleChecked: LIVE_MONITOR_PATH.roleChecked,
  };
};

/* ------------------------------------------------------------------------ */
/* The permission-tree keys these capabilities need                          */
/* ------------------------------------------------------------------------ */

/**
 * Where each capability would sit in a company's role tree.
 *
 * The shape follows `workdayTreePath` in campaign-api, which is already live on
 * 181: `agent_workday.action.<key with dots turned into underscores>`. The tree
 * reader splits on dots, so a key's own dots must not survive into the path —
 * getting that wrong produces a lookup that silently returns NULL for every
 * role, which is the exact trap this project has fallen into repeatedly.
 *
 * **Every query against these paths needs a positive AND a negative control.**
 * Stored trees carry a `plan_features` wrapper, so a raw SQL lookup on
 * `$.contact_centre...` returns NULL for every role and reads as a clean
 * "nobody has it". `extractPlanFeatures` in `helpers/permissionTree.js` unwraps
 * up to three levels, so the code strips what SQL must supply.
 */
export const CONTACT_CENTRE_TREE_MODULE = 'contact_centre';

export const contactCentreTreePath = (capabilityId: string): string =>
  `${CONTACT_CENTRE_TREE_MODULE}.action.${capabilityId.replace(/\./g, '_')}`;

/** The full wrapped path a SQL query must use. The wrapper is the trap. */
export const contactCentreJsonPath = (capabilityId: string): string =>
  `$.plan_features.${contactCentreTreePath(capabilityId)}`;

/* ------------------------------------------------------------------------ */
/* What the live data says, and what the screens read                        */
/* ------------------------------------------------------------------------ */

/**
 * A naming split found while auditing, which is its own defect and is not part
 * of the role model.
 *
 * Measured on `mycountrymobile_db`, 181, 20 Sep 2026, every count with a
 * positive control (`"barge"`) and a negative control (`"zzqq"`):
 *
 *   table          module name             "whisper"   "wishper"
 *   -----------    --------------------    ---------   ---------
 *   roles (4)      `monitoring`                    0           4
 *   role_features  `monitoring_features`          24           0
 *   custom_roles   `monitoring_features`          14           0
 *
 * The screens read `features.plan_features.monitoring_features.action`
 * (`src/pages/monitoring/*`, `src/pages/dashboard/live-dashboard`). So:
 *
 *   1. A company whose tree resolves through `role_features` or `custom_roles`
 *      sees the monitoring buttons.
 *   2. A company that falls back to the `roles` row — Lane G measured 6 of 72 —
 *      has no `monitoring_features` key at all, so `monitoringAccessActions` is
 *      undefined and **every monitoring button is hidden, including from the
 *      account owner**. The capability is not refused; it is invisible.
 *   3. In the `roles` rows, whisper is spelled `wishper`. Even with the module
 *      name fixed, the whisper button would never appear from that source.
 *
 * None of this is a security finding — the server does not consult these keys
 * for monitoring at all, which is the actual finding. It is recorded because a
 * reader who fixes the server gate and not the naming will produce a screen
 * that refuses people it should allow.
 */
export const MONITORING_KEY_SPLIT = {
  rolesModule: 'monitoring',
  planModule: 'monitoring_features',
  frontendReads: 'plan_features.monitoring_features.action',
  rolesWhisperSpelling: 'wishper',
  planWhisperSpelling: 'whisper',
} as const;

/**
 * What the live trees grant for monitoring, per role, read from the `roles`
 * rows on 181. Included because it answers "does the browser gate at least hide
 * this from an agent?" and the answer is no.
 *
 * ADMIN, AGENT, MANAGER and SUB-ADMIN all carry
 * `{ access: { ALL_CALLS: true, CALL_QUEUE: true, DEPARTMENT: true },
 *    action: { barge: true, hangup: true, listen: true, wishper: true } }`
 * — byte-identical across all four rows. An agent is granted barge and hangup
 * over ALL_CALLS by the data, as well as by the absent server check.
 */
export const LIVE_MONITORING_IS_IDENTICAL_FOR_EVERY_ROLE = true;

/* ======================================================================== */
/* LANE R — THE CONNECTION                                                   */
/* ======================================================================== */

/* Lane L above produced the model and the measurement. Everything from here
 * down is the wiring: the scope field the model needs, the guard options that
 * put it on a route, and the one decision that today has no server-side check
 * at all.
 *
 * Nothing below deploys anything. It is the decision half, written so the
 * patch scripts in `backend-patches/contact-center-authz/` and the migration
 * in `backend-patches/role-model/` read the same rules the tests read.
 *
 * THREE CORRECTIONS TO LANE L, EACH RE-MEASURED ON 181 BEFORE IT WAS MADE.
 * Recorded here rather than by editing lane L's text, so the audit trail of
 * what was believed when stays readable.
 */

/**
 * CORRECTION 1 — "no queue scope exists anywhere" is too wide. `queue_uuids`
 * exists; it is on the wrong side of the decision.
 *
 * Lane L's measurement of `helpers/adminScope.js` is exactly right and was
 * reproduced here: `queue` / `QUEUE` / `Queue` / `queue_uuids` each 0, against
 * positive controls `group_uuids` 17, `location_uuids` 19, `department` 2,
 * `ring_group` 1, negative control 0. The same holds in the TypeScript source
 * on 215 (`src/helpers/adminScope.ts`: `queue` 0, `group_uuids` 21,
 * `location_uuids` 15).
 *
 * But widening that to the whole service is wrong. Across
 * `/var/www/prod/default-api/dist` on 181, 20 Sep 2026, ignoring `.bak-*`:
 *
 *   queue_uuids      6 files   <- MORE than either control
 *   group_uuids     10 files   (positive control)
 *   location_uuids   4 files   (positive control)
 *   zzqqnotathing    0 files   (negative control)
 *
 * The six are `services/alerts/QueueAlertService.js`, `queueAlertRules.js`,
 * `models/QueueAlertEventModel.js`, `controllers/Tenant/TenantController.js`,
 * `validators/QueueAlertValidator.js`, `validators/TenantValidator.js`. In
 * every one of them `queue_uuids` is **a list the browser sends**, never a
 * list the server holds about the caller:
 *
 *   QueueAlertValidator.js:40   queue_uuids: joi.array()...default([])
 *   TenantController.js:606     const wanted = new Set(body.queue_uuids ...)
 *
 * So the vocabulary is already there on the REQUEST side and absent on the
 * DECISION side. That is a sharper finding than an absence, and it changes the
 * fix: the field name to use is the one already in the data, and the wiring is
 * an intersection of what the caller asked for with what the caller may reach
 * — never a trust of the body.
 *
 * The clearest case is `TenantController.callQueueSeries` (line 600 onwards):
 *
 *   QueueModel.find({ company_uuid, type: "QUEUE" })     // every queue
 *     .filter(row => !wanted.size || wanted.has(row.uuid))
 *
 * An empty `queue_uuids` means EVERY queue in the company, for any signed-in
 * caller. That is the whole of the analytics scope gap in one expression.
 */
export const QUEUE_UUIDS_EXISTS_AS_A_REQUEST_FIELD = true;

/**
 * CORRECTION 2 — the live contact-centre surface is 32 routes, not 25.
 *
 * Lane L walked `/api/call-queue/*` and found 25. Seven more live routes serve
 * the same six areas from two other routers, and a walk of one prefix cannot
 * see them. Read from `dist/routers/` on 181, 20 Sep 2026, mount prefixes
 * confirmed in `dist/app.js` (`/api/tenant` line 211, `/api/call-queue` 223,
 * `/api/campaign` 225). Every one carries `AuthMiddleware` and nothing else.
 *
 * This is the project's named failure mode caught in its own report: a claim
 * true of one file read as true of everywhere. `unguardedRoutes()` was right
 * about its 25 and wrong about the surface.
 */
export const QUEUE_ROUTES_BEYOND_CALL_QUEUE: RouteGuardRow[] = [
  { method: 'POST', path: '/api/tenant/report/call-queue',        guard: 'auth-only', capability: 'analytics.team',  queueScoped: false },
  { method: 'POST', path: '/api/tenant/report/call-queue/list',   guard: 'auth-only', capability: 'analytics.team',  queueScoped: false },
  { method: 'POST', path: '/api/tenant/report/call-queue/series', guard: 'auth-only', capability: 'analytics.team',  queueScoped: false },
  { method: 'POST', path: '/api/tenant/queue-alerts/rules',       guard: 'auth-only', capability: 'analytics.team',  queueScoped: false },
  { method: 'POST', path: '/api/tenant/queue-alerts/save',        guard: 'auth-only', capability: 'queue.configure', queueScoped: false },
  { method: 'POST', path: '/api/tenant/queue-alerts/history',     guard: 'auth-only', capability: 'analytics.team',  queueScoped: false },
  { method: 'POST', path: '/api/campaign/queue/public-info',      guard: 'auth-only', capability: 'queue.configure', queueScoped: false },
];

/** Every live route in the six areas, both routers. Lane L's `LIVE_QUEUE_ROUTES`
    is left exactly as it was so its 458 assertions keep meaning what they meant. */
export const ALL_QUEUE_ROUTES: RouteGuardRow[] = [
  ...LIVE_QUEUE_ROUTES,
  ...QUEUE_ROUTES_BEYOND_CALL_QUEUE,
];

/** The gap over the whole surface, not just one prefix. */
export const contactCentreGapAll = () => ({
  total: ALL_QUEUE_ROUTES.length,
  enforced: ALL_QUEUE_ROUTES.filter((r) => r.guard === 'enforced').length,
  reportMode: ALL_QUEUE_ROUTES.filter((r) => r.guard === 'report-mode').length,
  authOnly: ALL_QUEUE_ROUTES.filter((r) => r.guard === 'auth-only').length,
  queueScoped: ALL_QUEUE_ROUTES.filter((r) => r.queueScoped).length,
  missedByCallQueueWalk: QUEUE_ROUTES_BEYOND_CALL_QUEUE.length,
});

/**
 * CORRECTION 3 — two of lane L's `liveState` sentences overstate the gap, and
 * an overstated gap is as damaging as a missed one.
 *
 * (a) `workforce.decide` is described as "NOT ENFORCED". True of the gateway;
 *     not true of the service behind it. In the live campaign-api bundle
 *     (`dist/src/index.js`, mtime 2026-09-20 06:40:26),
 *     `WorkforceRepository.saveSchedules`, `publishSchedules` and
 *     `decideTimeOff` each open with
 *
 *         if (isAgentOnly(auth)) throw new HttpException(403, ...)
 *
 *     and `isAgentOnly` is `workdayColumnForRole(auth.role) === "AGENT"`. So an
 *     AGENT is already refused; what is missing is that MANAGER, SUB-ADMIN and
 *     SUPERVISOR all hold it **company-wide**, over every contact centre. The
 *     gap is a scope gap, not an absence.
 *
 * (b) The `duty.others` default is being fixed in the source and has not been
 *     built. `default-api` src on 215 (`src/constants/workdayPermissions.ts`,
 *     mtime 9 Sep 18:37) already carries `isSupervisorRole` and the company
 *     switch `duty_policy.supervisor_may_change_duty`, which ships OFF and
 *     gates a SUPERVISOR's `duty.others` before the tree is read. The deployed
 *     bundle does not: on 181, `constants/workdayPermissions.js` (mtime 9 Sep
 *     14:34) scores `supervisor_may_change_duty` 0 and `isSupervisorRole` 0,
 *     against positive controls `workdayColumnForRole` 4 and `lock_own_status`
 *     1, negative control `zzqq` 0. campaign-api scores 0 for both as well
 *     (controls `workdayColumnForRole` 2, `duty.others` 4, negative 0).
 *
 *     So the supervisor default is **written and undeployed**, not unwritten.
 *     What is still missing either way is that the switch is company-wide and
 *     the reference product's is per contact centre. This lane adds the
 *     per-queue grant on top of it rather than replacing it.
 */
export const WORKFORCE_DECIDE_REFUSES_AGENTS_AT_CAMPAIGN_API = true;
export const SUPERVISOR_DUTY_SWITCH_IS_WRITTEN_BUT_UNDEPLOYED = true;

/* ------------------------------------------------------------------------ */
/* The scope field — the deepest gap, and one change with the two role rows  */
/* ------------------------------------------------------------------------ */

/**
 * `queue` as a fourth scope level, shaped to be MERGED INTO
 * `helpers/adminScope.ts` rather than to live beside it.
 *
 * Every name here is the name that file already uses, so the merge is an
 * addition to three lists and one branch, not a parallel system:
 *
 *   ScopeLevel      "company" | "location" | "group"        + "queue"
 *   AdminScope      { level, location_uuids, group_uuids }  + queue_uuids
 *   SCOPE_LEVELS    [company, location, group]              + queue
 *   effectiveScope  ADMIN/MANAGER/SUB-ADMIN/SUPERVISOR/AGENT
 *                                                        + CONTACT-CENTER-ADMIN
 *
 * `queue_uuids` is deliberately the same spelling the request side already
 * uses (correction 1), so a reader never has to hold two names for one thing.
 *
 * WHY THIS IS ONE CHANGE WITH THE TWO ROLE ROWS, restated where the code is:
 * a `CONTACT-CENTER-ADMIN` row without `queue_uuids` has no level that fits
 * it. `levelFitsRole` in adminScope.ts refuses a group scope on a MANAGER for
 * exactly this reason. Created today, the row would fall through the final
 * branch of `effectiveScope` and reach nobody, or be written a company scope
 * and reach everybody. Neither is a contact-centre administrator.
 */
export const CONTACT_CENTRE_SCOPE_SHAPE = {
  level: 'queue' as const,
  listKey: 'queue_uuids' as const,
  /** The two lists `adminScope.ts` already has, alongside this one. */
  siblingKeys: ['location_uuids', 'group_uuids'] as const,
  /** Roles whose stored scope may be written at this level. */
  writableFor: ['CONTACT-CENTER-ADMIN'] as const,
  /** Roles whose reach at this level is derived, never written by hand. */
  derivedFor: ['SUPERVISOR'] as const,
} as const;

/** A stored `admin_scope` once the queue level exists. Mirrors `AdminScope`. */
export interface QueueAdminScope {
  level: 'company' | 'location' | 'group' | 'queue';
  location_uuids: string[];
  group_uuids: string[];
  queue_uuids: string[];
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A MongoDB ObjectId as a string: exactly 24 hexadecimal characters. */
const OBJECT_ID_LIKE = /^[0-9a-f]{24}$/i;

/**
 * **CORRECTION, 20 September 2026 — the right rule aimed at the wrong shape.**
 *
 * `cleanQueueUuids` was written as a restatement of `cleanUuidList` in
 * `helpers/adminScope.js`, which accepts a dashed UUID and nothing else. That
 * is correct for `location_uuids` and `group_uuids`, which are MySQL `sites`
 * and group uuids. **It is wrong for a contact centre**, and it silently threw
 * away every real queue id.
 *
 * A contact centre is a MongoDB document and its identity is its `_id`:
 *
 *   * `dist/models/QueueModel.js` on 181 declares no `uuid` field at all
 *     (`grep -n uuid` finds only `company_uuid`, `user_uuid`, `site_uuid`,
 *     `campaign_uuid` and three index lines; positive control `extension`
 *     appears 3 times in the same file). So the `row.uuid || row._id` in
 *     `TenantController.callQueueSeries` always falls through to `_id`.
 *   * `dialplan_service.py` on 181 (`/opt/fs-xml-api-1.2.5`, the running
 *     service) sets `sip_h_X-Queue = str(record["_id"])` at lines 6131 and
 *     6316, and `sip_h_X-Queue = route_value` at 5787.
 *   * The running switch agrees: `esl-manager` logged 177 `QUEUE CALL HANGUP
 *     DETECTED ... Queue: 6aacf4017adc6367741233f6` and 34 `QUEUE CALL BRIDGE
 *     DETECTED ... Queue: 6aab941a7adc636774859aa5` lines in 48 hours
 *     (positive control `ESL` 72,703 lines, negative control 0).
 *
 * `6aacf4017adc6367741233f6` is 24 hex characters. `UUID_LIKE.test()` returns
 * false for it. Left as it was, `effectiveQueueScope` would return `[]` for
 * every SUPERVISOR and CONTACT-CENTER-ADMIN, `queueMode: "required"` would
 * refuse the legitimate request as well as the attack, and the guard would
 * look like it worked: **a 403 on the attack and a 403 on the control**. That
 * is the failure this programme has written down six times.
 *
 * Both shapes are accepted because both are reachable: the ObjectId is what
 * the data and the switch carry today, and a dashed uuid is what a queue would
 * carry if one is ever added. Neither is guessed at — anything that is neither
 * is still dropped.
 */
export const QUEUE_ID_LIKE = /^(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Is this a contact-centre id of either shape the platform actually uses? */
export const isQueueIdLike = (value: unknown): boolean =>
  QUEUE_ID_LIKE.test(String(value ?? '').trim());

/** The queue id shapes, as data, so a patch script and the tests read one rule. */
export const QUEUE_ID_SHAPES = {
  objectId: OBJECT_ID_LIKE.source,
  uuid: UUID_LIKE.source,
  /** What the live platform stores and the live switch carries today. */
  liveShape: 'objectId' as const,
  evidence:
    'QueueModel.js declares no uuid field (control: extension 3); ' +
    'dialplan_service.py sets sip_h_X-Queue = str(record["_id"]); ' +
    'esl-manager logged Queue: 6aacf4017adc6367741233f6 (24 hex) 177 times in 48h, ' +
    'control ESL 72,703 lines, negative control 0.',
} as const;

/**
 * `cleanUuidList` from `adminScope.js`, to the letter and UNCHANGED: a dashed
 * uuid or nothing. This is the rule for `location_uuids` and `group_uuids`,
 * and it stays exactly as adminScope has it so the merged file has one rule
 * for those two lists and not two that disagree at the edges.
 */
export const cleanSiblingUuids = (list: unknown): string[] => {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const value = String(item ?? '').trim();
    if (!value || !UUID_LIKE.test(value) || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
};

/** Trim, drop blanks and ids of neither shape, de-duplicate, keep order. */
export const cleanQueueUuids = (list: unknown): string[] => {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const value = String(item ?? '').trim();
    if (!value || !QUEUE_ID_LIKE.test(value) || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
};

/**
 * A stored `admin_scope` -> a scope, or null when there is nothing worth
 * reading. Follows `normaliseAdminScope` exactly, including the rule that the
 * lists the level does not use are DROPPED — so a stale queue list cannot come
 * back when somebody is moved from a contact centre to a location.
 */
export const normaliseQueueScope = (raw: unknown): QueueAdminScope | null => {
  let source: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      source =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
    } catch {
      source = null;
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    source = raw as Record<string, unknown>;
  }
  if (!source) return null;
  const level = String(source.level ?? '').trim().toLowerCase();
  if (!['company', 'location', 'group', 'queue'].includes(level)) return null;
  return {
    level: level as QueueAdminScope['level'],
    /* The two sibling lists keep adminScope's UUID-only rule. Widening those to
       accept an ObjectId would be the same mistake in the other direction:
       `sites.uuid` and the group uuids are MySQL uuids and nothing else. */
    location_uuids: level === 'location' ? cleanSiblingUuids(source.location_uuids) : [],
    group_uuids: level === 'group' ? cleanSiblingUuids(source.group_uuids) : [],
    queue_uuids: level === 'queue' ? cleanQueueUuids(source.queue_uuids) : [],
  };
};

export interface EffectiveQueueScopeInput {
  role: AuthzRole | string | null | undefined;
  /** `users.settings.admin_scope`, normalised; null when nothing is stored. */
  stored: QueueAdminScope | null;
  /** The contact centres this person is recorded as a member of. */
  member_queue_uuids?: string[];
}

export interface EffectiveQueueScope {
  /** `null` means "every queue in their own company" — company-wide reach. */
  queue_uuids: string[] | null;
  source: 'stored' | 'role-default';
  /** Stated so a caller cannot read `null` as "none". */
  companyWide: boolean;
}

/**
 * The contact centres a person actually reaches.
 *
 * The same shape of rule as `effectiveScope`: reach is derived from the role,
 * and a stored scope may narrow it, never widen it.
 *
 *   ADMIN                  every queue in their company. A stored key is
 *                          ignored, because `effectiveScope` returns
 *                          `companyScope()` for ADMIN and ignores the stored
 *                          key — an owner must not be narrowed by a stale row.
 *   MANAGER                every queue in their company, AND THIS IS A STATED
 *                          GAP, not a rule. See MANAGER_QUEUE_SCOPE_IS_UNRESOLVED
 *                          above: a queue carries no location, so "the queues
 *                          in my offices" cannot be computed. Widened to the
 *                          company deliberately and visibly rather than
 *                          guessed narrow and wrong.
 *   SUB-ADMIN              the same, for the same reason and with the same
 *                          gap. A SUB-ADMIN's stored scope is a list of GROUPS
 *                          (`adminScopeLevelFor` in role-model.ts), and a queue
 *                          carries no group any more than it carries a
 *                          location. **This row was missing until 23 September
 *                          2026**, so a SUB-ADMIN fell through to the
 *                          fail-closed default below and reached NO contact
 *                          centre: on 181 they could not edit a queue, and
 *                          could not create one either. SUB-ADMIN is in
 *                          ADMIN_ROLES, the live `workdayColumnForRole` gives
 *                          it the same column as MANAGER, and the users table
 *                          holds 75 of them - so the omission refused a company
 *                          administrator while 4,011 MANAGERs went through.
 *   CONTACT-CENTER-ADMIN   the queues written in their stored scope. Nothing
 *                          stored -> an EMPTY list. Fail closed: a contact
 *                          centre admin with no contact centre administers
 *                          nothing, which is the safe half of the two ways to
 *                          be wrong.
 *   SUPERVISOR             the queues they BELONG to, never a stored key —
 *                          the same rule adminScope.ts already applies to a
 *                          supervisor's group scope. A supervisor's reach is
 *                          not set by hand.
 *   AGENT / unknown        an empty list. Their own day only.
 */
export const effectiveQueueScope = (input: EffectiveQueueScopeInput): EffectiveQueueScope => {
  const role = normaliseRole(input?.role);
  if (role === 'ADMIN' || role === 'MANAGER' || role === 'SUB-ADMIN') {
    return { queue_uuids: null, source: 'role-default', companyWide: true };
  }
  if (role === 'CONTACT-CENTER-ADMIN') {
    const stored = input?.stored;
    if (stored?.level === 'queue') {
      return { queue_uuids: cleanQueueUuids(stored.queue_uuids), source: 'stored', companyWide: false };
    }
    return { queue_uuids: [], source: 'role-default', companyWide: false };
  }
  if (role === 'SUPERVISOR') {
    return {
      queue_uuids: cleanQueueUuids(input?.member_queue_uuids),
      source: 'role-default',
      companyWide: false,
    };
  }
  return { queue_uuids: [], source: 'role-default', companyWide: false };
};

/**
 * An effective queue scope -> the `queues` list `decideContactCentreAccess`
 * reads, so the two halves of this file meet and a caller never builds that
 * list by hand.
 */
export const attachmentsFromScope = (
  role: AuthzRole | string | null | undefined,
  effective: EffectiveQueueScope,
): QueueAttachment[] => {
  const key = normaliseRole(role);
  const as: QueueAttachment['as'] =
    key === 'CONTACT-CENTER-ADMIN' ? 'admin' : key === 'SUPERVISOR' ? 'supervisor' : 'agent';
  return (effective?.queue_uuids ?? []).map((queue_uuid) => ({ queue_uuid, as }));
};

/**
 * **The intersection that fixes `callQueueSeries`, written once.**
 *
 * Given what the caller ASKED for (`body.queue_uuids`, which is a filter and
 * nothing more) and what they MAY reach, return the queues to answer about.
 *
 *   - Company-wide reach, nothing asked for -> null: "every queue", unchanged
 *     behaviour for an owner.
 *   - Company-wide reach, something asked for -> exactly what was asked for.
 *   - Narrow reach, nothing asked for -> their own queues. **Not every queue.**
 *     That one line is the whole of the analytics fix.
 *   - Narrow reach, something asked for -> the intersection. A caller who names
 *     a queue they may not reach has it dropped, not refused: being told a
 *     queue exists is itself a small leak.
 *   - Narrow reach, empty intersection -> an empty array, which every caller
 *     must read as "answer about nothing" and never as "answer about
 *     everything". That distinction is why this returns both `[]` and `null`
 *     and not one of them.
 */
export const queuesToAnswerAbout = (
  asked: unknown,
  effective: EffectiveQueueScope,
): string[] | null => {
  const wanted = cleanQueueUuids(asked);
  if (effective?.companyWide) return wanted.length ? wanted : null;
  const allowed = effective?.queue_uuids ?? [];
  if (!wanted.length) return [...allowed];
  const allow = new Set(allowed);
  return wanted.filter((uuid) => allow.has(uuid));
};

/* ------------------------------------------------------------------------ */
/* Writing: one route, two actions                                           */
/* ------------------------------------------------------------------------ */

/** How a WRITE names its contact centre. */
export type QueueWriteMode =
  /** The body always names the queue being written to. */
  | 'required'
  /** The body names the queue when changing one, and names none when creating one. */
  | 'required-or-create';

export type QueueWriteOutcome =
  /** The body named a queue the caller reaches. */
  | 'named'
  /** The body named none, and this route is allowed to mean "create". */
  | 'creating'
  /** The body named none because the caller is acting on themselves. */
  | 'self-action'
  /** The body named none on a route where that cannot mean anything. */
  | 'queue-not-named'
  /** The body named a queue outside the caller's reach. */
  | 'not-attached-to-queue'
  /** A create, by somebody who only reaches particular contact centres. */
  | 'create-needs-company-wide';

export interface QueueWriteDecision {
  ok: boolean;
  /** The HTTP status the guard should answer with. 200 means "call the handler". */
  status: 200 | 403 | 422;
  outcome: QueueWriteOutcome;
  /** Plain English, for the person who sees the toast. */
  message?: string;
  /** What the handler may touch. `null` is every queue; `[]` is none. */
  scope: string[] | null;
}

/**
 * May this write go ahead, and about which contact centres?
 *
 * **THE DEFECT THIS EXISTS FOR — 23 September 2026.** `POST /api/call-queue/save`
 * is one route doing two jobs: it creates a contact centre and it changes one.
 * It was given `queueMode: "required"`, which answers 422 "Say which contact
 * centre this is about." to any body naming no queue. A creation cannot name
 * one — the queue does not exist until the handler writes it — so **no queue
 * could be created by anybody, including the account owner**, from the moment
 * the guard went on. Editing was unaffected, which is why it read as working.
 * Reproduced against the guard file the live process loaded
 * (`/var/www/prod/default-api/dist/middlewares/WorkdayPermissionGuard.js` on
 * 104.194.8.181): a create-shaped body answered 422 and an edit-shaped body
 * reached the handler, the pair being the point.
 *
 * The refusal itself was right for every OTHER write. "Names nothing" must not
 * silently become "every queue in the company" — that is the leak the whole
 * lane exists to close. So the fix is not to weaken `required`; it is to say
 * out loud which route can legitimately name nothing, and to decide THAT case
 * on its own terms:
 *
 *   * a caller whose reach is company-wide (ADMIN, and MANAGER by the stated
 *     gap above) may create — there is no narrower scope to check against,
 *     because nothing exists yet;
 *   * a caller who reaches only particular contact centres may NOT create a
 *     new one. Creating is a company-level act, and letting it through would
 *     be exactly the "company-wide answer by omission" this guard refuses
 *     everywhere else. A contact-centre admin still changes the queues they
 *     are attached to, which is what their role says.
 *
 * `scope` is what the handler may touch, and `null` is NOT `[]`: null means
 * every queue, `[]` means none. A handler that treats them as the same reopens
 * the gap.
 */
export const decideQueueWrite = (
  asked: unknown,
  effective: EffectiveQueueScope,
  mode: QueueWriteMode,
  options?: { routeNamesAPerson?: boolean; isSelf?: boolean },
): QueueWriteDecision => {
  const named = cleanQueueUuids(Array.isArray(asked) ? asked : asked ? [asked] : []);
  const answerAbout = queuesToAnswerAbout(named, effective);

  if (!named.length) {
    /* Changing your own duty names no contact centre and must not start
       needing one. Both halves are required: a route that configures no
       `target` at all is not a self-action, however it is called. */
    if (options?.routeNamesAPerson && options?.isSelf) {
      return { ok: true, status: 200, outcome: 'self-action', scope: answerAbout };
    }
    if (mode === 'required-or-create') {
      if (!effective?.companyWide) {
        return {
          ok: false,
          status: 403,
          outcome: 'create-needs-company-wide',
          message: 'You can change your own contact centres, but not create a new one.',
          scope: answerAbout,
        };
      }
      return { ok: true, status: 200, outcome: 'creating', scope: answerAbout };
    }
    return {
      ok: false,
      status: 422,
      outcome: 'queue-not-named',
      message: 'Say which contact centre this is about.',
      scope: answerAbout,
    };
  }

  if (!effective?.companyWide && (!answerAbout || !answerAbout.length)) {
    return {
      ok: false,
      status: 403,
      outcome: 'not-attached-to-queue',
      message: 'That contact centre is not one of yours.',
      scope: answerAbout,
    };
  }

  return { ok: true, status: 200, outcome: 'named', scope: answerAbout };
};

/* ------------------------------------------------------------------------ */
/* The guard — extending the one that exists, not writing a second           */
/* ------------------------------------------------------------------------ */

/**
 * `RequireWorkdayPermission` in `middlewares/WorkdayPermissionGuard.js` is the
 * pattern to extend, and the reasons are in its own header: it is ALWAYS
 * enforced with no report mode, it resolves the caller's real system role
 * through `PermissionTreeService` so a custom role reads as its parent, it
 * separates self from others through `target` and `othersKey`, it lets the
 * company's tree NARROW but never widen what campaign-api allows, and it reads
 * the company lock as a SEPARATE instruction from the permission.
 *
 * All this lane adds is a fourth thing to read: the queue.
 *
 *   RequireWorkdayPermission("reports.agents.view", {
 *     queue: (req) => req.body?.queue_uuids,
 *     queueMode: "filter",
 *   })
 *
 * The existing signature is untouched; a route that passes no `queue` behaves
 * exactly as it does today, which is what makes this safe to apply one route
 * at a time instead of in one change to twenty-nine of them.
 */
export interface QueueGuardOptions {
  /** The permission key the route asks about. */
  key: string;
  /** Which body field names the contact centre, as a path a patch can emit. */
  queueFrom?: string;
  /**
   * `required`         the request must name a queue the caller reaches, else 403.
   * `required-or-create` the same, EXCEPT that naming no queue means the
   *                    caller is creating one. See `decideQueueWrite`.
   * `filter`           the request names none, and the ANSWER is narrowed instead
   *                    (`queuesToAnswerAbout`). A list route, not a write.
   * `none`             company-level: the queue is not part of the decision.
   */
  queueMode: QueueWriteMode | 'filter' | 'none';
  /** The key that applies when the request names somebody other than the caller. */
  othersKey?: string;
  /** Which body field names the person being acted on. */
  targetFrom?: string;
}

export interface RouteGuardPlan extends RouteGuardRow {
  /** What this route should carry once connected. */
  plan: QueueGuardOptions;
  /** Why this route gets this key, in one sentence. */
  because: string;
}

/**
 * THE WIRING. One row per live route: what it carries today (lane L's 25 plus
 * this lane's seven), and what it should carry.
 *
 * A route is `queueMode: "filter"` only when it RETURNS a list and cannot name
 * one contact centre; everything that writes, or that reads one queue, is
 * `required`. Getting that backwards turns a refusal into a silent empty
 * answer, so the two are separate words and the tests check both.
 *
 * The four `agent-day` routes are `filter` rather than `required` because they
 * are keyed on a person and a date, not on a queue: the narrowing is "the
 * people in contact centres you reach", which the handler does with the list
 * `queuesToAnswerAbout` returns. Marked so nobody reads `filter` there as a
 * weaker guard — the permission key is still enforced first, and an AGENT is
 * still refused before any narrowing happens.
 */
export const ROUTE_GUARD_PLAN: RouteGuardPlan[] = [
  /* --- configuration: create, change, delete a contact centre ----------- */
  { method: 'POST', path: '/api/call-queue/save', guard: 'report-mode', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.configure', queueFrom: 'body.uuid', queueMode: 'required-or-create' },
    because: 'One route for two actions. Editing names the queue it edits; creating names none, because the queue does not exist yet. `required` refuses a body that names nothing, so on this route alone it refused every creation - see decideQueueWrite.' },
  { method: 'DELETE', path: '/api/call-queue/remove', guard: 'report-mode', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.configure', queueFrom: 'body.uuid', queueMode: 'required' },
    because: 'Deleting a contact centre always names the one it deletes. There is no reading of this route where a queue is absent.' },
  { method: 'POST', path: '/api/call-queue/info', guard: 'auth-only', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.view', queueFrom: 'body.uuid', queueMode: 'required' },
    because: 'Reading one queue\'s configuration. Its own key, because a supervisor may open a contact centre they may not edit.' },
  { method: 'POST', path: '/api/call-queue/list', guard: 'auth-only', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'A list. Narrowing the answer is the fix; refusing it would break every screen for a supervisor who has queues.' },
  { method: 'POST', path: '/api/call-queue/callbacks/cancel', guard: 'auth-only', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.configure', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Cancelling a callback changes what a queue does to a real person who is waiting.' },
  { method: 'POST', path: '/api/call-queue/notes-disposition/save', guard: 'auth-only', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.configure', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Wrap-up codes are queue configuration.' },
  { method: 'POST', path: '/api/tenant/queue-alerts/save', guard: 'auth-only', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.configure', queueFrom: 'body.rules[].queue_uuids', queueMode: 'required' },
    because: 'An alert rule already carries queue_uuids (validator line 40). Every queue in the rule must be one the caller reaches, or the rule is refused whole.' },
  { method: 'POST', path: '/api/campaign/queue/public-info', guard: 'auth-only', capability: 'queue.configure', queueScoped: false,
    plan: { key: 'queue.view', queueFrom: 'body.uuid', queueMode: 'required' },
    because: 'Named "public", reached with AuthMiddleware, and returns a named queue. Whatever it is for, it should answer about a caller\'s own contact centres.' },

  /* --- membership ------------------------------------------------------- */
  { method: 'POST', path: '/api/call-queue/role-based-queue', guard: 'auth-only', capability: 'queue.membership', queueScoped: false,
    plan: { key: 'queue.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'A listing of who is in which queue. Narrowed, not refused.' },
  { method: 'POST', path: '/api/call-queue/queue-involvement', guard: 'auth-only', capability: 'queue.membership', queueScoped: false,
    plan: { key: 'queue.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Same shape: a listing of involvement.' },

  /* --- agent availability ----------------------------------------------- */
  { method: 'POST', path: '/api/call-queue/agent/duty', guard: 'enforced', capability: 'agent.availability', queueScoped: false,
    plan: { key: 'duty.own', othersKey: 'duty.others', targetFrom: 'body.user_uuid', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'The one route already right except for scope. Keeps its keys and its self/others split exactly; gains the queue. Changing your OWN duty names no queue, so the self path is not narrowed.' },
  { method: 'POST', path: '/api/call-queue/agent/status', guard: 'auth-only', capability: 'agent.availability', queueScoped: false,
    plan: { key: 'duty.own', othersKey: 'duty.others', targetFrom: 'body.user_uuid', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Sets an agent\'s queue status and carries no guard at all. It is the duty route\'s twin and should carry the duty route\'s guard.' },
  { method: 'POST', path: '/api/call-queue/workforce/timeoff/request', guard: 'auth-only', capability: 'agent.availability', queueScoped: false,
    plan: { key: 'duty.own', othersKey: 'duty.others', targetFrom: 'body.user_uuid', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Asking for leave for yourself is duty.own; asking for somebody else is duty.others. campaign-api already honours that split (`!isAgentOnly(auth) && body.user_uuid`).' },

  /* --- analytics -------------------------------------------------------- */
  { method: 'POST', path: '/api/call-queue/agent/duty/list', guard: 'enforced', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Already carries the key. Gains the narrowing its four unguarded neighbours also need.' },
  { method: 'POST', path: '/api/call-queue/agent-day/summary', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Reads the same duty history as the guarded listing beside it.' },
  { method: 'POST', path: '/api/call-queue/agent-day/intervals', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Half-hour by half-hour, the same duty history the guarded listing reads. Splitting the key here would let somebody read the intervals of a day they may not read the summary of.' },
  { method: 'POST', path: '/api/call-queue/agent-day/breaks', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'When a named colleague took their breaks and for how long. More personal than the rest of this family, and guarded with it rather than below it.' },
  { method: 'POST', path: '/api/call-queue/agent-day/preview', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Preview and wrap-up time per agent: the same history again, keyed on a person and a date rather than on a queue.' },
  { method: 'POST', path: '/api/call-queue/notes/list', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuid', queueMode: 'filter' },
    because: 'Call notes are what an agent wrote about a customer. Read-scoped with the rest of the reporting.' },
  { method: 'POST', path: '/api/call-queue/notes-disposition/summary', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuid', queueMode: 'filter' },
    because: 'A report over the same notes.' },
  { method: 'POST', path: '/api/call-queue/callbacks/list', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuid', queueMode: 'filter' },
    because: 'Who is waiting for a call back, per queue.' },
  { method: 'POST', path: '/api/call-queue/workforce/schedule/list', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Reading a roster. campaign-api already narrows an AGENT to themselves; this adds the queue for everyone above them.' },
  { method: 'POST', path: '/api/call-queue/workforce/timeoff/list', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Who has asked for leave.' },
  { method: 'POST', path: '/api/call-queue/workforce/coverage', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Coverage against need, per contact centre.' },
  { method: 'POST', path: '/api/tenant/report/call-queue', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'One of the three routes a /api/call-queue walk cannot see.' },
  { method: 'POST', path: '/api/tenant/report/call-queue/list', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Same router, same gap.' },
  { method: 'POST', path: '/api/tenant/report/call-queue/series', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'The clearest case: an empty queue_uuids returns every queue in the company today (TenantController.js:606-614).' },
  { method: 'POST', path: '/api/tenant/queue-alerts/rules', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'Reading the alert rules, which name queues.' },
  { method: 'POST', path: '/api/tenant/queue-alerts/history', guard: 'auth-only', capability: 'analytics.team', queueScoped: false,
    plan: { key: 'reports.agents.view', queueFrom: 'body.queue_uuids', queueMode: 'filter' },
    because: 'What has fired, per queue.' },

  /* --- workforce decisions ---------------------------------------------- */
  { method: 'POST', path: '/api/call-queue/workforce/schedule/save', guard: 'auth-only', capability: 'workforce.decide', queueScoped: false,
    plan: { key: 'workforce.decide', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Writing somebody\'s roster. campaign-api refuses an AGENT already; this decides which contact centre, and for which roles.' },
  { method: 'POST', path: '/api/call-queue/workforce/schedule/publish', guard: 'auth-only', capability: 'workforce.decide', queueScoped: false,
    plan: { key: 'workforce.decide', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Publishing is what makes a roster the thing adherence is measured against.' },
  { method: 'POST', path: '/api/call-queue/workforce/timeoff/decide', guard: 'auth-only', capability: 'workforce.decide', queueScoped: false,
    plan: { key: 'workforce.decide', queueFrom: 'body.queue_uuid', queueMode: 'required' },
    because: 'Approving or refusing another person\'s leave. The single worst route on the unguarded list.' },
];

/** The plan for one route, so a patch script and the tests read one table. */
export const guardPlanFor = (method: string, path: string): RouteGuardPlan | undefined =>
  ROUTE_GUARD_PLAN.find(
    (r) => r.method === String(method ?? '').toUpperCase() && r.path === String(path ?? ''),
  );

/**
 * Is every live route planned for? A plan that silently skips a route is the
 * same failure as a guard that silently passes one, so the tests assert this
 * rather than trusting two lists were kept in step by hand.
 */
export const routesWithoutAPlan = (): RouteGuardRow[] =>
  ALL_QUEUE_ROUTES.filter((r) => !guardPlanFor(r.method, r.path));

/* ------------------------------------------------------------------------ */
/* The permission keys the plan needs                                        */
/* ------------------------------------------------------------------------ */

/**
 * Three new keys, in the shape `constants/workdayPermissions.ts` already uses,
 * so `isWorkdayKey` accepts them and `workdayTreePath` places them without a
 * second convention. The other keys in the plan — `duty.own`, `duty.others`,
 * `reports.agents.view` — already exist and are unchanged.
 *
 * **The key-shape trap, and the `plan_features` wrapper.** A tree lookup for
 * these goes to `agent_workday.action.queue_configure`, NOT
 * `agent_workday.action.queue.configure`: the reader splits on dots, so a
 * key's own dots must become underscores first. Written the other way it
 * returns NULL for every role and reads as a clean "nobody has it". This is
 * the same trap as `account_setting.access`, where the keys are `SITE`, `USER`
 * and `PROFILE` and never `PEOPLE`, and it has caught this project before. A
 * SQL lookup must also supply the `$.plan_features.` prefix that
 * `extractPlanFeatures` strips in code.
 */
export const NEW_WORKDAY_KEYS = ['queue.view', 'queue.configure', 'workforce.decide'] as const;

export type NewWorkdayKey = (typeof NEW_WORKDAY_KEYS)[number];

export const NEW_WORKDAY_SENTENCES: Record<NewWorkdayKey, string> = {
  'queue.view': 'May open a contact centre and see how it is set up',
  'queue.configure': 'May create, change and delete a contact centre',
  'workforce.decide': 'May approve time off and publish a roster',
};

/**
 * The defaults, per the four columns this lane needs.
 *
 * campaign-api has three columns — AGENT, SUPERVISOR, ADMIN — and folds
 * MANAGER, SUB-ADMIN and SUPERVISOR into the middle one. **That fold is the
 * defect**, and it is why `duty.others` reads true for a supervisor.
 * Splitting the column is the fix, and it is a four-column table:
 *
 *   AGENT                  themselves, nothing more.
 *   SUPERVISOR             watches and helps, in their own contact centres.
 *   CONTACT-CENTER-ADMIN   runs their own contact centres.
 *   ADMIN                  MANAGER and SUB-ADMIN read this column for queue
 *                          keys, and ADMIN reads it for everything.
 *
 * `false` here, where the capability above is marked `grantable`, means "off
 * by default, and an Office or Company Admin may switch it on for THIS contact
 * centre" — a default plus an override, never a lock.
 */
export type QueueColumn = 'AGENT' | 'SUPERVISOR' | 'CONTACT-CENTER-ADMIN' | 'ADMIN';

export const QUEUE_COLUMNS: QueueColumn[] = ['AGENT', 'SUPERVISOR', 'CONTACT-CENTER-ADMIN', 'ADMIN'];

/** Which column a role reads. The fold campaign-api does is undone here: a
    SUPERVISOR gets its own column and stops borrowing an admin's. */
export const queueColumnForRole = (role: unknown): QueueColumn => {
  const key = normaliseRole(role);
  if (key === 'ADMIN' || key === 'SUPER-ADMIN' || key === 'MANAGER' || key === 'SUB-ADMIN') return 'ADMIN';
  if (key === 'CONTACT-CENTER-ADMIN') return 'CONTACT-CENTER-ADMIN';
  if (key === 'SUPERVISOR') return 'SUPERVISOR';
  return 'AGENT';
};

export const QUEUE_KEY_DEFAULTS: Record<string, Record<QueueColumn, boolean>> = {
  'queue.view':            { AGENT: false, SUPERVISOR: true,  'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'queue.configure':       { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'workforce.decide':      { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  /* Existing keys, restated at four columns so the split is visible in one
     place. `duty.others` is the row the board item is about: FALSE for a
     supervisor, true for a contact-centre admin, grantable per contact centre.
     campaign-api ships it true for the folded SUPERVISOR column today. */
  'duty.own':              { AGENT: true,  SUPERVISOR: true,  'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'duty.others':           { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'reports.agents.view':   { AGENT: true,  SUPERVISOR: true,  'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'reports.agents.export': { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
};

/** What campaign-api ships today, so "we changed this" is a measured
    difference and not a remembered one. Read from the live bundle. */
export const CAMPAIGN_API_DUTY_OTHERS_SUPERVISOR_TODAY = true;

/* ------------------------------------------------------------------------ */
/* Monitoring — the one with no server-side check at all                     */
/* ------------------------------------------------------------------------ */

/**
 * Listen, whisper, barge, take over, hang up.
 *
 * Re-measured on 181, 20 Sep 2026, independently of lane L, on
 * `/var/www/prod/socket-api/dist/src/index.js` (mtime 2026-09-15 11:41:53,
 * pm2 id 9, up 5 days):
 *
 *   SUPERVISOR 0   ADMIN 0   MANAGER 0   AGENT 0
 *   permission 0   RequirePermission 0
 *   ensureVerifiedUser 4   call-monitor 3   supervisor_extension 5
 *   callcenter.monitor 2                     (positive controls)
 *   zzqqnotathing 0                          (negative control)
 *
 * (Lane L reported `call-monitor` 2 where this lane reads 3. The difference is
 * `grep -c`, which counts LINES, against `grep -o | wc -l`, which counts
 * OCCURRENCES, in a bundle that is one enormous line. Not a disagreement about
 * the finding; recorded so a third party re-running either does not conclude
 * one of us was wrong.)
 *
 * **HOW IT CONNECTS WITHOUT A SECOND AUTH SYSTEM.** socket-api cannot reach
 * MySQL and has no role tree. It does not need one: it already asks default-api
 * who the caller is. `SocketController.ensureVerifiedUser` POSTs to default-api
 * `socket-verify` and stores `result.user` on `socket.user`, and
 * `AuthController.verifySocketToken` returns `req.auth` verbatim.
 *
 * So the whole connection is: default-api resolves the caller's real system
 * role and queue scope — the work `RequireWorkdayPermission` already does —
 * and returns it on that same reply as a `monitor` block. socket-api reads the
 * block it was handed and refuses. No new endpoint, no new secret, no second
 * decision engine, and the decision is still made where the tree is.
 */
export interface MonitorAuthz {
  /** The caller's RESOLVED system role, not the free-text users.role column. */
  system_role: AuthzRole | string;
  /** null means every queue in their own company. */
  queue_uuids: string[] | null;
  /** Their tenant, as the token proved it. */
  domain: string;
}

export type MonitorMode = 'listen' | 'whisper' | 'barge' | 'takeover' | 'hangup';

export const MONITOR_MODES: MonitorMode[] = ['listen', 'whisper', 'barge', 'takeover', 'hangup'];

/** Listening changes nothing; the other four change a customer's live call.
    Lane L keeps them as two capabilities for exactly that reason. */
export const monitorCapabilityFor = (mode: unknown): 'monitor.listen' | 'monitor.intervene' =>
  String(mode ?? 'listen').trim().toLowerCase() === 'listen' ? 'monitor.listen' : 'monitor.intervene';

export interface MonitorRequest {
  mode: unknown;
  /** The tenant the token proved. Never the one the browser named. */
  domain: string;
  /** The queue the target call is in, when esl-manager can say. */
  target_queue_uuid?: string;
  /** The target channel, for the audit line. */
  target_call_uuid?: string;
}

export interface MonitorDecision {
  ok: boolean;
  status: 200 | 401 | 403;
  /* `queue-unresolved` and `not-a-queue-call` were added by the S-3 correction.
     They are kept as their OWN reasons rather than folded into
     `not-attached-to-queue`, because "we could not tell" and "it is somebody
     else's contact centre" need different answers from whoever reads the log:
     the first is a switch problem to chase, the second is working as designed. */
  reason:
    | 'allowed'
    | 'not-verified'
    | 'wrong-tenant'
    | 'role-may-not'
    | 'not-attached-to-queue'
    | 'queue-unresolved'
    | 'not-a-queue-call';
  message?: string;
  audit: {
    capability: string;
    mode: string;
    role: string;
    domain: string;
    target_call_uuid: string;
    target_queue_uuid: string;
    outcome: 'allowed' | 'refused';
    reason: string;
  };
}

/**
 * May this person do this to this live call?
 *
 * Deliberately total and deliberately fail-CLOSED: every unreadable input ends
 * in a refusal. That is the opposite of `WorkdayPermissionGuard`'s tree-lookup
 * fallback, and the difference is on purpose. That guard falls back to the role
 * string because a database outage must not lock a whole company out of their
 * own shift buttons. Losing the ability to barge for a few minutes costs
 * nobody anything; letting an agent barge into a colleague's call because a
 * lookup failed is the whole of the finding.
 *
 * The queue narrowing is the half that cannot be finished from here, and it is
 * marked rather than faked: esl-manager knows which channel is in which queue
 * and socket-api does not. `target_queue_uuid` is honoured when it is supplied
 * and the caller's reach is narrow; when it is absent the answer is the role
 * decision alone, and `MONITOR_QUEUE_NARROWING_IS_OPEN` below says so. That is
 * the difference between "an agent may not monitor" (closed here) and "a
 * supervisor may monitor only their own contact centre" (not closed here).
 */
export const decideMonitorAccess = (
  authz: MonitorAuthz | null | undefined,
  request: MonitorRequest | null | undefined,
): MonitorDecision => {
  const mode = String(request?.mode ?? 'listen').trim().toLowerCase();
  const capability = monitorCapabilityFor(mode);
  const role = normaliseRole(authz?.system_role);
  const callerDomain = String(authz?.domain ?? '').trim();
  const askedDomain = String(request?.domain ?? '').trim();
  const queueUuid = String(request?.target_queue_uuid ?? '').trim();

  const audit = (outcome: 'allowed' | 'refused', reason: string) => ({
    capability,
    mode,
    role,
    domain: callerDomain,
    target_call_uuid: String(request?.target_call_uuid ?? ''),
    target_queue_uuid: queueUuid,
    outcome,
    reason,
  });

  if (!callerDomain || !isAuthzRole(role)) {
    return {
      ok: false,
      status: 401,
      reason: 'not-verified',
      message: 'Sign in again to monitor calls.',
      audit: audit('refused', 'not-verified'),
    };
  }
  if (!askedDomain || askedDomain !== callerDomain) {
    return {
      ok: false,
      status: 403,
      reason: 'wrong-tenant',
      message: 'That call belongs to another company.',
      audit: audit('refused', 'wrong-tenant'),
    };
  }

  const holders = capabilityById(capability)?.holders ?? [];
  if (!holders.includes(role as AuthzRole)) {
    return {
      ok: false,
      status: 403,
      reason: 'role-may-not',
      message:
        capability === 'monitor.listen'
          ? "Listening to a colleague's call is for supervisors and administrators."
          : "Joining or ending a colleague's call is for supervisors and administrators.",
      audit: audit('refused', 'role-may-not'),
    };
  }

  /* Narrow reach plus a known queue: it must be one of theirs. Narrow reach
     with an UNKNOWN queue passes on the role alone — see the constant below,
     which is the honest name for that hole rather than a silent pass. */
  const reach = authz?.queue_uuids;
  if (Array.isArray(reach) && queueUuid && !reach.includes(queueUuid)) {
    return {
      ok: false,
      status: 403,
      reason: 'not-attached-to-queue',
      message: 'That contact centre is not one of yours.',
      audit: audit('refused', 'not-attached-to-queue'),
    };
  }

  return { ok: true, status: 200, reason: 'allowed', audit: audit('allowed', 'allowed') };
};

/**
 * **STILL OPEN ON THE LIVE SYSTEM, named so no patch is read as more than it
 * is.** This constant describes `104.194.8.181` as it runs today, not this
 * library: nothing in this programme has been deployed, so a supervisor of one
 * contact centre can still monitor a call in another on the live platform.
 *
 * It also describes the TWO-ARGUMENT form of `decideMonitorAccess`, which is
 * lane R's and is unchanged. That form honours `target_queue_uuid` when it is
 * supplied and passes on the role alone when it is not — and nothing supplied
 * it, which is exactly what the audit rejected.
 *
 * The three-argument form below takes a resolved queue fact and refuses when
 * the queue cannot be established. See `resolveTargetQueue` and
 * `MONITOR_QUEUE_RESOLUTION`.
 */
export const MONITOR_QUEUE_NARROWING_IS_OPEN = true;

/**
 * What has to be true before anybody writes CONFIRMED next to the monitoring
 * fix. Stated as data so it cannot be quietly dropped from a report.
 *
 * The code proof is real and has controls, and it is still weaker than the
 * 403/200 pair this team uses for access control, because nothing was fired.
 * Firing it joins a real call on a real handset, which this lane is forbidden
 * to do and should be.
 */
export const MONITOR_PROOF_REQUIRED = {
  attack: "An AGENT's real token emits call-monitor against a colleague's live call. Expect a refusal.",
  control: 'A SUPERVISOR of that contact centre emits the same event against the same call. Expect it to connect.',
  why: 'Without the control, a refusal only proves the event stopped working.',
  needs: "Two handsets on a disposable tenant, and the owner's approval to place a call.",
  fired: false,
} as const;

/* ======================================================================== */
/* CORRECTION S-3, 20 September 2026                                         */
/* Queue-level authorization on the monitoring path                          */
/* ======================================================================== */

/**
 * **Where the queue is resolved, and why it can only be resolved there.**
 *
 * The audit's sentence was exact: *role-level monitoring is not queue-level
 * authorization*. Lane R narrowed monitoring by role and left the queue half
 * open, because socket-api is not told which contact centre the target call is
 * in. The browser names a call uuid or an agent extension. Nothing on the path
 * names a queue. So nothing downstream could authorize by queue.
 *
 * It is resolvable, and in exactly one place: **esl-manager, off the live
 * FreeSWITCH channel**. That is already where the tenant is proved, for the
 * same reason — it is the only participant that can read the truth of the
 * target channel rather than a claim about it.
 *
 * The chain, every link measured on 104.194.8.181 (`reliablesite`) on
 * 2026-09-20:
 *
 *  1. `dialplan_service.py` (running service `/opt/fs-xml-api-1.2.5`, pid
 *     3104258, started 2026-09-20 06:10:37) sets `sip_h_X-Queue` to the queue
 *     document's `_id` — lines 6131 and 6316 `str(record["_id"])`, line 5787
 *     `route_value`.
 *  2. `/etc/freeswitch/scripts/callcenter-queue.lua` line 33 reads
 *     `sip_h_X-Queue` into `queue_uuid`, line 45 `queue_key = queue_uuid`,
 *     line 55 `cc_queue_call = "true"`, line 56
 *     `session:setVariable("cc_queue_id", queue_key)`.
 *  3. **The agent leg gets it too**, which is the leg monitoring targets:
 *     `stamp_queue_bridge_vars` (line 242) runs
 *     `uuid_setvar <bridge_uuid> cc_queue_id <queue_key>` on the bridged
 *     channel, alongside `cc_queue_call`, `cc_agent` and `agent_extension`.
 *  4. `esl-manager` already reads it: `variable_cc_queue_id` appears in its
 *     running bundle at the queue-bridge and queue-hangup handlers, and it
 *     logged 34 `QUEUE CALL BRIDGE DETECTED ... Queue: <id>` and 177 `QUEUE
 *     CALL HANGUP DETECTED ... Queue: <id>` lines in 48 hours (positive
 *     control `ESL` 72,703 lines in the same journal, negative control 0).
 *  5. `MonitorController.monitorCall` in that same bundle already does
 *     `sw.api("uuid_getvar", target.uuid + " sip_h_X-Domain")` to prove the
 *     tenant. Reading `cc_queue_id` off the same channel is the same call with
 *     a different variable name — no new transport, no new service, no second
 *     queue system.
 *
 * **The live negative, stated rather than hidden.** At the time of writing the
 * switch carried 22 channels and not one was a queue call, so `uuid_getvar
 * <uuid> cc_queue_id` returned `_undef_` on every one of them. That is not a
 * failure of the mechanism: on the four channels that had a tenant,
 * `sip_h_X-Domain` returned a real domain (positive control) while an invented
 * variable returned `_undef_` (negative control), so `_undef_` provably means
 * "not set on this channel" and the 48 hours of queue-call log lines provably
 * mean it is set on channels that are queue calls. A queue call had to be live
 * to read it directly, and placing one is a real call, which this work order
 * forbids.
 */
export const MONITOR_QUEUE_RESOLUTION = {
  resolvedIn: 'esl-manager, MonitorController.monitorCall',
  resolvedFrom: 'uuid_getvar <target channel uuid> cc_queue_id',
  alsoRead: ['cc_queue_call', 'cc_queue_name'] as const,
  setBy: '/etc/freeswitch/scripts/callcenter-queue.lua (caller leg line 56, agent leg via stamp_queue_bridge_vars line 250)',
  originatesFrom: 'sip_h_X-Queue, set by dialplan_service.py to str(queue._id)',
  idShape: 'objectId' as const,
  /** The same place, and the same API call, that already proves the tenant. */
  besideExistingCheck: 'sw.api("uuid_getvar", target.uuid + " sip_h_X-Domain")',
  whyNotSocketApi:
    'socket-api is handed a call uuid or an agent extension by the browser and has no ' +
    'view of the switch. Asking it to authorize by queue would mean trusting a queue id ' +
    'the browser supplied, which is not authorization.',
  whyNotDefaultApi:
    'default-api holds the role tree and the stored scope but is not on the monitoring ' +
    'path at all. It mints the reach at socket-verify; it never sees the target call.',
} as const;

/**
 * The raw channel facts esl-manager reads back, as data, so the decision can be
 * tested here rather than only on a switch.
 */
export interface TargetChannelFacts {
  /** `uuid_getvar <uuid> cc_queue_id`. `_undef_`, `-ERR ...`, '' all mean absent. */
  cc_queue_id?: unknown;
  /** `uuid_getvar <uuid> cc_queue_call`. The string "true" on a queue call. */
  cc_queue_call?: unknown;
  /** True when the `uuid_getvar` round trip itself failed (switch away, timeout). */
  lookupFailed?: boolean;
}

export interface TargetQueueResolution {
  /** Did we establish the queue fact at all? False means the lookup failed. */
  resolved: boolean;
  /** Is this call a contact-centre call? A direct dial is not. */
  isQueueCall: boolean;
  /** The contact centre, when there is one. */
  queue_uuid: string | null;
}

/**
 * FreeSWITCH's `uuid_getvar` answers for a variable that is not set with the
 * literal `_undef_`, and for a channel that has gone with `-ERR No such
 * channel!`. Both are strings and neither is a value. esl-manager already has
 * a `varValue` helper that strips exactly these two; this is that rule,
 * restated here so the decision can be tested without a switch.
 */
const channelVarValue = (raw: unknown): string => {
  const value = String(raw ?? '').trim();
  if (!value || value === '_undef_' || value.startsWith('-ERR')) return '';
  return value;
};

/**
 * Channel facts -> the queue fact the decision needs.
 *
 * `resolved: false` is reserved for a lookup that FAILED. A lookup that
 * succeeded and found nothing is `resolved: true, isQueueCall: false` — a real
 * answer, and a different one. Collapsing the two would turn a switch outage
 * into "this is a direct call", which is the wrong kind of wrong.
 */
export const resolveTargetQueue = (
  facts: TargetChannelFacts | null | undefined,
): TargetQueueResolution => {
  if (!facts || facts.lookupFailed === true) {
    return { resolved: false, isQueueCall: false, queue_uuid: null };
  }
  const id = channelVarValue(facts.cc_queue_id);
  const flag = channelVarValue(facts.cc_queue_call).toLowerCase();
  /* The id is what authorizes. `cc_queue_call` is corroboration, not the test:
     the lua sets both together, and an id present without the flag is still a
     queue this caller must be entitled to. An id of the wrong SHAPE is treated
     as no id, because a malformed value must never be compared against a
     reach list and quietly matched. */
  if (!id || !isQueueIdLike(id)) {
    return { resolved: true, isQueueCall: flag === 'true', queue_uuid: null };
  }
  return { resolved: true, isQueueCall: true, queue_uuid: id };
};

export type MonitorQueueReason =
  | 'allowed'
  | 'company-wide'
  | 'queue-unresolved'
  | 'not-a-queue-call'
  | 'not-attached-to-queue';

export interface MonitorQueueDecision {
  ok: boolean;
  status: 200 | 403;
  reason: MonitorQueueReason;
  message?: string;
  queue_uuid: string | null;
}

/**
 * **The queue-level half. This is what the audit asked for.**
 *
 * Reach comes from `MonitorAuthz.queue_uuids`, which default-api mints at
 * socket-verify from the caller's resolved system role and stored scope.
 * `null` means company-wide.
 *
 *   company-wide reach            allowed, whatever the call is. An owner's
 *                                 reach is not narrowed by a stale row, which
 *                                 is the rule `effectiveScope` already applies.
 *   narrow reach, unresolved      REFUSED. The switch could not say which
 *                                 contact centre this is. A guard that cannot
 *                                 see the queue must not pretend it did.
 *   narrow reach, not a queue call REFUSED. A direct dial between two
 *                                 colleagues belongs to no contact centre, so
 *                                 it is in none of this caller's. This is the
 *                                 possessive rule — *your* Contact Centres —
 *                                 applied honestly rather than read as "any
 *                                 call I cannot attribute is fair game".
 *   narrow reach, queue in reach  allowed.
 *   narrow reach, queue not in it REFUSED.
 *
 * Fail-closed throughout, for the reason on `decideMonitorAccess`: losing the
 * ability to barge for a few minutes costs nobody anything.
 */
export const decideMonitorQueue = (
  authz: MonitorAuthz | null | undefined,
  resolution: TargetQueueResolution | null | undefined,
): MonitorQueueDecision => {
  const reach = authz?.queue_uuids;
  if (!Array.isArray(reach)) {
    /* null (or anything that is not a list) is company-wide reach. It is only
       ever minted for ADMIN, SUPER-ADMIN and MANAGER. */
    return { ok: true, status: 200, reason: 'company-wide', queue_uuid: resolution?.queue_uuid ?? null };
  }
  if (!resolution || resolution.resolved !== true) {
    return {
      ok: false,
      status: 403,
      reason: 'queue-unresolved',
      message: 'We could not tell which contact centre that call is in, so it was not joined.',
      queue_uuid: null,
    };
  }
  const queueUuid = resolution.queue_uuid;
  if (!queueUuid) {
    return {
      ok: false,
      status: 403,
      reason: 'not-a-queue-call',
      message: 'That call is not in one of your contact centres.',
      queue_uuid: null,
    };
  }
  const allow = new Set(cleanQueueUuids(reach));
  if (!allow.has(queueUuid)) {
    return {
      ok: false,
      status: 403,
      reason: 'not-attached-to-queue',
      message: 'That contact centre is not one of yours.',
      queue_uuid: queueUuid,
    };
  }
  return { ok: true, status: 200, reason: 'allowed', queue_uuid: queueUuid };
};

/**
 * Role first, then queue — the whole monitoring decision in one call.
 *
 * The order matters and is not cosmetic. An AGENT is refused on the role
 * before any queue is read, so an agent who happens to be a member of the
 * target's contact centre is still refused, and the refusal sentence they see
 * is about their role rather than about a contact centre they might not know
 * exists.
 *
 * `decideMonitorAccess` is left exactly as lane R wrote it and is still the
 * role half; this composes it rather than replacing it.
 */
export const decideMonitorAccessWithQueue = (
  authz: MonitorAuthz | null | undefined,
  request: MonitorRequest | null | undefined,
  resolution: TargetQueueResolution | null | undefined,
): MonitorDecision => {
  const roleDecision = decideMonitorAccess(authz, request);
  if (!roleDecision.ok) return roleDecision;

  const queueDecision = decideMonitorQueue(authz, resolution);
  if (queueDecision.ok) {
    return {
      ...roleDecision,
      audit: { ...roleDecision.audit, target_queue_uuid: queueDecision.queue_uuid ?? '' },
    };
  }
  return {
    ok: false,
    status: 403,
    reason: queueDecision.reason as MonitorDecision['reason'],
    message: queueDecision.message,
    audit: {
      ...roleDecision.audit,
      target_queue_uuid: queueDecision.queue_uuid ?? '',
      outcome: 'refused',
      reason: queueDecision.reason,
    },
  };
};

/**
 * What the cross-queue proof has to look like, as data, so a report cannot
 * quietly describe a weaker test than the one that was asked for.
 *
 * **A denial without an allow control proves only that something is broken.**
 * Lane R's own test fixtures are the cautionary case: they used dashed uuids
 * for queue ids, so every assertion passed against a `cleanQueueUuids` that
 * would have dropped every real queue id on the platform. The control has to
 * be of the same SHAPE as the thing, not merely of the same kind.
 */
export const CROSS_QUEUE_PROOF_REQUIRED = {
  allowed: 'A SUPERVISOR of contact centre X emits call-monitor against a live call in X. Expect it to connect (200).',
  denied: 'The same supervisor, same route, same request shape, emits call-monitor against a live call in contact centre Y. Expect 403 "That contact centre is not one of yours."',
  crossTenant: 'The same supervisor against a live call in another company. Expect 403 wrong-tenant — already enforced today by esl-manager.',
  shapeRule: 'Both queue ids must be real 24-hex ObjectIds, not dashed uuids. A dashed uuid would be dropped by cleanQueueUuids and BOTH halves would refuse.',
  needs: 'Two live queue calls on a disposable tenant and two handsets. Placing them is a real call.',
  fired: false,
} as const;

/* ======================================================================== */
/* CORRECTION S-3 · Recordings — a separate surface, measured               */
/* ======================================================================== */

/**
 * **Recordings are not a contact-centre route and never were.**
 *
 * Lane R's assertion 9.42 was right: no route on the 32-route contact-centre
 * surface serves a recording. Playback is `/api/media/:uuid/:type/:file_name`
 * on default-api, which fans out to `media-api`. So "recordings are still
 * incomplete" is a question about a different surface with its own answer.
 *
 * **Measured on 181 on 2026-09-20, and it is no longer browser-only.** The
 * P0-5 work is on disk AND running:
 *
 *   * `dist/routers/mediaRoute.js` mtime 2026-09-19 10:58:44, default-api
 *     started 2026-09-20 07:46:18 — the process is newer, so this is what it
 *     loaded. It carries `AuthMiddleware`, then
 *     `RequirePermission("reports.action.call_recording_listen")` gated on
 *     `params.type === "recording"`.
 *   * `dist/controllers/Media/MediaController.js` `getMediaFile` refuses 403
 *     when `req.auth.company_uuid !== params.uuid`.
 *   * `dist/middlewares/PermissionGuard.js` mtime 2026-09-19 10:59:37 carries
 *     `MCM_PERMISSION_FAILCLOSED_V1`: only the literal string `report` selects
 *     report mode, anything else enforces.
 *   * `media-api/dist/src/index.js` mtime 2026-09-20 08:18:16, media-api
 *     started 2026-09-20 08:20:52 — also newer, also loaded. It carries
 *     `MCM_MEDIA_PEER_GATE_V1`, which admits only a loopback TCP peer, so the
 *     bypass round default-api is shut.
 *
 * **The allowed/denied pair, fired, from 215 against `api2.mycountrymobile.com`,
 * with no credential and no account created:** the same route
 * `/api/media/direct/:uuid/:type/:file_name`, the same request shape, one
 * unauthenticated GET per type.
 *
 *   recording 401 · voicemail 401 · mms 401 · greeting 401 · prompt 401
 *   fax 404 · video_recording 404
 *
 * The two 404s are the control that makes the five 401s mean something: the
 * type guard let them through and the file simply is not there. An invented
 * route on the same host returned 404 as well, so 404 is "reached, nothing
 * here" and 401 is the guard refusing.
 *
 * **What is still open, and it is the S-3 question:** the reach is
 * COMPANY-scoped. There is no queue in it anywhere. Within one company, any
 * caller holding `call_recording_listen` can play back any recording — a call
 * handled in a contact centre they do not supervise, or a private call that
 * went through no contact centre at all.
 *
 * **It is expressible.** A queue-scoped recording rule needs a recording ->
 * queue attribution, and one exists: `tenant-api/dist/schemas/Calls.js` on 181
 * carries `queue_uuid` (3) and `recording` (2) on the same row, and
 * `CallListRepository.js` carries `queue_uuid` 26 and `recording` 42 (negative
 * control 0 in both). What is missing is that `mediaRoute` never consults it.
 * Adding that is a new decision about a different surface, so it is written
 * down here and NOT built: this package was told to add no features beyond
 * closing what was rejected.
 */
export const RECORDING_SURFACE = {
  isContactCentreRoute: false,
  route: 'GET /api/media/:uuid/:type/:file_name (default-api) -> media-api',
  browserOnly: false,
  checks: ['AuthMiddleware', 'RequirePermission reports.action.call_recording_listen', 'company-ownership on the path uuid'] as const,
  bypassClosed: 'media-api MCM_MEDIA_PEER_GATE_V1, loopback TCP peer only',
  running: true,
  runningEvidence:
    'mediaRoute.js 2026-09-19 10:58:44 < default-api start 2026-09-20 07:46:18; ' +
    'media-api index.js 2026-09-20 08:18:16 < media-api start 2026-09-20 08:20:52',
  scope: 'company' as const,
  queueScoped: false,
  queueScopingIsExpressible: true,
  queueScopingEvidence:
    'tenant-api schemas/Calls.js carries queue_uuid and recording on one row ' +
    '(queue_uuid 3, recording 2; CallListRepository queue_uuid 26, recording 42; negative control 0)',
  firedProof: {
    denied: { recording: 401, voicemail: 401, mms: 401, greeting: 401, prompt: 401 },
    allowedPastTheGate: { fax: 404, video_recording: 404 },
    control: 'an invented route on the same host returned 404',
    host: 'api2.mycountrymobile.com, requested from 134.119.214.215',
    date: '2026-09-20',
  },
} as const;

export default decideContactCentreAccess;
