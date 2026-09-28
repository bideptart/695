import { NextFunction, Request, Response } from "express";
import { HttpException } from "@/exceptions/HttpException";

export const RequireAdmin = (req: Request, res: Response, next: NextFunction): any => {
    const role = req.user?.role || (req.headers["x-user-role"] as string);

    if (role !== "ADMIN") {
        return HttpException.showErrorMessage(403, "ADMIN role required", res);
    }

    next();
};
