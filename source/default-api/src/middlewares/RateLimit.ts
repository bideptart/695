import rateLimit from "express-rate-limit";
import { Request, Response } from "express";

export const RateLimit = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 minute
    max: 10, // Limit each IP to 10 requests per windowMs
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers

    handler: (_req: Request, res: Response) => {
        return res.status(429).json({
            success: false,
            error: {
                message: "Too many attempts. Please try again after some times",
            },
        });
    },
});

export const AppRateLimit = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 140,
    standardHeaders: true,
    legacyHeaders: false,

    handler: (_req: Request, res: Response) => {
        return res.status(429).json({
            success: false,
            error: {
                message: "Too many requests. Please try again later.",
            },
        });
    },
});
