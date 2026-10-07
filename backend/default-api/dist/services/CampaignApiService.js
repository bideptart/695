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
exports.CampaignApiService = exports.CampaignApiError = void 0;
const axios_1 = __importDefault(require("axios"));
const fs_1 = __importDefault(require("fs"));
const opossum_1 = __importDefault(require("opossum"));
const path_1 = __importDefault(require("path"));
const form_data_1 = __importDefault(require("form-data"));
const winston_1 = __importDefault(require("winston"));
// Logger setup
const logDir = path_1.default.join(__dirname, "../../logs");
// Ensure the log directory exists
if (!fs_1.default.existsSync(logDir)) {
    fs_1.default.mkdirSync(logDir, {
        recursive: true,
    });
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
const CampaignApi = axios_1.default.create();
const CAMPAIGN_TIMEOUT_MS = 30000;
const CAMPAIGN_UPLOAD_TIMEOUT_MS = 120000;
const CAMPAIGN_BREAKER_TIMEOUT_MS = 32000;
const CAMPAIGN_UPLOAD_BREAKER_TIMEOUT_MS = 125000;
// Define a custom error for Campaign API
class CampaignApiError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        this.name = "CampaignApiError";
        this.service = "CAMPAIGN";
    }
}
exports.CampaignApiError = CampaignApiError;
const createCampaignBreaker = (name, timeout) => {
    const breaker = new opossum_1.default((config) => CampaignApi(config), {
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
    breaker.on("open", () => logger.warn("Campaign API circuit opened", { breaker: name }));
    breaker.on("halfOpen", () => logger.info("Campaign API circuit half-open", { breaker: name }));
    breaker.on("close", () => logger.info("Campaign API circuit closed", { breaker: name }));
    return breaker;
};
const campaignBreaker = createCampaignBreaker("standard", CAMPAIGN_BREAKER_TIMEOUT_MS);
const campaignUploadBreaker = createCampaignBreaker("upload", CAMPAIGN_UPLOAD_BREAKER_TIMEOUT_MS);
class CampaignApiService {
}
exports.CampaignApiService = CampaignApiService;
_a = CampaignApiService;
// Method to call the sms API
CampaignApiService.callCampaignApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "GET", data, user) {
    var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t;
    try {
        const isUploadEndpoint = endpoint === "lead/upload" || endpoint === "dnc/upload";
        if (isUploadEndpoint) {
            logger.info("Campaign upload proxy payload shape", {
                endpoint,
                method,
                hasFile: !!(data === null || data === void 0 ? void 0 : data.file),
                fileName: (_b = data === null || data === void 0 ? void 0 : data.file) === null || _b === void 0 ? void 0 : _b.originalname,
                mimeType: (_c = data === null || data === void 0 ? void 0 : data.file) === null || _c === void 0 ? void 0 : _c.mimetype,
                size: (_d = data === null || data === void 0 ? void 0 : data.file) === null || _d === void 0 ? void 0 : _d.size,
                hasBuffer: !!((_e = data === null || data === void 0 ? void 0 : data.file) === null || _e === void 0 ? void 0 : _e.buffer),
                bodyKeys: Object.keys((data === null || data === void 0 ? void 0 : data.body) || {}),
                groupId: (_f = data === null || data === void 0 ? void 0 : data.body) === null || _f === void 0 ? void 0 : _f.groupId,
                countryPrefix: (_g = data === null || data === void 0 ? void 0 : data.body) === null || _g === void 0 ? void 0 : _g.countryPrefix,
                strictCountryCode: (_h = data === null || data === void 0 ? void 0 : data.body) === null || _h === void 0 ? void 0 : _h.strictCountryCode,
            });
        }
        const companyUuid = (_j = user === null || user === void 0 ? void 0 : user.companyId) !== null && _j !== void 0 ? _j : user === null || user === void 0 ? void 0 : user.company_uuid;
        const userUuid = (_k = user === null || user === void 0 ? void 0 : user.userId) !== null && _k !== void 0 ? _k : user === null || user === void 0 ? void 0 : user.uuid;
        const callerId = (_l = user === null || user === void 0 ? void 0 : user.callerId) !== null && _l !== void 0 ? _l : user === null || user === void 0 ? void 0 : user.caller_id;
        const username = (_m = user === null || user === void 0 ? void 0 : user.username) !== null && _m !== void 0 ? _m : [user === null || user === void 0 ? void 0 : user.first_name, user === null || user === void 0 ? void 0 : user.last_name]
            .filter(Boolean)
            .join(" ")
            .trim();
        const headers = {
            "X-db-name": user === null || user === void 0 ? void 0 : user.db_name,
            "X-User-company_uuid": companyUuid
                ? String(companyUuid)
                : undefined,
            "X-User-role": user === null || user === void 0 ? void 0 : user.role,
            "X-User-user_uuid": userUuid ? String(userUuid) : undefined,
            "X-User-username": username || undefined,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-callerId": callerId,
            "X-User-domain": user === null || user === void 0 ? void 0 : user.domain,
            "X-user-fromName": callerId,
        };
        let requestData = ["POST", "PATCH", "DELETE"].includes(method)
            ? data
            : undefined;
        let requestHeaders = Object.assign({}, headers);
        if (isUploadEndpoint) {
            const uploadFile = data === null || data === void 0 ? void 0 : data.file;
            const uploadBody = (data === null || data === void 0 ? void 0 : data.body) || {};
            const formData = new form_data_1.default();
            if (!uploadFile) {
                throw new CampaignApiError("File is required", 422);
            }
            if (uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.buffer) {
                formData.append("file", uploadFile.buffer, {
                    filename: (uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.originalname) || "upload.csv",
                    contentType: (uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.mimetype) || "application/octet-stream",
                });
            }
            else if ((uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.path) && fs_1.default.existsSync(uploadFile.path)) {
                formData.append("file", fs_1.default.createReadStream(uploadFile.path), {
                    filename: (uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.originalname) ||
                        path_1.default.basename(uploadFile.path),
                    contentType: (uploadFile === null || uploadFile === void 0 ? void 0 : uploadFile.mimetype) ||
                        "application/octet-stream",
                });
            }
            else {
                throw new CampaignApiError("Uploaded file payload is invalid", 422);
            }
            Object.entries(uploadBody).forEach(([key, value]) => {
                if (value !== undefined && value !== null) {
                    formData.append(key, String(value));
                }
            });
            requestData = formData;
            requestHeaders = Object.assign(Object.assign({}, requestHeaders), formData.getHeaders());
        }
        const config = {
            method: method,
            url: `http://localhost:${process.env.CAMPAIGN_PORT}/api/v1/campaign/${endpoint}`,
            headers: requestHeaders,
            data: requestData,
            maxBodyLength: Infinity,
            timeout: isUploadEndpoint ? CAMPAIGN_UPLOAD_TIMEOUT_MS : CAMPAIGN_TIMEOUT_MS,
        };
        const activeBreaker = isUploadEndpoint
            ? campaignUploadBreaker
            : campaignBreaker;
        const response = yield activeBreaker.fire(config);
        // Log successful API call
        logger.info(`Campaign Service API call successful: ${config.url}`, {
            responseStatus: response.status,
            responseData: response.data,
        });
        // Optionally check if response is empty and throw an error
        if (!response || response.status !== 200 || !response.data) {
            throw new CampaignApiError(`No response from ${endpoint} API`, 500);
        }
        return response;
    }
    catch (error) {
        if (endpoint === "lead/upload" || endpoint === "dnc/upload") {
            logger.error("Campaign upload proxy request failed", {
                endpoint,
                method,
                hasFile: !!(data === null || data === void 0 ? void 0 : data.file),
                fileName: (_o = data === null || data === void 0 ? void 0 : data.file) === null || _o === void 0 ? void 0 : _o.originalname,
                mimeType: (_p = data === null || data === void 0 ? void 0 : data.file) === null || _p === void 0 ? void 0 : _p.mimetype,
                size: (_q = data === null || data === void 0 ? void 0 : data.file) === null || _q === void 0 ? void 0 : _q.size,
                hasBuffer: !!((_r = data === null || data === void 0 ? void 0 : data.file) === null || _r === void 0 ? void 0 : _r.buffer),
                bodyKeys: Object.keys((data === null || data === void 0 ? void 0 : data.body) || {}),
            });
        }
        // Log the error
        logger.error(`${endpoint} API call failed: ${error === null || error === void 0 ? void 0 : error.message}`, {
            error: error === null || error === void 0 ? void 0 : error.stack,
            endpoint,
        });
        if (error instanceof CampaignApiError) {
            throw error;
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "EOPENBREAKER") {
            throw new CampaignApiError(`Campaign API is temporarily unavailable #${endpoint}`, 503);
        }
        else if ((error === null || error === void 0 ? void 0 : error.code) === "ETIMEDOUT" ||
            (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED") {
            throw new CampaignApiError(`Campaign API request timed out #${endpoint}`, 504);
        }
        else if (error.response) {
            const responseData = (_s = error === null || error === void 0 ? void 0 : error.response) === null || _s === void 0 ? void 0 : _s.data;
            const responseMessage = ((_t = responseData === null || responseData === void 0 ? void 0 : responseData.error) === null || _t === void 0 ? void 0 : _t.message) ||
                (responseData === null || responseData === void 0 ? void 0 : responseData.message) ||
                (error === null || error === void 0 ? void 0 : error.message) ||
                "Campaign API request failed";
            throw new CampaignApiError(`${responseMessage} #${endpoint}`, error.response.status);
        }
        else if (error.request) {
            throw new CampaignApiError(`${(error === null || error === void 0 ? void 0 : error.message) || "Campaign API request did not receive a response"} #${endpoint}`, 500);
        }
        else {
            throw new CampaignApiError(`${error === null || error === void 0 ? void 0 : error.message} #${endpoint}`, 500);
        }
    }
});
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
