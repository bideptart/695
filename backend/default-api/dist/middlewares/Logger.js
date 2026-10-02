"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
/*MCM_FAX_SETTLEMENT_V1*/
/* What this file may hold is decided in helpers/requestLogRedaction: field
   names the list below does not know (otp, card numbers), values that are
   secret whatever they are called (Stripe's client secret arrives in a field
   named payment_intent), and the address line. It changes the text written to
   the log file and nothing else - not the request, not the response. */
const requestLogRedaction = require("../helpers/requestLogRedaction");
const sensitiveLogKeys = [
    "password",
    "token",
    "authorization",
    "secret",
    "api_key",
    "apikey",
    "access_token",
    "accesstoken",
    "refresh_token",
    "refreshtoken",
    "client_secret",
    "clientsecret",
    "private_key",
    "privatekey",
];
const maskSensitiveLogData = (value) => {
    if (Array.isArray(value)) {
        return value.map((item) => maskSensitiveLogData(item));
    }
    if (!value || typeof value !== "object") {
        return value;
    }
    return Object.entries(value).reduce((result, [key, item]) => {
        const normalizedKey = key.toLowerCase();
        const isSensitive = sensitiveLogKeys.some((sensitiveKey) => normalizedKey.includes(sensitiveKey));
        result[key] = (isSensitive || requestLogRedaction.isSecretKey(key)) ? "*****" : maskSensitiveLogData(item);
        return result;
    }, {});
};
const omitRowsArrayForLog = (value) => {
    if (Array.isArray(value)) {
        return value.map((item) => omitRowsArrayForLog(item));
    }
    if (!value || typeof value !== "object") {
        return value;
    }
    return Object.entries(value).reduce((result, [key, item]) => {
        if (key === "rows" && Array.isArray(item)) {
            return result;
        }
        result[key] = omitRowsArrayForLog(item);
        return result;
    }, {});
};
const Logger = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    const isoDate = new Date().toISOString();
    const ymdDate = isoDate.substring(0, 10);
    const logDir = path_1.default.join(__dirname, "../../logs");
    if (!fs_1.default.existsSync(logDir)) {
        fs_1.default.mkdirSync(logDir, { recursive: true });
    }
    const logFilePath = path_1.default.join(logDir, `requests-${ymdDate}.log`);
    const internalRoute = [
        "/api/logs",
        "/api/logs/file",
        `/api/logs/requests-${ymdDate}.log`,
        `/logs/combined-${ymdDate}.log`,
        `/logs/errors-${ymdDate}.log`,
    ];
    const isInternalRoute = internalRoute.some((route) => req.url.includes(route));
    const shouldOmitRowsFromResponseLog = Boolean(req.body &&
        typeof req.body === "object" &&
        !Buffer.isBuffer(req.body) &&
        ("page" in req.body || "limit" in req.body));
    const logRequestDetails = () => {
        const requestBodyForLog = maskSensitiveLogData(requestLogRedaction.bodyForLog(req.body));
        return `[${new Date().toISOString()}] Request: ${req.method} IP: ${clientIp} URL: ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}`;
    };
    const formatResponseBodyForLog = (responseBody) => {
        const contentType = String(res.getHeader("content-type") || "").toLowerCase();
        const isFileResponse = Boolean(res.getHeader("content-disposition"));
        const isHtmlResponse = contentType.includes("text/html");
        const isTextResponse = !contentType || /^(text\/)|json|xml|javascript|x-www-form-urlencoded/.test(contentType);
        const isBufferBody = Buffer.isBuffer(responseBody);
        const isBinaryBody = responseBody instanceof Uint8Array && !isBufferBody;
        if (isFileResponse || isHtmlResponse || !isTextResponse || isBinaryBody) {
            const responseSize = responseBody instanceof Uint8Array
                ? responseBody.byteLength
                : typeof responseBody === "string"
                    ? Buffer.byteLength(responseBody, "utf8")
                    : res.getHeader("content-length");
            return `[response body omitted${responseSize ? `, size=${responseSize}` : ""}${contentType ? `, content-type=${contentType}` : ""}]`;
        }
        const responseText = isBufferBody ? responseBody.toString("utf8") : responseBody;
        if (typeof responseText === "string") {
            if (contentType.includes("json")) {
                try {
                    const responseLogData = maskSensitiveLogData(JSON.parse(responseText));
                    return JSON.stringify(shouldOmitRowsFromResponseLog
                        ? omitRowsArrayForLog(responseLogData)
                        : responseLogData);
                }
                catch (error) {
                    return responseText;
                }
            }
            return responseText;
        }
        try {
            const responseLogData = maskSensitiveLogData(responseText);
            return JSON.stringify(shouldOmitRowsFromResponseLog
                ? omitRowsArrayForLog(responseLogData)
                : responseLogData);
        }
        catch (error) {
            return String(responseText);
        }
    };
    const logResponseDetails = (statusCode, responseBody) => {
        if (isInternalRoute) {
            return;
        }
        const log = `\n${requestLog}\n[${new Date().toISOString()}] Response: ${statusCode} - Body: ${formatResponseBodyForLog(responseBody)}\n`;
        fs_1.default.appendFile(logFilePath, requestLogRedaction.redactLogText(log), (error) => {
            if (error) {
                console.error("Unable to append request log:", error);
            }
        });
    };
    const clientIp = yield CommonHelper_1.default.getClientIp(req);
    const requestLog = logRequestDetails();
    const oldEnd = res.end;
    res.end = function (body) {
        logResponseDetails(res.statusCode, body);
        return oldEnd.apply(res, arguments);
    };
    next();
});
exports.default = Logger;
