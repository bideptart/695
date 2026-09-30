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
exports.AiV2ApiService = exports.AiV2ApiError = void 0;
const axios_1 = __importDefault(require("axios"));
class AiV2ApiError extends Error {
    constructor(message, statusCode, data) {
        super(message);
        this.statusCode = statusCode;
        this.service = "AI_API_V2";
        this.name = "AiV2ApiError";
        this.data = data;
    }
}
exports.AiV2ApiError = AiV2ApiError;
const aiV2Api = axios_1.default.create();
function aiApiBaseUrl() {
    const explicitBaseUrl = String(process.env.AI_API_V2_BASE_URL || "").trim();
    if (explicitBaseUrl) {
        return explicitBaseUrl.replace(/\/+$/, "");
    }
    return `http://localhost:${process.env.AI_API_V2_PORT || 5190}`;
}
function buildUserHeaders(user) {
    const fullName = [user === null || user === void 0 ? void 0 : user.first_name, user === null || user === void 0 ? void 0 : user.last_name]
        .filter(Boolean)
        .join(" ")
        .trim();
    return {
        "X-Internal-Token": process.env.AI_API_INTERNAL_TOKEN || "",
        "X-DB-Name": (user === null || user === void 0 ? void 0 : user.db_name) || "",
        "X-User-uuid": (user === null || user === void 0 ? void 0 : user.uuid) || "",
        "X-User-company_uuid": (user === null || user === void 0 ? void 0 : user.company_uuid) || "",
        "X-User-site_uuid": (user === null || user === void 0 ? void 0 : user.site_uuid) || "",
        "X-User-website_uuid": (user === null || user === void 0 ? void 0 : user.website_uuid) || "",
        "X-User-extension": (user === null || user === void 0 ? void 0 : user.extension) || "",
        "X-User-role": (user === null || user === void 0 ? void 0 : user.role) || "",
        "X-User-caller_id": (user === null || user === void 0 ? void 0 : user.caller_id) || "",
        "X-User-name": fullName,
        "X-User-email": (user === null || user === void 0 ? void 0 : user.email) || "",
    };
}
class AiV2ApiService {
}
exports.AiV2ApiService = AiV2ApiService;
_a = AiV2ApiService;
AiV2ApiService.callAiApi = (endpoint_1, ...args_1) => __awaiter(void 0, [endpoint_1, ...args_1], void 0, function* (endpoint, method = "POST", data, user) {
    var _b;
    try {
        const normalizedEndpoint = String(endpoint || "").replace(/^\/+/, "");
        const config = {
            method,
            url: `${aiApiBaseUrl()}/api/v2/${normalizedEndpoint}`,
            headers: buildUserHeaders(user),
            timeout: Number(process.env.AI_API_V2_TIMEOUT_MS || 30000),
            data: ["POST", "PATCH", "PUT", "DELETE"].includes(method)
                ? data
                : undefined,
        };
        const response = yield aiV2Api(config);
        if (!response || !response.data) {
            throw new AiV2ApiError("No response from AI API v2.", 500);
        }
        return response;
    }
    catch (error) {
        if (error instanceof AiV2ApiError) {
            throw error;
        }
        if (error.response) {
            const responseData = error.response.data;
            const responseMessage = (responseData === null || responseData === void 0 ? void 0 : responseData.message) ||
                ((_b = responseData === null || responseData === void 0 ? void 0 : responseData.error) === null || _b === void 0 ? void 0 : _b.message) ||
                (typeof responseData === "string" ? responseData : "") ||
                error.message ||
                "AI API v2 request failed.";
            throw new AiV2ApiError(responseMessage, error.response.status, responseData);
        }
        if (error.request) {
            throw new AiV2ApiError(error.message || "AI API v2 did not receive a response.", 500);
        }
        throw new AiV2ApiError(`AI API v2 call failed: ${error.message}`, 500);
    }
});
