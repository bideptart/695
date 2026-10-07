"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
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
const getSourceIp = (request) => {
    var _a;
    return String(request.ip || ((_a = request.socket) === null || _a === void 0 ? void 0 : _a.remoteAddress) || "")
        .replace(/^::ffff:/, "")
        .trim();
};
const SecurityAlertBarrier = (req, res, next) => {
    var _a, _b;
    const sourceIp = getSourceIp(req);
    /*MCM_NUMBERS_ROUND3_V1*/
    /* The internal code is taken from the header (or the body) - no longer
       from the address. Every caller sends the header; an address is what
       access logs, proxies and browser histories keep. */
    const secureCode = String(req.headers["x-secure-code"] || "").trim() ||
        String(((_b = req.body) === null || _b === void 0 ? void 0 : _b.securityCode) || "").trim();
    const expectedCode = String(process.env.PRIVATE_CALL_SECRET || "").trim();
    const hasValidSecureCode = Boolean(expectedCode && secureCode === expectedCode);
    const isAllowedInternalIp = allowedIpPrefixes.some((prefix) => sourceIp.startsWith(prefix));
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
exports.default = SecurityAlertBarrier;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
