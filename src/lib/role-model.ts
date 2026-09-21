/* The five-role model, written down once, derived from the code that enforces it.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * The platform has two halves of an authorisation system and they disagree.
 *
 * The CODE half is complete. `helpers/roleGuard.js` and `helpers/adminScope.js`
 * on 104.194.8.181 implement five roles properly: who may administer, whose
 * reach is a location, whose is a group, who may only watch. Both files are
 * mtime 2026-09-15 17:34:22 and the running process (pid 3205044) started
 * 2026-09-20 07:46:18, so the process loaded that content.
 *
 * The DATA half expresses none of it. Measured on the same box, same day:
 *
 *   roles.permission    ADMIN  md5 cba7d75bcf685e57b8ee8344b9cdae6d
 *                       AGENT  md5 58d14521348f1ce18c031d9bcfb22a83
 *                       MANAGER    58d14521348f1ce18c031d9bcfb22a83
 *                       SUB-ADMIN  58d14521348f1ce18c031d9bcfb22a83
 *
 * AGENT, MANAGER and SUB-ADMIN are byte-identical. ADMIN differs from MANAGER
 * in exactly two of 140 leaves, both call-report scope. There is no SUPERVISOR
 * row at all (`name LIKE '%SUPERV%'` -> 0, positive control `%AGENT%` -> 1,
 * negative control `%ZZQQ%` -> 0, so the zero discriminates).
 *
 * The consequence, measured rather than argued: on **72 of 72** undeleted
 * companies the tree an AGENT resolves to grants
 * `account_setting.access.USER.action.edit`, `.delete` and
 * `account_setting.access.SITE.action.delete`. 66 of those resolve through
 * `role_features`, 6 fall back to the `roles` row. Negative control on an
 * invented path returned 0 for all 72.
 *
 * So the permission tree cannot refuse an agent anything an administrator may
 * do, and the only thing that does refuse them is the hard-coded
 * `ADMIN_ROLES` list inside the handlers. That is one layer where the design
 * calls for two, and it is why "enforce the scope guards" cannot be delivered
 * by flipping guards: enforcement reads the data, and the data says yes.
 *
 * WHAT THIS FILE IS
 * -----------------
 * The model, as code, derived from the running authority — not invented here.
 * Every rule below cites the line of `adminScope.js` or `roleGuard.js` it comes
 * from. It is then applied to a live tree by intersection, never by authorship:
 *
 *     result leaf = template leaf AND model allows leaf for this role
 *
 * Three properties fall out of that shape, and they are the reason for it:
 *
 *   1. A role can never be granted something the company's plan does not
 *      include, because a leaf that is false in the template stays false.
 *   2. No key is invented. The output has exactly the template's key set, so a
 *      plan whose tree predates a feature does not silently gain it.
 *   3. Applying it twice changes nothing, so the migration is re-runnable.
 *
 * And because the five roles are ordered by what they may hold, a custom role
 * capped at its parent (src/lib/custom-role-ceiling.ts) stays inside the model
 * by construction rather than by a second rule that could drift from this one.
 *
 * WHAT IT IS NOT
 * --------------
 * It is not the scope question. "May this person act on THAT person" lives in
 * `adminScope.js` and is enforced per request against `users.settings.admin_scope`.
 * This file answers only "may this KIND of person do this KIND of thing".
 * Both halves are needed; neither substitutes for the other.
 *
 * It is also **not the settings cascade**, and the two are easy to confuse
 * because both are called "permissions" in conversation. They are separate
 * mechanisms:
 *
 *   - The settings cascade — company -> office -> user, with locking — decides
 *     what VALUE a setting has for a person. It lives in `resolve_policy_node()`
 *     and the company-settings work, and this file does not touch it.
 *   - The permission tree — this file — decides whether a person may perform an
 *     ACTION at all.
 *
 * **No global precedence rule is encoded here, deliberately.** The reference
 * product's precedence differs per feature — an administrator-assigned
 * user-level policy can outrank office and company for some features and not
 * others — so a single rule written into a migration would be wrong for
 * whichever features it did not match. This file therefore states none, and
 * the migration built on it changes no setting values.
 *
 * For completeness, the one ordering this file DOES rely on is not that
 * cascade: it is the tree-resolution order inside
 * `services/PermissionTreeService.js`, which was read on 181 and is NOT
 * changed —
 *
 *     custom_roles.permission
 *       -> role_features (the company's plan + role)
 *       -> roles.permission (the PREDEFINED row)
 *       -> users.permission
 *       -> role_features for the platform's default plan
 *
 * — most specific first, each candidate used only if it is a non-empty object.
 * That is a lookup order for one tree, not a per-feature value cascade.
 *
 * A NOTE ON THE TIER TABLE NEXT DOOR
 * ----------------------------------
 * `src/lib/role-permission-defaults.ts` also maps role names to tiers. On this
 * branch its alias table maps `location_admin` to "sub admin", which is the
 * reverse of what the server enforces (`adminScope.js` `effectiveScope`:
 * MANAGER -> locationScope, SUB-ADMIN -> groupScope). That reversal is being
 * corrected on branch `fix/role-alias-tier-reversal` by the full-stack lane and
 * is deliberately NOT touched here — one builder per file. This module
 * therefore carries its own map, read straight off `effectiveScope`, and does
 * not import that one.
 *
 * Pure: no React, no network, no database.
 */

import { permissionLeaves, planFeaturesOf, isGranted } from './custom-role-ceiling';

/* ------------------------------------------------------------------------ */
/* The roles                                                                 */
/* ------------------------------------------------------------------------ */

/**
 * HOW MANY ROLE ROWS THIS PROPOSES: **one new row now, two more blocked.**
 *
 * WHICH HALF OF THIS IS VERIFIED. The Unified column below was read off 181 and
 * every count in this file carries its control. The reference-product column is
 * **the programme lead's relayed summary of the reference platform's documentation. This lane
 * did not open that documentation.** That summary has been corrected twice
 * already — five tiers, then six, then seven — so it is treated here as a thing
 * to build against, not as a thing verified. Where it and the reference platform's own docs
 * disagree, the docs win and this file is wrong.
 *
 *   Reference concept       This platform              New row?
 *   ---------------------   ------------------------   --------
 *   Company Admin           ADMIN                      no, exists
 *   Regional Admin          MANAGER, several sites     no — see REGIONAL ADMIN
 *   Office Admin            MANAGER, one site          no, exists (role default)
 *   Department Admin        SUB-ADMIN                  no, exists
 *   User                    AGENT                      no, exists
 *   Supervisor              SUPERVISOR                 **YES — the missing row**
 *   Contact Center Admin    *(nothing)*                **BLOCKED — see below**
 *
 * That is seven concepts against five existing rows. One row is buildable
 * today. The seventh is not, and the reason is the same one that stops
 * Supervisor being scoped correctly.
 *
 * **TWO OF THE SEVEN HANG OFF A STRUCTURE THAT DOES NOT EXIST HERE.**
 * Contact Center Admin and Supervisor both attach to the contact-centre side.
 * Measured on 181, 20 Sep, each with a control that discriminates: there is no
 * contact-centre structure in this platform's data at all — no `call_queues`
 * table in any of the 83 tenant databases (control: `ring_groups` 83,
 * `call_history` 83), no queue membership routes in tenant-api (only three
 * *report* routes, against seven department routes), and no
 * `callcenter.conf.xml` in FreeSWITCH (control: 33 config files present). The
 * evidence is set out in full in the SUPERVISOR section near the bottom.
 *
 * So Contact Center Admin is not a missing row; it is a missing *structure*,
 * and adding a role row for it would produce a role that reaches nothing.
 * It is recorded here as blocked rather than quietly dropped.
 *
 * Supervisor is different only in degree: the row is worth creating because
 * eight live files already implement the behaviour, but it will reach
 * departments until contact centres exist. That is a stated divergence, not a
 * silent one.
 *
 * WHAT THIS MODEL IS NOT — a default, a lock and a required value are three
 * different instructions and this file is only the first kind of thing:
 *
 *   - a **ceiling**: the widest set of leaves a kind of person may ever hold.
 *   - NOT a **default**: it never says what a new person should start with.
 *     That is `role-permission-defaults.ts`.
 *   - NOT a **lock**: withholding a leaf here refuses an action. It does not
 *     make a setting read-only, and it asserts no value. A lock prevents
 *     change without saying what the value is; nothing in this file does that.
 *   - NOT a **required value**: it never writes a setting to a value. The
 *     migration built on it only ever removes a grant.
 *
 * Anyone reading a withheld leaf as "this setting is now locked to false" has
 * read it wrong.
 */

/** Exactly `SYSTEM_ROLE_KEYS` in `helpers/roleGuard.js` on 181, same order. */
export const SYSTEM_ROLES = ['ADMIN', 'SUB-ADMIN', 'MANAGER', 'AGENT', 'SUPERVISOR'] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Exactly `ADMIN_ROLES` in `helpers/roleGuard.js`. AGENT and SUPERVISOR are
    deliberately absent: "AGENT and SUPERVISOR never [administer people]". */
export const ADMIN_ROLES: SystemRole[] = ['ADMIN', 'MANAGER', 'SUB-ADMIN'];

export const isSystemRole = (value: unknown): value is SystemRole =>
  SYSTEM_ROLES.includes(String(value ?? '').trim().toUpperCase() as SystemRole);

export const isAdminRole = (role: unknown): boolean =>
  ADMIN_ROLES.includes(String(role ?? '').trim().toUpperCase() as SystemRole);

/** How far a role reaches, from `effectiveScope` in `helpers/adminScope.js`.
 *  `self` is that function's final `return locationScope([])` — an empty
 *  location list, which `decideScopeAccess` reads as "only me". */
export type ReachLevel = 'company' | 'location' | 'group' | 'self';

export const ROLE_REACH: Record<SystemRole, ReachLevel> = {
  /* `if (role === "ADMIN") return { scope: companyScope() }` — a stored key is
     ignored, so the reach is not configurable. */
  ADMIN: 'company',
  /* `if (role === "MANAGER")` — stored location or company wins, else their own
     `site_uuid`. The DEFAULT is a location; company is an explicit widening. */
  MANAGER: 'location',
  /* `if (role === "SUB-ADMIN")` — always group; the groups they MANAGE. */
  'SUB-ADMIN': 'group',
  /* `if (role === "SUPERVISOR")` — always group; the groups they BELONG to.
     `defaultsToMemberGroups` is true only for this role. */
  SUPERVISOR: 'group',
  /* The fall-through. */
  AGENT: 'self',
};

/**
 * REGIONAL ADMIN — asked about the reference product, answered from the code.
 *
 * The reference platform ships five fixed admin access types: Company, Regional, Office,
 * Department and User. The owner's spec says a Regional Admin "is simply a
 * Location Admin assigned to several locations". That is a real modelling
 * question — a sixth role row, or a scope over the location role? — so it was
 * checked rather than assumed.
 *
 * The behaviour is already there, and the reach is genuinely plural:
 *
 *   normaliseAdminScope   `location_uuids: cleanUuidList(locations)` — a list.
 *   checkScopeValue       requires at least one and validates every uuid
 *                         against the company's own locations. There is NO
 *                         upper bound, so "several" is already allowed.
 *   decideScopeAccess     `scope.location_uuids.includes(target.site_uuid)` —
 *                         a membership test across the whole list, not a
 *                         single-value comparison.
 *   scopeFilter           returns `{ kind: "sites", site_uuids: [...all] }`.
 *
 * So a MANAGER carrying three location uuids reaches exactly those three
 * offices. That reproduces Regional Admin behaviourally, and no sixth role is
 * needed to get it. **Recommendation: do not add one.** What differs from
 * the reference platform is naming and presentation, not reach — it calls it a fixed
 * access type, this platform expresses it as a scope over the location role.
 *
 * The part that is NOT proven, and is the owner's to decide: nobody has ever
 * used it. Live on 181, people carrying a stored `admin_scope` at all: **0 of
 * 149** (positive control: 132 carry a non-null `settings` blob; negative
 * control on an invented settings path: 0). Every MANAGER on the platform is
 * therefore running on the role default — their own `site_uuid`, one office.
 * The capability exists in code with no data behind it, which is the same shape
 * as SUPERVISOR one layer down. Whether the Admin scope screen offers a
 * multi-location picker is a UI question and belongs to that lane.
 */

/** Whose reach may be widened or narrowed by hand. From `decideScopeChange`
    rule 7 ("Scope is written on administrators only") and rule 5b ("A
    supervisor reaches the groups they belong to. Their scope is not set by
    hand"). ADMIN is excluded by rule 5 ("The owner is never scoped"). */
export const SCOPE_IS_SETTABLE: Record<SystemRole, boolean> = {
  ADMIN: false,
  MANAGER: true,
  'SUB-ADMIN': true,
  SUPERVISOR: false,
  AGENT: false,
};

/**
 * Does a stored scope level fit a role? Mirrors `levelFitsRole` in
 * `adminScope.js`, whose two refusals are:
 *   SUB-ADMIN with a level other than "group"  -> refused
 *   MANAGER   with level "group"               -> refused
 */
export const levelFitsRole = (role: unknown, level: unknown): boolean => {
  const key = String(role ?? '').trim().toUpperCase();
  const wanted = String(level ?? '').trim().toLowerCase();
  if (!wanted) return true;
  if (key === 'SUB-ADMIN') return wanted === 'group';
  if (key === 'MANAGER') return wanted === 'location' || wanted === 'company';
  return false;
};

/* ------------------------------------------------------------------------ */
/* The capability families                                                   */
/* ------------------------------------------------------------------------ */

/**
 * A family groups the leaves that must be decided together, because splitting
 * them produces a role that can half-do something. `match` is tested against a
 * leaf path with the `plan_features` wrapper already removed.
 *
 * `holders` is the set of roles the model grants the family to. A role not
 * listed does not hold it, and "not listed" is a refusal: the server records a
 * key it cannot find as `reason: "missing"` and refuses it under enforcement
 * (`evaluatePermission` in `helpers/permissionTree.js`), so absence and false
 * mean the same thing at the guard. They are kept apart in the *reporting*
 * because they need different fixes, which is the distinction
 * `custom-role-ceiling.ts` already draws.
 */
export interface CapabilityFamily {
  id: string;
  /** Shown to a person, so it says what the family protects. */
  title: string;
  /** Why it lands where it lands, and which line of the server says so. */
  because: string;
  holders: SystemRole[];
  match: (leaf: string) => boolean;
}

const startsWith =
  (...prefixes: string[]) =>
  (leaf: string): boolean =>
    prefixes.some((p) => leaf === p || leaf.startsWith(`${p}.`));

const endsWith =
  (...suffixes: string[]) =>
  (leaf: string): boolean =>
    suffixes.some((s) => leaf === s || leaf.endsWith(`.${s}`));

const both =
  (a: (leaf: string) => boolean, b: (leaf: string) => boolean) =>
  (leaf: string): boolean =>
    a(leaf) && b(leaf);

/**
 * The families, most specific first. `familyFor` returns the FIRST match, so
 * order is load-bearing: `people.identity` must be tested before `people.read`,
 * or a delete would be read as a view.
 */
export const CAPABILITY_FAMILIES: CapabilityFamily[] = [
  {
    id: 'money',
    title: 'Money and the shape of the account',
    because:
      'Buying numbers, changing the plan and paying the bill are signatory acts, not ' +
      'administrative ones. They stay with the account owner. adminScope.js rule 5 ' +
      'keeps the owner unscoped for the same reason: there is exactly one of them.',
    holders: ['ADMIN'],
    match: (leaf) =>
      startsWith('billing')(leaf) ||
      leaf === 'virtual_numbers.action.buy' ||
      leaf === 'virtual_numbers.access.VIRTUAL_NUMBER.action.buy' ||
      both(startsWith('account_setting.access.SITE'), endsWith('add', 'delete'))(leaf),
  },
  {
    id: 'ai.configure',
    title: 'Configuring the AI assistant',
    because:
      'An AI agent, its domain and its knowledge base answer for the whole company and ' +
      'are billed to it. Company-wide and metered, so it sits with the owner. Today the ' +
      'live trees give this to SUB-ADMIN and withhold it from MANAGER, which inverts ' +
      'every other rule on this list.',
    holders: ['ADMIN'],
    match: startsWith('ai.action'),
  },
  {
    id: 'people.identity',
    title: 'Who a person is, and whether they exist',
    because:
      'Creating, removing, restoring, suspending or reactivating somebody, and changing ' +
      'their name, e-mail, phone, extension, location or role. GROUP_IDENTITY_KEYS and ' +
      'GROUP_IDENTITY_FIELDS in adminScope.js draw exactly this line and refuse it to a ' +
      'group-scoped caller, whoever the target is.',
    holders: ['ADMIN', 'MANAGER'],
    match: both(
      startsWith('account_setting.access.USER', 'person'),
      endsWith('add', 'delete', 'restore', 'suspend', 'reactivate'),
    ),
  },
  {
    id: 'people.configure',
    title: "Changing a person's settings",
    because:
      'SUPERVISOR_CONFIGURE_KEYS in adminScope.js is exactly ' +
      '["account_setting.access.USER.action.edit"], and the refusal sentence reads "A ' +
      'supervisor watches and helps the people in their groups. Changing a person\'s ' +
      'settings needs a group or location admin." A group admin keeps it because the ' +
      'body decides: an edit is a membership verb unless it carries an identity field.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN'],
    match: both(startsWith('account_setting.access.USER'), endsWith('edit', 'assign_number')),
  },
  {
    id: 'people.read',
    title: 'Seeing the staff list',
    because:
      'Everyone who administers or watches anybody needs the list; it is then narrowed ' +
      'to their reach by ScopeListFilter. An agent administers nobody (effectiveScope ' +
      'gives them an empty list, read as "only me"), so they do not get the directory.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR'],
    match: startsWith('account_setting.access.USER', 'account_setting.access.SITE'),
  },
  {
    id: 'supervision',
    title: 'Watching a live call',
    because:
      'Listening, whispering, barging, intercepting and hanging up last for one shift ' +
      'and are done by somebody standing next to the team. This is the whole of a ' +
      "supervisor's job and the reason the role exists: roleGuard.js keeps SUPERVISOR " +
      'out of ADMIN_ROLES while adminScope.js still gives them a group reach.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR'],
    match: startsWith('monitoring', 'monitoring_features'),
  },
  {
    id: 'phone_system',
    title: 'How calls route: menus, queues and departments',
    because:
      'A routing change lasts until somebody changes it back and affects everyone who ' +
      'calls. Configuration, not supervision, so it stops at the administrators. A group ' +
      'admin may edit the groups they run but not create or destroy them, matching the ' +
      'membership-versus-identity line one family up.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN'],
    match: startsWith('phone_system_action', 'phone_system_services', 'auto_dialer'),
  },
  {
    id: 'numbers',
    title: 'Assigning numbers and forwarding',
    because:
      'Pointing an existing number at a person or a menu is day-to-day administration of ' +
      'a location. Buying one is not, and is held by the money family above.',
    holders: ['ADMIN', 'MANAGER'],
    match: startsWith('virtual_numbers'),
  },
  {
    id: 'campaign',
    title: 'Running outbound campaigns',
    because:
      'Building and pausing a campaign is configuration. Reading its summary is ' +
      'supervision, and is split out below so a supervisor can see how their team did ' +
      'without being able to change what the team is dialling.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN'],
    match: (leaf) => startsWith('campaign')(leaf) && !endsWith('summary', 'summery', 'view')(leaf),
  },
  {
    id: 'campaign.read',
    title: 'Seeing how a campaign is going',
    because:
      'The reading half of the family above. Granted to a supervisor because watching a ' +
      "team's work is the job; withheld from an agent because it is other people's work.",
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR'],
    match: both(startsWith('campaign'), endsWith('summary', 'summery', 'view')),
  },
  {
    id: 'reports.everyone',
    title: "Reports covering everybody's calls",
    because:
      'The company-wide view. This is the one distinction the live ADMIN and MANAGER ' +
      'trees already draw — the only two leaves that differ between them are ' +
      'call_report_permission.all and .himself — so it is kept rather than invented.',
    holders: ['ADMIN'],
    match: endsWith('call_report_permission.all', 'sms_report_permission.all'),
  },
  {
    id: 'reports.team',
    title: "Reports covering the reader's own team",
    because:
      'A person who reaches a location or a group should see that location or group, and ' +
      'no further. ScopeListFilter narrows the rows; this leaf decides whether the ' +
      'question may be asked at all.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR'],
    match: endsWith('call_report_permission.team', 'sms_report_permission.team'),
  },
  {
    id: 'reports.self',
    title: 'Reports covering your own calls',
    because:
      'The safe default for everybody. An agent who can search the whole company\'s ' +
      'recordings on their first day is a data-protection incident waiting for a reason.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR', 'AGENT'],
    match: endsWith('call_report_permission.himself', 'sms_report_permission.himself'),
  },
  {
    id: 'integration.configure',
    title: 'Connecting and disconnecting other systems',
    because:
      'A CRM connection is company-wide and carries the company\'s data out of it. ' +
      'Owner decision D-2, 20 September 2026, also settled that a colleague may not see ' +
      'or disconnect another person\'s integration.',
    holders: ['ADMIN'],
    match: both(startsWith('integration'), endsWith('add', 'edit', 'delete', 'action_performed')),
  },
  {
    id: 'company.settings',
    title: 'Company-wide settings and greetings',
    because:
      'Settings that everyone in the company then lives with. A location admin may run ' +
      'their location; changing the company default is the owner\'s.',
    holders: ['ADMIN', 'MANAGER'],
    match: both(startsWith('settings'), endsWith('add', 'edit', 'delete')),
  },
  {
    id: 'doing.the.job',
    title: 'The work itself',
    because:
      'Making calls, sending messages, chatting, keeping contacts, joining a video call, ' +
      'recording your own greeting, seeing your own profile. Nobody needs permission for ' +
      'the thing they were hired to do, and withholding it produces a support ticket on ' +
      'day one. This family is the default, so anything the families above did not claim ' +
      'lands here and is held by everybody.',
    holders: ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR', 'AGENT'],
    match: () => true,
  },
];

const FAMILY_BY_ID = new Map(CAPABILITY_FAMILIES.map((f) => [f.id, f]));

/** The first family whose `match` accepts this leaf. Never null: the last
    family matches everything. */
export const familyFor = (leaf: string): CapabilityFamily =>
  CAPABILITY_FAMILIES.find((family) => family.match(leaf)) as CapabilityFamily;

export const familyById = (id: string): CapabilityFamily | undefined => FAMILY_BY_ID.get(id);

/**
 * Does the model let this role hold this leaf? The question the migration asks
 * of every leaf of every tree.
 *
 * `IS_SHOW` is a display flag rather than a permission — `custom-role-ceiling.ts`
 * and `collectLeaves` in role-permission-defaults.ts both carry it through
 * untouched — so it is never withheld here either. Withholding it would blank a
 * screen rather than refuse an action, which is a different and worse failure:
 * the person cannot see why.
 */
export const modelAllows = (role: unknown, leaf: string): boolean => {
  const key = String(role ?? '').trim().toUpperCase();
  if (!isSystemRole(key)) return false;
  if (key === 'ADMIN') return true;
  if (leaf === 'IS_SHOW' || leaf.endsWith('.IS_SHOW')) return true;
  return familyFor(leaf).holders.includes(key as SystemRole);
};

/* ------------------------------------------------------------------------ */
/* Applying the model to a live tree                                         */
/* ------------------------------------------------------------------------ */

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `1`, `"1"`, `"true"` and `true` are all true, matching `readPermission` in
    `helpers/permissionTree.js`, which sees values that have been through MySQL
    and back. Anything else that is not a boolean-ish value is left alone. */
const asBool = (value: unknown): boolean | null => {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
};

export interface ApplyResult {
  /** The tree, same key set as the template, wrapped exactly as it arrived. */
  tree: Record<string, unknown>;
  /** Leaves the template granted and the model withholds, in path order. */
  withheld: string[];
  /** Leaves the template already withheld. Not a change; reported so a reviewer
      can tell "the model took this away" from "the plan never had it". */
  alreadyOff: string[];
  /** Leaves left on. */
  kept: string[];
}

const walk = (
  node: unknown,
  role: SystemRole,
  path: string,
  out: { withheld: string[]; alreadyOff: string[]; kept: string[] },
): unknown => {
  if (isPlainObject(node)) {
    const copy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      copy[key] = walk(value, role, path ? `${path}.${key}` : key, out);
    }
    return copy;
  }
  const bool = asBool(node);
  if (bool === null) return node;
  if (!bool) {
    out.alreadyOff.push(path);
    return node;
  }
  if (modelAllows(role, path)) {
    out.kept.push(path);
    return node;
  }
  out.withheld.push(path);
  /* Written as the same JSON type it arrived as, so a tree that stores "0"/"1"
     strings keeps storing them and the migration does not churn every row. */
  if (typeof node === 'boolean') return false;
  if (typeof node === 'number') return 0;
  return 'false';
};

/**
 * Intersect a live tree with the model for one role.
 *
 * The template is normally the plan's existing MANAGER row, because that is the
 * widest non-owner tree the plan actually carries — so the output can never
 * offer a feature the plan does not sell. Passing the ADMIN row instead
 * produces the owner's tree unchanged, which is the correct answer for ADMIN
 * and the reason ADMIN short-circuits in `modelAllows`.
 *
 * Only grants are removed. Nothing is ever turned ON, no key is added, and no
 * key is dropped — so the result is always within the template, which is what
 * makes it safe to run against a tree nobody has reviewed.
 */
export const applyRoleModel = (role: unknown, template: unknown): ApplyResult => {
  const key = String(role ?? '').trim().toUpperCase();
  if (!isSystemRole(key)) {
    throw new Error(`applyRoleModel: "${String(role)}" is not one of ${SYSTEM_ROLES.join(', ')}`);
  }
  const out = { withheld: [] as string[], alreadyOff: [] as string[], kept: [] as string[] };
  const source = isPlainObject(template) ? template : {};
  const wrapped = 'plan_features' in source;
  const inner = wrapped ? planFeaturesOf(source) : source;
  const walked = walk(inner, key as SystemRole, '', out) as Record<string, unknown>;
  return {
    tree: wrapped ? { plan_features: walked } : walked,
    withheld: out.withheld,
    alreadyOff: out.alreadyOff,
    kept: out.kept,
  };
};

/** Applying the model twice must change nothing. Asserted in the tests and
    relied on by the migration's second-run check. */
export const isSettled = (role: unknown, tree: unknown): boolean =>
  applyRoleModel(role, tree).withheld.length === 0;

/* ------------------------------------------------------------------------ */
/* Reading what the live data gets wrong                                     */
/* ------------------------------------------------------------------------ */

export interface ModelBreach {
  leaf: string;
  familyId: string;
  familyTitle: string;
  /** Why the model withholds it from this role. */
  because: string;
}

/**
 * Every leaf a stored tree grants that the model does not. This is the
 * before-picture the migration prints, and the test that says whether a
 * migrated row is correct afterwards.
 */
export const breaches = (role: unknown, tree: unknown): ModelBreach[] => {
  const key = String(role ?? '').trim().toUpperCase();
  if (!isSystemRole(key) || key === 'ADMIN') return [];
  const found: ModelBreach[] = [];
  for (const [leaf, value] of permissionLeaves(tree)) {
    if (!isGranted(value)) continue;
    if (modelAllows(key, leaf)) continue;
    const family = familyFor(leaf);
    found.push({ leaf, familyId: family.id, familyTitle: family.title, because: family.because });
  }
  return found;
};

/**
 * The sentinel leaves. These are the ones worth naming in a report because
 * each is an administrative act an agent should never reach, and every one of
 * them is granted to AGENT today on all 72 live companies.
 */
export const SENTINEL_LEAVES = [
  'account_setting.access.USER.action.edit',
  'account_setting.access.USER.action.delete',
  'account_setting.access.USER.action.add',
  'account_setting.access.SITE.action.delete',
  'account_setting.access.SITE.action.add',
  'billing.action.change_plan',
  'billing.access.PLAN.action.change_plan',
] as const;

/** Which sentinels a stored tree hands this role. Empty is the target state. */
export const sentinelBreaches = (role: unknown, tree: unknown): string[] => {
  const leaves = permissionLeaves(tree);
  return SENTINEL_LEAVES.filter(
    (leaf) => isGranted(leaves.get(leaf)) && !modelAllows(role, leaf),
  );
};

/* ------------------------------------------------------------------------ */
/* SUPERVISOR                                                                */
/* ------------------------------------------------------------------------ */

/**
 * The row `roles` is missing. Field for field, this is what
 * `RoleResolverService.systemRoles()` loads and fails to find today: it reads
 * only `company_uuid = 'PREDEFINED'`, there is no SUPERVISOR row, so
 * `resolveRequestedRole({ role: "SUPERVISOR" })` answers with the server's own
 * sentence, *"System role SUPERVISOR is not configured on this platform."*
 *
 * `display` is 1 to match AGENT, MANAGER and SUB-ADMIN. ADMIN is the only row
 * with `display` 0, because the account owner is not a role you pick from a
 * list.
 */
/**
 * WHICH TEAM DOES A SUPERVISOR SUPERVISE? Read off the running code, because
 * the reference product and this platform do not agree and the difference is
 * the kind that ships quietly.
 *
 * The reference platform separates Departments from Contact Centers: departments suit smaller
 * operations, contact centers add call monitoring and advanced analytics as
 * volume grows — and Supervisors live on the **contact centre** side ("Contact
 * Center Admins and Supervisors can monitor agent availability... either for
 * individual contact centers or all of the contact centers you manage").
 *
 * This platform has both concepts: ring groups (departments) and call queues.
 * What the eight live files actually do, read on 181:
 *
 *   services/AdminScopeService.js, its own header comment:
 *     "groups   the tenant's departments (`ring_groups` in the tenant database,
 *               read through tenant-api `department/listing`)"
 *     and `member_group_uuids` is filled from that listing.
 *
 * So the running implementation scopes SUPERVISOR to **departments / ring
 * groups**, not to call queues. `services/alerts/QueueAlertService.js` is the
 * single queue-side file, and it does not use the role at all — it matches
 * `/supervisor/` against the *free-text name* of a custom role, which is the
 * stand-in that grew up while the role row was missing. That stand-in has never
 * fired: custom roles whose name contains "supervis" on 181 = **0** (positive
 * control: 16 custom roles exist; negative control "zzqq": 0).
 *
 * THE OWNER HAS DECIDED: attach SUPERVISOR to contact centres (board R-4).
 * That decision cannot be carried out today, and the reason is structural
 * rather than a matter of effort. **There are no contact centres to attach to.**
 * Measured on 181, 20 Sep, every count with a control that discriminates:
 *
 *   tenant databases carrying `ring_groups`           **83**  (control)
 *   tenant databases carrying `call_queues`/`queues`   **0**
 *   tenant databases carrying `call_history`          **83**  (control)
 *   tenant databases carrying an invented table name    **0**  (control)
 *
 *   `ring_groups` columns: uuid, site, name, manager, members(json), extension,
 *   forward_call_actions … — a real structure with a manager and members.
 *   There is no type or discriminator column, so queues are not ring groups
 *   wearing a flag.
 *
 *   tenant-api routes for departments: **7** — listing, upsert, delete, info,
 *   role-based-list, delete-member-status, profile-update-call (control).
 *   tenant-api routes for call queues: **3**, and all three are *reports* —
 *   `report/call-queue/list`, `report/call-queue/series`, `report/call-queue`.
 *   There is no queue create, no queue membership, nothing to be a member of.
 *
 *   FreeSWITCH `autoload_configs/callcenter.conf.xml`: **absent** (control: 33
 *   config files are present in that directory, so the look discriminates).
 *
 * So on this platform a call queue is a **reporting dimension over call
 * history**, not a stored team. Scoping a role to it is not currently possible
 * because there is no membership to read.
 *
 * The nearest existing structure to a contact centre is `coaching_teams`:
 * `coaches(json)`, `trainees(json)`, `record_calls`, `record_screen` — a
 * supervisor and the people they watch, purpose-built. It is present in **50 of
 * 83** tenants (control: `ring_groups` 83), so it is a partial rollout, and it
 * is a coaching structure rather than a routing one.
 *
 * **What this means for the build, stated plainly rather than worked around.**
 * Attaching SUPERVISOR to contact centres is not a role-row change; it needs
 * contact centres to exist first, as a stored team with members. That is a
 * separate and much larger piece of work. Two things follow, and the second is
 * the reason the interim is acceptable:
 *
 *   1. The row below is written to match **what the eight live files already
 *      enforce** — departments / ring groups. Shipping a row whose meaning no
 *      live file implements would produce a role that half-works, which is
 *      worse than today's honest refusal.
 *   2. Re-pointing it later is **one function, not a data migration**. The row,
 *      the permission tree and every rule in this file are silent about which
 *      structure a "group" is; only `AdminScopeService.memberGroups` names
 *      `department/listing`. So the interim does not have to be unpicked.
 *
 * This is on the owner's desk as written, with the blocker named. It is not
 * closed and must not be described as matching the reference product.
 */

export const SUPERVISOR_ROLE_ROW = {
  company_uuid: 'PREDEFINED',
  name: 'SUPERVISOR',
  description:
    'Watches and helps the people in the groups they belong to. Sees their team and ' +
    'their calls, can listen, whisper and take over a live call, and changes no ' +
    'settings and no one\'s details.',
  display: 1,
} as const;

/**
 * The SUPERVISOR tree for one plan, derived from that plan's MANAGER tree.
 *
 * MANAGER is the right template and AGENT is not, for a reason worth stating:
 * a supervisor needs things an agent does not have (the staff list, the
 * team report, the live-call verbs), so deriving from AGENT by addition would
 * mean inventing grants. Deriving from MANAGER by subtraction only ever removes,
 * which is the safe direction and the one `applyRoleModel` guarantees.
 *
 * Passing the plan's ADMIN-equivalent tree would work too, but MANAGER is what
 * `role_features` actually carries: there is no ADMIN row in that table at all
 * (0 of 51), so MANAGER is the widest template that exists per plan.
 */
export const supervisorTreeFrom = (managerTree: unknown): ApplyResult =>
  applyRoleModel('SUPERVISOR', managerTree);

/* ------------------------------------------------------------------------ */
/* The ceiling, restated against the model                                   */
/* ------------------------------------------------------------------------ */

/**
 * The model is ordered: anything SUPERVISOR or AGENT holds, SUB-ADMIN holds;
 * anything SUB-ADMIN holds, MANAGER holds; anything MANAGER holds, ADMIN holds.
 *
 * SUPERVISOR and AGENT are deliberately NOT ordered against each other — a
 * supervisor sees more and an agent does more, and neither contains the other.
 * `roleGuard.js` says the same by putting neither in `ADMIN_ROLES`.
 *
 * This matters for `custom-role-ceiling.ts`: capping a custom role at its parent
 * keeps it inside the model only because the chain below holds. The test asserts
 * it over every family rather than trusting the table to have been written
 * consistently.
 */
export const CONTAINMENT_CHAIN: [SystemRole, SystemRole][] = [
  ['SUB-ADMIN', 'MANAGER'],
  ['MANAGER', 'ADMIN'],
  ['SUPERVISOR', 'SUB-ADMIN'],
  ['AGENT', 'SUB-ADMIN'],
];

/** Every family the wider role does not hold while the narrower one does. The
    model is consistent when this is empty for every pair in the chain. */
export const containmentBreaks = (narrower: SystemRole, wider: SystemRole): string[] =>
  CAPABILITY_FAMILIES.filter(
    (family) => family.holders.includes(narrower) && !family.holders.includes(wider),
  ).map((family) => family.id);

export default applyRoleModel;
