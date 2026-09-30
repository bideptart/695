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
exports.AlertService = void 0;
const SecurityAlertApiService_1 = require("../../services/SecurityAlertApiService");
const Company_1 = __importDefault(require("../../models/Company"));
const User_1 = __importDefault(require("../../models/User"));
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
    static addRelations(context) {
        return __awaiter(this, void 0, void 0, function* () {
            const userUuid = String(context.userUuid || "").trim();
            const companyUuid = String(context.companyUuid || "").trim();
            if (!userUuid && !companyUuid)
                return context;
            try {
                const [user, company] = yield Promise.all([
                    context.user || !userUuid
                        ? null
                        : User_1.default.findOne({
                            where: { uuid: userUuid },
                            attributes: ["uuid", "first_name", "last_name", "email", "phone"],
                            raw: true,
                        }),
                    context.company || !companyUuid
                        ? null
                        : Company_1.default.findOne({
                            where: { uuid: companyUuid },
                            attributes: ["uuid", "name"],
                            raw: true,
                        }),
                ]);
                return Object.assign(Object.assign({}, context), { user: context.user || (user
                        ? {
                            uuid: user.uuid,
                            name: [user.first_name, user.last_name].filter(Boolean).join(" ") || null,
                            email: user.email || null,
                            phone: user.phone || null,
                        }
                        : undefined), company: context.company || (company
                        ? {
                            uuid: company.uuid,
                            name: company.name || null,
                        }
                        : undefined) });
            }
            catch (_a) {
                return context;
            }
        });
    }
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
                context: yield this.addRelations(context),
            });
        });
    }
    static evaluateMetric(ruleKey, measurements, context) {
        return __awaiter(this, void 0, void 0, function* () {
            return SecurityAlertApiService_1.SecurityAlertApiService.ingestAlert({
                rule_key: ruleKey,
                mode: "metric",
                measurements,
                context: yield this.addRelations(context),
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
                context: yield this.addRelations(context),
            });
        });
    }
    static evaluateGuard(data) {
        return __awaiter(this, void 0, void 0, function* () {
            return SecurityAlertApiService_1.SecurityAlertApiService.evaluateGuard(Object.assign(Object.assign({}, data), { context: yield this.addRelations((data === null || data === void 0 ? void 0 : data.context) || {}) }));
        });
    }
}
exports.AlertService = AlertService;
