import { NextFunction, Request, Response } from "express";

const allowedIpPrefixes = [
    "10.",
    "127.",
    "::1",
    "192.168.",
    "172.16.",
    "172.17.",
    "172.18.",
    "172.19.",
    "172.20.",
    "172.21.",
    "172.22.",
    "172.23.",
    "172.24.",
    "172.25.",
    "172.26.",
    "172.27.",
    "172.28.",
    "172.29.",
    "172.30.",
    "172.31.",
];

const getSourceIp = (request: Request): string => {
    return String(request.ip || request.socket?.remoteAddress || "")
        .replace(/^::ffff:/, "")
        .trim();
};

const SecurityAlertBarrier = (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    const sourceIp = getSourceIp(req);
    const secureCode =
        String(req.headers["x-secure-code"] || "").trim() ||
        String(req.query?.securityCode || "").trim() ||
        String((req.body as any)?.securityCode || "").trim();

    const expectedCode = String(process.env.PRIVATE_CALL_SECRET || "").trim();
    const hasValidSecureCode = Boolean(expectedCode && secureCode === expectedCode);
    const isAllowedInternalIp = allowedIpPrefixes.some((prefix) =>
        sourceIp.startsWith(prefix),
    );

    if (hasValidSecureCode || isAllowedInternalIp) {
        return next();
    }

    return res.status(403).json({
        success: false,
        message: "Access forbidden: internal or signed requests only",
        error: {
            message: "Access forbidden: internal or signed requests only",
        },
    });
};

export default SecurityAlertBarrier;
