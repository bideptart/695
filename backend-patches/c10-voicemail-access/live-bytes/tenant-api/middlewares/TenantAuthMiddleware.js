"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantAuthMiddleware = void 0;
const TenantAuthMiddleware = async (req, res, next) => {
    const globalReq = req;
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
    // If valid, pass to the next middleware
    next();
};
exports.TenantAuthMiddleware = TenantAuthMiddleware;
//# sourceMappingURL=TenantAuthMiddleware.js.map