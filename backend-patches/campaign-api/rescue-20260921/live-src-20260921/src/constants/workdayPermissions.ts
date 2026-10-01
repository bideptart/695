{
/* The agent-workday permission keys, in ONE place on this side.
 *
 * The website mirror is src/lib/workday-permissions.ts; the gateway's is
 * default-api src/constants/workdayPermissions.ts. The three files carry the
 * same keys, the same sentences and the same defaults, and a change to one
 * is a change to all three.
 *
 * WHO DECIDES WHAT
 *
 * The role STRING on the request is still the real gate on this platform
 * (never rename a role: ADMIN, MANAGER, SUB-ADMIN, AGENT; SUPER-ADMIN turns
 * up in some checks). This file turns that string into an answer per key:
 *
 *   ADMIN / SUPER-ADMIN   the account owner: everything.
 *   MANAGER / SUB-ADMIN   there is no SUPERVISOR role string today, so these
 *                         two play the supervisor's part: other people's duty
 *                         and the agent reports, never the timers, reasons,
 *                         limits or the lock.
 *   AGENT                 their own duty and their own day.
 *   anything else         a custom role name, a uuid, or nothing - the
 *                         narrowest answer (the AGENT column). The gateway
 *                         resolves a custom role to its parent before
 *                         forwarding, so this is a fallback, not the path.
 *
 * The company's role TREE (a custom role's tick boxes) lives in MySQL on the
 * gateway; campaign-api has no way to read it. So the tree is enforced by the
 * gateway (default-api WorkdayPermissionGuard) for keys it names, and this
 * service enforces the built-in defaults underneath. The tree can therefore
 * only NARROW what reaches here, never widen it.
 *
 * The company lock (section `duty_policy`, `lock_own_status`) is likewise a
 * gateway setting this service cannot read; the gateway refuses duty.own for
 * an AGENT while it is on. `resolveWorkdayPermission` still takes the flag so
 * the rule is written once and the gateway mirror reads the same way. */
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.resolveWorkdayPermission = exports.WORKDAY_REFUSALS = exports.workdayTreePath = exports.WORKDAY_TREE_MODULE = exports.isWorkdayKey = exports.workdayColumnForRole = exports.WORKDAY_DEFAULTS = exports.WORKDAY_SENTENCES = exports.WORKDAY_KEYS = void 0;
exports.WORKDAY_KEYS = [
    "duty.own",
    "duty.others",
    "breaks.reasons.manage",
    "breaks.limits.manage",
    "campaign.timers.manage",
    "reports.agents.view",
    "reports.agents.export",
    "reports.agents.schedule",
    "duty.lock",
];
/* Plain sentences, the same ones the Roles screen shows. */
exports.WORKDAY_SENTENCES = {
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
exports.WORKDAY_DEFAULTS = {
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
/* Which column a role string reads. Only req.user.role is ever passed here -
   never a header the caller wrote. */
const workdayColumnForRole = (role) => {
    const key = String(role ?? "").trim().toUpperCase().replace(/_/g, "-");
    if (key === "ADMIN" || key === "SUPER-ADMIN")
        return "ADMIN";
    if (key === "MANAGER" || key === "SUB-ADMIN" || key === "SUPERVISOR")
        return "SUPERVISOR";
    return "AGENT";
};
exports.workdayColumnForRole = workdayColumnForRole;
const isWorkdayKey = (key) => exports.WORKDAY_KEYS.includes(String(key ?? ""));
exports.isWorkdayKey = isWorkdayKey;
/* Where a key sits in a company's role tree: `agent_workday.action.duty_own`.
   The tree reader splits on dots, so the key's own dots become underscores. */
exports.WORKDAY_TREE_MODULE = "agent_workday";
const workdayTreePath = (key) => `${exports.WORKDAY_TREE_MODULE}.action.${key.replace(/\./g, "_")}`;
exports.workdayTreePath = workdayTreePath;
exports.WORKDAY_REFUSALS = {
    default: "Your role does not allow this.",
    tree: "Your role does not allow this.",
    locked: "Your supervisor sets your status.",
};
/* The one decision, in order: the owner passes everything; the lock refuses
   an agent's own duty; an explicit tree box decides; else the default column. */
const resolveWorkdayPermission = (input) => {
    const column = (0, exports.workdayColumnForRole)(input.role);
    if (column === "ADMIN")
        return { ok: true, reason: "owner" };
    if (input.key === "duty.own" && column === "AGENT" && input.lockOwnStatus) {
        return { ok: false, reason: "locked", message: exports.WORKDAY_REFUSALS.locked };
    }
    if (typeof input.tree === "boolean") {
        return input.tree
            ? { ok: true, reason: "tree" }
            : { ok: false, reason: "tree", message: exports.WORKDAY_REFUSALS.tree };
    }
    return exports.WORKDAY_DEFAULTS[input.key][column]
        ? { ok: true, reason: "default" }
        : { ok: false, reason: "default", message: exports.WORKDAY_REFUSALS.default };
};
exports.resolveWorkdayPermission = resolveWorkdayPermission;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/constants/workdayPermissions.ts?
}