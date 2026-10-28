"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MODULE_BY_PREFIX = void 0;
exports.keyFor = keyFor;
exports.decide = decide;
exports.planEntitlementCheck = planEntitlementCheck;
const Plan_1 = __importDefault(require("../models/Plan"));
const permissionTree_1 = require("../helpers/permissionTree");
/* Route prefix -> the plan key that must be true. Longest prefix wins, at a path boundary.
   /api/calls (the campaign router's second mount) is deliberately NOT listed yet: the report
   will show whether ordinary calling uses it before it is tied to campaigns. */
exports.MODULE_BY_PREFIX = [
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
    /*MCM_NUMBERS_ROUND3_V1*/
    /* /api/fax is NOT tied to a plan switch. It was tied to
       `messages.access.FAX`, a switch in the plan's own tree - but fax is
       sold as a licence on every plan that has a fax rate card, and buying
       one turns on a different switch. The day PLAN_ENFORCE is set, every
       fax route - the licence's own included - would have answered 403 to a
       company that had bought fax on a plan whose tree says FAX false. Who
       may use fax is decided where the licence is counted (helpers/
       faxLicence). */
].sort((a, b) => b[0].length - a[0].length);
function keyFor(path) {
    const p = String(path || "").split("?")[0];
    for (const [prefix, key] of exports.MODULE_BY_PREFIX) {
        if (p === prefix || p.startsWith(prefix + "/"))
            return key;
    }
    return null;
}
/* Pure: the verdict for one tree and key. */
function decide(tree, key) {
    if (!tree || Object.keys(tree).length === 0)
        return { ok: true, reason: "no_tree" };
    const value = (0, permissionTree_1.readPermission)(tree, key);
    if (value === true)
        return { ok: true, reason: "granted" };
    if (value === false)
        return { ok: false, reason: "not_on_plan", message: "This is not included in your plan." };
    return { ok: true, reason: "absent" };
}
const planCache = new Map();
const PLAN_TTL_MS = 60 * 1000;
function planTree(planUuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const id = String(planUuid || "");
        if (!id)
            return null;
        const hit = planCache.get(id);
        if (hit && Date.now() - hit.at < PLAN_TTL_MS)
            return hit.tree;
        const plan = yield Plan_1.default.findOne({ where: { uuid: id }, attributes: ["uuid", "features"] });
        const tree = (0, permissionTree_1.unwrapPlanFeatures)(plan ? plan.features : null);
        planCache.set(id, { at: Date.now(), tree });
        return tree;
    });
}
let warnedOnce = false;
/* null = carry on; otherwise the express response already sent (enforce mode, 403). */
function planEntitlementCheck(req, res) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const auth = req.auth;
            if (!auth || !auth.company_uuid)
                return null;
            const type = String(auth.type || "");
            if (type === "guest" || type === "aiBot")
                return null;
            const url = String(req.originalUrl || req.url || "");
            const route = `${req.method} ${url.split("?")[0]}`;
            const key = keyFor(url);
            if (!key)
                return null;
            let source = "company";
            let tree = (0, permissionTree_1.unwrapPlanFeatures)(auth.plan_features);
            if (!tree || Object.keys(tree).length === 0) {
                source = "plan";
                tree = yield planTree(auth.plan_uuid);
            }
            /*MCM_LICENSING_SEAT_FEATURES_V1 a non-owner's module gate reads their seat plan */
            if (require("../helpers/licensing/seatPlan").mode() !== "off") {
                const seatAnswer = yield require("../helpers/licensing/seatPlan").guardTree(auth, tree, planTree, key, decide, route);
                if (seatAnswer) {
                    source = seatAnswer.source;
                    tree = seatAnswer.tree;
                }
            }
            const verdict = decide(tree, key);
            const mode = (0, permissionTree_1.permissionMode)(process.env.PLAN_ENFORCE);
            if (verdict.ok && verdict.reason === "granted")
                return null;
            const line = JSON.stringify({
                company: auth.company_uuid, plan: auth.plan_uuid || null, user: auth.uuid || null,
                key, route, reason: verdict.reason, source, mode,
            });
            if (verdict.ok) {
                console.warn("planGuard: allowed, key not decided by the plan", line);
                return null;
            }
            const outcome = (0, permissionTree_1.applyMode)({ ok: false, message: verdict.message }, mode, key);
            if (outcome.pass) {
                console.warn("planGuard: report mode, would have refused", line);
                return null;
            }
            console.warn("planGuard: refused", line);
            return res.status(outcome.status).json(outcome.body);
        }
        catch (e) {
            if (!warnedOnce) {
                warnedOnce = true;
                console.error("planGuard: check failed, allowing the request:", e === null || e === void 0 ? void 0 : e.message);
            }
            return null;
        }
    });
}
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
