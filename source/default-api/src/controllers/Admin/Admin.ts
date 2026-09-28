import { Request, Response } from "express";
import BaseController from "../BaseController";
import Joi, { ValidationError } from "joi";
import Admin from "@/models/Admin/Admin";
import AUTH from "@/responses/authResponse";
import { generateToken, validatePassword } from "@/helpers/authHelper";
import User from "@/models/User";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import Company from "@/models/Company";
import CommonHelper from "@/helpers/CommonHelper";
import { Op } from "sequelize";
import { CaptchaService } from "@/services/CaptchaService";
import { AlertService } from "@/services/alerts/AlertService";

const ADMIN_SECURITY_SERVICE = "mycountrymobile-api";

const buildAdminBlockedMessage = (retryAfterSeconds?: number | null) =>
    retryAfterSeconds && retryAfterSeconds > 0
        ? `Too many admin login attempts. Please try again after ${retryAfterSeconds} seconds`
        : "Too many admin login attempts. Please try again later";

const logAdminSecurityAlertFailure = (operation: string, error: any): void => {
    console.error("AdminController ~ login ~ security alert request failed:", {
        operation,
        status: error?.response?.status || error?.statusCode || error?.status || null,
        message: error?.message || "Unknown error",
    });
};

const buildAdminLoginAlertContext = (
    clientIp: string,
    email: string,
    admin?: any,
    reason?: string,
    scopeCountry?: string | null,
) => ({
    scopeType: "ip",
    scopeValue: clientIp || email || "unknown",
    scopeCountry: scopeCountry || null,
    userUuid: admin?.uuid || null,
    companyUuid: null,
    payload: {
        email,
        ip_address: clientIp,
        channel: "admin_login",
        ...(admin?.uuid ? { admin_uuid: admin.uuid } : {}),
        ...(reason ? { reason } : {}),
    },
});

const checkAdminLoginBlockSafely = async (alertContext: any) => {
    try {
        return await AlertService.checkActionBlock(
            "login_failure_velocity",
            alertContext,
        );
    } catch (error) {
        logAdminSecurityAlertFailure("checkActionBlock", error);
        return {
            isBlocked: false,
            blockedUntil: null,
            retryAfterSeconds: 0,
            actionType: null,
        };
    }
};

const evaluateAdminLoginFailureSafely = async (alertContext: any) => {
    try {
        return await AlertService.evaluateAction(
            "login_failure_velocity",
            alertContext,
            ADMIN_SECURITY_SERVICE,
        );
    } catch (error) {
        logAdminSecurityAlertFailure("evaluateAction", error);
        return {
            actionTriggered: false,
            blockedUntil: null,
            retryAfterSeconds: 0,
            actionType: null,
        };
    }
};

export default class AdminController extends BaseController {
    constructor() {
        super();
        this.login = this.login.bind(this);
    }

    public async login(req: Request, res: Response): Promise<any> {
        const validator = Joi.object({
            email: Joi.string().email().empty().required().max(60).trim(true).messages({
                "string.base": "Email should be a type of text.",
                "string.email": "Please enter valid email address.",
                "string.empty": "Email cannot be an empty field.",
                "any.required": "Email is a required field.",
            }),
            password: Joi.string().required(),
            rememberMe: Joi.boolean().optional(),
            captchaToken: Joi.string().trim().allow("", null).optional()
        });

        const { error, value } = validator.validate(req.body) as {
            error: ValidationError;
            value: { email: string; password: string; rememberMe?: boolean };
        };

        if (error) {
            return this.sendError(res, error.details[0].message)
        }

        const { email, password, rememberMe = false } = value
        const clientIp = await CommonHelper.getClientIp(req);
        const scopeCountry = await CommonHelper.getClientIpGeolocation(req, clientIp);
        const adminLoginContext = buildAdminLoginAlertContext(clientIp, email, undefined, undefined, scopeCountry);
        const activeBlock = await checkAdminLoginBlockSafely(adminLoginContext);

        if (activeBlock?.isBlocked) {
            return this.sendError(
                res,
                buildAdminBlockedMessage(activeBlock?.retryAfterSeconds),
                null,
                429,
            );
        }

        await CaptchaService.validateRequest(value, req);

        const model = await Admin.findOne({
            where: { email },
            attributes: ["uuid", "name", "email", "phone", "role", "access_permissions", "profile", "password"],
        });
        if (model) {
            const validatePsw = await validatePassword(password, model.password);
            if (validatePsw) {
                return this.sendSuccess(res, AUTH.LOGGED_IN, {
                    auth: model.dataValues,
                    token: generateToken({ uuid: model.uuid }, rememberMe),
                });
            }
            const alertResult = await evaluateAdminLoginFailureSafely(
                buildAdminLoginAlertContext(clientIp, email, model, "incorrect_password", scopeCountry),
            );
            if (alertResult?.actionTriggered) {
                return this.sendError(
                    res,
                    buildAdminBlockedMessage(alertResult?.retryAfterSeconds),
                    null,
                    429,
                );
            }

            return this.sendError(res, AUTH.INCORRECT_PASSWORD)
        }
        const alertResult = await evaluateAdminLoginFailureSafely(
            buildAdminLoginAlertContext(clientIp, email, null, "email_not_found", scopeCountry),
        );
        if (alertResult?.actionTriggered) {
            return this.sendError(
                res,
                buildAdminBlockedMessage(alertResult?.retryAfterSeconds),
                null,
                429,
            );
        }

        return this.sendError(res, "Email doesn't exist.")
    }

    public async loginWithToken(req: Request, res: Response): Promise<any> {
        const { uuid } = req.params
        const userAgent = req?.headers['user-agent'] || 'Unknown';

        const user = await User.findOne({
            where: { uuid, role: { [Op.in]: ['ADMIN', 'SUB-ADMIN'] } }, attributes: ["uuid", "role", "company_uuid"],
        });

        if (!user) return super.sendError(res, "User not found")

        const token = generateToken({ uuid, fromAdmin: true });
        await DeviceSecurity.create({
            company_uuid: user?.company_uuid,
            user_uuid: user?.uuid,
            extension: user?.extension,
            ip_address: await CommonHelper.getClientIp(req),
            user_agent: userAgent,
            version: null,
            token: await CommonHelper.encrypt(token),
            device_id: null,
            device_type: "W",
        });
        return super.sendSuccess(res, "Token generated", { token, role: user.role });
    }
}
