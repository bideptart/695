"use strict";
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
const User_1 = __importDefault(require("../models/User"));
const responseHelper_1 = require("../helpers/responseHelper");
const userResponse_1 = __importDefault(require("../responses/userResponse"));
const BaseController_1 = __importDefault(require("./BaseController"));
const Company_1 = __importDefault(require("../models/Company"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const UserValidator_1 = require("../validators/UserValidator");
const Plan_1 = __importDefault(require("../models/Plan"));
const Role_1 = __importDefault(require("../models/Role"));
const paginate_1 = require("../utils/paginate");
const stripeHelper_1 = require("../helpers/stripeHelper");
const stunHelper_1 = require("../helpers/stunHelper");
const outsideNumberRows_1 = require("../helpers/outsideNumberRows");
const Site_1 = __importDefault(require("../models/Site"));
const sequelize_1 = require("sequelize");
/* MCM_ADMIN_SCOPE_HARDENING_V1 */
const AdminScopeService_695 = __importDefault(require("../services/AdminScopeService"));
const settingsPrivilege695_1 = require("../helpers/settingsPrivilege695");
const database_1 = require("../config/database");
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const RateCard_1 = __importDefault(require("../models/Admin/RateCard"));
const CallRate_1 = __importDefault(require("../models/Admin/CallRate"));
const AiMongoService_1 = __importDefault(require("../services/AiMongoService"));
const utils_1 = require("../utils");
const fs_1 = __importDefault(require("fs"));
const bcryptjs_1 = require("bcryptjs");
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const RequestPlan_1 = __importDefault(require("../models/RequestPlan"));
const CompanyLicense_1 = __importDefault(require("../models/CompanyLicense"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const RoleResolverService_1 = __importDefault(require("../services/RoleResolverService"));
const DeletedUserService_1 = __importDefault(require("../services/DeletedUserService"));
const roleGuard_1 = require("../helpers/roleGuard");
const removalRouting_1 = require("../helpers/removalRouting");
const moment_1 = __importDefault(require("moment"));
const Billing_1 = __importDefault(require("../models/Billing"));
const Country_1 = __importDefault(require("../models/Country"));
const inviteToken_1 = require("../helpers/inviteToken");
const UserInviteService_1 = __importDefault(require("../services/UserInviteService"));
const SmsController_1 = require("./SmsController");
const AuthValidator_1 = require("../validators/AuthValidator");
const AuthController_1 = __importDefault(require("./AuthController"));
const TenantApiService_1 = require("../services/TenantApiService");
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const RoleFeature_1 = __importDefault(require("../models/RoleFeature"));
const CampaignApiService_1 = require("../services/CampaignApiService");
const Card_1 = __importDefault(require("../models/Card"));
const SocketApiService_1 = require("../services/SocketApiService");
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const QueueAgentModel_1 = __importDefault(require("../models/QueueAgentModel"));
const SmsRate_1 = __importDefault(require("../models/Admin/SmsRate"));
const request_1 = require("../utils/request");
const Organisation_1 = __importDefault(require("../models/Admin/Organisation"));
class UserController extends BaseController_1.default {
    info(req, res) {
        const _super = Object.create(null, {
            getCountryInfo: { get: () => super.getCountryInfo }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u;
            const { company_uuid, website_uuid, uuid, status, current_device_uuid, } = req.auth;
            const model = yield Company_1.default.findOne({
                attributes: [
                    "uuid",
                    "payment_status",
                    "db_name",
                    "plan_uuid",
                    "amount",
                    "plan_duration",
                    "plan_start_date",
                    "plan_expiration_date",
                    "plan_status",
                    "address",
                    "call_duration",
                    "call_duration_used",
                    "toll_free_duration",
                    "toll_free_duration_used",
                    "credits",
                    "ai_message_free_reply",
                    "ai_call_free_minutes",
                    "allow_country",
                    "allow_sms_countries",
                    "allow_fax_countries",
                    "allow_did_countries",
                    "plan_features",
                    "is_trial",
                    "plan_features_temp",
                    "payment_verified",
                    "free_did",
                    ["licenses", "total_licenses"],
                ],
                where: {
                    uuid: company_uuid,
                },
                raw: true,
            });
            const lastBilling = yield Billing_1.default.findOne({
                where: {
                    company_uuid,
                    type: "Plan Payment",
                },
                order: [["created_at", "DESC"]],
                raw: true,
            });
            model.last_billing = lastBilling;
            const revokedLicenses = yield CompanyLicense_1.default.count({
                where: {
                    company_uuid: company_uuid,
                    is_license_revoked: true,
                },
            });
            let upcomingLicenseBilling = Number(Number(model === null || model === void 0 ? void 0 : model.total_licenses) - Number(revokedLicenses));
            const user_info = yield User_1.default.findOne({
                attributes: [
                    "uuid",
                    "password",
                    "extension",
                    "caller_id",
                    "last_login_at",
                    "profile",
                    "notification_settings",
                    "email",
                    "phone",
                    "role",
                    "role_uuid",
                    "custom_role_uuid",
                    "first_name",
                    "last_name",
                    "job_title",
                    "site_uuid",
                    "socket_status",
                    "auto_recharge_setting",
                    "low_balance_settings",
                    "call_forwarding",
                    "settings",
                    "greetings",
                    "permission",
                ],
                include: [
                    {
                        model: Site_1.default,
                        as: "site_detail",
                        attributes: ["name"],
                    },
                    {
                        model: DIDNumber_1.default,
                        as: "did_detail",
                        attributes: ["did_name"],
                    },
                    {
                        model: Role_1.default,
                        as: "role_data",
                        required: false,
                        include: [
                            {
                                model: RoleFeature_1.default,
                                as: "plan_role_feature",
                                where: {
                                    plan_uuid: model === null || model === void 0 ? void 0 : model.plan_uuid,
                                },
                                attributes: ["permission"],
                            },
                        ],
                        attributes: ["name", "description"],
                    },
                    {
                        model: CustomRole_1.default,
                        as: "custom_role_data",
                        required: false,
                        attributes: ["name", "permission", "description"],
                    },
                ],
                where: {
                    uuid,
                },
            });
            let phone_no = user_info === null || user_info === void 0 ? void 0 : user_info.phone;
            let domain = ((_a = model === null || model === void 0 ? void 0 : model.db_name) !== null && _a !== void 0 ? _a : "").replace("mcm_", "") + ".mycountrymobile.com";
            let sip_credentials = (0, stunHelper_1.createCredentials)((_b = user_info === null || user_info === void 0 ? void 0 : user_info.extension) !== null && _b !== void 0 ? _b : 0);
            sip_credentials = Object.assign(Object.assign({}, sip_credentials), { extension: (_c = user_info === null || user_info === void 0 ? void 0 : user_info.extension) !== null && _c !== void 0 ? _c : "", password: (_d = user_info === null || user_info === void 0 ? void 0 : user_info.password) !== null && _d !== void 0 ? _d : "", domain, caller_id: user_info === null || user_info === void 0 ? void 0 : user_info.caller_id });
            const didCounts = yield DIDNumber_1.default.count({
                where: {
                    company_uuid: company_uuid,
                    type: {
                        [sequelize_1.Op.in]: ["F", "P"],
                    },
                },
                group: ["type"],
            });
            const free_did = Number((_f = (_e = didCounts.find((didCount) => didCount.type === "F")) === null || _e === void 0 ? void 0 : _e.count) !== null && _f !== void 0 ? _f : 0);
            const paid_did = Number((_h = (_g = didCounts.find((didCount) => didCount.type === "P")) === null || _g === void 0 ? void 0 : _g.count) !== null && _h !== void 0 ? _h : 0);
            const assigned_did = yield DIDNumber_1.default.findAll({
                attributes: [
                    "did_name",
                    "did_number",
                    "did_country",
                    "did_city",
                    "did_state",
                    "did_name",
                    "buy_date",
                    "renewal_date",
                    "monthly_cost",
                    "type",
                    "did_type",
                    "forward_call_actions",
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* so a picker can leave a fax line out of the numbers
                       somebody is called or texts from */
                    "is_fax_enabled",
                ],
                where: {
                    user_uuid: uuid,
                },
            });
            let countryInfo = yield _super.getCountryInfo.call(this, phone_no);
            let user_data = user_info === null || user_info === void 0 ? void 0 : user_info.toJSON();
            // These fields are needed for the top-level response and SIP credentials,
            // but were not part of the previous user_info response object.
            user_data === null || user_data === void 0 ? true : delete user_data.password;
            user_data === null || user_data === void 0 ? true : delete user_data.socket_status;
            user_data === null || user_data === void 0 ? true : delete user_data.call_forwarding;
            user_data === null || user_data === void 0 ? true : delete user_data.settings;
            user_data === null || user_data === void 0 ? true : delete user_data.greetings;
            if ((user_data === null || user_data === void 0 ? void 0 : user_data.role) !== "ADMIN") {
                model === null || model === void 0 ? true : delete model.plan_features_temp;
            }
            if ((_k = (_j = user_data === null || user_data === void 0 ? void 0 : user_data.role_data) === null || _j === void 0 ? void 0 : _j.plan_role_feature) === null || _k === void 0 ? void 0 : _k.permission) {
                user_data.role_data.permission =
                    user_data.role_data.plan_role_feature.permission;
                delete user_data.role_data.plan_role_feature;
            }
            /*MCM_LICENSING_SEAT_FEATURES_V1 the person's own trees (company_info is unchanged) */
            if (require("../helpers/licensing/seatPlan").mode() !== "off") {
                yield require("../helpers/licensing/seatPlan").userInfoOverlay(req.auth, user_data);
            }
            const response = {
                uuid,
                status,
                user_info: user_data,
                countryInfo,
                company_info: model,
                sip_credentials,
                free_did: free_did,
                paid_did: paid_did,
            };
            response["caller_id"] = (_l = user_info === null || user_info === void 0 ? void 0 : user_info.caller_id) !== null && _l !== void 0 ? _l : "";
            response["profile"] = (_m = user_info === null || user_info === void 0 ? void 0 : user_info.profile) !== null && _m !== void 0 ? _m : "";
            response["notification_settings"] = (_o = user_info === null || user_info === void 0 ? void 0 : user_info.notification_settings) !== null && _o !== void 0 ? _o : null;
            response["call_forwarding"] = (_p = user_info === null || user_info === void 0 ? void 0 : user_info.call_forwarding) !== null && _p !== void 0 ? _p : null;
            response["settings"] = (_q = user_info === null || user_info === void 0 ? void 0 : user_info.settings) !== null && _q !== void 0 ? _q : null;
            response["greetings"] = (_r = user_info === null || user_info === void 0 ? void 0 : user_info.greetings) !== null && _r !== void 0 ? _r : null;
            response["socket_status"] = (_s = user_info === null || user_info === void 0 ? void 0 : user_info.socket_status) !== null && _s !== void 0 ? _s : null;
            response["assigned_did"] = assigned_did.length > 0 ? assigned_did : null;
            response["company_info"].allow_country = response["company_info"].allow_country;
            response["device_token"] = current_device_uuid;
            /*MCM_STRIPE_MODES_V2*/
            /* The company's Stripe mode and its own publishable key, for the portal's
               card fields and its TEST MODE banner. Never a secret. */
            try {
                response["stripe"] = yield require("../helpers/stripeModeStore").paymentFor(company_uuid);
            }
            catch (stripeModeError) {
                response["stripe"] = null;
            }
            // if (role === "ADMIN") {
            const fetchAvailableLicenses = yield User_1.default.count({
                where: {
                    company_uuid,
                },
            });
            response["purchased_licenses"] = fetchAvailableLicenses;
            const plan = yield Plan_1.default.findOne({
                where: {
                    uuid: model === null || model === void 0 ? void 0 : model.plan_uuid,
                },
                attributes: [
                    "uuid",
                    "plan_name",
                    "licenses",
                    "cost",
                ],
            });
            // Fetch Plan Requests separately
            const plan_requests = yield RequestPlan_1.default.findOne({
                where: {
                    company_uuid,
                },
                include: [
                    {
                        model: Plan_1.default,
                        as: "plan",
                        // attributes: [
                        //   "uuid",
                        //   "plan_name",
                        // ], // Fetch plan details
                    },
                ],
            });
            const plan_label = AuthController_1.default.getPlanLabel(Number(model === null || model === void 0 ? void 0 : model.plan_duration));
            let plan_cost;
            for (let cost of plan === null || plan === void 0 ? void 0 : plan.cost) {
                if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                    plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                }
            }
            response["plan_info"] = Object.assign(Object.assign({}, plan), { plan_cost: plan_cost, plan_requests: plan_requests !== null && plan_requests !== void 0 ? plan_requests : null });
            response["upcoming_invoice_amount"] = Number(Number(plan_cost) * upcomingLicenseBilling);
            response["revoked_licenses"] = revokedLicenses;
            const googleDetails = yield CommonHelper_1.default.getGoogleDetails(company_uuid, website_uuid);
            response["google_client_id"] = (_u = (_t = googleDetails === null || googleDetails === void 0 ? void 0 : googleDetails.web) === null || _t === void 0 ? void 0 : _t.client_id) !== null && _u !== void 0 ? _u : null;
            // }
            return (0, responseHelper_1.sendSuccess)(res, "Success", response);
        });
    }
    userInfoById(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const { uuid } = req === null || req === void 0 ? void 0 : req.body;
                if (!uuid) {
                    _super.sendError.call(this, res, "User does not exist!");
                }
                const user = yield User_1.default.findOne({
                    where: {
                        uuid,
                    },
                    attributes: {
                        include: [
                            "uuid",
                            "company_uuid",
                            "site_uuid",
                            "role",
                            "role_uuid",
                            "custom_role_uuid",
                            "first_name",
                            "last_name",
                            "email",
                            "phone",
                            "caller_id",
                            "extension",
                            "status",
                        ],
                    },
                    include: [
                        {
                            model: Company_1.default,
                            as: "company",
                            attributes: [
                                "amount",
                                "plan_uuid",
                                "db_name",
                                "plan_status",
                            ],
                            required: true,
                        },
                    ],
                });
                let response = Object.assign(Object.assign({}, user.toJSON()), ((_b = (_a = user.toJSON()) === null || _a === void 0 ? void 0 : _a.company) !== null && _b !== void 0 ? _b : {}));
                const domain = response === null || response === void 0 ? void 0 : response.company.db_name.replace("mcm_", "").concat((_c = process.env.DOMAIN_SUFFIX) !== null && _c !== void 0 ? _c : "").replace("@", ".");
                response.domain = domain;
                delete response["company"];
                return (0, responseHelper_1.sendSuccess)(res, "Success", response);
            }
            catch (error) {
                _super.sendError.call(this, res, `${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    getUserByExtension(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { extension } = req.body;
            const user = yield User_1.default.findOne({
                where: { company_uuid: (_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid, extension, deleted_at: null },
            });
            if (!user) {
                return _super.sendError.call(this, res, "User not found", 404);
            }
            return {
                data: {
                    success: true,
                    data: user,
                },
            };
        });
    }
    //zappier routes
    me(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, responseHelper_1.sendSuccess)(res, "Success", []);
        });
    }
    sendMessage(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, responseHelper_1.sendSuccess)(res, "Success", []);
        });
    }
    getVirtualNumber(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, responseHelper_1.sendSuccess)(res, "Success", []);
        });
    }
    addZapierContact(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { name, email } = req.body;
            if (!name || !email) {
                return res.status(422).json({
                    error: "Name and Email are required",
                });
            }
            //try {
            const [result] = yield database_1.sequelize.query(`INSERT INTO contacts (name, email, created_at, updated_at)
       VALUES (?, ?, NOW(), NOW())`, {
                replacements: [name, req.body],
                type: sequelize_1.QueryTypes.INSERT,
            });
            return res.status(201).json({
                success: true,
                contactId: result,
            });
            // } catch (err) {
            //   console.error('Insert Error:', err);
            //   return res.status(500).json({ success: false, error: 'Failed to save contact' });
            // }
        });
    }
    getUserDetail(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { uuid } = req.params;
            const company_uuid = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid;
            const getUserDetail = yield User_1.default.findOne({
                where: {
                    uuid: uuid,
                    company_uuid,
                },
                attributes: ["first_name", "last_name", "extension"],
            });
            if (!getUserDetail)
                return _super.sendError.call(this, res, "User does not exist!");
            return (0, responseHelper_1.sendSuccess)(res, "Success", getUserDetail.dataValues);
        });
    }
    infoViaEmail(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { email } = req.body;
            let user = (yield User_1.default.findOne({
                where: {
                    email,
                },
            }));
            const model = yield Company_1.default.findOne({
                attributes: [
                    "uuid",
                    "payment_status",
                    "db_name",
                    "plan_uuid",
                    "amount",
                    "plan_duration",
                    "plan_start_date",
                    "plan_expiration_date",
                    "plan_status",
                    "address",
                    ["licenses", "total_licenses"],
                ],
                where: {
                    uuid: user.company_uuid,
                },
                raw: true,
            });
            const response = {
                company_info: model,
            };
            const plan = yield Plan_1.default.findOne({
                where: {
                    uuid: model === null || model === void 0 ? void 0 : model.plan_uuid,
                },
            });
            // Fetch Plan Requests separately
            const plan_requests = yield RequestPlan_1.default.findOne({
                where: {
                    company_uuid: user.company_uuid,
                },
                include: [
                    {
                        model: Plan_1.default,
                        as: "plan",
                        // attributes: [
                        //   "uuid",
                        //   "plan_name",
                        // ], // Fetch plan details
                    },
                ],
            });
            const plan_label = AuthController_1.default.getPlanLabel(Number(model === null || model === void 0 ? void 0 : model.plan_duration));
            let plan_cost;
            for (let cost of plan === null || plan === void 0 ? void 0 : plan.cost) {
                if (plan_label == (cost === null || cost === void 0 ? void 0 : cost.type)) {
                    plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                }
            }
            response["plan_info"] = Object.assign(Object.assign({}, plan), { plan_cost: plan_cost, plan_requests: plan_requests !== null && plan_requests !== void 0 ? plan_requests : null });
            return (0, responseHelper_1.sendSuccess)(res, "Success", response);
        });
    }
    list(req, res) {
        const _super = Object.create(null, {
            getCountryInfo: { get: () => super.getCountryInfo }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, plan_uuid } = req.auth;
            const { search = null, page = 1, limit = 50, filter = [], displayType = null, } = req.body;
            const offset = (page - 1) * limit;
            const where = {
                company_uuid,
            };
            const includeSite = {
                model: Site_1.default,
                as: "site",
                attributes: ["name"],
                required: false,
            };
            const includeRole = {
                model: Role_1.default,
                as: "role_data",
                required: false,
                include: [
                    {
                        model: RoleFeature_1.default,
                        as: "plan_role_feature",
                        where: {
                            plan_uuid: plan_uuid,
                        },
                        attributes: ["permission"],
                        required: false,
                    },
                ],
                attributes: ["name", "description"],
            };
            const includeCustomRole = {
                model: CustomRole_1.default,
                as: "custom_role_data",
                attributes: ["name", "permission", "description"],
                required: false,
            };
            const includeDid = {
                model: DIDNumber_1.default,
                as: "assigned_did",
                attributes: [
                    "did_number",
                    "did_country",
                    "did_city",
                    "did_state",
                    "did_name",
                    "buy_date",
                    "renewal_date",
                    "monthly_cost",
                    "type",
                    "did_type",
                    "forward_call_actions",
                    "is_fax_enabled",
                ],
                required: false,
                where: {
                    company_uuid: company_uuid,
                },
            };
            /*MCM_NUMBERS_ROUND3_V1*/
            /* A filter pair naming the company column replaced the caller's
               company with "anything" - the list then answered every
               company's people - and one naming a secret column searched it.
               Such a pair is dropped (helpers/exposure: listFilter). */
            if (Array.isArray(filter) && filter.length) {
                require("../helpers/exposure").listFilter(filter).forEach((_value) => {
                    const { key, value } = _value;
                    if (key === "site_name") {
                        includeSite["where"] = {
                            name: {
                                [sequelize_1.Op.like]: `${value}%`,
                            },
                        };
                    }
                    else if (key === "role") {
                        if (Array.isArray(value)) {
                            const roleValues = value.filter((item) => typeof item === "string" &&
                                item.trim().length > 0).map((item) => item.trim());
                            if (roleValues.length) {
                                where[key] = {
                                    [sequelize_1.Op.in]: roleValues,
                                };
                            }
                        }
                        else if (typeof value === "string" && value.trim().length > 0) {
                            where[key] = value.trim();
                        }
                    }
                    else {
                        where[key] = {
                            [sequelize_1.Op.like]: `%${value}%`,
                        };
                    }
                });
            }
            if (search) {
                where[sequelize_1.Op.or] = [
                    {
                        email: {
                            [sequelize_1.Op.like]: `${search}%`,
                        },
                    },
                    {
                        extension: {
                            [sequelize_1.Op.like]: `${search}%`,
                        },
                    },
                    sequelize_1.Sequelize.where((0, sequelize_1.fn)("CONCAT", (0, sequelize_1.col)("first_name"), " ", (0, sequelize_1.col)("last_name")), {
                        [sequelize_1.Op.like]: `%${search}%`,
                    }),
                ];
            }
            /* MCM_ADMIN_SCOPE_HARDENING_V1: the admin People screen asks with admin_view; a
               scoped administrator then sees only the people they cover. */
            if ((req.body === null || req.body === void 0 ? void 0 : req.body.admin_view) === true) {
                const scoped = yield AdminScopeService_695.default.scopeFilterFor(req.auth);
                if (scoped && scoped.where) {
                    where[sequelize_1.Op.and] = [...(where[sequelize_1.Op.and] || []), scoped.where];
                }
            }
            if (displayType === "dropdown") {
                const users = yield User_1.default.findAll({
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "site_uuid",
                        "role",
                        "role_uuid",
                        "custom_role_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "extension",
                        "profile",
                        "phone",
                        "caller_id",
                        "last_login_at",
                        "status",
                        // "job_title",
                        // "settings",
                        // "greetings",
                        // "call_forwarding",
                        // "role",
                        // "role_uuid",
                        // "custom_role_uuid",
                        // "permission",
                        // "socket_status",
                        "created_at",
                    ],
                    where,
                    order: [["created_at", "DESC"]],
                    offset,
                    limit,
                });
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, { rows: users });
            }
            const users = yield User_1.default.findAndCountAll({
                attributes: [
                    "uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "extension",
                    "profile",
                    "phone",
                    "site_uuid",
                    "caller_id",
                    "job_title",
                    "settings",
                    "greetings",
                    "call_forwarding",
                    "role",
                    "role_uuid",
                    "custom_role_uuid",
                    "permission",
                    "socket_status",
                    /* The screen has to be able to say whether somebody is active,
                       invited or suspended - and a Suspend button needs to know
                       which one it is looking at. The column was already filtered
                       on here; it just was not sent back. */
                    "status",
                    "created_at",
                ],
                where,
                include: [includeSite, includeRole, includeCustomRole, includeDid],
                order: [["created_at", "DESC"]],
                offset,
                limit,
            });
            users.rows = yield Promise.all(users.rows.map((user) => __awaiter(this, void 0, void 0, function* () {
                var _a, _b;
                const userData = user.toJSON();
                if ((_b = (_a = userData === null || userData === void 0 ? void 0 : userData.role_data) === null || _a === void 0 ? void 0 : _a.plan_role_feature) === null || _b === void 0 ? void 0 : _b.permission) {
                    userData.role_data.permission =
                        userData.role_data.plan_role_feature.permission;
                    delete userData.role_data.plan_role_feature;
                }
                const country_info = yield _super.getCountryInfo.call(this, userData.phone);
                return Object.assign(Object.assign({}, userData), { country_info });
            })));
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, users, {
                limit,
                page,
            }));
        });
    }
    listChat(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            try {
                const { company_uuid, agent_uuid, queue_uuid } = req.body;
                let queueId = queue_uuid;
                if (!queueId) {
                    const userData = yield User_1.default.findOne({
                        where: { company_uuid, role: "ADMIN" },
                        include: [
                            {
                                model: Company_1.default,
                                as: "company",
                                attributes: [
                                    "amount",
                                    "stripe_token",
                                    "plan_uuid",
                                    "db_name",
                                    "plan_status",
                                ],
                                required: true,
                            },
                        ],
                        attributes: {
                            exclude: ["auto_recharge_setting", "low_balance_settings"],
                        },
                    });
                    const mongoAgent = yield AiMongoService_1.default.findAgent(userData, "chat", {
                        uuid: agent_uuid,
                    });
                    queueId =
                        (_c = (_b = (_a = mongoAgent === null || mongoAgent === void 0 ? void 0 : mongoAgent.forward_call_actions) === null || _a === void 0 ? void 0 : _a.call_handling) === null || _b === void 0 ? void 0 : _b.business_hours) === null || _c === void 0 ? void 0 : _c.value;
                    if (!queueId) {
                        const tenantResponse = yield TenantApiService_1.TenantApiService.callTenantApi((_d = userData === null || userData === void 0 ? void 0 : userData.company) === null || _d === void 0 ? void 0 : _d.db_name, "ai/chat-agent/info", // Tenant API endpoint
                        "POST", {
                            uuid: agent_uuid,
                        }, userData);
                        const tenantData = (_f = (_e = tenantResponse === null || tenantResponse === void 0 ? void 0 : tenantResponse.data) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.result;
                        queueId =
                            (_j = (_h = (_g = tenantData === null || tenantData === void 0 ? void 0 : tenantData.forward_call_actions) === null || _g === void 0 ? void 0 : _g.call_handling) === null || _h === void 0 ? void 0 : _h.business_hours) === null || _j === void 0 ? void 0 : _j.value;
                    }
                }
                if (!queueId) {
                    return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, { rows: [] });
                }
                const campaignResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/public-info", "POST", { queue_uuid: queueId });
                const campaignData = (_l = (_k = campaignResponse === null || campaignResponse === void 0 ? void 0 : campaignResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.result;
                const rows = (_m = campaignData === null || campaignData === void 0 ? void 0 : campaignData.queue) === null || _m === void 0 ? void 0 : _m.members;
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, { rows });
            }
            catch (error) {
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, { rows: [] });
            }
        });
    }
    delete(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const uuid = (0, request_1.getString)(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const { uuid: user_uuid, company_uuid, db_name, first_name, last_name, extension: logged_user_extension, } = req.auth;
            const body = req.body;
            const findUser = yield User_1.default.findOne({
                where: {
                    uuid,
                    company_uuid,
                },
            });
            if (!findUser) {
                return _super.sendError.call(this, res, `User not found`);
            }
            /* Who may remove whom is decided on resolved system roles, never on the
               free-text role column. See helpers/roleGuard.ts. */
            const deleteDecision = (0, roleGuard_1.decidePersonDelete)({
                caller: yield RoleResolverService_1.default.resolveCaller(req.auth),
                target: yield RoleResolverService_1.default.resolveIdentity(findUser, company_uuid),
            });
            if (!deleteDecision.ok) {
                return _super.sendError.call(this, res, deleteDecision.message, null, deleteDecision.status);
            }
            /* What was cleared from other people's routing, for the log and the reply. */
            const routingCleared = [];
            let transaction = yield database_1.sequelize.transaction();
            try {
                // await User.update(
                //   { caller_id: "" }, // Set the field to an empty string
                //   { where: { uuid } } // Specify the record by UUID
                // );
                yield User_1.default.destroy({
                    where: {
                        uuid,
                        company_uuid,
                    },
                    transaction,
                });
                yield DeviceSecurityModel_1.default.destroy({
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                });
                yield CompanyLicense_1.default.update({
                    user_uuid: null,
                }, {
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                });
                yield DIDNumber_1.default.update({
                    user_uuid: null,
                    type: "P",
                    forward_call_actions: null,
                    settings: null,
                }, {
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                });
                const extension = findUser === null || findUser === void 0 ? void 0 : findUser.extension;
                if (extension) {
                    /* Numbers that forwarded to this person: take out that one target
                       and keep the rest of the number's routing (hours, media,
                       recording, caller-id display) exactly as it was. Before, the
                       whole forward_call_actions and settings were nulled.
                       See helpers/removalRouting.ts for what each slot becomes. */
                    const numbers = yield database_1.sequelize.query(`
                        SELECT uuid, did_number, forward_call_actions
                        FROM did_numbers
                        WHERE company_uuid = :company_uuid
                            AND forward_call_actions IS NOT NULL
                            AND forward_call_actions LIKE :needle
                        `, {
                        /* A broad text match (the extension may be stored as a
                           number or a string); the helper decides precisely. */
                        replacements: { needle: `%${String(extension)}%`, company_uuid },
                        type: sequelize_1.QueryTypes.SELECT,
                        transaction,
                    });
                    for (const number of numbers) {
                        const result = (0, removalRouting_1.stripExtensionFromNumberRouting)(number.forward_call_actions, extension);
                        if (!result.changed)
                            continue;
                        yield DIDNumber_1.default.update({ forward_call_actions: JSON.stringify(result.value) }, { where: { uuid: number.uuid, company_uuid }, transaction });
                        routingCleared.push({ kind: "number", id: String((_a = number.did_number) !== null && _a !== void 0 ? _a : number.uuid), slots: result.cleared });
                    }
                    /* Colleagues whose personal forwarding pointed at this person:
                       take out that one target. "No answer" and "closed hours" fall
                       back to the colleague's OWN voicemail; nothing is ever
                       repointed at the person doing the removing. */
                    const users = yield database_1.sequelize.query(`
                        SELECT uuid, first_name, last_name, extension, call_forwarding
                        FROM users
                        WHERE company_uuid = :company_uuid
                            AND uuid <> :exclude_uuid
                            AND deleted_at IS NULL
                            AND CAST(call_forwarding AS CHAR) LIKE :needle
                        `, {
                        replacements: { needle: `%${String(extension)}%`, company_uuid, exclude_uuid: uuid },
                        type: sequelize_1.QueryTypes.SELECT,
                        transaction,
                    });
                    for (const user of users) {
                        const result = (0, removalRouting_1.stripExtensionFromPersonForwarding)(user.call_forwarding, extension, {
                            extension: user.extension,
                            first_name: user.first_name,
                            last_name: user.last_name,
                        });
                        if (!result.changed)
                            continue;
                        yield database_1.sequelize.query(`
                            UPDATE users
                            SET call_forwarding = :call_forwarding
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                            `, {
                            replacements: {
                                uuid: user.uuid,
                                company_uuid,
                                call_forwarding: JSON.stringify(result.value),
                            },
                            type: sequelize_1.QueryTypes.UPDATE,
                            transaction,
                        });
                        routingCleared.push({ kind: "person", id: String(user.uuid), slots: result.cleared });
                    }
                }
                if (routingCleared.length) {
                    console.log(`UserController.delete: removed ${uuid} (ext ${extension}) from routing:`, JSON.stringify(routingCleared));
                }
                yield CommonHelper_1.default.cleanupDeletedUserReferences(uuid, transaction);
                void SocketApiService_1.SocketApiService.callSocketApi("account-delete", "POST", {
                    uuid,
                    company_uuid,
                    role: String((_b = findUser.role) !== null && _b !== void 0 ? _b : "").trim().toUpperCase(),
                }).catch((error) => {
                    console.error("UserController ~ delete ~ account-delete failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                });
                yield transaction.commit();
                try {
                    /* tenant-api repoints a group's or menu's forward at
                       `logged_user_extension` when it is given one. It is not given
                       one any more: the person removing somebody must never inherit
                       their calls. tenant-api still drops the person from group
                       membership and manager slots; a forward it cannot repoint is
                       left as it is (a tenant-api change is needed to empty it). */
                    const depTenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `department/delete-member-status/${uuid}`, // Tenant API endpoint
                    "POST", Object.assign(Object.assign({}, body), { extension, logged_user_uuid: user_uuid, logged_user_name: `${first_name} ${last_name}`, logged_user_extension: null }), // Data if it's a POST request
                    req === null || req === void 0 ? void 0 : req.auth);
                    // Handle the response (pass it back to client)
                    // return res.status(200).json(depTenantApiResponse.data);
                    const ivrTenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `ivr/delete-member-status`, // Tenant API endpoint
                    "POST", Object.assign(Object.assign({}, body), { extension, logged_user_uuid: user_uuid, logged_user_name: `${first_name} ${last_name}`, logged_user_extension: null }), // Data if it's a POST request
                    req === null || req === void 0 ? void 0 : req.auth);
                }
                catch (error) {
                    if (error instanceof TenantApiService_1.TenantApiError) {
                        // Handle tenant API-specific errors
                        return res.status(error.statusCode).json({
                            message: error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        });
                    }
                    else {
                        // Handle generic errors
                        return res.status(500).json({
                            message: "Something went wrong",
                        });
                    }
                }
            }
            catch (error) {
                yield transaction.rollback();
                return _super.sendError.call(this, res, error === null || error === void 0 ? void 0 : error.message);
            }
            return _super.sendSuccess.call(this, res, userResponse_1.default.DELETE, {
                uuid,
                routing_cleared: routingCleared,
                restore_window_hours: 72,
            });
        });
    }
    /** People removed in the last 72 hours, for a Removed tab. Administrators only. */
    listDeleted(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            let rows = yield DeletedUserService_1.default.listDeleted(company_uuid);
            /* MCM_ADMIN_SCOPE_HARDENING_V1: the same scope filter for the Removed tab. */
            if ((req.body === null || req.body === void 0 ? void 0 : req.body.admin_view) === true) {
                const scoped = yield AdminScopeService_695.default.scopeFilterFor(req.auth);
                const f = scoped && scoped.filter;
                if (f && f.kind === "sites")
                    rows = rows.filter((row) => f.site_uuids.includes(String((row && row.site_uuid) || "")));
                else if (f && f.kind === "users")
                    rows = rows.filter((row) => f.user_uuids.includes(String((row && row.uuid) || "")));
                else if (f && f.kind === "none")
                    rows = [];
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows, restore_window_hours: 72 });
        });
    }
    /** Bring a removed person back, within the window. Administrators only. */
    restore(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = (0, request_1.getString)(req.params.uuid);
            if (!uuid)
                return _super.sendError.call(this, res, "Invalid user uuid");
            const { company_uuid } = req.auth;
            const result = yield DeletedUserService_1.default.restore(company_uuid, uuid);
            if (!result.ok) {
                return _super.sendError.call(this, res, result.message, null, result.status);
            }
            return _super.sendSuccess.call(this, res, "Person restored. Any call routing that pointed at them was not put back.", {
                user: result.user,
                licence: result.licence,
            });
        });
    }
    roles(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { page = 1, limit = 25 } = req.body;
            const offset = (page - 1) * limit;
            const model = yield Role_1.default.findAndCountAll({
                where: {
                    company_uuid,
                },
                limit,
                offset,
                order: [["created_at", "DESC"]],
            });
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, {
                limit,
                page,
            }));
        });
    }
    addMember(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u;
            const { company_uuid, email, uuid, domain, extension, caller_id } = req.auth;
            const userData = req.auth;
            const { users, site_uuid, payment = null, send_invite = true, } = req.body;
            const sendInvite = send_invite !== false;
            const errors = [];
            const values = [];
            const extensions = [];
            const emails = [];
            /* The route is already administrators-only (RequireAdminRole); the
               per-row rule left is "only the owner may create an owner". */
            const callerIdentity = yield RoleResolverService_1.default.resolveCaller(req.auth);
            /* Free the e-mail and phone of anyone removed more than 72 hours ago,
               so they can be used for the new people below. */
            yield DeletedUserService_1.default.purgeExpired(company_uuid);
            let index = 0;
            /* MCM_ADD_MEMBER_LICENSING_V2: the plan chosen for each person travels beside the row, not inside it. */
            const seatPlanWanted = [];
            /**
             * VALIDATE EACH USER IN LOOP
             */
            for (let user of users) {
                if (user && user.plan_uuid !== undefined) {
                    seatPlanWanted[index] = String(user.plan_uuid || "").trim();
                    delete user.plan_uuid;
                }
                /* No password came with the row: the person chooses their own
                   through the invite link (services/UserInviteService.ts). The row
                   still needs one - the column and the create validator require
                   it - so it gets a random one nobody ever sees.
    
                   Whenever a link is going to be sent the row starts PENDING,
                   typed password or not: an invited person is "Invited" until
                   they accept, login refuses anything but ACTIVE, accepting the
                   invite flips it, and no role can be changed while PENDING
                   (helpers/roleGuard.ts). Only a typed password with no invite
                   creates an ACTIVE person straight away. Nothing below e-mails
                   a password. */
                const inviteOnly = !(user === null || user === void 0 ? void 0 : user.password);
                const willInvite = sendInvite || inviteOnly;
                user.password = inviteOnly ? (0, inviteToken_1.randomTemporaryPassword)() : user.password;
                const salt = yield (0, bcryptjs_1.genSalt)(10);
                let hashedPassword = yield (0, bcryptjs_1.hash)(user.password, salt);
                const { error, value } = UserValidator_1.createUserValidator.validate(user);
                if (error) {
                    errors.push({
                        index,
                        error: error.details[0].message,
                    });
                }
                else {
                    if (yield CommonHelper_1.default.isBreachedPassword(value.password)) {
                        errors.push({
                            index,
                            error: "This password has been found in a data breach. Please choose a different password.",
                        });
                        index++;
                        continue;
                    }
                    const sanitizedPhone = CommonHelper_1.default.sanitizePhoneNumber(value.phone);
                    /* The phone is optional now, and an empty one must not be
                       part of the clash test: `phone: ""` matches every other
                       person who was added without one, so the first blank row
                       would be told its number is already taken. */
                    const duplicateWhere = {
                        [sequelize_1.Op.or]: [
                            { email: value.email }, // Check for the provided email
                            ...(sanitizedPhone ? [{ phone: sanitizedPhone }] : []),
                        ],
                    };
                    /* Within the company first, so the message can say which field
                       clashes. users.email is unique across the whole platform, so
                       a clash on another company must still stop the row - but it
                       is reported without saying whose it is. */
                    /* People module stage 2 (11 Sep 2026): Company › Security › allowed e-mail domains. */
                    const allowedDomains = yield (yield Promise.resolve().then(() => __importStar(require("../services/ScimService")))).allowedDomainsFor(req.auth);
                    const emailDomain = String(value.email || "").includes("@") ? String(value.email).split("@")[1].toLowerCase() : "";
                    if (allowedDomains.length && !allowedDomains.includes(emailDomain)) {
                        errors.push({ index, error: `EMAIL: ${value.email} is not on an allowed domain (${allowedDomains.join(", ")}).` });
                        index++;
                        continue;
                    }
                    const emailCheck = yield User_1.default.findOne({ where: Object.assign(Object.assign({}, duplicateWhere), { company_uuid }) });
                    const foreignClash = emailCheck ? null : yield User_1.default.findOne({ where: duplicateWhere, attributes: ["uuid"] });
                    if (foreignClash) {
                        errors.push({
                            index,
                            error: `EMAIL/PHONE: ${value.email} cannot be used for a new person. Choose a different e-mail address and phone number.`,
                        });
                    }
                    else if (!emailCheck) {
                        const extensionCheck = yield User_1.default.count({
                            where: {
                                extension: value.extension,
                                company_uuid,
                            },
                        });
                        /* The role is resolved to a SYSTEM role key from the ids
                           sent (custom_role_uuid -> its parent, or role_uuid). The
                           free-text `role` name the form sends is only used when it
                           is itself one of the four keys and no id came with it.
                           users.role always ends up holding the system key, never a
                           custom role's name. */
                        const requestedRole = yield RoleResolverService_1.default.resolveRequestedRole({ custom_role_uuid: value.custom_role_uuid, role_uuid: value.role_uuid, role: value.role }, company_uuid);
                        if (!requestedRole.ok) {
                            return _super.sendError.call(this, res, requestedRole.message);
                        }
                        if (!requestedRole.role) {
                            errors.push({ index, error: `ROLE: no role was given for ${value.email}.` });
                            index++;
                            continue;
                        }
                        const newMemberDecision = (0, roleGuard_1.decideNewMemberRole)({ caller: callerIdentity, requested: requestedRole.role });
                        if (!newMemberDecision.ok) {
                            return _super.sendError.call(this, res, newMemberDecision.message, null, newMemberDecision.status);
                        }
                        value.role = requestedRole.role.systemRole;
                        value.role_uuid = requestedRole.role.roleUuid;
                        value.custom_role_uuid = (_a = requestedRole.role.customRoleUuid) !== null && _a !== void 0 ? _a : null;
                        if (extensionCheck === 0) {
                            if (!extensions.includes(value.extension)) {
                                if (!emails.includes(value.email)) {
                                    extensions.push(value.extension);
                                    emails.push(value.email);
                                    values.push(Object.assign(Object.assign({}, value), { company_uuid, status: willInvite ? "PENDING" : "ACTIVE", site_uuid, password: hashedPassword, call_forwarding: yield CommonHelper_1.default.generateCallForwarding(value) }));
                                }
                                else {
                                    errors.push({
                                        index,
                                        error: `DUPLICATE EMAIL: ${value.email} in submitted form.`,
                                    });
                                }
                            }
                            else {
                                errors.push({
                                    index,
                                    error: `DUPLICATE EXTENSION: ${value.extension} in submitted form.`,
                                });
                            }
                        }
                        else {
                            errors.push({
                                index,
                                error: `EXTENSION: ${value.extension} already exists.`,
                            });
                        }
                    }
                    else {
                        errors.push({
                            index,
                            error: (emailCheck.email === value.email
                                ? `EMAIL: ${value.email}`
                                : `PHONE: ${value.phone}`).concat(" already exists."),
                        });
                    }
                }
                index++;
            }
            if (errors.length) {
                const message = errors.map((error) => { var _a; return String((_a = error.error) !== null && _a !== void 0 ? _a : "").trim(); }).filter(Boolean).join(" | ");
                return _super.sendError.call(this, res, message);
            }
            /**
             * CHECK AVAILABILITY OF FREE USERS
             */
            let totalUsers = yield User_1.default.count({
                where: {
                    company_uuid,
                },
            });
            let provisioned = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid,
                },
                attributes: [
                    "uuid",
                    "licenses",
                    "plan_uuid",
                    "amount",
                    "plan_duration",
                    "stripe_token",
                    "plan_expiration_date",
                    "purchase_plan_detail",
                    "plan_status",
                    "address",
                    "country",
                    "state",
                    "city",
                    "postal_code",
                ],
            });
            let licenses = (_b = provisioned === null || provisioned === void 0 ? void 0 : provisioned.licenses) !== null && _b !== void 0 ? _b : 1;
            let licenses_remaining = licenses - totalUsers;
            let users_applying = values.length;
            /* MCM_ADD_MEMBER_LICENSING_V2: a company billed by Licensing counts and uses its SEATS, one plan per person. */
            let licensedSeats = null;
            {
                const isLicensed = yield database_1.sequelize.query("SELECT 1 AS x FROM licensing_subscriptions WHERE company_uuid = :c LIMIT 1", { replacements: { c: company_uuid }, type: "SELECT" }).catch(() => []);
                if (isLicensed.length) {
                    licensedSeats = yield database_1.sequelize.query("SELECT l.uuid AS uuid, COALESCE(l.plan_uuid, s.main_plan_uuid) AS plan_uuid FROM company_licenses l JOIN licensing_subscriptions s ON s.company_uuid = l.company_uuid WHERE l.company_uuid = :c AND l.user_uuid IS NULL AND l.is_license_revoked = 0 AND (l.seat_status IS NULL OR l.seat_status = 'unassigned') ORDER BY l.created_at", { replacements: { c: company_uuid }, type: "SELECT" });
                    licenses_remaining = licensedSeats.length;
                    if (users_applying > licenses_remaining) {
                        return _super.sendError.call(this, res, licenses_remaining
                            ? `Only ${licenses_remaining} free seat${licenses_remaining === 1 ? "" : "s"} left for ${users_applying} people. Seats are bought under Billing, not here.`
                            : "Every seat is in use. Seats are bought under Billing (My Plans, or Sales for a Sales plan), not here.");
                    }
                    /* Each person needs a free seat of the plan chosen for them. */
                    const wantedCount = {};
                    for (let i = 0; i < users_applying; i++) {
                        const w = seatPlanWanted[i] || "";
                        if (w) wantedCount[w] = (wantedCount[w] || 0) + 1;
                    }
                    for (const w of Object.keys(wantedCount)) {
                        const have = licensedSeats.filter((x) => x.plan_uuid === w).length;
                        if (have < wantedCount[w]) {
                            const named = yield Plan_1.default.findOne({ where: { uuid: w }, attributes: ["plan_name"] }).catch(() => null);
                            const nm = (named && named.plan_name) || "that plan";
                            return _super.sendError.call(this, res, `Only ${have} free ${nm} seat${have === 1 ? "" : "s"} for ${wantedCount[w]} ${wantedCount[w] === 1 ? "person" : "people"}. Buy the seats first, then add them.`);
                        }
                    }
                }
            }
            let total_cost;
            let responsePayload = {
                requires_action: false,
                client_secret: null,
            };
            /**
             * PAYMENT REQUIRED IF AVAILABILITY < USERS GIVEN
             */
            let planInfo = yield Plan_1.default.findOne({
                where: {
                    uuid: provisioned === null || provisioned === void 0 ? void 0 : provisioned.plan_uuid,
                },
            });
            let plan_duration = Number(provisioned === null || provisioned === void 0 ? void 0 : provisioned.plan_duration);
            let payable_users = 0;
            let placeOrder;
            let paymentResp;
            if (users_applying > licenses_remaining) {
                if (payment) {
                    if (planInfo) {
                        /**
                         * TO DETECT THE GIVEN AMOUNT IS AUTHENTIC
                         */
                        payable_users = users_applying - licenses_remaining;
                        // Calculate Prorated cost
                        let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(provisioned === null || provisioned === void 0 ? void 0 : provisioned.plan_expiration_date, plan_duration);
                        let cost = typeof (provisioned === null || provisioned === void 0 ? void 0 : provisioned.purchase_plan_detail) === "string"
                            ? JSON.parse(provisioned.purchase_plan_detail)
                            : provisioned === null || provisioned === void 0 ? void 0 : provisioned.purchase_plan_detail;
                        let plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                        const payableCost = yield CommonHelper_1.default.calculateDeductCost(plan_cost, planDays, remainingDays);
                        // Calculate and add tax
                        let tax_calculation_id = String(payment === null || payment === void 0 ? void 0 : payment.tax_calculation_id);
                        let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(tax_calculation_id, payableCost, payable_users, provisioned === null || provisioned === void 0 ? void 0 : provisioned.uuid);
                        const chargeAmountInCents = Math.round(Number(total_cost) * 100);
                        let saveCard = yield CommonHelper_1.default.saveCard(userData, payment.payment_method_id, (_c = payment === null || payment === void 0 ? void 0 : payment.save) !== null && _c !== void 0 ? _c : false);
                        if (!payment.status) {
                            placeOrder = yield (0, stripeHelper_1.createPaymentIntent)(chargeAmountInCents, "usd", (_d = saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id) !== null && _d !== void 0 ? _d : "", payment.payment_method_id, {
                                purpose: "Add Member",
                                triggered_by: "add_member",
                                actual_amount: payableCost,
                                user_uuid: uuid,
                                company_uuid: provisioned === null || provisioned === void 0 ? void 0 : provisioned.uuid,
                                tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                                total_license: payable_users,
                                plan_cost_obj: JSON.stringify(cost),
                                tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                                tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                                tax_detail: JSON.stringify(taxResponse),
                                notification_message: `${users_applying} new user has been added to your account.`,
                            }, provisioned === null || provisioned === void 0 ? void 0 : provisioned.uuid);
                            if (placeOrder.success) {
                                paymentResp = placeOrder.data;
                                if ((paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.status) === "succeeded") {
                                }
                                else if ((paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.status) === "requires_action") {
                                    responsePayload.requires_action = true;
                                    responsePayload.client_secret =
                                        paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.client_secret;
                                }
                                else {
                                    return _super.sendError.call(this, res, (_f = (_e = paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.last_payment_error) === null || _e === void 0 ? void 0 : _e.message) !== null && _f !== void 0 ? _f : userResponse_1.default.PAYMENT_FAILURE);
                                }
                            }
                            else {
                                return _super.sendError.call(this, res, (_g = placeOrder.message) !== null && _g !== void 0 ? _g : "Unable to create payment intent");
                            }
                        }
                    }
                    else {
                        return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
                    }
                }
                else {
                    return _super.sendError.call(this, res, userResponse_1.default.PAYMENT_REQUIRED);
                }
            }
            let transaction = yield database_1.sequelize.transaction();
            try {
                if ((paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.status) === "succeeded" ||
                    ((payment === null || payment === void 0 ? void 0 : payment.status) == "confirmed" &&
                        users_applying > licenses_remaining) ||
                    users_applying <= licenses_remaining) {
                    const createdUsers = yield User_1.default.bulkCreate(values, {
                        validate: true,
                        individualHooks: true,
                        returning: true,
                    });
                    if (payable_users > 0) {
                        yield Company_1.default.update({
                            licenses: licenses + payable_users,
                        }, {
                            where: {
                                uuid: company_uuid,
                            },
                        });
                    }
                    yield transaction.commit();
                    const getSiteInfo = yield Site_1.default.findOne({
                        where: {
                            uuid: site_uuid,
                        },
                        attributes: ["country"],
                    });
                    const paidCompanyLicenseUuids = [];
                    let remainingPaidLicenseTargets = payable_users;
                    for (let user of createdUsers) {
                        try {
                            let emptyLicense = null;
                            let createdLicense = null;
                            if (licensedSeats) {
                                /* MCM_ADD_MEMBER_LICENSING_V2: the person takes a free seat of THEIR plan; the row keeps it. */
                                const wantedPlan = seatPlanWanted[createdUsers.indexOf(user)] || "";
                                const at = wantedPlan ? licensedSeats.findIndex((x) => x.plan_uuid === wantedPlan) : 0;
                                emptyLicense = at >= 0 ? licensedSeats.splice(at, 1)[0] : null;
                                if (emptyLicense) {
                                    yield database_1.sequelize.query("UPDATE company_licenses SET user_uuid = :u, seat_status = 'assigned', assigned_at = NOW(), updated_at = NOW() WHERE uuid = :id AND user_uuid IS NULL", { replacements: { u: user === null || user === void 0 ? void 0 : user.uuid, id: emptyLicense.uuid } });
                                    createdLicense = { uuid: emptyLicense.uuid };
                                }
                            }
                            else {
                                emptyLicense = yield CompanyLicense_1.default.findOne({
                                    where: {
                                        company_uuid: company_uuid,
                                        user_uuid: null,
                                    },
                                    limit: 1,
                                });
                                if (emptyLicense) {
                                    yield emptyLicense.destroy();
                                }
                                createdLicense = yield CompanyLicense_1.default.create({
                                    user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                    company_uuid: company_uuid,
                                });
                            }
                            if (!emptyLicense && remainingPaidLicenseTargets > 0) {
                                if (createdLicense === null || createdLicense === void 0 ? void 0 : createdLicense.uuid) {
                                    paidCompanyLicenseUuids.push(createdLicense.uuid);
                                }
                                remainingPaidLicenseTargets--;
                            }
                            // await TempUser.destroy({ where: { email: user.email } });
                            let fullname = `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`;
                            let user_uuid = user === null || user === void 0 ? void 0 : user.uuid;
                            let extension = user === null || user === void 0 ? void 0 : user.extension.toString();
                            const countrySearchValue = String((_h = getSiteInfo === null || getSiteInfo === void 0 ? void 0 : getSiteInfo.country) !== null && _h !== void 0 ? _h : "").trim();
                            const getCountryInfo = yield Country_1.default.findOne({
                                where: {
                                    [sequelize_1.Op.or]: [
                                        { countryname: countrySearchValue },
                                        { alpha2code: countrySearchValue.toUpperCase() },
                                    ],
                                },
                            });
                            let defaultGeneralSetting = yield CommonHelper_1.default.generateDefaultGeneralSetting(getCountryInfo, fullname, user_uuid, extension, user);
                            /* Company rules marked "apply" overwrite the generated
                               defaults; anything the caller sent for this person wins
                               over both. See services/CompanyPolicyService.ts. */
                            const generatedSettings695 = defaultGeneralSetting;
                            defaultGeneralSetting = (yield CompanyPolicyService_1.default.seedNewUserSettings(userData, defaultGeneralSetting, (_j = users === null || users === void 0 ? void 0 : users.find((sent) => String((sent === null || sent === void 0 ? void 0 : sent.email) || "").trim().toLowerCase() ===
                                String((user === null || user === void 0 ? void 0 : user.email) || "").trim().toLowerCase())) === null || _j === void 0 ? void 0 : _j.settings)).settings;
                            /* MCM_ADMIN_SCOPE_HARDENING_V1: a new person's privileged keys are the generated ones. */
                            defaultGeneralSetting = (0, settingsPrivilege695_1.keepStoredPrivileged)(generatedSettings695, defaultGeneralSetting);
                            yield User_1.default.update({
                                settings: defaultGeneralSetting,
                            }, {
                                where: {
                                    uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                },
                            });
                        }
                        catch (error) { }
                    }
                    const resolvedPaymentIntentId = String((_o = (_m = (_l = (_k = paymentResp === null || paymentResp === void 0 ? void 0 : paymentResp.id) !== null && _k !== void 0 ? _k : payment === null || payment === void 0 ? void 0 : payment.payment_intent_id) !== null && _l !== void 0 ? _l : payment === null || payment === void 0 ? void 0 : payment.payment_intent) !== null && _m !== void 0 ? _m : payment === null || payment === void 0 ? void 0 : payment.client_secret) !== null && _o !== void 0 ? _o : "").trim().split("_secret_")[0];
                    if (resolvedPaymentIntentId && paidCompanyLicenseUuids.length > 0) {
                        const metadataPatch = (0, stripeHelper_1.buildMetadataListPatch)("dispute_company_license_uuids", paidCompanyLicenseUuids);
                        if (Object.keys(metadataPatch).length > 0) {
                            const metadataUpdate = yield (0, stripeHelper_1.updatePaymentIntentMetadata)(resolvedPaymentIntentId, metadataPatch, company_uuid);
                            if (!metadataUpdate.success) {
                                console.error(`Failed to save add-member dispute metadata for payment intent ${resolvedPaymentIntentId}:`, metadataUpdate.message);
                            }
                        }
                        const existingBilling = yield Billing_1.default.findOne({
                            where: { charge_token: resolvedPaymentIntentId },
                            order: [["created_at", "DESC"]],
                        });
                        if (existingBilling) {
                            let purchaseDetail = (_p = existingBilling.purchase_detail) !== null && _p !== void 0 ? _p : {};
                            if (typeof purchaseDetail === "string") {
                                try {
                                    purchaseDetail = JSON.parse(purchaseDetail);
                                }
                                catch (_v) {
                                    purchaseDetail = {};
                                }
                            }
                            if (purchaseDetail && !Array.isArray(purchaseDetail)) {
                                yield existingBilling.update({
                                    purchase_detail: Object.assign(Object.assign({}, purchaseDetail), { company_license_uuids: paidCompanyLicenseUuids }),
                                });
                            }
                        }
                    }
                    /* Invite links instead of passwords in e-mail. A new person
                       gets a link to choose their own password; the message never
                       carries one (helpers/inviteEmail.ts). A mail failure does not
                       undo the person - the People list offers "Resend invite".
                       The rows that get a link are exactly the PENDING ones: that
                       is how the status was decided above. */
                    const inviterName = `${(_q = userData === null || userData === void 0 ? void 0 : userData.first_name) !== null && _q !== void 0 ? _q : ""} ${(_r = userData === null || userData === void 0 ? void 0 : userData.last_name) !== null && _r !== void 0 ? _r : ""}`.trim() || null;
                    const inviteResults = [];
                    for (const created of createdUsers) {
                        if (String((_s = created === null || created === void 0 ? void 0 : created.status) !== null && _s !== void 0 ? _s : "").toUpperCase() !== "PENDING")
                            continue;
                        let sent = false;
                        try {
                            const { token } = yield UserInviteService_1.default.createInvite(created, uuid);
                            sent = yield UserInviteService_1.default.sendInviteEmail(created, token, req, inviterName);
                        }
                        catch (error) {
                            console.error(`addMember: invite for ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(created === null || created === void 0 ? void 0 : created.email)} failed:`, (error === null || error === void 0 ? void 0 : error.message) || error);
                        }
                        inviteResults.push({ user_uuid: created.uuid, email: created.email, sent });
                    }
                    responsePayload.invites = inviteResults;
                    let notificationPayloadData = {
                        type: "new_member",
                        email_notification: null,
                        socket_notification: {
                            data: {
                                domain: domain,
                                extension: extension,
                                type: "did_purchase",
                                from: "INTERNAL",
                                didNumber: CommonHelper_1.default.sanitizePhoneNumber(caller_id, false),
                                time: new Date(),
                                description: `${users_applying} new user has been added to your account.`,
                            },
                        },
                        sms_notification: {
                            data: {
                                body: `${users_applying} new user has been added to your account.`,
                            },
                        },
                    };
                    yield SmsController_1.SmsController.sendNotification(notificationPayloadData, email, res, req, company_uuid !== null && company_uuid !== void 0 ? company_uuid : null); // will set to payment webhook later
                    /* bulkCreate returns the full row, bcrypt hash included; the
                       browser has no use for it. */
                    responsePayload.createdUsers = createdUsers.map((created) => {
                        const plain = typeof (created === null || created === void 0 ? void 0 : created.get) === "function" ? created.get({ plain: true }) : Object.assign({}, created);
                        delete plain.password;
                        return plain;
                    });
                }
                const unsent = ((_t = responsePayload.invites) !== null && _t !== void 0 ? _t : []).filter((r) => !r.sent).map((r) => r.email);
                const successMessage = ((_u = responsePayload.invites) === null || _u === void 0 ? void 0 : _u.length)
                    ? unsent.length
                        ? `People added. We sent them a link to choose a password. It works for ${UserInviteService_1.default.TTL_HOURS / 24} days. The e-mail to ${unsent.join(", ")} could not be sent - use "Resend invite" on the People list.`
                        : `People added. We sent them a link to choose a password. It works for ${UserInviteService_1.default.TTL_HOURS / 24} days.`
                    : "Users added successfully";
                return _super.sendSuccess.call(this, res, successMessage, responsePayload);
            }
            catch (error) {
                console.error("Transaction Error:", error.message, error); // Original error message
                yield transaction.rollback();
                return _super.sendError.call(this, res, error === null || error === void 0 ? void 0 : error.message);
            }
        });
    }
    cardListing(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const companyInfo = yield Company_1.default.findOne({
                where: {
                    uuid: company_uuid,
                },
            });
            if (companyInfo) {
                const cards = yield (0, stripeHelper_1.listSavedCards)((_a = companyInfo.stripe_token) !== null && _a !== void 0 ? _a : "", company_uuid);
                return _super.sendSuccess.call(this, res, "Card list retrieved successfully", cards);
            }
            else {
                return _super.sendError.call(this, res, "Company does not exist");
            }
        });
    }
    update(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            // let { uuid } = req.params;
            let uuid = (0, request_1.getString)(req.params.uuid);
            let userData = req.auth;
            if (!uuid) {
                uuid = userData.uuid;
            }
            let { first_name, last_name, profile, job_title, settings, greetings, caller_id, role_uuid = null, custom_role_uuid = null, call_forwarding, } = req.body;
            let obj = {};
            if (first_name) {
                obj["first_name"] = first_name;
                obj["last_name"] = last_name;
            }
            obj["profile"] = profile !== null && profile !== void 0 ? profile : null;
            if (job_title) {
                obj["job_title"] = job_title;
            }
            if (settings) {
                obj["settings"] = settings;
            }
            if (caller_id) {
                obj["caller_id"] = caller_id;
            }
            if (greetings) {
                obj["greetings"] = greetings;
            }
            if (call_forwarding) {
                // Outside-number rows: digits only, and never "on" without a number
                // (helpers/outsideNumberRows.ts) - the same rule as the personal save.
                obj["call_forwarding"] = (0, outsideNumberRows_1.normaliseForwardingRows)(call_forwarding).value;
            }
            let parsedSettings = {};
            if (typeof settings === "string") {
                try {
                    parsedSettings = JSON.parse(settings);
                }
                catch (_c) {
                    parsedSettings = {};
                }
            }
            else if (typeof settings === "object" && settings !== null) {
                parsedSettings = settings;
            }
            /* `settings.role.label` used to be copied straight into users.role -
               the free-text column every server check compares against - so a
               body of {settings:{role:{label:"ADMIN"}}} made anyone the owner. It is
               no longer read for the role at all. The role comes from role_uuid /
               custom_role_uuid, resolved to a system key, and only after the rules
               in helpers/roleGuard.ts allow it. */
            const getUser = yield User_1.default.findOne({
                where: {
                    uuid: uuid,
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                },
            });
            if (!getUser) {
                return _super.sendError.call(this, res, "User not found");
            }
            /* MCM_ADMIN_SCOPE_HARDENING_V1: privileged settings keys (admin scope, role label,
               identity bindings) come only from the stored record. */
            if (settings && parsedSettings && typeof parsedSettings === "object") {
                parsedSettings = (0, settingsPrivilege695_1.keepStoredPrivileged)(getUser.settings, parsedSettings);
                obj["settings"] = typeof settings === "string" ? JSON.stringify(parsedSettings) : parsedSettings;
            }
            const callerIdentity = yield RoleResolverService_1.default.resolveCaller(userData);
            const targetIdentity = yield RoleResolverService_1.default.resolveIdentity(getUser, userData.company_uuid);
            const editDecision = (0, roleGuard_1.decidePersonEdit)({ caller: callerIdentity, target: targetIdentity });
            if (!editDecision.ok) {
                return _super.sendError.call(this, res, editDecision.message, null, editDecision.status);
            }
            const requestedRole = yield RoleResolverService_1.default.resolveRequestedRole({ custom_role_uuid, role_uuid }, userData.company_uuid);
            if (!requestedRole.ok) {
                return _super.sendError.call(this, res, requestedRole.message);
            }
            let applyRole = false;
            if (requestedRole.role) {
                const roleDecision = (0, roleGuard_1.decideRoleChange)({
                    caller: callerIdentity,
                    target: targetIdentity,
                    requested: requestedRole.role,
                });
                if (!roleDecision.ok) {
                    return _super.sendError.call(this, res, roleDecision.message, null, roleDecision.status);
                }
                /* apply=false: a self-edit repeating the current role. Everything
                   else in the body saves; the role fields are dropped. */
                applyRole = roleDecision.apply;
            }
            if (applyRole && requestedRole.role) {
                /* The SYSTEM key goes in users.role; the custom role's own name only
                   ever goes in settings.role.label, which is display. */
                obj["role"] = requestedRole.role.systemRole;
                role_uuid = (_a = requestedRole.role.roleUuid) !== null && _a !== void 0 ? _a : null;
                custom_role_uuid = (_b = requestedRole.role.customRoleUuid) !== null && _b !== void 0 ? _b : null;
                /* Only when the body carried settings: never replace a person's whole
                   settings blob with just a role. */
                if (settings && parsedSettings && typeof parsedSettings === "object") {
                    parsedSettings.role = {
                        label: requestedRole.role.label,
                        value: custom_role_uuid !== null && custom_role_uuid !== void 0 ? custom_role_uuid : role_uuid,
                    };
                    obj["settings"] = typeof settings === "string" ? JSON.stringify(parsedSettings) : parsedSettings;
                }
            }
            else {
                role_uuid = null;
                custom_role_uuid = null;
            }
            let userRequestObj = Object.assign(Object.assign({}, obj), { notification_settings: getUser === null || getUser === void 0 ? void 0 : getUser.notification_settings });
            if (applyRole && (role_uuid || custom_role_uuid)) {
                userRequestObj.role_uuid = role_uuid;
                userRequestObj.custom_role_uuid = custom_role_uuid;
                /* socket hit on  main function */
                // if (custom_role_uuid !== getUser?.custom_role_uuid || role_uuid !== getUser?.role_uuid) {
                //     try {
                //         const socketApiResponse = await SocketApiService.callSocketApi(
                //             "role-changed", // Socket API endpoint
                //             "POST", // HTTP method
                //             [
                //                 {
                //                     user_uuid: getUser?.uuid,
                //                     extension: getUser?.extension,
                //                 },
                //             ],
                //         );
                //     } catch (error) {
                //         console.error("🚀 ~ UserController ~ update ~ error socketApiResponse:", error)
                //     }
                // }
            }
            yield User_1.default.update(userRequestObj, {
                where: {
                    uuid,
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                },
            });
            yield CommonHelper_1.default.profileAndRoleUpdates(req, uuid);
            return _super.sendSuccess.call(this, res, "User details updated successfully");
        });
    }
    upateNotificationSettings(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.auth;
            const { error, value } = UserValidator_1.velidateNotificationSettings.validate(req.body);
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message, 422);
            }
            const { forgot_password, missed, sms, voicemail } = value;
            const settings = Object.assign(Object.assign(Object.assign(Object.assign({}, (forgot_password && {
                forgot_password,
            })), (missed && {
                missed,
            })), (sms && {
                sms,
            })), (voicemail && {
                voicemail,
            }));
            yield User_1.default.update({
                notification_settings: settings,
            }, {
                where: {
                    uuid,
                },
            });
            return _super.sendSuccess.call(this, res, "Notification settings updated successfully ");
        });
    }
    rates(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { plan_uuid } = req.auth;
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "ASC", type = "outbound", destination, } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : "25") || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const model = yield Plan_1.default.findOne({
                where: {
                    uuid: plan_uuid,
                },
                attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
            });
            if (model) {
                const ratecardInfo = yield RateCard_1.default.findOne({
                    where: {
                        uuid: (type === null || type === void 0 ? void 0 : type.startsWith("out"))
                            ? ((_a = model.outbound_ratecard_uuid) !== null && _a !== void 0 ? _a : undefined)
                            : ((_b = model.inbound_ratecard_uuid) !== null && _b !== void 0 ? _b : undefined),
                    },
                });
                if (ratecardInfo) {
                    const queryOptions = {
                        where: {
                            ratecard_uuid: type.startsWith("out")
                                ? model.outbound_ratecard_uuid
                                : model.inbound_ratecard_uuid,
                            status: "A",
                        },
                        limit,
                        offset,
                        order: sort_col ? [[sort_col, sort_dir]] : [],
                        attributes: [
                            "dialprefix",
                            "destination",
                            "rate",
                            // "standard",
                            "billingblock",
                            "progressiveblock",
                            "description",
                            [
                                sequelize_1.Sequelize.literal(`'${ratecardInfo.service}'`),
                                "service",
                            ],
                            [sequelize_1.Sequelize.literal(`'${ratecardInfo.type}'`), "type"],
                        ],
                    };
                    if (search) {
                        const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(search);
                        if (prefixValueArr.length > 0) {
                            queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { [sequelize_1.Op.or]: [
                                    {
                                        dialprefix: {
                                            [sequelize_1.Op.in]: prefixValueArr,
                                        },
                                    },
                                ] });
                        }
                    }
                    if (destination) {
                        queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { destination: destination });
                    }
                    // Execute query
                    const response = yield CallRate_1.default.findAndCountAll(queryOptions);
                    let responseObj = {
                        page: page,
                        limit: limit,
                        total: response.count,
                        call_rates: response.rows,
                        sms_rates: response.rows,
                    };
                    return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, responseObj, 200);
                }
                return _super.sendSuccess.call(this, res, "No ratecard found.", []);
            }
            return _super.sendSuccess.call(this, res, "No plan found.", []);
        });
    }
    // public async ratesV2Old(req: IRequest, res: Response) {
    //     const { plan_uuid } = req.auth as IAuth;
    //     const { filter, call_rate_type }: any = req.body as Record<string, string | undefined>;
    //     const type = call_rate_type ?? "outbound";
    //     const model = await Plan.findOne({
    //         where: {
    //             uuid: plan_uuid
    //         },
    //         attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
    //     });
    //     if (model) {
    //         const rateCardInfo = await RateCard.findOne({
    //             where: {
    //                 uuid: type?.startsWith("out") ? model.outbound_ratecard_uuid ?? undefined : model.inbound_ratecard_uuid ?? undefined,
    //             },
    //         });
    //         if (rateCardInfo) {
    //             const queryOptions: any = {
    //                 where: {
    //                     ratecard_uuid: type.startsWith("out") ?
    //                         model.outbound_ratecard_uuid : model.inbound_ratecard_uuid,
    //                     status: "A",
    //                 }
    //             } as IQuery;
    //             if (filter?.key === 'DIALPREFIX') {
    //                 const prefixValueArr = await CommonHelper.advanceNumberFilter(filter?.value)
    //                 if (prefixValueArr.length > 0) {
    //                     queryOptions.where = {
    //                         ...queryOptions.where,
    //                         [Op.or]: [{
    //                             "dialprefix": {
    //                                 [Op.in]: prefixValueArr
    //                             }
    //                         }]
    //                     }
    //                 }
    //             }
    //             if (filter?.key === 'COUNTRY') {
    //                 queryOptions.where = {
    //                     ...queryOptions.where,
    //                     destination: filter?.value
    //                 }
    //             }
    //             const callRate = await CallRate.findAll({
    //                 where: {
    //                     ...queryOptions.where,
    //                     type: {
    //                         [Op.in]: ["Landline", "Mobile"]
    //                     }
    //                 },
    //                 attributes: [
    //                     "dialprefix",
    //                     "destination",
    //                     "rate",
    //                     "type",
    //                     "alpha2code",
    //                     "billingblock",
    //                     "progressiveblock",
    //                     "description",
    //                 ],
    //                 limit: 2
    //             });
    //             const smsRate = await SmsRate.findAll({
    //                 where: {
    //                     ...queryOptions.where
    //                 },
    //                 attributes: [
    //                     "dialprefix",
    //                     "destination",
    //                     "rate",
    //                     "type",
    //                     "alpha2code",
    //                     "billingblock",
    //                     "progressiveblock",
    //                     "description",
    //                 ],
    //                 limit: 2
    //             });
    //             // Execute query
    //             const rateList = await CallRate.findOne(queryOptions);
    //             if (rateList) {
    //                 // const getCountryInfo = await Country.findOne({ where: { countryname: rateList?.destination } });
    //                 let responseObj: any = {
    //                     country: {
    //                         name: rateList?.destination,
    //                         iso: rateList?.alpha2code
    //                     },
    //                     call_rates: [...callRate],
    //                     sms_rates: [...smsRate],
    //                 }
    //                 return sendSuccess(
    //                     res,
    //                     API_RESPONSE.SUCCESS,
    //                     responseObj,
    //                     200
    //                 );
    //             } else {
    //                 return super.sendSuccess(res, "Rate not found.", []);
    //             }
    //         }
    //         return super.sendSuccess(res, "No ratecard found.", []);
    //     }
    //     return super.sendSuccess(res, "No plan found.", []);
    // }
    ratesV2(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { plan_uuid } = req.auth;
            const { filter } = req.body;
            const model = yield Plan_1.default.findOne({
                where: { uuid: plan_uuid },
                attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
            });
            if (!model) {
                return _super.sendSuccess.call(this, res, "No plan found.", []);
            }
            let baseFilter = {
                status: "A",
            };
            // FILTER LOGIC
            if ((filter === null || filter === void 0 ? void 0 : filter.key) === "DIALPREFIX") {
                const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(filter === null || filter === void 0 ? void 0 : filter.value);
                if (prefixValueArr.length > 0) {
                    baseFilter = Object.assign(Object.assign({}, baseFilter), { dialprefix: {
                            [sequelize_1.Op.in]: prefixValueArr,
                        } });
                }
            }
            if ((filter === null || filter === void 0 ? void 0 : filter.key) === "COUNTRY") {
                baseFilter = Object.assign(Object.assign({}, baseFilter), { destination: filter === null || filter === void 0 ? void 0 : filter.value });
            }
            const attributes = [
                "dialprefix",
                "destination",
                "rate",
                "type",
                "alpha2code",
                "billingblock",
                "progressiveblock",
                "description",
            ];
            const [outbound_call_rates, inbound_call_rates, sms_rates] = yield Promise.all([
                CallRate_1.default.findAll({
                    where: Object.assign(Object.assign({}, baseFilter), { ratecard_uuid: model.outbound_ratecard_uuid, 
                        // type: { [Op.in]: ["Landline", "Mobile"] },
                        type: "Mobile" }),
                    attributes,
                    limit: 1,
                }),
                CallRate_1.default.findAll({
                    where: Object.assign(Object.assign({}, baseFilter), { ratecard_uuid: model.inbound_ratecard_uuid, 
                        // type: { [Op.in]: ["Landline", "Mobile"] }
                        type: "Mobile" }),
                    attributes,
                    limit: 1,
                }),
                SmsRate_1.default.findAll({
                    where: Object.assign(Object.assign({}, baseFilter), { ratecard_uuid: model.outbound_ratecard_uuid }),
                    attributes,
                    limit: 1,
                }),
            ]);
            const country = outbound_call_rates[0] || inbound_call_rates[0] || sms_rates[0];
            const responseObj = {
                country: {
                    name: country === null || country === void 0 ? void 0 : country.destination,
                    iso: country === null || country === void 0 ? void 0 : country.alpha2code,
                },
                outbound_call_rates,
                inbound_call_rates,
                sms_rates,
            };
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, responseObj, 200);
        });
    }
    rateDetail(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { dialprefix = null } = req.body;
                const queryOptions = {
                    attributes: [
                        "dialprefix",
                        "destination",
                        "rate",
                        // "standard",
                        "billingblock",
                        "progressiveblock",
                        "description",
                    ],
                    where: {},
                };
                if (dialprefix) {
                    const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(dialprefix);
                    if (prefixValueArr.length > 0) {
                        queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { dialprefix: {
                                [sequelize_1.Op.in]: prefixValueArr,
                            } });
                    }
                }
                // Execute query
                const response = yield CallRate_1.default.findOne(queryOptions);
                if (response) {
                    return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, response, 200);
                }
                else {
                    return _super.sendSuccess.call(this, res, "Call rate not found.", []);
                }
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    getCountryRateList(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { page = 1, limit = 25 } = request.body;
                const { count, rows } = yield Country_1.default.findAndCountAll({
                    attributes: ["alpha2code", "countryprefix", "countryname"],
                    limit,
                    offset: (page - 1) * limit,
                    distinct: true,
                });
                const totalPages = Math.ceil(count / limit);
                let responseObj = {
                    limit,
                    currentPage: page,
                    totalItems: count,
                    totalPages,
                    rows,
                };
                return _super.sendSuccess.call(this, response, "success.", responseObj);
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    tempUser(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            //const { uuid } = req.params;
            const uuid = (0, request_1.getString)(req.params.uuid);
            /**
             * @FILE TempUsers data
             * @returns {Object}
             */
            const rawData = fs_1.default.readFileSync(`documents/temp_users.json`, "utf-8");
            const jsonData = JSON.parse(rawData);
            let response = {};
            let plan_uuid = null;
            /**
             * @filter uuid to find out the requested data
             */
            Object.values(jsonData).forEach((value) => {
                var _a;
                if (value.uuid === uuid) {
                    response = value;
                    plan_uuid = (_a = value === null || value === void 0 ? void 0 : value.plan_uuid) !== null && _a !== void 0 ? _a : null;
                }
            });
            if (plan_uuid) {
                const planData = fs_1.default.readFileSync(`documents/plans.json`, "utf-8");
                const jsonPlanData = JSON.parse(planData);
                Object.values(jsonPlanData).forEach((value) => {
                    if (value.uuid === plan_uuid) {
                        response["planInfo"] = value;
                    }
                });
                return _super.sendSuccess.call(this, res, "Success", response);
            }
            return _super.sendError.call(this, res, "Plan not found");
        });
    }
    static getSendVoicemailData(request) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const validExtensions = ["voicemailgroup", "voicemail"];
                if (!validExtensions.includes(request === null || request === void 0 ? void 0 : request.type)) {
                    throw new Error(`Invalid Type`);
                }
                const extensions = request === null || request === void 0 ? void 0 : request.value.split(",").map((item) => item.trim()).filter((item) => item.length > 0);
                const users = yield User_1.default.findAll({
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "caller_id",
                        "extension",
                        "role",
                        "role_uuid",
                        "profile",
                        "notification_settings",
                        "status",
                        "socket_status",
                        "holiday_start_date",
                        "holiday_end_date",
                        "created_at",
                    ],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            required: false,
                            attributes: [
                                "uuid",
                                "company_uuid",
                                "user_uuid",
                                "extension",
                                "device_id",
                                "device_token",
                                "device_type",
                                "device_token_voip",
                                "created_at",
                            ],
                        },
                    ],
                    where: {
                        extension: {
                            [sequelize_1.Op.in]: extensions,
                        },
                        company_uuid: request === null || request === void 0 ? void 0 : request.accountcode,
                    },
                });
                if (users) {
                    for (let user of users) {
                        user.dataValues.name = `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`;
                        user.dataValues.db_name = request === null || request === void 0 ? void 0 : request.dbName;
                        user.dataValues.domain = request === null || request === void 0 ? void 0 : request.domain;
                        user.dataValues.settings = user === null || user === void 0 ? void 0 : user.notification_settings;
                    }
                }
                return users;
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    static getMissedCallNotificationData(request) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const validExtensions = ["missedcall"];
                if (!validExtensions.includes(request === null || request === void 0 ? void 0 : request.type)) {
                    throw new Error(`Invalid Type`);
                }
                const extensions = request === null || request === void 0 ? void 0 : request.value.split(",").map((item) => item.trim()).filter((item) => item.length > 0);
                const users = yield User_1.default.findAll({
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "caller_id",
                        "extension",
                        "role",
                        "role_uuid",
                        "profile",
                        "notification_settings",
                        "status",
                        "socket_status",
                        "holiday_start_date",
                        "holiday_end_date",
                        "created_at",
                    ],
                    include: [
                        {
                            model: DeviceSecurityModel_1.default,
                            as: "devices",
                            required: false,
                            attributes: [
                                "uuid",
                                "company_uuid",
                                "user_uuid",
                                "extension",
                                "device_id",
                                "device_token",
                                "device_type",
                                "device_token_voip",
                                "created_at",
                            ],
                        },
                        {
                            model: Company_1.default,
                            as: "company",
                            required: false,
                            attributes: ["uuid", "website_uuid"],
                            include: [
                                {
                                    model: Organisation_1.default,
                                    as: "websiteSettings",
                                    required: false,
                                    attributes: [
                                        "uuid",
                                        "username",
                                        "password",
                                        "sender_email",
                                        "no_reply_email",
                                        "large_logo",
                                        "copyrights",
                                        "address",
                                        "regards",
                                    ],
                                },
                            ],
                        },
                    ],
                    where: {
                        extension: {
                            [sequelize_1.Op.in]: extensions,
                        },
                        company_uuid: request === null || request === void 0 ? void 0 : request.accountcode,
                    },
                });
                if (users) {
                    for (let user of users) {
                        user.dataValues.name = `${user === null || user === void 0 ? void 0 : user.first_name} ${user === null || user === void 0 ? void 0 : user.last_name}`;
                        user.dataValues.db_name = request === null || request === void 0 ? void 0 : request.dbName;
                        user.dataValues.domain = request === null || request === void 0 ? void 0 : request.domain;
                        user.dataValues.settings = user === null || user === void 0 ? void 0 : user.notification_settings;
                    }
                }
                return users;
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    validateUser(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { type, value } = req.body;
            const typeFieldMap = {
                email: "email",
                phone: "phone",
                extension: "extension",
            };
            if (typeFieldMap[type]) {
                const whereClause = {
                    [typeFieldMap[type]]: value,
                    /* Always the caller's own company. Without this the endpoint
                       told any signed-in person whether an e-mail or phone existed
                       on ANY tenant. The Add-person form is the only caller; signup
                       does not use this route. */
                    company_uuid: (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid,
                };
                if (type === "phone") {
                    whereClause.phone = CommonHelper_1.default.sanitizePhoneNumber(String(value !== null && value !== void 0 ? value : ""));
                }
                if (type === "email") {
                    /* People removed more than 72 hours ago no longer hold their address. */
                    yield DeletedUserService_1.default.purgeExpired(String((_c = (_b = req.auth) === null || _b === void 0 ? void 0 : _b.company_uuid) !== null && _c !== void 0 ? _c : ""));
                }
                const existingUser = yield User_1.default.findOne({
                    where: whereClause,
                });
                if (existingUser) {
                    const errorMessage = type === "email"
                        ? "Email already exists!"
                        : type === "phone"
                            ? "Phone number already exists!"
                            : "Extension already exists!";
                    return _super.sendError.call(this, res, errorMessage);
                }
            }
            return _super.sendSuccess.call(this, res, "User validated successfully", {
                type,
            });
        });
    }
    updateAutoRecharge(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.auth;
            const auto_recharge_setting = req.body;
            yield User_1.default.update({
                auto_recharge_setting: auto_recharge_setting,
            }, {
                where: {
                    uuid,
                },
            });
            return _super.sendSuccess.call(this, res, "Auto recharge settings updated successfully ");
        });
    }
    updateLowBalanceSettings(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.auth;
            const low_balance_settings = Object.assign(Object.assign({}, req.body), { email_send: true });
            yield User_1.default.update({
                low_balance_settings: low_balance_settings,
            }, {
                where: {
                    uuid,
                },
            });
            return _super.sendSuccess.call(this, res, "Low balance settings updated successfully");
        });
    }
    assignBulkRoleToUser(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const userData = req.auth;
            const { role_uuid, users } = req === null || req === void 0 ? void 0 : req.body;
            const userUuids = Array.isArray(users)
                ? Array.from(new Set(users
                    .filter((u) => typeof u === "string" && u.trim())
                    .map((u) => u.trim())))
                : [];
            if (!userUuids.length) {
                return _super.sendError.call(this, res, "Users not found");
            }
            /* role_uuid may be a system role or (older screens) a custom role's id.
               Either way what is written to users.role is the SYSTEM key; the
               custom role's own name is display only (settings.role.label). */
            const requestedRole = yield RoleResolverService_1.default.resolveRequestedRole({ role_uuid }, userData === null || userData === void 0 ? void 0 : userData.company_uuid);
            if (!requestedRole.ok) {
                return _super.sendError.call(this, res, requestedRole.message);
            }
            if (!requestedRole.role) {
                return _super.sendError.call(this, res, "Role does not exist");
            }
            const roleLabel = requestedRole.role.label;
            const systemRoleKey = requestedRole.role.systemRole;
            /* The resolver always returns the parent system role's uuid on an ok result. */
            const systemRoleUuid = requestedRole.role.roleUuid;
            const customRoleUuid = (_a = requestedRole.role.customRoleUuid) !== null && _a !== void 0 ? _a : null;
            const roleValue = customRoleUuid !== null && customRoleUuid !== void 0 ? customRoleUuid : systemRoleUuid;
            const userRecords = yield User_1.default.findAll({
                where: {
                    uuid: { [sequelize_1.Op.in]: userUuids },
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                },
                /* status: a PENDING (invited, not accepted) person is refused a role. */
                attributes: ["uuid", "settings", "role", "role_uuid", "custom_role_uuid", "status"],
                raw: true,
            });
            if (!userRecords.length) {
                return _super.sendError.call(this, res, "Users not found");
            }
            /* Every target is checked before anything is written, so a refused
               request changes nobody. The rules: helpers/roleGuard.ts. */
            const callerIdentity = yield RoleResolverService_1.default.resolveCaller(userData);
            const targets = [];
            for (const user of userRecords) {
                const targetIdentity = yield RoleResolverService_1.default.resolveIdentity(user, userData.company_uuid);
                const decision = (0, roleGuard_1.decideRoleChange)({ caller: callerIdentity, target: targetIdentity, requested: requestedRole.role });
                if (!decision.ok) {
                    return _super.sendError.call(this, res, decision.message, { user_uuid: user.uuid }, decision.status);
                }
                /* A self-assignment of the role already held is a no-op, not an error. */
                if (decision.apply)
                    targets.push(user);
            }
            for (const user of targets) {
                let parsedSettings = {};
                const rawSettings = user === null || user === void 0 ? void 0 : user.settings;
                if (typeof rawSettings === "string" && (0, utils_1.isValidJson)(rawSettings)) {
                    parsedSettings = JSON.parse(rawSettings);
                }
                else if (typeof rawSettings === "object" &&
                    rawSettings !== null) {
                    parsedSettings = rawSettings;
                }
                if (!parsedSettings || typeof parsedSettings !== "object") {
                    parsedSettings = {};
                }
                parsedSettings.role = {
                    label: roleLabel,
                    value: roleValue,
                };
                yield User_1.default.update({
                    role: systemRoleKey,
                    role_uuid: systemRoleUuid,
                    custom_role_uuid: customRoleUuid,
                    settings: parsedSettings,
                }, {
                    where: {
                        uuid: user.uuid,
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    },
                });
                yield CommonHelper_1.default.profileAndRoleUpdates(req, user.uuid);
            }
            return _super.sendSuccess.call(this, res, "Role assigned successfully");
        });
    }
    updateUserStatus(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request;
                const user = req === null || req === void 0 ? void 0 : req.auth;
                const requestData = req.body;
                const { socket_status } = requestData;
                const { error } = AuthValidator_1.userStatus.validate(requestData);
                if (error) {
                    return _super.sendError.call(this, response, error.details[0].message);
                }
                const checkUserExist = yield User_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                if (!checkUserExist) {
                    return _super.sendError.call(this, response, "User does not exist");
                }
                let updated_call_forwarding = checkUserExist === null || checkUserExist === void 0 ? void 0 : checkUserExist.call_forwarding;
                updated_call_forwarding.status = socket_status;
                /* Presence drives queue availability, and it has to work in BOTH
                   directions.
                   *
                   * Going offline set every one of this person's queue rows to
                   * "On Break". Coming back online did nothing at all - there was
                   * no else branch - so once somebody had been away even once,
                   * they stayed On Break in every queue for ever and were never
                   * offered another call. Creating a new queue did not help: the
                   * new row inherits the same unavailable status and nothing
                   * clears it either.
                   *
                   * That is why a brand new queue would never connect a call: not
                   * the strategy, not the routing, just three agents none of whom
                   * the queue was allowed to ring.
                   *
                   * The restore is deliberately narrow. It only lifts a person out
                   * of the two states the system itself puts them in - "On Break"
                   * (set above when they went away) and "Logged Out" (set on
                   * sign-out). Anything else a person or an admin chose is left
                   * exactly as it is. */
                const normalizedUserUuid = String(((_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
                if (normalizedUserUuid) {
                    const escapedUserUuid = normalizedUserUuid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                    const agentMatch = {
                        $or: [
                            { "user_detail.user_uuid": normalizedUserUuid },
                            {
                                user_detail: {
                                    $type: "string",
                                    $regex: escapedUserUuid,
                                },
                            },
                        ],
                    };
                    const mcmDutyDone = yield require("../services/McmDutyAutoV1").presence(normalizedUserUuid, socket_status); /*MCM_GATEWAY_DUTY_AGENTS_V1 MCM_DUTY_STATE_V1 (Analytics fix P6): the presence menu moves only rows that are on duty (or that it moved itself),
                       never a real break or an ended shift, and writes a history row */
                    if (mcmDutyDone) { /*MCM_GATEWAY_DUTY_AGENTS_V1: done by the duty rule */ }
                    else if (socket_status !== "online") {
                        // Setting call queue status on Break
                        yield QueueAgentModel_1.default.updateMany(agentMatch, {
                            $set: {
                                status: "On Break",
                                state: "Idle",
                            },
                        });
                    }
                    else {
                        yield QueueAgentModel_1.default.updateMany(Object.assign(Object.assign({}, agentMatch), { status: {
                                $in: [
                                    "On Break",
                                    "On break",
                                    "on break",
                                    "Logged Out",
                                    "Logged out",
                                    "logged out",
                                ],
                            } }), {
                            $set: {
                                status: "Available",
                                state: "Waiting",
                            },
                        });
                    }
                }
                yield User_1.default.update({
                    socket_status: socket_status,
                    call_forwarding: updated_call_forwarding,
                }, {
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "User status updated successfully");
            }
            catch (error) {
                if (!(error === null || error === void 0 ? void 0 : error.HttpStatusCode)) {
                    return _super.sendError.call(this, response, error.message);
                }
                else {
                    return _super.sendError.call(this, response, "Unexpected error occurred");
                }
            }
        });
    }
    updateCallerId(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request;
                const user = req === null || req === void 0 ? void 0 : req.auth;
                const { caller_id } = req.body;
                let sanitizeNumber = CommonHelper_1.default.sanitizePhoneNumber(caller_id, false);
                const getUser = yield User_1.default.findOne({
                    where: {
                        uuid: user === null || user === void 0 ? void 0 : user.uuid,
                    },
                    attributes: ["uuid", "call_forwarding"],
                });
                let updated_call_forwarding = getUser === null || getUser === void 0 ? void 0 : getUser.call_forwarding;
                updated_call_forwarding.outgoing_calls.default_caller_id =
                    sanitizeNumber;
                yield User_1.default.update({
                    caller_id: sanitizeNumber,
                    call_forwarding: updated_call_forwarding,
                }, {
                    where: {
                        uuid: getUser.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "Caller ID updated successfully");
            }
            catch (error) {
                if (!(error === null || error === void 0 ? void 0 : error.HttpStatusCode)) {
                    return _super.sendError.call(this, response, error.message);
                }
                else {
                    return _super.sendError.call(this, response, "Unexpected error occurred");
                }
            }
        });
    }
    static getContactActivityUserData(request) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const validExtensions = [
                    "EXTENSION",
                    "VOICEMAIL",
                    "VIOCEMAILGROUP",
                    "DEPARTMENT",
                    "GROUP",
                    "IVR",
                    "MESSAGE",
                    "CAMPAIGN",
                    "PHONE",
                    "QUEUE",
                    "AI",
                ];
                if (!validExtensions.includes(request === null || request === void 0 ? void 0 : request.type)) {
                    throw new Error(`Invalid Type:- ${request === null || request === void 0 ? void 0 : request.type}`);
                }
                // const chkUser = await User.findOne({
                //   where: {
                //     company_uuid: request?.accountcode,
                //     domain: request?.domain
                //   }
                // });
                // const mainUserAndMembersRoleAr = [2, 3, 5];
                // const roleId = (!mainUserAndMembersRoleAr.includes(chkUser?.role_id)) ? 4 : 2;
                const users = yield User_1.default.findOne({
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "caller_id",
                        "extension",
                        "role",
                        "role_uuid",
                        "profile",
                        "settings",
                        "status",
                        "socket_status",
                        "holiday_start_date",
                        "holiday_end_date",
                    ],
                    where: {
                        company_uuid: request === null || request === void 0 ? void 0 : request.accountcode,
                        role: "ADMIN",
                    },
                });
                return users;
            }
            catch (error) {
                throw new Error(`${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    forwardedAssignments(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const { db_name } = req.auth;
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "department/listing", // Tenant API endpoint
                "POST", {}, req === null || req === void 0 ? void 0 : req.auth);
                const queue = yield QueueModel_1.default.find({
                    user_uuid: (_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.uuid,
                    company_uuid: (_b = req === null || req === void 0 ? void 0 : req.auth) === null || _b === void 0 ? void 0 : _b.company_uuid,
                }).lean();
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("user-campaign-list", "POST", {}, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                let response = {
                    success: true,
                    data: {
                        message: "Assignments retrieved successfully",
                        result: {
                            department: (_e = (_d = (_c = tenantApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.rows,
                            callQueue: queue,
                            campaign: (_g = (_f = campaignApiResponse === null || campaignApiResponse === void 0 ? void 0 : campaignApiResponse.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result,
                        },
                    },
                };
                // Handle the response (pass it back to client)
                return res.status(200).json(response);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service,
                    });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({
                        message: "Something went wrong",
                    });
                }
            }
        });
    }
    buyCompanyLicense(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, company_uuid, first_name, plan_uuid } = req.auth;
            const { licenses, payment } = req.body;
            // licenses multiplies the amount charged, so it has to be a whole
            // number greater than zero before it is used in any arithmetic.
            const licenseCount = Number(licenses);
            if (!Number.isInteger(licenseCount) || licenseCount < 1) {
                return _super.sendError.call(this, res, "Invalid number of licenses!");
            }
            let payment_method;
            try {
                const getCompanyDetail = yield Company_1.default.findOne({
                    where: {
                        uuid: company_uuid,
                    },
                });
                if (!getCompanyDetail) {
                    return _super.sendError.call(this, res, "Invalid company uuid!");
                }
                let customer_id = getCompanyDetail.stripe_token;
                if ((payment === null || payment === void 0 ? void 0 : payment.type) == "saved-card") {
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* A saved card is the caller's company's, or it is not
                       there. It was found by its uuid alone. */
                    const cardDetail = yield Card_1.default.findOne({
                        where: {
                            uuid: require("../helpers/exposureStore").plainId(payment === null || payment === void 0 ? void 0 : payment.card_id),
                            company_uuid: require("../helpers/exposureStore").callerCompany(req),
                        },
                    });
                    if (!cardDetail) {
                        return _super.sendError.call(this, res, "Invalid card!");
                    }
                    payment_method = cardDetail.payment_method_id;
                }
                else {
                    payment_method = payment === null || payment === void 0 ? void 0 : payment.payment_method_id;
                    /*MCM_PAYMENT_CUSTOMER_V1*/
                    /* saveCard creates the company's Stripe customer when there
                       is none and returns it; customer_id was read before that. */
                    const savedCard = yield CommonHelper_1.default.saveCard({
                        company_uuid,
                        uuid,
                    }, payment.payment_method_id, true);
                    if (!(savedCard === null || savedCard === void 0 ? void 0 : savedCard.success)) {
                        return _super.sendError.call(this, res, (savedCard === null || savedCard === void 0 ? void 0 : savedCard.message) || "The card could not be saved.");
                    }
                    customer_id = savedCard.customer_id || customer_id;
                }
                let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_expiration_date, getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_duration);
                let cost = typeof (getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail) === "string"
                    ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                    : getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail;
                let plan_cost = yield CommonHelper_1.default.getPlanCost(cost);
                // Calculate Prorated cost
                const payableCost = yield CommonHelper_1.default.calculateDeductCost(plan_cost, planDays, remainingDays);
                // Calculate and add tax
                let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(payment.tax_calculation_id, payableCost, licenses, company_uuid);
                // Charge the figure this server worked out from the company's own
                // stored plan. It used to charge payment.charge_amount, which comes
                // from the request body, so a customer could set their own price.
                // addMember already does it this way.
                //
                // getCalculatedTaxDetail returns {} when no tax calculation was
                // supplied, and that id also comes from the request - so fall back
                // to the untaxed server figure rather than charging NaN.
                const serverCost = Number.isFinite(Number(total_cost))
                    ? Number(total_cost)
                    : Number(payableCost) * licenseCount;
                if (!Number.isFinite(serverCost) || serverCost <= 0) {
                    return _super.sendError.call(this, res, "Unable to calculate the amount due for this purchase!");
                }
                const chargeAmountInCents = Math.round(serverCost * 100);
                let paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(chargeAmountInCents, "usd", customer_id, payment_method, {
                    user_id: uuid,
                    company_id: company_uuid,
                    plan_uuid: plan_uuid,
                    purpose: "buy_license",
                    actual_cost: payableCost,
                    totalAmount: total_cost,
                    tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                    tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                    tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    licenses: licenses,
                    plan_cost_obj: JSON.stringify(cost),
                    triggered_by: "buy_license",
                    notification_message: `Hi ${first_name}, your order for ${licenses} license${licenses > 1 ? "s" : ""} has been completed successfully.`,
                }, company_uuid);
                let responsePayload = {};
                let responseMessage = "";
                if (paymentRequest.success) {
                    let paymentResponse = paymentRequest.data;
                    if (paymentResponse.status === "requires_action") {
                        responsePayload.requires_action = true;
                        responsePayload.payment_intent =
                            paymentResponse.client_secret;
                        responsePayload.payment_verified = false;
                        responseMessage =
                            "Payment initiated. Please complete authentication to proceed.";
                    }
                    else if (paymentResponse.status === "succeeded") {
                        responsePayload.requires_action = false;
                        responsePayload.payment_intent =
                            paymentResponse.client_secret;
                        responsePayload.payment_verified = true;
                        responseMessage = "Payment completed successfully";
                    }
                }
                else if (paymentRequest.success == false) {
                    return _super.sendError.call(this, res, String(paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message));
                }
                return _super.sendSuccess.call(this, res, responseMessage, responsePayload);
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        });
    }
    getDeviceSecurities(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, company_uuid, role } = req.auth;
            try {
                const { search = null, filter = [] } = req.body;
                let whereCond = {
                    company_uuid,
                };
                if (search) {
                    whereCond[sequelize_1.Op.or] = [
                        {
                            extension: {
                                [sequelize_1.Op.like]: `${search}%`,
                            },
                        },
                        {
                            ip_address: {
                                [sequelize_1.Op.like]: `${search}%`,
                            },
                        },
                        {
                            user_agent: {
                                [sequelize_1.Op.like]: `${search}%`,
                            },
                        },
                        {
                            "$user_detail.email$": {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                        {
                            "$user_detail.first_name$": {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                        {
                            "$user_detail.last_name$": {
                                [sequelize_1.Op.like]: `%${search}%`,
                            },
                        },
                        (0, sequelize_1.where)((0, sequelize_1.fn)("CONCAT", (0, sequelize_1.col)("user_detail.first_name"), " ", (0, sequelize_1.col)("user_detail.last_name")), {
                            [sequelize_1.Op.like]: `%${search}%`,
                        }),
                    ];
                }
                /*MCM_NUMBERS_ROUND3_V1*/
                /* As the people list: a pair naming the company column made
                   this every company's signed-in devices. */
                if (Array.isArray(filter) && filter.length > 0) {
                    require("../helpers/exposure").listFilter(filter).forEach(({ key, value }) => {
                        whereCond[key] = { [sequelize_1.Op.like]: `%${value}%` };
                    });
                }
                if (role !== "ADMIN") {
                    whereCond.user_uuid = uuid;
                } //Showing own devices only for other roles
                const { rows, count } = yield DeviceSecurityModel_1.default.findAndCountAll({
                    where: whereCond,
                    attributes: [
                        "uuid",
                        "company_uuid",
                        "user_uuid",
                        "ip_address",
                        "user_agent",
                        "version",
                        "device_type",
                        "created_at",
                    ],
                    include: [
                        {
                            model: User_1.default,
                            as: "user_detail",
                            attributes: [
                                "uuid",
                                "first_name",
                                "last_name",
                                "email",
                                "extension",
                                "profile",
                            ],
                            required: false,
                        },
                    ],
                    order: [["created_at", "DESC"]],
                });
                if (count === 0) {
                    return _super.sendError.call(this, res, "Device securities not found");
                }
                return _super.sendSuccess.call(this, res, "Device securities retrieved successfully", rows);
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        });
    }
    companyLicenseList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid } = req.auth;
            const { page = 1, limit = 25 } = req.body;
            const offset = (page - 1) * limit;
            try {
                const { Op, literal } = require("sequelize");
                const model = yield CompanyLicense_1.default.findAndCountAll({
                    where: {
                        company_uuid,
                    },
                    include: [
                        {
                            model: User_1.default,
                            as: "user",
                            attributes: [
                                "uuid",
                                "role",
                                "extension",
                                "first_name",
                                "last_name",
                                "email",
                                "phone",
                                "profile",
                            ],
                            include: [
                                {
                                    model: Role_1.default,
                                    as: "role_data",
                                    required: false,
                                    attributes: ["name", "description"],
                                },
                                {
                                    model: CustomRole_1.default,
                                    as: "custom_role_data",
                                    required: false,
                                    attributes: [
                                        "name",
                                        "permission",
                                        "description",
                                    ],
                                },
                            ],
                        },
                    ],
                    limit,
                    offset,
                    order: [
                        [
                            database_1.sequelize.literal("CASE WHEN `user`.`uuid` IS NULL THEN 1 ELSE 0 END"),
                            "ASC",
                        ],
                        ["created_at", "DESC"],
                    ],
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, {
                    limit,
                    page,
                }));
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        });
    }
    // public async revokeCompanyLicense(req: IRequest, res: Response): Promise<object> {
    //   const { company_uuid } = req.auth as IAuth;
    //   const { uuid, revoke = true }: { uuid: string, revoke: boolean } = req.body
    //   try {
    //     const checkCompanyLicenseExist = await CompanyLicense.findOne({ where: { uuid } });
    //     if (!checkCompanyLicenseExist) {
    //       return super.sendError(res, "Company license not found");
    //     }
    //     await CompanyLicense.update(
    //       {
    //         is_license_revoked: revoke
    //       },
    //       {
    //         where: {
    //           uuid: uuid
    //         }
    //       }
    //     );
    //     return super.sendSuccess(
    //       res,
    //       API_RESPONSE.SUCCESS,
    //     );
    //   } catch (err) {
    //     console.error(err);
    //     return res.status(500).json({ message: "Something went wrong" });
    //   }
    // }
    revokeCompanyLicense(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { licenses, revoke = true, } = req.body;
            try {
                if (!Array.isArray(licenses) || licenses.length === 0) {
                    return _super.sendError.call(this, res, "Invalid license payload");
                }
                const license_uuids = licenses.map((l) => l.company_license_uuid);
                // Check if licenses exist
                const existing_licenses = yield CompanyLicense_1.default.findAll({
                    where: {
                        uuid: {
                            [sequelize_1.Op.in]: license_uuids,
                        },
                        company_uuid,
                    },
                });
                if (!existing_licenses || existing_licenses.length === 0) {
                    return _super.sendError.call(this, res, "Company license(s) not found");
                }
                // Update licenses one by one (needed for conditional user_uuid update)
                for (const license of licenses) {
                    const update_payload = {
                        is_license_revoked: revoke,
                    };
                    // Only update user_uuid if it is provided
                    if (license.user_uuid !== undefined) {
                        update_payload.user_uuid = license.user_uuid;
                    }
                    yield CompanyLicense_1.default.update(update_payload, {
                        where: {
                            uuid: license.company_license_uuid,
                            company_uuid,
                        },
                    });
                }
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        });
    }
    userCurrentPlanDetail(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid } = req.auth;
            try {
                const getCompanyDetail = yield Company_1.default.findOne({
                    where: {
                        uuid: company_uuid,
                    },
                    attributes: [
                        "plan_duration",
                        "licenses",
                        "purchase_plan_detail",
                        "is_trial",
                        "plan_status",
                        "call_duration_used",
                        "call_duration",
                        "credits",
                        "plan_expiration_date",
                        "plan_start_date",
                    ],
                });
                if (!getCompanyDetail) {
                    return _super.sendError.call(this, res, "Company not found");
                }
                let purchased_plan = typeof (getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail) === "string"
                    ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                    : getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail;
                // Plan details (in case of anything updated after purchase)
                const getPlans = yield Plan_1.default.findOne({
                    where: {
                        uuid: purchased_plan === null || purchased_plan === void 0 ? void 0 : purchased_plan.plan_uuid,
                    },
                    attributes: ["plan_name", "cost", "licenses"],
                });
                // company license details
                const getCompanyLicenses = yield CompanyLicense_1.default.findAll({
                    where: {
                        company_uuid: company_uuid,
                    },
                });
                let revoked_licenses = 0;
                let free_licenses = 0;
                let free_revoked_licenses = 0;
                let used_licenses = 0;
                for (let license of getCompanyLicenses) {
                    if ((license === null || license === void 0 ? void 0 : license.user_uuid) && !(license === null || license === void 0 ? void 0 : license.is_license_revoked))
                        used_licenses++;
                    if (license === null || license === void 0 ? void 0 : license.is_license_revoked)
                        revoked_licenses++;
                    if (!(license === null || license === void 0 ? void 0 : license.is_license_revoked) && !(license === null || license === void 0 ? void 0 : license.user_uuid))
                        free_licenses++;
                    if ((license === null || license === void 0 ? void 0 : license.is_license_revoked) && !(license === null || license === void 0 ? void 0 : license.user_uuid))
                        free_revoked_licenses++;
                }
                let payable_licenses = Number(Number(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.licenses) - Number(revoked_licenses));
                // Check plan requested
                let getNextBillingPlan = getPlans;
                const requestedPlan = yield RequestPlan_1.default.findOne({
                    where: {
                        company_uuid,
                    },
                });
                if (requestedPlan) {
                    getNextBillingPlan = yield Plan_1.default.findOne({
                        where: {
                            uuid: requestedPlan === null || requestedPlan === void 0 ? void 0 : requestedPlan.plan_uuid,
                        },
                        attributes: ["plan_name", "cost", "licenses"],
                    });
                }
                // Next billing details
                let next_billing_details = {};
                for (let plan_cost of getNextBillingPlan === null || getNextBillingPlan === void 0 ? void 0 : getNextBillingPlan.cost) {
                    if ((plan_cost === null || plan_cost === void 0 ? void 0 : plan_cost.type) === (purchased_plan === null || purchased_plan === void 0 ? void 0 : purchased_plan.type)) {
                        next_billing_details = plan_cost;
                    }
                }
                let plan_cost = Boolean(next_billing_details === null || next_billing_details === void 0 ? void 0 : next_billing_details.discount_enabled) === true
                    ? next_billing_details === null || next_billing_details === void 0 ? void 0 : next_billing_details.discount_price
                    : next_billing_details === null || next_billing_details === void 0 ? void 0 : next_billing_details.original_price;
                //Billing details
                const lastBilling = yield Billing_1.default.findOne({
                    where: {
                        company_uuid,
                        type: {
                            [sequelize_1.Op.in]: ["Plan Payment", "Trial Plan"],
                        },
                    },
                    order: [["created_at", "DESC"]],
                    raw: true,
                });
                /*MCM_NUMBERS_ROUND3_V1*/
                /* WHAT THE NEXT RENEWAL WILL CHARGE, worked out by the renewal
                   job's own rule (helpers/planWiringStore: nextBill - the job
                   calls the same function for the plan's price, and the
                   add-ons are priced and summed by what the renewal charges
                   them with). The figure below was the plan's price today
                   times the seats: it ignored the price a company bought at,
                   which is what the renewal charges while the company stays on
                   that plan and cycle, the discount carried in that purchase,
                   and every add-on the company holds. */
                const renewalBill = yield require("../helpers/planWiringStore").nextBill(company_uuid, payable_licenses);
                const response = {
                    current_plan_details: Object.assign(Object.assign({}, purchased_plan), { is_trial: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.is_trial, plan_status: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_status, plan_start_date: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_start_date, plan_expiration_date: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_expiration_date, call_duration_used: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.call_duration_used, call_duration: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.call_duration, credits: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.credits, plan_duration: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_duration, licenses_limit: getPlans === null || getPlans === void 0 ? void 0 : getPlans.licenses }),
                    next_billing_details: {
                        /* the same two fields, by the renewal's rule: what a seat
                           will be charged, and that times the seats - the plan's
                           part of the bill, before tax. Null when it cannot be
                           worked out; never a guess. */
                        original_price: renewalBill.seat_price,
                        next_billing_amount: renewalBill.next_bill.plan_amount,
                        next_billing_date: moment_1.default
                            .utc(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_expiration_date, "YYYY-MM-DD")
                            .add(1, "day")
                            .format("YYYY-MM-DD"),
                    },
                    license_detail: {
                        total_licenses: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.licenses,
                        revoked_licenses,
                        free_licenses,
                        free_revoked_licenses,
                        used_licenses,
                        payable_licenses,
                    },
                    last_billing: lastBilling,
                    /* { plan_amount, addons: [{ addon_id, name, qty, unit_price,
                         amount, included }], addons_amount, total } - dollars,
                       before tax; a part that cannot be worked out is null. */
                    next_bill: renewalBill.next_bill,
                };
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response);
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        });
    }
    smsInfo(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            try {
                const { filter, type = "outbound" } = req.body;
                let response = {};
                const getSmsInfo = yield Company_1.default.findOne({
                    where: {
                        uuid: company_uuid,
                    },
                    attributes: ["allow_country", "allow_sms_countries", "credits", "plan_uuid"],
                });
                response = Object.assign({}, getSmsInfo.dataValues);
                const model = yield Plan_1.default.findOne({
                    where: {
                        uuid: getSmsInfo === null || getSmsInfo === void 0 ? void 0 : getSmsInfo.plan_uuid,
                    },
                    attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
                });
                if (model) {
                    const ratecardInfo = yield RateCard_1.default.findOne({
                        where: {
                            uuid: (type === null || type === void 0 ? void 0 : type.startsWith("out"))
                                ? ((_a = model.outbound_ratecard_uuid) !== null && _a !== void 0 ? _a : undefined)
                                : ((_b = model.inbound_ratecard_uuid) !== null && _b !== void 0 ? _b : undefined),
                        },
                    });
                    if (ratecardInfo) {
                        const queryOptions = {
                            where: {
                                ratecard_uuid: type.startsWith("out")
                                    ? model.outbound_ratecard_uuid
                                    : model.inbound_ratecard_uuid,
                                status: "A",
                            },
                        };
                        if ((filter === null || filter === void 0 ? void 0 : filter.key) === "DIALPREFIX") {
                            const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(filter === null || filter === void 0 ? void 0 : filter.value);
                            if (prefixValueArr.length > 0) {
                                queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { [sequelize_1.Op.or]: [
                                        {
                                            dialprefix: {
                                                [sequelize_1.Op.in]: prefixValueArr,
                                            },
                                        },
                                    ] });
                            }
                        }
                        if ((filter === null || filter === void 0 ? void 0 : filter.key) === "COUNTRY") {
                            queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { destination: filter === null || filter === void 0 ? void 0 : filter.value });
                        }
                        const rateDocs = yield SmsRate_1.default.findOne({
                            where: Object.assign({}, queryOptions.where),
                            attributes: [
                                "dialprefix",
                                "destination",
                                "rate",
                                "type",
                                "alpha2code",
                                "billingblock",
                                "progressiveblock",
                                "description",
                            ],
                        });
                        response = Object.assign(Object.assign({}, response), { sms_rates: rateDocs });
                    }
                }
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response);
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({
                    message: "Something went wrong",
                });
            }
        });
    }
}
exports.default = UserController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
/*MCM_STRIPE_MODES_CUT 10525fd4a43f*/
