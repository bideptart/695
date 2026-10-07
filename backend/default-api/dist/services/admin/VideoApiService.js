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
exports.VideoApiService = exports.VideoApiError = void 0;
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
    format: winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json(), /*MCM_NUMBERS_ROUND3_V1*/ require("../../helpers/numbersRound3").redactedFormat(winston_1.default) // Logs in structured JSON format
    ),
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
const videoApi = axios_1.default.create();
// Configure axios-retry
(0, axios_retry_1.default)(videoApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return Math.pow(2, retryCount) * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error) => {
        var _b;
        // Retry on specific error conditions (e.g., network errors, server errors)
        return error.code === "ECONNREFUSED" || ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) >= 500;
    },
});
// Define a custom error for Video API
class VideoApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "VideoApiError";
        this.service = 'VIDEO';
    }
}
exports.VideoApiError = VideoApiError;
// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 30000, // If video API takes longer than 30s, consider it failed
    errorThresholdPercentage: 60, // Open circuit after 60% failed requests
    volumeThreshold: 10,
    rollingCountTimeout: 30000,
    resetTimeout: 15000, // Wait 15 seconds before trying again
};
const breaker = new opossum_1.default(videoApi, circuitBreakerOptions);
// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () => logger.info("Circuit breaker half-open, testing the API"));
breaker.on("close", () => logger.info("Circuit breaker closed, API healthy again"));
class VideoApiService {
}
exports.VideoApiService = VideoApiService;
_a = VideoApiService;
VideoApiService.callVideoApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "POST", data, user) {
    var _b, _c, _d, _e;
    try {
        const headers = {
            "X-Tenant-company_uuid": (_b = data === null || data === void 0 ? void 0 : data.company_uuid) !== null && _b !== void 0 ? _b : "123",
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-Site-uuid": user === null || user === void 0 ? void 0 : user.site_uuid,
            // "X-User-role_id": user?.role,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
        };
        const config = {
            method: method,
            url: `http://localhost:${process.env.VIDEO_PORT}/api/v1/${endpoint}`,
            headers: headers,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
        };
        // Wrap API call with circuit breaker
        // const response = await breaker.fire(config);
        const response = yield videoApi(config);
        // Log successful API call
        logger.info(`Video server call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new VideoApiError("No response from video API", 500);
        }
        return response;
    }
    catch (error) {
        // Log the error
        logger.error(`Video server call failed: ${error.message}`, {
            error: error.stack,
            endpoint,
        });
        if (error.response) {
            throw new VideoApiError(`${(_e = (_d = (_c = error === null || error === void 0 ? void 0 : error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.message}`, error.response.status);
        }
        else if (error.request) {
            throw new VideoApiError(error, 500);
        }
        else {
            throw new VideoApiError(`${error === null || error === void 0 ? void 0 : error.message}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
