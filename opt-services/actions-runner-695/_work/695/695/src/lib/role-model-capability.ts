/* Does the live server carry the C1 role model yet, or does it not?
 *
 * The server half of C1/C2/C3/C6/PE-5 is written, tested and NOT DEPLOYED
 * (backend-patches/c1-role-model/README.md). So every control this lane wires
 * has two lives: read-only while the server cannot obey it, and a real save
 * once it can. This module is the one place that decides which life a screen
 * is living, so four screens cannot disagree about it.
 *
 * THE RULE: absent unless the server says present. A missing field, a 404, a
 * 501, a network failure and an unreadable payload all mean the same thing —
 * not there yet — because a control that looks like it saved and did not is
 * worse than one that says it cannot.
 *
 * Pure: no request, no React, so the tests can drive every branch.
 */

/** The four things the undeployed server half adds. */
export type RoleModelFeature =
    | "office_scope" /* is_admin + admin_office_ids on a person (C3) */
    | "per_company_roles" /* a company may hold its own roles row (C1) */
    | "membership_roles" /* a role on each group membership (C1 axis 2) */
    | "supervisor_duty_switch"; /* supervisors_may_change_duty on a queue (PE-5) */

export const ROLE_MODEL_FEATURES: ReadonlyArray<RoleModelFeature> = [
    "office_scope",
    "per_company_roles",
    "membership_roles",
    "supervisor_duty_switch",
];

export type RoleModelCapability = Record<RoleModelFeature, boolean>;

/** What every screen gets today, and what a failed probe returns. */
export const NO_ROLE_MODEL: RoleModelCapability = {
    office_scope: false,
    per_company_roles: false,
    membership_roles: false,
    supervisor_duty_switch: false,
};

/** The honesty label. Removed only after an auditor has CONFIRMED the
    behaviour live — never in the same change that turns the server on. */
export const UNAVAILABLE_LABEL = "Available after the next release";

/** The field the server will answer with. Named here so the probe and the
    reader cannot drift. */
export const CAPABILITY_FIELD = "role_model";

const isObject = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);

/** Only a real boolean true is a yes. "true", 1 and "yes" are not. */
const isYes = (v: unknown): boolean => v === true;

/* The places a server might hang the block, innermost first. Axios wraps the
   body twice on this platform (data.data.result), so a reader that only knew
   the top level would call a present server absent. */
const at = (raw: unknown, path: string[]): unknown => {
    let node: unknown = raw;
    for (const key of path) {
        if (!isObject(node)) return undefined;
        node = node[key];
    }
    return node;
};

const CAPABILITY_PATHS: ReadonlyArray<string[]> = [
    [CAPABILITY_FIELD],
    ["capabilities", CAPABILITY_FIELD],
    ["data", "capabilities", CAPABILITY_FIELD],
    ["data", "data", "capabilities", CAPABILITY_FIELD],
    ["data", "data", "result", "capabilities", CAPABILITY_FIELD],
];

/**
 * Read the capability block off whatever the server sent. Anything this
 * cannot read is NO_ROLE_MODEL, never a guess.
 */
export function readRoleModelCapability(raw: unknown): RoleModelCapability {
    for (const path of CAPABILITY_PATHS) {
        const block = at(raw, path);
        if (isObject(block)) {
            const out = { ...NO_ROLE_MODEL };
            for (const feature of ROLE_MODEL_FEATURES) out[feature] = isYes(block[feature]);
            return out;
        }
    }
    return { ...NO_ROLE_MODEL };
}

/** A thrown request means the server cannot do it. Every error is the same
    answer, so a screen never has to enumerate status codes. */
export function capabilityFromProbeError(_error: unknown): RoleModelCapability {
    return { ...NO_ROLE_MODEL };
}

/** True when nothing on this screen can be saved for real yet. */
export const nothingEnforcedYet = (capability: RoleModelCapability): boolean =>
    ROLE_MODEL_FEATURES.every((feature) => capability[feature] === false);

/* ------------------------------------------------------------------ */
/* Refusals                                                            */
/* ------------------------------------------------------------------ */

const statusOf = (error: unknown): number | null => {
    const direct = at(error, ["status"]);
    if (typeof direct === "number") return direct;
    const nested = at(error, ["response", "status"]);
    return typeof nested === "number" ? nested : null;
};

/** The server said no, as opposed to the server not being there. */
export const isRefusal = (error: unknown): boolean => statusOf(error) === 403;

/** Who actually holds this power, per control. Named so the refusal can say
    it rather than leaving somebody guessing who to ask. */
export const WHO_CAN = {
    office_scope: "the account owner or an account admin can",
    per_company_roles: "the account owner or an account admin can",
    account_owner: "only the account owner can",
    membership_roles: "an admin of this group can",
    supervisor_duty_switch: "an admin of this contact centre can",
} as const;

/**
 * A 403 in the words the owner asked for. The server's own message wins when
 * it sent one, because it knows the real reason.
 */
export function refusalMessage(error: unknown, whoCan: string): string {
    const sent = at(error, ["response", "data", "message"]);
    if (typeof sent === "string" && sent.trim()) return sent.trim();
    return `You don't have permission to change this — ${whoCan}.`;
}

/** What an error should put on screen: a refusal, or something to retry. */
export function describeError(error: unknown, whoCan: string): { refused: boolean; message: string } {
    if (isRefusal(error)) return { refused: true, message: refusalMessage(error, whoCan) };
    const sent = at(error, ["response", "data", "message"]);
    return {
        refused: false,
        message: typeof sent === "string" && sent.trim() ? sent.trim() : "That could not be saved. Try again.",
    };
}

export default readRoleModelCapability;
