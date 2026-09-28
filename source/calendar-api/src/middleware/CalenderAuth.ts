import { HttpException } from "@/exceptions/HttpException";
import { RequestWithUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";

export const CalenderAuth = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<any> => {
    const requestWithUser = req as RequestWithUser;

    const companyUuid = req.headers["x-tenant-company_uuid"] as string;
    const userUuId = req.headers["x-user-uuid"] as string;
    const role = (
        req.headers["x-user-role"] ||
        req.headers["x-user-role_name"] ||
        req.headers["x-user-role-name"]
    ) as string;
    const roleId = req.headers["x-user-role_id"] as string;
    const userExtension = req.headers["x-user-extension"] as string;
    const userCallerId = req.headers["x-user-caller_id"] as string;
    const siteUuid = req.headers["x-user-site_id"] as string;
    const googleAccessToken = "";
    const outlookAccessToken = "";

    if (!companyUuid || !userUuId) {
        return HttpException.showErrorMessage(401, `Missing required headers`, res);
    }

    // Attach the extracted headers to the request object
    requestWithUser.user = {
        companyUuid: companyUuid,
        userUuid: userUuId,
        role: role,
        roleId: roleId,
        extension: userExtension,
        userCallerId: userCallerId,
        siteUuid: siteUuid,
        googleAccessToken: googleAccessToken,
        outlookAccessToken: outlookAccessToken
    };

    // If valid, pass to the next middleware
    next();
};
