"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantAuthMiddleware = void 0;
/*MCM_TENANT_INTERNAL_AUTH_V1*/
const mcmCrypto = require("crypto");
/* SVC-AUTH-1 step 2: only the literal word "report" turns this gate off.
   Unset, empty or a typo enforces. A security control a missing environment
   variable can silently disable is not a security control (B-NEW-4). */
const mcmInternalAuthMode = (raw) => String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "report" ? "report" : "enforce";
const mcmSecretMatches = (presented, expected) => {
    const a = Buffer.from(String(presented || ""), "utf8");
    const b = Buffer.from(String(expected || ""), "utf8");
    if (a.length === 0 || a.length !== b.length) {
        return false;
    }
    return mcmCrypto.timingSafeEqual(a, b);
};
const TenantAuthMiddleware = async (req, res, next) => {
    const globalReq = req;
    /*MCM_TENANT_INTERNAL_AUTH_V1*/
    /* The headers below say who the caller is. Until this gate existed, nothing
       checked that the caller was entitled to say so. */
    const mcmMode = mcmInternalAuthMode(process.env.TENANT_INTERNAL_AUTH);
    const mcmExpected = process.env.PRIVATE_CALL_SECRET;
    const mcmPresented = String(req.headers["authorization"] || "").split(" ")[1];
    const mcmOk = Boolean(mcmExpected) && mcmSecretMatches(mcmPresented, mcmExpected);
    if (!mcmOk) {
        if (!mcmExpected) {
            /* Fail closed. An unconfigured secret must not mean "admit everyone",
               which is precisely the shape of the bug being fixed. */
            console.error("tenantInternalAuth: PRIVATE_CALL_SECRET is not set - refusing", JSON.stringify({
                route: `${req.method} ${req.originalUrl || req.url}`,
            }));
            return res.status(500).json({ message: "Internal authentication is not configured" });
        }
        if (mcmMode === "enforce") {
            return res.status(401).json({ message: "Unauthorized Access" });
        }
        console.warn("tenantInternalAuth: report mode, would have refused", JSON.stringify({
            route: `${req.method} ${req.originalUrl || req.url}`,
            db: req.headers["x-db-name"] || null,
            company: req.headers["x-user-company_uuid"] || null,
            role: req.headers["x-user-role"] || null,
            presented: mcmPresented ? "wrong" : "absent",
        }));
    }
    const tenantDbName = req.headers["x-db-name"];
    const userUuid = req.headers["x-user-uuid"];
    const companyUuid = req.headers["x-user-company_uuid"];
    const userExtension = req.headers["x-user-extension"];
    const roles = req.headers["x-user-role"];
    const userCallerId = req.headers["x-user-caller_id"];
    if (!tenantDbName || !companyUuid || !userUuid || !roles) {
        return res
            .status(400)
            .json({ message: "Tenant and User headers are required" });
    }
    // Attach the extracted headers to the request object
    globalReq.tenantDbName = tenantDbName;
    globalReq.user = {
        companyUuid: companyUuid,
        userUuid: userUuid,
        roles: roles,
        extension: userExtension,
        userCallerId: userCallerId,
    };
    /*MCM_RECORDING_SCOPE_V1*/
    /* The contact centres this caller may listen to, resolved in default-api
       from MongoDB membership. Absent reads as unresolved, never as "all". */
    globalReq.user.queueReach = require("../utils/tenantRecordingScope").reachFromHeaders(req.headers);
    // If valid, pass to the next middleware
    next();
};
exports.TenantAuthMiddleware = TenantAuthMiddleware;
//# sourceMappingURL=TenantAuthMiddleware.js.map