import { DID_WW_URL } from "@/config/wwConfig";
import { dbNameForCompany, readCompanySection, mfaRuleFrom } from "@/lib/companySection";
import CustomRole from "@/models/CustomRole";
import CommonHelper from "@/helpers/CommonHelper";
import { WW_HEADER } from "@/helpers/didHelper";
import {
    createCustomer,
    createPaymentIntent,
    saveCard,
} from "@/helpers/stripeHelper";
import { createCredentials } from "@/helpers/stunHelper";
import { flattenNotificationSettings } from "@/helpers/notificationSettings";
import { normaliseForwardingRows } from "@/helpers/outsideNumberRows";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { checkIpAllowlist } from "@/services/IpAllowlistService";
import { ipAllowlistEnforcementEnabled } from "@/middlewares/ipAllowlistFeatureFlag";

import Billing from "@/models/Billing";
import Card from "@/models/Card";
import CompanyLicense from "@/models/CompanyLicense";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import DIDNumber from "@/models/DIDNumber";
import OmaniChannel from "@/models/OmniChannel";
import Otp from "@/models/Otp";
import PasswordResetRequestLog from "@/models/PasswordResetRequestLog";
import Plan from "@/models/Plan";
import Role from "@/models/Role";
import VerificationToken from "@/models/VerificationToken";
import Webhook from "@/models/WebhookModel";
import { SocketApiService } from "@/services/SocketApiService";
import TenantDatabaseService from "@/services/TenantDatabaseService";
import { addDays, formatDate } from "@/utils";
import axios, { AxiosResponse } from "axios";
import { compare, genSalt, hash } from "bcryptjs";
import { Request, Response } from "express";
import { ValidationError } from "joi";
import moment from "moment";
import nodemailer from "nodemailer";
import { Op, Transaction, UniqueConstraintError, WhereOptions } from "sequelize";
import Stripe from "stripe";
import { sequelize } from "../config/database";
import {
    generatePassword,
    generateToken,
    generateSignupToken,
    validatePassword,
} from "../helpers/authHelper";
import { sendSuccess } from "../helpers/responseHelper";
import { CreatedByEnum2, UserCompanyAttribute } from "../interfaces/IUser";
import Company from "../models/Company";
import Site from "../models/Site";
import User from "../models/User";
import AUTH from "../responses/authResponse";
import USER from "../responses/userResponse";
import { signupUser } from "../validators/UserValidator";
import BaseController from "./BaseController";
import { SmsController } from "./SmsController";
import { getFrontendDomain } from "@/helpers/websiteHelper";
import WebsiteSettings from "@/models/Admin/Organisation";
import { VideoApiService } from "@/services/VideoApiService";
import QueueAgentModel from "@/models/QueueAgentModel";
import { NotificationApiService } from "@/services/NotificationApiService";
import { CaptchaService } from "@/services/CaptchaService";
import { AlertService } from "@/services/alerts/AlertService";

const DEFAULT_MAX_CONCURRENT_LOGINS = 3;
const MAX_CONCURRENT_LOGINS = Math.max(1, Number.parseInt(String(process.env.MAX_CONCURRENT_LOGINS ?? DEFAULT_MAX_CONCURRENT_LOGINS), 10) || DEFAULT_MAX_CONCURRENT_LOGINS);
const FORGOT_PASSWORD_REQUEST_TYPE = "forgot_password";
const FORGOT_PASSWORD_DAILY_LIMIT = 3;
const FORGOT_PASSWORD_COOLDOWN_MINUTES = 5;
const AUTH_SECURITY_SERVICE = "mycountrymobile-api";

type DeviceSessionInput = {
    companyUuid: string | null | undefined;
    userUuid: string | null | undefined;
    extension: number | null | undefined;
    clientIp: string | null | undefined;
    userAgent: string;
    token: string;
    deviceId: string | null | undefined;
    version?: string | null;
    deviceToken?: string | null;
    deviceType?: string | null;
    deviceTokenVoip?: string | null;
};

const saveDeviceSession = async ({
    companyUuid,
    userUuid,
    extension,
    clientIp,
    userAgent,
    token,
    deviceId,
    version,
    deviceToken,
    deviceType,
    deviceTokenVoip,
}: DeviceSessionInput) => {
    const normalizedUserUuid = String(userUuid ?? "").trim();
    const normalizedDeviceId = String(deviceId ?? "").trim() || null;
    const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(deviceType ?? "").trim().toUpperCase())
        ? String(deviceType ?? "").trim().toUpperCase()
        : "W") as "A" | "I" | "W" | "D";

    if (!normalizedUserUuid) {
        throw new Error("Cannot save a device session without a user UUID.");
    }

    const encryptedToken = await CommonHelper.encrypt(token);

    const existingDeviceSession = normalizedDeviceId
        ? await DeviceSecurity.findOne({
            where: {
                user_uuid: normalizedUserUuid,
                device_id: normalizedDeviceId,
            },
            order: [["created_at", "DESC"]],
        })
        : null;

    const sessionValues: any = {
        company_uuid: companyUuid ?? null,
        user_uuid: normalizedUserUuid,
        extension: extension ?? null,
        ip_address: clientIp ?? null,
        user_agent: userAgent,
        token: encryptedToken,
        device_id: normalizedDeviceId,
        created_at: new Date(),
    };

    if (version !== undefined) sessionValues.version = version;
    if (deviceToken !== undefined) sessionValues.device_token = deviceToken;
    if (deviceType !== undefined) sessionValues.device_type = normalizedDeviceType;
    if (deviceTokenVoip !== undefined) sessionValues.device_token_voip = deviceTokenVoip;

    if (existingDeviceSession) {
        await existingDeviceSession.update(sessionValues);

        await DeviceSecurity.destroy({
            where: {
                user_uuid: normalizedUserUuid,
                device_id: normalizedDeviceId,
                uuid: {
                    [Op.ne]: existingDeviceSession.uuid,
                },
            },
        });
    } else {
        await DeviceSecurity.create({
            ...sessionValues,
            version: version ?? null,
            device_token: deviceToken ?? null,
            device_type: normalizedDeviceType,
            device_token_voip: deviceTokenVoip ?? null,
        });
    }

    const activeSessions = await DeviceSecurity.findAll({
        where: {
            user_uuid: normalizedUserUuid,
        },
        attributes: ["uuid"],
        order: [["created_at", "DESC"]],
    });
    if (activeSessions.length > MAX_CONCURRENT_LOGINS) {
        const staleSessionUuids = activeSessions
            .slice(MAX_CONCURRENT_LOGINS)
            .map((session: any) => String(session?.uuid ?? "").trim())
            .filter(Boolean);
        if (staleSessionUuids.length > 0) {
            await DeviceSecurity.destroy({
                where: {
                    uuid: {
                        [Op.in]: staleSessionUuids,
                    },
                },
            });
        }
    }
};

const buildAuthBlockedMessage = (retryAfterSeconds?: number | null) =>
    retryAfterSeconds && retryAfterSeconds > 0
        ? `Too many attempts. Please try again after ${retryAfterSeconds} seconds`
        : "Too many attempts. Please try again later";

const buildAuthAlertContext = (
    clientIp: string,
    payload?: Record<string, any>,
    user?: any,
    scopeCountry?: string | null,
) => ({
    scopeType: "ip",
    scopeValue: clientIp || payload?.email || "unknown",
    scopeCountry: scopeCountry || null,
    userUuid: user?.uuid || null,
    companyUuid: user?.company_uuid || null,
    payload: {
        ip_address: clientIp,
        ...(payload || {}),
    },
});

const buildAuthSecurityBlock = (
    result: any,
    fallbackMessage = "Too many attempts.",
) => {
    const retryAfterSeconds =
        Number(result?.retryAfterSeconds || result?.activeBlock?.retry_after_seconds || 0) || null;

    return {
        statusCode: Number(result?.statusCode || result?.status || 429) || 429,
        message:
            result?.message ||
            buildAuthBlockedMessage(retryAfterSeconds) ||
            fallbackMessage,
        retryAfterSeconds,
    };
};

const checkAuthActionBlock = async (
    ruleKey: string,
    context: any,
) => {
    const blockResult = await AlertService.checkActionBlock(
        ruleKey,
        context,
    );

    if (blockResult?.isBlocked) {
        return buildAuthSecurityBlock(blockResult);
    }

    return null;
};

const evaluateAuthAction = async (
    ruleKey: string,
    context: any,
    options?: {
        notifyUserUuid?: string | null;
        logPrefix?: string;
    },
) => {
    const actionResult = await AlertService.evaluateAction(
        ruleKey,
        context,
        AUTH_SECURITY_SERVICE,
    );

    if (actionResult?.shouldNotify && options?.notifyUserUuid) {
        CommonHelper.sendSecurityAlertNotification(
            actionResult.alert,
            options.notifyUserUuid,
            {
                actionPath: actionResult?.rule?.actionPath,
            },
        ).catch((notificationError: any) => {
            console.error(
                `${options?.logPrefix || "AuthController ~ security alert"} ~ notification error:`,
                notificationError,
            );
        });
    }

    if (actionResult?.actionTriggered) {
        return buildAuthSecurityBlock(actionResult);
    }

    return null;
};

const sendAuthSecurityBlockResponse = (res: Response, blockResult: any) => {
    const response: any = {
        success: false,
        message: blockResult.message,
    };

    if (blockResult.retryAfterSeconds) {
        response.retry_after_seconds = blockResult.retryAfterSeconds;
    }

    return res.status(blockResult.statusCode || 429).json(response);
};

const ingestSignupDuplicateAttempt = async (
    req: Request,
    signupData: any,
    existingUser: any,
) => {
    try {
        const clientIp = await CommonHelper.getClientIp(req);
        const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
        const phone = CommonHelper.sanitizePhoneNumber(signupData?.phone);
        const email = String(signupData?.email ?? "").trim().toLowerCase();

        await AlertService.ingestSignal("signup_duplicate_attempt", {
            scopeType: phone ? "phone" : "ip",
            scopeValue: phone || clientIp || "unknown",
            scopeCountry,
            userUuid: existingUser?.uuid || null,
            companyUuid: existingUser?.company_uuid || null,
            payload: {
                email,
                phone,
                ip_address: clientIp,
                device_id: String(req.body?.device_id || "").trim() || null,
                website_uuid: String(req.body?.website_uuid || "").trim() || null,
            },
        });
    } catch (error: any) {
        console.error("AuthController ~ ingestSignupDuplicateAttempt ~ error:", error);
    }
};

const validateSignupOtpVerification = async (
    req: Request,
    signupData: any,
) => {
    const email = String(signupData?.email ?? req.body?.email ?? "").trim().toLowerCase();

    if (!email) {
        return null;
    }

    const clientIp = await CommonHelper.getClientIp(req);
    const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
    const deviceId = String(req.body?.device_id || "").trim();
    const signupOtpContext = buildAuthAlertContext(clientIp, {
        email,
        device_id: deviceId || null,
        channel: "signup_verify_otp",
    }, undefined, scopeCountry);
    const signupOtpBlock = await checkAuthActionBlock(
        "otp_verification_ip_velocity",
        signupOtpContext,
    );

    if (signupOtpBlock) {
        return signupOtpBlock;
    }

    const otpWhere: any = {
        otp_receiver: email,
        verified: 1,
        expiry_time: {
            [Op.gt]: new Date(),
        },
    };

    if (deviceId) {
        otpWhere.device_id = deviceId;
    }

    const verifiedSignupOtp = await Otp.findOne({
        where: otpWhere,
        order: [["id", "DESC"]],
    });

    if (verifiedSignupOtp) {
        return null;
    }

    const signupOtpEvaluation = await evaluateAuthAction(
        "otp_verification_ip_velocity",
        {
            ...signupOtpContext,
            payload: {
                ...signupOtpContext.payload,
                reason: "signup_otp_validation_failed",
            },
        },
    );

    return (
        signupOtpEvaluation || {
            statusCode: 410,
            message: "Session expired. Please reload the page and verify again.",
            retryAfterSeconds: null,
        }
    );
};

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

const SAML_SP_BASE =
    process.env.SAML_SP_BASE_URL || "https://api2.mycountrymobile.com/api/auth/sso/saml";
const SSO_FRONTEND_URL =
    process.env.SSO_FRONTEND_URL || "https://unified.mycountrymobile.com";

interface ISamlTenantSso {
    enabled?: boolean;
    idp_sso_url?: string;
    idp_certificate?: string;
}

/* Reads the tenant's own database. A short-lived connection per call rather
   than a pool: this runs only on a sign-in redirect, never on the call path. */
const samlLoadTenantSecurity = async (dbName: string | null): Promise<ISamlTenantSso | null> => {
    if (!dbName) return null;
    const conn = new SamlSequelize(dbName, process.env.DB_USER || "", process.env.DB_PASSWORD || "", {
        host: process.env.DB_HOST || "localhost",
        dialect: "mysql",
        port: Number(process.env.DB_PORT),
        logging: false,
    });
    try {
        const [rows]: any = await conn.query(
            "SELECT `settings` FROM `company_settings` WHERE `section` = 'company_security' LIMIT 1",
        );
        await conn.close();
        if (!rows || !rows[0]) return null;
        const raw = rows[0].settings;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        return (parsed && parsed.sso) || null;
    } catch (error) {
        try {
            await conn.close();
        } catch {
            /* the connection was already gone; nothing to close */
        }
        return null;
    }
};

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

const mfaIsAdmin = async (person: any): Promise<boolean> => {
    const role = String(person?.role || "").trim().toUpperCase();
    if (MFA_ADMIN_ROLES.includes(role) || role.includes("ADMIN")) return true;
    let roleUuid = person?.role_uuid;
    let customRoleUuid = person?.custom_role_uuid;
    if (customRoleUuid === undefined) {
        const row: any = await User.findOne({
            where: { uuid: String(person.uuid) },
            attributes: ["role_uuid", "custom_role_uuid"],
            raw: true,
        });
        roleUuid = row?.role_uuid;
        customRoleUuid = row?.custom_role_uuid;
    }
    if (roleUuid) {
        const r: any = await Role.findOne({ where: { uuid: String(roleUuid) }, attributes: ["name"], raw: true });
        if (String(r?.name || "").toUpperCase().includes("ADMIN")) return true;
    }
    if (customRoleUuid) {
        const c: any = await CustomRole.findOne({ where: { uuid: String(customRoleUuid) }, attributes: ["name"], raw: true });
        if (String(c?.name || "").toUpperCase().includes("ADMIN")) return true;
    }
    return false;
};

/* true = the second factor may be skipped (today's behaviour); false = the
   emailed code must be completed. Never throws. */
const mfaSecondFactorSkipAllowed = async (person: any, where: string): Promise<boolean> => {
    try {
        if (!person?.uuid) return true;
        const dbName = await dbNameForCompany(String(person.company_uuid || ""));
        if (!dbName) return false; // OTP for everyone (18 Sep 2026)
        const security = await readCompanySection(dbName, String(person.company_uuid), "company_security", String(person.uuid));
        const rule = mfaRuleFrom(security);
        // OTP for everyone (18 Sep 2026): only a listed, non-admin exemption skips it.
        if (rule.exempt_user_uuids.includes(String(person.uuid))) {
            if (await mfaIsAdmin(person)) {
                console.warn(`[MFA_REQUIRED] exemption ignored, admin cannot be exempted at=${where} user=${person.uuid} role=${person.role || ""} db=${dbName}`);
                return false;
            }
            return true;
        }
        console.warn(`[MFA_REQUIRED] second factor kept at=${where} user=${person.uuid} db=${dbName}`);
        return false;
    } catch (error: any) {
        console.error(`[MFA_REQUIRED] check failed, keeping the second factor at=${where}: ${error?.message || error}`);
        return false;
    }
};

/* /send-otp runs before there is a session: every account with this email
   must allow the skip, or the code is sent. */
const mfaSkipAllowedForEmail = async (email: string): Promise<boolean> => {
    try {
        const people: any[] = await User.findAll({
            where: { email: String(email || "").trim().toLowerCase() },
            attributes: ["uuid", "company_uuid", "role", "role_uuid", "custom_role_uuid"],
            raw: true,
            limit: 5,
        });
        if (!people?.length) return true;
        for (const person of people) {
            if (!(await mfaSecondFactorSkipAllowed(person, "send-otp"))) return false;
        }
        return true;
    } catch (error: any) {
        console.error(`[MFA_REQUIRED] lookup failed, keeping the second factor at=send-otp: ${error?.message || error}`);
        return false;
    }
};

/* ── My Account > Security: the two-step answer WITH its reason (15 Sep 2026)
   The "Two-step sign-in" card must never disagree with sign-in, so `enforced`
   is exactly what /send-otp decides for this email: every account under the
   address, the same helper, the same cached rule, unreadable = enforced.
   `required` is the caller's own company rule read through the same reader,
   so the card can tell "off" from "on, but you are on the exception list".
   Never throws: any failure reports the code as required, like sign-in.
   Production runs this as backend-patches/default-api/patch_trusted_devices_two_step.py. */
export const mfaTwoStepForUser = async (
    user: any,
): Promise<{ enforced: boolean; required: boolean; exempt: boolean; unreadable: boolean }> => {
    try {
        const email = String(user?.email || "").trim().toLowerCase();
        const enforced = email
            ? !(await mfaSkipAllowedForEmail(email))
            : !(await mfaSecondFactorSkipAllowed(user, "security-page"));
        let required = false;
        let unreadable = false;
        const dbName = await dbNameForCompany(String(user?.company_uuid || ""));
        if (dbName) {
            try {
                const security = await readCompanySection(dbName, String(user.company_uuid), "company_security", String(user.uuid));
                required = true;
            } catch (readErr: any) {
                console.error(`[MFA_REQUIRED] security-page rule unreadable db=${dbName}: ${readErr?.message || readErr}`);
                unreadable = true;
                required = true;
            }
        }
        return { enforced, required, exempt: required && !enforced, unreadable };
    } catch (error: any) {
        console.error(`[MFA_REQUIRED] security-page check failed, reporting the second factor as kept: ${error?.message || error}`);
        return { enforced: true, required: true, exempt: false, unreadable: true };
    }
};

const samlBuildClient = (sso: ISamlTenantSso, companyUuid: string): any =>
    new NodeSAML({
        callbackUrl: `${SAML_SP_BASE}/${companyUuid}/acs`,
        entryPoint: sso.idp_sso_url,
        issuer: `${SAML_SP_BASE}/${companyUuid}/metadata`,
        idpCert: sso.idp_certificate,
        wantAssertionsSigned: false,
        identifierFormat: null,
        disableRequestedAuthnContext: true,
    });

const samlNextExtension = async (companyUuid: string): Promise<number> => {
    const maxExt = await User.max("extension", { where: { company_uuid: companyUuid } });
    const highest = Number(maxExt);
    return (Number.isFinite(highest) && highest > 0 ? highest : 99) + 1;
};

const samlJitProvision = async (company: any, email: string, displayName: string): Promise<any> => {
    const { v4: uuidv4 } = require("uuid");
    const parts = String(displayName || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    return User.create({
        uuid: uuidv4(),
        company_uuid: company.uuid,
        email,
        first_name: parts[0] || email.split("@")[0],
        last_name: parts.slice(1).join(" ") || "",
        extension: await samlNextExtension(company.uuid),
        role: "AGENT",
        status: "ACTIVE",
        auth_provider: "saml",
    } as any);
};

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
const SSO_REDIRECT_URI =
    process.env.SSO_REDIRECT_URI || "https://api2.mycountrymobile.com/api/auth/sso/callback";

interface ISsoCredentials {
    domain: string;
    clientId: string;
    clientSecret: string;
}

const ssoCredentials = (): ISsoCredentials => {
    const missing = ["AUTH0_DOMAIN", "AUTH0_CLIENT_ID", "AUTH0_CLIENT_SECRET"].filter(
        (key) => !String(process.env[key] || "").trim(),
    );
    if (missing.length) {
        throw new Error(`SSO is not configured: ${missing.join(", ")} not set`);
    }
    return {
        domain: String(process.env.AUTH0_DOMAIN).trim(),
        clientId: String(process.env.AUTH0_CLIENT_ID).trim(),
        clientSecret: String(process.env.AUTH0_CLIENT_SECRET).trim(),
    };
};

const ssoDecodeJwtPayload = (token: string): any => {
    try {
        const parts = String(token || "").split(".");
        if (parts.length < 2) return null;
        let body = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (body.length % 4) body += "=";
        return JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    } catch {
        return null;
    }
};

/* A short-lived token that lets somebody Auth0 authenticated, but who has no
   account here, finish signing up without proving their email a second time. */
const ssoMakeSignupToken = (email: string, name: string): string => {
    const crypto = require("crypto");
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const data =
        encode({ alg: "HS256", typ: "JWT" }) +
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

export default class AuthController extends BaseController {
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
    }
    //REMOVE
    public static getPlanLabel(duration: number): string {
        const durationMap: Record<number, string> = {
            1: "MONTHLY",
            3: "QUARTERLY",
            6: "HALF-YEARLY",
            12: "YEARLY",
        };
        return durationMap[duration] || "UNKNOWN";
    }

    public async login(req: Request, res: Response): Promise<object> {
        const userAgent = req?.headers["user-agent"] || "Unknown";
        await CaptchaService.validateRequest(req.body, req);
        const {
            email = null,
            phone = null,
            password,
            user_agent,
            ip_address,
            version,
            device_id,
            device_token,
            device_type,
            device_token_voip,
        } = req.body;
        let where: any = {};
        const clientIp = await CommonHelper.getClientIp(req);
        const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
        const normalizedLoginEmail = email ? String(email).trim().toLowerCase() : null;
        const normalizedLoginPhone = phone ? CommonHelper.sanitizePhoneNumber(phone) : null;
        const buildLoginPayload = (reason?: string) => ({
            email: normalizedLoginEmail,
            phone: normalizedLoginPhone,
            device_id,
            channel: "login",
            ...(reason ? { reason } : {}),
        });
        const evaluateLoginFailure = async (reason: string, user?: any) =>
            evaluateAuthAction(
                "user_login_failure_velocity",
                buildAuthAlertContext(clientIp, buildLoginPayload(reason), user, scopeCountry),
            );

        if (email) {
            const organizations = await this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return super.sendError(res, "Website settings not found.");
            }

            const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
            const resolvedCompanyUuid = await this.resolvePublicCompanyUuidByEmail(email, normalizedWebsiteUuid);
            if (!resolvedCompanyUuid) {
                const loginFailureEvaluation = await evaluateLoginFailure("email_not_found");
                if (loginFailureEvaluation) {
                    return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
                }

                return super.sendLoginError(res, `The email ${email} was not found`);
            }

            where = {
                email,
                company_uuid: resolvedCompanyUuid,
            };
        }
        if (phone) {
            const organizations = await this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return super.sendError(res, "Website settings not found.");
            }

            const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
            const resolvedCompanyUuid = await this.resolvePublicCompanyUuidByPhone(phone, normalizedWebsiteUuid);
            if (!resolvedCompanyUuid) {
                const loginFailureEvaluation = await evaluateLoginFailure("phone_not_found");
                if (loginFailureEvaluation) {
                    return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
                }

                return super.sendLoginError(res, `The phone ${phone} was not found`);
            }

            where = {
                phone: CommonHelper.sanitizePhoneNumber(phone),
                company_uuid: resolvedCompanyUuid,
            };
        }

        const findUser = await User.findOne({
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
            const loginContext = buildAuthAlertContext(
                clientIp,
                buildLoginPayload(),
                findUser,
                scopeCountry,
            );
            const loginBlock = await checkAuthActionBlock(
                "user_login_failure_velocity",
                loginContext,
            );
            if (loginBlock) {
                return sendAuthSecurityBlockResponse(res, loginBlock);
            }
            
            const validatePsw = await validatePassword(password, findUser.password);
            if (validatePsw) {
                const findCompany: any = await Company.findOne({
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
                    return super.sendError(res, "Company details not found.");
                }

                if (ipAllowlistEnforcementEnabled()) {
                    const allowlistResult = await checkIpAllowlist({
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
                            message:
                                "Sign-in is not allowed from this network. Contact your admin if this is unexpected.",
                            error: { code: "IP_NOT_ALLOWED" },
                        });
                    }
                }

                const loginWebsiteError = await this.validateLoginWebsiteAccess(
                    req,
                    findCompany?.website_uuid,
                );
                if (loginWebsiteError) {
                    return super.sendError(res, loginWebsiteError);
                }

                const isCompanyPlanExpired =
                    findCompany && findCompany.plan_status === "EXPIRED";
                const isCompanyInactive =
                    findCompany && findCompany.plan_status === "INACTIVE";
                if (isCompanyInactive) {
                    return super.sendError(
                        res,
                        "Your company is currently inactive. Please contact your administrator.",
                    );
                } else if (isCompanyPlanExpired) {
                    if (findUser.role === "ADMIN") {
                        const restrictedToken = generateToken({
                            uuid: findUser.uuid,
                            access_scope: "PLAN_RENEW",
                        });
                        await saveDeviceSession({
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
                        return super.sendError(
                            res,
                            "Your current plan is no longer active. Please renew to avoid service interruptions.",
                            {
                                plan_payment_pending: true,
                                restricted_access: true,
                                token: restrictedToken,
                            },
                        );
                    }
                    return super.sendError(
                        res,
                        "Your current plan is no longer active. Please renew to avoid service interruptions.",
                    );
                } else if (findUser?.status !== "ACTIVE") {
                    return super.sendError(
                        res,
                        "Your account is not active. Please contact support or activate your account to continue.",
                    );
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
                const findRole = await Role.findOne({
                    where: {
                        name: findUser.role,
                    },
                    attributes: ["permission"],
                });

                let domain: string =
                    (findCompany?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";
                let sip_credentials: any = createCredentials(
                    findUser?.extension ?? 0,
                );
                sip_credentials = {
                    ...sip_credentials,
                    extension: findUser?.extension ?? "",
                    password: findUser?.password ?? "",
                    domain,
                    caller_id: findUser?.caller_id,
                };
                let planInfo: any = await Plan.findOne({
                    where: {
                        uuid: findCompany?.plan_uuid,
                    },
                    attributes: ["cost"],
                });
                let plan_start_date: any = formatDate();
                let plan_expiration_date: any = addDays(
                    plan_start_date,
                    findCompany?.plan_duration === 12
                        ? 360
                        : (findCompany?.plan_duration ?? 1) * 30,
                );
                // Below code need to be removed
                const plan_label = AuthController.getPlanLabel(
                    Number(findCompany?.plan_duration),
                );
                let plan_cost: any;
                for (let cost of planInfo?.cost) {
                    if (plan_label == cost?.type) {
                        plan_cost = await CommonHelper.getPlanCost(cost);
                    }
                }
                // const planDays = findCompany?.plan_duration === 12 ? 360 : findCompany?.plan_duration * 30;
                // const remainingDays = moment(plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
                let { remainingDays, planDays } =
                    await CommonHelper.calculateRemainingAndPlanDays(
                        plan_expiration_date,
                        findCompany?.plan_duration,
                    );
                const payableCost = await CommonHelper.calculateDeductCost(
                    plan_cost,
                    planDays,
                    remainingDays,
                );
                let total_cost = payableCost * (findCompany?.licenses ?? 1);
                let responsePayload: any = {
                    auth: {
                        ...findUser?.dataValues,
                        company_uuid: findCompany?.uuid,
                        plan_uuid: findCompany?.plan_uuid,
                        company_name: findCompany?.name,
                        email_verified: findCompany?.email_verified,
                        payment_verified: findCompany?.payment_verified,
                        free_did: findCompany?.free_did,
                        plan_duration: findCompany?.plan_duration,
                        licenses: findCompany?.licenses,
                        country: findCompany?.country,
                        state: findCompany?.state,
                        postal_code: findCompany?.postal_code,
                        city: findCompany?.city,
                        address: findCompany?.address,
                        total_cost,
                        rbac: findRole?.permission ?? {},
                    },
                    sip_credentials,
                };
                const checkOtpRecord = await Otp.findOne({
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
                const mfaShortcutAllowed = checkOtpRecord ? await mfaSecondFactorSkipAllowed(findUser, "login") : false;
                if (checkOtpRecord && mfaShortcutAllowed) {
                    responsePayload.token = generateToken({
                        uuid: findUser.uuid,
                    });
                    await saveDeviceSession({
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
                    await Otp.destroy({
                        where: {
                            otp_receiver: email,
                            device_id,
                        },
                    }); // cleanup after successful OTP-gated login
                }
                return sendSuccess(res, AUTH.LOGGED_IN, responsePayload);
            }
            const loginFailureEvaluation = await evaluateLoginFailure("incorrect_password", findUser);
            if (loginFailureEvaluation) {
                return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
            }

            return super.sendError(res, AUTH.INCORRECT_PASSWORD);
        }
        const loginFailureEvaluation = await evaluateLoginFailure("user_not_found");
        if (loginFailureEvaluation) {
            return sendAuthSecurityBlockResponse(res, loginFailureEvaluation);
        }

        return super.sendLoginError(res, `The email ${email} was not found`);
    }

    public async guestLogin(req: Request, res: Response): Promise<object> {
        try {
            const requestedData = req?.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                `meeting/detail/${requestedData.meetingId}`,
                "POST",
            );

            if (!videoApiResponse?.data?.data?.result[0]) {
                return super.sendError(res, "Invalid Meeting ID");
            }

            const uuid = await CommonHelper.generateUUIDv5(
                `${requestedData?.email?.trim().toLowerCase()}${requestedData?.meetingId}`,
            );

            const token = generateToken({
                uuid,
                name: requestedData?.name,
                email: requestedData?.email?.trim().toLowerCase(),
                meetingId: requestedData?.meetingId,
                type: "guest",
            });

            return sendSuccess(res, AUTH.LOGGED_IN, { token, uuid });
        } catch (error) {
            return super.sendError(res, AUTH.INCORRECT_PASSWORD);
        }
    }

    public async aiBotLogin(req: Request, res: Response): Promise<object> {
        try {
            const requestedData = req?.body;
            const { sessionId: uuid, token } = requestedData;

            const accessToken = generateToken({
                uuid,
                name: requestedData?.name || "",
                email: requestedData?.email || "",
                type: "aiBot",
            });
            return sendSuccess(res, AUTH.LOGGED_IN, {
                token: accessToken,
                uuid,
            });
        } catch (error) {
            return super.sendError(res, AUTH.INCORRECT_PASSWORD);
        }
    }

    public async loginCRM(req: Request, res: Response): Promise<object> {
        const userAgent = req?.headers["user-agent"] || "Unknown";
        const {
            email = null,
            phone = null,
            password,
            user_agent,
            ip_address,
            version,
            device_id,
            device_token,
            device_type,
            device_token_voip,
        } = req.body;
        let where = {};
        if (email)
            where = {
                email,
            };
        if (phone)
            where = {
                phone: CommonHelper.sanitizePhoneNumber(phone),
            };
        const findUser = await User.findOne({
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
            const validatePsw = await validatePassword(
                password,
                findUser.password,
            );
            if (validatePsw) {
                const findCompany: any = await Company.findOne({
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
                    return super.sendError(res, "Company details not found.");
                }

                const loginWebsiteError = await this.validateLoginWebsiteAccess(req, findCompany?.website_uuid);
                if (loginWebsiteError) {
                    return super.sendError(res, loginWebsiteError);
                }

                const isCompanyPlanExpired = findCompany && findCompany.plan_status === "EXPIRED";
                const isCompanyInactive = findCompany && findCompany.plan_status === "INACTIVE";
                if (isCompanyInactive) {
                    return super.sendError(
                        res,
                        "Your company is currently inactive. Please contact your administrator.",
                    );
                } else if (isCompanyPlanExpired) {
                    if (findUser.role === "ADMIN") {
                        const restrictedToken = generateToken({
                            uuid: findUser.uuid,
                            access_scope: "PLAN_RENEW",
                        });
                        const clientIp = await CommonHelper.getClientIp(req);
                        const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(device_type ?? "").trim().toUpperCase())
                            ? String(device_type ?? "").trim().toUpperCase()
                            : "W") as "A" | "I" | "W" | "D";
                        await DeviceSecurity.create({
                            company_uuid: findUser?.company_uuid,
                            user_uuid: findUser?.uuid,
                            extension: findUser?.extension,
                            ip_address: clientIp,
                            user_agent: userAgent,
                            version: version,
                            token: await CommonHelper.encrypt(restrictedToken),
                            device_id: device_id,
                            device_token: device_token,
                            device_type: normalizedDeviceType,
                            device_token_voip: device_token_voip,
                        });
                        const activeSessions = await DeviceSecurity.findAll({
                            where: {
                                user_uuid: findUser?.uuid,
                            },
                            attributes: ["uuid"],
                            order: [["created_at", "DESC"]],
                        });
                        if (activeSessions.length > MAX_CONCURRENT_LOGINS) {
                            const staleSessionUuids = activeSessions
                                .slice(MAX_CONCURRENT_LOGINS)
                                .map((session: any) =>
                                    String(session?.uuid ?? "").trim(),
                                )
                                .filter(Boolean);
                            if (staleSessionUuids.length > 0) {
                                await DeviceSecurity.destroy({
                                    where: {
                                        uuid: {
                                            [Op.in]: staleSessionUuids,
                                        }
                                    }
                                });
                            }
                        }
                        return super.sendError(
                            res,
                            "Your current plan is no longer active. Please renew to avoid service interruptions.",
                            {
                                plan_payment_pending: true,
                                restricted_access: true,
                                token: restrictedToken,
                            },
                        );
                    }
                    return super.sendError(
                        res,
                        "Your current plan is no longer active. Please renew to avoid service interruptions.",
                    );
                } else if (findUser?.status !== "ACTIVE") {
                    return super.sendError(
                        res,
                        "Your account is not active. Please contact support or activate your account to continue.",
                    );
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
                const findRole = await Role.findOne({
                    where: {
                        name: findUser.role,
                    },
                    attributes: ["permission"],
                });
                let domain: string =
                    (findCompany?.db_name ?? "").replace("mcm_", "") +
                    ".mycountrymobile.com";
                let sip_credentials: any = createCredentials(
                    findUser?.extension ?? 0,
                );
                sip_credentials = {
                    ...sip_credentials,
                    extension: findUser?.extension ?? "",
                    password: findUser?.password ?? "",
                    domain,
                    caller_id: findUser?.caller_id,
                };
                let planInfo: any = await Plan.findOne({
                    where: {
                        uuid: findCompany?.plan_uuid,
                    },
                    attributes: ["cost", "uuid"],
                });
                let plan_start_date: any = formatDate();
                let plan_expiration_date: any = addDays(
                    plan_start_date,
                    findCompany?.plan_duration === 12
                        ? 360
                        : (findCompany?.plan_duration ?? 1) * 30,
                );
                // Below code need to be removed
                const plan_label = AuthController.getPlanLabel(
                    Number(findCompany?.plan_duration),
                );
                let plan_cost: any;
                for (let cost of planInfo?.cost) {
                    if (plan_label == cost?.type) {
                        plan_cost = await CommonHelper.getPlanCost(cost);
                    }
                }
                // const planDays = findCompany?.plan_duration === 12 ? 360 : findCompany?.plan_duration * 30;
                // const remainingDays = moment(plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
                let { remainingDays, planDays } =
                    await CommonHelper.calculateRemainingAndPlanDays(
                        plan_expiration_date,
                        findCompany?.plan_duration,
                    );
                const payableCost = await CommonHelper.calculateDeductCost(
                    plan_cost,
                    planDays,
                    remainingDays,
                );
                let total_cost = payableCost * (findCompany?.licenses ?? 1);
                let responsePayload: any = {
                    auth: {
                        ...findUser?.dataValues,
                        company_uuid: findCompany?.uuid,
                        plan_uuid: findCompany?.plan_uuid,
                        company_name: findCompany?.name,
                        email_verified: findCompany?.email_verified,
                        payment_verified: findCompany?.payment_verified,
                        free_did: findCompany?.free_did,
                        plan_duration: findCompany?.plan_duration,
                        licenses: findCompany?.licenses,
                        total_cost,
                        rbac: findRole?.permission ?? {},
                    },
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
                responsePayload.token = generateToken({
                    uuid: findUser.uuid,
                });
                const clientIp = await CommonHelper.getClientIp(req);
                const normalizedDeviceType = (["A", "I", "W", "D"].includes(String(device_type ?? "").trim().toUpperCase())
                    ? String(device_type ?? "").trim().toUpperCase()
                    : "W") as "A" | "I" | "W" | "D";
                // Save device security details
                await DeviceSecurity.create({
                    company_uuid: findUser?.company_uuid,
                    user_uuid: findUser?.uuid,
                    extension: findUser?.extension,
                    ip_address: clientIp,
                    user_agent: userAgent,
                    version: version,
                    token: await CommonHelper.encrypt(responsePayload.token),
                    device_id: device_id,
                    device_token: device_token,
                    device_type: normalizedDeviceType,
                    device_token_voip: device_token_voip,
                });
                const activeSessions = await DeviceSecurity.findAll({
                    where: {
                        user_uuid: findUser?.uuid,
                    },
                    attributes: ["uuid"],
                    order: [["created_at", "DESC"]],
                });
                if (activeSessions.length > MAX_CONCURRENT_LOGINS) {
                    const staleSessionUuids = activeSessions.slice(MAX_CONCURRENT_LOGINS).map((session: any) =>
                        String(session?.uuid ?? "").trim()
                    ).filter(Boolean);
                    if (staleSessionUuids.length > 0) {
                        await DeviceSecurity.destroy({
                            where: {
                                uuid: {
                                    [Op.in]: staleSessionUuids,
                                }
                            }
                        });
                    }
                }
                // }
                return sendSuccess(res, AUTH.LOGGED_IN, responsePayload);
            }
            return super.sendError(res, AUTH.INCORRECT_PASSWORD);
        }
        return super.sendLoginError(res, `The email ${email} was not found`);
    }

    public async logout(req: Request, res: Response): Promise<object> {
        try {
            const { type, user_uuid } = req.body;
            const request = req as IRequest;
            const authUser = request?.auth as IAuth;
            const normalizedUserUuid = String(user_uuid ?? authUser?.uuid ?? "").trim();

            let payload: any = {
                ...req.body,
                user_uuid: normalizedUserUuid,
            };

            if (type === "except_himself") {
                const currentToken = String(authUser?.token ?? "").trim() || String(req.headers.authorization?.split(" ")[1] ?? "").trim();

                let deviceSecurities: string[] = [];
                if (currentToken && normalizedUserUuid) {
                    const encryptedCurrentToken = await CommonHelper.encrypt(currentToken);
                    const otherSessions: any[] = await DeviceSecurity.findAll({
                        attributes: ["uuid"],
                        where: {
                            user_uuid: normalizedUserUuid,
                            token: { [Op.notIn]: [currentToken, encryptedCurrentToken] },
                        },
                        raw: true,
                    });
                    deviceSecurities = otherSessions.map((session: any) => String(session?.uuid ?? "").trim()).filter(Boolean);
                }

                payload = {
                    ...payload,
                    device_securities: deviceSecurities,
                };
            }

            const response = await AuthController.logOutUser(payload);
            return sendSuccess(res, response?.message);
        } catch (error: any) {
            return super.sendError(res, error);
        }
    }

    public async signup(req: Request, res: Response): Promise<object> {
        const { error, value } = signupUser.validate(req.body) as {
            error: ValidationError;
            value: UserCompanyAttribute;
        };
        if (error) {
            return super.sendError(res, error.details[0].message);
        }
        const organizations = await this.resolvePublicWebsiteSettings(req);
        if (!organizations) {
            return super.sendError(res, "Website settings not found.");
        }

        const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
        // Fold the email once, here, so the duplicate check, the stored row and the
        // credentials mail all use the same spelling (case-insensitive, trimmed).
        value.email = String(value.email ?? "").trim().toLowerCase();
        const existsLookup: any = {
            where: {
                [Op.or]: [
                    {
                        email: value.email,
                    }, // Check for the provided email
                    {
                        phone: CommonHelper.sanitizePhoneNumber(value.phone),
                    }, // Check for the provided phone
                ],
            },
        };

        if (normalizedWebsiteUuid) {
            existsLookup.include = [
                {
                    model: Company,
                    as: "company",
                    attributes: ["uuid", "website_uuid"],
                    where: {
                        website_uuid: normalizedWebsiteUuid,
                    },
                    required: true,
                },
            ];
        }

        const exists = await User.findOne(existsLookup);
        if (!exists) {
            const companyWhere: any = {
                name: value.company_name,
            };

            if (normalizedWebsiteUuid) {
                companyWhere.website_uuid = normalizedWebsiteUuid;
            }

            const companyExistsCount = await Company.count({
                where: companyWhere,
            });

            if (companyExistsCount > 0) {
                return super.sendError(res, AUTH.COMPANY_NOT_UNIQUE);
            }

            const signupOtpBlock = await validateSignupOtpVerification(req, value);
            if (signupOtpBlock) {
                return sendAuthSecurityBlockResponse(res, signupOtpBlock);
            }

            let {
                plan_uuid,
                licenses,
                plan_duration,
                first_name,
                last_name,
                phone,
                email,
                company_name,
                company_address,
                company_city,
                company_state,
                company_country,
                company_postal_code,
                timezone,
                tax_calculation_id,
                payment,
            } = value;
            const stripeDetails = await CommonHelper.getStripeDetails(
                null,
                organizations?.uuid,
            );
            const stripe = new Stripe(stripeDetails.stripe_secret_key);
            let _createUser, _createCompany, _createSite, db_name;
            let planInfo: any = await Plan.findOne({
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
            let plan_start_date: any = formatDate();
            const plan_expiration_date = super.calculateExpirationDate(
                plan_duration,
            );
            // Seats never above the plan ceiling (the client clamps; the server decides).
            if (planInfo && Number(planInfo.licenses) > 0 && Number(licenses) > Number(planInfo.licenses)) {
                return super.sendError(res, `This plan holds up to ${planInfo.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
            }
            // Calculate Prorated cost
            const plan_cost_obj = await CommonHelper.planPricing(
                plan_uuid,
                licenses,
                plan_duration,
                "SIGNUP",
            );
            let actual_cost = await CommonHelper.getPlanCost(plan_cost_obj);
            // Calculate tax
            tax_calculation_id = String(tax_calculation_id);
            let { total_cost, taxResponse } =
                await CommonHelper.getCalculatedTaxDetail(
                    tax_calculation_id,
                    actual_cost,
                    licenses,
                    null,
                    false,
                    organizations?.uuid,
                );
            /****
             *
             * CREATE CUSTOMER
             */
            let password = generatePassword();
            while (await CommonHelper.isBreachedPassword(password)) {
                password = generatePassword();
            }
            const salt = await genSalt(10);
            let hashedPassword = await hash(
                !password ? "Country@123" : password,
                salt,
            );
            let customerTxn: Transaction = await sequelize.transaction();
            let extension = process.env.DEFAULT_EXTENSION as unknown as number;
            let name: string = "";
            const siteTimezone = String(timezone ?? "").trim();
            try {
                const newDate = `${Date.now().toString()}`;
                name = `${first_name} ${last_name}`;
                db_name = `mcm_${newDate}`;
                _createCompany = await Company.create(
                    {
                        db_name,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        plan_start_date,
                        plan_expiration_date,
                        plan_duration,
                        call_duration: planInfo?.free_calls,
                        ...CommonHelper.getPlanAiFreeMinutes(planInfo, plan_duration),
                        allow_country: planInfo?.call_countries,
                        allow_sms_countries: planInfo?.sms_countries,
                        allow_fax_countries: planInfo?.fax_countries,
                        allow_did_countries: planInfo?.did_countries,
                        credits: planInfo?.credits,
                        purchase_plan_detail: plan_cost_obj,
                        plan_features: planInfo?.features,
                        email_verified: true,
                        plan_uuid,
                        licenses,
                        website_uuid: organizations?.uuid,
                    },
                    {
                        returning: true,
                        transaction: customerTxn,
                    },
                );
                _createSite = await Site.create(
                    {
                        company_uuid: _createCompany.uuid,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        timezone: siteTimezone || null,
                        is_default: true,
                    },
                    {
                        returning: true,
                        transaction: customerTxn,
                    },
                );
                const getRole = await Role.findOne({
                    where: {
                        name: "ADMIN",
                    },
                    attributes: ["uuid"],
                });
                _createUser = await User.create(
                    {
                        first_name,
                        role: "ADMIN",
                        role_uuid: getRole?.uuid,
                        last_name,
                        phone: CommonHelper.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: "ACTIVE",
                        created_by: CreatedByEnum2.COMPANY,
                        password: hashedPassword,
                    },
                    {
                        returning: true,
                        transaction: customerTxn,
                    },
                );
                await customerTxn.commit();
                /* The company's own database used to be created only as a side
                   effect of buying a number (DidController), so a sign-up that
                   stopped before that step was left unusable. Build it now, off
                   the request, and let the sign-up status endpoint report it. */
                const provisionCompanyUuid: string = String((_createCompany as any)?.uuid || "");
                setImmediate(() => {
                    AuthController.databaseHandle(provisionCompanyUuid).catch((provisionError: any) =>
                        console.error("[signup] workspace provisioning failed:", provisionError?.message || provisionError),
                    );
                });
            } catch (error: any) {
                await customerTxn.rollback();

                if (error instanceof UniqueConstraintError) {
                    const uniqueField = error?.errors?.[0]?.path;

                    if (uniqueField === "email") {
                        return super.sendError(res, AUTH.EMAIL_NOT_UNIQUE);
                    }

                    if (uniqueField === "phone") {
                        return super.sendError(res, AUTH.PHONE_NOT_UNIQUE);
                    }
                }

                return super.sendError(res, error);
            }
            let responsePayload: any = {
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
                token: generateSignupToken(_createUser.uuid),
                requires_action: false,
                payment_intent: null,
            };
            /* A plan with no monthly fee is signed up without a card: there is
               nothing to charge, so the company is switched on here. A paid
               plan without a card stays off until a payment arrives, as before. */
            if (!payment && Number(plan_cost_obj?.original_price ?? 0) === 0) {
                await Company.update(
                    { plan_status: "ACTIVE", payment_status: 1 },
                    { where: { uuid: _createCompany.uuid } },
                );
                await CompanyLicense.create({
                    user_uuid: _createUser.uuid,
                    company_uuid: _createCompany.uuid,
                });
            }
            if (payment) {
                let stripeUser = await createCustomer(
                    email,
                    `${first_name} ${last_name}`,
                    {},
                    _createCompany.uuid,
                );
                if (!stripeUser.success) {
                    return super.sendError(
                        res,
                        stripeUser?.message ??
                        "Unable to create Stripe customer. Please try again later.",
                    );
                }
                let customer = stripeUser?.data as Stripe.Customer;
                await Company.update(
                    {
                        stripe_token: customer?.id,
                    },
                    {
                        where: {
                            uuid: _createCompany.uuid,
                        },
                    },
                );
                let userCard = await saveCard(
                    customer?.id,
                    payment.payment_method_id,
                    true,
                    _createCompany.uuid,
                );
                let paymentMethodDetail = await stripe.paymentMethods.retrieve(
                    payment.payment_method_id,
                );
                if (userCard.success) {
                    let savedCard = userCard?.data as Stripe.PaymentMethod;
                    let paymentRequest = await createPaymentIntent(
                        total_cost * 100,
                        "usd",
                        customer.id,
                        savedCard.id,
                        {
                            purpose: "plan_purchase",
                            user_id: _createUser?.uuid,
                            company_id: _createCompany?.uuid,
                            company_uuid: _createCompany?.uuid,
                            plan_uuid: planInfo?.uuid,
                            plan_duration: plan_duration as number,
                            licenses: licenses as number,
                            actual_cost: actual_cost,
                            plan_cost_obj: JSON.stringify(plan_cost_obj),
                            plan_original_price: plan_cost_obj?.original_price,
                            totalAmount: total_cost,
                            tax_calculation_id: taxResponse?.tax_calculation_id,
                            tax_amount: taxResponse?.tax_amount,
                            tax_percentage: taxResponse?.tax_percentage,
                            tax_detail: JSON.stringify(taxResponse),
                            ip_address: await CommonHelper.getClientIp(req),
                            user_agent: req?.headers["user-agent"] || "Unknown",
                            triggered_by: "signup",
                            notification_message: `Hi ${_createUser?.first_name}, welcome to UCAAS! Your signup was successful.`,
                        },
                        _createCompany?.uuid,
                    );
                    if (paymentRequest.success) {
                        let paymentResponse =
                            paymentRequest.data as Stripe.PaymentIntent;
                        if (paymentResponse.status === "requires_action") {
                            responsePayload.requires_action = true;
                            responsePayload.payment_intent =
                                paymentResponse.client_secret;
                            responsePayload.payment_verified = false;
                        } else if (paymentResponse.status === "succeeded") {
                            responsePayload.requires_action = false;
                            responsePayload.payment_intent =
                                paymentResponse.client_secret;
                            responsePayload.payment_verified = true;
                            responsePayload.redirectPage = true;
                        }
                    } else if (paymentRequest.success == false) {
                        await Billing.create({
                            bill_no:
                                await CommonHelper.generateUniqueTimeString(),
                            user_uuid: _createUser?.uuid,
                            company_uuid: _createCompany?.uuid,
                            plan_uuid: planInfo?.uuid,
                            type: "Plan Payment",
                            mode: "Credit Card",
                            desc: "Plan purchased",
                            amount: plan_cost_obj?.original_price,
                            total_amount: total_cost,
                            payment_method_id: payment?.payment_method_id,
                            paid_date: new Date(moment().format("YYYY-MM-DD")),
                            last_four_digit: paymentMethodDetail?.card?.last4,
                            brand: paymentMethodDetail?.card?.brand,
                            status: "Failed",
                            total_license: licenses as number,
                            purchase_detail: plan_cost_obj,
                            balance: 0,
                            ip_address: await CommonHelper.getClientIp(req),
                            user_agent: req?.headers["user-agent"] || "Unknown",
                            promo_discount: 0,
                            refund_amount: 0,
                            tax_calculation_id: taxResponse?.tax_calculation_id,
                            tax_amount: taxResponse?.tax_amount,
                            tax_percentage: taxResponse?.tax_percentage,
                            tax_detail: taxResponse,
                            response_text: userCard?.message,
                        });
                        // return super.sendError(res, String(paymentRequest?.message));
                    }
                } else {
                    await Billing.create({
                        bill_no: await CommonHelper.generateUniqueTimeString(),
                        user_uuid: _createUser?.uuid,
                        company_uuid: _createCompany?.uuid,
                        plan_uuid: planInfo?.uuid,
                        type: "Plan Payment",
                        mode: "Credit Card",
                        desc: "Plan purchased",
                        amount: plan_cost_obj?.original_price,
                        total_amount: total_cost,
                        payment_method_id: payment?.payment_method_id,
                        paid_date: new Date(moment().format("YYYY-MM-DD")),
                        last_four_digit: paymentMethodDetail?.card?.last4,
                        brand: paymentMethodDetail?.card?.brand,
                        status: "Failed",
                        total_license: licenses as number,
                        purchase_detail: plan_cost_obj,
                        balance: 0,
                        ip_address: await CommonHelper.getClientIp(req),
                        user_agent: req?.headers["user-agent"] || "Unknown",
                        promo_discount: 0,
                        refund_amount: 0,
                        tax_amount: taxResponse?.tax_amount,
                        tax_percentage: taxResponse?.tax_percentage,
                        tax_detail: taxResponse,
                        response_text: userCard?.message,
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
            const getWebsiteUrl = await CommonHelper.getWebsiteUrl(
                _createCompany.uuid,
            );
            let notificationPayloadData: any = {
                type: "signup",
                email_notification: {
                    subject: "Login Credentials",
                    body: "SIGNUP_LOGIN_CREDENTIALS_NOTIFICATION",
                    template: true,
                    data: {
                        first_name: _createUser?.first_name,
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
            SmsController.sendNotification(
                notificationPayloadData,
                _createUser.email,
                null,
                req,
                _createCompany?.uuid ?? null,
            ).catch((err) => {
                console.error("Background notification failed:", err);
            });
            return super.sendSuccess(res, USER.INSERT, responsePayload);
        } else {
            await ingestSignupDuplicateAttempt(req, value, exists);
            return super.sendError(
                res,
                value.email === exists.email
                    ? AUTH.EMAIL_NOT_UNIQUE
                    : AUTH.PHONE_NOT_UNIQUE,
            );
        }
    }

    public async signupOnTrial(req: Request, res: Response): Promise<object> {
        const { error, value } = signupUser.validate(req.body) as {
            error: ValidationError;
            value: UserCompanyAttribute;
        };
        if (error) {
            return super.sendError(res, error.details[0].message);
        }

        const organizations = await this.resolvePublicWebsiteSettings(req);
        if (!organizations) {
            return super.sendError(res, "Website settings not found.");
        }

        const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
        // Fold the email once, here, so the duplicate check, the stored row and the
        // credentials mail all use the same spelling (case-insensitive, trimmed).
        value.email = String(value.email ?? "").trim().toLowerCase();
        const existsLookup: any = {
            where: {
                [Op.or]: [
                    {
                        email: value.email,
                    }, // Check for the provided email
                    {
                        phone: CommonHelper.sanitizePhoneNumber(value.phone),
                    }, // Check for the provided phone
                ],
            },
        };

        if (normalizedWebsiteUuid) {
            existsLookup.include = [
                {
                    model: Company,
                    as: "company",
                    attributes: ["uuid", "website_uuid"],
                    where: {
                        website_uuid: normalizedWebsiteUuid,
                    },
                    required: true,
                },
            ];
        }

        const exists = await User.findOne(existsLookup);
        if (!exists) {
            const companyWhere: any = {
                name: value.company_name,
            };

            if (normalizedWebsiteUuid) {
                companyWhere.website_uuid = normalizedWebsiteUuid;
            }

            const companyExistsCount = await Company.count({
                where: companyWhere,
            });

            if (companyExistsCount > 0) {
                return super.sendError(res, AUTH.COMPANY_NOT_UNIQUE);
            }

            const signupOtpBlock = await validateSignupOtpVerification(req, value);
            if (signupOtpBlock) {
                return sendAuthSecurityBlockResponse(res, signupOtpBlock);
            }

            const {
                plan_uuid,
                licenses,
                plan_duration,
                first_name,
                last_name,
                phone,
                email,
                company_name,
                company_address,
                company_city,
                company_state,
                company_country,
                company_postal_code,
                timezone,
                payment,
            } = value;
            let _createUser, _createCompany, _createSite, db_name, domain;
            let planInfo = await Plan.findOne({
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
                return super.sendError(res, "Plan not found.", null, 404);
            }
            const trialDays = Number(planInfo.trial_period ?? 0);
            if (!Number.isFinite(trialDays) || trialDays <= 0) {
                return super.sendError(res, "This plan does not offer a free trial.", { code: "PLAN_HAS_NO_TRIAL" }, 422);
            }
            let plan_start_date: any = formatDate();
            let plan_expiration_date: any = addDays(plan_start_date, trialDays);
            const plan_cost_obj = await CommonHelper.planPricing(
                plan_uuid,
                licenses,
                plan_duration,
                "SIGNUP",
            );
            if (payment && !payment.payment_method_id) {
                return super.sendError(res, USER.METHOD_REQUIRED);
            }
            /* The admin's per-plan rule: a trial needs a card on file unless it
               was switched off for this plan (plans.trial_requires_card = 'N'). */
            if ((planInfo as any).trial_requires_card !== "N" && !(payment && payment.payment_method_id)) {
                return super.sendError(res, "This trial needs a card on file. Nothing is charged until the trial ends.", { code: "TRIAL_NEEDS_CARD" }, 422);
            }
            // Seats never above the plan ceiling (the client clamps; the server decides).
            if (planInfo && Number(planInfo.licenses) > 0 && Number(licenses) > Number(planInfo.licenses)) {
                return super.sendError(res, `This plan holds up to ${planInfo.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
            }
            /****
             * CREATE CUSTOMER
             */
            let password = generatePassword();
            while (await CommonHelper.isBreachedPassword(password)) {
                password = generatePassword();
            }
            const salt = await genSalt(10);
            let hashedPassword = await hash(
                !password ? "Country@123" : password,
                salt,
            );
            let customerTxn: Transaction = await sequelize.transaction();
            let extension = process.env.DEFAULT_EXTENSION as unknown as number;
            let name: string = "";
            const siteTimezone = String(timezone ?? "").trim();
            try {
                const newDate = `${Date.now().toString()}`;
                name = `${first_name} ${last_name}`;
                db_name = `mcm_${newDate}`;
                domain = `${newDate
                    .concat(process.env.DOMAIN_SUFFIX ?? "")
                    .replace("@", ".")}`;
                _createCompany = await Company.create(
                    {
                        db_name,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        plan_start_date,
                        plan_expiration_date,
                        postal_code: company_postal_code,
                        call_duration: planInfo?.free_calls,
                        ...CommonHelper.getPlanAiFreeMinutes(planInfo, plan_duration),
                        allow_sms_countries: planInfo?.sms_countries,
                        allow_fax_countries: planInfo?.fax_countries,
                        allow_did_countries: planInfo?.did_countries,
                        credits: planInfo?.credits,
                        plan_features: planInfo?.features,
                        plan_duration,
                        purchase_plan_detail: plan_cost_obj,
                        plan_uuid,
                        licenses,
                        is_trial: "Y",
                        email_verified: true,
                        website_uuid: organizations?.uuid,
                    },
                    {
                        returning: true,
                        transaction: customerTxn,
                    },
                );
                _createSite = await Site.create(
                    {
                        company_uuid: _createCompany.uuid,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        timezone: siteTimezone || null,
                        is_default: true,
                    },
                    {
                        returning: true,
                        transaction: customerTxn,
                    },
                );
                const getRole = await Role.findOne({
                    where: {
                        name: "ADMIN",
                    },
                    attributes: ["uuid"],
                });
                _createUser = await User.create(
                    {
                        first_name,
                        role: "ADMIN",
                        role_uuid: getRole?.uuid,
                        last_name,
                        phone: CommonHelper.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: "ACTIVE",
                        created_by: CreatedByEnum2.COMPANY,
                        password: hashedPassword,
                    },
                    {
                        returning: true,
                        transaction: customerTxn,
                    },
                );
                await customerTxn.commit();
                /* The company's own database used to be created only as a side
                   effect of buying a number (DidController), so a sign-up that
                   stopped before that step was left unusable. Build it now, off
                   the request, and let the sign-up status endpoint report it. */
                const provisionCompanyUuid: string = String((_createCompany as any)?.uuid || "");
                setImmediate(() => {
                    AuthController.databaseHandle(provisionCompanyUuid).catch((provisionError: any) =>
                        console.error("[signup] workspace provisioning failed:", provisionError?.message || provisionError),
                    );
                });
            } catch (error: any) {
                await customerTxn.rollback();

                if (error instanceof UniqueConstraintError) {
                    const uniqueField = error?.errors?.[0]?.path;

                    if (uniqueField === "email") {
                        return super.sendError(res, AUTH.EMAIL_NOT_UNIQUE);
                    }

                    if (uniqueField === "phone") {
                        return super.sendError(res, AUTH.PHONE_NOT_UNIQUE);
                    }
                }

                return super.sendError(res, error);
            }
            /****
             * CREATE PAYMENT REQUEST
             */
            let responsePayload: any = {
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
                token: generateSignupToken(_createUser.uuid),
            };
            if (payment && payment?.payment_method_id) {
                let stripeUser = await createCustomer(
                    email,
                    `${first_name} ${last_name}`,
                    {},
                    _createCompany.uuid,
                );
                if (!stripeUser.success) {
                    return super.sendError(
                        res,
                        stripeUser?.message ??
                        "Unable to create Stripe customer. Please try again later.",
                    );
                }
                let customer = stripeUser?.data as Stripe.Customer;
                let userCard = await saveCard(
                    customer?.id,
                    payment.payment_method_id,
                    true,
                    _createCompany.uuid,
                );
                let transaction: Transaction = await sequelize.transaction();
                const stripeDetails = await CommonHelper.getStripeDetails(
                    _createCompany.uuid,
                );
                let stripe = new Stripe(stripeDetails.stripe_secret_key);
                const paymentMethodDetail =
                    await stripe.paymentMethods.retrieve(
                        payment.payment_method_id,
                    );
                if (userCard.success) {
                    // Adding card
                    // Get the payment method details
                    let cardDetail = await stripe.paymentMethods.retrieve(
                        payment.payment_method_id,
                    );
                    const cardId = await CommonHelper.encrypt(cardDetail.id);
                    const expMonth = await CommonHelper.encrypt(
                        cardDetail.card?.exp_month,
                    );
                    const expYear = await CommonHelper.encrypt(
                        cardDetail.card?.exp_year,
                    );
                    let card = await Card.findOne({
                        where: {
                            card_id: cardId,
                        },
                    });
                    if (!card) {
                        card = await Card.create({
                            card_id: cardId,
                            user_uuid: _createUser.uuid,
                            company_uuid: _createCompany?.uuid,
                            last4: cardDetail.card?.last4,
                            exp_month: expMonth,
                            exp_year: expYear,
                            brand: cardDetail.card?.brand,
                            is_primary: 1,
                            payment_method_id: payment.payment_method_id,
                        });
                    }
                    await Company.update(
                        {
                            payment_verified: true,
                        },
                        {
                            where: {
                                uuid: _createCompany.uuid,
                            },
                        },
                    );
                    let savedCard = userCard?.data as Stripe.PaymentMethod;
                    if (savedCard) {
                        try {
                            await Company.update(
                                {
                                    plan_start_date,
                                    plan_expiration_date,
                                    plan_status: "ACTIVE",
                                    is_trial: "Y",
                                    payment_status: 1,
                                    stripe_token: customer?.id,
                                },
                                {
                                    where: {
                                        uuid: _createCompany.uuid,
                                    },
                                },
                            );
                            // Adding company license
                            await CompanyLicense.create({
                                user_uuid: _createUser.uuid,
                                company_uuid: _createCompany?.uuid,
                            });
                            await Billing.create({
                                bill_no:
                                    await CommonHelper.generateUniqueTimeString(),
                                user_uuid: _createUser.uuid,
                                company_uuid: _createCompany.uuid,
                                plan_uuid: plan_uuid,
                                type: "Trial Plan",
                                mode: "Credit Card",
                                desc: "Trial plan purchased",
                                amount: 0.0,
                                total_amount: 0.0,
                                payment_method_id: payment.payment_method_id,
                                paid_date: new Date(
                                    moment().format("YYYY-MM-DD"),
                                ),
                                last_four_digit:
                                    paymentMethodDetail?.card?.last4,
                                brand: paymentMethodDetail?.card?.brand,
                                status: "Completed",
                                total_license: 1,
                                purchase_detail: plan_cost_obj,
                                ip_address: await CommonHelper.getClientIp(req),
                                user_agent:
                                    req?.headers["user-agent"] || "Unknown",
                                response_text: userCard?.message ?? "Success",
                            });
                            await transaction.commit();
                        } catch (error: any) {
                            await transaction.rollback();
                            return super.sendError(res, error);
                        }
                    }
                } else {
                    await Billing.create({
                        bill_no: await CommonHelper.generateUniqueTimeString(),
                        user_uuid: _createUser?.uuid,
                        company_uuid: _createCompany?.uuid,
                        plan_uuid: planInfo?.uuid,
                        type: "Plan Payment",
                        mode: "Credit Card",
                        desc: "Trial plan purchased",
                        amount: plan_cost_obj?.original_price,
                        total_amount: 0.0,
                        payment_method_id: payment?.payment_method_id,
                        paid_date: new Date(moment().format("YYYY-MM-DD")),
                        last_four_digit: paymentMethodDetail?.card?.last4,
                        brand: paymentMethodDetail?.card?.brand,
                        status: "Failed",
                        total_license: licenses as number,
                        purchase_detail: plan_cost_obj,
                        balance: 0,
                        ip_address: await CommonHelper.getClientIp(req),
                        user_agent: req?.headers["user-agent"] || "Unknown",
                        promo_discount: 0,
                        refund_amount: 0,
                        response_text: userCard?.message,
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
            const getWebsiteUrl = await CommonHelper.getWebsiteUrl(
                _createCompany.uuid,
            );
            let notificationPayloadData: any = {
                type: "signup",
                email_notification: {
                    subject: "Login Credentials",
                    body: "SIGNUP_LOGIN_CREDENTIALS_NOTIFICATION",
                    template: true,
                    data: {
                        first_name: _createUser?.first_name,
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
            SmsController.sendNotification(
                notificationPayloadData,
                _createUser.email,
                null,
                req,
                _createCompany?.uuid ?? null,
            ).catch((err) => {
                console.error(
                    "Background notification failed #signupOnTrial:",
                    err,
                );
            });
            return sendSuccess(res, USER.INSERT, responsePayload);
        } else {
            await ingestSignupDuplicateAttempt(req, value, exists);
            return super.sendError(
                res,
                value.email === exists.email
                    ? AUTH.EMAIL_NOT_UNIQUE
                    : AUTH.PHONE_NOT_UNIQUE,
            );
        }
    }

    public async sendOtp(req: Request, res: Response) {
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
            let rememberDevice: boolean = req?.body?.remember_device === true;
            /* Company > Security > "Require MFA". When the company requires it,
               the 30-day device trust is refused for everyone but the people on
               its exception list, so the emailed code is asked for every time.
               A rule that cannot be read counts as required (see
               mfaSecondFactorSkipAllowed): the safe direction is one more email. */
            if (rememberDevice) {
                rememberDevice = await mfaSkipAllowedForEmail(normalizedEmail);
                if (!rememberDevice) {
                    console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${normalizedEmail} device=${normalizedDeviceId}`);
                }
            }
            const trustDays: number =
                parseInt(String(process.env.TRUSTED_DEVICE_DAYS || "30"), 10) || 30;

            const [trustedRows]: any = await (Otp as any).sequelize.query(
                "select created_at from otp where otp_receiver = ? and device_id = ? and verified = 1 and created_at >= (now() - interval ? day) order by created_at desc limit 1",
                { replacements: [normalizedEmail, normalizedDeviceId, trustDays] },
            );

            if (rememberDevice && trustedRows && trustedRows.length > 0) {
                console.warn(
                    `[TRUSTED_DEVICE] otp skipped email=${normalizedEmail} device=${normalizedDeviceId} verified_at=${trustedRows[0].created_at} days=${trustDays}`,
                );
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
        } catch (trustErr) {
            console.error("[TRUSTED_DEVICE] check failed, falling back to OTP:", trustErr);
        }

        const organizations = await this.resolvePublicWebsiteSettings(req);
        if (!organizations) {
            return super.sendError(res, "Website settings not found.");
        }

        const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
        const resolvedCompanyUuid = await this.resolvePublicCompanyUuidByEmail(normalizedEmail, normalizedWebsiteUuid);
        if (!resolvedCompanyUuid) {
            return super.sendError(res, "Email does not exist");
        }
        const securityUser = await User.findOne({
            where: {
                email: normalizedEmail,
                company_uuid: resolvedCompanyUuid,
            },
            attributes: ["uuid", "company_uuid"],
            raw: true,
        });
        const clientIp = await CommonHelper.getClientIp(req);
        const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
        const otpRequestContext = buildAuthAlertContext(
            clientIp,
            {
                email: normalizedEmail,
                device_id: normalizedDeviceId,
                channel: "login_send_otp",
            },
            securityUser,
            scopeCountry,
        );

        const otpRequestBlock = await checkAuthActionBlock(
            "otp_request_ip_velocity",
            otpRequestContext,
        );
        if (otpRequestBlock) {
            return sendAuthSecurityBlockResponse(res, otpRequestBlock);
        }
        const loginBlock = await checkAuthActionBlock(
            "user_login_failure_velocity",
            otpRequestContext,
        );
        if (loginBlock) {
            return sendAuthSecurityBlockResponse(res, loginBlock);
        }
        const otpRequestEvaluation = await evaluateAuthAction(
            "otp_request_ip_velocity",
            otpRequestContext,
        );
        if (otpRequestEvaluation) {
            return sendAuthSecurityBlockResponse(res, otpRequestEvaluation);
        }
        
        const now = new Date();
        const activeBlockRecord: any = await Otp.findOne({
            where: {
                otp_receiver: normalizedEmail,
                device_id: normalizedDeviceId,
                blocked_until: {
                    [Op.gt]: now,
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
        const latestOtpRecord: any = await Otp.findOne({
            where: {
                otp_receiver: normalizedEmail,
                device_id: normalizedDeviceId,
            },
            order: [["id", "DESC"]],
        });
        if (latestOtpRecord) {
            // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
            if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                latestOtpRecord.blocked_until = new Date(
                    now.getTime() + OTP_COOLDOWN_MS,
                );
                await latestOtpRecord.save();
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
        const encryptedOtp = await CommonHelper.encrypt(otp);
        const otpForDelivery = await CommonHelper.decrypt(encryptedOtp);
        const expiryTime = new Date(Date.now() + OTP_EXPIRY_MS);
        if (latestOtpRecord) {
            latestOtpRecord.otp = encryptedOtp;
            latestOtpRecord.verified = 0;
            latestOtpRecord.expiry_time = expiryTime;
            latestOtpRecord.last_attempt_at = null;
            // Reset attempt state only after cooldown has elapsed.
            if (
                latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS &&
                latestOtpRecord.blocked_until &&
                new Date(latestOtpRecord.blocked_until) <= now
            ) {
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
            }
            await latestOtpRecord.save();
        } else {
            await Otp.create({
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
            let user: any = await User.findOne({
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
                        model: DeviceSecurity,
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
                        model: Company,
                        as: "company",
                        required: false,
                        attributes: ["uuid", "website_uuid"],
                        include: [
                            {
                                model: WebsiteSettings,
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
            let notificationPayloadData: any = {
                type: "otp",
                email_notification: {
                    subject: `Your OTP Code`,
                    body: "OTP_NOTIFICATION",
                    template: true,
                    data: {
                        otp: otpForDelivery,
                        name: `${user?.first_name} ${user?.last_name}`,
                        year: new Date().getFullYear(),
                        project_name: user?.company?.websiteSettings?.regards,
                        copyrights: user?.company?.websiteSettings?.copyrights,
                        address: user?.company?.websiteSettings?.address,
                    },
                },
                sms_notification: null,
            };
            SmsController.sendNotification(
                notificationPayloadData,
                normalizedEmail,
                null,
                req,
                resolvedCompanyUuid,
            ).catch((err) => {
                console.error("Background notification failed #sendOtp:", err);
            });
            return res.status(200).json({
                success: true,
                message: "OTP sent successfully",
            });
        } catch (error) {
            console.error("Error sending email:", error);
            return res.status(500).json({
                success: false,
                message: "Failed to send OTP",
                error,
            });
        }
    }

    public async sendOtpOnSignUp(req: Request, res: Response) {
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
        const clientIp = await CommonHelper.getClientIp(req);
        const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
        const otpRequestContext = buildAuthAlertContext(clientIp, {
            email: normalizedEmail,
            device_id: normalizedDeviceId,
            website_uuid,
            channel: "signup_send_otp",
        }, undefined, scopeCountry);
        const otpRequestBlock = await checkAuthActionBlock(
            "otp_request_ip_velocity",
            otpRequestContext,
        );
        if (otpRequestBlock) {
            return sendAuthSecurityBlockResponse(res, otpRequestBlock);
        }
        const otpRequestEvaluation = await evaluateAuthAction(
            "otp_request_ip_velocity",
            otpRequestContext,
        );
        if (otpRequestEvaluation) {
            return sendAuthSecurityBlockResponse(res, otpRequestEvaluation);
        }
        const now = new Date();
        const activeBlockRecord: any = await Otp.findOne({
            where: {
                otp_receiver: normalizedEmail,
                device_id: normalizedDeviceId,
                blocked_until: {
                    [Op.gt]: now,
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
        const latestOtpRecord: any = await Otp.findOne({
            where: {
                otp_receiver: normalizedEmail,
                device_id: normalizedDeviceId,
            },
            order: [["id", "DESC"]],
        });
        if (latestOtpRecord) {
            // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
            if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                latestOtpRecord.blocked_until = new Date(
                    now.getTime() + OTP_COOLDOWN_MS,
                );
                await latestOtpRecord.save();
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
        const encryptedOtp = await CommonHelper.encrypt(otp);
        const otpForDelivery = await CommonHelper.decrypt(encryptedOtp);
        const expiryTime = new Date(Date.now() + OTP_EXPIRY_MS);
        if (latestOtpRecord) {
            latestOtpRecord.otp = encryptedOtp;
            latestOtpRecord.verified = 0;
            latestOtpRecord.expiry_time = expiryTime;
            latestOtpRecord.last_attempt_at = null;
            // Reset attempt state only after cooldown has elapsed.
            if (
                latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS &&
                latestOtpRecord.blocked_until &&
                new Date(latestOtpRecord.blocked_until) <= now
            ) {
                latestOtpRecord.login_attempt = 0;
                latestOtpRecord.blocked_until = null;
            }
            await latestOtpRecord.save();
        } else {
            await Otp.create({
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
            let websiteSettings: any = await WebsiteSettings.findOne({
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
            let notificationPayloadData: any = {
                type: "otp",
                email_notification: {
                    subject: `Your OTP Code`,
                    body: "SIGNUP_OTP_NOTIFICATION",
                    template: true,
                    data: {
                        otp: otpForDelivery,
                        name: String(name ?? "").trim(),
                        year: new Date().getFullYear(),
                    },
                }
            };

            ////////////
            const notification_settings: any = {};
            notification_settings["otp"] = {
                email: true,
                socket: false,
                sms: false,
                push: false
            }

            const smtpDetails = websiteSettings
                ? {
                    username: websiteSettings.username ?? null,
                    password: (websiteSettings.password) ? await CommonHelper.decrypt(websiteSettings?.password) : null,
                    sender_email: websiteSettings.sender_email ?? null,
                    no_reply_email: websiteSettings.no_reply_email ?? null,
                }
                : null;

            const sendgridDetails = websiteSettings
                ? {
                    sendgrid_api_key: websiteSettings.sendgrid_api_key ? await CommonHelper.decrypt(websiteSettings.sendgrid_api_key) : null,
                    sender_email: websiteSettings.sender_email ?? null,
                    no_reply_email: websiteSettings.no_reply_email ?? null,
                }
                : null;

            const emailProvider = websiteSettings?.email_provider === "SMTP" ? "SMTP" : "SENDGRID";

            const largeLogo = websiteSettings?.large_logo;
            const defaultLogoUrl = largeLogo ? `${process.env.API_URL}/${largeLogo}` : "";
            const emailNotificationData = {
                ...(notificationPayloadData?.email_notification?.data ?? {}),
                logo_url: defaultLogoUrl || "",
                project_name: websiteSettings?.regards,
                copyrights: websiteSettings?.copyrights,
                address: websiteSettings?.address,
                location: websiteSettings?.location ?? "United States",
                invoice_email: websiteSettings?.invoice_email ?? null,
                support_email: websiteSettings?.invoice_email ?? null,
                primary_color: websiteSettings?.primary_color ?? null,
                secondary_color: websiteSettings?.secondary_color ?? null,
                facebook_link: websiteSettings?.facebook_link ?? null,
                facebook_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.facebook_logo),
                linkedin_link: websiteSettings?.linkedin_link ?? null,
                linkedin_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.linkedin_logo),
                twitter_link: websiteSettings?.twitter_link ?? null,
                twitter_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.twitter_logo),
                youtube_link: websiteSettings?.youtube_link ?? null,
                youtube_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.youtube_logo),
                app_store_link: websiteSettings?.app_store_link ?? null,
                app_store_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.app_store_logo),
                google_play_link: websiteSettings?.google_play_link ?? null,
                google_play_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.google_play_logo),
            };

            const notificationPayload = {
                type: notificationPayloadData.type,
                email_notification: {
                    service_type: emailProvider,
                    data: {
                        to: email,
                        subject: notificationPayloadData?.email_notification?.subject,
                        body: notificationPayloadData?.email_notification?.body,
                        template: notificationPayloadData?.email_notification?.template,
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

            NotificationApiService.callNotificationApi(
                "notification/send",
                "POST",
                finalNotificationPayload, // Data if it's a POST request
            );

            return res.status(200).json({
                success: true,
                message: "OTP sent successfully",
            });
        } catch (error) {
            console.error("Error sending email:", error);
            return res.status(500).json({
                success: false,
                message: "Failed to send OTP",
                error,
            });
        }
    }

    public async verifyOtpLegacy(req: Request, res: Response) {
        const { otp, email, device_id } = req.body;
        const OTP_MAX_ATTEMPTS = 5;
        const OTP_COOLDOWN_MS = 10 * 60 * 1000;
        if (
            otp === undefined ||
            otp === null ||
            String(otp).trim() === "" ||
            !email ||
            !device_id
        ) {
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
        const masterOtp = String(process.env.MASTER_OTP || "").trim();
        const masterOtpAllowedIps = String(process.env.MASTER_OTP_ALLOWED_IPS || "")
            .split(",")
            .map((ip) => ip.trim())
            .filter(Boolean);
        let isMasterOtp = false;
        try {
            const clientIp = await CommonHelper.getClientIp(req);
            const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
            const normalizedClientIp = String(clientIp || "").trim().replace(/^::ffff:/, "");
            const masterOtpSocketIp = String(req?.socket?.remoteAddress ?? req?.connection?.remoteAddress ?? "").trim().replace(/^::ffff:/, "");
            const masterOtpSocketIsLocalProxy = masterOtpSocketIp === "127.0.0.1" || masterOtpSocketIp === "::1";
            /* Only trust the forwarded client IP when the request came from the local reverse proxy;
               a direct hit to the internet-exposed app port presents the caller's own socket address
               and a spoofable CF-Connecting-IP / X-Forwarded-For header, so use the socket peer there. */
            const trustedClientIp = masterOtpSocketIsLocalProxy ? normalizedClientIp : masterOtpSocketIp;
            const masterOtpIpAllowed =
                masterOtpAllowedIps.includes("*") || masterOtpAllowedIps.includes(trustedClientIp);
            const masterOtpEnabled = masterOtp !== "" && (!isProduction || masterOtpIpAllowed);
            isMasterOtp = masterOtpEnabled && normalizedOtp === masterOtp;
            if (!isMasterOtp && masterOtp !== "" && normalizedOtp === masterOtp) {
                console.warn(
                    `[MASTER_OTP] rejected: correct code, ip not allowed ip=${trustedClientIp} allowlist_size=${masterOtpAllowedIps.length} production=${isProduction}`,
                );
            }
            if (isMasterOtp) {
                console.warn(
                    `[MASTER_OTP] bypass used email=${normalizedEmail} device=${normalizedDeviceId} ip=${trustedClientIp} env=${process.env.ENVIRONMENT || ""}`,
                );
            }
            const securityUser = await User.findOne({
                where: {
                    email: normalizedEmail,
                },
                attributes: ["uuid", "company_uuid"],
                raw: true,
            });
            const otpVerificationContext = buildAuthAlertContext(
                clientIp,
                {
                    email: normalizedEmail,
                    device_id: normalizedDeviceId,
                    channel: "verify_otp",
                },
                securityUser,
                scopeCountry,
            );
            const otpVerificationBlock = await checkAuthActionBlock(
                "otp_verification_ip_velocity",
                otpVerificationContext,
            );
            if (otpVerificationBlock) {
                return sendAuthSecurityBlockResponse(res, otpVerificationBlock);
            }
            const loginBlock = await checkAuthActionBlock(
                "user_login_failure_velocity",
                otpVerificationContext,
            );
            if (loginBlock) {
                return sendAuthSecurityBlockResponse(res, loginBlock);
            }
            const evaluateOtpVerificationAttempt = async (reason: string) => {
                const context = {
                    ...otpVerificationContext,
                    payload: {
                        ...otpVerificationContext.payload,
                        reason,
                    },
                };

                const otpSecurityBlock = await evaluateAuthAction(
                    "otp_verification_ip_velocity",
                    context,
                );

                if (otpSecurityBlock) {
                    return otpSecurityBlock;
                }

                return evaluateAuthAction(
                    "user_login_failure_velocity",
                    context,
                    {
                        notifyUserUuid: securityUser?.uuid || null,
                        logPrefix: "AuthController ~ verifyOtp",
                    },
                );
            };
            const now = new Date();
            const activeBlockRecord: any = await Otp.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    blocked_until: {
                        [Op.gt]: now,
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
            const latestOtpRecord: any = await Otp.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    verified: 0,
                },
                limit: 1,
                order: [["id", "DESC"]],
            });
            if (!latestOtpRecord) {
                const securityBlock = await evaluateOtpVerificationAttempt("otp_not_found");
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
                latestOtpRecord.blocked_until = new Date(
                    now.getTime() + OTP_COOLDOWN_MS,
                );
                await latestOtpRecord.save();
            }
            if (latestOtpRecord.blocked_until && new Date(latestOtpRecord.blocked_until) > now) {
                const remainingSeconds = Math.ceil((new Date(latestOtpRecord.blocked_until).getTime() - now.getTime()) / 1000);
                return res.status(429).json({
                    success: false,
                    message: "Too many OTP verification attempts. Please try again later.",
                    retry_after_seconds: remainingSeconds,
                });
            }
            const incrementAttemptAndMaybeBlock = async () => {
                const attempts = Number(latestOtpRecord.login_attempt || 0) + 1;
                latestOtpRecord.login_attempt = attempts;
                latestOtpRecord.last_attempt_at = now;
                if (attempts >= OTP_MAX_ATTEMPTS) {
                    latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                }
                await latestOtpRecord.save();
                return attempts;
            };
            if (!isMasterOtp && new Date(latestOtpRecord.expiry_time) < now) {
                await incrementAttemptAndMaybeBlock();
                const securityBlock = await evaluateOtpVerificationAttempt("otp_expired");
                if (securityBlock) {
                    return sendAuthSecurityBlockResponse(res, securityBlock);
                }

                return res.status(422).json({
                    success: false,
                    message: "Invalid or expired OTP.",
                });
            }
            const storedOtp = isMasterOtp ? "" : await CommonHelper.decrypt(latestOtpRecord.otp);
            if (!isMasterOtp && storedOtp !== normalizedOtp) {
                const attempts = await incrementAttemptAndMaybeBlock();
                const securityBlock = await evaluateOtpVerificationAttempt("otp_invalid");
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
            await latestOtpRecord.save();
            return res.status(200).json({
                success: true,
                message: "OTP verified successfully.",
            });
        } catch (error: any) {
            console.error("OTP verification error:", error);
            const statusCode = Number(error?.statusCode || error?.status || 500);
            return res.status(statusCode).json({
                success: false,
                message:
                    statusCode === 500
                        ? "Failed to verify OTP."
                        : error?.message || "Failed to verify OTP.",
            });
        }
    }

    public async verifyOtp(req: Request, res: Response) {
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
        const masterOtp = String(process.env.MASTER_OTP || "").trim();
        const masterOtpAllowedIps = String(process.env.MASTER_OTP_ALLOWED_IPS || "")
            .split(",")
            .map((ip) => ip.trim())
            .filter(Boolean);
        let isMasterOtp = false;
        try {
            const clientIp = await CommonHelper.getClientIp(req);
            const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
            const normalizedClientIp = String(clientIp || "").trim().replace(/^::ffff:/, "");
            const masterOtpSocketIp = String(req?.socket?.remoteAddress ?? req?.connection?.remoteAddress ?? "").trim().replace(/^::ffff:/, "");
            const masterOtpSocketIsLocalProxy = masterOtpSocketIp === "127.0.0.1" || masterOtpSocketIp === "::1";
            /* Only trust the forwarded client IP when the request came from the local reverse proxy;
               a direct hit to the internet-exposed app port presents the caller's own socket address
               and a spoofable CF-Connecting-IP / X-Forwarded-For header, so use the socket peer there. */
            const trustedClientIp = masterOtpSocketIsLocalProxy ? normalizedClientIp : masterOtpSocketIp;
            const masterOtpIpAllowed =
                masterOtpAllowedIps.includes("*") || masterOtpAllowedIps.includes(trustedClientIp);
            const masterOtpEnabled = masterOtp !== "" && (!isProduction || masterOtpIpAllowed);
            isMasterOtp = masterOtpEnabled && normalizedOtp === masterOtp;
            if (!isMasterOtp && masterOtp !== "" && normalizedOtp === masterOtp) {
                console.warn(
                    `[MASTER_OTP] rejected: correct code, ip not allowed ip=${trustedClientIp} allowlist_size=${masterOtpAllowedIps.length} production=${isProduction}`,
                );
            }
            if (isMasterOtp) {
                console.warn(
                    `[MASTER_OTP] bypass used email=${normalizedEmail} device=${normalizedDeviceId} ip=${trustedClientIp} env=${process.env.ENVIRONMENT || ""}`,
                );
            }
            const securityUser = await User.findOne({
                where: {
                    email: normalizedEmail,
                },
                attributes: ["uuid", "company_uuid"],
                raw: true,
            });
            const otpVerificationContext = buildAuthAlertContext(
                clientIp,
                {
                    email: normalizedEmail,
                    device_id: normalizedDeviceId,
                    channel: "verify_otp",
                },
                securityUser,
                scopeCountry,
            );
            const otpVerificationBlock = await checkAuthActionBlock("otp_verification_ip_velocity", otpVerificationContext);
            if (otpVerificationBlock) {
                return sendAuthSecurityBlockResponse(res, otpVerificationBlock);
            }
            const loginBlock = await checkAuthActionBlock("user_login_failure_velocity", otpVerificationContext);
            if (loginBlock) {
                return sendAuthSecurityBlockResponse(res, loginBlock);
            }
            const evaluateOtpVerificationAttempt = async (reason: string) => {
                const context = {
                    ...otpVerificationContext,
                    payload: {
                        ...otpVerificationContext.payload,
                        reason,
                    },
                };

                const otpSecurityBlock = await evaluateAuthAction("otp_verification_ip_velocity", context);
                if (otpSecurityBlock) {
                    return otpSecurityBlock;
                }

                return evaluateAuthAction(
                    "user_login_failure_velocity",
                    context,
                    {
                        notifyUserUuid: securityUser?.uuid || null,
                        logPrefix: "AuthController ~ verifyOtp",
                    },
                );
            };

            const now = new Date();
            const activeBlockRecord: any = await Otp.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    blocked_until: {
                        [Op.gt]: now,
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
            const latestOtpRecord: any = await Otp.findOne({
                where: {
                    otp_receiver: normalizedEmail,
                    device_id: normalizedDeviceId,
                    verified: 0,
                },
                limit: 1,
                order: [["id", "DESC"]],
            });
            if (!latestOtpRecord) {
                const securityBlock = await evaluateOtpVerificationAttempt("otp_not_found");
                if (securityBlock) {
                    return sendAuthSecurityBlockResponse(res, securityBlock);
                }

                return res.status(422).json({ success: false, message: "Invalid or expired OTP." });
            }
            // Backward-compatible safeguard for old rows where attempts reached max before blocked_until existed.
            if (latestOtpRecord.login_attempt >= OTP_MAX_ATTEMPTS && !latestOtpRecord.blocked_until) {
                latestOtpRecord.blocked_until = new Date(
                    now.getTime() + OTP_COOLDOWN_MS,
                );
                await latestOtpRecord.save();
            }
            if (latestOtpRecord.blocked_until && new Date(latestOtpRecord.blocked_until) > now) {
                const remainingSeconds = Math.ceil((new Date(latestOtpRecord.blocked_until).getTime() - now.getTime()) / 1000);
                return res.status(429).json({
                    success: false,
                    message: "Too many OTP verification attempts. Please try again later.",
                    retry_after_seconds: remainingSeconds,
                });
            }
            const incrementAttemptAndMaybeBlock = async () => {
                const attempts = Number(latestOtpRecord.login_attempt || 0) + 1;
                latestOtpRecord.login_attempt = attempts;
                latestOtpRecord.last_attempt_at = now;
                if (attempts >= OTP_MAX_ATTEMPTS) {
                    latestOtpRecord.blocked_until = new Date(now.getTime() + OTP_COOLDOWN_MS);
                }
                await latestOtpRecord.save();
                return attempts;
            };
            if (!isMasterOtp && new Date(latestOtpRecord.expiry_time) < now) {
                await incrementAttemptAndMaybeBlock();
                const securityBlock = await evaluateOtpVerificationAttempt("otp_expired");
                if (securityBlock) {
                    return sendAuthSecurityBlockResponse(res, securityBlock);
                }

                return res.status(422).json({ success: false, message: "Invalid or expired OTP." });
            }
            const storedOtp = isMasterOtp ? "" : await CommonHelper.decrypt(latestOtpRecord.otp);
            if (!isMasterOtp && storedOtp !== normalizedOtp) {
                const attempts = await incrementAttemptAndMaybeBlock();
                const securityBlock = await evaluateOtpVerificationAttempt("otp_invalid");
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
            await latestOtpRecord.save();

            let responsePayload: any = {};
            try {
                const organizations = await this.resolvePublicWebsiteSettings(req);
                const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
                const resolvedCompanyUuid = normalizedWebsiteUuid ? await this.resolvePublicCompanyUuidByEmail(normalizedEmail, normalizedWebsiteUuid) : null;
                if (resolvedCompanyUuid) {
                    const findUser = await User.findOne({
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
                        const findCompany: any = await Company.findOne({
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

                        const loginWebsiteError = findCompany ? await this.validateLoginWebsiteAccess(req, findCompany?.website_uuid) : null;
                        const canBuildLoginPayload = findCompany && !loginWebsiteError && findCompany.plan_status !== "INACTIVE" && findCompany.plan_status !== "EXPIRED" && findUser.status === "ACTIVE";

                        if (canBuildLoginPayload) {
                            const findRole = await Role.findOne({
                                where: {
                                    name: findUser.role,
                                },
                                attributes: ["permission"],
                            });
                            const domain: string = (findCompany?.db_name ?? "").replace("mcm_", "") + ".mycountrymobile.com";
                            let sip_credentials: any = createCredentials(findUser?.extension ?? 0);
                            sip_credentials = {
                                ...sip_credentials,
                                extension: findUser?.extension ?? "",
                                password: findUser?.password ?? "",
                                domain,
                                caller_id: findUser?.caller_id,
                            };
                            const planInfo: any = await Plan.findOne({
                                where: {
                                    uuid: findCompany?.plan_uuid,
                                },
                                attributes: ["cost"],
                            });
                            const plan_start_date: any = formatDate();
                            const plan_expiration_date: any = addDays(
                                plan_start_date,
                                findCompany?.plan_duration === 12 ? 360 : (findCompany?.plan_duration ?? 1) * 30
                            );
                            const plan_label = AuthController.getPlanLabel(Number(findCompany?.plan_duration));
                            let plan_cost: any;
                            for (const cost of planInfo?.cost || []) {
                                if (plan_label == cost?.type) {
                                    plan_cost = await CommonHelper.getPlanCost(cost);
                                }
                            }
                            const { remainingDays, planDays } = await CommonHelper.calculateRemainingAndPlanDays(plan_expiration_date, findCompany?.plan_duration);
                            const payableCost = await CommonHelper.calculateDeductCost(plan_cost, planDays, remainingDays);
                            const total_cost = payableCost * (findCompany?.licenses ?? 1);
                            responsePayload = {
                                auth: {
                                    ...findUser?.dataValues,
                                    company_uuid: findCompany?.uuid,
                                    plan_uuid: findCompany?.plan_uuid,
                                    company_name: findCompany?.name,
                                    email_verified: findCompany?.email_verified,
                                    payment_verified: findCompany?.payment_verified,
                                    free_did: findCompany?.free_did,
                                    plan_duration: findCompany?.plan_duration,
                                    licenses: findCompany?.licenses,
                                    country: findCompany?.country,
                                    state: findCompany?.state,
                                    postal_code: findCompany?.postal_code,
                                    city: findCompany?.city,
                                    address: findCompany?.address,
                                    total_cost,
                                    rbac: findRole?.permission ?? {},
                                },
                                sip_credentials,
                                token: generateToken({
                                    uuid: findUser.uuid,
                                }),
                            };

                            const userAgent = req?.headers["user-agent"] || "Unknown";
                            await saveDeviceSession({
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
            } catch (payloadError) {
                console.error("AuthController ~ verifyOtp ~ responsePayload error:", payloadError);
            }

            return res.status(200).json({
                success: true,
                message: "OTP verified successfully.",
                result: responsePayload,
            });
        } catch (error: any) {
            console.error("OTP verification error:", error);
            const statusCode = Number(error?.statusCode || error?.status || 500);
            return res.status(statusCode).json({
                success: false,
                message: statusCode === 500 ? "Failed to verify OTP." : error?.message || "Failed to verify OTP.",
            });
        }
    }

    /* What the sign-up flow's "Setting things up" screen polls: is the
       company's own database built, does it have a number yet, is it a trial.
       Read with the token the sign-up handed back. */
    public async signupStatus(req: any, res: Response) {
        const companyUuid = String(req?.auth?.company_uuid || "");
        if (!companyUuid) return super.sendError(res, "Unauthorized", 401);
        const company: any = await Company.findOne({
            where: { uuid: companyUuid },
            attributes: ["uuid", "name", "db_name", "db_status", "is_trial", "plan_uuid", "plan_status", "licenses", "payment_verified", "created_at"],
            raw: true,
        });
        if (!company) return super.sendError(res, "Company not found", 404);
        const numbers = await DIDNumber.count({ where: { company_uuid: companyUuid, status: "A" } });
        return super.sendSuccess(res, "Sign-up status", {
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
    }

    /* Try the workspace build again for the caller's own company. Safe to
       call as often as the screen likes: databaseHandle only acts on
       db_status = 0 and createDatabase is idempotent. */
    public async signupProvisionRetry(req: any, res: Response) {
        const companyUuid = String(req?.auth?.company_uuid || "");
        if (!companyUuid) return super.sendError(res, "Unauthorized", 401);
        await AuthController.databaseHandle(companyUuid);
        const company: any = await Company.findOne({ where: { uuid: companyUuid }, attributes: ["db_status"], raw: true });
        return super.sendSuccess(res, "Provisioning attempted", { workspace_ready: Number(company?.db_status) === 1 });
    }

    public static async databaseHandle(uuid: string | null = null) {
        let condition: any = {
            db_status: 0,
        };
        if (uuid) {
            condition.uuid = uuid;
        }
        try {
            const model = await Company.findAll({
                where: condition,
            });
            if (model.length > 0) {
                for (const _value of model) {
                    try {
                        await TenantDatabaseService.createDatabase(
                            _value.db_name,
                        );
                        await Company.update(
                            {
                                db_status: 1,
                            },
                            {
                                where: {
                                    id: _value.id,
                                },
                            },
                        );
                    } catch (innerError) {
                        console.error(
                            "[databaseHandle] Error processing company:",
                            {
                                id: _value.id,
                                db_name: _value.db_name,
                                error: innerError,
                            },
                        );
                    }
                }
            } else {
            }
        } catch (error) {
            console.error("[databaseHandle] Fatal error:", error);
        }
    }

    public async Registeration(req: Request, res: Response) {
        const { phone, email = null, country = null, name = null } = req.body;
        const where: WhereOptions = {};
        if (phone && !email) {
            where.phone = CommonHelper.sanitizePhoneNumber(phone);
        } else {
            where[Op.or as any] = [
                {
                    phone: CommonHelper.sanitizePhoneNumber(phone),
                },
                {
                    email: email,
                },
            ];
        }
        const findUser = await User.findOne({
            where,
        });
        if (findUser && !email) {
            const findCompany = await Company.findOne({
                where: {
                    uuid: findUser.company_uuid,
                },
                attributes: ["uuid", "name", "db_name"],
            });
            let domain: string =
                (findCompany?.db_name ?? "").replace("mcm_", "") +
                ".mycountrymobile.com";
            let sip_credentials: any = createCredentials(
                findUser?.extension ?? 0,
            );
            sip_credentials = {
                ...sip_credentials,
                extension: findUser?.extension ?? "",
                password: findUser?.password ?? "",
                domain,
                caller_id: findUser?.caller_id,
            };
            return sendSuccess(res, AUTH.LOGGED_IN, {
                auth: {
                    ...findUser?.dataValues,
                    company_uuid: findCompany?.uuid,
                    company_name: findCompany?.name,
                },
                sip_credentials,
                token: generateToken({
                    uuid: findUser.uuid,
                }),
            });
        } else if (!findUser && email && country && name) {
            let password = generatePassword();
            while (await CommonHelper.isBreachedPassword(password)) {
                password = generatePassword();
            }
            let customerTxn: Transaction = await sequelize.transaction();
            let extension = process.env.DEFAULT_EXTENSION as unknown as number;
            let _createCompany,
                _createSite,
                _createUser = null;
            try {
                let db_name = `mcm_${+new Date()}`;
                _createCompany = await Company.create(
                    {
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
                    },
                    {
                        returning: true,
                    },
                );
                _createSite = await Site.create(
                    {
                        company_uuid: _createCompany.uuid,
                        name: _createCompany.name,
                        address: "NA",
                        city: "NA",
                        state: "NA",
                        country: _createCompany.country,
                        postal_code: "NA",
                        is_default: true,
                    },
                    {
                        returning: true,
                    },
                );
                const getRole = await Role.findOne({
                    where: {
                        name: "ADMIN",
                    },
                    attributes: ["uuid"],
                });
                _createUser = await User.create(
                    {
                        first_name: name.split(" ")[0],
                        role: "ADMIN",
                        role_uuid: getRole?.uuid,
                        last_name: name.split(" ")[1] ?? "NA",
                        phone: CommonHelper.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: "ACTIVE",
                        created_by: CreatedByEnum2.COMPANY,
                        password,
                    },
                    {
                        returning: true,
                    },
                );
                await customerTxn.commit();
            } catch (error: any) {
                await customerTxn.rollback();
                return super.sendError(res, error);
            }
            let domain: string =
                (_createCompany?.db_name ?? "").replace("mcm_", "") +
                ".mycountrymobile.com";
            let sip_credentials: any = createCredentials(
                _createUser?.extension ?? 0,
            );
            sip_credentials = {
                ...sip_credentials,
                extension: _createUser?.extension ?? "",
                password: _createUser?.password ?? "",
                domain,
                caller_id: _createUser?.caller_id,
            };
            return sendSuccess(res, USER.INSERT, {
                auth: {
                    ..._createUser?.dataValues,
                    company_uuid: _createCompany?.uuid,
                    company_name: _createSite?.name,
                },
                sip_credentials,
                token: generateToken({
                    uuid: _createUser.uuid,
                }),
            });
        }
        return super.sendSuccess(
            res,
            findUser?.phone === phone.replace("+", "")
                ? AUTH.PHONE_NOT_UNIQUE
                : AUTH.EMAIL_NOT_UNIQUE,
            null,
            200,
            false,
        );
    }

    // Method to purchase DID
    public async purchaseDid(req: Request, res: Response): Promise<object> {
        try {
            // Get the SKU ID by calling the getSkuID method
            const skuID = await super.getSkuID(); // Calls the getSkuID method to fetch SKU info
            if (!skuID) {
                return super.sendError(res, "No SKUs available to purchase.");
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
            const response: AxiosResponse<any> = await axios.post(
                `${DID_WW_URL}orders`,
                postData,
                {
                    headers: WW_HEADER,
                },
            );
            return super.sendSuccess(
                res,
                "Order placed successfully.",
                response.data,
            );
        } catch (error: any) {
            console.error("Error purchasing DID:", error);
            return super.sendError(res, error);
        }
    }

    public async verifySocketToken(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const user = req.auth;
            return super.sendSuccess(response, "Success", {
                message: "User.",
                user: user,
            });
        } catch (error: any) {
            if (!error?.HttpStatusCode) {
                return super.sendError(response, error.message);
            } else {
                return super.sendError(response, "Unexpected error occured");
            }
        }
    }

    public static async getInboundSmsData(decodedData: any): Promise<any> {
        const jsonResponse = JSON.stringify(decodedData);
        Webhook.create({
            response: jsonResponse,
        });
        const source = decodedData?.SMS_SRC_ADDR;
        const destination = decodedData?.SMS_DST_ADDR;
        if (source === destination) {
            throw new Error("source and destination should not be same");
        }
        const getDidDetails = await DIDNumber.findOne({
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
                did_number: CommonHelper.sanitizePhoneNumber(destination),
            },
        });
        if (!getDidDetails) {
            throw new Error("DID details not found");
        }
        const checkSourceCompany = await DIDNumber.findOne({
            where: {
                company_uuid: getDidDetails?.company_uuid,
                did_number: CommonHelper.sanitizePhoneNumber(source, false),
            },
        });
        if (checkSourceCompany) {
            throw new Error("You can not send sms to own number");
        }
        const userUuid = getDidDetails?.user_uuid
            ? getDidDetails?.user_uuid
            : getDidDetails?.created_by;
        let getUsersByExtensions: any[] = [];
        let getUser: any = await User.findOne({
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
                    model: DeviceSecurity,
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
            const companyUuid = getDidDetails?.company_uuid ?? undefined;
            const getCompany = await Company.findOne({
                where: {
                    uuid: companyUuid,
                },
            });
            const domain = getCompany?.db_name
                .replace("mcm_", "")
                .concat(process.env.DOMAIN_SUFFIX ?? "")
                .replace("@", ".");
            getUser = {
                ...getUser.dataValues,
                name: `${getUser?.first_name} ${getUser?.last_name}`,
                domain: domain,
                settings: getUser?.notification_settings,
            };
            getUsersByExtensions.push({
                uuid: getUser?.uuid,
                company_uuid: getUser?.company_uuid,
                domain: domain,
                extension: getUser?.extension,
            });
        }
        return {
            getDidDetails,
            getUser,
            getUsersByExtensions,
        };
    }

    public static async getOmniInboundSmsData(decodedData: any): Promise<any> {
        // const jsonResponse = JSON.stringify(decodedData);
        // Webhook.create({ response: jsonResponse });
        // const chatId: string = decodedData?.entry?.[0]?.id;
        let whereCond: any = {};
        if (
            decodedData.omniChannelType === "facebook" ||
            decodedData.omniChannelType === "instagram"
        ) {
            whereCond = {
                omni_number: decodedData?.entry?.[0]?.id,
            };
        }
        if (decodedData.omniChannelType === "whatsapp") {
            whereCond = {
                omni_number: `${CommonHelper.sanitizePhoneNumber(decodedData?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number)}`,
            };
        }
        if (decodedData.omniChannelType === "telegram") {
            whereCond = {
                omni_number: decodedData?.businessId,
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
        const getOmniChannelDetails = await OmaniChannel.findOne({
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
        const userUuid = getOmniChannelDetails?.user_uuid ?? undefined;
        let getUsersByExtensions: any[] = [];
        let getUser: any = await User.findOne({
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
                    model: DeviceSecurity,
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
            const companyUuid =
                getOmniChannelDetails?.company_uuid ?? undefined;
            const getCompany = await Company.findOne({
                where: {
                    uuid: companyUuid,
                },
            });
            const domain = getCompany?.db_name
                .replace("mcm_", "")
                .concat(process.env.DOMAIN_SUFFIX ?? "")
                .replace("@", ".");
            getUser = {
                ...getUser.dataValues,
                name: `${getUser?.first_name} ${getUser?.last_name}`,
                domain: domain,
                settings: getUser?.notification_settings,
            };
            getUsersByExtensions.push({
                uuid: getUser?.uuid,
                company_uuid: getUser?.company_uuid,
                site_uuid: getUser?.site_uuid,
                domain: domain,
                extension: getUser?.extension,
            });
        }
        return {
            getOmniChannelDetails,
            getUser,
            getUsersByExtensions,
        };
    }

    public async changePassword(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const requestData = req.body;
            const user = req.auth as IAuth;
            const getUser: any = await User.findOne({
                where: {
                    uuid: user?.uuid,
                },
                attributes: ["uuid", "password"],
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        attributes: ["uuid"],
                        required: false,
                    },
                ],
            });
            const { old_password, new_password } = requestData;
            if (old_password === new_password) {
                return super.sendError(
                    response,
                    "New password must be different from the old password.",
                );
            }
            const isMatch = await compare(old_password, getUser?.password);
            if (!isMatch) {
                return super.sendError(response, "Old password is incorrect");
            }
            if (await CommonHelper.isBreachedPassword(new_password)) {
                return super.sendError(response, "This password has been found in a data breach. Please choose a different password.");
            }
            await User.update(
                {
                    password: await hash(new_password, 10),
                },
                {
                    where: {
                        uuid: user?.uuid,
                    },
                },
            );
            // logging out user from all devices
            let device_securities = getUser?.devices.map(
                (devices: any) => devices.uuid,
            );
            let logOutPayload = {
                type: "all",
                user_uuid: getUser?.uuid,
                device_securities,
            };
            await AuthController.logOutUser(logOutPayload);
            return super.sendSuccess(response, "Password updated successfully");
        } catch (error: any) {
            if (!error?.HttpStatusCode) {
                return super.sendError(response, error);
            } else {
                return super.sendError(response, "Unexpected error occurred");
            }
        }
    }

    public async forgotPassword(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const requestData = req.body;
            await CaptchaService.validateRequest(requestData, req);

            const { email } = requestData;
            const organizations = await this.resolvePublicWebsiteSettings(req);
            if (!organizations) {
                return super.sendError(response, "Website settings not found.");
            }

            const normalizedWebsiteUuid = String(organizations?.uuid ?? "").trim();
            const resolvedCompanyUuid = await this.resolvePublicCompanyUuidByEmail(email, normalizedWebsiteUuid);
            if (!resolvedCompanyUuid) {
                return super.sendError(response, "Email does not exist");
            }

            const getUser: any = await User.findOne({
                where: {
                    email: email,
                    company_uuid: resolvedCompanyUuid,
                },
                include: [
                    {
                        model: Company,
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
                        model: DeviceSecurity,
                        as: "devices",
                        attributes: ["uuid"],
                        required: false,
                    },
                ],
            });
            if (!getUser) {
                return super.sendError(response, "Email does not exist");
            }

            /* Check daily request limit (Start) */
            const now = moment();
            const dayStart = now.clone().startOf("day").toDate();
            const dayEnd = now.clone().endOf("day").toDate();
            const [dailyRequestCount, latestRequest] = await Promise.all([
                PasswordResetRequestLog.count({
                    where: {
                        user_uuid: getUser.uuid,
                        type: FORGOT_PASSWORD_REQUEST_TYPE,
                        created_at: {
                            [Op.gte]: dayStart,
                            [Op.lte]: dayEnd,
                        },
                    },
                }),
                PasswordResetRequestLog.findOne({
                    where: {
                        user_uuid: getUser.uuid,
                        type: FORGOT_PASSWORD_REQUEST_TYPE,
                    },
                    attributes: ["created_at"],
                    order: [["created_at", "DESC"]],
                }),
            ]);

            if (dailyRequestCount >= FORGOT_PASSWORD_DAILY_LIMIT) {
                return super.sendError(response, "You have reached the password reset request limit for today. Please try again tomorrow.", null, 429);
            }

            if (latestRequest) {
                const nextAllowedAt = moment(latestRequest.created_at).add(FORGOT_PASSWORD_COOLDOWN_MINUTES, "minutes");
                if (nextAllowedAt.isAfter(now)) {
                    return super.sendError(response, "Please wait 5 minutes before requesting another password reset link.", null, 429);
                }
            }
            /* Check daily request limit (End) */

            /* Delete old tokens */
            await VerificationToken.destroy({ where: { email: getUser.email } });
            const nowFormatted = moment().format("YYYY-MM-DD HH:mm:ss");
            const tokenString = `${nowFormatted}~${getUser.uuid}~${getUser.email}~forgot-password`;
            const token = await CommonHelper.encrypt(tokenString);
            await VerificationToken.create({
                email: getUser.email,
                token: token,
                created_at: new Date(nowFormatted),
            });
            const getWebsiteUrl = await CommonHelper.getWebsiteUrl(getUser.company.uuid);
            const verificationLink = `${getWebsiteUrl}/reset-password?token=${token}`;
            let device_securities = getUser?.devices.map(
                (devices: any) => devices.uuid,
            );
            // logging out user from all devices
            let logOutPayload = {
                type: "all",
                user_uuid: getUser?.uuid,
                device_securities,
            };
            await AuthController.logOutUser(logOutPayload);

            let notificationPayloadData: any = {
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

            await SmsController.sendNotification(notificationPayloadData, getUser?.email, null, request, getUser?.company?.uuid ?? getUser?.company_uuid ?? null);
            await PasswordResetRequestLog.create({
                user_uuid: getUser.uuid,
                email: getUser.email,
                type: FORGOT_PASSWORD_REQUEST_TYPE,
            });

            return super.sendSuccess(response, "Mail sent successfully");
        } catch (error: any) {
            console.error("🚀 ~ AuthController ~ forgotPassword ~ error:", error);
            if (error?.HttpStatusCode) {
            } else {
                return super.sendError(response, error.message);
            }
        }
    }

    public async verifyPassword(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const requestData = req.body;
            const { token, password } = requestData;
            let decryptedToken: string;
            try {
                decryptedToken = await CommonHelper.decrypt(token);
            } catch (error: any) {
                return super.sendError(response, `Invalid verification token. ${error?.message}`);
            }
            const tokenParts = decryptedToken.split("~");
            if (!tokenParts[1] || !tokenParts[3] || tokenParts[3] !== "forgot-password") {
                return super.sendError(response, `Invalid verification token`);
            }
            const [createdAt, userUuid, userEmail] = tokenParts;
            const user = await User.findOne({
                where: {
                    uuid: userUuid,
                    email: userEmail,
                },
            });
            if (!user) {
                return super.sendError(response, `Invalid verification token for this email`);
            }
            const verificationToken = await VerificationToken.findOne({
                where: {
                    email: userEmail,
                    token,
                }
            });
            const tokenCreationTime = moment(createdAt);
            const isExpired = tokenCreationTime.add(15, "minutes").isBefore(moment());
            if (!verificationToken || isExpired) {
                return super.sendError(response, `Verification token expired`);
            }
            if (await CommonHelper.isBreachedPassword(password)) {
                return super.sendError(response, "This password has been found in a data breach. Please choose a different password.");
            }
            await User.update(
                { password: await hash(password, 10) },
                { where: { uuid: userUuid } }
            );
            await VerificationToken.destroy({ where: { email: userEmail } });

            let notificationPayloadData: any = {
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
            await SmsController.sendNotification(notificationPayloadData, user?.email, null, request, user?.company_uuid ?? null);

            return super.sendSuccess(response, "Password changed successfully");
        } catch (error: any) {
            if (error?.HttpStatusCode) {
                return super.sendError(response, "Unexpected error occurred");
            } else {
                return super.sendError(response, error.message);
            }
        }
    }

    public async updateUserSetting(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const user = req?.auth;
            const requestData = req.body;
            const { key, value } = requestData;
            const checkUserExist = await User.findOne({
                where: {
                    uuid: user?.uuid,
                },
            });
            if (!checkUserExist) {
                return super.sendError(response, "User does not exist");
            }
            if (key === "notification_settings") {
                /* One column, one shape: `users.notification_settings` is FLAT
                   (`{ voicemail: {...}, missed: {...}, ... }`). Older web builds post
                   the choices wrapped as `{ notification_settings: {...} }`; the
                   wrapper is peeled here so the column never carries it again. See
                   helpers/notificationSettings.ts for why. */
                const flat = flattenNotificationSettings(value);
                if (!flat) {
                    return super.sendError(
                        response,
                        "Notification settings must hold at least one event with its channels",
                    );
                }
                await User.update(
                    { notification_settings: flat },
                    { where: { uuid: user?.uuid } },
                );
                return super.sendSuccess(response, "Setting updated successfully");
            }
            if (key === "call_forwarding") {
                /* An outside-number row must never be stored switched on without a
                   dialable number: the switch would skip it and the person would
                   believe their mobile rings. See helpers/outsideNumberRows.ts. */
                const normalised = normaliseForwardingRows(value);
                if (normalised.changed.length > 0) {
                    requestData.value = normalised.value;
                }
                let defaultCallerId = requestData.value?.outgoing_calls?.default_caller_id;
                await User.update(
                    {
                        caller_id: CommonHelper.sanitizePhoneNumber(
                            defaultCallerId,
                            false,
                        ),
                    },
                    {
                        where: {
                            uuid: user?.uuid,
                        },
                    },
                );
            }
            await User.update(
                {
                    [key]: requestData.value,
                },
                {
                    where: {
                        uuid: user?.uuid,
                    },
                },
            );
            return super.sendSuccess(response, "Setting updated successfully");
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }
    public static async logOutUser(body: any) {
        const { type, user_uuid, device_securities } = body;
        const normalizedUserUuid = String(user_uuid ?? "").trim();
        let whereCond: any = { user_uuid: normalizedUserUuid };

        if (type === "single") {
            whereCond = {
                ...whereCond,
                uuid: {
                    [Op.in]: device_securities
                }
            };
        } else if (type === "except_himself") {
            const sessionsToLogout = Array.isArray(device_securities) ? device_securities.filter(Boolean) : [];
            if (sessionsToLogout.length === 0) {
                return {
                    success: 1,
                    message: "Logged out successfully",
                };
            }

            whereCond = {
                ...whereCond,
                uuid: {
                    [Op.in]: sessionsToLogout
                }
            };
        }

        const getDeviceSecurities = await DeviceSecurity.findAll({ where: whereCond });
        if (getDeviceSecurities.length) {
            await SocketApiService.callSocketApi(
                "publish-event",
                "POST",
                getDeviceSecurities,
            );
        }

        await DeviceSecurity.destroy({ where: whereCond });

        const remainingDeviceCount = await DeviceSecurity.count({ where: { user_uuid: normalizedUserUuid } });
        if (normalizedUserUuid && remainingDeviceCount === 0) {
            const escapedUserUuid = normalizedUserUuid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            await QueueAgentModel.updateMany(
                {
                    $or: [
                        { "user_detail.user_uuid": normalizedUserUuid },
                        {
                            user_detail: {
                                $type: "string",
                                $regex: escapedUserUuid,
                            },
                        },
                    ],
                },
                {
                    $set: {
                        status: "Logged Out",
                        state: "Logged Out",
                    },
                },
            );
        }

        return {
            success: 1,
            message: "Logged out successfully",
        };
    }

    private async resolvePublicWebsiteSettings(req: Request): Promise<WebsiteSettings | null> {
        const orgHeader = req.headers["x-org-id"];
        const normalizedOrgId = Array.isArray(orgHeader) ? String(orgHeader[0] ?? "").trim() : String(orgHeader ?? "").trim();

        if (normalizedOrgId) {
            return WebsiteSettings.findOne({
                where: {
                    uuid: normalizedOrgId,
                },
            });
        }

        const frontendDomain = String(getFrontendDomain(req) ?? "").trim();
        if (!frontendDomain) {
            return null;
        }

        return WebsiteSettings.findOne({
            where: {
                domain: frontendDomain,
            },
        });
    }

    /* Hands the browser to Auth0. */
    ssoStart(req: IRequest, res: Response): any {
        try {
            const { domain, clientId } = ssoCredentials();
            const website_uuid = String(req.query?.website_uuid || "");
            const state = Buffer.from(
                JSON.stringify({
                    w: website_uuid,
                    n: Math.random().toString(36).slice(2) + Date.now().toString(36),
                }),
            ).toString("base64");
            const params = new URLSearchParams({
                response_type: "code",
                client_id: clientId,
                redirect_uri: SSO_REDIRECT_URI,
                scope: "openid email profile",
                state,
            });
            return res.redirect(`https://${domain}/authorize?${params.toString()}`);
        } catch (error: any) {
            console.error("ssoStart error", error?.message || error);
            return res.redirect(`${SSO_FRONTEND_URL}/?sso_error=start_failed`);
        }
    }

    /* Where Auth0 returns. An authenticated person with no account here is sent
       to finish signing up rather than turned away. */
    async ssoCallback(req: IRequest, res: Response): Promise<any> {
        const fe = SSO_FRONTEND_URL;
        try {
            const { domain, clientId, clientSecret } = ssoCredentials();
            const code = req.query?.code;
            if (!code) return res.redirect(`${fe}/?sso_error=missing_code`);

            let state: any = {};
            try {
                state = JSON.parse(
                    Buffer.from(String(req.query?.state || ""), "base64").toString("utf8"),
                );
            } catch {
                state = {};
            }

            let tokenResp: AxiosResponse;
            try {
                tokenResp = await axios.post(
                    `https://${domain}/oauth/token`,
                    {
                        grant_type: "authorization_code",
                        client_id: clientId,
                        client_secret: clientSecret,
                        code,
                        redirect_uri: SSO_REDIRECT_URI,
                    },
                    { headers: { "Content-Type": "application/json" } },
                );
            } catch (error: any) {
                console.error("sso token exchange", error?.response?.data || error?.message);
                return res.redirect(`${fe}/?sso_error=token_exchange`);
            }

            const claims = ssoDecodeJwtPayload(tokenResp?.data?.id_token);
            const email = String(claims?.email || "").trim().toLowerCase();
            if (!email) return res.redirect(`${fe}/?sso_error=no_email`);

            const name = claims?.name || "";
            const toSignup = () =>
                res.redirect(
                    `${fe}/?sso_signup=${encodeURIComponent(ssoMakeSignupToken(email, name))}` +
                        `&email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`,
                );

            const companyUuid = await this.resolvePublicCompanyUuidByEmail(email, String(state.w || ""));
            if (!companyUuid) return toSignup();

            const findUser: any = await User.findOne({
                where: { email, company_uuid: companyUuid },
                attributes: ["uuid", "company_uuid", "extension", "status", "role"],
            });
            if (!findUser) return toSignup();
            if (findUser.status !== "ACTIVE") return res.redirect(`${fe}/?sso_error=inactive`);

            const token = generateToken({ uuid: findUser.uuid });
            const clientIp = await CommonHelper.getClientIp(req);
            await saveDeviceSession({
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
            } as any);
            return res.redirect(`${fe}/?sso_token=${encodeURIComponent(token)}`);
        } catch (error: any) {
            console.error("ssoCallback error", error?.message || error);
            return res.redirect(`${fe}/?sso_error=failed`);
        }
    }

    /* Sends the browser to the company's own identity provider. Every failure
       redirects back to the sign-in page carrying a reason, because a blank
       redirect is impossible to support over the phone. */
    async samlLogin(req: IRequest, res: Response): Promise<any> {
        const fe = SSO_FRONTEND_URL;
        try {
            const companyUuid = String(req.params?.company_uuid || "");
            const company: any = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "db_name"],
            });
            if (!company) return res.redirect(`${fe}/?sso_error=unknown_company`);

            const sso = await samlLoadTenantSecurity(company.db_name);
            if (!sso?.enabled || !sso.idp_sso_url || !sso.idp_certificate) {
                return res.redirect(`${fe}/?sso_error=saml_not_configured`);
            }

            const client = samlBuildClient(sso, companyUuid);
            const url = await client.getAuthorizeUrlAsync({}, {}, {});
            return res.redirect(url);
        } catch (error) {
            console.error("samlLogin error", error);
            return res.redirect(`${fe}/?sso_error=saml_start_failed`);
        }
    }

    /* Where the identity provider posts the signed assertion back. */
    async samlAcs(req: IRequest, res: Response): Promise<any> {
        const fe = SSO_FRONTEND_URL;
        try {
            const companyUuid = String(req.params?.company_uuid || "");
            const company: any = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "db_name"],
            });
            if (!company) return res.redirect(`${fe}/?sso_error=unknown_company`);

            const sso = await samlLoadTenantSecurity(company.db_name);
            if (!sso?.enabled || !sso.idp_sso_url || !sso.idp_certificate) {
                return res.redirect(`${fe}/?sso_error=saml_not_configured`);
            }

            const client = samlBuildClient(sso, companyUuid);
            let profile: any;
            try {
                const result = await client.validatePostResponseAsync(req.body || {});
                profile = result?.profile;
            } catch (error: any) {
                console.error("saml assertion validation failed", error?.message);
                return res.redirect(`${fe}/?sso_error=saml_invalid_assertion`);
            }

            const email = String(profile?.email || profile?.nameID || "").trim().toLowerCase();
            if (!email) return res.redirect(`${fe}/?sso_error=saml_no_email`);

            let findUser: any = await User.findOne({
                where: { email, company_uuid: companyUuid },
                attributes: ["uuid", "company_uuid", "extension", "status"],
            });

            if (!findUser) {
                /* This company already configured its own SAML IdP, so it is an
                   existing, already-paying tenant - a first-time login from that
                   IdP is a new EMPLOYEE, not a new CUSTOMER. Provision them under
                   the existing company instead of sending them to buy a plan. */
                try {
                    findUser = await samlJitProvision(company, email, profile?.displayName || "");
                } catch (provisionError: any) {
                    console.error("samlJitProvision failed", provisionError?.message);
                    return res.redirect(`${fe}/?sso_error=saml_provision_failed`);
                }
            }

            if (findUser.status !== "ACTIVE") return res.redirect(`${fe}/?sso_error=inactive`);

            const token = generateToken({ uuid: findUser.uuid });
            const clientIp = await CommonHelper.getClientIp(req);
            await saveDeviceSession({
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
            } as any);
            return res.redirect(`${fe}/?sso_token=${encodeURIComponent(token)}`);
        } catch (error) {
            console.error("samlAcs error", error);
            return res.redirect(`${fe}/?sso_error=saml_failed`);
        }
    }

    /* The service-provider metadata an administrator uploads to their IdP. */
    async samlMetadata(req: IRequest, res: Response): Promise<any> {
        try {
            const companyUuid = String(req.params?.company_uuid || "");
            const company: any = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "db_name"],
            });
            if (!company) return res.status(404).send("unknown company");

            const sso = (await samlLoadTenantSecurity(company.db_name)) || {};
            const client = samlBuildClient(
                { idp_sso_url: sso.idp_sso_url || "", idp_certificate: sso.idp_certificate || "" },
                companyUuid,
            );
            res.set("Content-Type", "application/xml");
            return res.status(200).send(client.generateServiceProviderMetadata(null, null));
        } catch (error) {
            console.error("samlMetadata error", error);
            return res.status(500).send("metadata error");
        }
    }

    /* Asked by the sign-in page before it shows a password box: does this email
       belong to a company, and does that company sign in by SAML or by OIDC? */
    async ssoResolve(req: IRequest, res: Response): Promise<any> {
        try {
            const email = String(req.query?.email || "").trim().toLowerCase();
            const websiteUuid = String(req.query?.website_uuid || "");
            if (!email) return res.status(400).json({ success: false, message: "email required" });

            const companyUuid = await this.resolvePublicCompanyUuidByEmail(email, websiteUuid);
            if (!companyUuid) return res.status(200).json({ success: true, found: false });

            const company: any = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "db_name"],
            });
            const sso = company ? await samlLoadTenantSecurity(company.db_name) : null;
            if (sso?.enabled && sso.idp_sso_url && sso.idp_certificate) {
                return res
                    .status(200)
                    .json({ success: true, found: true, method: "saml", company_uuid: companyUuid });
            }
            return res.status(200).json({ success: true, found: true, method: "oidc" });
        } catch (error) {
            console.error("ssoResolve error", error);
            return res.status(500).json({ success: false, message: "resolve failed" });
        }
    }

    private async resolvePublicCompanyUuidByEmail(email: string, websiteUuid: string): Promise<string | null> {
        const normalizedEmail = String(email ?? "").trim();
        const normalizedWebsiteUuid = String(websiteUuid ?? "").trim();

        if (!normalizedEmail) {
            return null;
        }

        const users: any[] = await User.findAll({
            where: {
                email: normalizedEmail,
            },
            attributes: ["company_uuid"],
            raw: true,
        });

        if (users.length === 0) {
            return null;
        }

        const companyUuids = Array.from(
            new Set(users.map((user: any) => String(user?.company_uuid ?? "").trim()).filter(Boolean)),
        );

        if (companyUuids.length === 1) {
            return companyUuids[0];
        }

        if (!normalizedWebsiteUuid) {
            return null;
        }

        const company: any = await Company.findOne({
            where: {
                uuid: {
                    [Op.in]: companyUuids,
                },
                website_uuid: normalizedWebsiteUuid,
            },
            attributes: ["uuid"],
            raw: true,
        });

        return company?.uuid ? String(company.uuid).trim() : null;
    }

    private async resolvePublicCompanyUuidByPhone(phone: string, websiteUuid: string): Promise<string | null> {
        const normalizedPhone = CommonHelper.sanitizePhoneNumber(phone);
        const normalizedWebsiteUuid = String(websiteUuid ?? "").trim();

        if (!normalizedPhone) {
            return null;
        }

        const users: any[] = await User.findAll({
            where: {
                phone: normalizedPhone,
            },
            attributes: ["company_uuid"],
            raw: true,
        });

        if (users.length === 0) {
            return null;
        }

        const companyUuids = Array.from(
            new Set(users.map((user: any) => String(user?.company_uuid ?? "").trim()).filter(Boolean)),
        );

        if (companyUuids.length === 1) {
            return companyUuids[0];
        }

        if (!normalizedWebsiteUuid) {
            return null;
        }

        const company: any = await Company.findOne({
            where: {
                uuid: {
                    [Op.in]: companyUuids,
                },
                website_uuid: normalizedWebsiteUuid,
            },
            attributes: ["uuid"],
            raw: true,
        });

        return company?.uuid ? String(company.uuid).trim() : null;
    }

    private async validateLoginWebsiteAccess(req: Request, companyWebsiteUuid: string | null | undefined): Promise<string | null> {
        const frontendDomain = String(getFrontendDomain(req) ?? "").trim();
        if (!frontendDomain) {
            return null;
        }

        const websiteSettings = await WebsiteSettings.findOne({
            where: {
                domain: frontendDomain,
            },
            attributes: ["uuid", "status"],
        });

        if (!websiteSettings) {
            return "Website settings not found.";
        }

        if (Number(websiteSettings.status ?? 1) !== 1) {
            return "This website is currently inactive. Please contact your administrator.";
        }

        const normalizedCompanyWebsiteUuid = String(companyWebsiteUuid ?? "").trim();
        const normalizedRequestedWebsiteUuid = String(websiteSettings.uuid ?? "").trim();

        if (!normalizedCompanyWebsiteUuid || normalizedCompanyWebsiteUuid !== normalizedRequestedWebsiteUuid) {
            return "This account does not exist.";
        }

        return null;
    }
}
