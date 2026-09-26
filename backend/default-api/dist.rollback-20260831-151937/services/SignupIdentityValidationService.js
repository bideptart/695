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
exports.SignupIdentityValidationService = void 0;
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const SecurityAlertApiService_1 = require("../services/SecurityAlertApiService");
const OTP_VALIDATION_UNAVAILABLE_MESSAGE = "OTP validation is temporarily unavailable. Please try again later.";
const createOtpDestinationError = (message, statusCode = 422) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};
class SignupIdentityValidationService {
    static normalizePhoneNumber(phone) {
        const digits = String(phone || "").replace(/\D/g, "");
        return /^\d{11,14}$/.test(digits) ? `+${digits}` : null;
    }
    static invalidPhoneResult(phone) {
        return {
            allowed: false,
            phone: String(phone || "").trim() || null,
            line_type: null,
            owned_did: false,
            reason_code: "INVALID_PHONE_NUMBER",
            message: "Invalid phone number",
        };
    }
    static extractErrorStatus(error) {
        var _a;
        return Number((error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || ((_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) || 0);
    }
    static extractErrorMessage(error) {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        return String(((_b = (_a = error === null || error === void 0 ? void 0 : error.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.message) ||
            ((_c = error === null || error === void 0 ? void 0 : error.data) === null || _c === void 0 ? void 0 : _c.message) ||
            ((_f = (_e = (_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.message) ||
            ((_h = (_g = error === null || error === void 0 ? void 0 : error.response) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.message) ||
            (error === null || error === void 0 ? void 0 : error.message) ||
            OTP_VALIDATION_UNAVAILABLE_MESSAGE);
    }
    static validateOtpDestination(phone) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedPhone = this.normalizePhoneNumber(phone);
            if (!normalizedPhone) {
                return this.invalidPhoneResult(phone);
            }
            const ownedDid = yield this.isOwnedDidNumber(normalizedPhone);
            return SecurityAlertApiService_1.SecurityAlertApiService.validateOtpDestination({
                phone: normalizedPhone,
                owned_did: ownedDid,
            });
        });
    }
    static isOwnedDidNumber(phone) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedPhone = this.normalizePhoneNumber(phone);
            if (!normalizedPhone) {
                return false;
            }
            const existingDid = yield DIDNumber_1.default.findOne({
                where: { did_number: normalizedPhone },
                attributes: ["uuid"],
                raw: true,
            });
            return Boolean(existingDid);
        });
    }
    static isMobilePhone(phone) {
        return __awaiter(this, void 0, void 0, function* () {
            const result = yield this.validateOtpDestination(phone);
            return Boolean(result === null || result === void 0 ? void 0 : result.allowed);
        });
    }
    static assertOtpDestinationAllowed(phone) {
        return __awaiter(this, void 0, void 0, function* () {
            let result;
            try {
                result = yield this.validateOtpDestination(phone);
            }
            catch (error) {
                const status = this.extractErrorStatus(error);
                const message = this.extractErrorMessage(error);
                throw createOtpDestinationError(message, status === 422 ? 422 : 503);
            }
            if (!(result === null || result === void 0 ? void 0 : result.allowed)) {
                throw createOtpDestinationError((result === null || result === void 0 ? void 0 : result.message) || "OTP can only be sent to a valid mobile phone number.");
            }
            return result;
        });
    }
}
exports.SignupIdentityValidationService = SignupIdentityValidationService;
