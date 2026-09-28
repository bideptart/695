import { Request, Response, NextFunction } from "express";

const InternalServerCall = (req: Request, res: Response, next: NextFunction) => {
    const allowedHosts = new Set(["localhost", "127.0.0.1", "::1"]);
    const allowedHostPrefixes = ["10.0.20.", "10.0.10."];

    const host = String(req?.hostname || "").trim();

    if (allowedHosts.has(host) || allowedHostPrefixes.some((prefix) => host.startsWith(prefix))) {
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
