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
Object.defineProperty(exports, "__esModule", { value: true });
exports.signupIdentityValidationGuard = void 0;
const SignupIdentityValidationService_1 = require("../services/SignupIdentityValidationService");
const rejectSignup = (response, code, message) => response.status(403).send({
    success: false,
    message,
    error: { code, message },
});
const signupIdentityValidationGuard = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const isMobilePhone = yield SignupIdentityValidationService_1.SignupIdentityValidationService.isMobilePhone(request.body.phone);
        if (!isMobilePhone) {
            return rejectSignup(response, "INVALID_PHONE_TYPE", "Please use a valid mobile phone number.");
        }
        return next();
    }
    catch (error) {
        console.error("SignupIdentityValidationGuard ~ provider error:", {
            message: error === null || error === void 0 ? void 0 : error.message,
            status: ((_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) || (error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status),
        });
        return response.status(503).send({
            success: false,
            message: "Signup validation is temporarily unavailable.",
            error: {
                code: "SIGNUP_VALIDATION_UNAVAILABLE",
                message: "Signup validation is temporarily unavailable.",
            },
        });
    }
});
exports.signupIdentityValidationGuard = signupIdentityValidationGuard;
// signup-lead-gate: the same guard, except that a body carrying no phone at all
// is let through. The sign-up pop-up asks about the email before the mobile is
// known; a phone that IS sent is still held to the same rule. /signup and
// /signup-on-trial keep the strict export above.
const signupIdentityValidationGuardOptional = (request, response, next) => {
    const raw = request.body && request.body.phone;
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        return next();
    }
    return (0, exports.signupIdentityValidationGuard)(request, response, next);
};
exports.signupIdentityValidationGuardOptional = signupIdentityValidationGuardOptional;
