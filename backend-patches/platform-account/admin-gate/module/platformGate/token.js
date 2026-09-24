"use strict";
/* Platform tokens. Contract 3.1: ADMIN_JWT_SECRET, never JWT_SECRET;
   HS256; aud mcm-platform; iss platform-api. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlatformSecretError = exports.IMPERSONATION_AUDIENCE = exports.PLATFORM_ISSUER = exports.PLATFORM_AUDIENCE = void 0;
exports.assertPlatformSecret = assertPlatformSecret;
exports.verifyPlatformToken = verifyPlatformToken;
exports.bearerFrom = bearerFrom;
exports.looksLikeCustomerToken = looksLikeCustomerToken;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
exports.PLATFORM_AUDIENCE = "mcm-platform";
exports.PLATFORM_ISSUER = "platform-api";
exports.IMPERSONATION_AUDIENCE = "mcm-impersonation";
class PlatformSecretError extends Error {
}
exports.PlatformSecretError = PlatformSecretError;
/** Refuses to start when the platform secret is missing or reused. Contract 3.1. */
function assertPlatformSecret(env = process.env) {
    var _a, _b;
    const admin = ((_a = env.ADMIN_JWT_SECRET) !== null && _a !== void 0 ? _a : "").trim();
    const customer = ((_b = env.JWT_SECRET) !== null && _b !== void 0 ? _b : "").trim();
    if (admin === "") {
        throw new PlatformSecretError("platform gate refuses to start: ADMIN_JWT_SECRET is not set");
    }
    if (customer !== "" && admin === customer) {
        throw new PlatformSecretError("platform gate refuses to start: ADMIN_JWT_SECRET is the same key as JWT_SECRET");
    }
    if (admin.length < 32) {
        throw new PlatformSecretError("platform gate refuses to start: ADMIN_JWT_SECRET is shorter than 32 characters");
    }
    return admin;
}
/** Verifies a platform token. Anything unexpected is a refusal, never a pass. */
function verifyPlatformToken(token, secret) {
    var _a, _b, _c;
    try {
        const decoded = jsonwebtoken_1.default.verify(token, secret, {
            algorithms: ["HS256"],
            audience: exports.PLATFORM_AUDIENCE,
            issuer: exports.PLATFORM_ISSUER,
        });
        if (!decoded || typeof decoded !== "object")
            return { ok: false, reason: "TOKEN_NOT_AN_OBJECT" };
        if (typeof decoded.sub !== "string" || decoded.sub === "")
            return { ok: false, reason: "TOKEN_HAS_NO_SUBJECT" };
        if (typeof decoded.sid !== "string" || decoded.sid === "")
            return { ok: false, reason: "TOKEN_HAS_NO_SESSION" };
        return {
            ok: true,
            claims: {
                sub: decoded.sub,
                sid: decoded.sid,
                email: typeof decoded.email === "string" ? decoded.email : undefined,
                iat: Number((_a = decoded.iat) !== null && _a !== void 0 ? _a : 0),
                exp: Number((_b = decoded.exp) !== null && _b !== void 0 ? _b : 0),
            },
        };
    }
    catch (err) {
        return { ok: false, reason: `TOKEN_REJECTED:${(_c = err === null || err === void 0 ? void 0 : err.name) !== null && _c !== void 0 ? _c : "unknown"}` };
    }
}
/** Reads a bearer token out of the header, without trusting its shape. */
function bearerFrom(authorization) {
    if (typeof authorization !== "string")
        return null;
    const parts = authorization.split(" ");
    if (parts.length !== 2 || parts[0] !== "Bearer")
        return null;
    const token = parts[1].trim();
    return token === "" ? null : token;
}
/** True when the token verifies against the customer key: the S2 probe's control. */
function looksLikeCustomerToken(token, env = process.env) {
    var _a;
    const customer = ((_a = env.JWT_SECRET) !== null && _a !== void 0 ? _a : "").trim();
    if (customer === "")
        return false;
    try {
        jsonwebtoken_1.default.verify(token, customer, { algorithms: ["HS256"] });
        return true;
    }
    catch (_b) {
        return false;
    }
}
