"use strict";
/* MCM_PUBLIC_WRITE_GUARD_TENANT_V1
   tenant-api's twin of default-api's publicWriteGuard. Same decision, same
   credential, same PUBLIC_WRITE_GUARD switch, so an operator has one word to
   learn and one log line to grep across both services.

   It exists separately rather than being shared because the two services are
   deployed independently and neither can require a module from the other's
   dist. The decision body is kept byte-identical to default-api's on purpose;
   a parity test asserts that, so the two cannot drift silently.

   WHY THESE FOUR ROUTES NEED IT AND TenantAuthMiddleware DOES NOT COVER THEM

   patch_tenant_internal_auth.py patches the BODY of TenantAuthMiddleware. It
   therefore only reaches routes that already name that middleware. These four
   do not name it, so they are untouched by that package - its own notes say so
   for two of them and do not mention the other two at all. */

const crypto = require("crypto");

const MODE_ENFORCE = "enforce";
const MODE_REPORT = "report";

function modeOf(raw) {
    return String(raw || "").trim().toLowerCase() === MODE_ENFORCE ? MODE_ENFORCE : MODE_REPORT;
}

function sameSecret(expected, given) {
    const a = crypto.createHash("sha256").update(String(expected), "utf8").digest();
    const b = crypto.createHash("sha256").update(String(given), "utf8").digest();
    return crypto.timingSafeEqual(a, b);
}

function normaliseIp(raw) {
    const ip = String(raw || "").trim();
    return ip.toLowerCase().startsWith("::ffff:") ? ip.slice(7) : ip;
}

function isLoopback(ip) {
    return ip === "127.0.0.1" || ip === "::1" || ip.startsWith("127.");
}

function isDockerBridge(ip) {
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    const first = Number(parts[0]);
    const second = Number(parts[1]);
    if (first !== 172 || !Number.isInteger(second)) return false;
    return second >= 16 && second <= 31;
}

function ownAddresses(raw) {
    return String(raw == null ? "104.194.8.181" : raw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
}

function sourceAllowed(ip, own) {
    return isLoopback(ip) || isDockerBridge(ip) || own.indexOf(ip) !== -1;
}

function bearerOf(authorization) {
    const header = String(authorization || "").trim();
    if (!header) return null;
    const parts = header.split(/\s+/);
    if (parts.length !== 2) return null;
    if (parts[0].toLowerCase() !== "bearer") return null;
    return parts[1] || null;
}

function decide(input) {
    const opts = input || {};
    const mode = modeOf(opts.mode);
    const route = String(opts.route || "unknown");
    const ip = normaliseIp(opts.sourceIp);
    const own = ownAddresses(opts.ownAddresses);
    const expected = String(opts.expectedSecret || "").trim();
    const token = bearerOf(opts.authorization);

    let reason = null;
    if (!expected) {
        reason = "secret-not-configured";
    } else if (!token) {
        reason = "no-internal-credential";
    } else if (!sameSecret(expected, token)) {
        reason = "bad-internal-credential";
    } else if (!sourceAllowed(ip, own)) {
        reason = "source-not-internal";
    }

    const refuse = reason !== null;
    return {
        route,
        mode,
        refuse,
        reason,
        sourceIp: ip,
        allow: refuse ? mode !== MODE_ENFORCE : true,
        outcome: refuse ? "denied" : "succeeded",
        statusCode: refuse && mode === MODE_ENFORCE ? 403 : 200,
    };
}

function formatLog(verdict) {
    const what = verdict.mode === MODE_ENFORCE ? "refused" : "would-refuse";
    return "publicWriteGuard: " + what +
        " route=" + verdict.route +
        " source=" + (verdict.sourceIp || "unknown") +
        " reason=" + verdict.reason +
        " mode=" + verdict.mode;
}

function PublicWriteGuard(route, options) {
    const opts = options || {};
    return function publicWriteGuardMiddleware(req, res, next) {
        const verdict = decide({
            route,
            mode: process.env.PUBLIC_WRITE_GUARD,
            expectedSecret: process.env.PRIVATE_CALL_SECRET,
            ownAddresses: process.env.PUBLIC_WRITE_GUARD_OWN_IPS,
            authorization: req && req.headers ? req.headers.authorization : null,
            sourceIp: (req && (req.ip || (req.socket && req.socket.remoteAddress))) || "",
        });
        if (verdict.refuse) {
            (opts.log || console.warn)(formatLog(verdict));
            if (typeof opts.audit === "function") {
                try { opts.audit(verdict); } catch (err) { /* auditing must never decide */ }
            }
        }
        if (verdict.allow) return next();
        return res.status(403).json({
            success: false,
            error: { message: "Unauthorized Access #3" },
        });
    };
}

module.exports = {
    decide,
    formatLog,
    modeOf,
    normaliseIp,
    sourceAllowed,
    bearerOf,
    PublicWriteGuard,
    MODE_ENFORCE,
    MODE_REPORT,
};
