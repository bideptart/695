"use strict";
/* The gate. One function in front of every /api/admin route: it replaces what
   adminAuth did, and adds the role, the scope, the sensitivity steps and the
   audit row that adminAuth never had. Pack section 3.1, contract 3.1-3.4. */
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
exports.legacyTokenAllowed = legacyTokenAllowed;
exports.createPlatformGate = createPlatformGate;
exports.outcomeFor = outcomeFor;
const crypto_1 = __importDefault(require("crypto"));
const decide_1 = require("./vendor/src/decide");
const permissions_1 = require("./vendor/src/permissions");
const match_1 = require("./match");
const token_1 = require("./token");
const store_1 = require("./store");
const audit_1 = require("./audit");
const clientIp = (req) => {
    var _a, _b, _c;
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim() !== "")
        return fwd.split(",")[0].trim();
    return (_c = (_a = req.ip) !== null && _a !== void 0 ? _a : (_b = req.socket) === null || _b === void 0 ? void 0 : _b.remoteAddress) !== null && _c !== void 0 ? _c : null;
};
const header = (req, name) => {
    const v = req.headers[name];
    if (typeof v === "string" && v.trim() !== "")
        return v.trim();
    return null;
};
function readValue(req, params, src) {
    if (!src)
        return null;
    const bag = src.in === "params" ? params :
        src.in === "query" ? req.query :
            req.body;
    const v = bag === null || bag === void 0 ? void 0 : bag[src.key];
    if (v === null || v === undefined)
        return null;
    const text = String(v).trim();
    return text === "" ? null : text;
}
function buildTarget(req, params, spec) {
    if (!spec)
        return { type: "platform", id: null };
    const amountText = readValue(req, params, spec.amountMicros);
    return {
        type: spec.type,
        id: readValue(req, params, spec.id),
        companyUuid: readValue(req, params, spec.company),
        organisationUuid: readValue(req, params, spec.organisation),
        amountMicros: amountText === null ? null : Number(amountText),
        roleKey: readValue(req, params, spec.roleKey),
    };
}
/** Legacy escape hatch (contract 3.1): off unless the environment says on. */
function legacyTokenAllowed(env = process.env) {
    var _a;
    return ((_a = env.ADMIN_LEGACY_TOKEN) !== null && _a !== void 0 ? _a : "").trim().toLowerCase() === "on";
}
function createPlatformGate(options) {
    var _a, _b;
    const env = (_a = options.env) !== null && _a !== void 0 ? _a : process.env;
    const nowFn = (_b = options.now) !== null && _b !== void 0 ? _b : (() => Date.now());
    const db = options.db;
    return function platformGate(req, res, next) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            const match = (0, match_1.matchRoute)(req.method, req.path);
            // Not in the registry: the boot check proves nothing mounted can land
            // here, so this is an invented path and Express should answer 404.
            if (!match)
                return next();
            const { rule, params } = match;
            if (rule.isPublic === true)
                return next();
            // Fixed once per request, so a failed write and the finish() that tried
            // it are always logged under the same id (contract update, 23 Sep).
            const requestId = (_a = header(req, "x-request-id")) !== null && _a !== void 0 ? _a : crypto_1.default.randomUUID();
            const base = {
                adminUuid: null,
                adminEmail: null,
                ip: clientIp(req),
                userAgent: header(req, "user-agent"),
                permissionKey: rule.permission,
                method: rule.method,
                route: rule.path,
                targetType: (_c = (_b = rule.target) === null || _b === void 0 ? void 0 : _b.type) !== null && _c !== void 0 ? _c : null,
                targetId: null,
                companyUuid: null,
                organisationUuid: null,
                changes: null,
                outcome: "refused",
                reason: "",
                statusCode: 403,
                requestId,
                impersonationUuid: null,
                isRead: rule.permission !== null && ((_d = (0, permissions_1.getPermission)(rule.permission)) === null || _d === void 0 ? void 0 : _d.auditAsRead) === true,
            };
            /* Fails CLOSED (23 Sep): a row that cannot be written answers 500
               AUDIT_UNAVAILABLE instead of whatever outcome was decided - allow or
               refuse alike, so a broken audit log can never look like an ordinary
               refusal to the caller. Logged under `requestId` either way. */
            const auditOrFail = (row) => __awaiter(this, void 0, void 0, function* () {
                var _a;
                try {
                    yield (0, audit_1.writeAudit)(db, row);
                    return true;
                }
                catch (err) {
                    console.error(`platformGate: refusing ${row.method} ${row.route} - audit unavailable (request ${requestId}):`, (_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : err);
                    res.status(500).json({
                        success: false,
                        error: {
                            code: "AUDIT_UNAVAILABLE",
                            message: "The action log could not be written, so this call was refused.",
                        },
                    });
                    return false;
                }
            });
            /* The outcome column and the status code must never disagree: an
               investigator filtering on outcome='refused' has to see every refusal.
               outcomeFor() derives one from the other so they cannot drift. */
            const finish = (outcome_1, status_1, reason_1, ...args_1) => __awaiter(this, [outcome_1, status_1, reason_1, ...args_1], void 0, function* (outcome, status, reason, extra = {}) {
                const settled = outcome === "error" ? "error" : outcomeFor(status);
                const logged = yield auditOrFail(Object.assign(Object.assign(Object.assign({}, base), extra), { outcome: settled, reason, statusCode: status }));
                if (!logged)
                    return; // 500 AUDIT_UNAVAILABLE already sent
                return res.status(status).json({
                    success: false,
                    error: { code: reason, message: messageFor(status, reason) },
                });
            });
            const token = (0, token_1.bearerFrom)(req.headers.authorization);
            if (token === null) {
                return finish("refused", 401, "NO_PLATFORM_TOKEN");
            }
            const verified = (0, token_1.verifyPlatformToken)(token, options.secret);
            if (!verified.ok) {
                if (legacyTokenAllowed(env)) {
                    console.warn("platformGate: ADMIN_LEGACY_TOKEN=on let a non-platform token through", JSON.stringify({ route: rule.path, method: rule.method, ip: base.ip }));
                    const logged = yield auditOrFail(Object.assign(Object.assign({}, base), { outcome: "allowed", reason: "LEGACY_TOKEN_ESCAPE_HATCH", statusCode: 200 }));
                    if (!logged)
                        return; // 500 AUDIT_UNAVAILABLE already sent
                    req.platform = {
                        adminUuid: "", adminEmail: "", sessionUuid: "",
                        permission: (_e = rule.permission) !== null && _e !== void 0 ? _e : "", grantUuid: null,
                        organisationUuid: null, companyUuid: null,
                        legacyAdminUuid: null, legacyToken: true,
                    };
                    return next();
                }
                return finish("refused", 401, verified.reason);
            }
            const claims = verified.claims;
            base.adminUuid = claims.sub;
            base.adminEmail = (_f = claims.email) !== null && _f !== void 0 ? _f : null;
            let identity;
            try {
                identity = yield (0, store_1.loadIdentity)(db, claims.sub, claims.sid, nowFn());
            }
            catch (err) {
                if (!(err instanceof store_1.IdentityUnavailable))
                    throw err;
                console.error("platformGate: mcm_control unreadable, refusing:", err.message);
                return finish("error", 403, "IDENTITY_UNAVAILABLE");
            }
            if (identity === null)
                return finish("refused", 401, "NO_SUCH_ADMIN_SESSION");
            if (!identity.sessionActive)
                return finish("refused", 401, "SESSION_NOT_LIVE");
            base.adminEmail = identity.admin.email || base.adminEmail;
            const target = buildTarget(req, params, rule.target);
            base.targetId = (_g = target.id) !== null && _g !== void 0 ? _g : null;
            base.companyUuid = (_h = target.companyUuid) !== null && _h !== void 0 ? _h : null;
            // The organisation is resolved here, from the company the route names.
            // x-org-id is a hint for logging, never an input to the decision.
            if (!target.organisationUuid && target.companyUuid) {
                try {
                    target.organisationUuid = yield (0, store_1.companyOrganisation)(db, target.companyUuid);
                }
                catch (err) {
                    if (!(err instanceof store_1.IdentityUnavailable))
                        throw err;
                    return finish("error", 403, "SCOPE_UNRESOLVABLE");
                }
            }
            base.organisationUuid = (_j = target.organisationUuid) !== null && _j !== void 0 ? _j : null;
            let approval = null;
            const approvalUuid = header(req, "x-approval-request");
            if (approvalUuid !== null) {
                try {
                    approval = yield (0, store_1.loadApproval)(db, approvalUuid);
                }
                catch (err) {
                    if (!(err instanceof store_1.IdentityUnavailable))
                        throw err;
                    return finish("error", 403, "APPROVAL_UNREADABLE");
                }
            }
            const request = {
                admin: identity.admin,
                grants: identity.grants,
                permission: rule.permission,
                target,
                now: nowFn(),
                reauthAt: identity.reauthAtMs,
                approval,
            };
            const decision = (0, decide_1.decide)(request);
            if (decision.outcome === "allow") {
                /* D-PA2-3: an approval that got us here is spent now, before the
                   handler runs. If it cannot be claimed, somebody else already used
                   it, so this call is refused rather than allowed on a stale one. */
                if (decision.requiresTwoPerson && approval !== null) {
                    const claimed = yield (0, store_1.consumeApproval)(db, approval.uuid, rule.permission, identity.admin.uuid, nowFn());
                    if (!claimed) {
                        return finish("refused", 403, "APPROVAL_ALREADY_USED", {
                            targetId: (_k = target.id) !== null && _k !== void 0 ? _k : null,
                        });
                    }
                }
                const logged = yield auditOrFail(Object.assign(Object.assign({}, base), { outcome: "allowed", reason: decision.reason, statusCode: 200, changes: changeSummary(req, rule) }));
                if (!logged)
                    return; // 500 AUDIT_UNAVAILABLE already sent
                req.platform = {
                    adminUuid: identity.admin.uuid,
                    adminEmail: identity.admin.email,
                    sessionUuid: claims.sid,
                    permission: rule.permission,
                    grantUuid: decision.grantUuid,
                    organisationUuid: (_l = target.organisationUuid) !== null && _l !== void 0 ? _l : null,
                    companyUuid: (_m = target.companyUuid) !== null && _m !== void 0 ? _m : null,
                    legacyAdminUuid: identity.legacyAdminUuid,
                    legacyToken: false,
                };
                return next();
            }
            if (decision.outcome === "pending") {
                return finish("pending", 202, decision.reason);
            }
            return finish("refused", decision.status, decision.reason);
        });
    };
}
/** The one rule: the outcome follows the final status code. */
function outcomeFor(status) {
    if (status === 202)
        return "pending";
    if (status >= 200 && status < 300)
        return "allowed";
    if (status >= 500)
        return "error";
    return "refused";
}
/** What changed, for the audit row. Reads are recorded with no body. */
function changeSummary(req, rule) {
    if (rule.method === "GET")
        return null;
    const body = req.body;
    if (!body || typeof body !== "object")
        return null;
    return Object.keys(body).sort();
}
function messageFor(status, reason) {
    if (status === 401)
        return "Sign in to the platform console to continue.";
    if (status === 202)
        return "This action needs a second approver before it can run.";
    if (reason === "REAUTH_REQUIRED")
        return "Confirm your password again to continue.";
    return "You do not have access to this.";
}
