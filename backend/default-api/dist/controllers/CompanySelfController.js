"use strict";
/* A company admin's own company record: name and postal address.
 *
 *   POST /api/company/self          -> the safe columns of the caller's own row
 *   POST /api/company/self/update   -> save any of the six fields, get the row back
 *
 * The company is always the caller's (req.auth.company_uuid, which the auth
 * middleware puts there from the session). No uuid in the body or path is
 * read, so this cannot reach another company. Only name, address, city,
 * state, country and postal_code are accepted; plan, billing, Stripe and
 * allowed-country columns are not on the list and cannot be sent here.
 *
 * Why this exists: the only endpoints that returned or changed the
 * `companies` row sat under /api/admin behind the platform-staff middleware,
 * so every customer admin got a 401 from them and the website had to keep a
 * copy of the name and address in the settings row instead. This is the
 * tenant-scoped door those routes never had. */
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
const responseHelper_1 = require("../helpers/responseHelper");
const companySelfLogic_1 = require("../services/companySelfLogic");
const CompanySelfService_1 = require("../services/CompanySelfService");
class CompanySelfController extends BaseController_1.default {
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
    self(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const row = yield (0, CompanySelfService_1.readSelfCompany)(company_uuid);
            if (!row)
                return _super.sendError.call(this, res, "Your company record could not be found.", null, 404);
            return (0, responseHelper_1.sendSuccess)(res, "Success", row);
        });
    }
    updateSelf(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, email } = req.auth;
            const checked = (0, companySelfLogic_1.sanitiseCompanySelf)(req.body);
            if (!checked.ok)
                return _super.sendError.call(this, res, checked.message, null, 422);
            const saved = yield (0, CompanySelfService_1.writeSelfCompany)(company_uuid, checked.values, {
                uuid,
                email,
                ip: req.ip,
            });
            if (!saved)
                return _super.sendError.call(this, res, "Your company record could not be found.", null, 404);
            return (0, responseHelper_1.sendSuccess)(res, saved.changed.length ? "Company details saved." : "Nothing has changed.", Object.assign(Object.assign({}, saved.row), { changed: saved.changed }));
        });
    }
}
exports.default = CompanySelfController;
