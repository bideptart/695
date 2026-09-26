"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const formatBodyForLog = (value) => {
    if (Array.isArray(value)) {
        return value.map((item) => formatBodyForLog(item));
    }
    if (!value || typeof value !== "object") {
        return value;
    }
    return Object.entries(value).reduce((result, [key, item]) => {
        if (key === "raw_text" && typeof item === "string") {
            result[key] = `[omitted, length=${item.length}]`;
            return result;
        }
        if (key === "content" && typeof item === "string") {
            result[key] = `[omitted, length=${item.length}]`;
            return result;
        }
        if (key === "chunks" && Array.isArray(item)) {
            result[key] = `[omitted, count=${item.length}]`;
            return result;
        }
        result[key] = formatBodyForLog(item);
        return result;
    }, {});
};
const Logger = (req, res, next) => {
    const isoDate = new Date().toISOString();
    const ymdDate = isoDate.substring(0, 10);
    const logDir = path_1.default.join(__dirname, "../../logs");
    if (!fs_1.default.existsSync(logDir)) {
        fs_1.default.mkdirSync(logDir, { recursive: true });
    }
    const logFilePath = path_1.default.join(logDir, `requests-${ymdDate}.log`);
    // Log request details
    const logRequestDetails = () => {
        const requestBodyForLog = formatBodyForLog(req.body);
        // const requestHeaderForLog = { ...req.headers };
        if (requestBodyForLog === null || requestBodyForLog === void 0 ? void 0 : requestBodyForLog.password) {
            requestBodyForLog.password = "*****";
        }
        /*
        if (requestHeaderForLog?.authorization) { requestHeaderForLog.authorization = '*****'; }
        const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)} - Headers: ${JSON.stringify(requestHeaderForLog)}\n`;
        */
        if (req.url !== "/api/v1/view-logs") {
            const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\n`;
            fs_1.default.appendFileSync(logFilePath, log);
        }
    };
    // Log response details
    const logResponseDetails = (statusCode, responseBody) => {
        if (req.url !== "/api/v1/view-logs") {
            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${responseBody}\n\n`;
            fs_1.default.appendFileSync(logFilePath, log);
        }
    };
    logRequestDetails();
    let oldEnd = res.end;
    res.end = function (body) {
        logResponseDetails(res.statusCode, body);
        return oldEnd.apply(res, arguments);
    };
    /*
      const originalSend = res.send;
      res.send = function (body: any) {
          logResponseDetails(res.statusCode, body);
          
          return originalSend.apply(this, arguments as any);
      };
      */
    next();
};
exports.default = Logger;
//# sourceMappingURL=Logger.js.map