"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppRateLimit = exports.RateLimit = void 0;
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
exports.RateLimit = (0, express_rate_limit_1.default)({
    windowMs: 1 * 60 * 1000, // 1 minute
    // max: 10, // Limit each IP to 10 requests per windowMs
    max: 10000, // raised for load testing
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    handler: (_req, res) => {
        return res.status(429).json({
            success: false,
            error: {
                message: "Too many attempts. Please try again after some times",
            },
        });
    },
});
exports.AppRateLimit = (0, express_rate_limit_1.default)({
    windowMs: 1 * 60 * 1000,
    // max: 120,
    max: 10000, // raised for load testing
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
        return res.status(429).json({
            success: false,
            error: {
                message: "Too many requests. Please try again later.",
            },
        });
    },
});
