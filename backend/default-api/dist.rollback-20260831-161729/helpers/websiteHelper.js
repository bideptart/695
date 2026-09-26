"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getFrontendDomain = void 0;
const tldts_1 = require("tldts");
const getFrontendDomain = (req) => {
    const normalizeDomain = (domain) => {
        var _a, _b;
        const normalizedDomain = String(domain !== null && domain !== void 0 ? domain : "").trim().replace(/\/+$/, "");
        if (!normalizedDomain) {
            return null;
        }
        const normalizedEnvironment = String((_a = process.env.ENVIRONMENT) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
        const domainToParse = normalizedEnvironment === "development" && normalizedDomain === "http://localhost:5173"
            ? "https://qa.mycountrymobile.com"
            : normalizedDomain;
        const parsedDomain = (0, tldts_1.parse)(domainToParse);
        const parsedRegistrableDomain = String((_b = parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.domain) !== null && _b !== void 0 ? _b : "").trim();
        if (!parsedRegistrableDomain) {
            return null;
        }
        return parsedRegistrableDomain;
    };
    if (req.headers.origin) {
        return normalizeDomain(req.headers.origin);
    }
    if (req.headers.referer) {
        try {
            return normalizeDomain(new URL(req.headers.referer).origin);
        }
        catch (_a) {
            return null;
        }
    }
    return null;
};
exports.getFrontendDomain = getFrontendDomain;
