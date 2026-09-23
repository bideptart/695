"use strict";
/* MCM_PUBLIC_WRITE_GUARD_V1
   Six write routes in default-api's dist carry no auth middleware at all and are
   reachable from the internet through nginx's `location /` on
   api2.mycountrymobile.com. Every one of them is machine-to-machine by shape:
   none is referenced by the unified frontend, none is called by any service on
   181, and none carries a provider signature scheme. So the credential they
   should present is the one the platform already uses between its own
   processes - PRIVATE_CALL_SECRET as a Bearer token, exactly as
   middlewares/PrivateCallAuth.js checks it and campaign-api already sends it.
   No second scheme is invented here.

   This module is the DECISION only. It performs no IO, reads no globals other
   than what it is handed, and never writes a response. The middleware below it
   turns a decision into a 403 or a log line. */

const crypto = require("crypto");

const MODE_ENFORCE = "enforce";
const MODE_REPORT = "report";

/* Only the literal word "enforce" refuses. Anything else - including the
   variable being absent - is report: log "would-refuse" and allow. That is the
   opposite default from TENANT_INTERNAL_AUTH on purpose; this package is
   deployed so the owner's developer can watch for a legitimate caller nobody
   accounted for BEFORE any traffic is refused. */
function modeOf(raw) {
    return String(raw || "").trim().toLowerCase() === MODE_ENFORCE ? MODE_ENFORCE : MODE_REPORT;
}

/* Constant-time comparison, same shape as PrivateCallAuth.sameSecret: both
   sides are hashed to a fixed length first, so neither the content nor the
   length of a guess changes how long it takes. */
function sameSecret(expected, given) {
    const a = crypto.createHash("sha256").update(String(expected), "utf8").digest();
    const b = crypto.createHash("sha256").update(String(given), "utf8").digest();
    return crypto.timingSafeEqual(a, b);
}

/* Strip the IPv4-mapped IPv6 form Express reports for a loopback connection. */
function normaliseIp(raw) {
    const ip = String(raw || "").trim();
    return ip.toLowerCase().startsWith("::ffff:") ? ip.slice(7) : ip;
}

function isLoopback(ip) {
    return ip === "127.0.0.1" || ip === "::1" || ip.startsWith("127.");
}

/* The docker bridge range 172.16.0.0/12 is 172.16.x.x through 172.31.x.x. */
function isDockerBridge(ip) {
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    const first = Number(parts[0]);
    const second = Number(parts[1]);
    if (first !== 172 || !Number.isInteger(second)) return false;
    return second >= 16 && second <= 31;
}

/* The box's own public address: a service on 181 that dials the host by name
   rather than by loopback arrives from here. Configurable so the value is not
   welded into the compiled file. */
function ownAddresses(raw) {
    return String(raw == null ? "104.194.8.181" : raw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
}

function sourceAllowed(ip, own) {
    return isLoopback(ip) || isDockerBridge(ip) || own.indexOf(ip) !== -1;
}

/* Pull the Bearer token out of an Authorization header, or null. The same
   strictness as PrivateCallAuth: exactly two parts, scheme "bearer". */
function bearerOf(authorization) {
    const header = String(authorization || "").trim();
    if (!header) return null;
    const parts = header.split(/\s+/);
    if (parts.length !== 2) return null;
    if (parts[0].toLowerCase() !== "bearer") return null;
    return parts[1] || null;
}

/* decide() answers three things and never more: may this request proceed, what
   would we say if we refused, and which of the two modes produced that answer.
   `refuse` is what enforce mode WOULD do; `allow` is what actually happens. In
   report mode refuse is true and allow is true at the same time - that is the
   whole point of report mode and the tests assert it. */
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
        // Fail closed: a guard whose secret was never configured is not a guard.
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
        // The shape C9's normaliseOutcome accepts, so a refusal can be audited
        // through the outcome API without a second vocabulary.
        outcome: refuse ? "denied" : "succeeded",
        statusCode: refuse && mode === MODE_ENFORCE ? 403 : 200,
    };
}

/* One line per would-be refusal, with the route, the source and the reason, so
   the owner's developer can read a day of it and see whether any legitimate
   caller is about to be cut off. Nothing is logged for an allowed request that
   presented a valid credential - that would drown the signal. */
function formatLog(verdict) {
    const what = verdict.mode === MODE_ENFORCE ? "refused" : "would-refuse";
    return "publicWriteGuard: " + what +
        " route=" + verdict.route +
        " source=" + (verdict.sourceIp || "unknown") +
        " reason=" + verdict.reason +
        " mode=" + verdict.mode;
}

/* The Express half. `route` names the mounted path so a log line is readable
   without cross-referencing a line number. `audit` is the seam: when the C9
   outcome writer is present on the box it is handed the verdict; when it is
   not, the log line is the record. */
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
            const line = formatLog(verdict);
            (opts.log || console.warn)(line);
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
