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
const crypto_1 = __importDefault(require("crypto"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthController_1 = __importDefault(require("../controllers/AuthController"));
/* MCM_LOGIN_SIP_AFTER_OTP_V1 */
const loginSipAfterOtp695_1 = require("../helpers/loginSipAfterOtp695");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const AuthValidator_1 = require("../validators/AuthValidator");
const RateLimit_1 = require("../middlewares/RateLimit");
const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock"); // login-flow-104-131
const VoicemailPinPolicy_1 = require("../middlewares/VoicemailPinPolicy"); // login-flow-104-131
const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");
const SignupPlanGuard_1 = require("../middlewares/SignupPlanGuard"); // signup-phone-check-104-131
const SecurityActionGuard_1 = require("../middlewares/SecurityActionGuard");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const CaptchaService_1 = require("../services/CaptchaService");
const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");
/* signup-email-first: ONE captcha memo for both sign-up routers. The guard defined
   below kept its own, so a Turnstile token /validator/account had just spent with
   Cloudflare was refused a moment later on /send-otp-signup and the pop-up could not
   get past its first box. The local definition is kept, renamed and unused, so the
   diff stays small and a rollback is one file. */
const SignupCaptchaGuard_1 = require("../middlewares/SignupCaptchaGuard");
const signupCaptchaGuard = SignupCaptchaGuard_1.signupCaptchaGuard;
const authRoute = express_1.default.Router();
const { googleLogin /* login-flow-104-131 */, ssoStart, ssoCallback, samlLogin, samlAcs, samlMetadata, ssoResolve, signup, signupOnTrial, sendOtp, sendOtpOnSignUp, verifyOtp, login, guestLogin, aiBotLogin, loginCRM, logout, purchaseDid, Registeration, verifySocketToken, changePassword, forgotPassword, verifyPassword, updateUserSetting, } = new AuthController_1.default();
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
/* Human check on the sign-up path. Off unless CAPTCHA_SIGNUP=on. Both sign-up
   screens (/sign-up and /get-started) render the Turnstile widget once, on the
   account form, and send the same captchaToken with the code request, the
   re-send and the sign-up itself. CaptchaService honours CAPTCHA_BYPASS.

   captcha-memo: a Turnstile token can be verified with Cloudflare exactly once
   and lives 5 minutes, while one sign-up presents it several times over a
   longer stretch (code, re-send, then /signup after the plan and card
   screens). So the first successful verification is remembered (sha256 of the
   token; Redis when it answers, else this process) for CAPTCHA_SIGNUP_TTL_MIN
   minutes (default 60) and the later steps pass on the memo without a second
   round trip. A request with no token, or with a token Cloudflare refuses,
   still fails here with CAPTCHA_FAILED. */
const CAPTCHA_MEMO_TTL_SEC = Math.max(60, (Number(process.env.CAPTCHA_SIGNUP_TTL_MIN) || 60) * 60);
const captchaMemoLocal = new Map();
let captchaMemoRedis = null;
const captchaMemoStore = () => {
    if (captchaMemoRedis !== null)
        return captchaMemoRedis;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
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
const captchaMemoKey = (token) => "signup:captcha:" + crypto_1.default.createHash("sha256").update(token).digest("hex");
const captchaMemoHas = (key) => __awaiter(void 0, void 0, void 0, function* () {
    const r = captchaMemoStore();
    if (r) {
        try {
            return (yield r.get(key)) === "1";
        }
        catch ( /* fall through to the local map */_a) { /* fall through to the local map */ }
    }
    const until = captchaMemoLocal.get(key);
    return Boolean(until && until > Date.now());
});
const captchaMemoSet = (key) => __awaiter(void 0, void 0, void 0, function* () {
    const r = captchaMemoStore();
    if (r) {
        try {
            yield r.set(key, "1", "EX", CAPTCHA_MEMO_TTL_SEC);
            return;
        }
        catch ( /* fall through */_a) { /* fall through */ }
    }
    captchaMemoLocal.set(key, Date.now() + CAPTCHA_MEMO_TTL_SEC * 1000);
    if (captchaMemoLocal.size > 5000)
        for (const [k, v] of captchaMemoLocal)
            if (v < Date.now())
                captchaMemoLocal.delete(k);
});
const signupCaptchaGuardInlineRetired = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    try {
        const token = String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.captchaToken) || "").trim();
        const key = token ? captchaMemoKey(token) : "";
        if (key && (yield captchaMemoHas(key)))
            return next();
        yield CaptchaService_1.CaptchaService.validateRequest(request.body, request);
        if (key)
            yield captchaMemoSet(key);
        return next();
    }
    catch (error) {
        return response.status(400).send({ success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
});
authRoute.post("/signup", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, SignupPlanGuard_1.signupPlanGuard /* signup-phone-check-104-131 */, (0, responseHelper_1.catchErrors)(signup));
authRoute.post("/signup-on-trial", signupCaptchaGuard, signupAttemptGuard, SignupIdentityValidationGuard_1.signupIdentityValidationGuard, SignupPlanGuard_1.signupPlanGuard /* signup-phone-check-104-131 */, (0, responseHelper_1.catchErrors)(signupOnTrial));
authRoute.post("/send-otp", (0, validator_1.validate)(AuthValidator_1.sendOtpValidation), (0, responseHelper_1.catchErrors)(sendOtp));
authRoute.post("/send-otp-signup", signupCaptchaGuard, RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.sendOtpSignupValidation), (0, responseHelper_1.catchErrors)(sendOtpOnSignUp));
/* The get-started flow's "Setting things up" screen. The sign-up answer
   carries a plain JWT and no device session, which the ordinary `auth`
   middleware refuses; signupTokenAuth (middlewares/SignupTokenAuth) verifies
   that token directly. */
authRoute.get("/get-started/status", SignupTokenAuth_1.signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupStatus.bind(AuthController_1.default.prototype)));
authRoute.post("/get-started/provision-retry", SignupTokenAuth_1.signupTokenAuth, (0, responseHelper_1.catchErrors)(AuthController_1.default.prototype.signupProvisionRetry.bind(AuthController_1.default.prototype)));
authRoute.post("/verify-otp", (0, validator_1.validate)(AuthValidator_1.verifyOtpValidation), (0, responseHelper_1.catchErrors)(verifyOtp));
/* MCM_LOGIN_SIP_AFTER_OTP_V1: retired. It answered any phone number with that
   person's password hash, SIP credentials and a token, and made a company and an
   ADMIN for any e-mail, with no sign-in. No caller; 0 requests in 14 days. */
authRoute.post("/registeration", loginSipAfterOtp695_1.retiredRoute);
authRoute.post("/login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.loginValidation), (0, responseHelper_1.catchErrors)(login));
authRoute.post("/guest-login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.guestLoginValidation), (0, responseHelper_1.catchErrors)(guestLogin));
/**ai-bot login */
authRoute.post("/ai-bot-login", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.aiBotLoginValidation), (0, responseHelper_1.catchErrors)(aiBotLogin));
/* MCM_LOGIN_SIP_AFTER_OTP_V1: retired. Its e-mail code check was commented out,
   so a password alone got a session and SIP credentials. No caller; 0 requests
   in 14 days. */
authRoute.post("/login/crm", loginSipAfterOtp695_1.retiredRoute);
authRoute.post("/logout", AuthMiddleware_1.default, (0, validator_1.validate)(AuthValidator_1.logoutValidation), (0, responseHelper_1.catchErrors)(logout));
/* signup-email-first: this places a real carrier order and had no login check here
   (the old host had one). nginx and the firewall already refuse it from outside;
   this makes the route itself refuse an anonymous caller. */
authRoute.post("/purchase-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(purchaseDid));
/* login-flow-104-131: Google sign-in, rate limited as on the old host. */
authRoute.post("/auth/google", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(googleLogin));
authRoute.post("/socket-verify", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(verifySocketToken));
authRoute.post("/change-password", (0, validator_1.validate)(AuthValidator_1.changePasswordValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(changePassword));
authRoute.post("/forgot-password", RateLimit_1.RateLimit, (0, validator_1.validate)(AuthValidator_1.forgotPasswordValidation), (0, responseHelper_1.catchErrors)(forgotPassword));
authRoute.post("/verify-password", (0, validator_1.validate)(AuthValidator_1.verifyPasswordValidation), (0, responseHelper_1.catchErrors)(verifyPassword));
/* login-flow-104-131: the company-policy lock and the voicemail-PIN policy guard this route again, as on the old host. */
authRoute.post("/update-user-setting", (0, validator_1.validate)(AuthValidator_1.updateUserSettingValidation), AuthMiddleware_1.default, CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(updateUserSetting));
/* SAML single sign-on. Unauthenticated by necessity - these are the endpoints a
   person reaches BEFORE they have a session, and the assertion posted to /acs is
   what proves who they are. The paths are per company because each tenant brings
   its own identity provider. Ported back from the deployed dist on 9 Sep 2026,
   where they had been running unversioned. */
authRoute.get("/auth/sso/start", (0, responseHelper_1.catchErrors)(ssoStart));
authRoute.get("/auth/sso/callback", (0, responseHelper_1.catchErrors)(ssoCallback));
authRoute.get("/auth/sso/resolve", (0, responseHelper_1.catchErrors)(ssoResolve));
authRoute.get("/auth/sso/saml/:company_uuid/login", (0, responseHelper_1.catchErrors)(samlLogin));
authRoute.post("/auth/sso/saml/:company_uuid/acs", (0, responseHelper_1.catchErrors)(samlAcs));
authRoute.get("/auth/sso/saml/:company_uuid/metadata", (0, responseHelper_1.catchErrors)(samlMetadata));
exports.default = authRoute;
/*MCM_LOGIN_SIP_AFTER_OTP_CUT 730a58f81f6d*/
