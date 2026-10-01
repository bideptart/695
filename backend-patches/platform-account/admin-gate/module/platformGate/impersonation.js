"use strict";
/* Governed impersonation. login-with-token stops being "any admin token opens
   any customer account" and becomes "one single-use ticket, recorded, short".

   platform-api has not published docs/IMPERSONATION-TICKET.md yet, so this is
   the minimal shape the build plan allows: HS256 over ADMIN_JWT_SECRET,
   aud mcm-impersonation, jti recorded once in mcm_control.impersonation_session,
   exp no more than 60 seconds out. If PA-1 publishes a different shape, only
   this file changes. */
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
exports.ticketHash = exports.IMPERSONATION_TOKEN_TTL_SECONDS = exports.TICKET_MAX_LIFETIME_MS = void 0;
exports.verifyTicket = verifyTicket;
exports.redeemTicket = redeemTicket;
exports.mintImpersonationToken = mintImpersonationToken;
exports.issueTicket = issueTicket;
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const token_1 = require("./token");
const store_1 = require("./store");
/** A ticket may not be issued further into the future than this. */
exports.TICKET_MAX_LIFETIME_MS = 60000;
/** The customer token minted from a ticket. Contract: 30 minutes at most. */
exports.IMPERSONATION_TOKEN_TTL_SECONDS = 30 * 60;
function verifyTicket(ticket, secret, now = Date.now()) {
    var _a, _b, _c;
    let decoded;
    try {
        decoded = jsonwebtoken_1.default.verify(ticket, secret, {
            algorithms: ["HS256"],
            audience: token_1.IMPERSONATION_AUDIENCE,
            issuer: token_1.PLATFORM_ISSUER,
        });
    }
    catch (err) {
        return { ok: false, reason: `TICKET_REJECTED:${(_a = err === null || err === void 0 ? void 0 : err.name) !== null && _a !== void 0 ? _a : "unknown"}` };
    }
    if (!decoded || typeof decoded !== "object")
        return { ok: false, reason: "TICKET_NOT_AN_OBJECT" };
    for (const field of ["jti", "sid", "admin_uuid", "admin_session_uuid", "company_uuid", "user_uuid"]) {
        if (typeof decoded[field] !== "string" || decoded[field] === "") {
            return { ok: false, reason: `TICKET_MISSING_${field.toUpperCase()}` };
        }
    }
    const exp = Number((_b = decoded.exp) !== null && _b !== void 0 ? _b : 0) * 1000;
    const iat = Number((_c = decoded.iat) !== null && _c !== void 0 ? _c : 0) * 1000;
    if (exp - iat > exports.TICKET_MAX_LIFETIME_MS + 1000)
        return { ok: false, reason: "TICKET_LIFETIME_TOO_LONG" };
    if (exp <= now)
        return { ok: false, reason: "TICKET_EXPIRED" };
    return {
        ok: true,
        claims: {
            sid: decoded.sid,
            jti: decoded.jti,
            adminUuid: decoded.admin_uuid,
            adminSessionUuid: decoded.admin_session_uuid,
            companyUuid: decoded.company_uuid,
            targetUserUuid: decoded.user_uuid,
            exp,
            iat,
        },
    };
}
const ticketHash = (ticket) => crypto_1.default.createHash("sha256").update(ticket).digest("hex");
exports.ticketHash = ticketHash;
const table = `\`${store_1.CONTROL_SCHEMA}\`.\`impersonation_session\``;
/* One UPDATE that only matches an unredeemed row: two racing requests cannot
   both take it, because the second one changes no rows. */
const REDEEM_SQL = `
UPDATE ${table}
   SET ticket_redeemed_at = ?, started_at = ?, expires_at = ?, ip = ?, user_agent = ?
 WHERE uuid = ? AND ticket_hash = ? AND ticket_redeemed_at IS NULL
   AND ticket_expires_at > ?`;
function affected(result) {
    if (Array.isArray(result)) {
        const meta = result[1];
        if (typeof meta === "number")
            return meta;
        if (meta && typeof meta.affectedRows === "number")
            return meta.affectedRows;
        if (typeof result[0] === "number")
            return result[0];
    }
    if (result && typeof result.affectedRows === "number")
        return result.affectedRows;
    return 0;
}
function stamp(ms) {
    return new Date(ms).toISOString().replace("T", " ").replace("Z", "");
}
/** Claims the ticket exactly once. A second attempt refuses. */
function redeemTicket(db_1, ticket_1, claims_1, context_1) {
    return __awaiter(this, arguments, void 0, function* (db, ticket, claims, context, now = Date.now()) {
        const expiresAtMs = now + exports.IMPERSONATION_TOKEN_TTL_SECONDS * 1000;
        let result;
        try {
            result = yield db.query(REDEEM_SQL, {
                replacements: [
                    stamp(now), stamp(now), stamp(expiresAtMs),
                    context.ip, context.userAgent,
                    claims.sid, (0, exports.ticketHash)(ticket), stamp(now),
                ],
            });
        }
        catch (err) {
            return { ok: false, reason: "IMPERSONATION_STORE_UNAVAILABLE" };
        }
        if (affected(result) !== 1)
            return { ok: false, reason: "TICKET_ALREADY_USED_OR_UNKNOWN" };
        return { ok: true, sessionUuid: claims.sid, expiresAtMs };
    });
}
/**
 * The customer token an impersonation produces. It is signed with the customer
 * key, because the tenant API is what will read it, but it is short and it says
 * plainly that it came from an admin.
 */
function mintImpersonationToken(claims, sessionUuid, customerSecret, now = Date.now()) {
    const token = jsonwebtoken_1.default.sign({
        uuid: claims.targetUserUuid,
        fromAdmin: true,
        impersonation_session: sessionUuid,
        impersonated_by: claims.adminUuid,
    }, customerSecret, { algorithm: "HS256", expiresIn: exports.IMPERSONATION_TOKEN_TTL_SECONDS });
    return { token, expiresAtMs: now + exports.IMPERSONATION_TOKEN_TTL_SECONDS * 1000 };
}
/** For tests and for platform-api's own issuer, so both sides use one shape. */
function issueTicket(input, secret, lifetimeMs = exports.TICKET_MAX_LIFETIME_MS) {
    return jsonwebtoken_1.default.sign({
        jti: crypto_1.default.randomUUID(),
        sid: input.sessionUuid,
        admin_uuid: input.adminUuid,
        admin_session_uuid: input.adminSessionUuid,
        company_uuid: input.companyUuid,
        user_uuid: input.targetUserUuid,
    }, secret, {
        algorithm: "HS256",
        audience: token_1.IMPERSONATION_AUDIENCE,
        issuer: token_1.PLATFORM_ISSUER,
        expiresIn: Math.floor(lifetimeMs / 1000),
    });
}
