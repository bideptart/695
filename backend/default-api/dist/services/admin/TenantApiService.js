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
exports.TenantApiService = exports.TenantApiError = void 0;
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
    format: winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json(), /*MCM_NUMBERS_ROUND3_V1*/ require("../../helpers/numbersRound3").redactedFormat(winston_1.default)),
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
const tenantApi = axios_1.default.create();
// Configure axios-retry
(0, axios_retry_1.default)(tenantApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return Math.pow(2, retryCount) * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error) => {
        // Retry on specific error conditions (e.g., network errors, server errors)
        return (error === null || error === void 0 ? void 0 : error.code) === "ECONNREFUSED";
    },
});
// Define a custom error for Tenant API
class TenantApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "TenantApiError";
        this.service = "TENANT";
    }
}
exports.TenantApiError = TenantApiError;
// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 30000, // If tenant API takes longer than 30s, consider it failed
    errorThresholdPercentage: 60, // Open circuit after 60% failed requests
    volumeThreshold: 10,
    rollingCountTimeout: 30000,
    resetTimeout: 15000, // Wait 15 seconds before trying again
};
const breaker = new opossum_1.default(tenantApi, circuitBreakerOptions);
// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () => logger.info("Circuit breaker half-open, testing the API"));
breaker.on("close", () => logger.info("Circuit breaker closed, API healthy again"));
class TenantApiService {
}
exports.TenantApiService = TenantApiService;
_a = TenantApiService;
// Method to call the tenant API
TenantApiService.callTenantApi = (tenantDbName_1, endpoint_1, ...args_1) => __awaiter(void 0, [tenantDbName_1, endpoint_1, ...args_1], void 0, function* (tenantDbName, endpoint, method = "GET", data, user) {
    var _b, _c, _d, _e, _f;
    try {
        const headers = {
            "X-DB-Name": tenantDbName,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-company_uuid": (_b = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _b !== void 0 ? _b : data === null || data === void 0 ? void 0 : data.company_uuid,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-role": user === null || user === void 0 ? void 0 : user.role,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
        };
        const config = {
            method: method,
            url: `http://localhost:${process.env.TENANT_PORT}/api/v1/${endpoint}`,
            headers: headers,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
        };
        // Wrap API call with circuit breaker
        // const response = await breaker.fire(config);
        const response = yield tenantApi(config);
        // Log successful API call
        logger.info(`Tenant API call successful: ${config.url}`, {
            tenantDbName,
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new TenantApiError("No response from tenant API", 500);
        }
        return response;
    }
    catch (error) {
        // Log the error
        logger.error(`Tenant API call failed: ${error.message}`, {
            error: error.stack,
            tenantDbName,
            endpoint,
        });
        if (error.response) {
            const errorMessage = typeof ((_d = (_c = error.response.data) === null || _c === void 0 ? void 0 : _c.error) === null || _d === void 0 ? void 0 : _d.message) === 'string'
                ? error.response.data.error.message
                : JSON.stringify((_f = (_e = error.response.data) === null || _e === void 0 ? void 0 : _e.message) !== null && _f !== void 0 ? _f : error.response.data);
            throw new TenantApiError(`${errorMessage}`, error.response.status);
        }
        else if (error.request) {
            throw new TenantApiError(error, 500);
        }
        else {
            throw new TenantApiError(`Tenant API call failed: ${error.message}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
