"use strict";
/* Reading the configuration-change log.
 *
 * Read-only. Nothing here writes or deletes a log row, and there is no route
 * that does: an audit log an administrator can edit is not evidence. Rows are
 * written by the features that make the changes, through AuditLogService.record.
 */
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
const BaseController_1 = __importDefault(require("./BaseController"));
const AuditLogService_1 = __importDefault(require("../services/AuditLogService"));
class AuditLogController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const q = (_a = req.query) !== null && _a !== void 0 ? _a : {};
            const str = (v) => {
                const s = Array.isArray(v) ? v[0] : v;
                const t = String(s !== null && s !== void 0 ? s : "").trim();
                return t ? t : undefined;
            };
            const result = yield AuditLogService_1.default.list(auth.company_uuid, {
                action_prefix: str(q.action_prefix),
                entity_type: str(q.entity_type),
                entity_uuid: str(q.entity_uuid),
                actor_uuid: str(q.actor_uuid),
                from: str(q.from),
                to: str(q.to),
                page: Number(str(q.page)) || 1,
                limit: Number(str(q.limit)) || 50,
            });
            /* `changes` is stored as a JSON string. Parsed here so the screen does
               not have to know that, and so a row written by an older build with
               something unparseable in it shows as null instead of breaking the
               whole page. */
            const rows = result.rows.map((r) => {
                let changes = null;
                if (r.changes) {
                    try {
                        changes = JSON.parse(r.changes);
                    }
                    catch (_a) {
                        changes = null;
                    }
                }
                return Object.assign(Object.assign({}, r), { changes });
            });
            return _super.sendSuccess.call(this, res, "Audit log", Object.assign(Object.assign({}, result), { rows }));
        });
    }
}
exports.default = AuditLogController;
