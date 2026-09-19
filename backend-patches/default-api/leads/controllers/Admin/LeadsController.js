"use strict";
/* Sales lead list/status for the internal admin console. Read/write only - no PII beyond email/name. */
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
const LeadsService_1 = __importDefault(require("../../services/LeadsService"));
const ALLOWED_STATUSES = ["open", "contacted", "converted", "lost"];
class LeadsController extends BaseController_1.default {
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const q = (_a = req.query) !== null && _a !== void 0 ? _a : {};
            const str = (v) => {
                const s = Array.isArray(v) ? v[0] : v;
                const t = String(s !== null && s !== void 0 ? s : "").trim();
                return t ? t : undefined;
            };
            const result = yield LeadsService_1.default.list({
                status: str(q.status),
                page: Number(str(q.page)) || 1,
                limit: Number(str(q.limit)) || 50,
            });
            return _super.sendSuccess.call(this, res, "Signup leads", result);
        });
    }
    updateStatus(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const status = String((req.body && req.body.status) || "").trim().toLowerCase();
            if (!ALLOWED_STATUSES.includes(status)) {
                return _super.sendError.call(this, res, `status must be one of: ${ALLOWED_STATUSES.join(", ")}`, null, 400);
            }
            const updated = yield LeadsService_1.default.updateStatus(uuid, status);
            if (!updated) {
                return _super.sendError.call(this, res, "Lead not found", null, 404);
            }
            return _super.sendSuccess.call(this, res, "Lead updated", updated);
        });
    }
}
exports.default = LeadsController;
