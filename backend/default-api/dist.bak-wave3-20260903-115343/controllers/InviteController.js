"use strict";
/* Invite links: the four endpoints under /api/invite.
 *
 * Lives in its own controller on purpose. Production default-api has no
 * source; its dist/controllers/AuthController.js carries fixes this mirror
 * does not, so nothing here touches AuthController. See
 * backend-patches/invites/README.md.
 *
 *   POST /api/invite/inspect  {token}            public   -> what this link is
 *   POST /api/invite/accept   {token, password}  public   -> set own password
 *   POST /api/invite/resend   {user_uuid}        admin    -> fresh link
 *   POST /api/invite/pending  {}                 admin    -> who has not accepted
 *
 * accept does NOT sign the person in. The login route is gated by OTP,
 * Turnstile and device sessions inside AuthController; copying that here
 * would mean duplicating the very file this change must not touch. The page
 * sends them to the login screen instead.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const UserInviteService_1 = __importStar(require("../services/UserInviteService"));
const inviteToken_1 = require("../helpers/inviteToken");
class InviteController extends BaseController_1.default {
    constructor() {
        super();
        this.inspect = this.inspect.bind(this);
        this.accept = this.accept.bind(this);
        this.resend = this.resend.bind(this);
        this.pending = this.pending.bind(this);
    }
    inspect(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { token } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const state = yield UserInviteService_1.default.inspect(token);
            return _super.sendSuccess.call(this, res, "Invite checked", Object.assign(Object.assign({}, state), { min_password_length: inviteToken_1.INVITE_MIN_PASSWORD_LENGTH, ttl_hours: inviteToken_1.INVITE_TTL_HOURS }));
        });
    }
    accept(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { token, password } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            try {
                const done = yield UserInviteService_1.default.accept(token, password);
                return _super.sendSuccess.call(this, res, "Your password is set. You can log in now.", {
                    ok: true,
                    email: done.email,
                    name: done.name,
                });
            }
            catch (error) {
                if (error instanceof UserInviteService_1.UserInviteError) {
                    return _super.sendError.call(this, res, error.message, { ok: false }, error.status);
                }
                console.error("InviteController.accept:", (error === null || error === void 0 ? void 0 : error.message) || error);
                return _super.sendError.call(this, res, "Something went wrong. Please try the link again.", null, 500);
            }
        });
    }
    resend(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const { user_uuid } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const target = String(user_uuid !== null && user_uuid !== void 0 ? user_uuid : "").trim();
            if (!target) {
                return _super.sendError.call(this, res, "user_uuid is required.");
            }
            try {
                const result = yield UserInviteService_1.default.resend(target, { uuid: auth.uuid, company_uuid: auth.company_uuid, first_name: auth.first_name, last_name: auth.last_name }, req);
                return _super.sendSuccess.call(this, res, result.sent
                    ? `We sent them a new link. It works for ${inviteToken_1.INVITE_TTL_HOURS / 24} days.`
                    : "The link was made, but the e-mail could not be sent. Please try again in a minute.", { ok: result.sent, email: result.email, expires_at: result.expiresAt });
            }
            catch (error) {
                if (error instanceof UserInviteService_1.UserInviteError) {
                    return _super.sendError.call(this, res, error.message, null, error.status);
                }
                console.error("InviteController.resend:", (error === null || error === void 0 ? void 0 : error.message) || error);
                return _super.sendError.call(this, res, "The invite could not be sent. Please try again.", null, 500);
            }
        });
    }
    pending(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const rows = yield UserInviteService_1.default.pendingForCompany(auth.company_uuid);
            return _super.sendSuccess.call(this, res, "Pending invites", { pending: rows, ttl_hours: inviteToken_1.INVITE_TTL_HOURS });
        });
    }
}
exports.default = InviteController;
