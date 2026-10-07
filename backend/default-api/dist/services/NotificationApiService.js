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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationApiService = exports.NotificationApiError = void 0;
const axios_1 = __importDefault(require("axios"));
const opossum_1 = __importDefault(require("opossum"));
const winston_1 = __importDefault(require("winston"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
// Logger setup
const logDir = path_1.default.join(__dirname, "../../logs");
// Ensure the log directory exists
if (!fs_1.default.existsSync(logDir)) {
    fs_1.default.mkdirSync(logDir, { recursive: true });
}
const isoDate = new Date().toISOString();
const ymdDate = isoDate.substring(0, 10); // e.g., 2024-10-11
// Configure Winston logger
const logger = winston_1.default.createLogger({
    level: "info",
    format: winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json(), /*MCM_NUMBERS_ROUND3_V1*/ require("../helpers/numbersRound3").redactedFormat(winston_1.default)),
    transports: [
        // Error log file (e.g., /logs/errors-YYYY-MM-DD.log)
        new winston_1.default.transports.File({
            filename: path_1.default.join(logDir, `errors-${ymdDate}.log`),
            level: "error",
        }),
        // Combined log file (e.g., /logs/combined-YYYY-MM-DD.log)
        new winston_1.default.transports.File({
            filename: path_1.default.join(logDir, `combined-${ymdDate}.log`),
        }),
    ],
});
// Create an axios instance
const notificationApi = axios_1.default.create();
const NOTIFICATION_TIMEOUT_MS = 30000;
const NOTIFICATION_BREAKER_TIMEOUT_MS = 32000;
// Define a custom error for Notification API
class NotificationApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "NotificationApiError";
        this.service = "NOTIFICATION";
    }
}
exports.NotificationApiError = NotificationApiError;
const breaker = new opossum_1.default((config) => notificationApi(config), {
    timeout: NOTIFICATION_BREAKER_TIMEOUT_MS,
    errorThresholdPercentage: 60,
    volumeThreshold: 10,
    rollingCountTimeout: 30000,
    resetTimeout: 15000,
    errorFilter: (error) => {
        var _b, _c;
        const statusCode = Number((_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.status) !== null && _c !== void 0 ? _c : 0);
        return statusCode >= 400 && statusCode < 500;
    },
});
// Circuit breaker events
breaker.on("open", () => logger.warn("Notification API circuit opened"));
breaker.on("halfOpen", () => logger.info("Notification API circuit half-open"));
breaker.on("close", () => logger.info("Notification API circuit closed"));
class NotificationApiService {
}
exports.NotificationApiService = NotificationApiService;
_a = NotificationApiService;
NotificationApiService.callNotificationApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "GET", data, user) {
    var _b, _c;
    try {
        const headers = {
            "X-Tenant-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            // "X-User-role_id": user?.role,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
        };
        const config = {
            method: method,
            url: `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/${endpoint}`,
            headers: headers,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            timeout: NOTIFICATION_TIMEOUT_MS,
        };
        const response = yield breaker.fire(config);
        // Log successful API call
        logger.info(`Notification server call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new NotificationApiError("No response from notification API", 500);
        }
        return response;
    }
    catch (error) {
        // Log the error
        logger.error(`Notification server call failed: ${error.message}`, {
            error: error.stack,
            endpoint,
        });
        if (error instanceof NotificationApiError) {
            throw error;
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "EOPENBREAKER") {
            throw new NotificationApiError(`Notification API is temporarily unavailable #${endpoint}`, 503);
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "ETIMEDOUT" ||
            (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED") {
            throw new NotificationApiError(`Notification API request timed out #${endpoint}`, 504);
        }
        else if (error.response) {
            const responseData = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data;
            const responseMessage = ((_c = responseData === null || responseData === void 0 ? void 0 : responseData.error) === null || _c === void 0 ? void 0 : _c.message) ||
                (responseData === null || responseData === void 0 ? void 0 : responseData.message) ||
                (error === null || error === void 0 ? void 0 : error.message) ||
                "Notification API request failed";
            throw new NotificationApiError(responseMessage, error.response.status);
        }
        else if (error.request) {
            throw new NotificationApiError((error === null || error === void 0 ? void 0 : error.message) || "Notification API request did not receive a response", 500);
        }
        else {
            throw new NotificationApiError(`${error === null || error === void 0 ? void 0 : error.message}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
