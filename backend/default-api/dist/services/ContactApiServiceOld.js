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
exports.ContactApiService = exports.ContactApiError = void 0;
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
// Get today's date for log file naming
const isoDate = new Date().toISOString();
const ymdDate = isoDate.substring(0, 10); // e.g., 2024-10-11
// Configure Winston logger
const logger = winston_1.default.createLogger({
    level: "info",
    format: winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json(), /*MCM_NUMBERS_ROUND3_V1*/ require("../helpers/numbersRound3").redactedFormat(winston_1.default) // Logs in structured JSON format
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
const ContactApi = axios_1.default.create();
// Configure axios-retry
(0, axios_retry_1.default)(ContactApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return Math.pow(2, retryCount) * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error) => {
        // Retry on specific error conditions (e.g., network errors, server errors)
        return (error === null || error === void 0 ? void 0 : error.code) === "ECONNREFUSED";
    },
});
// Define a custom error for Contact API
class ContactApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "ContactApiError";
    }
}
exports.ContactApiError = ContactApiError;
// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 30000, // If Contact API takes longer than 30s, consider it failed
    errorThresholdPercentage: 60, // Open circuit after 60% failed requests
    volumeThreshold: 10,
    rollingCountTimeout: 30000,
    resetTimeout: 15000, // Wait 15 seconds before trying again
};
const breaker = new opossum_1.default(ContactApi, circuitBreakerOptions);
// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () => logger.info("Circuit breaker half-open, testing the API"));
breaker.on("close", () => logger.info("Circuit breaker closed, API healthy again"));
class ContactApiService {
}
exports.ContactApiService = ContactApiService;
_a = ContactApiService;
// Method to call the Contact API
ContactApiService.callContactApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "GET", data, user, queryParams // Optional query parameters
) {
    var _b, _c;
    try {
        const headers = {
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
        };
        // Serialize queryParams to a query string
        const queryString = queryParams
            ? `?${new URLSearchParams(queryParams).toString()}`
            : "";
        const config = {
            method: method,
            url: `http://127.0.0.1:${process.env.CONTACT_PORT}/contact/${endpoint}${queryString}`,
            headers: headers,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
        };
        // Wrap API call with circuit breaker
        // const response = await breaker.fire(config);
        const response = yield ContactApi(config);
        // Log successful API call
        logger.info(`Contact API call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new ContactApiError("No response from Contact API", 500);
        }
        return response;
    }
    catch (error) {
        // Log the error
        logger.error(`Contact API call failed: ${error.message}`, {
            error: error.stack,
            endpoint,
        });
        if (error.response) {
            throw new ContactApiError(`${(_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.message}`, error.response.status);
        }
        else if (error.request) {
            throw new ContactApiError(error, 500);
        }
        else {
            throw new ContactApiError(`Contact API call failed: ${error.message}`, 500);
        }
    }
});
ContactApiService.fetchContactByPhone = (endpoint, user) => __awaiter(void 0, void 0, void 0, function* () {
    var _b, _c;
    try {
        const headers = {
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
        };
        const config = {
            method: 'GET',
            url: `http://localhost:${process.env.CONTACT_PORT}/contact/${endpoint}`,
            headers: headers
        };
        // Wrap API call with circuit breaker
        // const response = await breaker.fire(config);
        const response = yield ContactApi(config);
        // Log successful API call
        logger.info(`Contact API call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new ContactApiError("No response from Contact API", 500);
        }
        return response.data;
    }
    catch (error) {
        // Log the error
        logger.error(`Contact API call failed: ${error.message}`, {
            error: error.stack,
            endpoint,
        });
        if (error.response) {
            throw new ContactApiError(`${(_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.message}`, error.response.status);
        }
        else if (error.request) {
            throw new ContactApiError(error, 500);
        }
        else {
            throw new ContactApiError(`Contact API call failed: ${error.message}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
