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
const TenantApiService_1 = require("../../services/TenantApiService");
const QueueAlertEventRepository_1 = require("../../repositories/QueueAlertEventRepository");
const queueAlertRules_1 = require("../../services/alerts/queueAlertRules");
const QueueAlertValidator_1 = require("../../validators/QueueAlertValidator");
const SETTINGS_BASE = "user/company-settings";
const unwrapSection = (payload) => {
    var _a, _b, _c, _d;
    const result = (_d = (_c = (_b = (_a = payload === null || payload === void 0 ? void 0 : payload.data) === null || _a === void 0 ? void 0 : _a.result) !== null && _b !== void 0 ? _b : payload === null || payload === void 0 ? void 0 : payload.result) !== null && _c !== void 0 ? _c : payload === null || payload === void 0 ? void 0 : payload.data) !== null && _d !== void 0 ? _d : payload;
    let settings = result === null || result === void 0 ? void 0 : result.settings;
    if (typeof settings === "string") {
        try {
            settings = JSON.parse(settings);
        }
        catch (e) {
            settings = {};
        }
    }
    const version = Number(result === null || result === void 0 ? void 0 : result.version);
    return { settings: settings || {}, version: Number.isFinite(version) ? version : null };
};
class TenantQueueAlertController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        /* The catalogue the screen builds its form from, plus the saved rules. */
        this.rules = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const section = yield this.readSection(auth);
            return this.sendSuccess(res, "Success", {
                section: queueAlertRules_1.QUEUE_ALERTS_SECTION,
                version: section.version,
                rules: (0, queueAlertRules_1.normaliseQueueAlertRules)(section.settings),
                catalog: {
                    metrics: queueAlertRules_1.QUEUE_ALERT_METRICS,
                    operators: queueAlertRules_1.QUEUE_ALERT_OPERATORS,
                    windows: queueAlertRules_1.QUEUE_ALERT_WINDOWS,
                    sms_costs_credits: true,
                },
            });
        });
        this.save = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const auth = req.auth;
            if (String((auth === null || auth === void 0 ? void 0 : auth.role) || "").toUpperCase() !== "ADMIN") {
                return res.status(403).json({ message: "Only an administrator can change alert rules." });
            }
            const { error, value } = QueueAlertValidator_1.queueAlertRulesUpdate.validate(req.body || {});
            if (error) {
                return res.status(422).json({
                    message: ((_b = (_a = error.details) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.message) || "The rules could not be saved.",
                    errors: (_c = error.details) === null || _c === void 0 ? void 0 : _c.map((d) => d.message),
                });
            }
            const rules = (0, queueAlertRules_1.normaliseQueueAlertRules)({ rules: value.rules });
            const current = yield this.readSection(auth);
            const settings = (0, queueAlertRules_1.mergeQueueAlertSection)(current.settings, rules);
            const body = { section: queueAlertRules_1.QUEUE_ALERTS_SECTION, settings };
            if (typeof value.version === "number")
                body.version = value.version;
            try {
                const response = yield TenantApiService_1.TenantApiService.callTenantApi(auth.db_name, `${SETTINGS_BASE}/save`, "POST", body, auth);
                const saved = unwrapSection(response === null || response === void 0 ? void 0 : response.data);
                return this.sendSuccess(res, "Alert rules saved", {
                    section: queueAlertRules_1.QUEUE_ALERTS_SECTION,
                    version: (_d = saved.version) !== null && _d !== void 0 ? _d : (typeof current.version === "number" ? current.version + 1 : 1),
                    rules,
                });
            }
            catch (err) {
                if (err instanceof TenantApiService_1.TenantApiError) {
                    return res.status(err.statusCode).json({ message: err.message, service: err === null || err === void 0 ? void 0 : err.service });
                }
                throw err;
            }
        });
        this.history = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const { value } = QueueAlertValidator_1.queueAlertHistoryQuery.validate(req.body || {});
            const rows = yield QueueAlertEventRepository_1.QueueAlertEventRepository.recent(auth.company_uuid, (_a = value === null || value === void 0 ? void 0 : value.limit) !== null && _a !== void 0 ? _a : 50, (value === null || value === void 0 ? void 0 : value.rule_id) || null);
            return this.sendSuccess(res, "Success", {
                rows: (rows || []).map((row) => ({
                    uuid: String(row._id),
                    rule_id: row.rule_id,
                    rule_name: row.rule_name,
                    metric: row.metric,
                    operator: row.operator,
                    threshold: row.threshold,
                    window_minutes: row.window_minutes,
                    queue_names: row.queue_names || [],
                    status: row.status,
                    value: row.value,
                    value_text: row.value_text,
                    offered: row.offered,
                    window_from: row.window_from,
                    window_to: row.window_to,
                    evaluated_at: row.evaluated_at,
                    recipients: row.recipients || [],
                    channel: row.channel || { email: true, sms: false },
                    email_sent: row.email_sent || 0,
                    sms_sent: row.sms_sent || 0,
                    delivery_error: row.delivery_error || null,
                    message: row.message || "",
                })),
            });
        });
    }
    readSection(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const response = yield TenantApiService_1.TenantApiService.callTenantApi(auth.db_name, `${SETTINGS_BASE}/get`, "POST", { section: queueAlertRules_1.QUEUE_ALERTS_SECTION }, auth);
                return unwrapSection(response === null || response === void 0 ? void 0 : response.data);
            }
            catch (error) {
                /* No row yet is the normal first state, not an error. */
                if (error instanceof TenantApiService_1.TenantApiError && error.statusCode === 404) {
                    return { settings: {}, version: null };
                }
                throw error;
            }
        });
    }
}
exports.default = TenantQueueAlertController;
