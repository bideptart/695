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
exports.createPaymentAmountAlertGuard = void 0;
const AlertService_1 = require("../services/alerts/AlertService");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const createPaymentAmountAlertGuard = ({ amountField = "charge_amount", maxDecimalPlaces, service = "mycountrymobile-api", } = {}) => (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    try {
        const req = request;
        const clientIp = yield CommonHelper_1.default.getClientIp(request);
        const scopeCountry = yield CommonHelper_1.default.getClientIpGeolocation(request, clientIp);
        const amountValue = (_a = request.body) === null || _a === void 0 ? void 0 : _a[amountField];
        const guardResult = yield AlertService_1.AlertService.evaluateGuard({
            rule_key: "payment_invalid_amount_velocity",
            service,
            message: "Too many invalid payment amount attempts.",
            context: {
                scopeType: "ip",
                scopeValue: clientIp,
                scopeCountry,
                userUuid: ((_b = req.auth) === null || _b === void 0 ? void 0 : _b.uuid) || null,
                companyUuid: ((_c = req.auth) === null || _c === void 0 ? void 0 : _c.company_uuid) || null,
                payload: {
                    path: request.path,
                    method: request.method,
                    ip_address: clientIp,
                    [amountField]: amountValue,
                    payment_type: (_d = request.body) === null || _d === void 0 ? void 0 : _d.type,
                },
            },
            validation: {
                type: "positive_number",
                field: amountField,
                value: amountValue,
                max_decimal_places: maxDecimalPlaces,
                invalid_message: "Invalid charge amount",
            },
        });
        if (!(guardResult === null || guardResult === void 0 ? void 0 : guardResult.allowed)) {
            const responseMessage = (guardResult === null || guardResult === void 0 ? void 0 : guardResult.message) ||
                "Payment amount failed security validation.";
            return response.status((guardResult === null || guardResult === void 0 ? void 0 : guardResult.statusCode) || 422).send({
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
exports.createPaymentAmountAlertGuard = createPaymentAmountAlertGuard;
