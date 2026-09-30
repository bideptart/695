"use strict";
/* plan-entitlement-guard
 *
 * Does the company's PLAN include the module this route belongs to? Until now that
 * question was asked only in the browser (57 route guards); the API asked what the
 * caller's ROLE allowed and never what the company had bought. This is the server-side
 * half, run from AuthMiddleware once the company is known, on every authenticated
 * request.
 *
 * REPORT MODE unless PLAN_ENFORCE=enforce: it writes one log line per request it would
 * have refused and lets the request through. Read a week of those lines before enforcing.
 *
 * What it reads: the company's own entitlement map (companies.plan_features, carried on
 * req.auth), falling back to the plan's map (plans.features) when the company has none.
 * Same parser and reader as the role guard (helpers/permissionTree).
 *
 * What it never does: refuse on an ABSENT key or a missing tree. The maps are uneven
 * across older plans; refusing on absence would be a guess, so absence is logged with
 * its own reason and allowed, in both modes. Only an explicit `false` can refuse.
 * Any error inside the check falls towards allowing the request, and is logged once.
 *
 * Mirrored in src/helpers/PlanEntitlementGuard.ts.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.planEntitlementCheck = exports.decide = exports.keyFor = exports.MODULE_BY_PREFIX = void 0;
const permissionTree_1 = require("./permissionTree");
const Plan_1 = require("../models/Plan");

/* Route prefix -> the plan key that must be true. Longest prefix wins. A prefix matches
   only at a path boundary ("/api/ai" matches "/api/ai/x", never "/api/aix").
   /api/calls (the campaign router's second mount) is deliberately NOT listed yet: the
   report will show whether ordinary calling uses it before it is tied to campaigns. */
const MODULE_BY_PREFIX = [
    ["/api/campaign", "campaign.IS_SHOW"],
    ["/api/ai", "ai.IS_SHOW"],
    ["/api/v2/ai", "ai.IS_SHOW"],
    ["/api/livekit", "ai.IS_SHOW"],
    ["/api/video", "video.IS_SHOW"],
    ["/api/video-meeting", "video.IS_SHOW"],
    ["/api/omni", "omni_channel.IS_SHOW"],
    ["/api/call-queue", "phone_system_action.access.QUEUE"],
    ["/api/crm", "integration.IS_SHOW"],
    ["/api/zapier", "integration.IS_SHOW"],
    ["/api/fax", "messages.access.FAX"],
].sort((a, b) => b[0].length - a[0].length);
exports.MODULE_BY_PREFIX = MODULE_BY_PREFIX;

function keyFor(path) {
    const p = String(path || "").split("?")[0];
    for (const [prefix, key] of MODULE_BY_PREFIX) {
        if (p === prefix || p.startsWith(prefix + "/")) return key;
    }
    return null;
}
exports.keyFor = keyFor;

/* Pure: the verdict for one tree and key. */
function decide(tree, key) {
    if (!tree || Object.keys(tree).length === 0) return { ok: true, reason: "no_tree" };
    const value = permissionTree_1.readPermission(tree, key);
    if (value === true) return { ok: true, reason: "granted" };
    if (value === false) return { ok: false, reason: "not_on_plan", message: "This is not included in your plan." };
    return { ok: true, reason: "absent" };
}
exports.decide = decide;

const planCache = new Map(); // plan_uuid -> { at, tree }
const PLAN_TTL_MS = 60 * 1000;

async function planTree(planUuid) {
    if (!planUuid) return null;
    const hit = planCache.get(planUuid);
    if (hit && Date.now() - hit.at < PLAN_TTL_MS) return hit.tree;
    const plan = await Plan_1.default.findOne({ where: { uuid: planUuid }, attributes: ["uuid", "features"] });
    const tree = permissionTree_1.unwrapPlanFeatures(plan ? plan.features : null);
    planCache.set(planUuid, { at: Date.now(), tree });
    return tree;
}

let warnedOnce = false;

/* null = carry on; otherwise the express response already sent (enforce mode, 403). */
async function planEntitlementCheck(req, res) {
    try {
        const auth = req.auth;
        if (!auth || !auth.company_uuid) return null;
        const type = String(auth.type || "");
        if (type === "guest" || type === "aiBot") return null;
        const route = `${req.method} ${String(req.originalUrl || req.url || "").split("?")[0]}`;
        const key = keyFor(String(req.originalUrl || req.url || ""));
        if (!key) return null;

        let source = "company";
        let tree = permissionTree_1.unwrapPlanFeatures(auth.plan_features);
        if (!tree || Object.keys(tree).length === 0) {
            source = "plan";
            tree = await planTree(auth.plan_uuid);
        }
        const verdict = decide(tree, key);
        const mode = permissionTree_1.permissionMode(process.env.PLAN_ENFORCE);
        if (verdict.ok && verdict.reason === "granted") return null;

        const line = JSON.stringify({
            company: auth.company_uuid, plan: auth.plan_uuid || null, user: auth.uuid || null,
            key, route, reason: verdict.reason, source, mode,
        });
        if (verdict.ok) {
            // absent key or no tree: allowed in every mode, but say so - this is the data
            // that decides what "enforce" may ever mean for these cases.
            console.warn("planGuard: allowed, key not decided by the plan", line);
            return null;
        }
        const outcome = permissionTree_1.applyMode({ ok: false, message: verdict.message }, mode, key);
        if (outcome.pass) {
            console.warn("planGuard: report mode, would have refused", line);
            return null;
        }
        console.warn("planGuard: refused", line);
        return res.status(outcome.status).json(outcome.body);
    } catch (e) {
        if (!warnedOnce) {
            warnedOnce = true;
            console.error("planGuard: check failed, allowing the request:", e && e.message);
        }
        return null;
    }
}
exports.planEntitlementCheck = planEntitlementCheck;
