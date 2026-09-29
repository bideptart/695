"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppRateLimit = exports.RateLimit = void 0;
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const express_rate_limit_2 = require("express-rate-limit");
const crypto_1 = require("crypto");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
/* 11 Sep 2026. The general limiter was 140 requests a minute keyed on the
   caller's address, and an office behind one NAT address is not one caller - it
   is everybody, sharing a single bucket and locking each other out. It showed up
   as a steady stream of 429s on ordinary screens (user list, queue reports,
   organisation meta-data), all from one address.

   Two things were wrong and both are fixed here:

   1. The bucket. A signed-in caller is now counted per SESSION, not per address,
      so one busy office no longer starves itself. The Authorization header is
      hashed rather than decoded - this middleware runs before authentication, so
      req.auth does not exist yet, and the hash is a stable per-session
      discriminator without this file needing to understand the token. Anonymous
      traffic still falls back to the address, which is what protects the
      unauthenticated routes.

   2. The size. 140/min is below what a single dashboard with several panels
      polling costs, let alone several tabs. Raised to 900, which still stops
      scraping and brute force (15/sec sustained) while leaving normal use alone.

   ipKeyGenerator is the library's own helper; a custom key generator that touches
   req.ip without it mishandles IPv6 callers, which this platform has plenty of.

   The strict 10/min RateLimit below is unchanged - it guards sign-in and other
   sensitive routes, where per-address really is the point. */
/* 26 Sep 2026, on 104.131.68.96. The per-session bucket above trusted any
   Authorization header longer than 20 characters, so a caller could send a new
   made-up token with every request and get a fresh 900/min bucket each time -
   no limit at all on the routes that need no sign-in (measured: 1,500 forged
   requests from one address in under a minute, all answered 200). A header now
   earns a session bucket only when its signature verifies against JWT_SECRET,
   exactly as AuthMiddleware checks it; anything else - forged, expired,
   malformed - is counted by address. Verifying an HS256 signature costs
   microseconds, and no database is touched. */
const signedSession = (auth) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) return false;
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    if (token.split(".").length !== 3) return false;
    try {
        jsonwebtoken_1.default.verify(token, secret);
        return true;
    }
    catch (_e) {
        return false;
    }
};
const sessionOrIpKey = (req, res) => {
    const auth = req.headers && req.headers["authorization"];
    if (typeof auth === "string" && auth.length > 20 && signedSession(auth)) {
        return "s:" + (0, crypto_1.createHash)("sha1").update(auth).digest("hex").slice(0, 24);
    }
    return "a:" + (0, express_rate_limit_2.ipKeyGenerator)(req.ip || (req.socket && req.socket.remoteAddress) || "unknown");
};
exports.RateLimit = (0, express_rate_limit_1.default)({
    windowMs: 1 * 60 * 1000, // 1 minute
    max: 10, // Limit each IP to 10 requests per windowMs
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    handler: (_req, res) => {
        return res.status(429).json({
            success: false,
            error: {
                message: "Too many attempts. Please try again after some times",
            },
        });
    },
});
exports.AppRateLimit = (0, express_rate_limit_1.default)({
    windowMs: 1 * 60 * 1000,
    max: 900,
    keyGenerator: sessionOrIpKey,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
        return res.status(429).json({
            success: false,
            error: {
                message: "Too many requests. Please try again later.",
            },
        });
    },
});
