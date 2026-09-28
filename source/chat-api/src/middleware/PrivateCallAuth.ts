import secret from "@/config/secret";
import { Request, NextFunction, Response } from "express";

export const PrivateCallAuth = async (req: Request, res: Response, next: NextFunction): Promise<any> => {
    const token = req.headers.authorization?.split(" ")[1];

    if (secret.PRIVATE_CALL_SECRET == token) {
        next();
    } else {
        return res.status(401).json({
            error: {
                message: `Unauthorized Access`,
            }
        });
    }
};
