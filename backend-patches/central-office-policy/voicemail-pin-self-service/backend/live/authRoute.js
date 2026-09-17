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
const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock");
const VoicemailPinPolicy_1 = require("../middlewares/VoicemailPinPolicy");
const authRoute = express_1.default.Router();
const { signup, signupOnTrial, sendOtp, sendOtpOnSignUp, verifyOtp, login, guestLogin, aiBotLogin, loginCRM, logout, purchaseDid, Registeration, verifySocketToken, changePassword, forgotPassword, verifyPassword, updateUserSetting, googleLogin, ssoStart, ssoCallback, samlLogin, samlAcs, samlMetadata, ssoResolve, } = new AuthController_1.default();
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
/* Human check on the sign-up path. Off unless CAPTCHA_SIGNUP=on, so the
   current sign-up screens (which send no token) keep working; the new
   get-started flow sends captchaToken and the switch is flipped once it is
   the only public sign-up. CaptchaService itself honours CAPTCHA_BYPASS. */
const CaptchaService_signup = require("../services/CaptchaService");
/* captcha-memo: a Turnstile token verifies with Cloudflare exactly once and
   lives 5 minutes, while one sign-up presents it on the code request, the
   re-send and /signup. The first successful verification is remembered
   (sha256 of the token; Redis when it answers, else this process) for
   CAPTCHA_SIGNUP_TTL_MIN minutes (60); a missing or refused token still fails. */
const captcha_crypto = require("crypto");
const CAPTCHA_MEMO_TTL_SEC = Math.max(60, (Number(process.env.CAPTCHA_SIGNUP_TTL_MIN) || 60) * 60);
const captchaMemoLocal = new Map();
let captchaMemoRedis = null;
const captchaMemoStore = () => {
    if (captchaMemoRedis !== null)
        return captchaMemoRedis;
    try {
        const Redis = require("ioredis");
        const client = new Redis({
            host: process.env.REDIS_HOST || "127.0.0.1",
            port: Number(process.env.REDIS_PORT) || 6379,
            password: process.env.REDIS_PASSWORD || undefined,
            lazyConnect: true,
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
        });
        client.on("error", (e) => console.error("[signupCaptchaGuard] redis:", e === null || e === void 0 ? void 0 : e.message));
        client.connect().catch(() => undefined);
        captchaMemoRedis = client;
    }
    catch (_a) {
        captchaMemoRedis = false;
    }
    return captchaMemoRedis;
};
const captchaMemoKey = (token) => "signup:captcha:" + captcha_crypto.createHash("sha256").update(token).digest("hex");
const captchaMemoHas = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            return (await r.get(key)) === "1";
        }
        catch (_a) { /* fall through to the local map */ }
    }
    const until = captchaMemoLocal.get(key);
    return Boolean(until && until > Date.now());
};
const captchaMemoSet = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            await r.set(key, "1", "EX", CAPTCHA_MEMO_TTL_SEC);
            return;
        }
        catch (_a) { /* fall through */ }
    }
    captchaMemoLocal.set(key, Date.now() + CAPTCHA_MEMO_TTL_SEC * 1000);
    if (captchaMemoLocal.size > 5000)
        for (const [k, v] of captchaMemoLocal)
            if (v < Date.now())
                captchaMemoLocal.delete(k);
};
const signupCaptchaGuard = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _b;
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    try {
        const token = String(((_b = request.body) === null || _b === void 0 ? void 0 : _b.captchaToken) || "").trim();
        const key = token ? captchaMemoKey(token) : "";
        if (key && (yield captchaMemoHas(key)))
            return next();
        yield CaptchaService_signup.CaptchaService.validateRequest(request.body, request);
        if (key)
            yield captchaMemoSet(key);
        return next();
    }
    catch (error) {
        return response.status(400).send({ success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
});
authRoute.post("/signup", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signup));
authRoute.post("/signup-on-trial", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(signupOnTrial));
authRoute.post("/send-otp", (0, validator_1.validate)(AuthValidator_1.sendOtpValidation), (0, responseHelper_1.catchErrors)(sendOtp));
authRoute.post("/send-otp-signup", signupCaptchaGuard, RateLimit_1.RateLimit /* signup-hardening */, (0, validator_1.validate)(AuthValidator_1.sendOtpSignupValidation), (0, responseHelper_1.catchErrors)(sendOtpOnSignUp));
/* The get-started flow's "Setting things up" screen. The sign-up answer
   carries a plain JWT and no device session, which the ordinary `auth`
   middleware refuses; signupTokenAuth (middlewares/SignupTokenAuth) verifies
   that token directly. */
const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");
authRoute.get("/get-started/status", SignupTokenAuth_1.signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupStatus.bind(AuthController_1.default.prototype)));
authRoute.post("/get-started/provision-retry", SignupTokenAuth_1.signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));
authRoute.post("/verify-otp", (0, validator_1.validate)(AuthValidator_1.verifyOtpValidation), (0, responseHelper_1.catchErrors)(verifyOtp));
authRoute.post("/registeration", (0, responseHelper_1.catchErrors)(Registeration));
authRoute.post("/login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.loginValidation), (0, responseHelper_1.catchErrors)(login));
authRoute.get("/auth/sso/resolve", (0, responseHelper_1.catchErrors)(ssoResolve));
authRoute.get("/auth/sso/saml/:company_uuid/login", (0, responseHelper_1.catchErrors)(samlLogin));
authRoute.post("/auth/sso/saml/:company_uuid/acs", (0, responseHelper_1.catchErrors)(samlAcs));
authRoute.get("/auth/sso/saml/:company_uuid/metadata", (0, responseHelper_1.catchErrors)(samlMetadata));
authRoute.get("/auth/sso/start", (0, responseHelper_1.catchErrors)(ssoStart));
authRoute.get("/auth/sso/callback", (0, responseHelper_1.catchErrors)(ssoCallback));
authRoute.post("/auth/google", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(googleLogin));
authRoute.post("/guest-login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.guestLoginValidation), (0, responseHelper_1.catchErrors)(guestLogin));
/**ai-bot login */
authRoute.post("/ai-bot-login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.aiBotLoginValidation), (0, responseHelper_1.catchErrors)(aiBotLogin));
authRoute.post("/login/crm", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.loginValidation), (0, responseHelper_1.catchErrors)(loginCRM)); //Commented: Might delete later (No use found) //05-03-2026
authRoute.post("/logout", AuthMiddleware_1.default, (0, validator_1.validate)(AuthValidator_1.logoutValidation), (0, responseHelper_1.catchErrors)(logout));
// AG1.2 P1 (row B8) 2026-09-04: was UNAUTHENTICATED. An empty POST placed a real,
// billable carrier order bound to no user, so it was also untraceable. Auth added.
// NOTE: auth alone does not make this endpoint correct - purchaseDid reads NOTHING
// from the request, so it still cannot attribute a purchase to anyone, and it sets
// allow_back_ordering:true. It stays blocked at nginx and is deprecated pending
// removal. Do not re-expose it without redesigning it. Zero traffic in 10 days.
authRoute.post("/purchase-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(purchaseDid));
authRoute.post("/socket-verify", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(verifySocketToken));
authRoute.post("/change-password", (0, validator_1.validate)(AuthValidator_1.changePasswordValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(changePassword));
authRoute.post("/forgot-password", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.forgotPasswordValidation), (0, responseHelper_1.catchErrors)(forgotPassword));
authRoute.post("/verify-password", (0, validator_1.validate)(AuthValidator_1.verifyPasswordValidation), (0, responseHelper_1.catchErrors)(verifyPassword));
authRoute.post("/update-user-setting", (0, validator_1.validate)(AuthValidator_1.updateUserSettingValidation), AuthMiddleware_1.default, CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(updateUserSetting));
exports.default = authRoute;
