"use strict";
/* Admin scope over HTTP. The rules live in helpers/adminScope.ts and the
   lookups in services/AdminScopeService.ts; this only reads the request and
   writes the reply. Mounted at /api/person (app.ts), beside person states. */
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
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const AdminScopeService_1 = __importDefault(require("../services/AdminScopeService"));
const getString = (value) => String(value !== null && value !== void 0 ? value : "").trim();
class AdminScopeController extends BaseController_1.default {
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
    /** POST /api/person/scope/:uuid - set one person's admin scope.
        Body: { level: 'company'|'location'|'group', location_uuids?: [], group_uuids?: [] }.
        Route-level RequireAdminRole, then the per-target rules in the service
        (never yourself, never the owner, only the owner for an account admin). */
    set(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const uuid = getString(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const result = yield AdminScopeService_1.default.setScope(req.auth, uuid, (_a = req.body) !== null && _a !== void 0 ? _a : {});
            if (!result.ok)
                return _super.sendError.call(this, res, result.message, (_b = result.problems) !== null && _b !== void 0 ? _b : null, result.status);
            return _super.sendSuccess.call(this, res, "Admin scope saved.", { uuid: result.uuid, admin_scope: result.scope });
        });
    }
    /** POST /api/person/scope - every person's resolved role and scope, for
        the People list and the Admin scope screen. /api/user/list carries
        `settings`, but not the resolved role, and its controller is not to be
        edited today; the screens read this and join by uuid. */
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const rows = yield AdminScopeService_1.default.listScopes(req.auth);
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows });
        });
    }
}
exports.default = AdminScopeController;
