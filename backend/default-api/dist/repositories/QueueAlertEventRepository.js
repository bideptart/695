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
exports.QueueAlertEventRepository = void 0;
/* Reads and writes of queue_alert_events. Every read is scoped by company. */
const QueueAlertEventModel_1 = __importDefault(require("../models/QueueAlertEventModel"));
class QueueAlertEventRepository {
    /* The newest row per rule for one company: one query, not one per rule. */
    static latestByRule(companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const rows = yield QueueAlertEventModel_1.default.aggregate([
                { $match: { company_uuid: String(companyUuid) } },
                { $sort: { evaluated_at: -1 } },
                { $group: { _id: "$rule_id", status: { $first: "$status" }, evaluated_at: { $first: "$evaluated_at" } } },
            ]);
            const out = {};
            for (const row of rows || []) {
                out[String(row._id)] = { status: row.status, evaluated_at: row.evaluated_at };
            }
            return out;
        });
    }
    static record(input) {
        return __awaiter(this, void 0, void 0, function* () {
            return QueueAlertEventModel_1.default.create(input);
        });
    }
    static recent(companyUuid_1) {
        return __awaiter(this, arguments, void 0, function* (companyUuid, limit = 50, ruleId) {
            const where = { company_uuid: String(companyUuid) };
            if (ruleId)
                where.rule_id = String(ruleId);
            return QueueAlertEventModel_1.default.find(where)
                .sort({ evaluated_at: -1 })
                .limit(Math.max(1, Math.min(200, Number(limit) || 50)))
                .lean();
        });
    }
}
exports.QueueAlertEventRepository = QueueAlertEventRepository;
