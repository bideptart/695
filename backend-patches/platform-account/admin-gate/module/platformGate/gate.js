"use strict";
/* The gate. One function in front of every /api/admin route: it replaces what
   adminAuth did, and adds the role, the scope, the sensitivity steps and the
   audit row that adminAuth never had. Pack section 3.1, contract 3.1-3.4. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.legacyTokenAllowed = legacyTokenAllowed;
exports.createPlatformGate = createPlatformGate;
exports.outcomeFor = outcomeFor;
const decide_1 = require("./vendor/src/decide");
const permissions_1 = require("./vendor/src/permissions");
const match_1 = require("./match");
const token_1 = require("./token");
const store_1 = require("./store");
const audit_1 = require("./audit");
const clientIp = (req) => {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim() !== "")
        return fwd.split(",")[0].trim();
    return req.ip ?? req.socket?.remoteAddress ?? null;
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
    const v = bag?.[src.key];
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
    return (env.ADMIN_LEGACY_TOKEN ?? "").trim().toLowerCase() === "on";
}
function createPlatformGate(options) {
    const env = options.env ?? process.env;
    const nowFn = options.now ?? (() => Date.now());
    const db = options.db;
    return async function platformGate(req, res, next) {
        const match = (0, match_1.matchRoute)(req.method, req.path);
        // Not in the registry: the boot check proves nothing mounted can land
        // here, so this is an invented path and Express should answer 404.
        if (!match)
            return next();
        const { rule, params } = match;
        if (rule.isPublic === true)
            return next();
        const base = {
            adminUuid: null,
            adminEmail: null,
            ip: clientIp(req),
            userAgent: header(req, "user-agent"),
            permissionKey: rule.permission,
            method: rule.method,
            route: rule.path,
            targetType: rule.target?.type ?? null,
            targetId: null,
            companyUuid: null,
            organisationUuid: null,
            changes: null,
            outcome: "refused",
            reason: "",
            statusCode: 403,
            requestId: header(req, "x-request-id"),
            impersonationUuid: null,
            isRead: rule.permission !== null && (0, permissions_1.getPermission)(rule.permission)?.auditAsRead === true,
        };
        /* The outcome column and the status code must never disagree: an
           investigator filtering on outcome='refused' has to see every refusal.
           outcomeFor() derives one from the other so they cannot drift. */
        const finish = async (outcome, status, reason, extra = {}) => {
            const settled = outcome === "error" ? "error" : outcomeFor(status);
            await (0, audit_1.writeAudit)(db, { ...base, ...extra, outcome: settled, reason, statusCode: status });
            return res.status(status).json({
                success: false,
                error: { code: reason, message: messageFor(status, reason) },
            });
        };
        const token = (0, token_1.bearerFrom)(req.headers.authorization);
        if (token === null) {
            return finish("refused", 401, "NO_PLATFORM_TOKEN");
        }
        const verified = (0, token_1.verifyPlatformToken)(token, options.secret);
        if (!verified.ok) {
            if (legacyTokenAllowed(env)) {
                console.warn("platformGate: ADMIN_LEGACY_TOKEN=on let a non-platform token through", JSON.stringify({ route: rule.path, method: rule.method, ip: base.ip }));
                await (0, audit_1.writeAudit)(db, {
                    ...base,
                    outcome: "allowed",
                    reason: "LEGACY_TOKEN_ESCAPE_HATCH",
                    statusCode: 200,
                });
                req.platform = {
                    adminUuid: "", adminEmail: "", sessionUuid: "",
                    permission: rule.permission ?? "", grantUuid: null,
                    organisationUuid: null, companyUuid: null,
                    legacyAdminUuid: null, legacyToken: true,
                };
                return next();
            }
            return finish("refused", 401, verified.reason);
        }
        const claims = verified.claims;
        base.adminUuid = claims.sub;
        base.adminEmail = claims.email ?? null;
        let identity;
        try {
            identity = await (0, store_1.loadIdentity)(db, claims.sub, claims.sid, nowFn());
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
        base.targetId = target.id ?? null;
        base.companyUuid = target.companyUuid ?? null;
        // The organisation is resolved here, from the company the route names.
        // x-org-id is a hint for logging, never an input to the decision.
        if (!target.organisationUuid && target.companyUuid) {
            try {
                target.organisationUuid = await (0, store_1.companyOrganisation)(db, target.companyUuid);
            }
            catch (err) {
                if (!(err instanceof store_1.IdentityUnavailable))
                    throw err;
                return finish("error", 403, "SCOPE_UNRESOLVABLE");
            }
        }
        base.organisationUuid = target.organisationUuid ?? null;
        let approval = null;
        const approvalUuid = header(req, "x-approval-request");
        if (approvalUuid !== null) {
            try {
                approval = await (0, store_1.loadApproval)(db, approvalUuid);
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
                const claimed = await (0, store_1.consumeApproval)(db, approval.uuid, rule.permission, identity.admin.uuid, nowFn());
                if (!claimed) {
                    return finish("refused", 403, "APPROVAL_ALREADY_USED", {
                        targetId: target.id ?? null,
                    });
                }
            }
            await (0, audit_1.writeAudit)(db, {
                ...base,
                outcome: "allowed",
                reason: decision.reason,
                statusCode: 200,
                changes: changeSummary(req, rule),
            });
            req.platform = {
                adminUuid: identity.admin.uuid,
                adminEmail: identity.admin.email,
                sessionUuid: claims.sid,
                permission: rule.permission,
                grantUuid: decision.grantUuid,
                organisationUuid: target.organisationUuid ?? null,
                companyUuid: target.companyUuid ?? null,
                legacyAdminUuid: identity.legacyAdminUuid,
                legacyToken: false,
            };
            return next();
        }
        if (decision.outcome === "pending") {
            return finish("pending", 202, decision.reason);
        }
        return finish("refused", decision.status, decision.reason);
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
