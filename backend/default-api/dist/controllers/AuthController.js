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
exports.mfaTwoStepForUser = void 0;
const wwConfig_1 = require("../config/wwConfig");
const companySection_1 = require("../lib/companySection");
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
/* MCM_ADMIN_SCOPE_HARDENING_V1 */
const settingsPrivilege695_1 = require("../helpers/settingsPrivilege695");
const didHelper_1 = require("../helpers/didHelper");
const stripeHelper_1 = require("../helpers/stripeHelper");
const stunHelper_1 = require("../helpers/stunHelper");
/* MCM_LOGIN_SIP_AFTER_OTP_V1 */
const loginSipAfterOtp695_1 = require("../helpers/loginSipAfterOtp695");
const notificationSettings_1 = require("../helpers/notificationSettings");
const outsideNumberRows_1 = require("../helpers/outsideNumberRows");
const IpAllowlistService_1 = require("../services/IpAllowlistService");
const ipAllowlistFeatureFlag_1 = require("../middlewares/ipAllowlistFeatureFlag");
const Billing_1 = __importDefault(require("../models/Billing"));
const Card_1 = __importDefault(require("../models/Card"));
const CompanyLicense_1 = __importDefault(require("../models/CompanyLicense"));
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const OmniChannel_1 = __importDefault(require("../models/OmniChannel"));
const Otp_1 = __importDefault(require("../models/Otp"));
const PasswordResetRequestLog_1 = __importDefault(require("../models/PasswordResetRequestLog"));
const Plan_1 = __importDefault(require("../models/Plan"));
const Role_1 = __importDefault(require("../models/Role"));
const VerificationToken_1 = __importDefault(require("../models/VerificationToken"));
const WebhookModel_1 = __importDefault(require("../models/WebhookModel"));
const SocketApiService_1 = require("../services/SocketApiService");
const TenantDatabaseService_1 = __importDefault(require("../services/TenantDatabaseService"));
const utils_1 = require("../utils");
const axios_1 = __importDefault(require("axios"));
const bcryptjs_1 = require("bcryptjs");
const MasterOtpSettingService_1 = require("../services/MasterOtpSettingService");
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const stripe_1 = __importDefault(require("stripe"));
const database_1 = require("../config/database");
const authHelper_1 = require("../helpers/authHelper");
const responseHelper_1 = require("../helpers/responseHelper");
const IUser_1 = require("../interfaces/IUser");
const Company_1 = __importDefault(require("../models/Company"));
const Site_1 = __importDefault(require("../models/Site"));
const User_1 = __importDefault(require("../models/User"));
const authResponse_1 = __importDefault(require("../responses/authResponse"));
const userResponse_1 = __importDefault(require("../responses/userResponse"));
const UserValidator_1 = require("../validators/UserValidator");
const BaseController_1 = __importDefault(require("./BaseController"));
const SmsController_1 = require("./SmsController");
const websiteHelper_1 = require("../helpers/websiteHelper");
const Organisation_1 = __importDefault(require("../models/Admin/Organisation"));
const VideoApiService_1 = require("../services/VideoApiService");
const QueueAgentModel_1 = __importDefault(require("../models/QueueAgentModel"));
const NotificationApiService_1 = require("../services/NotificationApiService");
const CaptchaService_1 = require("../services/CaptchaService");
const AlertService_1 = require("../services/alerts/AlertService");
const DEFAULT_MAX_CONCURRENT_LOGINS = 3;
const MAX_CONCURRENT_LOGINS = Math.max(1, Number.parseInt(String((_a = process.env.MAX_CONCURRENT_LOGINS) !== null && _a !== void 0 ? _a : DEFAULT_MAX_CONCURRENT_LOGINS), 10) || DEFAULT_MAX_CONCURRENT_LOGINS);
const FORGOT_PASSWORD_REQUEST_TYPE = "forgot_password";
const FORGOT_PASSWORD_DAILY_LIMIT = 3;
const FORGOT_PASSWORD_COOLDOWN_MINUTES = 5;
const AUTH_SECURITY_SERVICE = "mycountrymobile-api";
/* login-flow-104-131: Google sign-in, as on the old host. The library is loaded from
   node_modules when installed there, else from the pinned vendored copy. */
const GoogleOAuth2Client = (() => { try { return require("google-auth-library").OAuth2Client; } catch (e) { return require("../../vendor/google-auth-library/node_modules/google-auth-library").OAuth2Client; } })();
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "285675733526-2o55qj8ogir1d5qfl9jugpccmg4o96mb.apps.googleusercontent.com";
const GOOGLE_SSO_ALLOWED_DOMAINS = String(process.env.GOOGLE_SSO_ALLOWED_DOMAINS || "mycountrymobile.com").split(",").map(function (d) { return d.trim().toLowerCase(); }).filter(Boolean);
const GOOGLE_SSO_AUTO_CREATE = String(process.env.GOOGLE_SSO_AUTO_CREATE || "false") === "true";
const googleSsoClient = new GoogleOAuth2Client(GOOGLE_CLIENT_ID);
function googleSsoDomainAllowed(email) { const parts = String(email || "").split("@"); const dom = (parts[1] || "").toLowerCase(); if (!dom) return false; return GOOGLE_SSO_ALLOWED_DOMAINS.includes("*") || GOOGLE_SSO_ALLOWED_DOMAINS.includes(dom); }

async function googleSsoVerifiedForEmail(credential, email) {
    try {
        if (!credential || !email) return false;
        const ticket = await googleSsoClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
        const gp = ticket.getPayload();
        const gEmail = String((gp && gp.email) || "").trim().toLowerCase();
        const verified = !!(gp && (gp.email_verified === true || gp.email_verified === "true"));
        return verified && !!gEmail && gEmail === String(email || "").trim().toLowerCase();
    } catch (e) {
        return false;
    }
}
const saveDeviceSession = (_a) => __awaiter(void 0, [_a], void 0, function* ({ companyUuid, userUuid, extension, clientIp, userAgent, token, deviceId, version, deviceToken, deviceType, deviceTokenVoip, }) {
    const normalizedUserUuid = String(userUuid !== null && userUuid !== void 0 ? userUuid : "").trim();
    const normalizedDeviceId = String(deviceId !== null && deviceId !== void 0 ? deviceId : "").trim() || null;
    const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(deviceType !== null && deviceType !== void 0 ? deviceType : "").trim().toUpperCase())
        ? String(deviceType !== null && deviceType !== void 0 ? deviceType : "").trim().toUpperCase()
        : "W");
    if (!normalizedUserUuid) {
        throw new Error("Cannot save a device session without a user UUID.");
    }
    const encryptedToken = yield CommonHelper_1.default.encrypt(token);
    const existingDeviceSession = normalizedDeviceId
        ? yield DeviceSecurityModel_1.default.findOne({
            where: {
                user_uuid: normalizedUserUuid,
                device_id: normalizedDeviceId,
            },
            order: [["created_at", "DESC"]],
        })
        : null;
    const sessionValues = {
        company_uuid: companyUuid !== null && companyUuid !== void 0 ? companyUuid : null,
        user_uuid: normalizedUserUuid,
        extension: extension !== null && extension !== void 0 ? extension : null,
        ip_address: clientIp !== null && clientIp !== void 0 ? clientIp : null,
        user_agent: userAgent,
        token: encryptedToken,
        device_id: normalizedDeviceId,
        created_at: new Date(),
    };
    if (version !== undefined)
        sessionValues.version = version;
    if (deviceToken !== undefined)
        sessionValues.device_token = deviceToken;
    if (deviceType !== undefined)
        sessionValues.device_type = normalizedDeviceType;
    if (deviceTokenVoip !== undefined)
        sessionValues.device_token_voip = deviceTokenVoip;
    if (existingDeviceSession) {
        yield existingDeviceSession.update(sessionValues);
        yield DeviceSecurityModel_1.default.destroy({
            where: {
                user_uuid: normalizedUserUuid,
                device_id: normalizedDeviceId,
                uuid: {
                    [sequelize_1.Op.ne]: existingDeviceSession.uuid,
                },
            },
        });
    }
    else {
        yield DeviceSecurityModel_1.default.create(Object.assign(Object.assign({}, sessionValues), { version: version !== null && version !== void 0 ? version : null, device_token: deviceToken !== null && deviceToken !== void 0 ? deviceToken : null, device_type: normalizedDeviceType, device_token_voip: deviceTokenVoip !== null && deviceTokenVoip !== void 0 ? deviceTokenVoip : null }));
    }
    const activeSessions = yield DeviceSecurityModel_1.default.findAll({
        where: {
            user_uuid: normalizedUserUuid,
        },
        attributes: ["uuid"],
        order: [["created_at", "DESC"]],
    });
    if (activeSessions.length > MAX_CONCURRENT_LOGINS) {
        const staleSessionUuids = activeSessions
            .slice(MAX_CONCURRENT_LOGINS)
            .map((session) => { var _a; return String((_a = session === null || session === void 0 ? void 0 : session.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
            .filter(Boolean);
        if (staleSessionUuids.length > 0) {
            yield DeviceSecurityModel_1.default.destroy({
                where: {
                    uuid: {
                        [sequelize_1.Op.in]: staleSessionUuids,
                    },
                },
            });
        }
    }
});
const buildAuthBlockedMessage = (retryAfterSeconds) => retryAfterSeconds && retryAfterSeconds > 0
    ? `Too many attempts. Please try again after ${retryAfterSeconds} seconds`
    : "Too many attempts. Please try again later";
const buildAuthAlertContext = (clientIp, payload, user, scopeCountry) => ({
    scopeType: "ip",
    scopeValue: clientIp || (payload === null || payload === void 0 ? void 0 : payload.email) || "unknown",
    scopeCountry: scopeCountry || null,
    userUuid: (user === null || user === void 0 ? void 0 : user.uuid) || null,
    companyUuid: (user === null || user === void 0 ? void 0 : user.company_uuid) || null,
    payload: Object.assign({ ip_address: clientIp }, (payload || {})),
});
const buildAuthSecurityBlock = (result, fallbackMessage = "Too many attempts.") => {
    var _a;
    const retryAfterSeconds = Number((result === null || result === void 0 ? void 0 : result.retryAfterSeconds) || ((_a = result === null || result === void 0 ? void 0 : result.activeBlock) === null || _a === void 0 ? void 0 : _a.retry_after_seconds) || 0) || null;
    return {
        statusCode: Number((result === null || result === void 0 ? void 0 : result.statusCode) || (result === null || result === void 0 ? void 0 : result.status) || 429) || 429,
        message: (result === null || result === void 0 ? void 0 : result.message) ||
            buildAuthBlockedMessage(retryAfterSeconds) ||
            fallbackMessage,
        retryAfterSeconds,
    };
};
const checkAuthActionBlock = (ruleKey, context) => __awaiter(void 0, void 0, void 0, function* () {
    const blockResult = yield AlertService_1.AlertService.checkActionBlock(ruleKey, context);
    if (blockResult === null || blockResult === void 0 ? void 0 : blockResult.isBlocked) {
        return buildAuthSecurityBlock(blockResult);
    }
    return null;
});
const evaluateAuthAction = (ruleKey, context, options) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const actionResult = yield AlertService_1.AlertService.evaluateAction(ruleKey, context, AUTH_SECURITY_SERVICE);
    if ((actionResult === null || actionResult === void 0 ? void 0 : actionResult.shouldNotify) && (options === null || options === void 0 ? void 0 : options.notifyUserUuid)) {
        CommonHelper_1.default.sendSecurityAlertNotification(actionResult.alert, options.notifyUserUuid, {
            actionPath: (_a = actionResult === null || actionResult === void 0 ? void 0 : actionResult.rule) === null || _a === void 0 ? void 0 : _a.actionPath,
        }).catch((notificationError) => {
            console.error(`${(options === null || options === void 0 ? void 0 : options.logPrefix) || "AuthController ~ security alert"} ~ notification error:`, notificationError);
        });
    }
    if (actionResult === null || actionResult === void 0 ? void 0 : actionResult.actionTriggered) {
        return buildAuthSecurityBlock(actionResult);
    }
    return null;
});
const sendAuthSecurityBlockResponse = (res, blockResult) => {
    const response = {
        success: false,
        message: blockResult.message,
    };
    if (blockResult.retryAfterSeconds) {
        response.retry_after_seconds = blockResult.retryAfterSeconds;
    }
    return res.status(blockResult.statusCode || 429).json(response);
};
const ingestSignupDuplicateAttempt = (req, signupData, existingUser) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    try {
        const clientIp = yield CommonHelper_1.default.getClientIp(req);
        const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
        const phone = CommonHelper_1.default.sanitizePhoneNumber(signupData === null || signupData === void 0 ? void 0 : signupData.phone);
        const email = String((_a = signupData === null || signupData === void 0 ? void 0 : signupData.email) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
        yield AlertService_1.AlertService.ingestSignal("signup_duplicate_attempt", {
            scopeType: phone ? "phone" : "ip",
            scopeValue: phone || clientIp || "unknown",
            scopeCountry,
            userUuid: (existingUser === null || existingUser === void 0 ? void 0 : existingUser.uuid) || null,
            companyUuid: (existingUser === null || existingUser === void 0 ? void 0 : existingUser.company_uuid) || null,
            payload: {
                email,
                phone,
                ip_address: clientIp,
                device_id: String(((_b = req.body) === null || _b === void 0 ? void 0 : _b.device_id) || "").trim() || null,
                website_uuid: String(((_c = req.body) === null || _c === void 0 ? void 0 : _c.website_uuid) || "").trim() || null,
            },
        });
    }
    catch (error) {
        console.error("AuthController ~ ingestSignupDuplicateAttempt ~ error:", error);
    }
});
const validateSignupOtpVerification = (req, signupData) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    const email = String((_c = (_a = signupData === null || signupData === void 0 ? void 0 : signupData.email) !== null && _a !== void 0 ? _a : (_b = req.body) === null || _b === void 0 ? void 0 : _b.email) !== null && _c !== void 0 ? _c : "").trim().toLowerCase();
    if (!email) {
        return null;
    }
    const clientIp = yield CommonHelper_1.default.getClientIp(req);
    const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
    const deviceId = String(((_d = req.body) === null || _d === void 0 ? void 0 : _d.device_id) || "").trim();
    const signupOtpContext = buildAuthAlertContext(clientIp, {
        email,
        device_id: deviceId || null,
        channel: "signup_verify_otp",
    }, undefined, scopeCountry);
    const signupOtpBlock = yield checkAuthActionBlock("otp_verification_ip_velocity", signupOtpContext);
    if (signupOtpBlock) {
        return signupOtpBlock;
    }
    const otpWhere = {
        otp_receiver: email,
        verified: 1,
        expiry_time: {
            [sequelize_1.Op.gt]: new Date(),
        },
    };
    if (deviceId) {
        otpWhere.device_id = deviceId;
    }
    const verifiedSignupOtp = yield Otp_1.default.findOne({
        where: otpWhere,
        order: [["id", "DESC"]],
    });
    if (verifiedSignupOtp) {
        return null;
    }
    const signupOtpEvaluation = yield evaluateAuthAction("otp_verification_ip_velocity", Object.assign(Object.assign({}, signupOtpContext), { payload: Object.assign(Object.assign({}, signupOtpContext.payload), { reason: "signup_otp_validation_failed" }) }));
    return (signupOtpEvaluation || {
        statusCode: 410,
        message: "Session expired. Please reload the page and verify again.",
        retryAfterSeconds: null,
    });
});
/* ── SAML single sign-on ──────────────────────────────────────────────────
 *
 * Brought back into source on 9 Sep 2026. This had been serving live traffic
 * since early September while existing ONLY in the deployed dist, so a plain
 * `npm run build` would have silently deleted a working feature. The routes it
 * backs are in routers/authRoute.ts.
 *
 * SAML is per tenant, not per platform: each company keeps its own IdP details
 * in its OWN database, in `company_settings` under the `company_security`
 * section, key `sso`. A company that has not configured one simply has no SAML,
 * and every endpoint below says which piece is missing rather than failing
 * blank.
 */
const { SAML: NodeSAML } = require("@node-saml/node-saml");
const SamlSequelize = require("sequelize").Sequelize;
const SAML_SP_BASE = process.env.SAML_SP_BASE_URL || "https://api2.mycountrymobile.com/api/auth/sso/saml";
const SSO_FRONTEND_URL = process.env.SSO_FRONTEND_URL || "https://unified.mycountrymobile.com";
/* Reads the tenant's own database. A short-lived connection per call rather
   than a pool: this runs only on a sign-in redirect, never on the call path. */
const samlLoadTenantSecurity = (dbName) => __awaiter(void 0, void 0, void 0, function* () {
    if (!dbName)
        return null;
    const conn = new SamlSequelize(dbName, process.env.DB_USER || "", process.env.DB_PASSWORD || "", {
        host: process.env.DB_HOST || "localhost",
        dialect: "mysql",
        port: Number(process.env.DB_PORT),
        logging: false,
    });
    try {
        const [rows] = yield conn.query("SELECT `settings` FROM `company_settings` WHERE `section` = 'company_security' LIMIT 1");
        yield conn.close();
        if (!rows || !rows[0])
            return null;
        const raw = rows[0].settings;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        return (parsed && parsed.sso) || null;
    }
    catch (error) {
        try {
            yield conn.close();
        }
        catch (_a) {
            /* the connection was already gone; nothing to close */
        }
        return null;
    }
});
/* ── Company > Security > "Require MFA" ───────────────────────────────────
 * Whether a person may finish a password sign-in WITHOUT the emailed code.
 * Two callers: the /login "recognised device" token shortcut and the
 * /send-otp 30-day skip. Rule not set = today's behaviour; rule on = refused
 * for everyone but the exception list; an admin on the exception list is
 * ignored with a log line (the screen refuses to add one, the server refuses
 * to honour one). SSO/SAML sign-ins never pass through either caller.
 * Production runs this as the anchored dist patch
 * backend-patches/default-api/patch_auth_mfa_required_signin.py, which reads
 * the company_settings row directly and fails CLOSED on a read error; this
 * source version reads through CompanyPolicyService, which reports an
 * unreadable store as "no rules". */
const MFA_ADMIN_ROLES = ["ADMIN", "SUB-ADMIN", "SUPER-ADMIN", "SUPERADMIN"];
const mfaIsAdmin = (person) => __awaiter(void 0, void 0, void 0, function* () {
    const role = String((person === null || person === void 0 ? void 0 : person.role) || "").trim().toUpperCase();
    if (MFA_ADMIN_ROLES.includes(role) || role.includes("ADMIN"))
        return true;
    let roleUuid = person === null || person === void 0 ? void 0 : person.role_uuid;
    let customRoleUuid = person === null || person === void 0 ? void 0 : person.custom_role_uuid;
    if (customRoleUuid === undefined) {
        const row = yield User_1.default.findOne({
            where: { uuid: String(person.uuid) },
            attributes: ["role_uuid", "custom_role_uuid"],
            raw: true,
        });
        roleUuid = row === null || row === void 0 ? void 0 : row.role_uuid;
        customRoleUuid = row === null || row === void 0 ? void 0 : row.custom_role_uuid;
    }
    if (roleUuid) {
        const r = yield Role_1.default.findOne({ where: { uuid: String(roleUuid) }, attributes: ["name"], raw: true });
        if (String((r === null || r === void 0 ? void 0 : r.name) || "").toUpperCase().includes("ADMIN"))
            return true;
    }
    if (customRoleUuid) {
        const c = yield CustomRole_1.default.findOne({ where: { uuid: String(customRoleUuid) }, attributes: ["name"], raw: true });
        if (String((c === null || c === void 0 ? void 0 : c.name) || "").toUpperCase().includes("ADMIN"))
            return true;
    }
    return false;
});
/* true = the second factor may be skipped (today's behaviour); false = the
   emailed code must be completed. Never throws. */
const mfaSecondFactorSkipAllowed = (person, where) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        if (!(person === null || person === void 0 ? void 0 : person.uuid))
            return true;
        const dbName = yield (0, companySection_1.dbNameForCompany)(String(person.company_uuid || ""));
        if (!dbName)
            return false; // OTP for everyone (18 Sep 2026)
        const security = yield (0, companySection_1.readCompanySection)(dbName, String(person.company_uuid), "company_security", String(person.uuid));
        const rule = (0, companySection_1.mfaRuleFrom)(security);
        // OTP for everyone (18 Sep 2026): only a listed, non-admin exemption skips it.
        if (rule.exempt_user_uuids.includes(String(person.uuid))) {
            if (yield mfaIsAdmin(person)) {
                console.warn(`[MFA_REQUIRED] exemption ignored, admin cannot be exempted at=${where} user=${person.uuid} role=${person.role || ""} db=${dbName}`);
                return false;
            }
            return true;
        }
        console.warn(`[MFA_REQUIRED] second factor kept at=${where} user=${person.uuid} db=${dbName}`);
        return false;
    }
    catch (error) {
        console.error(`[MFA_REQUIRED] check failed, keeping the second factor at=${where}: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
        return false;
    }
});
/* /send-otp runs before there is a session: every account with this email
   must allow the skip, or the code is sent. */
const mfaSkipAllowedForEmail = (email) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const people = yield User_1.default.findAll({
            where: { email: String(email || "").trim().toLowerCase() },
            attributes: ["uuid", "company_uuid", "role", "role_uuid", "custom_role_uuid"],
            raw: true,
            limit: 5,
        });
        if (!(people === null || people === void 0 ? void 0 : people.length))
            return true;
        for (const person of people) {
            if (!(yield mfaSecondFactorSkipAllowed(person, "send-otp")))
                return false;
        }
        return true;
    }
    catch (error) {
        console.error(`[MFA_REQUIRED] lookup failed, keeping the second factor at=send-otp: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
        return false;
    }
});
/* ── My Account > Security: the two-step answer WITH its reason (15 Sep 2026)
   The "Two-step sign-in" card must never disagree with sign-in, so `enforced`
   is exactly what /send-otp decides for this email: every account under the
   address, the same helper, the same cached rule, unreadable = enforced.
   `required` is the caller's own company rule read through the same reader,
   so the card can tell "off" from "on, but you are on the exception list".
   Never throws: any failure reports the code as required, like sign-in.
   Production runs this as backend-patches/default-api/patch_trusted_devices_two_step.py. */
const mfaTwoStepForUser = (user) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const email = String((user === null || user === void 0 ? void 0 : user.email) || "").trim().toLowerCase();
        const enforced = email
            ? !(yield mfaSkipAllowedForEmail(email))
            : !(yield mfaSecondFactorSkipAllowed(user, "security-page"));
        let required = false;
        let unreadable = false;
        const dbName = yield (0, companySection_1.dbNameForCompany)(String((user === null || user === void 0 ? void 0 : user.company_uuid) || ""));
        if (dbName) {
            try {
                const security = yield (0, companySection_1.readCompanySection)(dbName, String(user.company_uuid), "company_security", String(user.uuid));
                required = true;
            }
            catch (readErr) {
                console.error(`[MFA_REQUIRED] security-page rule unreadable db=${dbName}: ${(readErr === null || readErr === void 0 ? void 0 : readErr.message) || readErr}`);
                unreadable = true;
                required = true;
            }
        }
        return { enforced, required, exempt: required && !enforced, unreadable };
    }
    catch (error) {
        console.error(`[MFA_REQUIRED] security-page check failed, reporting the second factor as kept: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
        return { enforced: true, required: true, exempt: false, unreadable: true };
    }
});
exports.mfaTwoStepForUser = mfaTwoStepForUser;
const samlBuildClient = (sso, companyUuid) => new NodeSAML({
    callbackUrl: `${SAML_SP_BASE}/${companyUuid}/acs`,
    entryPoint: sso.idp_sso_url,
    issuer: `${SAML_SP_BASE}/${companyUuid}/metadata`,
    idpCert: sso.idp_certificate,
    wantAssertionsSigned: false,
    identifierFormat: null,
    disableRequestedAuthnContext: true,
});
const samlNextExtension = (companyUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const maxExt = yield User_1.default.max("extension", { where: { company_uuid: companyUuid } });
    const highest = Number(maxExt);
    return (Number.isFinite(highest) && highest > 0 ? highest : 99) + 1;
});
const samlJitProvision = (company, email, displayName) => __awaiter(void 0, void 0, void 0, function* () {
    const { v4: uuidv4 } = require("uuid");
    const parts = String(displayName || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    return User_1.default.create({
        uuid: uuidv4(),
        company_uuid: company.uuid,
        email,
        first_name: parts[0] || email.split("@")[0],
        last_name: parts.slice(1).join(" ") || "",
        extension: yield samlNextExtension(company.uuid),
        role: "AGENT",
        status: "ACTIVE",
        auth_provider: "saml",
    });
});
/* ── Auth0 / OIDC single sign-on ──────────────────────────────────────────
 *
 * Credentials come from the environment and nowhere else. The build this was
 * recovered from carried the tenant domain, client id AND client secret as
 * literal fallbacks, which meant clearing them from .env did not disable SSO -
 * it silently kept signing people in against a *development* Auth0 tenant.
 * A missing credential now disables SSO loudly instead.
 *
 * The check is deliberately at the point of use rather than at import: a
 * throwing module would take the entire API down over a feature most tenants
 * do not use. This way SSO fails, says why, and everything else keeps serving.
 */
const SSO_REDIRECT_URI = process.env.SSO_REDIRECT_URI || "https://api2.mycountrymobile.com/api/auth/sso/callback";
const ssoCredentials = () => {
    const missing = ["AUTH0_DOMAIN", "AUTH0_CLIENT_ID", "AUTH0_CLIENT_SECRET"].filter((key) => !String(process.env[key] || "").trim());
    if (missing.length) {
        throw new Error(`SSO is not configured: ${missing.join(", ")} not set`);
    }
    return {
        domain: String(process.env.AUTH0_DOMAIN).trim(),
        clientId: String(process.env.AUTH0_CLIENT_ID).trim(),
        clientSecret: String(process.env.AUTH0_CLIENT_SECRET).trim(),
    };
};
const ssoDecodeJwtPayload = (token) => {
    try {
        const parts = String(token || "").split(".");
        if (parts.length < 2)
            return null;
        let body = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (body.length % 4)
            body += "=";
        return JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    }
    catch (_a) {
        return null;
    }
};
/* A short-lived token that lets somebody Auth0 authenticated, but who has no
   account here, finish signing up without proving their email a second time. */
const ssoMakeSignupToken = (email, name) => {
    const crypto = require("crypto");
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const data = encode({ alg: "HS256", typ: "JWT" }) +
        "." +
        encode({
            email: String(email || "").toLowerCase(),
            name: name || "",
            purpose: "sso_signup",
            exp: Math.floor(Date.now() / 1000) + 1800,
        });
    const signature = crypto
        .createHmac("sha256", process.env.JWT_SECRET || "")
        .update(data)
        .digest("base64url");
    return `${data}.${signature}`;
};
/* signup-sso-proof-104-131: the validator for the token above, as on the old host, with the
   signature compared in constant time. Proves the caller came from our SSO login for THIS email. */
const ssoSignupTokenValid = (token, email) => {
    try {
        const crypto = require("crypto");
        if (!token) return false;
        const parts = String(token).split(".");
        if (parts.length !== 3) return false;
        const expected = Buffer.from(crypto.createHmac("sha256", process.env.JWT_SECRET || "").update(parts[0] + "." + parts[1]).digest("base64url"));
        const given = Buffer.from(parts[2]);
        if (!process.env.JWT_SECRET || expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
        if (!payload || payload.purpose !== "sso_signup") return false;
        if (!payload.exp || Math.floor(Date.now() / 1000) > payload.exp) return false;
        return String(payload.email || "").trim().toLowerCase() === String(email || "").trim().toLowerCase();
    }
    catch (e) {
        return false;
    }
};
class AuthController extends BaseController_1.default {
    constructor() {
        super();
        this.ssoStart = this.ssoStart.bind(this);
        this.ssoCallback = this.ssoCallback.bind(this);
        this.samlLogin = this.samlLogin.bind(this);
        this.samlAcs = this.samlAcs.bind(this);
        this.samlMetadata = this.samlMetadata.bind(this);
        this.ssoResolve = this.ssoResolve.bind(this);
        this.signup = this.signup.bind(this);
        this.signupOnTrial = this.signupOnTrial.bind(this);
        this.signupStatus = this.signupStatus.bind(this);
        this.signupProvisionRetry = this.signupProvisionRetry.bind(this);
        this.forgotPassword = this.forgotPassword.bind(this);
        this.login = this.login.bind(this);
        this.loginCRM = this.loginCRM.bind(this);
        this.sendOtp = this.sendOtp.bind(this);
        this.sendOtpOnSignUp = this.sendOtpOnSignUp.bind(this);
        this.verifyOtp = this.verifyOtp.bind(this);
        this.purchaseDid = this.purchaseDid.bind(this);
        this.googleLogin = this.googleLogin.bind(this); // login-flow-104-131
    }
    //REMOVE
    static getPlanLabel(duration) {
        const durationMap = {
            1: "MONTHLY",
            3: "QUARTERLY",
            6: "HALF-YEARLY",
            12: "YEARLY",
        };
        return durationMap[duration] || "UNKNOWN";
    }
    login(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendLoginError: { get: () => super.sendLoginError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            const userAgent = (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown";
            yield CaptchaService_1.CaptchaService.validateRequest(req.body, req);
            const { email = null, phone = null, password, user_agent, ip_address, version, device_id, device_token, device_type, device_token_voip, } = req.body;
            let where = {};
            const clientIp = yield CommonHelper_1.default.getClientIp(req);
            const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
            const normalizedLoginEmail = email ? String(email).trim().toLowerCase() : null;
            const normalizedLoginPhone = phone ? CommonHelper_1.default.sanitizePhoneNumber(phone) : null;
            const buildLoginPayload = (reason) => (Object.assign({ email: normalizedLoginEmail, phone: normalizedLoginPhone, device_id, channel: "login" }, (reason ? { reason } : {})));
            const evaluateLoginFailure = (reason, user) => __awaiter(this, void 0, void 0, function* () {
                return evaluateAuthAction("user_login_failure_velocity", buildAuthAlertContext(clientIp, buildLoginPayload(reason), user, scopeCountry));
            });
            if (email) {
                const organizations = yield this.resolvePublicWebsiteSettings(req);
                if (!organizations) {
                    return _super.sendError.call(this, res, "Website settings not found.");
                }
                const normalizedWebsiteUuid = String((_a = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _a !== void 0 ? _a : "").trim();
                const resolvedCompanyUuid = yield this.resolvePublicCompanyUuidByEmail(email, normalizedWebsiteUuid);
                if (!resolvedCompanyUuid) {
                    const loginFailureEvaluation = yield evaluateLoginFailure("email_not_found");
                    if (loginFailureEvaluation) {
                        return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
                    }
                    return _super.sendLoginError.call(this, res, `The email ${email} was not found`);
                }
                where = {
                    email,
                    company_uuid: resolvedCompanyUuid,
                };
            }
            if (phone) {
                const organizations = yield this.resolvePublicWebsiteSettings(req);
                if (!organizations) {
                    return _super.sendError.call(this, res, "Website settings not found.");
                }
                const normalizedWebsiteUuid = String((_b = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _b !== void 0 ? _b : "").trim();
                const resolvedCompanyUuid = yield this.resolvePublicCompanyUuidByPhone(phone, normalizedWebsiteUuid);
                if (!resolvedCompanyUuid) {
                    const loginFailureEvaluation = yield evaluateLoginFailure("phone_not_found");
                    if (loginFailureEvaluation) {
                        return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
                    }
                    return _super.sendLoginError.call(this, res, `The phone ${phone} was not found`);
                }
                where = {
                    phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                    company_uuid: resolvedCompanyUuid,
                };
            }
            const findUser = yield User_1.default.findOne({
                where,
                attributes: [
                    "first_name",
                    "last_name",
                    "phone",
                    "email",
                    "uuid",
                    "company_uuid",
                    "password",
                    "role",
                    "role_uuid",
                    "extension",
                    "caller_id",
                    "status",
                ],
            });
            if (findUser) {
                const loginContext = buildAuthAlertContext(clientIp, buildLoginPayload(), findUser, scopeCountry);
                const loginBlock = yield checkAuthActionBlock("user_login_failure_velocity", loginContext);
                if (loginBlock) {
                    return sendAuthSecurityBlockResponse(res, loginBlock);
                }
                const validatePsw = yield (0, authHelper_1.validatePassword)(password, findUser.password);
                if (validatePsw) {
                    const findCompany = yield Company_1.default.findOne({
                        where: {
                            uuid: findUser.company_uuid,
                        },
                        attributes: [
                            "uuid",
                            "plan_uuid",
                            "name",
                            "db_name",
                            "email_verified",
                            "payment_verified",
                            "free_did",
                            "plan_duration",
                            "licenses",
                            "plan_status",
                            "country",
                            "state",
                            "city",
                            "postal_code",
                            "address",
                            "website_uuid",
                        ],
                    });
                    if (!findCompany) {
                        return _super.sendError.call(this, res, "Company details not found.");
                    }
                    if ((0, ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled)()) {
                        const allowlistResult = yield (0, IpAllowlistService_1.checkIpAllowlist)({
                            dbName: findCompany.db_name,
                            companyUuid: findCompany.uuid,
                            clientIp,
                            userUuid: findUser.uuid,
                            userRole: findUser.role,
                            emailAttempted: normalizedLoginEmail,
                        });
                        if (!allowlistResult.allowed) {
                            return res.status(403).json({
                                success: false,
                                message: "Sign-in is not allowed from this network. Contact your admin if this is unexpected.",
                                error: { code: "IP_NOT_ALLOWED" },
                            });
                        }
                    }
                    const loginWebsiteError = yield this.validateLoginWebsiteAccess(req, findCompany === null || findCompany === void 0 ? void 0 : findCompany.website_uuid);
                    if (loginWebsiteError) {
                        return _super.sendError.call(this, res, loginWebsiteError);
                    }
                    const isCompanyPlanExpired = findCompany && findCompany.plan_status === "EXPIRED";
                    const isCompanyInactive = findCompany && findCompany.plan_status === "INACTIVE";
                    if (isCompanyInactive) {
                        return _super.sendError.call(this, res, "Your company is currently inactive. Please contact your administrator.");
                    }
                    else if (isCompanyPlanExpired) {
                        if (findUser.role === "ADMIN") {
                            const restrictedToken = (0, authHelper_1.generateToken)({
                                uuid: findUser.uuid,
                                access_scope: "PLAN_RENEW",
                            });
                            yield saveDeviceSession({
                                companyUuid: findUser.company_uuid,
                                userUuid: findUser.uuid,
                                extension: findUser.extension,
                                clientIp,
                                userAgent,
                                token: restrictedToken,
                                deviceId: device_id,
                                version,
                                deviceToken: device_token,
                                deviceType: device_type,
                                deviceTokenVoip: device_token_voip,
                            });
                            return _super.sendError.call(this, res, "Your current plan is no longer active. Please renew to avoid service interruptions.", {
                                plan_payment_pending: true,
                                restricted_access: true,
                                token: restrictedToken,
                            });
                        }
                        return _super.sendError.call(this, res, "Your current plan is no longer active. Please renew to avoid service interruptions.");
                    }
                    else if ((findUser === null || findUser === void 0 ? void 0 : findUser.status) !== "ACTIVE") {
                        return _super.sendError.call(this, res, "Your account is not active. Please contact support or activate your account to continue.");
                    }
                    // if (findUser.status == 'INACTIVE') {
                    //   const sevenDaysAgo = moment().subtract(7, 'days').toDate();
                    //   const expiredCompany = await Company.findOne({
                    //     where: {
                    //       plan_expiration_date: { [Op.lt]: sevenDaysAgo },
                    //       uuid: findUser.company_uuid,
                    //       plan_status: 'EXPIRED'
                    //   });
                    //   if (expiredCompany) {
                    //     return super.sendError(res, 'Company account is deactivated');
                    //   }
                    // }
                    const findRole = yield Role_1.default.findOne({
                        where: {
                            name: findUser.role,
                        },
                        attributes: ["permission"],
                    });
                    let domain = ((_c = findCompany === null || findCompany === void 0 ? void 0 : findCompany.db_name) !== null && _c !== void 0 ? _c : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    let sip_credentials = (0, stunHelper_1.createCredentials)((_d = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _d !== void 0 ? _d : 0);
                    sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (_e = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _e !== void 0 ? _e : "", password: (_f = findUser === null || findUser === void 0 ? void 0 : findUser.password) !== null && _f !== void 0 ? _f : "", domain, caller_id: findUser === null || findUser === void 0 ? void 0 : findUser.caller_id });
                    let planInfo = yield Plan_1.default.findOne({
                        where: {
                            uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_uuid,
                        },
                        attributes: ["cost"],
                    });
                    let plan_start_date = (0, utils_1.formatDate)();
                    let plan_expiration_date = (0, utils_1.addDays)(plan_start_date, (findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration) === 12
                        ? 360
                        : ((_g = findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration) !== null && _g !== void 0 ? _g : 1) * 30);
                    // Below code need to be removed
                    const plan_label = AuthController.getPlanLabel(Number(findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration));
                    let plan_cost;
                    for (let cost of planInfo === null || planInfo === void 0 ? void 0 : planInfo.cost) {
                        if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                            plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                        }
                    }
                    // const planDays = findCompany?.plan_duration === 12 ? 360 : findCompany?.plan_duration * 30;
                    // const remainingDays = moment(plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
                    let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(plan_expiration_date, findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration);
                    const payableCost = yield CommonHelper_1.default.calculateDeductCost(plan_cost, planDays, remainingDays);
                    let total_cost = payableCost * ((_h = findCompany === null || findCompany === void 0 ? void 0 : findCompany.licenses) !== null && _h !== void 0 ? _h : 1);
                    let responsePayload = {
                        auth: Object.assign(Object.assign({}, findUser === null || findUser === void 0 ? void 0 : findUser.dataValues), { company_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.uuid, plan_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_uuid, company_name: findCompany === null || findCompany === void 0 ? void 0 : findCompany.name, email_verified: findCompany === null || findCompany === void 0 ? void 0 : findCompany.email_verified, payment_verified: findCompany === null || findCompany === void 0 ? void 0 : findCompany.payment_verified, free_did: findCompany === null || findCompany === void 0 ? void 0 : findCompany.free_did, plan_duration: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration, licenses: findCompany === null || findCompany === void 0 ? void 0 : findCompany.licenses, country: findCompany === null || findCompany === void 0 ? void 0 : findCompany.country, state: findCompany === null || findCompany === void 0 ? void 0 : findCompany.state, postal_code: findCompany === null || findCompany === void 0 ? void 0 : findCompany.postal_code, city: findCompany === null || findCompany === void 0 ? void 0 : findCompany.city, address: findCompany === null || findCompany === void 0 ? void 0 : findCompany.address, total_cost, rbac: (_j = findRole === null || findRole === void 0 ? void 0 : findRole.permission) !== null && _j !== void 0 ? _j : {} }),
                        sip_credentials,
                    };
                    const checkOtpRecord = yield Otp_1.default.findOne({
                        where: {
                            otp_receiver: email,
                            device_id,
                            verified: 1,
                        },
                        limit: 1,
                        order: [["id", "DESC"]],
                    });
                    /* Company > Security > "Require MFA": no token without the
                       emailed code unless the company allows it for this person. */
                    const mfaShortcutAllowed = checkOtpRecord ? yield mfaSecondFactorSkipAllowed(findUser, "login") : false;
                    if (checkOtpRecord && mfaShortcutAllowed) {
                        responsePayload.token = (0, authHelper_1.generateToken)({
                            uuid: findUser.uuid,
                        });
                        yield saveDeviceSession({
                            companyUuid: findUser.company_uuid,
                            userUuid: findUser.uuid,
                            extension: findUser.extension,
                            clientIp,
                            userAgent,
                            token: responsePayload.token,
                            deviceId: device_id,
                            version,
                            deviceToken: device_token,
                            deviceType: device_type,
                            deviceTokenVoip: device_token_voip,
                        });
                        yield Otp_1.default.destroy({
                            where: {
                                otp_receiver: email,
                                device_id,
                            },
                        }); // cleanup after successful OTP-gated login
                    }
                    /* MCM_LOGIN_SIP_AFTER_OTP_V1: the password alone is not a phone.
                       sip_credentials (whose password IS the SIP secret) go out here
                       only with a session issued in this same answer (a device that
                       already passed the code); otherwise they come with verify-otp
                       and GET /api/user/info. auth.password never leaves. */
                    return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, loginSipAfterOtp695_1.loginStepPayload(responsePayload));
                }
                const loginFailureEvaluation = yield evaluateLoginFailure("incorrect_password", findUser);
                if (loginFailureEvaluation) {
                    return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
                }
                return _super.sendError.call(this, res, authResponse_1.default.INCORRECT_PASSWORD);
            }
            const loginFailureEvaluation = yield evaluateLoginFailure("user_not_found");
            if (loginFailureEvaluation) {
                return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
            }
            return _super.sendLoginError.call(this, res, `The email ${email} was not found`);
        });
    }
    guestLogin(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const requestedData = req === null || req === void 0 ? void 0 : req.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/detail/${requestedData.meetingId}`, "POST");
                if (!((_b = (_a = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result[0])) {
                    return _super.sendError.call(this, res, "Invalid Meeting ID");
                }
                const uuid = yield CommonHelper_1.default.generateUUIDv5(`${(_c = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email) === null || _c === void 0 ? void 0 : _c.trim().toLowerCase()}${requestedData === null || requestedData === void 0 ? void 0 : requestedData.meetingId}`);
                const token = (0, authHelper_1.generateToken)({
                    uuid,
                    name: requestedData === null || requestedData === void 0 ? void 0 : requestedData.name,
                    email: (_d = requestedData === null || requestedData === void 0 ? void 0 : requestedData.email) === null || _d === void 0 ? void 0 : _d.trim().toLowerCase(),
                    meetingId: requestedData === null || requestedData === void 0 ? void 0 : requestedData.meetingId,
                    type: "guest",
                });
                return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, { token, uuid });
            }
            catch (error) {
                return _super.sendError.call(this, res, authResponse_1.default.INCORRECT_PASSWORD);
            }
        });
    }
    aiBotLogin(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const requestedData = req === null || req === void 0 ? void 0 : req.body;
                const { sessionId: uuid, token } = requestedData;
                const accessToken = (0, authHelper_1.generateToken)({
                    uuid,
                    name: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) || "",
                    email: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.email) || "",
                    type: "aiBot",
                });
                return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, {
                    token: accessToken,
                    uuid,
                });
            }
            catch (error) {
                return _super.sendError.call(this, res, authResponse_1.default.INCORRECT_PASSWORD);
            }
        });
    }
    loginCRM(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendLoginError: { get: () => super.sendLoginError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const userAgent = (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown";
            const { email = null, phone = null, password, user_agent, ip_address, version, device_id, device_token, device_type, device_token_voip, } = req.body;
            let where = {};
            if (email)
                where = {
                    email,
                };
            if (phone)
                where = {
                    phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                };
            const findUser = yield User_1.default.findOne({
                where,
                attributes: [
                    "first_name",
                    "last_name",
                    "phone",
                    "email",
                    "uuid",
                    "company_uuid",
                    "password",
                    "role",
                    "role_uuid",
                    "extension",
                    "caller_id",
                    "status",
                ],
            });
            if (findUser) {
                const validatePsw = yield (0, authHelper_1.validatePassword)(password, findUser.password);
                if (validatePsw) {
                    const findCompany = yield Company_1.default.findOne({
                        where: {
                            uuid: findUser.company_uuid,
                        },
                        attributes: [
                            "uuid",
                            "plan_uuid",
                            "name",
                            "db_name",
                            "email_verified",
                            "payment_verified",
                            "free_did",
                            "plan_duration",
                            "licenses",
                            "plan_status",
                            "website_uuid",
                        ],
                    });
                    if (!findCompany) {
                        return _super.sendError.call(this, res, "Company details not found.");
                    }
                    const loginWebsiteError = yield this.validateLoginWebsiteAccess(req, findCompany === null || findCompany === void 0 ? void 0 : findCompany.website_uuid);
                    if (loginWebsiteError) {
                        return _super.sendError.call(this, res, loginWebsiteError);
                    }
                    const isCompanyPlanExpired = findCompany && findCompany.plan_status === "EXPIRED";
                    const isCompanyInactive = findCompany && findCompany.plan_status === "INACTIVE";
                    if (isCompanyInactive) {
                        return _super.sendError.call(this, res, "Your company is currently inactive. Please contact your administrator.");
                    }
                    else if (isCompanyPlanExpired) {
                        if (findUser.role === "ADMIN") {
                            const restrictedToken = (0, authHelper_1.generateToken)({
                                uuid: findUser.uuid,
                                access_scope: "PLAN_RENEW",
                            });
                            const clientIp = yield CommonHelper_1.default.getClientIp(req);
                            const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(device_type !== null && device_type !== void 0 ? device_type : "").trim().toUpperCase())
                                ? String(device_type !== null && device_type !== void 0 ? device_type : "").trim().toUpperCase()
                                : "W");
                            yield DeviceSecurityModel_1.default.create({
                                company_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.company_uuid,
                                user_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.uuid,
                                extension: findUser === null || findUser === void 0 ? void 0 : findUser.extension,
                                ip_address: clientIp,
                                user_agent: userAgent,
                                version: version,
                                token: yield CommonHelper_1.default.encrypt(restrictedToken),
                                device_id: device_id,
                                device_token: device_token,
                                device_type: normalizedDeviceType,
                                device_token_voip: device_token_voip,
                            });
                            const activeSessions = yield DeviceSecurityModel_1.default.findAll({
                                where: {
                                    user_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.uuid,
                                },
                                attributes: ["uuid"],
                                order: [["created_at", "DESC"]],
                            });
                            if (activeSessions.length > MAX_CONCURRENT_LOGINS) {
                                const staleSessionUuids = activeSessions
                                    .slice(MAX_CONCURRENT_LOGINS)
                                    .map((session) => { var _a; return String((_a = session === null || session === void 0 ? void 0 : session.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                                    .filter(Boolean);
                                if (staleSessionUuids.length > 0) {
                                    yield DeviceSecurityModel_1.default.destroy({
                                        where: {
                                            uuid: {
                                                [sequelize_1.Op.in]: staleSessionUuids,
                                            }
                                        }
                                    });
                                }
                            }
                            return _super.sendError.call(this, res, "Your current plan is no longer active. Please renew to avoid service interruptions.", {
                                plan_payment_pending: true,
                                restricted_access: true,
                                token: restrictedToken,
                            });
                        }
                        return _super.sendError.call(this, res, "Your current plan is no longer active. Please renew to avoid service interruptions.");
                    }
                    else if ((findUser === null || findUser === void 0 ? void 0 : findUser.status) !== "ACTIVE") {
                        return _super.sendError.call(this, res, "Your account is not active. Please contact support or activate your account to continue.");
                    }
                    // if (findUser.status == 'INACTIVE') {
                    //   const sevenDaysAgo = moment().subtract(7, 'days').toDate();
                    //   const expiredCompany = await Company.findOne({
                    //     where: {
                    //       plan_expiration_date: { [Op.lt]: sevenDaysAgo },
                    //       uuid: findUser.company_uuid,
                    //       plan_status: 'EXPIRED'
                    //   });
                    //   if (expiredCompany) {
                    //     return super.sendError(res, 'Company account is deactivated');
                    //   }
                    // }
                    const findRole = yield Role_1.default.findOne({
                        where: {
                            name: findUser.role,
                        },
                        attributes: ["permission"],
                    });
                    let domain = ((_a = findCompany === null || findCompany === void 0 ? void 0 : findCompany.db_name) !== null && _a !== void 0 ? _a : "").replace("mcm_", "") +
                        ".mycountrymobile.com";
                    let sip_credentials = (0, stunHelper_1.createCredentials)((_b = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _b !== void 0 ? _b : 0);
                    sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (_c = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _c !== void 0 ? _c : "", password: (_d = findUser === null || findUser === void 0 ? void 0 : findUser.password) !== null && _d !== void 0 ? _d : "", domain, caller_id: findUser === null || findUser === void 0 ? void 0 : findUser.caller_id });
                    let planInfo = yield Plan_1.default.findOne({
                        where: {
                            uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_uuid,
                        },
                        attributes: ["cost", "uuid"],
                    });
                    let plan_start_date = (0, utils_1.formatDate)();
                    let plan_expiration_date = (0, utils_1.addDays)(plan_start_date, (findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration) === 12
                        ? 360
                        : ((_e = findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration) !== null && _e !== void 0 ? _e : 1) * 30);
                    // Below code need to be removed
                    const plan_label = AuthController.getPlanLabel(Number(findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration));
                    let plan_cost;
                    for (let cost of planInfo === null || planInfo === void 0 ? void 0 : planInfo.cost) {
                        if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                            plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                        }
                    }
                    // const planDays = findCompany?.plan_duration === 12 ? 360 : findCompany?.plan_duration * 30;
                    // const remainingDays = moment(plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
                    let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(plan_expiration_date, findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration);
                    const payableCost = yield CommonHelper_1.default.calculateDeductCost(plan_cost, planDays, remainingDays);
                    let total_cost = payableCost * ((_f = findCompany === null || findCompany === void 0 ? void 0 : findCompany.licenses) !== null && _f !== void 0 ? _f : 1);
                    let responsePayload = {
                        auth: Object.assign(Object.assign({}, findUser === null || findUser === void 0 ? void 0 : findUser.dataValues), { company_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.uuid, plan_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_uuid, company_name: findCompany === null || findCompany === void 0 ? void 0 : findCompany.name, email_verified: findCompany === null || findCompany === void 0 ? void 0 : findCompany.email_verified, payment_verified: findCompany === null || findCompany === void 0 ? void 0 : findCompany.payment_verified, free_did: findCompany === null || findCompany === void 0 ? void 0 : findCompany.free_did, plan_duration: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration, licenses: findCompany === null || findCompany === void 0 ? void 0 : findCompany.licenses, total_cost, rbac: (_g = findRole === null || findRole === void 0 ? void 0 : findRole.permission) !== null && _g !== void 0 ? _g : {} }),
                        sip_credentials,
                    };
                    // const checkOtpRecord = await Otp.findOne({
                    //   where: {
                    //     otp_receiver: email,
                    //     verified: 1
                    //   },
                    //   limit: 1,
                    //   order: [['id', 'DESC']]
                    // });
                    // await Otp.destroy({ where: { otp_receiver: email } }); //yet to apply
                    // if (checkOtpRecord) {
                    responsePayload.token = (0, authHelper_1.generateToken)({
                        uuid: findUser.uuid,
                    });
                    const clientIp = yield CommonHelper_1.default.getClientIp(req);
                    const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(device_type !== null && device_type !== void 0 ? device_type : "").trim().toUpperCase())
                        ? String(device_type !== null && device_type !== void 0 ? device_type : "").trim().toUpperCase()
                        : "W");
                    // Save device security details
                    yield DeviceSecurityModel_1.default.create({
                        company_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.company_uuid,
                        user_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.uuid,
                        extension: findUser === null || findUser === void 0 ? void 0 : findUser.extension,
                        ip_address: clientIp,
                        user_agent: userAgent,
                        version: version,
                        token: yield CommonHelper_1.default.encrypt(responsePayload.token),
                        device_id: device_id,
                        device_token: device_token,
                        device_type: normalizedDeviceType,
                        device_token_voip: device_token_voip,
                    });
                    const activeSessions = yield DeviceSecurityModel_1.default.findAll({
                        where: {
                            user_uuid: findUser === null || findUser === void 0 ? void 0 : findUser.uuid,
                        },
                        attributes: ["uuid"],
                        order: [["created_at", "DESC"]],
                    });
                    if (activeSessions.length > MAX_CONCURRENT_LOGINS) {
                        const staleSessionUuids = activeSessions.slice(MAX_CONCURRENT_LOGINS).map((session) => { var _a; return String((_a = session === null || session === void 0 ? void 0 : session.uuid) !== null && _a !== void 0 ? _a : "").trim(); }).filter(Boolean);
                        if (staleSessionUuids.length > 0) {
                            yield DeviceSecurityModel_1.default.destroy({
                                where: {
                                    uuid: {
                                        [sequelize_1.Op.in]: staleSessionUuids,
                                    }
                                }
                            });
                        }
                    }
                    // }
                    return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, responsePayload);
                }
                return _super.sendError.call(this, res, authResponse_1.default.INCORRECT_PASSWORD);
            }
            return _super.sendLoginError.call(this, res, `The email ${email} was not found`);
        });
    }
    logout(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { type, user_uuid } = req.body;
                const request = req;
                const authUser = request === null || request === void 0 ? void 0 : request.auth;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* WHOSE SESSIONS ARE ENDED: the caller's own. The person was
                   taken from the body's `user_uuid`, so anybody signed in
                   could end every session of anybody at all, in any company,
                   by naming them. A body that names somebody else is refused
                   and nothing is ended (helpers/exposure: signOutTarget).
                   Ending another person's sessions is an administrator's act
                   with its own route, POST /api/person/sign-out/:uuid. */
                const signOut = require("../helpers/exposure").signOutTarget(authUser, req.body);
                if (!signOut.ok) {
                    return res.status(signOut.status).json({ success: false, message: signOut.message });
                }
                const normalizedUserUuid = signOut.userUuid;
                let payload = Object.assign(Object.assign({}, req.body), { user_uuid: normalizedUserUuid });
                if (type === "except_himself") {
                    const currentToken = String((_b = authUser === null || authUser === void 0 ? void 0 : authUser.token) !== null && _b !== void 0 ? _b : "").trim() || String((_d = (_c = req.headers.authorization) === null || _c === void 0 ? void 0 : _c.split(" ")[1]) !== null && _d !== void 0 ? _d : "").trim();
                    let deviceSecurities = [];
                    if (currentToken && normalizedUserUuid) {
                        const encryptedCurrentToken = yield CommonHelper_1.default.encrypt(currentToken);
                        const otherSessions = yield DeviceSecurityModel_1.default.findAll({
                            attributes: ["uuid"],
                            where: {
                                user_uuid: normalizedUserUuid,
                                token: { [sequelize_1.Op.notIn]: [currentToken, encryptedCurrentToken] },
                            },
                            raw: true,
                        });
                        deviceSecurities = otherSessions.map((session) => { var _a; return String((_a = session === null || session === void 0 ? void 0 : session.uuid) !== null && _a !== void 0 ? _a : "").trim(); }).filter(Boolean);
                    }
                    payload = Object.assign(Object.assign({}, payload), { device_securities: deviceSecurities });
                }
                const response = yield AuthController.logOutUser(payload);
                return (0, responseHelper_1.sendSuccess)(res, response === null || response === void 0 ? void 0 : response.message);
            }
            catch (error) {
                return _super.sendError.call(this, res, error);
            }
        });
    }
    signup(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            calculateExpirationDate: { get: () => super.calculateExpirationDate },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            const { error, value } = UserValidator_1.signupUser.validate(req.body);
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message);
            }
            const organizations = yield this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return _super.sendError.call(this, res, "Website settings not found.");
            }
            const normalizedWebsiteUuid = String((_a = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _a !== void 0 ? _a : "").trim();
            // Fold the email once, here, so the duplicate check, the stored row and the
            // credentials mail all use the same spelling (case-insensitive, trimmed).
            value.email = String((_b = value.email) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
            const existsLookup = {
                where: {
                    [sequelize_1.Op.or]: [
                        {
                            email: value.email,
                        }, // Check for the provided email
                        {
                            phone: CommonHelper_1.default.sanitizePhoneNumber(value.phone),
                        }, // Check for the provided phone
                    ],
                },
            };
            if (normalizedWebsiteUuid) {
                existsLookup.include = [
                    {
                        model: Company_1.default,
                        as: "company",
                        attributes: ["uuid", "website_uuid"],
                        where: {
                            website_uuid: normalizedWebsiteUuid,
                        },
                        required: true,
                    },
                ];
            }
            const exists = yield User_1.default.findOne(existsLookup);
            if (!exists) {
                const companyWhere = {
                    name: value.company_name,
                };
                if (normalizedWebsiteUuid) {
                    companyWhere.website_uuid = normalizedWebsiteUuid;
                }
                const companyExistsCount = yield Company_1.default.count({
                    where: companyWhere,
                });
                if (companyExistsCount > 0) {
                    return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
                }
                // signup-sso-proof-104-131: a Google or SSO proof of THIS email stands in for the code.
                const _signupEmail = (value && value.email) || (req.body && req.body.email) || "";
                const _ssoOtpOk = (yield googleSsoVerifiedForEmail((req.headers && req.headers["x-google-credential"]) || "", _signupEmail)) || ssoSignupTokenValid((req.headers && req.headers["x-sso-credential"]) || "", _signupEmail);
                const signupOtpBlock = _ssoOtpOk ? null : yield validateSignupOtpVerification(req, value);
                if (signupOtpBlock) {
                    return sendAuthSecurityBlockResponse(res, signupOtpBlock);
                }
                let { plan_uuid, licenses, plan_duration, first_name, last_name, phone, email, company_name, company_address, company_city, company_state, company_country, company_postal_code, timezone, tax_calculation_id, payment, } = value;
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(null, organizations === null || organizations === void 0 ? void 0 : organizations.uuid);
                const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                let _createUser, _createCompany, _createSite, db_name;
                let planInfo = yield Plan_1.default.findOne({
                    where: {
                        uuid: plan_uuid,
                    },
                    attributes: [
                        "uuid",
                        "free_calls",
                        "call_countries",
                        "sms_countries",
                        "fax_countries",
                        "did_countries",
                        "credits",
                        "features",
                        "ai_message_free_reply",
                        "ai_call_free_minutes",
                        "licenses",
                    ],
                });
                let plan_start_date = (0, utils_1.formatDate)();
                const plan_expiration_date = _super.calculateExpirationDate.call(this, plan_duration);
                // Seats never above the plan ceiling (the client clamps; the server decides).
                if (planInfo && Number(planInfo.licenses) > 0 && Number(licenses) > Number(planInfo.licenses)) {
                    return _super.sendError.call(this, res, `This plan holds up to ${planInfo.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
                }
                // Calculate Prorated cost
                const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, "SIGNUP");
                let actual_cost = yield CommonHelper_1.default.getPlanCost(plan_cost_obj);
                // Calculate tax
                tax_calculation_id = String(tax_calculation_id);
                let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(tax_calculation_id, actual_cost, licenses, null, false, organizations === null || organizations === void 0 ? void 0 : organizations.uuid);
                /****
                 *
                 * CREATE CUSTOMER
                 */
                let password = (0, authHelper_1.generatePassword)();
                while (yield CommonHelper_1.default.isBreachedPassword(password)) {
                    password = (0, authHelper_1.generatePassword)();
                }
                const salt = yield (0, bcryptjs_1.genSalt)(10);
                let hashedPassword = yield (0, bcryptjs_1.hash)(!password ? "Country@123" : password, salt);
                let customerTxn = yield database_1.sequelize.transaction();
                let extension = process.env.DEFAULT_EXTENSION;
                let name = "";
                const siteTimezone = String(timezone !== null && timezone !== void 0 ? timezone : "").trim();
                try {
                    const newDate = `${Date.now().toString()}`;
                    name = `${first_name} ${last_name}`;
                    db_name = `mcm_${newDate}`;
                    _createCompany = yield Company_1.default.create(Object.assign(Object.assign({ db_name, name: company_name, address: company_address, city: company_city, state: company_state, country: company_country, postal_code: company_postal_code, plan_start_date,
                        plan_expiration_date,
                        plan_duration, call_duration: planInfo === null || planInfo === void 0 ? void 0 : planInfo.free_calls }, CommonHelper_1.default.getPlanAiFreeMinutes(planInfo, plan_duration)), { allow_country: planInfo === null || planInfo === void 0 ? void 0 : planInfo.call_countries, allow_sms_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.sms_countries, allow_fax_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.fax_countries, allow_did_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.did_countries, credits: planInfo === null || planInfo === void 0 ? void 0 : planInfo.credits, purchase_plan_detail: plan_cost_obj, plan_features: planInfo === null || planInfo === void 0 ? void 0 : planInfo.features, email_verified: true, plan_uuid,
                        licenses, website_uuid: organizations === null || organizations === void 0 ? void 0 : organizations.uuid }), {
                        returning: true,
                        transaction: customerTxn,
                    });
                    _createSite = yield Site_1.default.create({
                        company_uuid: _createCompany.uuid,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        timezone: siteTimezone || null,
                        is_default: true,
                    }, {
                        returning: true,
                        transaction: customerTxn,
                    });
                    const getRole = yield Role_1.default.findOne({
                        where: {
                            name: "ADMIN",
                        },
                        attributes: ["uuid"],
                    });
                    _createUser = yield User_1.default.create({
                        first_name,
                        role: "ADMIN",
                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,
                        last_name,
                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: "ACTIVE",
                        created_by: IUser_1.CreatedByEnum2.COMPANY,
                        password: hashedPassword,
                    }, {
                        returning: true,
                        transaction: customerTxn,
                    });
                    yield customerTxn.commit();
                    /* The company's own database used to be created only as a side
                       effect of buying a number (DidController), so a sign-up that
                       stopped before that step was left unusable. Build it now, off
                       the request, and let the sign-up status endpoint report it. */
                    const provisionCompanyUuid = String((_createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) || "");
                    setImmediate(() => {
                        AuthController.databaseHandle(provisionCompanyUuid).catch((provisionError) => console.error("[signup] workspace provisioning failed:", (provisionError === null || provisionError === void 0 ? void 0 : provisionError.message) || provisionError));
                    });
                }
                catch (error) {
                    yield customerTxn.rollback();
                    if (error instanceof sequelize_1.UniqueConstraintError) {
                        const uniqueField = (_d = (_c = error === null || error === void 0 ? void 0 : error.errors) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.path;
                        if (uniqueField === "email") {
                            return _super.sendError.call(this, res, authResponse_1.default.EMAIL_NOT_UNIQUE);
                        }
                        if (uniqueField === "phone") {
                            return _super.sendError.call(this, res, authResponse_1.default.PHONE_NOT_UNIQUE);
                        }
                    }
                    return _super.sendError.call(this, res, error);
                }
                let responsePayload = {
                    auth: {
                        plan_uuid,
                        first_name,
                        last_name,
                        phone,
                        email,
                        company_name,
                        uuid: _createUser.uuid,
                        company_uuid: _createCompany.uuid,
                    },
                    /* Two-hour sign-up token, not the 30-day session (SignupTokenAuth). */
                    token: (0, authHelper_1.generateSignupToken)(_createUser.uuid),
                    requires_action: false,
                    payment_intent: null,
                };
                /* A plan with no monthly fee is signed up without a card: there is
                   nothing to charge, so the company is switched on here. A paid
                   plan without a card stays off until a payment arrives, as before. */
                if (!payment && Number((_e = plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price) !== null && _e !== void 0 ? _e : 0) === 0) {
                    yield Company_1.default.update({ plan_status: "ACTIVE", payment_status: 1 }, { where: { uuid: _createCompany.uuid } });
                    yield CompanyLicense_1.default.create({
                        user_uuid: _createUser.uuid,
                        company_uuid: _createCompany.uuid,
                    });
                }
                if (payment) {
                    let stripeUser = yield (0, stripeHelper_1.createCustomer)(email, `${first_name} ${last_name}`, {}, _createCompany.uuid);
                    if (!stripeUser.success) {
                        return _super.sendError.call(this, res, (_f = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.message) !== null && _f !== void 0 ? _f : "Unable to create Stripe customer. Please try again later.");
                    }
                    let customer = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.data;
                    yield Company_1.default.update({
                        stripe_token: customer === null || customer === void 0 ? void 0 : customer.id,
                    }, {
                        where: {
                            uuid: _createCompany.uuid,
                        },
                    });
                    let userCard = yield (0, stripeHelper_1.saveCard)(customer === null || customer === void 0 ? void 0 : customer.id, payment.payment_method_id, true, _createCompany.uuid);
                    let paymentMethodDetail = yield stripe.paymentMethods.retrieve(payment.payment_method_id);
                    if (userCard.success) {
                        let savedCard = userCard === null || userCard === void 0 ? void 0 : userCard.data;
                        let paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(total_cost * 100, "usd", customer.id, savedCard.id, {
                            purpose: "plan_purchase",
                            user_id: _createUser === null || _createUser === void 0 ? void 0 : _createUser.uuid,
                            company_id: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                            company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                            plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                            plan_duration: plan_duration,
                            licenses: licenses,
                            actual_cost: actual_cost,
                            plan_cost_obj: JSON.stringify(plan_cost_obj),
                            plan_original_price: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price,
                            totalAmount: total_cost,
                            tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                            tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                            tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                            tax_detail: JSON.stringify(taxResponse),
                            ip_address: yield CommonHelper_1.default.getClientIp(req),
                            user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                            triggered_by: "signup",
                            notification_message: `Hi ${_createUser === null || _createUser === void 0 ? void 0 : _createUser.first_name}, welcome to UCAAS! Your signup was successful.`,
                        }, _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid);
                        if (paymentRequest.success) {
                            let paymentResponse = paymentRequest.data;
                            if (paymentResponse.status === "requires_action") {
                                responsePayload.requires_action = true;
                                responsePayload.payment_intent =
                                    paymentResponse.client_secret;
                                responsePayload.payment_verified = false;
                            }
                            else if (paymentResponse.status === "succeeded") {
                                responsePayload.requires_action = false;
                                responsePayload.payment_intent =
                                    paymentResponse.client_secret;
                                responsePayload.payment_verified = true;
                                responsePayload.redirectPage = true;
                            }
                        }
                        else if (paymentRequest.success == false) {
                            yield Billing_1.default.create({
                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                user_uuid: _createUser === null || _createUser === void 0 ? void 0 : _createUser.uuid,
                                company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                                plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                                type: "Plan Payment",
                                mode: "Credit Card",
                                desc: "Plan purchased",
                                amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price,
                                total_amount: total_cost,
                                payment_method_id: payment === null || payment === void 0 ? void 0 : payment.payment_method_id,
                                paid_date: new Date((0, moment_1.default)().format("YYYY-MM-DD")),
                                last_four_digit: (_g = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _g === void 0 ? void 0 : _g.last4,
                                brand: (_h = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _h === void 0 ? void 0 : _h.brand,
                                status: "Failed",
                                total_license: licenses,
                                purchase_detail: plan_cost_obj,
                                balance: 0,
                                ip_address: yield CommonHelper_1.default.getClientIp(req),
                                user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                                promo_discount: 0,
                                refund_amount: 0,
                                tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                                tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                                tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                                tax_detail: taxResponse,
                                response_text: userCard === null || userCard === void 0 ? void 0 : userCard.message,
                            });
                            // return super.sendError(res, String(paymentRequest?.message));
                        }
                    }
                    else {
                        yield Billing_1.default.create({
                            bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                            user_uuid: _createUser === null || _createUser === void 0 ? void 0 : _createUser.uuid,
                            company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                            plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                            type: "Plan Payment",
                            mode: "Credit Card",
                            desc: "Plan purchased",
                            amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price,
                            total_amount: total_cost,
                            payment_method_id: payment === null || payment === void 0 ? void 0 : payment.payment_method_id,
                            paid_date: new Date((0, moment_1.default)().format("YYYY-MM-DD")),
                            last_four_digit: (_j = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _j === void 0 ? void 0 : _j.last4,
                            brand: (_k = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _k === void 0 ? void 0 : _k.brand,
                            status: "Failed",
                            total_license: licenses,
                            purchase_detail: plan_cost_obj,
                            balance: 0,
                            ip_address: yield CommonHelper_1.default.getClientIp(req),
                            user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                            promo_discount: 0,
                            refund_amount: 0,
                            tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                            tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                            tax_detail: taxResponse,
                            response_text: userCard === null || userCard === void 0 ? void 0 : userCard.message,
                        });
                        responsePayload.stripe_message =
                            "Unfortunately, your card was not accepted. Please try again or use a different card";
                    }
                }
                // await BaseController.sendUserEmail({
                //   email: email,
                //   subject: "Login Credentials",
                //   html: `
                //         <div
                //           style="font-family: Arial, sans-serif; background-color: #f9f9f9; padding: 20px; border-radius: 8px; max-width: 500px; margin: auto; color: #333;">
                //           <h2 style="color: #4a90e2;">Welcome, ${first_name}</h2>
                //           <p>We’re excited to have you on board. Below are your login credentials:</p>
                //           <div
                //               style="background-color: #fff; padding: 15px 20px; border: 1px solid #ddd; border-radius: 6px; margin: 20px 0;">
                //               <p style="margin: 0;"><strong>Username:</strong> ${email}</p>
                //               <p style="margin: 0;"><strong>Password:</strong> ${password}</p>
                //           </div>
                //           <p>Please make sure to keep this information secure. You can log in using the credentials above.</p>
                //           <p style="margin-top: 30px;">Best regards,<br><strong>The ucaaS Team</strong></p>
                //       </div>`
                // });
                const getWebsiteUrl = yield CommonHelper_1.default.getWebsiteUrl(_createCompany.uuid);
                let notificationPayloadData = {
                    type: "signup",
                    email_notification: {
                        subject: "Login Credentials",
                        body: "SIGNUP_LOGIN_CREDENTIALS_NOTIFICATION",
                        template: true,
                        data: {
                            first_name: _createUser === null || _createUser === void 0 ? void 0 : _createUser.first_name,
                            password: password,
                            email: email,
                            login_url: `${getWebsiteUrl}`,
                            year: new Date().getFullYear(),
                        },
                    },
                    socket_notification: null,
                    // socket_notification: {
                    //   data: {
                    //     // domain: getUser?.domain,
                    //     // extension: getUser?.extension,
                    //     // type: 'account_invitation',
                    //     // from: 'INTERNAL',
                    //     // didNumber: getUser?.caller_id,
                    //     // time: new Date(),
                    //     // description: `You have account invitation from Nextere: ${verificationLink}`
                    //   }
                    // },
                    sms_notification: null,
                    // sms_notification: {
                    //   data: {
                    //     body: `Test signup notification`
                    //   }
                    // }
                };
                //await SmsController.sendNotification(notificationPayloadData, _createUser.email, res);
                // Fire background job
                SmsController_1.SmsController.sendNotification(notificationPayloadData, _createUser.email, null, req, (_l = _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) !== null && _l !== void 0 ? _l : null).catch((err) => {
                    console.error("Background notification failed:", err);
                });
                return _super.sendSuccess.call(this, res, userResponse_1.default.INSERT, responsePayload);
            }
            else {
                yield ingestSignupDuplicateAttempt(req, value, exists);
                return _super.sendError.call(this, res, value.email === exists.email
                    ? authResponse_1.default.EMAIL_NOT_UNIQUE
                    : authResponse_1.default.PHONE_NOT_UNIQUE);
            }
        });
    }
    signupOnTrial(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            const { error, value } = UserValidator_1.signupUser.validate(req.body);
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message);
            }
            const organizations = yield this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return _super.sendError.call(this, res, "Website settings not found.");
            }
            const normalizedWebsiteUuid = String((_a = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _a !== void 0 ? _a : "").trim();
            // Fold the email once, here, so the duplicate check, the stored row and the
            // credentials mail all use the same spelling (case-insensitive, trimmed).
            value.email = String((_b = value.email) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
            const existsLookup = {
                where: {
                    [sequelize_1.Op.or]: [
                        {
                            email: value.email,
                        }, // Check for the provided email
                        {
                            phone: CommonHelper_1.default.sanitizePhoneNumber(value.phone),
                        }, // Check for the provided phone
                    ],
                },
            };
            if (normalizedWebsiteUuid) {
                existsLookup.include = [
                    {
                        model: Company_1.default,
                        as: "company",
                        attributes: ["uuid", "website_uuid"],
                        where: {
                            website_uuid: normalizedWebsiteUuid,
                        },
                        required: true,
                    },
                ];
            }
            const exists = yield User_1.default.findOne(existsLookup);
            if (!exists) {
                const companyWhere = {
                    name: value.company_name,
                };
                if (normalizedWebsiteUuid) {
                    companyWhere.website_uuid = normalizedWebsiteUuid;
                }
                const companyExistsCount = yield Company_1.default.count({
                    where: companyWhere,
                });
                if (companyExistsCount > 0) {
                    return _super.sendError.call(this, res, authResponse_1.default.COMPANY_NOT_UNIQUE);
                }
                // signup-sso-proof-104-131: a Google or SSO proof of THIS email stands in for the code.
                const _signupEmail = (value && value.email) || (req.body && req.body.email) || "";
                const _ssoOtpOk = (yield googleSsoVerifiedForEmail((req.headers && req.headers["x-google-credential"]) || "", _signupEmail)) || ssoSignupTokenValid((req.headers && req.headers["x-sso-credential"]) || "", _signupEmail);
                const signupOtpBlock = _ssoOtpOk ? null : yield validateSignupOtpVerification(req, value);
                if (signupOtpBlock) {
                    return sendAuthSecurityBlockResponse(res, signupOtpBlock);
                }
                const { plan_uuid, licenses, plan_duration, first_name, last_name, phone, email, company_name, company_address, company_city, company_state, company_country, company_postal_code, timezone, payment, } = value;
                let _createUser, _createCompany, _createSite, db_name, domain;
                let planInfo = yield Plan_1.default.findOne({
                    where: {
                        uuid: plan_uuid,
                    },
                });
                /* A trial is only for a plan that offers one. Until 11 Sep 2026 any
                   plan could be started "on trial": a plan with trial_period 0 got a
                   trial that expired the same day, and a plan with no value got 14
                   days. The rule is the pricing page's own - a trial link is shown
                   only when trial_period > 0 - and the expiry uses that number. */
                if (!planInfo) {
                    return _super.sendError.call(this, res, "Plan not found.", null, 404);
                }
                const trialDays = Number((_c = planInfo.trial_period) !== null && _c !== void 0 ? _c : 0);
                if (!Number.isFinite(trialDays) || trialDays <= 0) {
                    return _super.sendError.call(this, res, "This plan does not offer a free trial.", { code: "PLAN_HAS_NO_TRIAL" }, 422);
                }
                let plan_start_date = (0, utils_1.formatDate)();
                let plan_expiration_date = (0, utils_1.addDays)(plan_start_date, trialDays);
                const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, "SIGNUP");
                if (payment && !payment.payment_method_id) {
                    return _super.sendError.call(this, res, userResponse_1.default.METHOD_REQUIRED);
                }
                /* The admin's per-plan rule: a trial needs a card on file unless it
                   was switched off for this plan (plans.trial_requires_card = 'N'). */
                if (planInfo.trial_requires_card !== "N" && !(payment && payment.payment_method_id)) {
                    return _super.sendError.call(this, res, "This trial needs a card on file. Nothing is charged until the trial ends.", { code: "TRIAL_NEEDS_CARD" }, 422);
                }
                // Seats never above the plan ceiling (the client clamps; the server decides).
                if (planInfo && Number(planInfo.licenses) > 0 && Number(licenses) > Number(planInfo.licenses)) {
                    return _super.sendError.call(this, res, `This plan holds up to ${planInfo.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
                }
                /****
                 * CREATE CUSTOMER
                 */
                let password = (0, authHelper_1.generatePassword)();
                while (yield CommonHelper_1.default.isBreachedPassword(password)) {
                    password = (0, authHelper_1.generatePassword)();
                }
                const salt = yield (0, bcryptjs_1.genSalt)(10);
                let hashedPassword = yield (0, bcryptjs_1.hash)(!password ? "Country@123" : password, salt);
                let customerTxn = yield database_1.sequelize.transaction();
                let extension = process.env.DEFAULT_EXTENSION;
                let name = "";
                const siteTimezone = String(timezone !== null && timezone !== void 0 ? timezone : "").trim();
                try {
                    const newDate = `${Date.now().toString()}`;
                    name = `${first_name} ${last_name}`;
                    db_name = `mcm_${newDate}`;
                    domain = `${newDate
                        .concat((_d = process.env.DOMAIN_SUFFIX) !== null && _d !== void 0 ? _d : "")
                        .replace("@", ".")}`;
                    _createCompany = yield Company_1.default.create(Object.assign(Object.assign({ db_name, name: company_name, address: company_address, city: company_city, state: company_state, country: company_country, plan_start_date,
                        plan_expiration_date, postal_code: company_postal_code, call_duration: planInfo === null || planInfo === void 0 ? void 0 : planInfo.free_calls }, CommonHelper_1.default.getPlanAiFreeMinutes(planInfo, plan_duration)), { allow_sms_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.sms_countries, allow_fax_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.fax_countries, allow_did_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.did_countries, credits: planInfo === null || planInfo === void 0 ? void 0 : planInfo.credits, plan_features: planInfo === null || planInfo === void 0 ? void 0 : planInfo.features, plan_duration, purchase_plan_detail: plan_cost_obj, plan_uuid,
                        licenses, is_trial: "Y", email_verified: true, website_uuid: organizations === null || organizations === void 0 ? void 0 : organizations.uuid }), {
                        returning: true,
                        transaction: customerTxn,
                    });
                    _createSite = yield Site_1.default.create({
                        company_uuid: _createCompany.uuid,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        timezone: siteTimezone || null,
                        is_default: true,
                    }, {
                        returning: true,
                        transaction: customerTxn,
                    });
                    const getRole = yield Role_1.default.findOne({
                        where: {
                            name: "ADMIN",
                        },
                        attributes: ["uuid"],
                    });
                    _createUser = yield User_1.default.create({
                        first_name,
                        role: "ADMIN",
                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,
                        last_name,
                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: "ACTIVE",
                        created_by: IUser_1.CreatedByEnum2.COMPANY,
                        password: hashedPassword,
                    }, {
                        returning: true,
                        transaction: customerTxn,
                    });
                    yield customerTxn.commit();
                    /* The company's own database used to be created only as a side
                       effect of buying a number (DidController), so a sign-up that
                       stopped before that step was left unusable. Build it now, off
                       the request, and let the sign-up status endpoint report it. */
                    const provisionCompanyUuid = String((_createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) || "");
                    setImmediate(() => {
                        AuthController.databaseHandle(provisionCompanyUuid).catch((provisionError) => console.error("[signup] workspace provisioning failed:", (provisionError === null || provisionError === void 0 ? void 0 : provisionError.message) || provisionError));
                    });
                }
                catch (error) {
                    yield customerTxn.rollback();
                    if (error instanceof sequelize_1.UniqueConstraintError) {
                        const uniqueField = (_f = (_e = error === null || error === void 0 ? void 0 : error.errors) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.path;
                        if (uniqueField === "email") {
                            return _super.sendError.call(this, res, authResponse_1.default.EMAIL_NOT_UNIQUE);
                        }
                        if (uniqueField === "phone") {
                            return _super.sendError.call(this, res, authResponse_1.default.PHONE_NOT_UNIQUE);
                        }
                    }
                    return _super.sendError.call(this, res, error);
                }
                /****
                 * CREATE PAYMENT REQUEST
                 */
                let responsePayload = {
                    auth: {
                        plan_uuid,
                        first_name,
                        last_name,
                        phone,
                        email,
                        company_name,
                        uuid: _createUser.uuid,
                        company_uuid: _createCompany.uuid,
                    },
                    /* Two-hour sign-up token, not the 30-day session (SignupTokenAuth). */
                    token: (0, authHelper_1.generateSignupToken)(_createUser.uuid),
                };
                if (payment && (payment === null || payment === void 0 ? void 0 : payment.payment_method_id)) {
                    let stripeUser = yield (0, stripeHelper_1.createCustomer)(email, `${first_name} ${last_name}`, {}, _createCompany.uuid);
                    if (!stripeUser.success) {
                        return _super.sendError.call(this, res, (_g = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.message) !== null && _g !== void 0 ? _g : "Unable to create Stripe customer. Please try again later.");
                    }
                    let customer = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.data;
                    let userCard = yield (0, stripeHelper_1.saveCard)(customer === null || customer === void 0 ? void 0 : customer.id, payment.payment_method_id, true, _createCompany.uuid);
                    let transaction = yield database_1.sequelize.transaction();
                    const stripeDetails = yield CommonHelper_1.default.getStripeDetails(_createCompany.uuid);
                    let stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                    const paymentMethodDetail = yield stripe.paymentMethods.retrieve(payment.payment_method_id);
                    if (userCard.success) {
                        // Adding card
                        // Get the payment method details
                        let cardDetail = yield stripe.paymentMethods.retrieve(payment.payment_method_id);
                        const cardId = yield CommonHelper_1.default.encrypt(cardDetail.id);
                        const expMonth = yield CommonHelper_1.default.encrypt((_h = cardDetail.card) === null || _h === void 0 ? void 0 : _h.exp_month);
                        const expYear = yield CommonHelper_1.default.encrypt((_j = cardDetail.card) === null || _j === void 0 ? void 0 : _j.exp_year);
                        let card = yield Card_1.default.findOne({
                            where: {
                                card_id: cardId,
                            },
                        });
                        if (!card) {
                            card = yield Card_1.default.create({
                                card_id: cardId,
                                user_uuid: _createUser.uuid,
                                company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                                last4: (_k = cardDetail.card) === null || _k === void 0 ? void 0 : _k.last4,
                                exp_month: expMonth,
                                exp_year: expYear,
                                brand: (_l = cardDetail.card) === null || _l === void 0 ? void 0 : _l.brand,
                                is_primary: 1,
                                payment_method_id: payment.payment_method_id,
                            });
                        }
                        yield Company_1.default.update({
                            payment_verified: true,
                        }, {
                            where: {
                                uuid: _createCompany.uuid,
                            },
                        });
                        let savedCard = userCard === null || userCard === void 0 ? void 0 : userCard.data;
                        if (savedCard) {
                            try {
                                yield Company_1.default.update({
                                    plan_start_date,
                                    plan_expiration_date,
                                    plan_status: "ACTIVE",
                                    is_trial: "Y",
                                    payment_status: 1,
                                    stripe_token: customer === null || customer === void 0 ? void 0 : customer.id,
                                }, {
                                    where: {
                                        uuid: _createCompany.uuid,
                                    },
                                });
                                // Adding company license
                                yield CompanyLicense_1.default.create({
                                    user_uuid: _createUser.uuid,
                                    company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                                });
                                yield Billing_1.default.create({
                                    bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                    user_uuid: _createUser.uuid,
                                    company_uuid: _createCompany.uuid,
                                    plan_uuid: plan_uuid,
                                    type: "Trial Plan",
                                    mode: "Credit Card",
                                    desc: "Trial plan purchased",
                                    amount: 0.0,
                                    total_amount: 0.0,
                                    payment_method_id: payment.payment_method_id,
                                    paid_date: new Date((0, moment_1.default)().format("YYYY-MM-DD")),
                                    last_four_digit: (_m = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _m === void 0 ? void 0 : _m.last4,
                                    brand: (_o = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _o === void 0 ? void 0 : _o.brand,
                                    status: "Completed",
                                    total_license: 1,
                                    purchase_detail: plan_cost_obj,
                                    ip_address: yield CommonHelper_1.default.getClientIp(req),
                                    user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                                    response_text: (_p = userCard === null || userCard === void 0 ? void 0 : userCard.message) !== null && _p !== void 0 ? _p : "Success",
                                });
                                yield transaction.commit();
                            }
                            catch (error) {
                                yield transaction.rollback();
                                return _super.sendError.call(this, res, error);
                            }
                        }
                    }
                    else {
                        yield Billing_1.default.create({
                            bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                            user_uuid: _createUser === null || _createUser === void 0 ? void 0 : _createUser.uuid,
                            company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                            plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                            type: "Plan Payment",
                            mode: "Credit Card",
                            desc: "Trial plan purchased",
                            amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price,
                            total_amount: 0.0,
                            payment_method_id: payment === null || payment === void 0 ? void 0 : payment.payment_method_id,
                            paid_date: new Date((0, moment_1.default)().format("YYYY-MM-DD")),
                            last_four_digit: (_q = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _q === void 0 ? void 0 : _q.last4,
                            brand: (_r = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _r === void 0 ? void 0 : _r.brand,
                            status: "Failed",
                            total_license: licenses,
                            purchase_detail: plan_cost_obj,
                            balance: 0,
                            ip_address: yield CommonHelper_1.default.getClientIp(req),
                            user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                            promo_discount: 0,
                            refund_amount: 0,
                            response_text: userCard === null || userCard === void 0 ? void 0 : userCard.message,
                        });
                        responsePayload.stripe_message =
                            "We were unable to add your card. Please check your card details or try again";
                    }
                }
                // await BaseController.sendUserEmail({
                //   email: email,
                //   subject: "Login Credentials",
                //   html: `
                //         <div style="font-family: Arial, sans-serif; background-color: #f9f9f9; padding: 20px; border-radius: 8px; max-width: 500px; margin: auto; color: #333;">
                //           <h2 style="color: #4a90e2;">Welcome, ${first_name}!</h2>
                //           <p>We’re excited to have you on board. Below are your login credentials:</p>
                //           <div style="background-color: #fff; padding: 15px 20px; border: 1px solid #ddd; border-radius: 6px; margin: 20px 0;">
                //             <p style="margin: 0;"><strong>Username:</strong> ${email}</p>
                //             <p style="margin: 0;"><strong>Password:</strong> ${password}</p>
                //           </div>
                //           <p>Please make sure to keep this information secure. You can log in using the credentials above.</p>
                //           <p style="margin-top: 30px;">Best regards,<br><strong>The ucaaS Team</strong></p>
                //         </div>`
                // });
                const getWebsiteUrl = yield CommonHelper_1.default.getWebsiteUrl(_createCompany.uuid);
                let notificationPayloadData = {
                    type: "signup",
                    email_notification: {
                        subject: "Login Credentials",
                        body: "SIGNUP_LOGIN_CREDENTIALS_NOTIFICATION",
                        template: true,
                        data: {
                            first_name: _createUser === null || _createUser === void 0 ? void 0 : _createUser.first_name,
                            password: password,
                            email: email,
                            login_url: `${getWebsiteUrl}`,
                        },
                    },
                    socket_notification: null,
                    // socket_notification: {
                    //   data: {
                    //     // domain: getUser?.domain,
                    //     // extension: getUser?.extension,
                    //     // type: 'account_invitation',
                    //     // from: 'INTERNAL',
                    //     // didNumber: getUser?.caller_id,
                    //     // time: new Date(),
                    //     // description: `You have account invitation from Nextere: ${verificationLink}`
                    //   }
                    // },
                    sms_notification: null,
                    // sms_notification: {
                    //   data: {
                    //     body: `Test signup notification`
                    //   }
                    // }
                };
                //await SmsController.sendNotification(notificationPayloadData, _createUser.email, res);
                SmsController_1.SmsController.sendNotification(notificationPayloadData, _createUser.email, null, req, (_s = _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) !== null && _s !== void 0 ? _s : null).catch((err) => {
                    console.error("Background notification failed #signupOnTrial:", err);
                });
                return (0, responseHelper_1.sendSuccess)(res, userResponse_1.default.INSERT, responsePayload);
            }
            else {
                yield ingestSignupDuplicateAttempt(req, value, exists);
                return _super.sendError.call(this, res, value.email === exists.email
                    ? authResponse_1.default.EMAIL_NOT_UNIQUE
                    : authResponse_1.default.PHONE_NOT_UNIQUE);
            }
        });
    }
    sendOtp(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const { email, device_id } = req.body;
            const OTP_EXPIRY_MS = 10 * 60 * 1000;
            const OTP_MAX_ATTEMPTS = 5;
            const OTP_COOLDOWN_MS = 10 * 60 * 1000;
            if (!email || !device_id) {
                return res.status(422).json({
                    success: false,
                    message: "Email and device_id are required.",
                });
            }
            const normalizedEmail = String(email).trim().toLowerCase();
            const normalizedDeviceId = String(device_id).trim();
            /* Trusted device: skip the second factor when this email and this device
               already completed an OTP recently. TRUSTED_DEVICE_DAYS controls how
               recently, defaulting to 30.
    
               This only relaxes the SECOND factor. The password was already checked
               by /login before anything reaches here, so a stolen device alone still
               cannot get in without it. The user must also have ticked remember me -
               we never make the decision for them.
    
               Any failure in here is swallowed on purpose: if the lookup breaks we
               fall through to sending a normal OTP, which is the safe direction.
    
               This ran in production for weeks as a hand-edit to the compiled dist
               and was never in source. Porting it so it survives the next build. */
            try {
                let rememberDevice = ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.remember_device) === true;
                /* Company > Security > "Require MFA". When the company requires it,
                   the 30-day device trust is refused for everyone but the people on
                   its exception list, so the emailed code is asked for every time.
                   A rule that cannot be read counts as required (see
                   mfaSecondFactorSkipAllowed): the safe direction is one more email. */
                if (rememberDevice) {
                    rememberDevice = yield mfaSkipAllowedForEmail(normalizedEmail);
                    if (!rememberDevice) {
                        /*MCM_LOG_REDACTION_V1*/ console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskEmail; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(normalizedEmail)} device=${normalizedDeviceId}`);
                    }
                }
                const trustDays = parseInt(String(process.env.TRUSTED_DEVICE_DAYS || "30"), 10) || 30;
                const [trustedRows] = yield Otp_1.default.sequelize.query("select created_at from otp where otp_receiver = ? and device_id = ? and verified = 1 and created_at >= (now() - interval ? day) order by created_at desc limit 1", { replacements: [normalizedEmail, normalizedDeviceId, trustDays] });
                if (rememberDevice && trustedRows && trustedRows.length > 0) {
                    /*MCM_LOG_REDACTION_V1*/ console.warn(`[TRUSTED_DEVICE] otp skipped email=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskEmail; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(normalizedEmail)} device=${normalizedDeviceId} verified_at=${trustedRows[0].created_at} days=${trustDays}`);
                    /* skip_reason tells the sign-in page WHY no code is needed, so
                       its toast can say "recognised device" only when that is the
                       reason (the production opt-in answer carries "mfa_off"). */
                    return res.status(200).json({
                        success: true,
                        message: "Device already verified",
                        otp_required: false,
                        skip_reason: "trusted_device",
                        data: { otp_required: false, skip_reason: "trusted_device" },
                    });
                }
            }
            catch (trustErr) {
                console.error("[TRUSTED_DEVICE] check failed, falling back to OTP:", trustErr);
            }
            const organizations = yield this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return _super.sendError.call(this, res, "Website settings not found.");
            }
            const normalizedWebsiteUuid = String((_b = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _b !== void 0 ? _b : "").trim();
            const resolvedCompanyUuid = yield this.resolvePublicCompanyUuidByEmail(normalizedEmail, normalizedWebsiteUuid);
            if (!resolvedCompanyUuid) {
                return _super.sendError.call(this, res, "Email does not exist");
            }
            const securityUser = yield User_1.default.findOne({
                where: {
                    email: normalizedEmail,
                    company_uuid: resolvedCompanyUuid,
                },
                attributes: ["uuid", "company_uuid"],
                raw: true,
            });
            const clientIp = yield CommonHelper_1.default.getClientIp(req);
            const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
            const otpRequestContext = buildAuthAlertContext(clientIp, {
                email: normalizedEmail,
                device_id: normalizedDeviceId,
                channel: "login_send_otp",
            }, securityUser, scopeCountry);
            const otpRequestBlock = yield checkAuthActionBlock("otp_request_ip_velocity", otpRequestContext);
            if (otpRequestBlock) {
                return sendAuthSecurityBlockResponse(res, otpRequestBlock);
            }
            const loginBlock = yield checkAuthActionBlock("user_login_failure_velocity", otpRequestContext);
            if (loginBlock) {
                return sendAuthSecurityBlockResponse(res, loginBlock);
            }
            const otpRequestEvaluation = yield evaluateAuthAction("otp_request_ip_velocity", otpRequestContext);
            if (otpRequestEvaluation) {
                return sendAuthSecurityBlockResponse(res, otpRequestEvaluation);
            }
            const now = new Date();
            const activeBlockRecord = yield Otp_1.default.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    blocked_until: {
                        [sequelize_1.Op.gt]: now,
                    },
                },
                order: [["id", "DESC"]],
            });
            if (activeBlockRecord) {
                const remainingSeconds = Math.ceil((new Date(activeBlockRecord.blocked_until).getTime() - now.getTime()) / 1000);
                return res.status(429).json({
                    success: false,
                    message: "Too many OTP attempts. Please wait before requesting a new OTP.",
                    retry_after_seconds: remainingSeconds,
                });
            }
            const latestOtpRecord = yield Otp_1.default.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                },
                order: [["id", "DESC"]],
            });
            if (latestOtpRecord) {
                // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
                if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                    latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                    yield latestOtpRecord.save();
                }
                if (latestOtpRecord.blocked_until && new Date(latestOtpRecord.blocked_until) > now) {
                    const remainingSeconds = Math.ceil((new Date(latestOtpRecord.blocked_until).getTime() - now.getTime()) / 1000);
                    return res.status(429).json({
                        success: false,
                        message: "Too many OTP attempts. Please wait before requesting a new OTP.",
                        retry_after_seconds: remainingSeconds,
                    });
                }
            }
            // Generate a 6-digit OTP
            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const encryptedOtp = yield CommonHelper_1.default.encrypt(otp);
            const otpForDelivery = yield CommonHelper_1.default.decrypt(encryptedOtp);
            const expiryTime = new Date(Date.now() + OTP_EXPIRY_MS);
            if (latestOtpRecord) {
                latestOtpRecord.otp = encryptedOtp;
                latestOtpRecord.verified = 0;
                latestOtpRecord.expiry_time = expiryTime;
                latestOtpRecord.last_attempt_at = null;
                // Reset attempt state only after cooldown has elapsed.
                if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS &&
                    latestOtpRecord.blocked_until &&
                    new Date(latestOtpRecord.blocked_until) <= now) {
                    latestOtpRecord.login_attempt = 0;
                    latestOtpRecord.blocked_until = null;
                }
                yield latestOtpRecord.save();
            }
            else {
                yield Otp_1.default.create({
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    otp: encryptedOtp,
                    verified: 0,
                    login_attempt: 0,
                    expiry_time: expiryTime,
                    blocked_until: null,
                    last_attempt_at: null,
                });
            }
            try {
                let user = yield User_1.default.findOne({
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "site_uuid",
                        "role",
                        "role_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "caller_id",
                        "extension",
                        "notification_settings",
                        "settings",
                        "status",
                        "holiday_start_date",
                        "holiday_end_date",
                        "created_at",
                    ],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            required: false,
                            attributes: [
                                "uuid",
                                "company_uuid",
                                "user_uuid",
                                "extension",
                                "device_id",
                                "device_token",
                                "device_type",
                                "device_token_voip",
                                "created_at",
                            ],
                        },
                        {
                            model: Company_1.default,
                            as: "company",
                            required: false,
                            attributes: ["uuid", "website_uuid"],
                            include: [
                                {
                                    model: Organisation_1.default,
                                    as: "websiteSettings",
                                    required: false,
                                    attributes: [
                                        "uuid",
                                        "username",
                                        "password",
                                        "sender_email",
                                        "no_reply_email",
                                        "large_logo",
                                        "copyrights",
                                        "address",
                                        "regards",
                                    ],
                                },
                            ],
                        },
                    ],
                    where: {
                        email: normalizedEmail,
                        company_uuid: resolvedCompanyUuid,
                    },
                });
                let notificationPayloadData = {
                    type: "otp",
                    email_notification: {
                        subject: `Your OTP Code`,
                        body: "OTP_NOTIFICATION",
                        template: true,
                        data: {
                            otp: otpForDelivery,
                            name: `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`,
                            year: new Date().getFullYear(),
                            project_name: (_d = (_c = user === null || user === void 0 ? void 0 : user.company) === null || _c === void 0 ? void 0 : _c.websiteSettings) === null || _d === void 0 ? void 0 : _d.regards,
                            copyrights: (_f = (_e = user === null || user === void 0 ? void 0 : user.company) === null || _e === void 0 ? void 0 : _e.websiteSettings) === null || _f === void 0 ? void 0 : _f.copyrights,
                            address: (_h = (_g = user === null || user === void 0 ? void 0 : user.company) === null || _g === void 0 ? void 0 : _g.websiteSettings) === null || _h === void 0 ? void 0 : _h.address,
                        },
                    },
                    sms_notification: null,
                };
                SmsController_1.SmsController.sendNotification(notificationPayloadData, normalizedEmail, null, req, resolvedCompanyUuid).catch((err) => {
                    console.error("Background notification failed #sendOtp:", err);
                });
                return res.status(200).json({
                    success: true,
                    message: "OTP sent successfully",
                });
            }
            catch (error) {
                console.error("Error sending email:", error);
                return res.status(500).json({
                    success: false,
                    message: "Failed to send OTP",
                    error,
                });
            }
        });
    }
    sendOtpOnSignUp(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w;
            const { email, device_id, website_uuid, name } = req.body;
            const OTP_EXPIRY_MS = 10 * 60 * 1000;
            const OTP_MAX_ATTEMPTS = 5;
            const OTP_COOLDOWN_MS = 10 * 60 * 1000;
            if (!email || !device_id || !website_uuid) {
                return res.status(422).json({
                    success: false,
                    message: "Email, device_id, and website_uuid are required.",
                });
            }
            const normalizedEmail = String(email).trim().toLowerCase();
            const normalizedDeviceId = String(device_id).trim();
            const clientIp = yield CommonHelper_1.default.getClientIp(req);
            const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
            const otpRequestContext = buildAuthAlertContext(clientIp, {
                email: normalizedEmail,
                device_id: normalizedDeviceId,
                website_uuid,
                channel: "signup_send_otp",
            }, undefined, scopeCountry);
            const otpRequestBlock = yield checkAuthActionBlock("otp_request_ip_velocity", otpRequestContext);
            if (otpRequestBlock) {
                return sendAuthSecurityBlockResponse(res, otpRequestBlock);
            }
            const otpRequestEvaluation = yield evaluateAuthAction("otp_request_ip_velocity", otpRequestContext);
            if (otpRequestEvaluation) {
                return sendAuthSecurityBlockResponse(res, otpRequestEvaluation);
            }
            const now = new Date();
            const activeBlockRecord = yield Otp_1.default.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    blocked_until: {
                        [sequelize_1.Op.gt]: now,
                    },
                },
                order: [["id", "DESC"]],
            });
            if (activeBlockRecord) {
                const remainingSeconds = Math.ceil((new Date(activeBlockRecord.blocked_until).getTime() - now.getTime()) / 1000);
                return res.status(429).json({
                    success: false,
                    message: "Too many OTP attempts. Please wait before requesting a new OTP.",
                    retry_after_seconds: remainingSeconds,
                });
            }
            const latestOtpRecord = yield Otp_1.default.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                },
                order: [["id", "DESC"]],
            });
            if (latestOtpRecord) {
                // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
                if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                    latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                    yield latestOtpRecord.save();
                }
                if (latestOtpRecord.blocked_until && new Date(latestOtpRecord.blocked_until) > now) {
                    const remainingSeconds = Math.ceil((new Date(latestOtpRecord.blocked_until).getTime() - now.getTime()) / 1000);
                    return res.status(429).json({
                        success: false,
                        message: "Too many OTP attempts. Please wait before requesting a new OTP.",
                        retry_after_seconds: remainingSeconds,
                    });
                }
            }
            // Generate a 6-digit OTP
            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const encryptedOtp = yield CommonHelper_1.default.encrypt(otp);
            const otpForDelivery = yield CommonHelper_1.default.decrypt(encryptedOtp);
            const expiryTime = new Date(Date.now() + OTP_EXPIRY_MS);
            if (latestOtpRecord) {
                latestOtpRecord.otp = encryptedOtp;
                latestOtpRecord.verified = 0;
                latestOtpRecord.expiry_time = expiryTime;
                latestOtpRecord.last_attempt_at = null;
                // Reset attempt state only after cooldown has elapsed.
                if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS &&
                    latestOtpRecord.blocked_until &&
                    new Date(latestOtpRecord.blocked_until) <= now) {
                    latestOtpRecord.login_attempt = 0;
                    latestOtpRecord.blocked_until = null;
                }
                yield latestOtpRecord.save();
            }
            else {
                yield Otp_1.default.create({
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    otp: encryptedOtp,
                    verified: 0,
                    login_attempt: 0,
                    expiry_time: expiryTime,
                    blocked_until: null,
                    last_attempt_at: null,
                });
            }
            try {
                let websiteSettings = yield Organisation_1.default.findOne({
                    attributes: [
                        "uuid",
                        "domain",
                        "email_provider",
                        "sendgrid_api_key",
                        "username",
                        "password",
                        "sender_email",
                        "no_reply_email",
                        "large_logo",
                        "copyrights",
                        "address",
                        "regards",
                        "invoice_email",
                        "primary_color",
                        "secondary_color",
                        "facebook_link",
                        "facebook_logo",
                        "linkedin_link",
                        "linkedin_logo",
                        "twitter_link",
                        "twitter_logo",
                        "youtube_link",
                        "youtube_logo",
                        "app_store_link",
                        "app_store_logo",
                        "google_play_link",
                        "google_play_logo",
                    ],
                    where: {
                        uuid: website_uuid,
                    },
                });
                let notificationPayloadData = {
                    type: "otp",
                    email_notification: {
                        subject: `Your OTP Code`,
                        body: "SIGNUP_OTP_NOTIFICATION",
                        template: true,
                        data: {
                            otp: otpForDelivery,
                            name: String(name !== null && name !== void 0 ? name : "").trim(),
                            year: new Date().getFullYear(),
                        },
                    }
                };
                ////////////
                const notification_settings = {};
                notification_settings["otp"] = {
                    email: true,
                    socket: false,
                    sms: false,
                    push: false
                };
                const smtpDetails = websiteSettings
                    ? {
                        username: (_a = websiteSettings.username) !== null && _a !== void 0 ? _a : null,
                        password: (websiteSettings.password) ? yield CommonHelper_1.default.decrypt(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.password) : null,
                        sender_email: (_b = websiteSettings.sender_email) !== null && _b !== void 0 ? _b : null,
                        no_reply_email: (_c = websiteSettings.no_reply_email) !== null && _c !== void 0 ? _c : null,
                    }
                    : null;
                const sendgridDetails = websiteSettings
                    ? {
                        sendgrid_api_key: websiteSettings.sendgrid_api_key ? yield CommonHelper_1.default.decrypt(websiteSettings.sendgrid_api_key) : null,
                        sender_email: (_d = websiteSettings.sender_email) !== null && _d !== void 0 ? _d : null,
                        no_reply_email: (_e = websiteSettings.no_reply_email) !== null && _e !== void 0 ? _e : null,
                    }
                    : null;
                const emailProvider = (websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.email_provider) === "SMTP" ? "SMTP" : "SENDGRID";
                const largeLogo = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.large_logo;
                const defaultLogoUrl = largeLogo ? `${process.env.API_URL}/${largeLogo}` : "";
                const emailNotificationData = Object.assign(Object.assign({}, ((_g = (_f = notificationPayloadData === null || notificationPayloadData === void 0 ? void 0 : notificationPayloadData.email_notification) === null || _f === void 0 ? void 0 : _f.data) !== null && _g !== void 0 ? _g : {})), { logo_url: defaultLogoUrl || "", project_name: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.regards, copyrights: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.copyrights, address: websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.address, location: (_h = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.location) !== null && _h !== void 0 ? _h : "United States", invoice_email: (_j = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.invoice_email) !== null && _j !== void 0 ? _j : null, support_email: (_k = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.invoice_email) !== null && _k !== void 0 ? _k : null, primary_color: (_l = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.primary_color) !== null && _l !== void 0 ? _l : null, secondary_color: (_m = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.secondary_color) !== null && _m !== void 0 ? _m : null, facebook_link: (_o = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.facebook_link) !== null && _o !== void 0 ? _o : null, facebook_logo: SmsController_1.SmsController.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.facebook_logo), linkedin_link: (_p = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.linkedin_link) !== null && _p !== void 0 ? _p : null, linkedin_logo: SmsController_1.SmsController.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.linkedin_logo), twitter_link: (_q = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.twitter_link) !== null && _q !== void 0 ? _q : null, twitter_logo: SmsController_1.SmsController.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.twitter_logo), youtube_link: (_r = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.youtube_link) !== null && _r !== void 0 ? _r : null, youtube_logo: SmsController_1.SmsController.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.youtube_logo), app_store_link: (_s = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.app_store_link) !== null && _s !== void 0 ? _s : null, app_store_logo: SmsController_1.SmsController.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.app_store_logo), google_play_link: (_t = websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.google_play_link) !== null && _t !== void 0 ? _t : null, google_play_logo: SmsController_1.SmsController.buildOrganisationAssetUrl(websiteSettings === null || websiteSettings === void 0 ? void 0 : websiteSettings.google_play_logo) });
                const notificationPayload = {
                    type: notificationPayloadData.type,
                    email_notification: {
                        service_type: emailProvider,
                        data: {
                            to: email,
                            subject: (_u = notificationPayloadData === null || notificationPayloadData === void 0 ? void 0 : notificationPayloadData.email_notification) === null || _u === void 0 ? void 0 : _u.subject,
                            body: (_v = notificationPayloadData === null || notificationPayloadData === void 0 ? void 0 : notificationPayloadData.email_notification) === null || _v === void 0 ? void 0 : _v.body,
                            template: (_w = notificationPayloadData === null || notificationPayloadData === void 0 ? void 0 : notificationPayloadData.email_notification) === null || _w === void 0 ? void 0 : _w.template,
                            data: emailNotificationData,
                            template_folder: 'UCAAS',
                            smtp_details: smtpDetails,
                            sendgrid_details: sendgridDetails
                        },
                    },
                    socket_notification: {
                        service_type: 'SOCKET',
                        data: null
                    },
                    sms_notification: {
                        service_type: 'DIDWW',
                        data: {
                            to: null,
                            body: null
                        }
                    }
                };
                const finalNotificationPayload = { notification_payload: notificationPayload, notification_settings: notification_settings };
                NotificationApiService_1.NotificationApiService.callNotificationApi("notification/send", "POST", finalNotificationPayload);
                return res.status(200).json({
                    success: true,
                    message: "OTP sent successfully",
                });
            }
            catch (error) {
                console.error("Error sending email:", error);
                return res.status(500).json({
                    success: false,
                    message: "Failed to send OTP",
                    error,
                });
            }
        });
    }
    verifyOtpLegacy(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { otp, email, device_id } = req.body;
            const OTP_MAX_ATTEMPTS = 5;
            const OTP_COOLDOWN_MS = 10 * 60 * 1000;
            if (otp === undefined ||
                otp === null ||
                String(otp).trim() === "" ||
                !email ||
                !device_id) {
                return res.status(422).json({
                    success: false,
                    message: "OTP, email and device_id are required.",
                });
            }
            const normalizedEmail = String(email).trim().toLowerCase();
            const normalizedDeviceId = String(device_id).trim();
            const normalizedOtp = String(otp).trim();
            const isProduction = String(process.env.ENVIRONMENT || "").trim().toLowerCase() === "production";
            /* Master OTP (live since 1 Sep 2026 as a hand-edit to the running dist,
               ported to source 3 Sep 2026). In production the fixed code only works
               from an address listed in MASTER_OTP_ALLOWED_IPS ("*" allows any);
               outside production it works as before. A correct code from an address
               that is not listed is refused and logged. */
            /* 17 Sep 2026: the code and the addresses come from the admin portal
               (Security -> Master OTP) once saved there, otherwise from .env as
               before. `masterOtp` is now only a "configured" flag - the code
               itself is a bcrypt hash and is compared by the service. */
            const masterOtpSetting = yield MasterOtpSettingService_1.MasterOtpSettingService.resolve();
            const masterOtp = masterOtpSetting.configured ? "configured" : "";
            const masterOtpAllowedIps = masterOtpSetting.allowedIps;
            const masterOtpCodeMatches = yield masterOtpSetting.matches(normalizedOtp);
            let isMasterOtp = false;
            try {
                const clientIp = yield CommonHelper_1.default.getClientIp(req);
                const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
                const normalizedClientIp = String(clientIp || "").trim().replace(/^::ffff:/, "");
                const masterOtpSocketIp = String((_d = (_b = (_a = req === null || req === void 0 ? void 0 : req.socket) === null || _a === void 0 ? void 0 : _a.remoteAddress) !== null && _b !== void 0 ? _b : (_c = req === null || req === void 0 ? void 0 : req.connection) === null || _c === void 0 ? void 0 : _c.remoteAddress) !== null && _d !== void 0 ? _d : "").trim().replace(/^::ffff:/, "");
                const masterOtpSocketIsLocalProxy = masterOtpSocketIp === "127.0.0.1" || masterOtpSocketIp === "::1";
                /* Only trust the forwarded client IP when the request came from the local reverse proxy;
                   a direct hit to the internet-exposed app port presents the caller's own socket address
                   and a spoofable CF-Connecting-IP / X-Forwarded-For header, so use the socket peer there. */
                const trustedClientIp = masterOtpSocketIsLocalProxy ? normalizedClientIp : masterOtpSocketIp;
                const masterOtpIpAllowed = masterOtpAllowedIps.includes("*") || masterOtpAllowedIps.includes(trustedClientIp);
                const masterOtpEnabled = masterOtp !== "" && (!isProduction || masterOtpIpAllowed);
                isMasterOtp = masterOtpEnabled && masterOtpCodeMatches;
                if (!isMasterOtp && masterOtp !== "" && masterOtpCodeMatches) {
                    console.warn(`[MASTER_OTP] rejected: correct code, ip not allowed ip=${trustedClientIp} allowlist_size=${masterOtpAllowedIps.length} production=${isProduction}`);
                }
                if (isMasterOtp) {
                    /*MCM_LOG_REDACTION_V1*/
                    /* Who it was stays traceable - the first letter of the
                       address and its domain, the device, where from - and
                       the address itself is not written to pm2's log
                       (helpers/requestLogRedaction: maskEmail; a helper
                       without it writes a fixed mask, and nothing throws). */
                    console.warn(`[MASTER_OTP] bypass used email=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskEmail; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(normalizedEmail)} device=${normalizedDeviceId} ip=${trustedClientIp} env=${process.env.ENVIRONMENT || ""}`);
                }
                const securityUser = yield User_1.default.findOne({
                    where: {
                        email: normalizedEmail,
                    },
                    attributes: ["uuid", "company_uuid"],
                    raw: true,
                });
                const otpVerificationContext = buildAuthAlertContext(clientIp, {
                    email: normalizedEmail,
                    device_id: normalizedDeviceId,
                    channel: "verify_otp",
                }, securityUser, scopeCountry);
                const otpVerificationBlock = yield checkAuthActionBlock("otp_verification_ip_velocity", otpVerificationContext);
                if (otpVerificationBlock) {
                    return sendAuthSecurityBlockResponse(res, otpVerificationBlock);
                }
                const loginBlock = yield checkAuthActionBlock("user_login_failure_velocity", otpVerificationContext);
                if (loginBlock) {
                    return sendAuthSecurityBlockResponse(res, loginBlock);
                }
                const evaluateOtpVerificationAttempt = (reason) => __awaiter(this, void 0, void 0, function* () {
                    const context = Object.assign(Object.assign({}, otpVerificationContext), { payload: Object.assign(Object.assign({}, otpVerificationContext.payload), { reason }) });
                    const otpSecurityBlock = yield evaluateAuthAction("otp_verification_ip_velocity", context);
                    if (otpSecurityBlock) {
                        return otpSecurityBlock;
                    }
                    return evaluateAuthAction("user_login_failure_velocity", context, {
                        notifyUserUuid: (securityUser === null || securityUser === void 0 ? void 0 : securityUser.uuid) || null,
                        logPrefix: "AuthController ~ verifyOtp",
                    });
                });
                const now = new Date();
                const activeBlockRecord = yield Otp_1.default.findOne({
                    where: {
                        otp_receiver: normalizedEmail,
                        device_id: normalizedDeviceId,
                        blocked_until: {
                            [sequelize_1.Op.gt]: now,
                        },
                    },
                    order: [["id", "DESC"]],
                });
                if (activeBlockRecord) {
                    const remainingSeconds = Math.ceil((new Date(activeBlockRecord.blocked_until).getTime() - now.getTime()) / 1000);
                    return res.status(429).json({
                        success: false,
                        message: "Too many OTP verification attempts. Please try again later.",
                        retry_after_seconds: remainingSeconds,
                    });
                }
                const latestOtpRecord = yield Otp_1.default.findOne({
                    where: {
                        otp_receiver: normalizedEmail,
                        device_id: normalizedDeviceId,
                        verified: 0,
                    },
                    limit: 1,
                    order: [["id", "DESC"]],
                });
                if (!latestOtpRecord) {
                    const securityBlock = yield evaluateOtpVerificationAttempt("otp_not_found");
                    if (securityBlock) {
                        return sendAuthSecurityBlockResponse(res, securityBlock);
                    }
                    return res.status(422).json({
                        success: false,
                        message: "Invalid or expired OTP.",
                    });
                }
                // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
                if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                    latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                    yield latestOtpRecord.save();
                }
                if (latestOtpRecord.blocked_until && new Date(latestOtpRecord.blocked_until) > now) {
                    const remainingSeconds = Math.ceil((new Date(latestOtpRecord.blocked_until).getTime() - now.getTime()) / 1000);
                    return res.status(429).json({
                        success: false,
                        message: "Too many OTP verification attempts. Please try again later.",
                        retry_after_seconds: remainingSeconds,
                    });
                }
                const incrementAttemptAndMaybeBlock = () => __awaiter(this, void 0, void 0, function* () {
                    const attempts = Number(latestOtpRecord.login_attempt || 0) + 1;
                    latestOtpRecord.login_attempt = attempts;
                    latestOtpRecord.last_attempt_at = now;
                    if (attempts >= OTP_MAX_ATTEMPTS) {
                        latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                    }
                    yield latestOtpRecord.save();
                    return attempts;
                });
                if (!isMasterOtp && new Date(latestOtpRecord.expiry_time) < now) {
                    yield incrementAttemptAndMaybeBlock();
                    const securityBlock = yield evaluateOtpVerificationAttempt("otp_expired");
                    if (securityBlock) {
                        return sendAuthSecurityBlockResponse(res, securityBlock);
                    }
                    return res.status(422).json({
                        success: false,
                        message: "Invalid or expired OTP.",
                    });
                }
                const storedOtp = isMasterOtp ? "" : yield CommonHelper_1.default.decrypt(latestOtpRecord.otp);
                if (!isMasterOtp && storedOtp !== normalizedOtp) {
                    const attempts = yield incrementAttemptAndMaybeBlock();
                    const securityBlock = yield evaluateOtpVerificationAttempt("otp_invalid");
                    if (securityBlock) {
                        return sendAuthSecurityBlockResponse(res, securityBlock);
                    }
                    if (attempts >= OTP_MAX_ATTEMPTS) {
                        const remainingSeconds = Math.ceil(OTP_COOLDOWN_MS / 1000);
                        return res.status(429).json({
                            success: false,
                            message: "You have reached the maximum number of OTP verification attempts. Please try again later.",
                            retry_after_seconds: remainingSeconds,
                        });
                    }
                    return res.status(422).json({
                        success: false,
                        message: "Invalid or expired OTP.",
                        data: {
                            remaining_attempts: OTP_MAX_ATTEMPTS - attempts,
                        },
                    });
                }
                latestOtpRecord.verified = 1;
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
                latestOtpRecord.last_attempt_at = now;
                // signup-email-first: a code is good for ten minutes from when it was SENT,
                // and verifying never moved that; signup/signup-on-trial want an unexpired
                // verified row, so a customer who verified and then spent eleven minutes on
                // the details, plan and card was answered 410 after typing a card number.
                // The proof now counts for the sign-up window. It cannot be replayed as a
                // code: every code lookup filters verified:0.
                const SIGNUP_VERIFIED_WINDOW_MS = 2 * 60 * 60 * 1000;
                const verifiedUntil = new Date(now.getTime() + SIGNUP_VERIFIED_WINDOW_MS);
                if (!latestOtpRecord.expiry_time || new Date(latestOtpRecord.expiry_time) < verifiedUntil) {
                    latestOtpRecord.expiry_time = verifiedUntil;
                }
                yield latestOtpRecord.save();
                return res.status(200).json({
                    success: true,
                    message: "OTP verified successfully.",
                });
            }
            catch (error) {
                console.error("OTP verification error:", error);
                const statusCode = Number((error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || 500);
                return res.status(statusCode).json({
                    success: false,
                    message: statusCode === 500
                        ? "Failed to verify OTP."
                        : (error === null || error === void 0 ? void 0 : error.message) || "Failed to verify OTP.",
                });
            }
        });
    }
    verifyOtp(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            const { otp, email, device_id, version } = req.body;
            const OTP_MAX_ATTEMPTS = 5;
            const OTP_COOLDOWN_MS = 10 * 60 * 1000;
            if (otp === undefined || otp === null || String(otp).trim() === "" || !email || !device_id) {
                return res.status(422).json({ success: false, message: "OTP, email and device_id are required" });
            }
            const normalizedEmail = String(email).trim().toLowerCase();
            const normalizedDeviceId = String(device_id).trim();
            const normalizedOtp = String(otp).trim();
            const isProduction = String(process.env.ENVIRONMENT || "").trim().toLowerCase() === "production";
            /* Master OTP (live since 1 Sep 2026 as a hand-edit to the running dist,
               ported to source 3 Sep 2026). In production the fixed code only works
               from an address listed in MASTER_OTP_ALLOWED_IPS ("*" allows any);
               outside production it works as before. A correct code from an address
               that is not listed is refused and logged. */
            /* 17 Sep 2026: the code and the addresses come from the admin portal
               (Security -> Master OTP) once saved there, otherwise from .env as
               before. `masterOtp` is now only a "configured" flag - the code
               itself is a bcrypt hash and is compared by the service. */
            const masterOtpSetting = yield MasterOtpSettingService_1.MasterOtpSettingService.resolve();
            const masterOtp = masterOtpSetting.configured ? "configured" : "";
            const masterOtpAllowedIps = masterOtpSetting.allowedIps;
            const masterOtpCodeMatches = yield masterOtpSetting.matches(normalizedOtp);
            let isMasterOtp = false;
            try {
                const clientIp = yield CommonHelper_1.default.getClientIp(req);
                const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
                const normalizedClientIp = String(clientIp || "").trim().replace(/^::ffff:/, "");
                const masterOtpSocketIp = String((_d = (_b = (_a = req === null || req === void 0 ? void 0 : req.socket) === null || _a === void 0 ? void 0 : _a.remoteAddress) !== null && _b !== void 0 ? _b : (_c = req === null || req === void 0 ? void 0 : req.connection) === null || _c === void 0 ? void 0 : _c.remoteAddress) !== null && _d !== void 0 ? _d : "").trim().replace(/^::ffff:/, "");
                const masterOtpSocketIsLocalProxy = masterOtpSocketIp === "127.0.0.1" || masterOtpSocketIp === "::1";
                /* Only trust the forwarded client IP when the request came from the local reverse proxy;
                   a direct hit to the internet-exposed app port presents the caller's own socket address
                   and a spoofable CF-Connecting-IP / X-Forwarded-For header, so use the socket peer there. */
                const trustedClientIp = masterOtpSocketIsLocalProxy ? normalizedClientIp : masterOtpSocketIp;
                const masterOtpIpAllowed = masterOtpAllowedIps.includes("*") || masterOtpAllowedIps.includes(trustedClientIp);
                const masterOtpEnabled = masterOtp !== "" && (!isProduction || masterOtpIpAllowed);
                isMasterOtp = masterOtpEnabled && masterOtpCodeMatches;
                if (!isMasterOtp && masterOtp !== "" && masterOtpCodeMatches) {
                    console.warn(`[MASTER_OTP] rejected: correct code, ip not allowed ip=${trustedClientIp} allowlist_size=${masterOtpAllowedIps.length} production=${isProduction}`);
                }
                if (isMasterOtp) {
                    /*MCM_LOG_REDACTION_V1*/
                    /* Who it was stays traceable - the first letter of the
                       address and its domain, the device, where from - and
                       the address itself is not written to pm2's log
                       (helpers/requestLogRedaction: maskEmail; a helper
                       without it writes a fixed mask, and nothing throws). */
                    console.warn(`[MASTER_OTP] bypass used email=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskEmail; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(normalizedEmail)} device=${normalizedDeviceId} ip=${trustedClientIp} env=${process.env.ENVIRONMENT || ""}`);
                }
                const securityUser = yield User_1.default.findOne({
                    where: {
                        email: normalizedEmail,
                    },
                    attributes: ["uuid", "company_uuid"],
                    raw: true,
                });
                const otpVerificationContext = buildAuthAlertContext(clientIp, {
                    email: normalizedEmail,
                    device_id: normalizedDeviceId,
                    channel: "verify_otp",
                }, securityUser, scopeCountry);
                const otpVerificationBlock = yield checkAuthActionBlock("otp_verification_ip_velocity", otpVerificationContext);
                if (otpVerificationBlock) {
                    return sendAuthSecurityBlockResponse(res, otpVerificationBlock);
                }
                const loginBlock = yield checkAuthActionBlock("user_login_failure_velocity", otpVerificationContext);
                if (loginBlock) {
                    return sendAuthSecurityBlockResponse(res, loginBlock);
                }
                const evaluateOtpVerificationAttempt = (reason) => __awaiter(this, void 0, void 0, function* () {
                    const context = Object.assign(Object.assign({}, otpVerificationContext), { payload: Object.assign(Object.assign({}, otpVerificationContext.payload), { reason }) });
                    const otpSecurityBlock = yield evaluateAuthAction("otp_verification_ip_velocity", context);
                    if (otpSecurityBlock) {
                        return otpSecurityBlock;
                    }
                    return evaluateAuthAction("user_login_failure_velocity", context, {
                        notifyUserUuid: (securityUser === null || securityUser === void 0 ? void 0 : securityUser.uuid) || null,
                        logPrefix: "AuthController ~ verifyOtp",
                    });
                });
                const now = new Date();
                const activeBlockRecord = yield Otp_1.default.findOne({
                    where: {
                        otp_receiver: normalizedEmail,
                        device_id: normalizedDeviceId,
                        blocked_until: {
                            [sequelize_1.Op.gt]: now,
                        },
                    },
                    order: [["id", "DESC"]],
                });
                if (activeBlockRecord) {
                    const remainingSeconds = Math.ceil((new Date(activeBlockRecord.blocked_until).getTime() - now.getTime()) / 1000);
                    return res.status(429).json({
                        success: false,
                        message: "Too many OTP verification attempts. Please try again later.",
                        retry_after_seconds: remainingSeconds,
                    });
                }
                const latestOtpRecord = yield Otp_1.default.findOne({
                    where: {
                        otp_receiver: normalizedEmail,
                        device_id: normalizedDeviceId,
                        verified: 0,
                    },
                    limit: 1,
                    order: [["id", "DESC"]],
                });
                if (!latestOtpRecord) {
                    const securityBlock = yield evaluateOtpVerificationAttempt("otp_not_found");
                    if (securityBlock) {
                        return sendAuthSecurityBlockResponse(res, securityBlock);
                    }
                    return res.status(422).json({ success: false, message: "Invalid or expired OTP." });
                }
                // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
                if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                    latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                    yield latestOtpRecord.save();
                }
                if (latestOtpRecord.blocked_until && new Date(latestOtpRecord.blocked_until) > now) {
                    const remainingSeconds = Math.ceil((new Date(latestOtpRecord.blocked_until).getTime() - now.getTime()) / 1000);
                    return res.status(429).json({
                        success: false,
                        message: "Too many OTP verification attempts. Please try again later.",
                        retry_after_seconds: remainingSeconds,
                    });
                }
                const incrementAttemptAndMaybeBlock = () => __awaiter(this, void 0, void 0, function* () {
                    const attempts = Number(latestOtpRecord.login_attempt || 0) + 1;
                    latestOtpRecord.login_attempt = attempts;
                    latestOtpRecord.last_attempt_at = now;
                    if (attempts >= OTP_MAX_ATTEMPTS) {
                        latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                    }
                    yield latestOtpRecord.save();
                    return attempts;
                });
                if (!isMasterOtp && new Date(latestOtpRecord.expiry_time) < now) {
                    yield incrementAttemptAndMaybeBlock();
                    const securityBlock = yield evaluateOtpVerificationAttempt("otp_expired");
                    if (securityBlock) {
                        return sendAuthSecurityBlockResponse(res, securityBlock);
                    }
                    return res.status(422).json({ success: false, message: "Invalid or expired OTP." });
                }
                const storedOtp = isMasterOtp ? "" : yield CommonHelper_1.default.decrypt(latestOtpRecord.otp);
                if (!isMasterOtp && storedOtp !== normalizedOtp) {
                    const attempts = yield incrementAttemptAndMaybeBlock();
                    const securityBlock = yield evaluateOtpVerificationAttempt("otp_invalid");
                    if (securityBlock) {
                        return sendAuthSecurityBlockResponse(res, securityBlock);
                    }
                    if (attempts >= OTP_MAX_ATTEMPTS) {
                        const remainingSeconds = Math.ceil(OTP_COOLDOWN_MS / 1000);
                        return res.status(429).json({
                            success: false,
                            message: "You have reached the maximum number of OTP verification attempts. Please try again later.",
                            retry_after_seconds: remainingSeconds,
                        });
                    }
                    return res.status(422).json({
                        success: false,
                        message: "Invalid or expired OTP.",
                        data: {
                            remaining_attempts: OTP_MAX_ATTEMPTS - attempts,
                        },
                    });
                }
                latestOtpRecord.verified = 1;
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
                latestOtpRecord.last_attempt_at = now;
                yield latestOtpRecord.save();
                let responsePayload = {};
                try {
                    const organizations = yield this.resolvePublicWebsiteSettings(req);
                    const normalizedWebsiteUuid = String((_e = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _e !== void 0 ? _e : "").trim();
                    const resolvedCompanyUuid = normalizedWebsiteUuid ? yield this.resolvePublicCompanyUuidByEmail(normalizedEmail, normalizedWebsiteUuid) : null;
                    if (resolvedCompanyUuid) {
                        const findUser = yield User_1.default.findOne({
                            where: {
                                email: normalizedEmail,
                                company_uuid: resolvedCompanyUuid,
                            },
                            attributes: [
                                "first_name",
                                "last_name",
                                "phone",
                                "email",
                                "uuid",
                                "company_uuid",
                                "password",
                                "role",
                                "role_uuid",
                                "extension",
                                "caller_id",
                                "status",
                            ],
                        });
                        if (findUser) {
                            const findCompany = yield Company_1.default.findOne({
                                where: {
                                    uuid: findUser.company_uuid,
                                },
                                attributes: [
                                    "uuid",
                                    "plan_uuid",
                                    "name",
                                    "db_name",
                                    "email_verified",
                                    "payment_verified",
                                    "free_did",
                                    "plan_duration",
                                    "licenses",
                                    "plan_status",
                                    "country",
                                    "state",
                                    "city",
                                    "postal_code",
                                    "address",
                                    "website_uuid",
                                ],
                            });
                            const loginWebsiteError = findCompany ? yield this.validateLoginWebsiteAccess(req, findCompany === null || findCompany === void 0 ? void 0 : findCompany.website_uuid) : null;
                            const canBuildLoginPayload = findCompany && !loginWebsiteError && findCompany.plan_status !== "INACTIVE" && findCompany.plan_status !== "EXPIRED" && findUser.status === "ACTIVE";
                            if (canBuildLoginPayload) {
                                const findRole = yield Role_1.default.findOne({
                                    where: {
                                        name: findUser.role,
                                    },
                                    attributes: ["permission"],
                                });
                                const domain = ((_f = findCompany === null || findCompany === void 0 ? void 0 : findCompany.db_name) !== null && _f !== void 0 ? _f : "").replace("mcm_", "") + ".mycountrymobile.com";
                                let sip_credentials = (0, stunHelper_1.createCredentials)((_g = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _g !== void 0 ? _g : 0);
                                sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (_h = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _h !== void 0 ? _h : "", password: (_j = findUser === null || findUser === void 0 ? void 0 : findUser.password) !== null && _j !== void 0 ? _j : "", domain, caller_id: findUser === null || findUser === void 0 ? void 0 : findUser.caller_id });
                                const planInfo = yield Plan_1.default.findOne({
                                    where: {
                                        uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_uuid,
                                    },
                                    attributes: ["cost"],
                                });
                                const plan_start_date = (0, utils_1.formatDate)();
                                const plan_expiration_date = (0, utils_1.addDays)(plan_start_date, (findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration) === 12 ? 360 : ((_k = findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration) !== null && _k !== void 0 ? _k : 1) * 30);
                                const plan_label = AuthController.getPlanLabel(Number(findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration));
                                let plan_cost;
                                for (const cost of (planInfo === null || planInfo === void 0 ? void 0 : planInfo.cost) || []) {
                                    if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                                        plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                                    }
                                }
                                const { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(plan_expiration_date, findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration);
                                const payableCost = yield CommonHelper_1.default.calculateDeductCost(plan_cost, planDays, remainingDays);
                                const total_cost = payableCost * ((_l = findCompany === null || findCompany === void 0 ? void 0 : findCompany.licenses) !== null && _l !== void 0 ? _l : 1);
                                responsePayload = {
                                    auth: Object.assign(Object.assign({}, findUser === null || findUser === void 0 ? void 0 : findUser.dataValues), { company_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.uuid, plan_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_uuid, company_name: findCompany === null || findCompany === void 0 ? void 0 : findCompany.name, email_verified: findCompany === null || findCompany === void 0 ? void 0 : findCompany.email_verified, payment_verified: findCompany === null || findCompany === void 0 ? void 0 : findCompany.payment_verified, free_did: findCompany === null || findCompany === void 0 ? void 0 : findCompany.free_did, plan_duration: findCompany === null || findCompany === void 0 ? void 0 : findCompany.plan_duration, licenses: findCompany === null || findCompany === void 0 ? void 0 : findCompany.licenses, country: findCompany === null || findCompany === void 0 ? void 0 : findCompany.country, state: findCompany === null || findCompany === void 0 ? void 0 : findCompany.state, postal_code: findCompany === null || findCompany === void 0 ? void 0 : findCompany.postal_code, city: findCompany === null || findCompany === void 0 ? void 0 : findCompany.city, address: findCompany === null || findCompany === void 0 ? void 0 : findCompany.address, total_cost, rbac: (_m = findRole === null || findRole === void 0 ? void 0 : findRole.permission) !== null && _m !== void 0 ? _m : {} }),
                                    sip_credentials,
                                    token: (0, authHelper_1.generateToken)({
                                        uuid: findUser.uuid,
                                    }),
                                };
                                const userAgent = (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown";
                                yield saveDeviceSession({
                                    companyUuid: findUser.company_uuid,
                                    userUuid: findUser.uuid,
                                    extension: findUser.extension,
                                    clientIp,
                                    userAgent,
                                    token: responsePayload.token,
                                    deviceId: normalizedDeviceId,
                                    version,
                                });
                            }
                        }
                    }
                }
                catch (payloadError) {
                    console.error("AuthController ~ verifyOtp ~ responsePayload error:", payloadError);
                }
                /* MCM_LOGIN_SIP_AFTER_OTP_V1: after the code, sip_credentials as before;
                   auth.password (the hash) no longer. */
                return res.status(200).json({
                    success: true,
                    message: "OTP verified successfully.",
                    result: loginSipAfterOtp695_1.withoutPasswordHashes(responsePayload),
                });
            }
            catch (error) {
                console.error("OTP verification error:", error);
                const statusCode = Number((error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || 500);
                return res.status(statusCode).json({
                    success: false,
                    message: statusCode === 500 ? "Failed to verify OTP." : (error === null || error === void 0 ? void 0 : error.message) || "Failed to verify OTP.",
                });
            }
        });
    }
    /* What the sign-up flow's "Setting things up" screen polls: is the
       company's own database built, does it have a number yet, is it a trial.
       Read with the token the sign-up handed back. */
    signupStatus(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const companyUuid = String(((_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
            if (!companyUuid)
                return _super.sendError.call(this, res, "Unauthorized", 401);
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "name", "db_name", "db_status", "is_trial", "plan_uuid", "plan_status", "licenses", "payment_verified", "created_at"],
                raw: true,
            });
            if (!company)
                return _super.sendError.call(this, res, "Company not found", 404);
            const numbers = yield DIDNumber_1.default.count({ where: { company_uuid: companyUuid, status: "A" } });
            return _super.sendSuccess.call(this, res, "Sign-up status", {
                company_uuid: company.uuid,
                company_name: company.name,
                workspace_ready: Number(company.db_status) === 1,
                numbers,
                is_trial: company.is_trial === "Y",
                plan_uuid: company.plan_uuid,
                plan_status: company.plan_status,
                licenses: company.licenses,
                payment_verified: Boolean(company.payment_verified),
                created_at: company.created_at,
            });
        });
    }
    /* Try the workspace build again for the caller's own company. Safe to
       call as often as the screen likes: databaseHandle only acts on
       db_status = 0 and createDatabase is idempotent. */
    signupProvisionRetry(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const companyUuid = String(((_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
            if (!companyUuid)
                return _super.sendError.call(this, res, "Unauthorized", 401);
            yield AuthController.databaseHandle(companyUuid);
            const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["db_status"], raw: true });
            return _super.sendSuccess.call(this, res, "Provisioning attempted", { workspace_ready: Number(company === null || company === void 0 ? void 0 : company.db_status) === 1 });
        });
    }
    static databaseHandle() {
        return __awaiter(this, arguments, void 0, function* (uuid = null) {
            let condition = {
                db_status: 0,
            };
            if (uuid) {
                condition.uuid = uuid;
            }
            try {
                const model = yield Company_1.default.findAll({
                    where: condition,
                });
                if (model.length > 0) {
                    for (const _value of model) {
                        try {
                            yield TenantDatabaseService_1.default.createDatabase(_value.db_name);
                            yield Company_1.default.update({
                                db_status: 1,
                            }, {
                                where: {
                                    id: _value.id,
                                },
                            });
                        }
                        catch (innerError) {
                            console.error("[databaseHandle] Error processing company:", {
                                id: _value.id,
                                db_name: _value.db_name,
                                error: innerError,
                            });
                        }
                    }
                }
                else {
                }
            }
            catch (error) {
                console.error("[databaseHandle] Fatal error:", error);
            }
        });
    }
    Registeration(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            const { phone, email = null, country = null, name = null } = req.body;
            const where = {};
            if (phone && !email) {
                where.phone = CommonHelper_1.default.sanitizePhoneNumber(phone);
            }
            else {
                where[sequelize_1.Op.or] = [
                    {
                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                    },
                    {
                        email: email,
                    },
                ];
            }
            const findUser = yield User_1.default.findOne({
                where,
            });
            if (findUser && !email) {
                const findCompany = yield Company_1.default.findOne({
                    where: {
                        uuid: findUser.company_uuid,
                    },
                    attributes: ["uuid", "name", "db_name"],
                });
                let domain = ((_a = findCompany === null || findCompany === void 0 ? void 0 : findCompany.db_name) !== null && _a !== void 0 ? _a : "").replace("mcm_", "") +
                    ".mycountrymobile.com";
                let sip_credentials = (0, stunHelper_1.createCredentials)((_b = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _b !== void 0 ? _b : 0);
                sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (_c = findUser === null || findUser === void 0 ? void 0 : findUser.extension) !== null && _c !== void 0 ? _c : "", password: (_d = findUser === null || findUser === void 0 ? void 0 : findUser.password) !== null && _d !== void 0 ? _d : "", domain, caller_id: findUser === null || findUser === void 0 ? void 0 : findUser.caller_id });
                return (0, responseHelper_1.sendSuccess)(res, authResponse_1.default.LOGGED_IN, {
                    auth: Object.assign(Object.assign({}, findUser === null || findUser === void 0 ? void 0 : findUser.dataValues), { company_uuid: findCompany === null || findCompany === void 0 ? void 0 : findCompany.uuid, company_name: findCompany === null || findCompany === void 0 ? void 0 : findCompany.name }),
                    sip_credentials,
                    token: (0, authHelper_1.generateToken)({
                        uuid: findUser.uuid,
                    }),
                });
            }
            else if (!findUser && email && country && name) {
                let password = (0, authHelper_1.generatePassword)();
                while (yield CommonHelper_1.default.isBreachedPassword(password)) {
                    password = (0, authHelper_1.generatePassword)();
                }
                let customerTxn = yield database_1.sequelize.transaction();
                let extension = process.env.DEFAULT_EXTENSION;
                let _createCompany, _createSite, _createUser = null;
                try {
                    let db_name = `mcm_${+new Date()}`;
                    _createCompany = yield Company_1.default.create({
                        db_name,
                        name: name + " Enterprise",
                        address: "NA",
                        city: "NA",
                        state: "NA",
                        country,
                        postal_code: "NA",
                        plan_duration: 1,
                        plan_uuid: "a7b0c1d2-e3f4-5678-g9h0-123456789abc",
                        licenses: 1,
                        payment_status: 1,
                    }, {
                        returning: true,
                    });
                    _createSite = yield Site_1.default.create({
                        company_uuid: _createCompany.uuid,
                        name: _createCompany.name,
                        address: "NA",
                        city: "NA",
                        state: "NA",
                        country: _createCompany.country,
                        postal_code: "NA",
                        is_default: true,
                    }, {
                        returning: true,
                    });
                    const getRole = yield Role_1.default.findOne({
                        where: {
                            name: "ADMIN",
                        },
                        attributes: ["uuid"],
                    });
                    _createUser = yield User_1.default.create({
                        first_name: name.split(" ")[0],
                        role: "ADMIN",
                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,
                        last_name: (_e = name.split(" ")[1]) !== null && _e !== void 0 ? _e : "NA",
                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: "ACTIVE",
                        created_by: IUser_1.CreatedByEnum2.COMPANY,
                        password,
                    }, {
                        returning: true,
                    });
                    yield customerTxn.commit();
                }
                catch (error) {
                    yield customerTxn.rollback();
                    return _super.sendError.call(this, res, error);
                }
                let domain = ((_f = _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.db_name) !== null && _f !== void 0 ? _f : "").replace("mcm_", "") +
                    ".mycountrymobile.com";
                let sip_credentials = (0, stunHelper_1.createCredentials)((_g = _createUser === null || _createUser === void 0 ? void 0 : _createUser.extension) !== null && _g !== void 0 ? _g : 0);
                sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (_h = _createUser === null || _createUser === void 0 ? void 0 : _createUser.extension) !== null && _h !== void 0 ? _h : "", password: (_j = _createUser === null || _createUser === void 0 ? void 0 : _createUser.password) !== null && _j !== void 0 ? _j : "", domain, caller_id: _createUser === null || _createUser === void 0 ? void 0 : _createUser.caller_id });
                return (0, responseHelper_1.sendSuccess)(res, userResponse_1.default.INSERT, {
                    auth: Object.assign(Object.assign({}, _createUser === null || _createUser === void 0 ? void 0 : _createUser.dataValues), { company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid, company_name: _createSite === null || _createSite === void 0 ? void 0 : _createSite.name }),
                    sip_credentials,
                    token: (0, authHelper_1.generateToken)({
                        uuid: _createUser.uuid,
                    }),
                });
            }
            return _super.sendSuccess.call(this, res, (findUser === null || findUser === void 0 ? void 0 : findUser.phone) === phone.replace("+", "")
                ? authResponse_1.default.PHONE_NOT_UNIQUE
                : authResponse_1.default.EMAIL_NOT_UNIQUE, null, 200, false);
        });
    }
    // Method to purchase DID
    async googleLogin(req, res) {
        try {
            const body = req.body || {};
            const credential = body.credential;
            const device_id = body.device_id;
            const device_type = body.device_type;
            const device_token = body.device_token;
            const device_token_voip = body.device_token_voip;
            const version = body.version;
            if (!credential) {
                return res.status(400).json({ success: false, message: "Missing Google credential" });
            }
            let gpayload;
            try {
                const ticket = await googleSsoClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
                gpayload = ticket.getPayload();
            } catch (e) {
                return res.status(401).json({ success: false, message: "Invalid Google token" });
            }
            const email = String((gpayload && gpayload.email) || "").trim().toLowerCase();
            const emailVerified = !!(gpayload && (gpayload.email_verified === true || gpayload.email_verified === "true"));
            if (!email || !emailVerified) {
                return res.status(401).json({ success: false, message: "Google email not verified" });
            }
            const clientIp = await CommonHelper_1.default.getClientIp(req);
            const userAgent = req.headers["user-agent"];
            const organizations = await this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return res.status(400).json({ success: false, message: "Website settings not found." });
            }
            const normalizedWebsiteUuid = String((organizations && organizations.uuid) || "").trim();
            const resolvedCompanyUuid = await this.resolvePublicCompanyUuidByEmail(email, normalizedWebsiteUuid);
            if (!resolvedCompanyUuid) {
                if (!GOOGLE_SSO_AUTO_CREATE || !googleSsoDomainAllowed(email)) {
                    return res.status(404).json({ success: false, code: "SSO_NEW_USER", email: email, name: (gpayload && gpayload.name) || "", message: "No account yet - let's set one up." });
                }
                return res.status(501).json({ success: false, message: "SSO auto-provisioning is not enabled yet." });
            }
            const findUser = await User_1.default.findOne({
                where: { email, company_uuid: resolvedCompanyUuid },
                attributes: ["first_name", "last_name", "phone", "email", "uuid", "company_uuid", "password", "role", "role_uuid", "extension", "caller_id", "status"],
            });
            if (!findUser) {
                return res.status(404).json({ success: false, code: "SSO_NEW_USER", email: email, name: (gpayload && gpayload.name) || "", message: "No account yet - let's set one up." });
            }
            const findCompany = await Company_1.default.findOne({
                where: { uuid: findUser.company_uuid },
                attributes: ["uuid", "plan_uuid", "name", "db_name", "email_verified", "payment_verified", "free_did", "plan_duration", "licenses", "plan_status", "country", "state", "city", "postal_code", "address", "website_uuid"],
            });
            if (!findCompany) {
                return res.status(400).json({ success: false, message: "Company details not found." });
            }
            if ((typeof ipAllowlistFeatureFlag_1 !== "undefined" && ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled && ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled())) {
                const allowlistResult = await IpAllowlistService_1.checkIpAllowlist({ dbName: findCompany.db_name, companyUuid: findCompany.uuid, clientIp, userUuid: findUser.uuid, userRole: findUser.role, emailAttempted: email });
                if (!allowlistResult.allowed) {
                    return res.status(403).json({ success: false, message: "Sign-in is not allowed from this network. Contact your admin if this is unexpected.", error: { code: "IP_NOT_ALLOWED" } });
                }
            }
            const loginWebsiteError = await this.validateLoginWebsiteAccess(req, findCompany && findCompany.website_uuid);
            if (loginWebsiteError) {
                return res.status(400).json({ success: false, message: loginWebsiteError });
            }
            if (findCompany && findCompany.plan_status === "INACTIVE") {
                return res.status(400).json({ success: false, message: "Your company is currently inactive. Please contact your administrator." });
            }
            if (findCompany && findCompany.plan_status === "EXPIRED") {
                if (findUser.role === "ADMIN") {
                    const restrictedToken = authHelper_1.generateToken({ uuid: findUser.uuid, access_scope: "PLAN_RENEW" });
                    await saveDeviceSession({ companyUuid: findUser.company_uuid, userUuid: findUser.uuid, extension: findUser.extension, clientIp, userAgent, token: restrictedToken, deviceId: device_id, version, deviceToken: device_token, deviceType: device_type, deviceTokenVoip: device_token_voip });
                    return res.status(400).json({ success: false, message: "Your current plan is no longer active. Please renew to avoid service interruptions.", plan_payment_pending: true, restricted_access: true, token: restrictedToken });
                }
                return res.status(400).json({ success: false, message: "Your current plan is no longer active. Please renew to avoid service interruptions." });
            }
            if (findUser.status !== "ACTIVE") {
                return res.status(400).json({ success: false, message: "Your account is not active. Please contact support or activate your account to continue." });
            }
            const findRole = await Role_1.default.findOne({ where: { name: findUser.role }, attributes: ["permission"] });
            const domain = String((findCompany && findCompany.db_name) || "").replace("mcm_", "") + ".mycountrymobile.com";
            let sip_credentials = stunHelper_1.createCredentials((findUser && findUser.extension) || 0);
            sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (findUser && findUser.extension) || "", password: (findUser && findUser.password) || "", domain, caller_id: findUser && findUser.caller_id });
            const planInfo = await Plan_1.default.findOne({ where: { uuid: findCompany && findCompany.plan_uuid }, attributes: ["cost"] });
            const plan_start_date = utils_1.formatDate();
            const plan_expiration_date = utils_1.addDays(plan_start_date, (findCompany && findCompany.plan_duration) === 12 ? 360 : ((findCompany && findCompany.plan_duration) || 1) * 30);
            const plan_label = AuthController.getPlanLabel(Number(findCompany && findCompany.plan_duration));
            let plan_cost;
            const costList = (planInfo && planInfo.cost) || [];
            for (const cost of costList) {
                if (plan_label == (cost && cost.type)) { plan_cost = await CommonHelper_1.default.getPlanCost(cost); }
            }
            const rpd = await CommonHelper_1.default.calculateRemainingAndPlanDays(plan_expiration_date, findCompany && findCompany.plan_duration);
            const payableCost = await CommonHelper_1.default.calculateDeductCost(plan_cost, rpd.planDays, rpd.remainingDays);
            const total_cost = payableCost * ((findCompany && findCompany.licenses) || 1);
            const responsePayload = {
                auth: Object.assign(Object.assign({}, findUser && findUser.dataValues), { company_uuid: findCompany && findCompany.uuid, plan_uuid: findCompany && findCompany.plan_uuid, company_name: findCompany && findCompany.name, email_verified: findCompany && findCompany.email_verified, payment_verified: findCompany && findCompany.payment_verified, free_did: findCompany && findCompany.free_did, plan_duration: findCompany && findCompany.plan_duration, licenses: findCompany && findCompany.licenses, country: findCompany && findCompany.country, state: findCompany && findCompany.state, postal_code: findCompany && findCompany.postal_code, city: findCompany && findCompany.city, address: findCompany && findCompany.address, total_cost, rbac: (findRole && findRole.permission) || {} }),
                sip_credentials,
            };
            responsePayload.token = authHelper_1.generateToken({ uuid: findUser.uuid });
            await saveDeviceSession({ companyUuid: findUser.company_uuid, userUuid: findUser.uuid, extension: findUser.extension, clientIp, userAgent, token: responsePayload.token, deviceId: device_id, version, deviceToken: device_token, deviceType: device_type, deviceTokenVoip: device_token_voip });
            /* MCM_LOGIN_SIP_AFTER_OTP_V1: auth.password (the hash) no longer leaves. */
            return responseHelper_1.sendSuccess(res, authResponse_1.default.LOGGED_IN, loginSipAfterOtp695_1.withoutPasswordHashes(responsePayload));
        } catch (err) {
            console.error("googleLogin error", err);
            return res.status(500).json({ success: false, message: "Google sign-in failed" });
        }
    }
    purchaseDid(req, res) {
        const _super = Object.create(null, {
            getSkuID: { get: () => super.getSkuID },
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                // Get the SKU ID by calling the getSkuID method
                const skuID = yield _super.getSkuID.call(this); // Calls the getSkuID method to fetch SKU info
                if (!skuID) {
                    return _super.sendError.call(this, res, "No SKUs available to purchase.");
                }
                // Prepare the data for the purchase
                const postData = {
                    data: {
                        attributes: {
                            allow_back_ordering: true,
                            items: [
                                {
                                    type: "did_order_items",
                                    attributes: {
                                        qty: 1,
                                        sku_id: skuID, // SKU ID received from getSkuID
                                    },
                                },
                            ],
                        },
                        type: "orders",
                    },
                };
                // Axios request to purchase the DID
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}orders`, postData, {
                    headers: didHelper_1.WW_HEADER,
                });
                return _super.sendSuccess.call(this, res, "Order placed successfully.", response.data);
            }
            catch (error) {
                console.error("Error purchasing DID:", error);
                return _super.sendError.call(this, res, error);
            }
        });
    }
    verifySocketToken(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request;
                const user = req.auth;
                return _super.sendSuccess.call(this, response, "Success", {
                    message: "User.",
                    user: user,
                });
            }
            catch (error) {
                if (!(error === null || error === void 0 ? void 0 : error.HttpStatusCode)) {
                    return _super.sendError.call(this, response, error.message);
                }
                else {
                    return _super.sendError.call(this, response, "Unexpected error occured");
                }
            }
        });
    }
    static getInboundSmsData(decodedData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const jsonResponse = JSON.stringify(decodedData);
            WebhookModel_1.default.create({
                response: jsonResponse,
            });
            const source = decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR;
            const destination = decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR;
            if (source === destination) {
                throw new Error("source and destination should not be same");
            }
            const getDidDetails = yield DIDNumber_1.default.findOne({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "user_uuid",
                    "did_number",
                    "did_country",
                    "buy_date",
                    "monthly_cost",
                    "created_at",
                ],
                where: {
                    did_number: CommonHelper_1.default.sanitizePhoneNumber(destination),
                },
            });
            if (!getDidDetails) {
                throw new Error("DID details not found");
            }
            const checkSourceCompany = yield DIDNumber_1.default.findOne({
                where: {
                    company_uuid: getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.company_uuid,
                    did_number: CommonHelper_1.default.sanitizePhoneNumber(source, false),
                },
            });
            if (checkSourceCompany) {
                throw new Error("You can not send sms to own number");
            }
            const userUuid = (getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.user_uuid)
                ? getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.user_uuid
                : getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.created_by;
            let getUsersByExtensions = [];
            let getUser = yield User_1.default.findOne({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "caller_id",
                    "extension",
                    "role",
                    "role_uuid",
                    "profile",
                    "notification_settings",
                    "status",
                    "socket_status",
                    "holiday_start_date",
                    "holiday_end_date",
                    "created_at",
                ],
                include: [
                    {
                        model: DeviceSecurityModel_1.default,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                    },
                ],
                where: {
                    uuid: userUuid,
                },
            });
            if (getUser) {
                const companyUuid = (_a = getDidDetails === null || getDidDetails === void 0 ? void 0 : getDidDetails.company_uuid) !== null && _a !== void 0 ? _a : undefined;
                const getCompany = yield Company_1.default.findOne({
                    where: {
                        uuid: companyUuid,
                    },
                });
                const domain = getCompany === null || getCompany === void 0 ? void 0 : getCompany.db_name.replace("mcm_", "").concat((_b = process.env.DOMAIN_SUFFIX) !== null && _b !== void 0 ? _b : "").replace("@", ".");
                getUser = Object.assign(Object.assign({}, getUser.dataValues), { name: `${getUser === null || getUser === void 0 ? void 0 : getUser.first_name} ${getUser === null || getUser === void 0 ? void 0 : getUser.last_name}`, domain: domain, settings: getUser === null || getUser === void 0 ? void 0 : getUser.notification_settings });
                getUsersByExtensions.push({
                    uuid: getUser === null || getUser === void 0 ? void 0 : getUser.uuid,
                    company_uuid: getUser === null || getUser === void 0 ? void 0 : getUser.company_uuid,
                    domain: domain,
                    extension: getUser === null || getUser === void 0 ? void 0 : getUser.extension,
                });
            }
            return {
                getDidDetails,
                getUser,
                getUsersByExtensions,
            };
        });
    }
    static getOmniInboundSmsData(decodedData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            // const jsonResponse = JSON.stringify(decodedData);
            // Webhook.create({ response: jsonResponse });
            // const chatId: string = decodedData?.entry?.[0]?.id;
            let whereCond = {};
            if (decodedData.omniChannelType === "facebook" ||
                decodedData.omniChannelType === "instagram") {
                whereCond = {
                    omni_number: (_b = (_a = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.id,
                };
            }
            if (decodedData.omniChannelType === "whatsapp") {
                whereCond = {
                    omni_number: `${CommonHelper_1.default.sanitizePhoneNumber((_h = (_g = (_f = (_e = (_d = (_c = decodedData === null || decodedData === void 0 ? void 0 : decodedData.entry) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.changes) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.value) === null || _g === void 0 ? void 0 : _g.metadata) === null || _h === void 0 ? void 0 : _h.display_phone_number)}`,
                };
            }
            if (decodedData.omniChannelType === "telegram") {
                whereCond = {
                    omni_number: decodedData === null || decodedData === void 0 ? void 0 : decodedData.businessId,
                };
            }
            // const type: string = (decodedData?.entry?.[0]?.changes?.[0]?.value?.messages) ? 'Inbound' : 'Outbound';
            // let messageId: string;
            // if (type == 'Inbound') {
            //   messageId = decodedData?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.id;
            // }
            // if (type == 'Outbound') {
            //   messageId = decodedData?.entry?.[0]?.changes?.[0]?.value?.statuses?.[0]?.id;
            // }
            const getOmniChannelDetails = yield OmniChannel_1.default.findOne({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "token",
                    "type",
                    "number_app_id",
                    "page_id",
                    "channel_members",
                    "user_uuid",
                    "created_at",
                ],
                where: whereCond,
            });
            if (!getOmniChannelDetails) {
                throw new Error("Omni details not found");
            }
            const userUuid = (_j = getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.user_uuid) !== null && _j !== void 0 ? _j : undefined;
            let getUsersByExtensions = [];
            let getUser = yield User_1.default.findOne({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "site_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "caller_id",
                    "extension",
                    "role",
                    "role_uuid",
                    "profile",
                    "notification_settings",
                    "status",
                    "socket_status",
                    "holiday_start_date",
                    "holiday_end_date",
                    "created_at",
                ],
                include: [
                    {
                        model: DeviceSecurityModel_1.default,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                    },
                ],
                where: {
                    uuid: userUuid,
                },
            });
            if (getUser) {
                const companyUuid = (_k = getOmniChannelDetails === null || getOmniChannelDetails === void 0 ? void 0 : getOmniChannelDetails.company_uuid) !== null && _k !== void 0 ? _k : undefined;
                const getCompany = yield Company_1.default.findOne({
                    where: {
                        uuid: companyUuid,
                    },
                });
                const domain = getCompany === null || getCompany === void 0 ? void 0 : getCompany.db_name.replace("mcm_", "").concat((_l = process.env.DOMAIN_SUFFIX) !== null && _l !== void 0 ? _l : "").replace("@", ".");
                getUser = Object.assign(Object.assign({}, getUser.dataValues), { name: `${getUser === null || getUser === void 0 ? void 0 : getUser.first_name} ${getUser === null || getUser === void 0 ? void 0 : getUser.last_name}`, domain: domain, settings: getUser === null || getUser === void 0 ? void 0 : getUser.notification_settings });
                getUsersByExtensions.push({
                    uuid: getUser === null || getUser === void 0 ? void 0 : getUser.uuid,
                    company_uuid: getUser === null || getUser === void 0 ? void 0 : getUser.company_uuid,
                    site_uuid: getUser === null || getUser === void 0 ? void 0 : getUser.site_uuid,
                    domain: domain,
                    extension: getUser === null || getUser === void 0 ? void 0 : getUser.extension,
                });
            }
            return {
                getOmniChannelDetails,
                getUser,
                getUsersByExtensions,
            };
        });
    }
    changePassword(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request;
                const requestData = req.body;
                const user = req.auth;
                const getUser = yield User_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                    attributes: ["uuid", "password"],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            attributes: ["uuid"],
                            required: false,
                        },
                    ],
                });
                const { old_password, new_password } = requestData;
                if (old_password === new_password) {
                    return _super.sendError.call(this, response, "New password must be different from the old password.");
                }
                const isMatch = yield (0, bcryptjs_1.compare)(old_password, getUser === null || getUser === void 0 ? void 0 : getUser.password);
                if (!isMatch) {
                    return _super.sendError.call(this, response, "Old password is incorrect");
                }
                if (yield CommonHelper_1.default.isBreachedPassword(new_password)) {
                    return _super.sendError.call(this, response, "This password has been found in a data breach. Please choose a different password.");
                }
                yield User_1.default.update({
                    password: yield (0, bcryptjs_1.hash)(new_password, 10),
                }, {
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                // logging out user from all devices
                let device_securities = getUser === null || getUser === void 0 ? void 0 : getUser.devices.map((devices) => devices.uuid);
                let logOutPayload = {
                    type: "all",
                    user_uuid: getUser === null || getUser === void 0 ? void 0 : getUser.uuid,
                    device_securities,
                };
                yield AuthController.logOutUser(logOutPayload);
                return _super.sendSuccess.call(this, response, "Password updated successfully");
            }
            catch (error) {
                if (!(error === null || error === void 0 ? void 0 : error.HttpStatusCode)) {
                    return _super.sendError.call(this, response, error);
                }
                else {
                    return _super.sendError.call(this, response, "Unexpected error occurred");
                }
            }
        });
    }
    forgotPassword(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const req = request;
                const requestData = req.body;
                yield CaptchaService_1.CaptchaService.validateRequest(requestData, req);
                const { email } = requestData;
                const organizations = yield this.resolvePublicWebsiteSettings(req);
                if (!organizations) {
                    return _super.sendError.call(this, response, "Website settings not found.");
                }
                const normalizedWebsiteUuid = String((_a = organizations === null || organizations === void 0 ? void 0 : organizations.uuid) !== null && _a !== void 0 ? _a : "").trim();
                const resolvedCompanyUuid = yield this.resolvePublicCompanyUuidByEmail(email, normalizedWebsiteUuid);
                if (!resolvedCompanyUuid) {
                    return _super.sendError.call(this, response, "Email does not exist");
                }
                const getUser = yield User_1.default.findOne({
                    where: {
                        email: email,
                        company_uuid: resolvedCompanyUuid,
                    },
                    include: [
                        {
                            model: Company_1.default,
                            as: "company",
                            attributes: [
                                "uuid",
                                "amount",
                                "stripe_token",
                                "plan_uuid",
                                "db_name",
                                "website_uuid",
                            ],
                            where: {
                                website_uuid: normalizedWebsiteUuid,
                            },
                            required: true,
                        },
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            attributes: ["uuid"],
                            required: false,
                        },
                    ],
                });
                if (!getUser) {
                    return _super.sendError.call(this, response, "Email does not exist");
                }
                /* Check daily request limit (Start) */
                const now = (0, moment_1.default)();
                const dayStart = now.clone().startOf("day").toDate();
                const dayEnd = now.clone().endOf("day").toDate();
                const [dailyRequestCount, latestRequest] = yield Promise.all([
                    PasswordResetRequestLog_1.default.count({
                        where: {
                            user_uuid: getUser.uuid,
                            type: FORGOT_PASSWORD_REQUEST_TYPE,
                            created_at: {
                                [sequelize_1.Op.gte]: dayStart,
                                [sequelize_1.Op.lte]: dayEnd,
                            },
                        },
                    }),
                    PasswordResetRequestLog_1.default.findOne({
                        where: {
                            user_uuid: getUser.uuid,
                            type: FORGOT_PASSWORD_REQUEST_TYPE,
                        },
                        attributes: ["created_at"],
                        order: [["created_at", "DESC"]],
                    }),
                ]);
                if (dailyRequestCount >= FORGOT_PASSWORD_DAILY_LIMIT) {
                    return _super.sendError.call(this, response, "You have reached the password reset request limit for today. Please try again tomorrow.", null, 429);
                }
                if (latestRequest) {
                    const nextAllowedAt = (0, moment_1.default)(latestRequest.created_at).add(FORGOT_PASSWORD_COOLDOWN_MINUTES, "minutes");
                    if (nextAllowedAt.isAfter(now)) {
                        return _super.sendError.call(this, response, "Please wait 5 minutes before requesting another password reset link.", null, 429);
                    }
                }
                /* Check daily request limit (End) */
                /* Delete old tokens */
                yield VerificationToken_1.default.destroy({ where: { email: getUser.email } });
                const nowFormatted = (0, moment_1.default)().format("YYYY-MM-DD HH:mm:ss");
                const tokenString = `${nowFormatted}~${getUser.uuid}~${getUser.email}~forgot-password`;
                const token = yield CommonHelper_1.default.encrypt(tokenString);
                yield VerificationToken_1.default.create({
                    email: getUser.email,
                    token: token,
                    created_at: new Date(nowFormatted),
                });
                const getWebsiteUrl = yield CommonHelper_1.default.getWebsiteUrl(getUser.company.uuid);
                const verificationLink = `${getWebsiteUrl}/reset-password?token=${token}`;
                let device_securities = getUser === null || getUser === void 0 ? void 0 : getUser.devices.map((devices) => devices.uuid);
                // logging out user from all devices
                let logOutPayload = {
                    type: "all",
                    user_uuid: getUser === null || getUser === void 0 ? void 0 : getUser.uuid,
                    device_securities,
                };
                yield AuthController.logOutUser(logOutPayload);
                let notificationPayloadData = {
                    type: "forgot_password",
                    email_notification: {
                        subject: "Password Reset",
                        body: "FORGOT_PASSWORD_NOTIFICATION",
                        template: true,
                        data: {
                            name: `${getUser.first_name} ${getUser.last_name}`,
                            forgot_password_link: verificationLink
                        },
                    },
                    socket_notification: null,
                    sms_notification: null,
                };
                yield SmsController_1.SmsController.sendNotification(notificationPayloadData, getUser === null || getUser === void 0 ? void 0 : getUser.email, null, request, (_d = (_c = (_b = getUser === null || getUser === void 0 ? void 0 : getUser.company) === null || _b === void 0 ? void 0 : _b.uuid) !== null && _c !== void 0 ? _c : getUser === null || getUser === void 0 ? void 0 : getUser.company_uuid) !== null && _d !== void 0 ? _d : null);
                yield PasswordResetRequestLog_1.default.create({
                    user_uuid: getUser.uuid,
                    email: getUser.email,
                    type: FORGOT_PASSWORD_REQUEST_TYPE,
                });
                return _super.sendSuccess.call(this, response, "Mail sent successfully");
            }
            catch (error) {
                console.error("🚀 ~ AuthController ~ forgotPassword ~ error:", error);
                if (error === null || error === void 0 ? void 0 : error.HttpStatusCode) {
                }
                else {
                    return _super.sendError.call(this, response, error.message);
                }
            }
        });
    }
    verifyPassword(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request;
                const requestData = req.body;
                const { token, password } = requestData;
                let decryptedToken;
                try {
                    decryptedToken = yield CommonHelper_1.default.decrypt(token);
                }
                catch (error) {
                    return _super.sendError.call(this, response, `Invalid verification token. ${error === null || error === void 0 ? void 0 : error.message}`);
                }
                const tokenParts = decryptedToken.split("~");
                if (!tokenParts[1] || !tokenParts[3] || tokenParts[3] !== "forgot-password") {
                    return _super.sendError.call(this, response, `Invalid verification token`);
                }
                const [createdAt, userUuid, userEmail] = tokenParts;
                const user = yield User_1.default.findOne({
                    where: {
                        uuid: userUuid,
                        email: userEmail,
                    },
                });
                if (!user) {
                    return _super.sendError.call(this, response, `Invalid verification token for this email`);
                }
                const verificationToken = yield VerificationToken_1.default.findOne({
                    where: {
                        email: userEmail,
                        token,
                    }
                });
                const tokenCreationTime = (0, moment_1.default)(createdAt);
                const isExpired = tokenCreationTime.add(15, "minutes").isBefore((0, moment_1.default)());
                if (!verificationToken || isExpired) {
                    return _super.sendError.call(this, response, `Verification token expired`);
                }
                if (yield CommonHelper_1.default.isBreachedPassword(password)) {
                    return _super.sendError.call(this, response, "This password has been found in a data breach. Please choose a different password.");
                }
                yield User_1.default.update({ password: yield (0, bcryptjs_1.hash)(password, 10) }, { where: { uuid: userUuid } });
                yield VerificationToken_1.default.destroy({ where: { email: userEmail } });
                let notificationPayloadData = {
                    type: "password_reset_confirmation",
                    email_notification: {
                        subject: "Password Reset Confirmation",
                        body: "PASSWORD_RESET_CONFIRMATION_NOTIFICATION",
                        template: true,
                        data: {
                            name: `${user.first_name} ${user.last_name}`
                        },
                    },
                    socket_notification: null,
                    sms_notification: null,
                };
                yield SmsController_1.SmsController.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, request, (_a = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _a !== void 0 ? _a : null);
                return _super.sendSuccess.call(this, response, "Password changed successfully");
            }
            catch (error) {
                if (error === null || error === void 0 ? void 0 : error.HttpStatusCode) {
                    return _super.sendError.call(this, response, "Unexpected error occurred");
                }
                else {
                    return _super.sendError.call(this, response, error.message);
                }
            }
        });
    }
    updateUserSetting(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const req = request;
                const user = req === null || req === void 0 ? void 0 : req.auth;
                const requestData = req.body;
                const { key, value } = requestData;
                const checkUserExist = yield User_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                if (!checkUserExist) {
                    return _super.sendError.call(this, response, "User does not exist");
                }
                if (key === "notification_settings") {
                    /* One column, one shape: `users.notification_settings` is FLAT
                       (`{ voicemail: {...}, missed: {...}, ... }`). Older web builds post
                       the choices wrapped as `{ notification_settings: {...} }`; the
                       wrapper is peeled here so the column never carries it again. See
                       helpers/notificationSettings.ts for why. */
                    const flat = (0, notificationSettings_1.flattenNotificationSettings)(value);
                    if (!flat) {
                        return _super.sendError.call(this, response, "Notification settings must hold at least one event with its channels");
                    }
                    yield User_1.default.update({ notification_settings: flat }, { where: { uuid: user === null || user === void 0 ? void 0 : user.uuid } });
                    return _super.sendSuccess.call(this, response, "Setting updated successfully");
                }
                if (key === "call_forwarding") {
                    /* An outside-number row must never be stored switched on without a
                       dialable number: the switch would skip it and the person would
                       believe their mobile rings. See helpers/outsideNumberRows.ts. */
                    const normalised = (0, outsideNumberRows_1.normaliseForwardingRows)(value);
                    if (normalised.changed.length > 0) {
                        requestData.value = normalised.value;
                    }
                    let defaultCallerId = (_b = (_a = requestData.value) === null || _a === void 0 ? void 0 : _a.outgoing_calls) === null || _b === void 0 ? void 0 : _b.default_caller_id;
                    yield User_1.default.update({
                        caller_id: CommonHelper_1.default.sanitizePhoneNumber(defaultCallerId, false),
                    }, {
                        where: {
                            uuid: user === null || user === void 0 ? void 0 : user.uuid,
                        },
                    });
                }
                /* MCM_ADMIN_SCOPE_HARDENING_V1: a whole-blob settings save keeps the stored privileged keys. */
                if (key === "settings") {
                    const kept695 = (0, settingsPrivilege695_1.keepStoredPrivileged)(checkUserExist === null || checkUserExist === void 0 ? void 0 : checkUserExist.settings, requestData.value);
                    requestData.value = typeof requestData.value === "string" ? JSON.stringify(kept695) : kept695;
                }
                yield User_1.default.update({
                    [key]: requestData.value,
                }, {
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "Setting updated successfully");
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    static logOutUser(body) {
        return __awaiter(this, void 0, void 0, function* () {
            const { type, user_uuid, device_securities } = body;
            const normalizedUserUuid = String(user_uuid !== null && user_uuid !== void 0 ? user_uuid : "").trim();
            let whereCond = { user_uuid: normalizedUserUuid };
            if (type === "single") {
                whereCond = Object.assign(Object.assign({}, whereCond), { uuid: {
                        [sequelize_1.Op.in]: device_securities
                    } });
            }
            else if (type === "except_himself") {
                const sessionsToLogout = Array.isArray(device_securities) ? device_securities.filter(Boolean) : [];
                if (sessionsToLogout.length === 0) {
                    return {
                        success: 1,
                        message: "Logged out successfully",
                    };
                }
                whereCond = Object.assign(Object.assign({}, whereCond), { uuid: {
                        [sequelize_1.Op.in]: sessionsToLogout
                    } });
            }
            const getDeviceSecurities = yield DeviceSecurityModel_1.default.findAll({ where: whereCond });
            if (getDeviceSecurities.length) {
                yield SocketApiService_1.SocketApiService.callSocketApi("publish-event", "POST", getDeviceSecurities);
            }
            yield DeviceSecurityModel_1.default.destroy({ where: whereCond });
            const remainingDeviceCount = yield DeviceSecurityModel_1.default.count({ where: { user_uuid: normalizedUserUuid } });
            const mcmDutyDone = normalizedUserUuid && remainingDeviceCount === 0 ? yield require("../services/McmDutyAutoV1").signedOut(normalizedUserUuid) : false; /*MCM_GATEWAY_DUTY_AGENTS_V1 MCM_DUTY_STATE_V1 (Analytics fix P6): signed out of the last device - rows on duty / on break go Logged Out with a history row */
            if (mcmDutyDone) { /*MCM_GATEWAY_DUTY_AGENTS_V1: done by the duty rule */ }
            else if (normalizedUserUuid && remainingDeviceCount === 0) {
                const escapedUserUuid = normalizedUserUuid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                yield QueueAgentModel_1.default.updateMany({
                    $or: [
                        { "user_detail.user_uuid": normalizedUserUuid },
                        {
                            user_detail: {
                                $type: "string",
                                $regex: escapedUserUuid,
                            },
                        },
                    ],
                }, {
                    $set: {
                        status: "Logged Out",
                        state: "Logged Out",
                    },
                });
            }
            return {
                success: 1,
                message: "Logged out successfully",
            };
        });
    }
    resolvePublicWebsiteSettings(req) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const orgHeader = req.headers["x-org-id"];
            const normalizedOrgId = Array.isArray(orgHeader) ? String((_a = orgHeader[0]) !== null && _a !== void 0 ? _a : "").trim() : String(orgHeader !== null && orgHeader !== void 0 ? orgHeader : "").trim();
            if (normalizedOrgId) {
                return Organisation_1.default.findOne({
                    where: {
                        uuid: normalizedOrgId,
                    },
                });
            }
            const frontendDomain = String((_b = (0, websiteHelper_1.getFrontendDomain)(req)) !== null && _b !== void 0 ? _b : "").trim();
            if (!frontendDomain) {
                return null;
            }
            return Organisation_1.default.findOne({
                where: {
                    domain: frontendDomain,
                },
            });
        });
    }
    /* Hands the browser to Auth0. */
    ssoStart(req, res) {
        var _a;
        try {
            const { domain, clientId } = ssoCredentials();
            const website_uuid = String(((_a = req.query) === null || _a === void 0 ? void 0 : _a.website_uuid) || "");
            const state = Buffer.from(JSON.stringify({
                w: website_uuid,
                n: Math.random().toString(36).slice(2) + Date.now().toString(36),
            })).toString("base64");
            const params = new URLSearchParams({
                response_type: "code",
                client_id: clientId,
                redirect_uri: SSO_REDIRECT_URI,
                scope: "openid email profile",
                state,
            });
            return res.redirect(`https://${domain}/authorize?${params.toString()}`);
        }
        catch (error) {
            console.error("ssoStart error", (error === null || error === void 0 ? void 0 : error.message) || error);
            return res.redirect(`${SSO_FRONTEND_URL}/?sso_error=start_failed`);
        }
    }
    /* Where Auth0 returns. An authenticated person with no account here is sent
       to finish signing up rather than turned away. */
    ssoCallback(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const fe = SSO_FRONTEND_URL;
            try {
                const { domain, clientId, clientSecret } = ssoCredentials();
                const code = (_a = req.query) === null || _a === void 0 ? void 0 : _a.code;
                if (!code)
                    return res.redirect(`${fe}/?sso_error=missing_code`);
                let state = {};
                try {
                    state = JSON.parse(Buffer.from(String(((_b = req.query) === null || _b === void 0 ? void 0 : _b.state) || ""), "base64").toString("utf8"));
                }
                catch (_e) {
                    state = {};
                }
                let tokenResp;
                try {
                    tokenResp = yield axios_1.default.post(`https://${domain}/oauth/token`, {
                        grant_type: "authorization_code",
                        client_id: clientId,
                        client_secret: clientSecret,
                        code,
                        redirect_uri: SSO_REDIRECT_URI,
                    }, { headers: { "Content-Type": "application/json" } });
                }
                catch (error) {
                    console.error("sso token exchange", ((_c = error === null || error === void 0 ? void 0 : error.response) === null || _c === void 0 ? void 0 : _c.data) || (error === null || error === void 0 ? void 0 : error.message));
                    return res.redirect(`${fe}/?sso_error=token_exchange`);
                }
                const claims = ssoDecodeJwtPayload((_d = tokenResp === null || tokenResp === void 0 ? void 0 : tokenResp.data) === null || _d === void 0 ? void 0 : _d.id_token);
                const email = String((claims === null || claims === void 0 ? void 0 : claims.email) || "").trim().toLowerCase();
                if (!email)
                    return res.redirect(`${fe}/?sso_error=no_email`);
                const name = (claims === null || claims === void 0 ? void 0 : claims.name) || "";
                const toSignup = () => res.redirect(`${fe}/?sso_signup=${encodeURIComponent(ssoMakeSignupToken(email, name))}` +
                    `&email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`);
                const companyUuid = yield this.resolvePublicCompanyUuidByEmail(email, String(state.w || ""));
                if (!companyUuid)
                    return toSignup();
                const findUser = yield User_1.default.findOne({
                    where: { email, company_uuid: companyUuid },
                    attributes: ["uuid", "company_uuid", "extension", "status", "role"],
                });
                if (!findUser)
                    return toSignup();
                if (findUser.status !== "ACTIVE")
                    return res.redirect(`${fe}/?sso_error=inactive`);
                const token = (0, authHelper_1.generateToken)({ uuid: findUser.uuid });
                const clientIp = yield CommonHelper_1.default.getClientIp(req);
                yield saveDeviceSession({
                    companyUuid: findUser.company_uuid,
                    userUuid: findUser.uuid,
                    extension: findUser.extension,
                    clientIp,
                    userAgent: req.headers["user-agent"],
                    token,
                    deviceId: "sso-web",
                    version: "sso",
                    deviceToken: null,
                    deviceType: "W",
                    deviceTokenVoip: null,
                });
                return res.redirect(`${fe}/?sso_token=${encodeURIComponent(token)}`);
            }
            catch (error) {
                console.error("ssoCallback error", (error === null || error === void 0 ? void 0 : error.message) || error);
                return res.redirect(`${fe}/?sso_error=failed`);
            }
        });
    }
    /* Sends the browser to the company's own identity provider. Every failure
       redirects back to the sign-in page carrying a reason, because a blank
       redirect is impossible to support over the phone. */
    samlLogin(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const fe = SSO_FRONTEND_URL;
            try {
                const companyUuid = String(((_a = req.params) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "db_name"],
                });
                if (!company)
                    return res.redirect(`${fe}/?sso_error=unknown_company`);
                const sso = yield samlLoadTenantSecurity(company.db_name);
                if (!(sso === null || sso === void 0 ? void 0 : sso.enabled) || !sso.idp_sso_url || !sso.idp_certificate) {
                    return res.redirect(`${fe}/?sso_error=saml_not_configured`);
                }
                const client = samlBuildClient(sso, companyUuid);
                const url = yield client.getAuthorizeUrlAsync({}, {}, {});
                return res.redirect(url);
            }
            catch (error) {
                console.error("samlLogin error", error);
                return res.redirect(`${fe}/?sso_error=saml_start_failed`);
            }
        });
    }
    /* Where the identity provider posts the signed assertion back. */
    samlAcs(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const fe = SSO_FRONTEND_URL;
            try {
                const companyUuid = String(((_a = req.params) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "db_name"],
                });
                if (!company)
                    return res.redirect(`${fe}/?sso_error=unknown_company`);
                const sso = yield samlLoadTenantSecurity(company.db_name);
                if (!(sso === null || sso === void 0 ? void 0 : sso.enabled) || !sso.idp_sso_url || !sso.idp_certificate) {
                    return res.redirect(`${fe}/?sso_error=saml_not_configured`);
                }
                const client = samlBuildClient(sso, companyUuid);
                let profile;
                try {
                    const result = yield client.validatePostResponseAsync(req.body || {});
                    profile = result === null || result === void 0 ? void 0 : result.profile;
                }
                catch (error) {
                    console.error("saml assertion validation failed", error === null || error === void 0 ? void 0 : error.message);
                    return res.redirect(`${fe}/?sso_error=saml_invalid_assertion`);
                }
                const email = String((profile === null || profile === void 0 ? void 0 : profile.email) || (profile === null || profile === void 0 ? void 0 : profile.nameID) || "").trim().toLowerCase();
                if (!email)
                    return res.redirect(`${fe}/?sso_error=saml_no_email`);
                let findUser = yield User_1.default.findOne({
                    where: { email, company_uuid: companyUuid },
                    attributes: ["uuid", "company_uuid", "extension", "status"],
                });
                if (!findUser) {
                    /* This company already configured its own SAML IdP, so it is an
                       existing, already-paying tenant - a first-time login from that
                       IdP is a new EMPLOYEE, not a new CUSTOMER. Provision them under
                       the existing company instead of sending them to buy a plan. */
                    try {
                        findUser = yield samlJitProvision(company, email, (profile === null || profile === void 0 ? void 0 : profile.displayName) || "");
                    }
                    catch (provisionError) {
                        console.error("samlJitProvision failed", provisionError === null || provisionError === void 0 ? void 0 : provisionError.message);
                        return res.redirect(`${fe}/?sso_error=saml_provision_failed`);
                    }
                }
                if (findUser.status !== "ACTIVE")
                    return res.redirect(`${fe}/?sso_error=inactive`);
                const token = (0, authHelper_1.generateToken)({ uuid: findUser.uuid });
                const clientIp = yield CommonHelper_1.default.getClientIp(req);
                yield saveDeviceSession({
                    companyUuid: findUser.company_uuid,
                    userUuid: findUser.uuid,
                    extension: findUser.extension,
                    clientIp,
                    userAgent: req.headers["user-agent"],
                    token,
                    deviceId: "saml-web",
                    version: "saml",
                    deviceToken: null,
                    deviceType: "W",
                    deviceTokenVoip: null,
                });
                return res.redirect(`${fe}/?sso_token=${encodeURIComponent(token)}`);
            }
            catch (error) {
                console.error("samlAcs error", error);
                return res.redirect(`${fe}/?sso_error=saml_failed`);
            }
        });
    }
    /* The service-provider metadata an administrator uploads to their IdP. */
    samlMetadata(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const companyUuid = String(((_a = req.params) === null || _a === void 0 ? void 0 : _a.company_uuid) || "");
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "db_name"],
                });
                if (!company)
                    return res.status(404).send("unknown company");
                const sso = (yield samlLoadTenantSecurity(company.db_name)) || {};
                const client = samlBuildClient({ idp_sso_url: sso.idp_sso_url || "", idp_certificate: sso.idp_certificate || "" }, companyUuid);
                res.set("Content-Type", "application/xml");
                return res.status(200).send(client.generateServiceProviderMetadata(null, null));
            }
            catch (error) {
                console.error("samlMetadata error", error);
                return res.status(500).send("metadata error");
            }
        });
    }
    /* Asked by the sign-in page before it shows a password box: does this email
       belong to a company, and does that company sign in by SAML or by OIDC? */
    ssoResolve(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const email = String(((_a = req.query) === null || _a === void 0 ? void 0 : _a.email) || "").trim().toLowerCase();
                const websiteUuid = String(((_b = req.query) === null || _b === void 0 ? void 0 : _b.website_uuid) || "");
                if (!email)
                    return res.status(400).json({ success: false, message: "email required" });
                const companyUuid = yield this.resolvePublicCompanyUuidByEmail(email, websiteUuid);
                if (!companyUuid)
                    return res.status(200).json({ success: true, found: false });
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "db_name"],
                });
                const sso = company ? yield samlLoadTenantSecurity(company.db_name) : null;
                if ((sso === null || sso === void 0 ? void 0 : sso.enabled) && sso.idp_sso_url && sso.idp_certificate) {
                    return res
                        .status(200)
                        .json({ success: true, found: true, method: "saml", company_uuid: companyUuid });
                }
                return res.status(200).json({ success: true, found: true, method: "oidc" });
            }
            catch (error) {
                console.error("ssoResolve error", error);
                return res.status(500).json({ success: false, message: "resolve failed" });
            }
        });
    }
    resolvePublicCompanyUuidByEmail(email, websiteUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedEmail = String(email !== null && email !== void 0 ? email : "").trim();
            const normalizedWebsiteUuid = String(websiteUuid !== null && websiteUuid !== void 0 ? websiteUuid : "").trim();
            if (!normalizedEmail) {
                return null;
            }
            const users = yield User_1.default.findAll({
                where: {
                    email: normalizedEmail,
                },
                attributes: ["company_uuid"],
                raw: true,
            });
            if (users.length === 0) {
                return null;
            }
            const companyUuids = Array.from(new Set(users.map((user) => { var _a; return String((_a = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _a !== void 0 ? _a : "").trim(); }).filter(Boolean)));
            if (companyUuids.length === 1) {
                return companyUuids[0];
            }
            if (!normalizedWebsiteUuid) {
                return null;
            }
            const company = yield Company_1.default.findOne({
                where: {
                    uuid: {
                        [sequelize_1.Op.in]: companyUuids,
                    },
                    website_uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid"],
                raw: true,
            });
            return (company === null || company === void 0 ? void 0 : company.uuid) ? String(company.uuid).trim() : null;
        });
    }
    resolvePublicCompanyUuidByPhone(phone, websiteUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
            const normalizedWebsiteUuid = String(websiteUuid !== null && websiteUuid !== void 0 ? websiteUuid : "").trim();
            if (!normalizedPhone) {
                return null;
            }
            const users = yield User_1.default.findAll({
                where: {
                    phone: normalizedPhone,
                },
                attributes: ["company_uuid"],
                raw: true,
            });
            if (users.length === 0) {
                return null;
            }
            const companyUuids = Array.from(new Set(users.map((user) => { var _a; return String((_a = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _a !== void 0 ? _a : "").trim(); }).filter(Boolean)));
            if (companyUuids.length === 1) {
                return companyUuids[0];
            }
            if (!normalizedWebsiteUuid) {
                return null;
            }
            const company = yield Company_1.default.findOne({
                where: {
                    uuid: {
                        [sequelize_1.Op.in]: companyUuids,
                    },
                    website_uuid: normalizedWebsiteUuid,
                },
                attributes: ["uuid"],
                raw: true,
            });
            return (company === null || company === void 0 ? void 0 : company.uuid) ? String(company.uuid).trim() : null;
        });
    }
    validateLoginWebsiteAccess(req, companyWebsiteUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const frontendDomain = String((_a = (0, websiteHelper_1.getFrontendDomain)(req)) !== null && _a !== void 0 ? _a : "").trim();
            if (!frontendDomain) {
                return null;
            }
            const websiteSettings = yield Organisation_1.default.findOne({
                where: {
                    domain: frontendDomain,
                },
                attributes: ["uuid", "status"],
            });
            if (!websiteSettings) {
                return "Website settings not found.";
            }
            if (Number((_b = websiteSettings.status) !== null && _b !== void 0 ? _b : 1) !== 1) {
                return "This website is currently inactive. Please contact your administrator.";
            }
            const normalizedCompanyWebsiteUuid = String(companyWebsiteUuid !== null && companyWebsiteUuid !== void 0 ? companyWebsiteUuid : "").trim();
            const normalizedRequestedWebsiteUuid = String((_c = websiteSettings.uuid) !== null && _c !== void 0 ? _c : "").trim();
            if (!normalizedCompanyWebsiteUuid || normalizedCompanyWebsiteUuid !== normalizedRequestedWebsiteUuid) {
                return "This account does not exist.";
            }
            return null;
        });
    }
}
exports.default = AuthController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
/*MCM_LOGIN_SIP_AFTER_OTP_CUT 730a58f81f6d*/
