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
const Role_1 = __importDefault(require("../../models/Role"));
const paginate_1 = require("../../utils/paginate");
const sequelize_1 = require("sequelize");
const bcryptjs_1 = require("bcryptjs");
const User_1 = __importDefault(require("../../models/User"));
const Company_1 = __importDefault(require("../../models/Company"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const UserValidator_1 = require("../../validators/UserValidator");
const inviteToken_1 = require("../../helpers/inviteToken");
const UserInviteService_1 = __importDefault(require("../../services/UserInviteService"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
class UserController extends BaseController_1.default {
    constructor() {
        super();
        this.roleList = this.roleList.bind(this);
        this.addMember = this.addMember.bind(this);
        this.assignDidNumberToUser = this.assignDidNumberToUser.bind(this);
    }
    addMember(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            try {
                const { company_uuid } = req.params;
                if (!company_uuid) {
                    return _super.sendError.call(this, res, "Company UUID is required.", 422);
                }
                const { error, value } = UserValidator_1.createUserValidatorAdmin.validate(req.body);
                if (error) {
                    return _super.sendError.call(this, res, error.details[0].message, 422);
                }
                const { email, first_name, last_name, phone, role, extension, site_uuid } = value;
                const sanitizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
                const normalizedEmail = String(email).trim().toLowerCase();
                /* Same rule as the tenant add-member (controllers/UserController.ts):
                   the person gets an invite link and chooses their own password
                   (services/UserInviteService.ts). No password typed -> the row
                   carries a random one nobody ever sees and starts PENDING; login
                   refuses anything but ACTIVE, and accepting the link flips it. A
                   typed password keeps working as before (row ACTIVE) and that
                   person gets the link too. Nothing below e-mails a password. */
                const typedPassword = String((_a = value.password) !== null && _a !== void 0 ? _a : "").trim();
                const inviteOnly = !typedPassword;
                if (!inviteOnly && (yield CommonHelper_1.default.isBreachedPassword(typedPassword))) {
                    return _super.sendError.call(this, res, "This password has been found in a data breach. Please choose a different password.");
                }
                const salt = yield (0, bcryptjs_1.genSalt)(10);
                const hashedPassword = yield (0, bcryptjs_1.hash)(inviteOnly ? (0, inviteToken_1.randomTemporaryPassword)() : typedPassword, salt);
                const emailCheck = yield User_1.default.findOne({
                    where: {
                        [sequelize_1.Op.or]: [
                            { email: normalizedEmail }, // Check for the provided email
                            { phone: sanitizedPhone }, // Check for the provided phone
                        ],
                    },
                    attributes: [
                        "email",
                        "phone",
                        "uuid"
                    ],
                    paranoid: false,
                });
                if (emailCheck) {
                    return _super.sendError.call(this, res, "Email or phone already exists.");
                }
                const extensionCheck = yield User_1.default.count({
                    where: {
                        extension: value.extension,
                        company_uuid,
                    },
                    paranoid: false,
                });
                if (extensionCheck > 0) {
                    return _super.sendError.call(this, res, "Extension already exists for this company.");
                }
                let totalUsers = yield User_1.default.count({ where: { company_uuid } });
                let provisioned = yield Company_1.default.findOne({
                    where: { uuid: company_uuid },
                    attributes: [
                        "licenses",
                        "plan_uuid",
                        "amount",
                        "plan_duration",
                        "stripe_token",
                        "plan_expiration_date",
                        "plan_status"
                    ],
                });
                let licenses = (_b = provisioned === null || provisioned === void 0 ? void 0 : provisioned.licenses) !== null && _b !== void 0 ? _b : 1;
                let licenses_remaining = licenses - totalUsers;
                if (licenses_remaining <= 0) {
                    return _super.sendError.call(this, res, "No licenses available for this company.");
                }
                const getRole = yield Role_1.default.findOne({ where: { name: role ? role : 'ADMIN' }, attributes: ['uuid'] });
                const user = yield User_1.default.create({
                    email: normalizedEmail,
                    password: hashedPassword, // store hashed password
                    first_name,
                    last_name,
                    role,
                    role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,
                    extension,
                    site_uuid,
                    phone: sanitizedPhone,
                    company_uuid,
                    status: inviteOnly ? "PENDING" : "ACTIVE",
                });
                /* The invite link instead of a password in e-mail. A mail failure
                   does not undo the person: the company's own administrators see
                   "Resend invite" on their People list. */
                const admin = (_c = req.auth) !== null && _c !== void 0 ? _c : {};
                const inviterName = `${(_d = admin === null || admin === void 0 ? void 0 : admin.first_name) !== null && _d !== void 0 ? _d : ""} ${(_e = admin === null || admin === void 0 ? void 0 : admin.last_name) !== null && _e !== void 0 ? _e : ""}`.trim() || String((_f = admin === null || admin === void 0 ? void 0 : admin.name) !== null && _f !== void 0 ? _f : "").trim() || null;
                let inviteSent = false;
                let inviteExpiresAt = null;
                try {
                    const invite = yield UserInviteService_1.default.createInvite(user, (_g = admin === null || admin === void 0 ? void 0 : admin.uuid) !== null && _g !== void 0 ? _g : null);
                    inviteExpiresAt = invite.expiresAt;
                    inviteSent = yield UserInviteService_1.default.sendInviteEmail(user, invite.token, req, inviterName);
                }
                catch (inviteError) {
                    console.error(`Admin addMember: invite for ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(normalizedEmail)} failed:`, (inviteError === null || inviteError === void 0 ? void 0 : inviteError.message) || inviteError);
                }
                /* The row comes back with the bcrypt hash; the browser has no use for it. */
                const created = typeof (user === null || user === void 0 ? void 0 : user.get) === "function" ? user.get({ plain: true }) : Object.assign({}, user);
                delete created.password;
                const days = UserInviteService_1.default.TTL_HOURS / 24;
                const message = inviteSent
                    ? `User added. We sent them a link to choose a password. It works for ${days} days.`
                    : `User added, but the invite e-mail to ${normalizedEmail} could not be sent. A company administrator can use "Resend invite" on the People list.`;
                return _super.sendSuccess.call(this, res, message, Object.assign(Object.assign({}, created), { invite: { sent: inviteSent, expires_at: inviteExpiresAt, status: created.status } }));
            }
            catch (error) {
                if (error instanceof sequelize_1.UniqueConstraintError) {
                    const uniqueField = (_j = (_h = error === null || error === void 0 ? void 0 : error.errors) === null || _h === void 0 ? void 0 : _h[0]) === null || _j === void 0 ? void 0 : _j.path;
                    if (uniqueField === "email") {
                        return _super.sendError.call(this, res, "Email already exists.");
                    }
                    if (uniqueField === "phone") {
                        return _super.sendError.call(this, res, "Phone already exists.");
                    }
                    if (uniqueField === "extension") {
                        return _super.sendError.call(this, res, "Extension already exists for this company.");
                    }
                    return _super.sendError.call(this, res, "Duplicate value violates a unique constraint.");
                }
                console.error("Error in addMember:", error);
                return _super.sendError.call(this, res, "Something went wrong while adding member.");
            }
        });
    }
    roleList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { type } = req.params;
            const { search = null, page = 1, limit = 25, filter = [], company_uuid } = req.body;
            const offset = (page - 1) * limit;
            let where = {};
            if (!type) {
                where = {
                    uuid: {
                        [sequelize_1.Op.ne]: "ADMIN"
                    }
                };
            }
            if (Array.isArray(filter) && filter.length) {
                filter.forEach(_value => {
                    const { key, value } = _value;
                    where[key] = { [sequelize_1.Op.like]: `${value}%` };
                });
            }
            if (search) {
                where['name'] = { [sequelize_1.Op.like]: `${search}%` };
            }
            ;
            const model = yield Role_1.default.findAndCountAll({
                where: Object.assign({ [sequelize_1.Op.or]: [
                        {
                            company_uuid: "PREDEFINED"
                        },
                        {
                            company_uuid
                        }
                    ] }, where),
                attributes: {
                    exclude: ["id"]
                },
                order: [["created_at", "DESC"]],
                offset,
                limit
            });
            return _super.sendSuccess.call(this, res, "Success", yield (0, paginate_1.paginate)(req, model, { limit, page }));
        });
    }
    assignDidNumberToUser(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { user_uuid, did_number } = req.body;
            const user = yield User_1.default.findOne({ where: { uuid: user_uuid } });
            if (!user) {
                return _super.sendError.call(this, res, "User not found", 404);
            }
            //check did number exist
            const didNumber = yield DIDNumber_1.default.findOne({ where: { did_number, user_uuid: null } });
            if (!didNumber) {
                return _super.sendError.call(this, res, "DID number not found", 404);
            }
            yield DIDNumber_1.default.update({ user_uuid }, { where: { did_number } });
            return _super.sendSuccess.call(this, res, "DID number assigned successfully", user);
        });
    }
}
exports.default = UserController;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
