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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AlertService = void 0;
const SecurityAlertApiService_1 = require("../../services/SecurityAlertApiService");
const logLoginFailurePayload = (operation, ruleKey, context) => {
    if (!ruleKey.includes("login_failure_velocity")) {
        return;
    }
    // console.log(`AlertService ~ ${operation} ~ ${ruleKey} payload:`, {
    //     rule_key: ruleKey,
    //     scopeType: context?.scopeType ?? null,
    //     scopeValue: context?.scopeValue ?? null,
    //     scopeCountry: context?.scopeCountry ?? null,
    //     payload: context?.payload ?? null,
    // });
};
class AlertService {
    static getRuleCatalog() {
        return __awaiter(this, void 0, void 0, function* () {
            return (yield SecurityAlertApiService_1.SecurityAlertApiService.getAlertRules()) || [];
        });
    }
    static invalidateRuleCache() {
        return;
    }
    static ingestSignal(ruleKey, context) {
        return __awaiter(this, void 0, void 0, function* () {
            return SecurityAlertApiService_1.SecurityAlertApiService.ingestAlert({
                rule_key: ruleKey,
                mode: "signal",
                context,
            });
        });
    }
    static evaluateMetric(ruleKey, measurements, context) {
        return __awaiter(this, void 0, void 0, function* () {
            return SecurityAlertApiService_1.SecurityAlertApiService.ingestAlert({
                rule_key: ruleKey,
                mode: "metric",
                measurements,
                context,
            });
        });
    }
    static checkActionBlock(ruleKey, context) {
        return __awaiter(this, void 0, void 0, function* () {
            logLoginFailurePayload("checkActionBlock", ruleKey, context);
            return SecurityAlertApiService_1.SecurityAlertApiService.checkActionBlock({
                rule_key: ruleKey,
                context,
            });
        });
    }
    static evaluateAction(ruleKey, context, service) {
        return __awaiter(this, void 0, void 0, function* () {
            logLoginFailurePayload("evaluateAction", ruleKey, context);
            return SecurityAlertApiService_1.SecurityAlertApiService.evaluateAction({
                rule_key: ruleKey,
                mode: "signal",
                service,
                context,
            });
        });
    }
    static evaluateGuard(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return SecurityAlertApiService_1.SecurityAlertApiService.evaluateGuard(data);
        });
    }
}
exports.AlertService = AlertService;
