"use strict";
/* Reading a role's permission tree - the pure part.
 *
 * An administrator builds a tree of tick-boxes for a role (Roles > Add role).
 * The website reads that tree to decide which buttons and pages to show. Until
 * now no server route read it at all, so every tick-box was decorative: a
 * person could untick "delete people" in the browser and still send the delete
 * request by hand. This file is the server's reader of the same tree.
 *
 * THE TREE. What the website saves (`roles/add-new-role/index.tsx`) is
 *
 *   { plan_features: { account_setting: { access: { USER: { action: { view, add,
 *     edit, delete, ... } } } }, reports: { action: { call, sms,
 *     call_recording_listen } }, phone_system_action: { access: {...},
 *     action: { view, add, ... } }, ... } }
 *
 * and the website reads it by walking a dotted path
 * (`router/protected-route.tsx`): `account_setting.access.USER.action.edit`
 * means plan_features → account_setting → access → USER → action → edit. Only
 * the boolean at the end counts. A missing key is NOT permission - the website
 * says the same in so many words - so a role that never had the key is refused,
 * not waved through.
 *
 * WHERE THE TREE COMES FROM (services/PermissionTreeService.ts loads, this file
 * only chooses and reads):
 *   custom role      -> custom_roles.permission                 (its own tree)
 *   system role      -> role_features.permission for the company's plan,
 *                       else roles.permission on the PREDEFINED row,
 *                       else users.permission on the person,
 *                       else role_features.permission for the platform's
 *                       default plan (what PlansController seeds)
 *   ADMIN            -> no tree needed: the account owner passes everything,
 *                       exactly as the website gives ADMIN the whole plan tree.
 *   nothing resolves -> refused. Fail closed.
 *
 * That order is the website's (`hooks/rbac.tsx`: custom_role_data.permission ??
 * role_data.permission ?? users.permission) with the default-plan tree added
 * at the end so a system role on a plan that never got its rows seeded is not
 * locked out of everything.
 *
 * SELF VERSUS OTHER. A route that acts on a person (edit) is asked twice: is
 * the caller acting on their own record? If the tree carries an explicit
 * `<...>.action.self` boolean it decides; the trees seeded today do not, and
 * then acting on yourself is always allowed - the People rules
 * (helpers/roleGuard.ts) already say editing yourself needs no administrator.
 *
 * REPORT / ENFORCE. Same two modes as CompanyPolicyLock: `report` (the default)
 * writes a log line saying what would have been refused; `enforce` refuses.
 *
 * Everything here is pure: no database, no express, no imports.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DENY_MESSAGES = exports.selfKeyFor = exports.hasPermissionKey = exports.keyPath = exports.isNonEmptyTree = void 0;
exports.peelPlanFeatures = peelPlanFeatures;
exports.unwrapPlanFeatures = unwrapPlanFeatures;
exports.selectTree = selectTree;
exports.readPermission = readPermission;
exports.evaluatePermission = evaluatePermission;
exports.permissionMode = permissionMode;
exports.applyMode = applyMode;
exports.clampTreeToPlan = clampTreeToPlan;
const asObject = (value) => {
    if (typeof value === "string") {
        try {
            return asObject(JSON.parse(value));
        }
        catch (error) {
            return {};
        }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
};
/** Is this something with at least one key in it, once parsed? */
const isNonEmptyTree = (value) => Object.keys(asObject(value)).length > 0;
exports.isNonEmptyTree = isNonEmptyTree;
/** Parse and unwrap `plan_features` up to three levels; nothing else changed. */
function peelPlanFeatures(source) {
    let current = asObject(source);
    for (let depth = 0; depth < 3 && "plan_features" in current; depth += 1) {
        current = asObject(current.plan_features);
    }
    return current;
}
/**
 * The module map the keys are written against. Mirrors the website's
 * `extractPlanFeatures`: parse a JSON string, unwrap `plan_features` up to
 * three levels (company trees are `plan_features.plan_features`, role trees
 * `permission.plan_features`), and let the misspelled `wishper` key answer for
 * `whisper` in older custom roles.
 */
function unwrapPlanFeatures(source) {
    const current = peelPlanFeatures(source);
    const monitoring = asObject(current.monitoring_features);
    const actions = asObject(monitoring.action);
    if (!("whisper" in actions) && "wishper" in actions) {
        return Object.assign(Object.assign({}, current), { monitoring_features: Object.assign(Object.assign({}, monitoring), { action: Object.assign(Object.assign({}, actions), { whisper: actions.wishper }) }) });
    }
    return current;
}
/**
 * First candidate that holds a non-empty tree, in the order given. `none`
 * when nothing does. The caller lists candidates in the resolution order
 * described at the top of this file.
 */
function selectTree(candidates) {
    for (const candidate of candidates) {
        if ((0, exports.isNonEmptyTree)(candidate.tree)) {
            return { source: candidate.source, tree: unwrapPlanFeatures(candidate.tree) };
        }
    }
    return { source: "none", tree: null };
}
/** Split "a.b.c" into ["a","b","c"], dropping empty segments. */
const keyPath = (key) => String(key !== null && key !== void 0 ? key : "")
    .split(".")
    .map((part) => part.trim())
    .filter(Boolean);
exports.keyPath = keyPath;
/**
 * The boolean at the end of a dotted path, or undefined when the path does not
 * reach a boolean. Case-sensitive, exactly like the website's reader. `1`/`0`
 * and "true"/"false" are read as booleans because JSON that has been through
 * MySQL and back has arrived in those shapes before.
 */
function readPermission(tree, key) {
    const parts = (0, exports.keyPath)(key);
    if (!tree || parts.length === 0)
        return undefined;
    let node = tree;
    for (const part of parts) {
        if (!node || typeof node !== "object" || !(part in node))
            return undefined;
        node = node[part];
    }
    if (typeof node === "boolean")
        return node;
    if (node === 1 || node === "1" || node === "true")
        return true;
    if (node === 0 || node === "0" || node === "false")
        return false;
    return undefined;
}
const hasPermissionKey = (tree, key) => readPermission(tree, key) !== undefined;
exports.hasPermissionKey = hasPermissionKey;
/** `a.b.c.edit` -> `a.b.c.self`: the sibling key that would govern "on myself". */
const selfKeyFor = (key) => {
    const parts = (0, exports.keyPath)(key);
    if (parts.length === 0)
        return "self";
    parts[parts.length - 1] = "self";
    return parts.join(".");
};
exports.selfKeyFor = selfKeyFor;
exports.DENY_MESSAGES = {
    unresolved_role: "Your role could not be determined, so this was not allowed. Ask an administrator to check your account.",
    no_tree: "Your role has no permissions set up, so this was not allowed. Ask an administrator to check the role.",
    refused: "Your role does not allow this.",
    missing: "Your role does not allow this.",
};
/**
 * The one decision. In order:
 *   1. ADMIN passes everything.
 *   2. No role and no tree: refused (unresolved).
 *   3. Acting on yourself: an explicit self key in the tree decides, else allowed.
 *   4. No tree: refused.
 *   5. The key must be present and true.
 */
function evaluatePermission(input) {
    var _a;
    const { systemRole, tree, key, isSelf = false } = input;
    const selfKey = (_a = input.selfKey) !== null && _a !== void 0 ? _a : (0, exports.selfKeyFor)(key);
    if (systemRole === "ADMIN")
        return { ok: true, reason: "owner" };
    if (!systemRole && !(0, exports.isNonEmptyTree)(tree)) {
        return { ok: false, reason: "unresolved_role", message: exports.DENY_MESSAGES.unresolved_role };
    }
    if (isSelf) {
        const own = readPermission(tree, selfKey);
        if (own === undefined)
            return { ok: true, reason: "self" };
        return own
            ? { ok: true, reason: "self_key" }
            : { ok: false, reason: "refused", message: exports.DENY_MESSAGES.refused };
    }
    if (!(0, exports.isNonEmptyTree)(tree)) {
        return { ok: false, reason: "no_tree", message: exports.DENY_MESSAGES.no_tree };
    }
    const value = readPermission(tree, key);
    if (value === true)
        return { ok: true, reason: "granted" };
    if (value === false)
        return { ok: false, reason: "refused", message: exports.DENY_MESSAGES.refused };
    return { ok: false, reason: "missing", message: exports.DENY_MESSAGES.missing };
}
/** PERMISSION_ENFORCE: "enforce" refuses; anything else (or unset) reports. */
function permissionMode(raw) {
    return String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "enforce" ? "enforce" : "report";
}
/** What the middleware does with a decision under a mode. Takes any decision
    of the {ok, message} shape, so the scope decision (helpers/adminScope.ts)
    goes through the same switch. */
function applyMode(decision, mode, key) {
    if (decision.ok)
        return { pass: true, log: false };
    if (mode === "enforce") {
        return { pass: false, status: 403, body: { success: false, message: decision.message, permission: key } };
    }
    return { pass: true, log: true };
}
/* ------------------------------------------------------------------ clamp */
/** The shapes readPermission accepts as a boolean leaf. */
const isBooleanLeaf = (value) => typeof value === "boolean" ||
    value === 1 || value === 0 ||
    value === "1" || value === "0" ||
    value === "true" || value === "false";
const isTrueLeaf = (value) => value === true || value === 1 || value === "1" || value === "true";
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
/* Older custom roles spell whisper "wishper" (see unwrapPlanFeatures). When
   the plan is read for a leaf, the other spelling answers for it too, so a
   role saved under either spelling clamps against the plan correctly. */
const LEAF_ALIASES = { whisper: "wishper", wishper: "whisper" };
const planLeaf = (planNode, key) => {
    if (!isPlainObject(planNode))
        return undefined;
    if (key in planNode)
        return planNode[key];
    const alias = LEAF_ALIASES[key];
    return alias && alias in planNode ? planNode[alias] : undefined;
};
/**
 * A role can never grant more than the company's plan includes.
 *
 * WHY HERE. Of the three reference products, two keep the licence (what the
 * company pays for) separate from the role (what a person may do) and one
 * folds them together; none of the three lets a role grant a thing the plan
 * does not include. Before this the save route stored whatever tree the
 * browser sent, so a hand-made request could tick "call recording" on a plan
 * without it, and the stored tree would say yes. Clamping on save keeps the
 * stored tree honest: the guard (evaluatePermission) reads a custom role's
 * own tree and nothing else, and it never has to re-derive the plan ceiling
 * at request time. The website already only offers the plan's boxes; this is
 * the server saying the same thing.
 *
 * THE RULE. Both trees are walked together. A boolean leaf in the request is
 * kept only when the same path is true in the plan; a true leaf the plan does
 * not carry, or carries as false, is set to false and its path reported.
 * False leaves pass unchanged (they grant nothing). Anything that is not a
 * boolean leaf - nested objects, arrays, strings - is copied as it came, so
 * the tree keeps the shape the website saved and expects to read back. Set
 * false rather than deleted for the same reason: the website treats a missing
 * key and a false key alike ("a missing key is NOT permission"), and keeping
 * the key keeps the tick box on the screen.
 *
 * The caller peels both trees to the module map first (peelPlanFeatures /
 * unwrapPlanFeatures) so the paths reported are the website's dotted keys,
 * e.g. account_setting.access.USER.action.delete. Pure: no I/O.
 */
function clampTreeToPlan(requested, plan) {
    const dropped = [];
    const walk = (node, planNode, prefix) => {
        const out = {};
        for (const key of Object.keys(node)) {
            const value = node[key];
            const path = [...prefix, key];
            if (isPlainObject(value)) {
                out[key] = walk(value, planLeaf(planNode, key), path);
            }
            else if (isBooleanLeaf(value)) {
                if (isTrueLeaf(value) && !isTrueLeaf(planLeaf(planNode, key))) {
                    out[key] = false;
                    dropped.push(path.join("."));
                }
                else {
                    out[key] = value;
                }
            }
            else {
                out[key] = value;
            }
        }
        return out;
    };
    const requestedTree = isPlainObject(requested) ? requested : asObject(requested);
    const planTree = isPlainObject(plan) ? plan : asObject(plan);
    return { tree: walk(requestedTree, planTree, []), dropped };
}
