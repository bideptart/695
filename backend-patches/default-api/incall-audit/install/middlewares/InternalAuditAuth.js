"use strict";
/*MCM_INCALL_AUDIT_V1 -- the gate on POST /api/internal/audit/incall.
 *
 * Modelled on tenant-api's TenantAuthMiddleware requirer
 * (backend-patches/tenant-api/patch_tenant_internal_auth.py), not on this
 * service's own middlewares/PrivateCallAuth.js: PrivateCallAuth answers 401
 * for an unconfigured secret AND for a wrong one, so a caller cannot tell
 * "nobody has wired up the credential yet" from "you got it wrong". This
 * route needs that distinction - 500, fail closed and loud, when NEITHER
 * PRIVATE_CALL_SECRET nor PRIVATE_CALL_SECRET_NEXT is set; 401 for a
 * present-but-wrong or missing bearer. Once PrivateCallAuth itself gains the
 * same distinction this file can fold into it and call that one instead -
 * until then this is one small file, not a second parallel truth about the
 * credential's VALUE. It reads process.env.PRIVATE_CALL_SECRET and
 * _NEXT, the exact two variables PrivateCallAuth gains under e24 and this
 * platform's socket-api sender (e31, e22) already use - both are accepted so
 * a rotation needs no outage, same procedure as README section 8.
 *
 * The comparison is crypto.timingSafeEqual on two equal-length buffers,
 * same shape tenant-api's requirer uses (and default-api's own
 * PrivateCallAuth, which sha256s both sides first instead of length-gating -
 * either is constant time; this one length-gates because the values being
 * compared here are never hashed elsewhere in this codepath and there is no
 * reason to add a hash step this route does not need).
 *
 * The bearer value is never logged, not even on refusal.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.InternalAuditAuth = void 0;
const crypto = require("crypto");

const mcmMatches = (given, expected) => {
    const a = Buffer.from(String(given || ""), "utf8");
    const b = Buffer.from(String(expected || ""), "utf8");
    if (a.length === 0 || a.length !== b.length) {
        return false;
    }
    return crypto.timingSafeEqual(a, b);
};

const InternalAuditAuth = (req, res, next) => {
    const primary = process.env.PRIVATE_CALL_SECRET;
    const rotated = process.env.PRIVATE_CALL_SECRET_NEXT;
    if (!primary && !rotated) {
        console.error("incall-audit: PRIVATE_CALL_SECRET is not set - refusing", JSON.stringify({
            route: `${req.method} ${req.originalUrl || req.url}`,
        }));
        return res.status(500).json({ error: { message: "Internal authentication is not configured" } });
    }
    const presented = String((req.headers && req.headers.authorization) || "").split(" ")[1];
    const ok = Boolean(presented) && ((Boolean(primary) && mcmMatches(presented, primary))
        || (Boolean(rotated) && mcmMatches(presented, rotated)));
    if (!ok) {
        return res.status(401).json({ error: { message: "Unauthorized Access" } });
    }
    return next();
};
exports.InternalAuditAuth = InternalAuditAuth;
