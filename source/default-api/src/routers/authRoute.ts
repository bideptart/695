import express from "express";
import crypto from "crypto";
import { catchErrors } from "../helpers/responseHelper";
import AuthController from "../controllers/AuthController";
import auth from "@/middlewares/AuthMiddleware";
import { validate } from "@/middlewares/validator";
import {
    changePasswordValidation,
    forgotPasswordValidation,
    loginValidation,
    guestLoginValidation,
    logoutValidation,
    sendOtpValidation,
    updateUserSettingValidation,
    verifyOtpValidation,
    verifyPasswordValidation,
    aiBotLoginValidation,
    sendOtpSignupValidation,
} from "@/validators/AuthValidator";
import { RateLimit } from "@/middlewares/RateLimit";
import { signupIdentityValidationGuard } from "@/middlewares/SignupIdentityValidationGuard";
import {
    createSecurityActionGuard,
} from "@/middlewares/SecurityActionGuard";
import CommonHelper from "@/helpers/CommonHelper";
import { CaptchaService } from "@/services/CaptchaService";
import { signupTokenAuth } from "../middlewares/SignupTokenAuth";
const authRoute = express.Router();

const {
    ssoStart,
    ssoCallback,
    samlLogin,
    samlAcs,
    samlMetadata,
    ssoResolve,
    signup,
    signupOnTrial,
    sendOtp,
    sendOtpOnSignUp,
    verifyOtp,
    login,
    guestLogin,
    aiBotLogin,
    loginCRM,
    logout,
    purchaseDid,
    Registeration,
    verifySocketToken,
    changePassword,
    forgotPassword,
    verifyPassword,
    updateUserSetting,
} = new AuthController() as {
    ssoStart: Function;
    ssoCallback: Function;
    samlLogin: Function;
    samlAcs: Function;
    samlMetadata: Function;
    ssoResolve: Function;
    signup: Function;
    login: Function;
    guestLogin: Function;
    aiBotLogin: Function;
    logout: Function;
    purchaseDid: Function;
    Registeration: Function;
    verifySocketToken: Function;
    changePassword: Function;
    forgotPassword: Function;
    verifyPassword: Function;
    signupOnTrial: Function;
    sendOtp: Function;
    sendOtpOnSignUp: Function;
    verifyOtp: Function;
    updateUserSetting: Function;
    loginCRM: Function;
};

const signupAttemptGuard = createSecurityActionGuard({
    ruleKey: "signup_attempt_velocity",
    message: "Too many sign-up attempts.",
    contextBuilder: async (request) => {
        const clientIp = await CommonHelper.getClientIp(request);
        const scopeCountry = await CommonHelper.getClientIpGeolocation(request, clientIp);

        return {
            scopeType: "ip",
            scopeValue: clientIp,
            scopeCountry,
            payload: {
                path: request.path,
                method: request.method,
                ip_address: clientIp,
                email: String(request.body?.email || "").trim().toLowerCase(),
                phone: String(request.body?.phone || "").trim(),
                device_id: String(request.body?.device_id || "").trim(),
                website_uuid: String(request.body?.website_uuid || "").trim(),
            },
        };
    },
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
const captchaMemoLocal = new Map<string, number>();
let captchaMemoRedis: any = null;
const captchaMemoStore = () => {
    if (captchaMemoRedis !== null) return captchaMemoRedis;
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
        client.on("error", (e: any) => console.error("[signupCaptchaGuard] redis:", e?.message));
        client.connect().catch(() => undefined);
        captchaMemoRedis = client;
    } catch {
        captchaMemoRedis = false;
    }
    return captchaMemoRedis;
};
const captchaMemoKey = (token: string) => "signup:captcha:" + crypto.createHash("sha256").update(token).digest("hex");
const captchaMemoHas = async (key: string): Promise<boolean> => {
    const r = captchaMemoStore();
    if (r) {
        try { return (await r.get(key)) === "1"; } catch { /* fall through to the local map */ }
    }
    const until = captchaMemoLocal.get(key);
    return Boolean(until && until > Date.now());
};
const captchaMemoSet = async (key: string): Promise<void> => {
    const r = captchaMemoStore();
    if (r) {
        try { await r.set(key, "1", "EX", CAPTCHA_MEMO_TTL_SEC); return; } catch { /* fall through */ }
    }
    captchaMemoLocal.set(key, Date.now() + CAPTCHA_MEMO_TTL_SEC * 1000);
    if (captchaMemoLocal.size > 5000) for (const [k, v] of captchaMemoLocal) if (v < Date.now()) captchaMemoLocal.delete(k);
};
const signupCaptchaGuard = async (request: express.Request, response: express.Response, next: express.NextFunction) => {
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on") return next();
    try {
        const token = String(request.body?.captchaToken || "").trim();
        const key = token ? captchaMemoKey(token) : "";
        if (key && (await captchaMemoHas(key))) return next();
        await CaptchaService.validateRequest(request.body, request);
        if (key) await captchaMemoSet(key);
        return next();
    } catch (error: any) {
        return response.status(400).send({ success: false, message: error?.message || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
};

authRoute.post("/signup", signupCaptchaGuard, signupAttemptGuard, signupIdentityValidationGuard, catchErrors(signup));
authRoute.post("/signup-on-trial", signupCaptchaGuard, signupAttemptGuard, signupIdentityValidationGuard, catchErrors(signupOnTrial));
authRoute.post("/send-otp", validate(sendOtpValidation), catchErrors(sendOtp));
authRoute.post("/send-otp-signup", signupCaptchaGuard, RateLimit, validate(sendOtpSignupValidation), catchErrors(sendOtpOnSignUp));
/* The get-started flow's "Setting things up" screen. The sign-up answer
   carries a plain JWT and no device session, which the ordinary `auth`
   middleware refuses; signupTokenAuth (middlewares/SignupTokenAuth) verifies
   that token directly. */
authRoute.get("/get-started/status", signupTokenAuth, catchErrors(AuthController.prototype.signupStatus.bind(AuthController.prototype)));
authRoute.post("/get-started/provision-retry", signupTokenAuth, catchErrors(AuthController.prototype.signupProvisionRetry.bind(AuthController.prototype)));
authRoute.post(
    "/verify-otp",
    validate(verifyOtpValidation),
    catchErrors(verifyOtp),
);
authRoute.post("/registeration", catchErrors(Registeration));

authRoute.post(
    "/login",
    RateLimit,
    validate(loginValidation),
    catchErrors(login),
);
authRoute.post(
    "/guest-login",
    RateLimit,
    validate(guestLoginValidation),
    catchErrors(guestLogin),
);
/**ai-bot login */
authRoute.post(
    "/ai-bot-login",
    RateLimit,
    validate(aiBotLoginValidation),
    catchErrors(aiBotLogin),
);
authRoute.post("/login/crm", RateLimit, validate(loginValidation), catchErrors(loginCRM)); //Commented: Might delete later (No use found) //05-03-2026
authRoute.post(
    "/logout",
    auth,
    validate(logoutValidation),
    catchErrors(logout),
);
authRoute.post("/purchase-did", catchErrors(purchaseDid));

authRoute.post("/socket-verify", auth, catchErrors(verifySocketToken));

authRoute.post(
    "/change-password",
    validate(changePasswordValidation),
    auth,
    catchErrors(changePassword),
);

authRoute.post(
    "/forgot-password",
    RateLimit,
    validate(forgotPasswordValidation),
    catchErrors(forgotPassword),
);

authRoute.post(
    "/verify-password",
    validate(verifyPasswordValidation),
    catchErrors(verifyPassword),
);

authRoute.post(
    "/update-user-setting",
    validate(updateUserSettingValidation),
    auth,
    catchErrors(updateUserSetting),
);

/* SAML single sign-on. Unauthenticated by necessity - these are the endpoints a
   person reaches BEFORE they have a session, and the assertion posted to /acs is
   what proves who they are. The paths are per company because each tenant brings
   its own identity provider. Ported back from the deployed dist on 9 Sep 2026,
   where they had been running unversioned. */
authRoute.get("/auth/sso/start", catchErrors(ssoStart));
authRoute.get("/auth/sso/callback", catchErrors(ssoCallback));
authRoute.get("/auth/sso/resolve", catchErrors(ssoResolve));
authRoute.get("/auth/sso/saml/:company_uuid/login", catchErrors(samlLogin));
authRoute.post("/auth/sso/saml/:company_uuid/acs", catchErrors(samlAcs));
authRoute.get("/auth/sso/saml/:company_uuid/metadata", catchErrors(samlMetadata));

export default authRoute;
