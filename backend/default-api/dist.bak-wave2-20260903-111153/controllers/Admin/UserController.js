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
const SmsController_1 = require("../SmsController");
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
            var _a, _b, _c;
            try {
                const { company_uuid } = req.params;
                if (!company_uuid) {
                    return _super.sendError.call(this, res, "Company UUID is required.", 422);
                }
                const { error, value } = UserValidator_1.createUserValidatorAdmin.validate(req.body);
                if (error) {
                    return _super.sendError.call(this, res, error.details[0].message, 422);
                }
                const { email, first_name, last_name, phone, role, extension, site_uuid, password } = value;
                const sanitizedPhone = CommonHelper_1.default.sanitizePhoneNumber(phone);
                const normalizedEmail = String(email).trim().toLowerCase();
                if (yield CommonHelper_1.default.isBreachedPassword(password)) {
                    return _super.sendError.call(this, res, "This password has been found in a data breach. Please choose a different password.");
                }
                const salt = yield (0, bcryptjs_1.genSalt)(10);
                const hashedPassword = yield (0, bcryptjs_1.hash)(password, salt);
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
                let licenses = (_a = provisioned === null || provisioned === void 0 ? void 0 : provisioned.licenses) !== null && _a !== void 0 ? _a : 1;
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
                });
                // await BaseController.sendUserEmail({
                //     email: email,
                //     subject: "Login Credentials",
                //     html: `
                //               <div
                //                 style="font-family: Arial, sans-serif; background-color: #f9f9f9; padding: 20px; border-radius: 8px; max-width: 500px; margin: auto; color: #333;">
                //                 <h2 style="color: #4a90e2;">Welcome, ${first_name}</h2>
                //                 <p>We’re excited to have you on board. Below are your login credentials:</p>
                //                 <div
                //                     style="background-color: #fff; padding: 15px 20px; border: 1px solid #ddd; border-radius: 6px; margin: 20px 0;">
                //                     <p style="margin: 0;"><strong>Username:</strong> ${email}</p>
                //                     <p style="margin: 0;"><strong>Password:</strong> ${password}</p>
                //                 </div>
                //                 <p>Please make sure to keep this information secure. You can log in using the credentials above.</p>
                //                 <p style="margin-top: 30px;">Best regards,<br><strong>The ucaaS Team</strong></p>
                //             </div>`
                // });
                const getWebsiteUrl = yield CommonHelper_1.default.getWebsiteUrl(company_uuid);
                let notificationPayloadData = {
                    type: 'add_member',
                    email_notification: {
                        subject: 'Your Account Details - Login Information',
                        body: 'ADD_MEMBER_NOTIFICATION',
                        template: true,
                        data: {
                            name: `${first_name} ${last_name}`,
                            password: password,
                            email: normalizedEmail,
                            login_url: getWebsiteUrl,
                        }
                    },
                    socket_notification: null,
                    // socket_notification: {
                    //   data: {
                    //     // domain: getUser?.domain,
                    //     // extension: getUser?.extension,
                    //     // type: 'account_invitation',
                    //     // from: 'INTERNAL',
                    //     // didNumber: getUser?.caller_id,
                    //     // time: new Date(),
                    //     // description: `You have account invitation from Nextere: ${verificationLink}`
                    //   }
                    // },
                    sms_notification: null
                    // sms_notification: {
                    //   data: {
                    //     body: `Test signup notification`
                    //   }
                    // }
                };
                //await SmsController.sendNotification(notificationPayloadData, _createUser.email, res);
                SmsController_1.SmsController.sendNotification(notificationPayloadData, normalizedEmail, null, req, company_uuid !== null && company_uuid !== void 0 ? company_uuid : null).catch(err => {
                    console.error("Background notification failed #addMember:", err);
                });
                return _super.sendSuccess.call(this, res, "User added successfully", user);
            }
            catch (error) {
                if (error instanceof sequelize_1.UniqueConstraintError) {
                    const uniqueField = (_c = (_b = error === null || error === void 0 ? void 0 : error.errors) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.path;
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
