/* plan-entitlement-guard
 *
 * Does the company's PLAN include the module this route belongs to? Until now that
 * question was asked only in the browser (57 route guards); the API asked what the
 * caller's ROLE allowed and never what the company had bought. This is the server-side
 * half, run from AuthMiddleware once the company is known, on every authenticated request.
 *
 * REPORT MODE unless PLAN_ENFORCE=enforce: one log line per request it would have refused,
 * and the request goes through. Read a week of those lines before enforcing.
 *
 * Reads the company's own entitlement map (companies.plan_features, on req.auth), falling
 * back to the plan's map (plans.features). Same parser and reader as the role guard.
 * Never refuses on an ABSENT key or a missing tree - the maps are uneven across older
 * plans, so absence is logged with its own reason and allowed, in both modes. Only an
 * explicit `false` can refuse. Any error inside the check allows the request.
 *
 * dist/helpers/PlanEntitlementGuard.js is the hand-written compiled twin of this file.
 */
import { Response } from "express";
import Plan from "@/models/Plan";
import { applyMode, permissionMode, readPermission, unwrapPlanFeatures, PermissionTree } from "@/helpers/permissionTree";

/* Route prefix -> the plan key that must be true. Longest prefix wins, at a path boundary.
   /api/calls (the campaign router's second mount) is deliberately NOT listed yet: the report
   will show whether ordinary calling uses it before it is tied to campaigns. */
export const MODULE_BY_PREFIX: Array<[string, string]> = ([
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
] as Array<[string, string]>).sort((a, b) => b[0].length - a[0].length);

export function keyFor(path: string): string | null {
    const p = String(path || "").split("?")[0];
    for (const [prefix, key] of MODULE_BY_PREFIX) {
        if (p === prefix || p.startsWith(prefix + "/")) return key;
    }
    return null;
}

export type PlanVerdict = { ok: true; reason: "granted" | "absent" | "no_tree" } | { ok: false; reason: "not_on_plan"; message: string };

/* Pure: the verdict for one tree and key. */
export function decide(tree: PermissionTree | null | undefined, key: string): PlanVerdict {
    if (!tree || Object.keys(tree).length === 0) return { ok: true, reason: "no_tree" };
    const value = readPermission(tree, key);
    if (value === true) return { ok: true, reason: "granted" };
    if (value === false) return { ok: false, reason: "not_on_plan", message: "This is not included in your plan." };
    return { ok: true, reason: "absent" };
}

const planCache = new Map<string, { at: number; tree: PermissionTree | null }>();
const PLAN_TTL_MS = 60 * 1000;

async function planTree(planUuid: unknown): Promise<PermissionTree | null> {
    const id = String(planUuid || "");
    if (!id) return null;
    const hit = planCache.get(id);
    if (hit && Date.now() - hit.at < PLAN_TTL_MS) return hit.tree;
    const plan: any = await Plan.findOne({ where: { uuid: id }, attributes: ["uuid", "features"] });
    const tree = unwrapPlanFeatures(plan ? plan.features : null);
    planCache.set(id, { at: Date.now(), tree });
    return tree;
}

let warnedOnce = false;

/* null = carry on; otherwise the express response already sent (enforce mode, 403). */
export async function planEntitlementCheck(req: any, res: Response): Promise<Response | null> {
    try {
        const auth = req.auth;
        if (!auth || !auth.company_uuid) return null;
        const type = String(auth.type || "");
        if (type === "guest" || type === "aiBot") return null;
        const url = String(req.originalUrl || req.url || "");
        const route = `${req.method} ${url.split("?")[0]}`;
        const key = keyFor(url);
        if (!key) return null;

        let source = "company";
        let tree: PermissionTree | null = unwrapPlanFeatures(auth.plan_features);
        if (!tree || Object.keys(tree).length === 0) {
            source = "plan";
            tree = await planTree(auth.plan_uuid);
        }
        const verdict = decide(tree, key);
        const mode = permissionMode(process.env.PLAN_ENFORCE);
        if (verdict.ok && verdict.reason === "granted") return null;

        const line = JSON.stringify({
            company: auth.company_uuid, plan: auth.plan_uuid || null, user: auth.uuid || null,
            key, route, reason: verdict.reason, source, mode,
        });
        if (verdict.ok) {
            console.warn("planGuard: allowed, key not decided by the plan", line);
            return null;
        }
        const outcome = applyMode({ ok: false, message: verdict.message }, mode, key);
        if (outcome.pass) {
            console.warn("planGuard: report mode, would have refused", line);
            return null;
        }
        console.warn("planGuard: refused", line);
        return res.status(outcome.status).json(outcome.body);
    } catch (e: any) {
        if (!warnedOnce) {
            warnedOnce = true;
            console.error("planGuard: check failed, allowing the request:", e?.message);
        }
        return null;
    }
}
