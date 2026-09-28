import { HttpException } from "@/exceptions/HttpException";
import { IUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";

declare global {
    namespace Express {
        interface Request {
            user?: IUser;
        }
    }
}

export const Auth = async (req: Request, res: Response, next: NextFunction): Promise<Response | void> => {
    const tenantDbName = req.headers["x-db-name"] as string;
    const company_uuid = req.headers["x-user-company_uuid"] as string;
    const user_uuid = req.headers["x-user-user_uuid"] as string;
    const role = req.headers["x-user-role"] as string;
    const username = req.headers["x-user-username"] as string;
    const first_name = req.headers["x-user-first_name"] as string;
    const last_name = req.headers["x-user-last_name"] as string;
    const email = req.headers["x-user-email"] as string;
    const extension = req.headers["x-user-extension"] as string;
    const domain = req.headers["x-user-domain"] as string;


    if (!tenantDbName || !company_uuid || !user_uuid || !role) {
        return HttpException.showErrorMessage(401, `Missing required headers`, res);
    }

    req.user = {
        company_uuid,
        user_uuid,
        role,
        first_name: first_name || null,
        last_name: last_name || null,
        username: username || null,
        email: email || null,
        extension,
        domain,
        connectionTenant: tenantDbName,
    };
    // If valid, pass to the next middleware
    next();
};
