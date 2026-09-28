/* eslint-disable prettier/prettier */
import { Request, Response, NextFunction } from "express";

const InternalServerCall = (req: Request, res: Response, next: NextFunction) => {
    const allowedHost = "localhost";
    const allowedHostPrefixes = ["10.0.20.", "10.0.10."];

    const host = req?.hostname;

    if (host === allowedHost || allowedHostPrefixes.some((prefix) => host.startsWith(prefix))) {
        next();
    } else {
        return res.status(403).json({
            error: {
                message: "Access forbidden: requests only allowed from internal server",
            },
        });
    }
};

export default InternalServerCall;
