"use strict";
/* Retention policy screens: read the rules, write a rule, set or clear a legal
 * hold, and preview what a rule would cover.
 *
 * Nothing here deletes anything. `preview` reports a cut-off date and says so
 * in its own payload (`acts: false`). See RetentionPolicyService for why.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const BaseController_1 = __importDefault(require("./BaseController"));
const RetentionPolicyService_1 = __importStar(require("../services/RetentionPolicyService"));
const AuditLogService_1 = __importDefault(require("../services/AuditLogService"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
class RetentionPolicyController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    /* The actor is taken from the authenticated request, never from the body.
       acting_for_uuid stays null until the product grows impersonation; the
       column exists so that when it does, the admin's identity is not the one
       that gets overwritten. */
    actorOf(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const auth = req.auth;
            let client_ip = null;
            try {
                client_ip = yield CommonHelper_1.default.getClientIp(req);
            }
            catch (_c) {
                client_ip = null;
            }
            return {
                company_uuid: auth.company_uuid,
                actor_uuid: (_a = auth.uuid) !== null && _a !== void 0 ? _a : null,
                actor_role: (_b = auth.role) !== null && _b !== void 0 ? _b : null,
                acting_for_uuid: null,
                client_ip,
            };
        });
    }
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const rows = yield RetentionPolicyService_1.default.list(auth.company_uuid);
            return _super.sendSuccess.call(this, res, "Retention policies", {
                policies: rows,
                /* The screen builds its dropdowns from these rather than hard-coding
                   a second copy that can drift from the server's idea of valid. */
                scope_types: RetentionPolicyService_1.SCOPE_TYPES,
                data_types: RetentionPolicyService_1.DATA_TYPES,
                actions: RetentionPolicyService_1.ACTIONS,
            });
        });
    }
    upsert(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const auth = req.auth;
            const { scope_type, scope_uuid, data_type, retain_days, access_days, action } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
            if (!RetentionPolicyService_1.DATA_TYPES.includes(data_type)) {
                return _super.sendError.call(this, res, "Choose what kind of data this rule is for.");
            }
            const scope = (scope_type !== null && scope_type !== void 0 ? scope_type : "company");
            if (!RetentionPolicyService_1.SCOPE_TYPES.includes(scope)) {
                return _super.sendError.call(this, res, "That is not a scope this rule can apply to.");
            }
            if (scope !== "company" && !scope_uuid) {
                return _super.sendError.call(this, res, `A ${scope} rule needs to say which ${scope} it is for.`);
            }
            if (action != null && !RetentionPolicyService_1.ACTIONS.includes(action)) {
                return _super.sendError.call(this, res, "That is not something this rule can do.");
            }
            /* Day counts: a number of whole days, or nothing at all. Zero would mean
               "delete immediately", which is never what somebody meant to type. */
            const days = (v) => {
                if (v === null || v === undefined || v === "")
                    return null;
                const n = Number(v);
                if (!Number.isInteger(n) || n < 1)
                    return undefined;
                return n;
            };
            const retain = days(retain_days);
            const access = days(access_days);
            if (retain === undefined || access === undefined) {
                return _super.sendError.call(this, res, "A retention period is a whole number of days, at least 1.");
            }
            /* Keeping something reachable for longer than it exists is not a thing.
               Caught here rather than left to produce a confusing empty screen. */
            if (retain != null && access != null && access > retain) {
                return _super.sendError.call(this, res, "Data cannot stay reachable for longer than it is kept. Lower the access period, or raise how long the data is kept.");
            }
            const { policy, before } = yield RetentionPolicyService_1.default.upsert(auth.company_uuid, (_b = auth.uuid) !== null && _b !== void 0 ? _b : null, {
                scope_type: scope,
                scope_uuid: scope === "company" ? null : String(scope_uuid),
                data_type: data_type,
                retain_days: retain,
                access_days: access,
                action: (action !== null && action !== void 0 ? action : "delete"),
            });
            yield AuditLogService_1.default.record(yield this.actorOf(req), {
                action: before ? "retention.policy.update" : "retention.policy.create",
                entity_type: "retention_policy",
                entity_uuid: policy.uuid,
                summary: `${before ? "Changed" : "Created"} the ${policy.scope_type} retention rule for ${policy.data_type}`,
                changes: AuditLogService_1.default.diff(before, policy, [
                    "retain_days", "access_days", "action",
                ]),
            });
            return _super.sendSuccess.call(this, res, "Retention rule saved", { policy });
        });
    }
    setLegalHold(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const auth = req.auth;
            /* req.params types as string | string[] on this Request shape. */
            const uuid = String(req.params.uuid);
            const { hold, reason } = (_a = req.body) !== null && _a !== void 0 ? _a : {};
            if (typeof hold !== "boolean") {
                return _super.sendError.call(this, res, "Say whether the hold is being put on or taken off.");
            }
            if (hold && !String(reason !== null && reason !== void 0 ? reason : "").trim()) {
                /* A hold with no reason is unreviewable six months later. */
                return _super.sendError.call(this, res, "Give a reason for the hold, so whoever reviews it later knows why.");
            }
            const row = yield RetentionPolicyService_1.default.setLegalHold(auth.company_uuid, uuid, (_b = auth.uuid) !== null && _b !== void 0 ? _b : null, hold, String(reason !== null && reason !== void 0 ? reason : "").trim() || null);
            if (!row)
                return _super.sendError.call(this, res, "That retention rule does not exist.");
            /* A hold going ON or OFF is the single most reviewable thing on this
               screen, so it is recorded as its own action rather than folded into
               a general update. */
            yield AuditLogService_1.default.record(yield this.actorOf(req), {
                action: hold ? "retention.legal_hold.set" : "retention.legal_hold.clear",
                entity_type: "retention_policy",
                entity_uuid: row.uuid,
                summary: hold
                    ? `Legal hold set on the ${row.scope_type} rule for ${row.data_type}: ${(_c = row.legal_hold_reason) !== null && _c !== void 0 ? _c : ""}`.trim()
                    : `Legal hold cleared on the ${row.scope_type} rule for ${row.data_type}`,
                changes: { legal_hold: { from: !hold, to: hold } },
            });
            return _super.sendSuccess.call(this, res, hold ? "Legal hold set" : "Legal hold cleared", { policy: row });
        });
    }
    remove(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const ok = yield RetentionPolicyService_1.default.remove(auth.company_uuid, String(req.params.uuid));
            if (!ok) {
                return _super.sendError.call(this, res, "That rule was not removed. A rule under a legal hold cannot be deleted - clear the hold first.");
            }
            yield AuditLogService_1.default.record(yield this.actorOf(req), {
                action: "retention.policy.delete",
                entity_type: "retention_policy",
                entity_uuid: String(req.params.uuid),
                summary: "Removed a retention rule",
                changes: null,
            });
            return _super.sendSuccess.call(this, res, "Retention rule removed");
        });
    }
    /** Reports only. Deletes nothing, and says so in the payload. */
    preview(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const auth = req.auth;
            const data_type = String((_a = req.query.data_type) !== null && _a !== void 0 ? _a : "");
            if (!RetentionPolicyService_1.DATA_TYPES.includes(data_type)) {
                return _super.sendError.call(this, res, "Choose what kind of data to preview.");
            }
            const result = yield RetentionPolicyService_1.default.preview(auth.company_uuid, data_type, {
                site_uuid: (_b = req.query.site_uuid) !== null && _b !== void 0 ? _b : null,
                group_uuid: (_c = req.query.group_uuid) !== null && _c !== void 0 ? _c : null,
                user_uuid: (_d = req.query.user_uuid) !== null && _d !== void 0 ? _d : null,
            });
            return _super.sendSuccess.call(this, res, "Retention preview", result);
        });
    }
}
exports.default = RetentionPolicyController;
