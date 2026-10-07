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
exports.CRMApiService = exports.crmApiError = void 0;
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
const crmApi = axios_1.default.create();
const CRM_TIMEOUT_MS = 30000;
const CRM_BREAKER_TIMEOUT_MS = 32000;
// Define a custom error for Contact API
class crmApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "crmApiError";
        this.service = "CRM";
    }
}
exports.crmApiError = crmApiError;
const breaker = new opossum_1.default((config) => crmApi(config), {
    timeout: CRM_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("CRM API circuit opened"));
breaker.on("halfOpen", () => logger.info("CRM API circuit half-open"));
breaker.on("close", () => logger.info("CRM API circuit closed"));
class CRMApiService {
}
exports.CRMApiService = CRMApiService;
_a = CRMApiService;
// Method to call the contact API
CRMApiService.callCRMApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "GET", data, user, queryParams) {
    var _b, _c;
    try {
        const headers = {
            "X-Tenant-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-name": `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`,
            "X-Site-uuid": user === null || user === void 0 ? void 0 : user.site_uuid,
            "x-User-Domain": user === null || user === void 0 ? void 0 : user.domain,
            "X-User-role_id": user === null || user === void 0 ? void 0 : user.role,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
        };
        const config = {
            method: method,
            url: `http://localhost:${process.env.CRM_INTEGRATION_PORT}/api/v1/${endpoint}`,
            headers: headers,
            params: queryParams ? queryParams : method === 'GET' ? data : undefined,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            timeout: CRM_TIMEOUT_MS,
        };
        const response = yield breaker.fire(config);
        // Log successful API call
        logger.info(`Contact API call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new crmApiError("No response from CRM_INTEGRATION API", 500);
        }
        return response;
    }
    catch (error) {
        logger.error(`CRM API call failed: ${error === null || error === void 0 ? void 0 : error.message}`, {
            error: error === null || error === void 0 ? void 0 : error.stack,
            endpoint,
        });
        if (error instanceof crmApiError) {
            throw error;
        }
        if ((error === null || error === void 0 ? void 0 : error.code) === "EOPENBREAKER") {
            throw new crmApiError(`CRM API is temporarily unavailable #${endpoint}`, 503);
        }
        if ((error === null || error === void 0 ? void 0 : error.code) === "ETIMEDOUT" ||
            (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED") {
            throw new crmApiError(`CRM API request timed out #${endpoint}`, 504);
        }
        if (axios_1.default.isAxiosError(error)) {
            const status = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) || 500;
            const errorData = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.data) || error.message;
            throw new crmApiError(`CRMApiService error: ${JSON.stringify(errorData)}`, status);
        }
        throw new crmApiError((error === null || error === void 0 ? void 0 : error.message) || "CRM API request failed", 500);
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
