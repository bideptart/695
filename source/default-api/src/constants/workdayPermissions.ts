/* The agent-workday permission keys, in ONE place on this side.
 *
 * Mirrors campaign-api src/constants/workdayPermissions.ts and the website's
 * src/lib/workday-permissions.ts: the same keys, sentences and defaults. A
 * change to one is a change to all three.
 *
 * WHO DECIDES WHAT
 *
 * The role STRING is still the real gate on this platform (never rename a
 * role: ADMIN, MANAGER, SUB-ADMIN, AGENT; SUPER-ADMIN turns up in some
 * checks). Here the string is the caller's RESOLVED system role
 * (RoleResolverService: a custom role reads as its parent), never the
 * free-text users.role column on its own.
 *
 *   ADMIN / SUPER-ADMIN   the account owner: everything.
 *   MANAGER / SUB-ADMIN   the location and group admins read the SUPERVISOR
 *                         column as before: other people's duty and the
 *                         agent reports, never the timers, reasons, limits
 *                         or the lock. Nothing changed for them on 9 Sep.
 *   SUPERVISOR            the same column, with one more gate: changing
 *                         another person's duty (duty.others) also needs the
 *                         company switch duty_policy.supervisor_may_change_duty,
 *                         which ships OFF. A supervisor watches and helps;
 *                         the company decides whether they may also nudge.
 *   AGENT                 their own duty and their own day.
 *   unresolved            the narrowest answer (the AGENT column).
 *
 * This gateway is the one place that can read the company's role TREE
 * (custom_roles.permission and the role_features rows) and the company's
 * settings (the duty lock and the supervisor switch), so it enforces both;
 * campaign-api behind it enforces the same built-in defaults on the role it
 * is forwarded. */

export const WORKDAY_KEYS = [
    "duty.own",
    "duty.others",
    "breaks.reasons.manage",
    "breaks.limits.manage",
    "campaign.timers.manage",
    "reports.agents.view",
    "reports.agents.export",
    "reports.agents.schedule",
    "duty.lock",
] as const;

export type WorkdayKey = (typeof WORKDAY_KEYS)[number];

/* Plain sentences, the same ones the Roles screen shows. */
export const WORKDAY_SENTENCES: Record<WorkdayKey, string> = {
    "duty.own": "May start and end their own shift and take their own breaks",
    "duty.others": "May end another person's shift or change their duty",
    "breaks.reasons.manage": "May add, rename and remove the company's break reasons",
    "breaks.limits.manage": "May set the allowance on a break reason",
    "campaign.timers.manage": "May change the company's campaign timer defaults",
    "reports.agents.view": "May read agent reports for everyone (without it: their own day only)",
    "reports.agents.export": "May export agent reports",
    "reports.agents.schedule": "May schedule agent reports to be sent",
    "duty.lock": "May lock agents out of changing their own duty",
};

export type WorkdayColumn = "AGENT" | "SUPERVISOR" | "ADMIN";

export const WORKDAY_DEFAULTS: Record<WorkdayKey, Record<WorkdayColumn, boolean>> = {
    "duty.own": { AGENT: true, SUPERVISOR: true, ADMIN: true },
    "duty.others": { AGENT: false, SUPERVISOR: true, ADMIN: true },
    "breaks.reasons.manage": { AGENT: false, SUPERVISOR: false, ADMIN: true },
    "breaks.limits.manage": { AGENT: false, SUPERVISOR: false, ADMIN: true },
    "campaign.timers.manage": { AGENT: false, SUPERVISOR: false, ADMIN: true },
    /* AGENT: true here means "their own day"; the report route scopes it. */
    "reports.agents.view": { AGENT: true, SUPERVISOR: true, ADMIN: true },
    "reports.agents.export": { AGENT: false, SUPERVISOR: true, ADMIN: true },
    "reports.agents.schedule": { AGENT: false, SUPERVISOR: false, ADMIN: true },
    "duty.lock": { AGENT: false, SUPERVISOR: false, ADMIN: true },
};

const roleKeyOf = (role: unknown): string => String(role ?? "").trim().toUpperCase().replace(/_/g, "-");

export const workdayColumnForRole = (role: unknown): WorkdayColumn => {
    const key = roleKeyOf(role);
    if (key === "ADMIN" || key === "SUPER-ADMIN") return "ADMIN";
    if (key === "MANAGER" || key === "SUB-ADMIN" || key === "SUPERVISOR") return "SUPERVISOR";
    return "AGENT";
};

/** The SUPERVISOR role itself - not the column, which admins share. Only this
    role is read against the company's supervisor switch. */
export const isSupervisorRole = (role: unknown): boolean => roleKeyOf(role) === "SUPERVISOR";

export const isWorkdayKey = (key: unknown): key is WorkdayKey =>
    (WORKDAY_KEYS as ReadonlyArray<string>).includes(String(key ?? ""));

/* Where a key sits in a company's role tree: `agent_workday.action.duty_own`.
   The tree reader splits on dots, so the key's own dots become underscores. */
export const WORKDAY_TREE_MODULE = "agent_workday";
export const workdayTreePath = (key: WorkdayKey): string =>
    `${WORKDAY_TREE_MODULE}.action.${key.replace(/\./g, "_")}`;

/* The company setting that locks agents out of their own duty, and - in the
   same section - the switch that lets a SUPERVISOR change other people's duty. */
export const DUTY_POLICY_SECTION = "duty_policy";
export const DUTY_LOCK_KEY = "lock_own_status";
export const SUPERVISOR_DUTY_SWITCH_KEY = "supervisor_may_change_duty";

export type WorkdayDecision =
    | { ok: true; reason: "owner" | "default" | "tree" }
    | { ok: false; reason: "default" | "tree" | "locked" | "switch_off"; message: string };

export const WORKDAY_REFUSALS = {
    default: "Your role does not allow this.",
    tree: "Your role does not allow this.",
    locked: "Your supervisor sets your status.",
    switch_off: "Supervisors may not change other people's duty here yet. The account owner can switch it on under Company Rules.",
} as const;

export interface ResolveWorkdayInput {
    role: unknown;
    key: WorkdayKey;
    /* An explicit tick box from the company's role tree, when there is one;
       undefined when the tree does not name the key (the default decides). */
    tree?: boolean | undefined;
    /* duty_policy.lock_own_status: agents may not change their own duty.
       Only duty.own reads it, and only for the AGENT column. */
    lockOwnStatus?: boolean;
    /* duty_policy.supervisor_may_change_duty: the company has switched on the
       supervisor's one write on a person. Only duty.others reads it, and only
       for the SUPERVISOR role - MANAGER / SUB-ADMIN / ADMIN are not gated by
       it. Absent or false = off, which is how it ships. */
    supervisorMayChangeDuty?: boolean;
}

/* The one decision, in order: the owner passes everything; the lock refuses
   an agent's own duty; the switch refuses a supervisor's duty.others while
   it is off (before the tree, so a ticked box cannot open what the company
   has not switched on); an explicit tree box decides; else the default column. */
export const resolveWorkdayPermission = (input: ResolveWorkdayInput): WorkdayDecision => {
    const column = workdayColumnForRole(input.role);
    if (column === "ADMIN") return { ok: true, reason: "owner" };
    if (input.key === "duty.own" && column === "AGENT" && input.lockOwnStatus) {
        return { ok: false, reason: "locked", message: WORKDAY_REFUSALS.locked };
    }
    if (input.key === "duty.others" && isSupervisorRole(input.role) && input.supervisorMayChangeDuty !== true) {
        return { ok: false, reason: "switch_off", message: WORKDAY_REFUSALS.switch_off };
    }
    if (typeof input.tree === "boolean") {
        return input.tree
            ? { ok: true, reason: "tree" }
            : { ok: false, reason: "tree", message: WORKDAY_REFUSALS.tree };
    }
    return WORKDAY_DEFAULTS[input.key][column]
        ? { ok: true, reason: "default" }
        : { ok: false, reason: "default", message: WORKDAY_REFUSALS.default };
};

/* A flag in the duty_policy section as the folded company policy carries it
   (CompanyPolicyService.readPolicy().settings[duty_policy]). `1`/"1"/"true"
   count, because JSON that has been through MySQL and back has arrived in
   those shapes before. Anything else - including an absent section - is off. */
export const readDutyPolicyFlag = (policySettings: unknown, key: string): boolean => {
    const section = policySettings && typeof policySettings === "object"
        ? (policySettings as Record<string, any>)[DUTY_POLICY_SECTION]
        : undefined;
    const value = section && typeof section === "object" ? section[key] : undefined;
    return value === true || value === 1 || value === "1" || value === "true";
};

/* duty_policy.lock_own_status: agents may not change their own duty. */
export const readDutyLock = (policySettings: unknown): boolean => readDutyPolicyFlag(policySettings, DUTY_LOCK_KEY);

/* duty_policy.supervisor_may_change_duty: a SUPERVISOR may change other
   people's duty. Ships off: a company that never touched it has it off. */
export const readSupervisorDutySwitch = (policySettings: unknown): boolean =>
    readDutyPolicyFlag(policySettings, SUPERVISOR_DUTY_SWITCH_KEY);
