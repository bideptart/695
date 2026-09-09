/* The agent-workday permission keys, in ONE place on this side.
 *
 * Mirrors campaign-api src/constants/workdayPermissions.ts and default-api
 * src/constants/workdayPermissions.ts: the same keys, sentences and defaults.
 * A change to one is a change to all three. The server decides; what this
 * file decides is only whether a control is shown, and how it explains
 * itself when it is not.
 *
 * WHO DECIDES WHAT
 *
 * The role STRING is still the real gate on this platform (never rename a
 * role: ADMIN, MANAGER, SUB-ADMIN, AGENT; SUPER-ADMIN turns up in some
 * checks). It reads as three columns:
 *
 *   ADMIN / SUPER-ADMIN   the account owner: everything.
 *   MANAGER / SUB-ADMIN   there is no SUPERVISOR role string today, so these
 *                         two play the supervisor's part: other people's duty
 *                         and the agent reports, never the timers, reasons,
 *                         limits or the lock.
 *   AGENT                 their own duty and their own day.
 *   anything else         a custom role name, a uuid, nothing: the AGENT
 *                         column, unless the role's tree says otherwise.
 *
 * A company's own role (Roles › Add role) can name these keys under the
 * "Agent workday" group; an explicit tick box there wins over the column.
 * Both servers read the same box: the gateway from the role tree, and
 * campaign-api from the parent role the gateway resolved.
 *
 * THE LOCK
 *
 * Company › Duty policy holds one switch: "Agents may change their own duty".
 * Off, an AGENT's duty.own is refused (the header chip goes read-only with
 * the sentence below) and their supervisor sets it. Supervisors and the
 * owner are never locked. */

import { extractPlanFeatures } from '@/hooks/rbac';

export const WORKDAY_KEYS = [
  'duty.own',
  'duty.others',
  'breaks.reasons.manage',
  'breaks.limits.manage',
  'campaign.timers.manage',
  'reports.agents.view',
  'reports.agents.export',
  'reports.agents.schedule',
  'duty.lock',
] as const;

export type WorkdayKey = (typeof WORKDAY_KEYS)[number];

/* Plain sentences: the Roles screen shows these beside the tick boxes. */
export const WORKDAY_SENTENCES: Record<WorkdayKey, string> = {
  'duty.own': 'May start and end their own shift and take their own breaks',
  'duty.others': "May end another person's shift or change their duty",
  'breaks.reasons.manage': "May add, rename and remove the company's break reasons",
  'breaks.limits.manage': 'May set the allowance on a break reason',
  'campaign.timers.manage': "May change the company's campaign timer defaults",
  'reports.agents.view': 'May read agent reports for everyone (without it: their own day only)',
  'reports.agents.export': 'May export agent reports',
  'reports.agents.schedule': 'May schedule agent reports to be sent',
  'duty.lock': 'May lock agents out of changing their own duty',
};

export type WorkdayColumn = 'AGENT' | 'SUPERVISOR' | 'ADMIN';

export const WORKDAY_DEFAULTS: Record<WorkdayKey, Record<WorkdayColumn, boolean>> = {
  'duty.own': { AGENT: true, SUPERVISOR: true, ADMIN: true },
  'duty.others': { AGENT: false, SUPERVISOR: true, ADMIN: true },
  'breaks.reasons.manage': { AGENT: false, SUPERVISOR: false, ADMIN: true },
  'breaks.limits.manage': { AGENT: false, SUPERVISOR: false, ADMIN: true },
  'campaign.timers.manage': { AGENT: false, SUPERVISOR: false, ADMIN: true },
  /* AGENT: true means "their own day"; the report route scopes it. */
  'reports.agents.view': { AGENT: true, SUPERVISOR: true, ADMIN: true },
  'reports.agents.export': { AGENT: false, SUPERVISOR: true, ADMIN: true },
  'reports.agents.schedule': { AGENT: false, SUPERVISOR: false, ADMIN: true },
  'duty.lock': { AGENT: false, SUPERVISOR: false, ADMIN: true },
};

export const workdayColumnForRole = (role: unknown): WorkdayColumn => {
  const key = String(role ?? '')
    .trim()
    .toUpperCase()
    .replace(/_/g, '-');
  if (key === 'ADMIN' || key === 'SUPER-ADMIN') return 'ADMIN';
  if (key === 'MANAGER' || key === 'SUB-ADMIN') return 'SUPERVISOR';
  return 'AGENT';
};

export const isWorkdayKey = (key: unknown): key is WorkdayKey =>
  (WORKDAY_KEYS as ReadonlyArray<string>).includes(String(key ?? ''));

/* ---- The role tree ------------------------------------------------------ */

/* The keys live in a role's tree as `agent_workday.action.duty_own`: the
   tree reader splits on dots, so a key's own dots become underscores. */
export const WORKDAY_TREE_MODULE = 'agent_workday';
export const WORKDAY_TREE_MODULE_LABEL = 'Agent workday';

export const workdayTreeLeaf = (key: WorkdayKey): string => key.replace(/\./g, '_');
export const workdayTreePath = (key: WorkdayKey): string =>
  `${WORKDAY_TREE_MODULE}.action.${workdayTreeLeaf(key)}`;

/* Tree path -> sentence, for the Roles screen's labels. */
export const WORKDAY_TREE_LABELS: Record<string, string> = Object.fromEntries(
  WORKDAY_KEYS.map((key) => [workdayTreePath(key), WORKDAY_SENTENCES[key]]),
);

/* The group as it appears in a company's plan tree - which it never does,
   because it is not a plan feature: everybody has a workday. The Roles
   screens merge this in so the boxes can be ticked; the tree that is saved
   then carries `agent_workday.action.*` like any other module. */
export const workdayTreeGroup = (): Record<string, any> => ({
  IS_SHOW: true,
  action: Object.fromEntries(WORKDAY_KEYS.map((key) => [workdayTreeLeaf(key), true])),
});

export const withWorkdayGroup = (planFeatures: unknown): Record<string, any> => {
  const base =
    planFeatures && typeof planFeatures === 'object' && !Array.isArray(planFeatures)
      ? (planFeatures as Record<string, any>)
      : {};
  return { ...base, [WORKDAY_TREE_MODULE]: workdayTreeGroup() };
};

/* The boolean at a tree path, or undefined when the tree does not reach one.
   `1`/`0` and "true"/"false" count, because JSON that has been through
   MySQL and back has arrived in those shapes before. */
export const readTreeBox = (tree: unknown, path: string): boolean | undefined => {
  let node: any = tree;
  for (const part of path.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return undefined;
    node = node[part];
  }
  if (typeof node === 'boolean') return node;
  if (node === 1 || node === '1' || node === 'true') return true;
  if (node === 0 || node === '0' || node === 'false') return false;
  return undefined;
};

/* ---- The decision ------------------------------------------------------- */

export type WorkdayDecision =
  | { ok: true; reason: 'owner' | 'default' | 'tree' }
  | { ok: false; reason: 'default' | 'tree' | 'locked'; message: string };

export const WORKDAY_REFUSALS = {
  default: 'Your role does not allow this.',
  tree: 'Your role does not allow this.',
  locked: 'Your supervisor sets your status.',
} as const;

export interface ResolveWorkdayInput {
  role: unknown;
  key: WorkdayKey;
  tree?: boolean | undefined;
  lockOwnStatus?: boolean;
}

/* In order: the owner passes everything; the lock refuses an agent's own
   duty; an explicit tree box decides; else the role's column. */
export const resolveWorkdayPermission = (input: ResolveWorkdayInput): WorkdayDecision => {
  const column = workdayColumnForRole(input.role);
  if (column === 'ADMIN') return { ok: true, reason: 'owner' };
  if (input.key === 'duty.own' && column === 'AGENT' && input.lockOwnStatus) {
    return { ok: false, reason: 'locked', message: WORKDAY_REFUSALS.locked };
  }
  if (typeof input.tree === 'boolean') {
    return input.tree
      ? { ok: true, reason: 'tree' }
      : { ok: false, reason: 'tree', message: WORKDAY_REFUSALS.tree };
  }
  return WORKDAY_DEFAULTS[input.key][column]
    ? { ok: true, reason: 'default' }
    : { ok: false, reason: 'default', message: WORKDAY_REFUSALS.default };
};

/* ---- The signed-in person ----------------------------------------------- */

/* What `useUser()` hands back: `user.user_info` carries the role string and,
   for a custom role, its tree. The order the tree is read in is the one
   hooks/rbac.tsx uses, so a screen and a guard cannot disagree. */
export interface WorkdayUserLike {
  user_info?: {
    role?: string | null;
    custom_role_data?: { permission?: unknown } | null;
    role_data?: { permission?: unknown } | null;
    permission?: unknown;
  } | null;
}

export const workdayTreeOf = (user: WorkdayUserLike | null | undefined): Record<string, any> => {
  const info = user?.user_info;
  const raw = info?.custom_role_data?.permission ?? info?.role_data?.permission ?? info?.permission;
  return extractPlanFeatures(raw);
};

export interface CanOptions {
  /* duty_policy.lock_own_status, when the caller has read it. */
  lockOwnStatus?: boolean;
}

export const decideFor = (
  user: WorkdayUserLike | null | undefined,
  key: WorkdayKey,
  options: CanOptions = {},
): WorkdayDecision =>
  resolveWorkdayPermission({
    role: user?.user_info?.role,
    key,
    tree: readTreeBox(workdayTreeOf(user), workdayTreePath(key)),
    lockOwnStatus: options.lockOwnStatus,
  });

/* "May this person do `key`?" - the one question every screen asks. */
export const can = (
  user: WorkdayUserLike | null | undefined,
  key: WorkdayKey,
  options: CanOptions = {},
): boolean => decideFor(user, key, options).ok;

/* ---- The company lock: section `duty_policy` ---------------------------- */

export const DUTY_POLICY_SECTION = 'duty_policy';

export interface DutyPolicy {
  schema_version: 1;
  /* True = agents may NOT change their own duty; their supervisor sets it. */
  lock_own_status: boolean;
}

export const DEFAULT_DUTY_POLICY: DutyPolicy = { schema_version: 1, lock_own_status: false };

export const normaliseDutyPolicy = (raw: unknown): DutyPolicy => {
  const value = raw && typeof raw === 'object' ? (raw as any).lock_own_status : undefined;
  return {
    schema_version: 1,
    lock_own_status: value === true || value === 1 || value === '1' || value === 'true',
  };
};

/* The sentence the read-only chip shows an agent under the lock. */
export const LOCKED_SENTENCE = WORKDAY_REFUSALS.locked;
