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
Object.defineProperty(exports, "__esModule", { value: true });
exports.CaptchaService = void 0;
const captchaConfig_1 = require("../config/captchaConfig");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const axios_1 = __importDefault(require("axios"));
class CaptchaValidationError extends Error {
    constructor(message) {
        super(message);
        this.statusCode = 422;
        this.name = "CaptchaValidationError";
    }
}
class CaptchaService {
    static validateRequest(requestData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            if (captchaConfig_1.CAPTCHA_BYPASS) {
                return;
            }
            const token = String((requestData === null || requestData === void 0 ? void 0 : requestData.captchaToken) || "").trim();
            if (!token) {
                throw new CaptchaValidationError("Captcha token is required");
            }
            const secretKey = String(captchaConfig_1.CAPTCHA_SECRET_KEY || "").trim();
            if (!secretKey) {
                throw new CaptchaValidationError("Captcha secret key is not configured");
            }
            const verifyUrl = String(captchaConfig_1.CAPTCHA_VERIFY_URL || "").trim();
            if (!verifyUrl) {
                throw new CaptchaValidationError("Captcha verify URL is not configured");
            }
            const remoteip = request ? yield CommonHelper_1.default.getClientIp(request) : "";
            try {
                const response = yield axios_1.default.post(verifyUrl, {
                    secret: secretKey,
                    response: token,
                    remoteip: remoteip || undefined,
                }, {
                    headers: { "Content-Type": "application/json" },
                    timeout: 30000,
                });
                if (!((_a = response.data) === null || _a === void 0 ? void 0 : _a.success)) {
                    console.error("[CaptchaService] captcha validation failed", {
                        errors: (_b = response.data) === null || _b === void 0 ? void 0 : _b["error-codes"],
                        hostname: (_c = response.data) === null || _c === void 0 ? void 0 : _c.hostname,
                        action: (_d = response.data) === null || _d === void 0 ? void 0 : _d.action,
                    });
                    throw new CaptchaValidationError("Captcha verification failed");
                }
            }
            catch (error) {
                if (error instanceof CaptchaValidationError) {
                    throw error;
                }
                console.error("[CaptchaService] captcha validation error", {
                    message: error === null || error === void 0 ? void 0 : error.message,
                    status: (_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.status,
                    data: (_f = error === null || error === void 0 ? void 0 : error.response) === null || _f === void 0 ? void 0 : _f.data,
                });
                throw new CaptchaValidationError("Captcha verification failed");
            }
        });
    }
}
exports.CaptchaService = CaptchaService;
