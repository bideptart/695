import { NextFunction, Request, Response } from "express";

export const PrivateCallAuth = async (
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<any> => {
    const token = req.headers.authorization?.split(" ")[1];

    if (process.env.PRIVATE_CALL_SECRET && process.env.PRIVATE_CALL_SECRET === token) {
        return next();
    }

    return res.status(401).json({
        error: {
            message: "Unauthorized Access",
        },
    });
};
