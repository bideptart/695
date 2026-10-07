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
exports.MediaApiService = exports.MediaApiError = void 0;
const axios_1 = __importDefault(require("axios"));
const opossum_1 = __importDefault(require("opossum"));
const winston_1 = __importDefault(require("winston"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
// Logger setup
const logDir = path_1.default.join(__dirname, "../../logs");
// Ensure the log directory exists
if (!fs_1.default.existsSync(logDir)) {
    fs_1.default.mkdirSync(logDir, { recursive: true });
}
// Get today's date for log file naming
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
const mediaApi = axios_1.default.create();
const MEDIA_TIMEOUT_MS = 30000;
const MEDIA_BREAKER_TIMEOUT_MS = 32000;
// Define a custom error for Media API
class MediaApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "MediaApiError";
        this.service = "MEDIA";
    }
}
exports.MediaApiError = MediaApiError;
const breaker = new opossum_1.default((config) => mediaApi(config), {
    timeout: MEDIA_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("Media API circuit opened"));
breaker.on("halfOpen", () => logger.info("Media API circuit half-open"));
breaker.on("close", () => logger.info("Media API circuit closed"));
class MediaApiService {
}
exports.MediaApiService = MediaApiService;
_a = MediaApiService;
// Method to call the media API
MediaApiService.callMediaApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "GET", data) {
    var _b, _c, _d, _e, _f, _g, _h;
    try {
        const config = {
            method: method,
            url: `http://localhost:${process.env.MEDIA_PORT}/api/v1/${endpoint}`,
            // headers: headers,
            data: ["POST", "DELETE"].includes(method) ? data : undefined,
            timeout: MEDIA_TIMEOUT_MS,
        };
        const response = yield breaker.fire(config);
        // Log successful API call
        logger.info(`Media server call successful: ${config.url}`, {
            // tenantDbName,
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new MediaApiError("No response from media API", 500);
        }
        return response;
    }
    catch (error) {
        // Log the error
        logger.error(`Media server call failed: ${error.message}`, {
            error: error.stack,
            // tenantDbName,
            endpoint,
        });
        if (error instanceof MediaApiError) {
            throw error;
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "EOPENBREAKER") {
            throw new MediaApiError(`Media API is temporarily unavailable #${endpoint}`, 503);
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "ETIMEDOUT" ||
            (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED") {
            throw new MediaApiError(`Media API request timed out #${endpoint}`, 504);
        }
        else if (error.response) {
            const errorMessage = ((_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.message) ? (_e = (_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.message : (_h = (_g = (_f = error === null || error === void 0 ? void 0 : error.response) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.error) === null || _h === void 0 ? void 0 : _h.message;
            throw new MediaApiError(`${errorMessage}`, error.response.status);
        }
        else if (error.request) {
            throw new MediaApiError((error === null || error === void 0 ? void 0 : error.message) || "Media API request did not receive a response", 500);
        }
        else {
            throw new MediaApiError(`${error === null || error === void 0 ? void 0 : error.message}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
