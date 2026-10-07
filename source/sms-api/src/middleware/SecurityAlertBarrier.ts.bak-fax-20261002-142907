import secret from "@/config/secret";
import { NextFunction, Request, Response } from "express";

export const hasValidSecurityAlertBarrier = (req: Request): boolean => {
    const secureCode =
        String(req.headers["x-secure-code"] || "").trim() ||
        String(req.query?.securityCode || "").trim() ||
        String((req.body as any)?.securityCode || "").trim();

    return (
        Boolean(secret.PRIVATE_CALL_SECRET) &&
        secureCode === String(secret.PRIVATE_CALL_SECRET).trim()
    );
};

export const SecurityAlertBarrier = (
    req: Request,
    res: Response,
    next: NextFunction,
): any => {
    if (hasValidSecurityAlertBarrier(req)) {
        return next();
    }

    return res.status(401).json({
        error: {
            message: "Unauthorized internal request",
        },
    });
};
