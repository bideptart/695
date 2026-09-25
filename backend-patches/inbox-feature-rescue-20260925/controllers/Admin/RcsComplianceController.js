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
const sequelize_1 = require("sequelize");
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const InboxApiService_1 = require("../../services/InboxApiService");
const Company_1 = __importDefault(require("../../models/Company"));
/**
 * Thin proxy onto inbox-api's Api::Internal::RcsSendersController —
 * the platform Super Admin review queue for RCS sender registrations
 * (rcs-sender-super-admin-only.md). Modeled directly on
 * SmsComplianceController's own shape (single-resource here, since
 * unlike SMS there's just one kind of record to review), including the
 * same company_name enrichment so admin-portal doesn't need its own
 * Company lookup.
 */
class RcsComplianceController extends BaseController_1.default {
    constructor() {
        super();
        this.listSenders = this.listSenders.bind(this);
        this.approveSender = this.approveSender.bind(this);
        this.rejectSender = this.rejectSender.bind(this);
    }
    reviewBody(req) {
        var _a;
        return Object.assign(Object.assign({}, req.body), { reviewed_by_user_uuid: ((_a = req.auth) === null || _a === void 0 ? void 0 : _a.uuid) || "admin-portal" });
    }
    enrichCompanyNames(rows) {
        return __awaiter(this, void 0, void 0, function* () {
            const list = Array.isArray(rows) ? rows : [];
            const uuids = [...new Set(list.map((r) => r === null || r === void 0 ? void 0 : r.company_uuid).filter(Boolean))];
            if (!uuids.length)
                return list;
            const companies = yield Company_1.default.findAll({
                where: { uuid: { [sequelize_1.Op.in]: uuids } },
                attributes: ["uuid", "name"],
            });
            const nameByUuid = {};
            for (const c of companies) {
                nameByUuid[c.uuid] = c.name;
            }
            return list.map((row) => (Object.assign(Object.assign({}, row), { company_name: nameByUuid[row.company_uuid] || null })));
        });
    }
    wrapList(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const page = (_a = payload === null || payload === void 0 ? void 0 : payload.page) !== null && _a !== void 0 ? _a : 1;
            const limit = (_b = payload === null || payload === void 0 ? void 0 : payload.limit) !== null && _b !== void 0 ? _b : 25;
            const total = (_c = payload === null || payload === void 0 ? void 0 : payload.total) !== null && _c !== void 0 ? _c : 0;
            const rows = yield this.enrichCompanyNames(Array.isArray(payload === null || payload === void 0 ? void 0 : payload.rows) ? payload.rows : []);
            return {
                page,
                limit,
                total,
                totalPages: (_e = (_d = payload === null || payload === void 0 ? void 0 : payload.total_pages) !== null && _d !== void 0 ? _d : payload === null || payload === void 0 ? void 0 : payload.totalPages) !== null && _e !== void 0 ? _e : 1,
                rows,
            };
        });
    }
    listSenders(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const data = yield InboxApiService_1.InboxApiService.listRcsSenders({
                page: (_a = req.body) === null || _a === void 0 ? void 0 : _a.page,
                limit: (_b = req.body) === null || _b === void 0 ? void 0 : _b.limit,
                status: (_c = req.body) === null || _c === void 0 ? void 0 : _c.status,
                q: ((_d = req.body) === null || _d === void 0 ? void 0 : _d.search) || ((_e = req.body) === null || _e === void 0 ? void 0 : _e.q),
            });
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield this.wrapList(data), 200);
        });
    }
    approveSender(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const data = yield InboxApiService_1.InboxApiService.approveRcsSender(req.params.id, this.reviewBody(req));
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, data, 200);
        });
    }
    rejectSender(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const data = yield InboxApiService_1.InboxApiService.rejectRcsSender(req.params.id, this.reviewBody(req));
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, data, 200);
        });
    }
}
exports.default = RcsComplianceController;
