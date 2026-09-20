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
  | 'verified-dialpad'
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
 * `help.dialpad.com` refused every direct fetch from this host — HTTP 403 to
 * both the fetch tool and curl with a browser user-agent, on 20 September 2026.
 * The Dialpad wording below therefore comes from **search-engine extracts of
 * those pages**, not from opening them. That is weaker than reading the page,
 * and it is labelled `verified-dialpad` only where two independent extracts
 * agreed. Anyone who can open these pages should re-check them and correct this
 * file where it is wrong.
 */
export const DIALPAD_SOURCES = {
  adminPermissions: 'help.dialpad.com/docs/admin-permissions-in-dialpad (accessed 2026-09-20, via search extract; direct fetch 403)',
  adminTypes: 'help.dialpad.com/docs/admin-types-in-dialpad (accessed 2026-09-20, via search extract; direct fetch 403)',
  supervisor: 'help.dialpad.com/docs/working-as-a-contact-center-supervisor (accessed 2026-09-20, via search extract; direct fetch 403)',
  manageContactCentre: 'help.dialpad.com/docs/manage-a-contact-center (accessed 2026-09-20, via search extract; direct fetch 403)',
  realTime: 'help.dialpad.com/docs/real-time-contact-center-management (accessed 2026-09-20, via search extract; direct fetch 403)',
  agentState: 'help.dialpad.com/docs/agent-state-behavior-change (accessed 2026-09-20, via search extract; direct fetch 403)',
  departmentsVsCc: 'help.dialpad.com/docs/differences-between-departments-contact-centers (accessed 2026-09-20, via search extract; direct fetch 403)',
} as const;

/* ------------------------------------------------------------------------ */
/* The roles                                                                 */
/* ------------------------------------------------------------------------ */

/**
 * The two contact-centre roles, as role-name strings.
 *
 * `SUPERVISOR` is Lane G's proposed row, kept under its existing name so the
 * eight live files that already handle the string keep working. It IS Dialpad's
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
 *   Dialpad concept            This platform                   Row?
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
 * **The unresolved question, recorded rather than decided.** Dialpad's own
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
      basis: 'verified-dialpad',
      source: DIALPAD_SOURCES.manageContactCentre,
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
        'Dialpad documents assigning agents and supervisors per contact centre ' +
        `(${DIALPAD_SOURCES.manageContactCentre}); it does not state a separate permission ` +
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
      'caller must be attached to the queue the call is in. Dialpad: "You must be a ' +
      'Contact Center Admin or Supervisor of the specific contact center in order to see ' +
      'its calls under Live Calls and Hold Queue."',
    claim: { basis: 'verified-dialpad', source: DIALPAD_SOURCES.realTime },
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
    claim: { basis: 'verified-dialpad', source: DIALPAD_SOURCES.supervisor },
    liveState: 'Identical to monitor.listen: no role check exists on the path.',
  },
  {
    id: 'agent.availability',
    title: "Changing another agent's availability or duty",
    holders: ['ADMIN', 'MANAGER', 'CONTACT-CENTER-ADMIN'],
    grantable: ['SUPERVISOR'],
    queueScoped: true,
    precedence:
      'A per-contact-centre setting, overriding the role default. Dialpad ships this ON ' +
      'for Contact Center Admins and OFF for Contact Center Supervisors, and lets an ' +
      'Office or Company Admin turn it on per contact centre ("Allow contact centre ' +
      'supervisor to change agent global status"). **This is the clearest case on this ' +
      'list that precedence is per feature**: for this one capability a per-queue setting ' +
      'outranks the role default, which is not true of monitor.listen next to it.',
    claim: { basis: 'verified-dialpad', source: DIALPAD_SOURCES.agentState },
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
    claim: { basis: 'verified-dialpad', source: DIALPAD_SOURCES.supervisor },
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
        '"reports.agents.export" on 181. Dialpad\'s documentation was not read on this ' +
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
    claim: { basis: 'verified-dialpad', source: DIALPAD_SOURCES.supervisor },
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
        'Dialpad sells workforce management as a separate product with its own roles ' +
        `(${DIALPAD_SOURCES.adminPermissions} references WFM roles). Those were not read. ` +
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
 * A call queue carries no location. So an office admin's contact-centre reach
 * cannot be derived, and this model widens MANAGER to the whole company for
 * queue decisions. That is wider than the reference product, where an Office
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

export default decideContactCentreAccess;
