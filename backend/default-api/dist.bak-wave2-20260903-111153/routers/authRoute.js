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
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthController_1 = __importDefault(require("../controllers/AuthController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const AuthValidator_1 = require("../validators/AuthValidator");
const RateLimit_1 = require("../middlewares/RateLimit");
const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");
const SecurityActionGuard_1 = require("../middlewares/SecurityActionGuard");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const authRoute = express_1.default.Router();
const { signup, signupOnTrial, sendOtp, sendOtpOnSignUp, verifyOtp, login, guestLogin, aiBotLogin, loginCRM, logout, purchaseDid, Registeration, verifySocketToken, changePassword, forgotPassword, verifyPassword, updateUserSetting, googleLogin, } = new AuthController_1.default();
const signupAttemptGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "signup_attempt_velocity",
    message: "Too many sign-up attempts.",
    contextBuilder: (request) => __awaiter(void 0, void 0, void 0, function* () {
        var _a, _b, _c, _d;
        const clientIp = yield CommonHelper_1.default.getClientIp(request);
        const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(request, clientIp);
        return {
            scopeType: "ip",
            scopeValue: clientIp,
            scopeCountry,
            payload: {
                path: request.path,
                method: request.method,
                ip_address: clientIp,
                email: String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.email) || "").trim().toLowerCase(),
                phone: String(((_b = request.body) === null || _b === void 0 ? void 0 : _b.phone) || "").trim(),
                device_id: String(((_c = request.body) === null || _c === void 0 ? void 0 : _c.device_id) || "").trim(),
                website_uuid: String(((_d = request.body) === null || _d === void 0 ? void 0 : _d.website_uuid) || "").trim(),
            },
        };
    }),
});
// authRoute.get("/db/:db_name", async (req, res) => {
//   const { db_name } = req.params;
//   await TenantDatabaseService.createDatabase(db_name);
//   await Company.update({ db_status: 1 }, { where: { db_name } })
// });
authRoute.post("/signup", signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signup));
authRoute.post("/signup-on-trial", signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signupOnTrial));
authRoute.post("/send-otp", (0, validator_1.validate)(AuthValidator_1.sendOtpValidation), (0, responseHelper_1.catchErrors)(sendOtp));
authRoute.post("/send-otp-signup", (0, validator_1.validate)(AuthValidator_1.sendOtpSignupValidation), (0, responseHelper_1.catchErrors)(sendOtpOnSignUp));
authRoute.post("/verify-otp", (0, validator_1.validate)(AuthValidator_1.verifyOtpValidation), (0, responseHelper_1.catchErrors)(verifyOtp));
authRoute.post("/registeration", (0, responseHelper_1.catchErrors)(Registeration));
authRoute.post("/login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.loginValidation), (0, responseHelper_1.catchErrors)(login));
authRoute.post("/auth/google", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(googleLogin));
authRoute.post("/guest-login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.guestLoginValidation), (0, responseHelper_1.catchErrors)(guestLogin));
/**ai-bot login */
authRoute.post("/ai-bot-login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.aiBotLoginValidation), (0, responseHelper_1.catchErrors)(aiBotLogin));
authRoute.post("/login/crm", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.loginValidation), (0, responseHelper_1.catchErrors)(loginCRM)); //Commented: Might delete later (No use found) //05-03-2026
authRoute.post("/logout", AuthMiddleware_1.default, (0, validator_1.validate)(AuthValidator_1.logoutValidation), (0, responseHelper_1.catchErrors)(logout));
authRoute.post("/purchase-did", (0, responseHelper_1.catchErrors)(purchaseDid));
authRoute.post("/socket-verify", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(verifySocketToken));
authRoute.post("/change-password", (0, validator_1.validate)(AuthValidator_1.changePasswordValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(changePassword));
authRoute.post("/forgot-password", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.forgotPasswordValidation), (0, responseHelper_1.catchErrors)(forgotPassword));
authRoute.post("/verify-password", (0, validator_1.validate)(AuthValidator_1.verifyPasswordValidation), (0, responseHelper_1.catchErrors)(verifyPassword));
authRoute.post("/update-user-setting", (0, validator_1.validate)(AuthValidator_1.updateUserSettingValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(updateUserSetting));
exports.default = authRoute;
