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
const opossum_1 = __importDefault(require("opossum"));
const winston_1 = __importDefault(require("winston"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const stream_1 = require("stream");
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
const contactApi = axios_1.default.create();
const CONTACT_TIMEOUT_MS = 30000;
const CONTACT_LONG_RUNNING_TIMEOUT_MS = 120000;
const CONTACT_BREAKER_TIMEOUT_MS = 32000;
const CONTACT_LONG_RUNNING_BREAKER_TIMEOUT_MS = 125000;
// Define a custom error for Contact API
class ContactApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "ContactApiError";
        this.service = "CONTACT";
    }
}
exports.ContactApiError = ContactApiError;
const createContactBreaker = (name, timeout) => {
    const breaker = new opossum_1.default((config) => contactApi(config), {
        timeout,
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
    breaker.on("open", () => logger.warn("Contact API circuit opened", { breaker: name }));
    breaker.on("halfOpen", () => logger.info("Contact API circuit half-open", { breaker: name }));
    breaker.on("close", () => logger.info("Contact API circuit closed", { breaker: name }));
    return breaker;
};
const contactBreaker = createContactBreaker("standard", CONTACT_BREAKER_TIMEOUT_MS);
const contactLongRunningBreaker = createContactBreaker("long-running", CONTACT_LONG_RUNNING_BREAKER_TIMEOUT_MS);
const isReadableStream = (value) => value instanceof stream_1.Readable;
const readStreamToString = (stream) => __awaiter(void 0, void 0, void 0, function* () {
    return yield new Promise((resolve, reject) => {
        let body = "";
        stream.setEncoding("utf8");
        stream.on("data", (chunk) => {
            body += chunk;
        });
        stream.on("end", () => resolve(body));
        stream.on("error", reject);
    });
});
class ContactApiService {
}
exports.ContactApiService = ContactApiService;
_a = ContactApiService;
// Method to call the contact API
ContactApiService.callContactApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "GET", data, user, extraConfig = {}) {
    var _b, _c, _d, _e, _f, _g, _h, _j;
    try {
        const isLongRunningRequest = endpoint === "contact/upload" || (extraConfig === null || extraConfig === void 0 ? void 0 : extraConfig.responseType) === "stream";
        const headers = {
            "X-Tenant-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-name": `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`,
            "X-Site-uuid": user === null || user === void 0 ? void 0 : user.site_uuid,
            "x-User-Domain": user === null || user === void 0 ? void 0 : user.domain,
            "X-User-role_id": user === null || user === void 0 ? void 0 : user.role,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
            "X-db-name": (user === null || user === void 0 ? void 0 : user.db_name) || (user === null || user === void 0 ? void 0 : user.db_name),
            "X-user-fromName": user === null || user === void 0 ? void 0 : user.caller_id,
        };
        const config = Object.assign(Object.assign({ method: method, url: `http://localhost:${process.env.CONTACT_PORT}/api/v1/${endpoint}` }, extraConfig), { headers: Object.assign(Object.assign({}, headers), ((extraConfig === null || extraConfig === void 0 ? void 0 : extraConfig.headers) || {})), params: method === "GET" ? data : extraConfig === null || extraConfig === void 0 ? void 0 : extraConfig.params, data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined, timeout: isLongRunningRequest ? CONTACT_LONG_RUNNING_TIMEOUT_MS : CONTACT_TIMEOUT_MS });
        const activeBreaker = isLongRunningRequest ? contactLongRunningBreaker : contactBreaker;
        const response = yield activeBreaker.fire(config);
        // Log successful API call
        logger.info(`Contact API call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: isReadableStream(response.data) ? "[stream]" : response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new ContactApiError("No response from contact API", 500);
        }
        return response;
    }
    catch (error) {
        // Log the error
        logger.error(`Contact API call failed: ${error === null || error === void 0 ? void 0 : error.message}`, {
            error: error === null || error === void 0 ? void 0 : error.stack,
            endpoint,
        });
        if (error instanceof ContactApiError) {
            throw error;
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "EOPENBREAKER") {
            throw new ContactApiError(`Contact API is temporarily unavailable #${endpoint}`, 503);
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "ETIMEDOUT" ||
            (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED") {
            throw new ContactApiError(`Contact API request timed out #${endpoint}`, 504);
        }
        else if (error.response) {
            let errorMessage = (_d = (_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.error) === null || _d === void 0 ? void 0 : _d.message;
            if (isReadableStream((_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.data)) {
                const errorBody = yield readStreamToString(error.response.data);
                try {
                    const parsedBody = JSON.parse(errorBody);
                    errorMessage = ((_f = parsedBody === null || parsedBody === void 0 ? void 0 : parsedBody.error) === null || _f === void 0 ? void 0 : _f.message) || (parsedBody === null || parsedBody === void 0 ? void 0 : parsedBody.message) || errorBody;
                }
                catch (_k) {
                    errorMessage = errorBody || (error === null || error === void 0 ? void 0 : error.message);
                }
            }
            else {
                errorMessage =
                    errorMessage || ((_h = (_g = error === null || error === void 0 ? void 0 : error.response) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.message) || (error === null || error === void 0 ? void 0 : error.message);
            }
            throw new ContactApiError(`${errorMessage || (error === null || error === void 0 ? void 0 : error.message)}`, (_j = error === null || error === void 0 ? void 0 : error.response) === null || _j === void 0 ? void 0 : _j.status);
        }
        else if (error.request) {
            throw new ContactApiError((error === null || error === void 0 ? void 0 : error.message) || "Contact API request did not receive a response", 500);
        }
        else {
            throw new ContactApiError(`${error === null || error === void 0 ? void 0 : error.message}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
