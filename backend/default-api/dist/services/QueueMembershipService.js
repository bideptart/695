"use strict";
/* Take a suspended or removed person out of every queue's agent list, and put
 * them back on reactivate or restore.
 *
 * Queues are owned by campaign-api (MongoDB `queues.members`, plus the
 * `agents` and `tiers` rows the switch's agent service reads). This API does
 * not write those records itself; it asks campaign-api, the way every other
 * queue change goes, on the endpoint added for this:
 *
 *     POST /api/v1/campaign/queue/member/state
 *     { user_uuid, extension?, action: "suspend" | "restore" | "remove", reason? }
 *
 * "suspend" keeps the member entry and stamps `suspended_member` on it (and on
 * the agent and tier rows) so "restore" is exact; "remove" takes the entries
 * out for good (used by the 72-hour purge, when a restore is no longer
 * possible).
 *
 * BEST EFFORT. One request, 3 s cap, outcome logged, never thrown: the person
 * is suspended whatever happens here. If campaign-api is an older build
 * without the route, the reply says so in the log. Even then the agent
 * service will not ring them - endAllSessions() marks their agent rows
 * "Logged Out" - but they would still be listed as a member.
 */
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
exports.MEMBERSHIP_TIMEOUT_MS = void 0;
exports.campaignHeaders = campaignHeaders;
exports.campaignUrl = campaignUrl;
exports.outcomeFromReply = outcomeFromReply;
const axios_1 = __importDefault(require("axios"));
exports.MEMBERSHIP_TIMEOUT_MS = 3000;
/** The identity headers campaign-api's Auth middleware reads (same set CampaignApiService sends). */
function campaignHeaders(user) {
    var _a, _b, _c, _d;
    const headers = {
        "Content-Type": "application/json",
        "X-db-name": String((_a = user === null || user === void 0 ? void 0 : user.db_name) !== null && _a !== void 0 ? _a : ""),
        "X-User-company_uuid": String((_b = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _b !== void 0 ? _b : ""),
        "X-User-role": String((_c = user === null || user === void 0 ? void 0 : user.role) !== null && _c !== void 0 ? _c : ""),
        "X-User-user_uuid": String((_d = user === null || user === void 0 ? void 0 : user.uuid) !== null && _d !== void 0 ? _d : ""),
    };
    if (user === null || user === void 0 ? void 0 : user.domain)
        headers["X-User-domain"] = String(user.domain);
    if ((user === null || user === void 0 ? void 0 : user.extension) !== undefined && (user === null || user === void 0 ? void 0 : user.extension) !== null)
        headers["X-User-extension"] = String(user.extension);
    const username = [user === null || user === void 0 ? void 0 : user.first_name, user === null || user === void 0 ? void 0 : user.last_name].filter(Boolean).join(" ").trim();
    if (username)
        headers["X-User-username"] = username;
    return headers;
}
/** Where campaign-api answers, the same way CampaignApiService finds it. */
function campaignUrl(env = process.env) {
    return `http://localhost:${env.CAMPAIGN_PORT}/api/v1/campaign/queue/member/state`;
}
/** Turn campaign-api's reply into an outcome. Pure. */
function outcomeFromReply(action, user_uuid, status, body) {
    var _a, _b, _c;
    const data = (_a = body === null || body === void 0 ? void 0 : body.data) !== null && _a !== void 0 ? _a : body;
    const queues_touched = Number((_b = data === null || data === void 0 ? void 0 : data.queues_touched) !== null && _b !== void 0 ? _b : 0) || 0;
    if (status === 404) {
        return { ok: false, action, user_uuid, queues_touched, reason: "campaign-api has no queue/member/state route (old build) - redeploy it" };
    }
    if (status === 401 || status === 403) {
        return { ok: false, action, user_uuid, queues_touched, reason: `campaign-api refused the identity headers (HTTP ${status})` };
    }
    if (status < 200 || status >= 300 || (body === null || body === void 0 ? void 0 : body.success) === false) {
        const message = ((_c = body === null || body === void 0 ? void 0 : body.error) === null || _c === void 0 ? void 0 : _c.message) || (body === null || body === void 0 ? void 0 : body.message) || `HTTP ${status}`;
        return { ok: false, action, user_uuid, queues_touched, reason: String(message) };
    }
    return { ok: true, action, user_uuid, queues_touched };
}
class QueueMembershipService {
    /**
     * Ask campaign-api to mark / restore / remove `user_uuid` in every queue of
     * the caller's company. `actor` supplies the identity headers: the admin
     * doing the suspending, or a synthetic system identity for the delete hook
     * and the purge. Never throws.
     */
    static setMembership(actor_1, user_uuid_1, action_1) {
        return __awaiter(this, arguments, void 0, function* (actor, user_uuid, action, extra = {}, context = "") {
            const target = String(user_uuid !== null && user_uuid !== void 0 ? user_uuid : "").trim();
            if (!target || !(actor === null || actor === void 0 ? void 0 : actor.company_uuid) || !(actor === null || actor === void 0 ? void 0 : actor.db_name)) {
                const outcome = { ok: false, action, user_uuid: target, queues_touched: 0, reason: "missing user, company or db_name" };
                console.log(`QueueMembershipService: skipped ${action} ${context} - ${outcome.reason}`);
                return outcome;
            }
            if (!process.env.CAMPAIGN_PORT) {
                const outcome = { ok: false, action, user_uuid: target, queues_touched: 0, reason: "CAMPAIGN_PORT is not set" };
                console.log(`QueueMembershipService: skipped ${action} ${context} - ${outcome.reason}`);
                return outcome;
            }
            let outcome;
            try {
                const response = yield axios_1.default.post(campaignUrl(), {
                    user_uuid: target,
                    extension: extra.extension === undefined || extra.extension === null ? undefined : String(extra.extension),
                    action,
                    reason: extra.reason,
                }, { headers: campaignHeaders(actor), timeout: exports.MEMBERSHIP_TIMEOUT_MS, validateStatus: () => true });
                outcome = outcomeFromReply(action, target, response.status, response.data);
            }
            catch (error) {
                const code = (error === null || error === void 0 ? void 0 : error.code) ? ` (${error.code})` : "";
                outcome = { ok: false, action, user_uuid: target, queues_touched: 0, reason: `campaign-api unreachable${code}: ${(error === null || error === void 0 ? void 0 : error.message) || error}` };
            }
            console.log(`QueueMembershipService: ${outcome.ok ? "done" : "NOT done"} ${action} for ${target} ${context} - ${outcome.queues_touched} queue(s)${outcome.reason ? `, reason: ${outcome.reason}` : ""}`);
            return outcome;
        });
    }
    /** The identity used when no administrator is on the request (delete hook, purge). */
    static systemActor(company_uuid, db_name, domain) {
        return { uuid: "system:person-state", company_uuid, db_name, role: "ADMIN", domain: domain !== null && domain !== void 0 ? domain : "" };
    }
}
exports.default = QueueMembershipService;
