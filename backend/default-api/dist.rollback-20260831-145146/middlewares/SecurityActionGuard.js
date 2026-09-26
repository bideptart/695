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
exports.createSecurityActionGuard = exports.authenticatedUserScope = void 0;
const AlertService_1 = require("../services/alerts/AlertService");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const buildBlockedMessage = (message, retryAfterSeconds) => retryAfterSeconds && retryAfterSeconds > 0
    ? `${message} Please try again after ${retryAfterSeconds} seconds.`
    : `${message} Please try again later.`;
const getAuthenticatedContext = (request) => {
    const auth = request === null || request === void 0 ? void 0 : request.auth;
    return {
        userUuid: (auth === null || auth === void 0 ? void 0 : auth.uuid) || null,
        companyUuid: (auth === null || auth === void 0 ? void 0 : auth.company_uuid) || null,
    };
};
const authenticatedUserScope = (request) => __awaiter(void 0, void 0, void 0, function* () {
    const authContext = getAuthenticatedContext(request);
    const clientIp = yield CommonHelper_1.default.getClientIp(request);
    const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(request, clientIp);
    return Object.assign(Object.assign({ scopeType: "user", scopeValue: authContext.userUuid || clientIp, scopeCountry }, authContext), { payload: {
            path: request.path,
            method: request.method,
            ip_address: clientIp,
        } });
});
exports.authenticatedUserScope = authenticatedUserScope;
const enrichIpScopeCountry = (request, context) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    if (String((context === null || context === void 0 ? void 0 : context.scopeType) || "").toLowerCase() !== "ip" || (context === null || context === void 0 ? void 0 : context.scopeCountry)) {
        return context;
    }
    const clientIp = String(((_a = context === null || context === void 0 ? void 0 : context.payload) === null || _a === void 0 ? void 0 : _a.ip_address) || (yield CommonHelper_1.default.getClientIp(request))).trim();
    const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(request, clientIp);
    return Object.assign(Object.assign({}, context), { scopeCountry });
});
const createSecurityActionGuard = ({ ruleKey, message, contextBuilder, service = "mycountrymobile-api", }) => {
    return (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
        var _a;
        try {
            const context = yield enrichIpScopeCountry(request, yield contextBuilder(request));
            const guardResult = yield AlertService_1.AlertService.evaluateGuard({
                rule_key: ruleKey,
                service,
                message,
                context,
            });
            if (!(guardResult === null || guardResult === void 0 ? void 0 : guardResult.allowed)) {
                const responseMessage = (guardResult === null || guardResult === void 0 ? void 0 : guardResult.message) ||
                    buildBlockedMessage(message, (_a = guardResult === null || guardResult === void 0 ? void 0 : guardResult.activeBlock) === null || _a === void 0 ? void 0 : _a.retry_after_seconds);
                return response.status((guardResult === null || guardResult === void 0 ? void 0 : guardResult.statusCode) || 429).send({
                    success: false,
                    message: responseMessage,
                    error: {
                        message: responseMessage,
                    },
                });
            }
            return next();
        }
        catch (error) {
            const responseMessage = (error === null || error === void 0 ? void 0 : error.message) ||
                "Security rule evaluation is temporarily unavailable.";
            return response.status((error === null || error === void 0 ? void 0 : error.statusCode) || (error === null || error === void 0 ? void 0 : error.status) || 503).send({
                success: false,
                message: responseMessage,
                error: {
                    message: responseMessage,
                },
            });
        }
    });
};
exports.createSecurityActionGuard = createSecurityActionGuard;
