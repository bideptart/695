"use strict";
/* sell-dial-tiers
 *
 * Which dialling modes a company's plan includes. Sell is sold in tiers - Preview on
 * Essentials, Progressive from Advanced, Predictive on Premium - and until now nothing
 * on the server asked: POST /api/campaign/upsert created any mode for any plan with the
 * campaign module on.
 *
 * Scope, on purpose narrow, so no existing company loses a mode:
 *   - only a plan on the SELL line, and only one whose campaign.access carries at least
 *     one dialler flag set to true (the tiered Sell plans). Every other plan - business
 *     phone, Contact centre, the older "Sales dialer" plans with no flags, custom plans -
 *     is not decided here and passes exactly as before.
 *   - Preview and Inbound are never gated. Progressive needs PROGRESSIVE_DIALER,
 *     Predictive needs PREDICTIVE_DIALER, and only an explicit true grants either.
 *   - An edit that keeps the campaign's stored mode passes, so a campaign that already
 *     exists (created before this, or before a downgrade) keeps running and can still be
 *     edited. Only creating a new one in the mode, or switching one into it, is refused.
 *
 * DIAL_TIER_ENFORCE=report logs instead of refusing. Anything unexpected inside the
 * check - a lookup that fails, a shape it does not know - lets the request through and
 * logs once, the same direction the plan guard fails in.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.dialTierGuard = exports.decideDialMode = exports.FLAG_FOR_MODE = void 0;

const FLAG_FOR_MODE = { PROGRESSIVE: "PROGRESSIVE_DIALER", PREDICTIVE: "PREDICTIVE_DIALER" };
exports.FLAG_FOR_MODE = FLAG_FOR_MODE;
const TIER_FLAGS = ["POWER_DIALER", "PROGRESSIVE_DIALER", "PREDICTIVE_DIALER"];
const MODE_NAME = { PROGRESSIVE: "Progressive", PREDICTIVE: "Predictive" };
const NEEDS = { PROGRESSIVE: "Sell Advanced or Premium", PREDICTIVE: "Sell Premium" };

const asObj = (v) => {
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { return {}; } }
    return v && typeof v === "object" ? v : {};
};
/* companies.plan_features and plans.features are both stored as
   { plan_features: {...} }, sometimes nested once more. */
const unwrap = (v) => {
    let cur = asObj(v);
    for (let i = 0; i < 3 && cur.plan_features !== undefined; i++) cur = asObj(cur.plan_features);
    return cur;
};

/* Pure. `line` is the plan's product_line, `features` the entitlement tree, `mode` the
   requested dialMethod, `storedMode` the campaign's current mode on an edit (or null). */
function decideDialMode({ line, features, mode, storedMode }) {
    const m = String(mode || "").toUpperCase();
    const flag = FLAG_FOR_MODE[m];
    if (!flag) return { ok: true, reason: "not_gated" };
    if (String(line || "").toUpperCase() !== "SELL") return { ok: true, reason: "not_a_sell_plan" };
    const access = asObj(asObj(unwrap(features).campaign).access);
    if (!TIER_FLAGS.some((f) => access[f] === true)) return { ok: true, reason: "untiered_plan" };
    if (access[flag] === true) return { ok: true, reason: "granted" };
    if (storedMode && String(storedMode).toUpperCase() === m) return { ok: true, reason: "kept_existing_mode" };
    return {
        ok: false,
        reason: "not_on_plan",
        message: `${MODE_NAME[m]} campaigns are on ${NEEDS[m]}. Your plan includes Preview campaigns${access.PROGRESSIVE_DIALER === true ? " and Progressive campaigns" : ""}.`,
    };
}
exports.decideDialMode = decideDialMode;

const planCache = new Map(); // plan_uuid -> { at, plan }
const TTL_MS = 60 * 1000;
async function planRow(Plan, uuid) {
    if (!uuid) return null;
    const hit = planCache.get(uuid);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.plan;
    const plan = await Plan.findOne({ where: { uuid }, attributes: ["uuid", "product_line", "features"], raw: true });
    planCache.set(uuid, { at: Date.now(), plan });
    return plan;
}

let warnedOnce = false;
/* Express middleware for POST /api/campaign/upsert. Needs req.auth (AuthMiddleware). */
function dialTierGuard(deps) {
    const { Plan, CampaignApiService } = deps;
    return async (req, res, next) => {
        try {
            const auth = req.auth;
            const body = req.body || {};
            const mode = String(body.dialMethod || "").toUpperCase();
            if (!auth || !auth.company_uuid || !FLAG_FOR_MODE[mode]) return next();
            const plan = await planRow(Plan, auth.plan_uuid);
            /* The company's own entitlement map first (it can differ from the plan's after
               an admin edit), the plan's when the company carries none. */
            const companyTree = unwrap(auth.plan_features);
            let features = Object.keys(companyTree).length ? companyTree : unwrap(plan && plan.features);
            let line = plan && plan.product_line;
            /*MCM_LICENSING_SEAT_FEATURES_V1 Sell tiers follow the campaign creator's seat plan */
            if (require("../helpers/licensing/seatPlan").mode() !== "off") {
                const seatInputs = await require("../helpers/licensing/seatPlan").dialTierInputs(auth, { features, line }, (u) => planRow(Plan, u), (f, l) => decideDialMode({ line: l, features: f, mode, storedMode: null }));
                features = seatInputs.features;
                line = seatInputs.line;
            }
            let verdict = decideDialMode({ line, features, mode, storedMode: null });
            const campaignId = body.campaignId || body.uuid;
            if (!verdict.ok && campaignId) {
                let stored = null;
                try {
                    const r = await CampaignApiService.callCampaignApi("detail", "POST", { campaignId }, auth);
                    const result = r && r.data && r.data.data && r.data.data.result;
                    stored = result && result.dialMethod;
                } catch (e) {
                    console.warn("dialTier: could not read the stored mode, allowing the edit", JSON.stringify({ company: auth.company_uuid, campaignId, error: e && e.message }));
                    return next();
                }
                verdict = decideDialMode({ line, features, mode, storedMode: stored });
            }
            if (verdict.ok) return next();
            const line_ = JSON.stringify({ company: auth.company_uuid, plan: auth.plan_uuid || null, user: auth.uuid || null, mode, campaignId: campaignId || null, reason: verdict.reason });
            if (String(process.env.DIAL_TIER_ENFORCE || "enforce").toLowerCase() === "report") {
                console.warn("dialTier: report mode, would have refused", line_);
                return next();
            }
            console.warn("dialTier: refused", line_);
            return res.status(403).json({ success: false, code: "DIAL_MODE_NOT_ON_PLAN", message: verdict.message, data: { message: verdict.message } });
        } catch (e) {
            if (!warnedOnce) { warnedOnce = true; console.error("dialTier: check failed, allowing the request:", e && e.message); }
            return next();
        }
    };
}
exports.dialTierGuard = dialTierGuard;
