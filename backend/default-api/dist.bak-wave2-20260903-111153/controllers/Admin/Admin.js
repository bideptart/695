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
const BaseController_1 = __importDefault(require("../BaseController"));
const joi_1 = __importDefault(require("joi"));
const Admin_1 = __importDefault(require("../../models/Admin/Admin"));
const authResponse_1 = __importDefault(require("../../responses/authResponse"));
const authHelper_1 = require("../../helpers/authHelper");
const User_1 = __importDefault(require("../../models/User"));
const DeviceSecurityModel_1 = __importDefault(require("../../models/DeviceSecurityModel"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const sequelize_1 = require("sequelize");
const CaptchaService_1 = require("../../services/CaptchaService");
const AlertService_1 = require("../../services/alerts/AlertService");
const ADMIN_SECURITY_SERVICE = "mycountrymobile-api";
const buildAdminBlockedMessage = (retryAfterSeconds) => retryAfterSeconds && retryAfterSeconds > 0
    ? `Too many admin login attempts. Please try again after ${retryAfterSeconds} seconds`
    : "Too many admin login attempts. Please try again later";
const logAdminSecurityAlertFailure = (operation, error) => {
    var _a;
    console.error("AdminController ~ login ~ security alert request failed:", {
        operation,
        status: ((_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status) || (error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || null,
        message: (error === null || error === void 0 ? void 0 : error.message) || "Unknown error",
    });
};
const buildAdminLoginAlertContext = (clientIp, email, admin, reason, scopeCountry) => ({
    scopeType: "ip",
    scopeValue: clientIp || email || "unknown",
    scopeCountry: scopeCountry || null,
    userUuid: (admin === null || admin === void 0 ? void 0 : admin.uuid) || null,
    companyUuid: null,
    payload: Object.assign(Object.assign({ email, ip_address: clientIp, channel: "admin_login" }, ((admin === null || admin === void 0 ? void 0 : admin.uuid) ? { admin_uuid: admin.uuid } : {})), (reason ? { reason } : {})),
});
const checkAdminLoginBlockSafely = (alertContext) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        return yield AlertService_1.AlertService.checkActionBlock("login_failure_velocity", alertContext);
    }
    catch (error) {
        logAdminSecurityAlertFailure("checkActionBlock", error);
        return {
            isBlocked: false,
            blockedUntil: null,
            retryAfterSeconds: 0,
            actionType: null,
        };
    }
});
const evaluateAdminLoginFailureSafely = (alertContext) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        return yield AlertService_1.AlertService.evaluateAction("login_failure_velocity", alertContext, ADMIN_SECURITY_SERVICE);
    }
    catch (error) {
        logAdminSecurityAlertFailure("evaluateAction", error);
        return {
            actionTriggered: false,
            blockedUntil: null,
            retryAfterSeconds: 0,
            actionType: null,
        };
    }
});
class AdminController extends BaseController_1.default {
    constructor() {
        super();
        this.login = this.login.bind(this);
    }
    login(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const validator = joi_1.default.object({
                email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
                    "string.base": "Email should be a type of text.",
                    "string.email": "Please enter valid email address.",
                    "string.empty": "Email cannot be an empty field.",
                    "any.required": "Email is a required field.",
                }),
                password: joi_1.default.string().required(),
                rememberMe: joi_1.default.boolean().optional(),
                captchaToken: joi_1.default.string().trim().allow("", null).optional()
            });
            const { error, value } = validator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message);
            }
            const { email, password, rememberMe = false } = value;
            const clientIp = yield CommonHelper_1.default.getClientIp(req);
            const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(req, clientIp);
            const adminLoginContext = buildAdminLoginAlertContext(clientIp, email, undefined, undefined, scopeCountry);
            const activeBlock = yield checkAdminLoginBlockSafely(adminLoginContext);
            if (activeBlock === null || activeBlock === void 0 ? void 0 : activeBlock.isBlocked) {
                return this.sendError(res, buildAdminBlockedMessage(activeBlock === null || activeBlock === void 0 ? void 0 : activeBlock.retryAfterSeconds), null, 429);
            }
            yield CaptchaService_1.CaptchaService.validateRequest(value, req);
            const model = yield Admin_1.default.findOne({
                where: { email },
                attributes: ["uuid", "name", "email", "phone", "role", "access_permissions", "profile", "password"],
            });
            if (model) {
                const validatePsw = yield (0, authHelper_1.validatePassword)(password, model.password);
                if (validatePsw) {
                    return this.sendSuccess(res, authResponse_1.default.LOGGED_IN, {
                        auth: model.dataValues,
                        token: (0, authHelper_1.generateToken)({ uuid: model.uuid }, rememberMe),
                    });
                }
                const alertResult = yield evaluateAdminLoginFailureSafely(buildAdminLoginAlertContext(clientIp, email, model, "incorrect_password", scopeCountry));
                if (alertResult === null || alertResult === void 0 ? void 0 : alertResult.actionTriggered) {
                    return this.sendError(res, buildAdminBlockedMessage(alertResult === null || alertResult === void 0 ? void 0 : alertResult.retryAfterSeconds), null, 429);
                }
                return this.sendError(res, authResponse_1.default.INCORRECT_PASSWORD);
            }
            const alertResult = yield evaluateAdminLoginFailureSafely(buildAdminLoginAlertContext(clientIp, email, null, "email_not_found", scopeCountry));
            if (alertResult === null || alertResult === void 0 ? void 0 : alertResult.actionTriggered) {
                return this.sendError(res, buildAdminBlockedMessage(alertResult === null || alertResult === void 0 ? void 0 : alertResult.retryAfterSeconds), null, 429);
            }
            return this.sendError(res, "Email doesn't exist.");
        });
    }
    loginWithToken(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const userAgent = (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown';
            const user = yield User_1.default.findOne({
                where: { uuid, role: { [sequelize_1.Op.in]: ['ADMIN', 'SUB-ADMIN'] } }, attributes: ["uuid", "role", "company_uuid"],
            });
            if (!user)
                return _super.sendError.call(this, res, "User not found");
            const token = (0, authHelper_1.generateToken)({ uuid, fromAdmin: true });
            yield DeviceSecurityModel_1.default.create({
                company_uuid: user === null || user === void 0 ? void 0 : user.company_uuid,
                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                extension: user === null || user === void 0 ? void 0 : user.extension,
                ip_address: yield CommonHelper_1.default.getClientIp(req),
                user_agent: userAgent,
                version: null,
                token: yield CommonHelper_1.default.encrypt(token),
                device_id: null,
                device_type: "W",
            });
            return _super.sendSuccess.call(this, res, "Token generated", { token, role: user.role });
        });
    }
}
exports.default = AdminController;
