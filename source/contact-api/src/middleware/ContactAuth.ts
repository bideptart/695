import { HttpException } from "@/exceptions/HttpException";
import { RequestWithUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";

export const ContactAuth = async (req: Request, res: Response, next: NextFunction): Promise<any> => {

    const requestWithUser = req as RequestWithUser;
    const companyUuid = req.headers["x-tenant-company_uuid"] as string;
    const agencyUuid = req.headers["x-tenant-agency_uuid"] as string;
    const userUuId = req.headers["x-user-uuid"] as string;
    const siteUuid = req.headers["x-site-uuid"] as string;
    const roleId = req.headers["x-user-role_id"] as string;
    const userExtension = req.headers["x-user-extension"] as string;
    const userCallerId = req.headers["x-user-caller_id"] as string;
    const domain = req.headers["x-user-domain"] as string;
    const tenantDbName = req.headers["x-db-name"] as string;
    const userFromName = req.headers["X-User-fromName"] as string;
    const userName = req.headers["x-user-name"] as string;

    if (!companyUuid || !userUuId || !tenantDbName) {
        return HttpException.showErrorMessage(401, `Missing required headers`, res);
    }

    requestWithUser.user = {
        companyUuid: companyUuid,
        agencyUuid: agencyUuid,
        siteUuid: siteUuid,
        userUuid: userUuId,
        roleId: roleId,
        extension: userExtension,
        userCallerId: userCallerId,
        domain: domain,
        userFromName: userFromName,
        connectionTenant: tenantDbName,
        userName: userName

    };

    // If valid, pass to the next middleware
    next();
};
