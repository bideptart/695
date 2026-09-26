"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationApiService = exports.NotificationApiError = void 0;
const axios_1 = __importDefault(require("axios"));
const axios_retry_1 = __importDefault(require("axios-retry"));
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
    format: winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json()),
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
// Configure axios-retry
(0, axios_retry_1.default)(notificationApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error) => {
        var _b;
        // Retry on specific error conditions (e.g., network errors, server errors)
        return error.code === "ECONNREFUSED" || ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) >= 500;
    },
});
// Define a custom error for Notification API
class NotificationApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "NotificationApiError";
    }
}
exports.NotificationApiError = NotificationApiError;
// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 10000, // If notification API takes longer than 3s, consider it failed
    errorThresholdPercentage: 50, // Open circuit after 50% failed requests
    resetTimeout: 10000, // Wait 10 seconds before trying again
};
const breaker = new opossum_1.default(notificationApi, circuitBreakerOptions);
// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () => logger.info("Circuit breaker half-open, testing the API"));
breaker.on("close", () => logger.info("Circuit breaker closed, API healthy again"));
class NotificationApiService {
}
exports.NotificationApiService = NotificationApiService;
_a = NotificationApiService;
NotificationApiService.callNotificationApi = async (endpoint, method = "GET", data, user) => {
    var _b, _c, _d, _e;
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
        };
        // Wrap API call with circuit breaker
        // const response = await breaker.fire(config);
        const response = await notificationApi(config);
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
        if (error.response) {
            console.log(`Notification API returned error Data: ${JSON.stringify((_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data)}`);
            throw new NotificationApiError(`${(_e = (_d = (_c = error === null || error === void 0 ? void 0 : error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.message} #Notification`, error.response.status);
        }
        else if (error.request) {
            throw new NotificationApiError(error, 500);
        }
        else {
            throw new NotificationApiError(`${error === null || error === void 0 ? void 0 : error.message} #Notification`, 500);
        }
    }
};
//# sourceMappingURL=NotificationApiService.js.map