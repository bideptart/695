"use strict";
/* Person states over HTTP. All the rules live in services/PersonStateService.ts
   and helpers/roleGuard.ts; this only reads the request and writes the reply. */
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
const PersonStateService_1 = __importDefault(require("../services/PersonStateService"));
const getString = (value) => String(value !== null && value !== void 0 ? value : "").trim();
class PersonStateController extends BaseController_1.default {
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
    /** POST /api/person/suspend/:uuid - administrators only (route-level RequireAdminRole plus the per-target rule). */
    suspend(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = getString(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const result = yield PersonStateService_1.default.suspend(req.auth, uuid);
            if (!result.ok)
                return _super.sendError.call(this, res, result.message, null, result.status);
            return _super.sendSuccess.call(this, res, result.message, {
                uuid,
                state: result.state,
                previous: result.previous,
                sessions_ended: result.sessions_ended,
            });
        });
    }
    /** POST /api/person/reactivate/:uuid - administrators only. */
    reactivate(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = getString(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const result = yield PersonStateService_1.default.reactivate(req.auth, uuid);
            if (!result.ok)
                return _super.sendError.call(this, res, result.message, null, result.status);
            return _super.sendSuccess.call(this, res, result.message, { uuid, state: result.state, previous: result.previous });
        });
    }
    /** POST /api/person/sign-out/:uuid - end every session of one person (People module, 10 Sep 2026). */
    signOut(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const uuid = getString(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const { company_uuid } = (_a = req.auth) !== null && _a !== void 0 ? _a : {};
            const row = yield PersonStateService_1.default.stateOf(company_uuid, uuid);
            if (!row)
                return _super.sendError.call(this, res, "Person not found.", null, 404);
            const sessions_ended = yield PersonStateService_1.default.endAllSessions(uuid);
            console.log(`PersonStateController: ${(_b = req.auth) === null || _b === void 0 ? void 0 : _b.uuid} signed out ${uuid} everywhere (company ${company_uuid}, ${sessions_ended} session(s) ended)`);
            return _super.sendSuccess.call(this, res, sessions_ended ? `Signed out on ${sessions_ended} device(s).` : "They were not signed in anywhere.", { uuid, sessions_ended });
        });
    }
    /** POST /api/person/state/:uuid - one person's state (removed people included). */
    state(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = getString(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const { company_uuid } = req.auth;
            const row = yield PersonStateService_1.default.stateOf(company_uuid, uuid);
            if (!row)
                return _super.sendError.call(this, res, "Person not found.", null, 404);
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, row);
        });
    }
    /** POST /api/person/state - every person's state, for the People list.
        The list endpoint (/api/user/list) does not return `status`, and its
        controller is not to be edited today, so the screen reads states here
        and joins them by uuid. */
    states(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const rows = yield PersonStateService_1.default.statesForCompany(company_uuid);
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows });
        });
    }
}
exports.default = PersonStateController;
