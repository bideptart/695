import { Request, NextFunction, Response } from "express";

export const PrivateCallAuth = async (req: Request, res: Response, next: NextFunction): Promise<any> => {
    const expectedSecret = process.env.PRIVATE_CALL_SECRET?.trim();
    const authorization = req.headers.authorization?.trim();

    // Fail closed when the internal-call secret is not configured or the
    // request does not contain a valid Bearer token.
    if (!expectedSecret || !authorization) {
        return res.status(401).json({
            error: {
                message: "Unauthorized Access #1",
            },
        });
    }

    const [scheme, token, ...extraParts] = authorization.split(/\s+/);

    if (scheme.toLowerCase() === "bearer" && token && extraParts.length === 0 && expectedSecret === token) {
        next();
    } else {
        return res.status(401).json({
            error: {
                message: "Unauthorized Access #2",
            },
        });
    }
};
