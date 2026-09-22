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
const tenantApi = axios_1.default.create();
/*MCM_TENANT_CLIENT_AUTH_V1*/
/* SVC-AUTH-1 step 1: present the internal shared secret on every call to
   tenant-api. tenant-api's TenantAuthMiddleware trusts headers alone today, so
   step 2 makes it require this. campaign-api already sends exactly this header
   to tenant-api's /internal/* routes with the same secret; this is that scheme,
   extended to the other caller. Sending it changes nothing until step 2 ships.
   If the variable is absent the header is simply omitted - this step must never
   be the thing that breaks a call. */
tenantApi.interceptors.request.use((config) => {
    const mcmSecret = process.env.PRIVATE_CALL_SECRET;
    if (mcmSecret) {
        config.headers = Object.assign({}, config.headers, { Authorization: `Bearer ${mcmSecret}` });
    }
    return config;
});
const configuredTenantTimeout = Number(process.env.TENANT_API_TIMEOUT_MS || 30000);
const TENANT_TIMEOUT_MS = Number.isFinite(configuredTenantTimeout) && configuredTenantTimeout > 0 ? configuredTenantTimeout : 30000;
const TENANT_BREAKER_TIMEOUT_MS = TENANT_TIMEOUT_MS + 2000;
// Define a custom error for Tenant API
class TenantApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.service = "TENANT";
        this.name = "TenantApiError";
    }
}
exports.TenantApiError = TenantApiError;
const breaker = new opossum_1.default((config) => tenantApi(config), {
    timeout: TENANT_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("Tenant API circuit opened"));
breaker.on("halfOpen", () => logger.info("Tenant API circuit half-open"));
breaker.on("close", () => logger.info("Tenant API circuit closed"));
const toTenantApiError = (error, endpoint) => {
    var _b;
    if (error instanceof TenantApiError) {
        return error;
    }
    if ((error === null || error === void 0 ? void 0 : error.code) === "EOPENBREAKER") {
        return new TenantApiError(`Tenant API is temporarily unavailable #${endpoint}`, 503);
    }
    if ((error === null || error === void 0 ? void 0 : error.code) === "ETIMEDOUT" ||
        (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED") {
        return new TenantApiError(`Tenant API request timed out #${endpoint}`, 504);
    }
    if (error === null || error === void 0 ? void 0 : error.response) {
        const responseData = error.response.data;
        const responseMessage = ((_b = responseData === null || responseData === void 0 ? void 0 : responseData.error) === null || _b === void 0 ? void 0 : _b.message) ||
            (responseData === null || responseData === void 0 ? void 0 : responseData.message) ||
            (typeof responseData === "string" ? responseData : "") ||
            (error === null || error === void 0 ? void 0 : error.message) ||
            "Tenant API request failed";
        return new TenantApiError(responseMessage, error.response.status);
    }
    if (error === null || error === void 0 ? void 0 : error.request) {
        return new TenantApiError((error === null || error === void 0 ? void 0 : error.message) || "Tenant API request did not receive a response", 500);
    }
    return new TenantApiError(`Tenant API call failed: ${(error === null || error === void 0 ? void 0 : error.message) || "Unknown error"}`, 500);
};
class TenantApiService {
}
exports.TenantApiService = TenantApiService;
_a = TenantApiService;
// Method to call the tenant API
TenantApiService.callTenantApi = (tenantDbName_1, endpoint_1, ...args_1) => __awaiter(void 0, [tenantDbName_1, endpoint_1, ...args_1], void 0, function* (tenantDbName, endpoint, method = "GET", data, user) {
    try {
        const headers = {
            "X-DB-Name": tenantDbName,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-role": user === null || user === void 0 ? void 0 : user.role,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
            "X-User-name": (user === null || user === void 0 ? void 0 : user.first_name) + " " + (user === null || user === void 0 ? void 0 : user.last_name),
        };
        /*MCM_RECORDING_SCOPE_V1*/
        try {
            const mcmScoped = ["report/call-list", "report/phone-call-list", "report/local-call-list", "report/call-history", "report/history", "report/recording-row"];
            if (mcmScoped.some((p) => String(endpoint || "").indexOf(p) === 0)) {
                const mcmReach = yield require("./RecordingScopeService").RecordingScopeService.listenReachOf(user);
                headers["X-User-queue-reach-state"] = mcmReach && mcmReach.unresolved ? "unresolved" : "resolved";
                headers["X-User-queue-reach"] = (mcmReach && mcmReach.queues ? mcmReach.queues : []).join(",");
            }
        }
        catch (mcmError) {
            headers["X-User-queue-reach-state"] = "unresolved";
            headers["X-User-queue-reach"] = "";
        }
        const config = {
            method: method,
            url: `http://localhost:${process.env.TENANT_PORT}/api/v1/${endpoint}`,
            headers: headers,
            timeout: TENANT_TIMEOUT_MS,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
        };
        const response = yield breaker.fire(config);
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
        throw toTenantApiError(error, endpoint);
    }
});
TenantApiService.callTenantApiMutiDB = (tenantDbName_1, endpoint_1, ...args_1) => __awaiter(void 0, [tenantDbName_1, endpoint_1, ...args_1], void 0, function* (tenantDbName, endpoint, method = "GET", data, user) {
    try {
        const headers = {
            "X-DB-Name": tenantDbName,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-role": user === null || user === void 0 ? void 0 : user.role,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
            "X-User-name": `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`,
        };
        const config = {
            method: method,
            url: `http://localhost:${process.env.TENANT_PORT}/api/v1/${endpoint}`,
            headers: headers,
            timeout: TENANT_TIMEOUT_MS,
            data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
        };
        const response = yield breaker.fire(config);
        logger.info(`Tenant API call successful: ${config.url}`, {
            tenantDbName,
            responseStatus: response.status,
            responseData: response.data,
        });
        if (!response || response.status !== 200 || !response.data) {
            throw new TenantApiError("No response from tenant API", 500);
        }
        return response;
    }
    catch (error) {
        logger.error(`Tenant API call failed: ${error === null || error === void 0 ? void 0 : error.message}`, {
            error: error === null || error === void 0 ? void 0 : error.stack,
            tenantDbName,
            endpoint,
        });
        throw toTenantApiError(error, endpoint);
    }
});
