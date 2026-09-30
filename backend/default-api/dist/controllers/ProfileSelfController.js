"use strict";
/* The signed-in person's own profile: five fields, their own row.
 *
 *   POST /api/profile/self          -> the five fields as stored
 *   POST /api/profile/update-self   -> save any of them, get all five back
 *
 * The row is always the caller's (req.auth.uuid). No uuid in the body or the
 * path is read, so this cannot edit a colleague. No role, email, extension or
 * site is accepted, so it cannot be used to climb; compare `/api/user/update`,
 * which takes a whole record.
 *
 * `/api/user/info` builds user_info from a fixed attributes list in
 * UserController.info, which is off-limits to this change, so the two new
 * fields are read through /self rather than expected on user_info. */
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
const profileSelfLogic_1 = require("../services/profileSelfLogic");
const ProfileSelfService_1 = require("../services/ProfileSelfService");
class ProfileSelfController extends BaseController_1.default {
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
            const { uuid } = req.auth;
            const row = yield (0, ProfileSelfService_1.readSelfProfile)(uuid);
            if (!row)
                return _super.sendError.call(this, res, "Your account could not be found.", null, 404);
            return (0, responseHelper_1.sendSuccess)(res, "Success", row);
        });
    }
    updateSelf(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.auth;
            const checked = (0, profileSelfLogic_1.sanitiseSelfProfile)(req.body);
            if (!checked.ok)
                return _super.sendError.call(this, res, checked.message, null, 422);
            const row = yield (0, ProfileSelfService_1.writeSelfProfile)(uuid, checked.values);
            if (!row)
                return _super.sendError.call(this, res, "Your account could not be found.", null, 404);
            return (0, responseHelper_1.sendSuccess)(res, "Profile saved.", Object.assign(Object.assign({}, row), { saved: Object.keys(checked.values) }));
        });
    }
}
exports.default = ProfileSelfController;
