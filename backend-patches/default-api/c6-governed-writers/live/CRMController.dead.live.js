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
const User_1 = __importDefault(require("../models/User"));
const ProfileSelfService_1 = require("../services/ProfileSelfService"); // CENTRAL_CRM_PROFILE_WRITER_V1
const profileSelfLogic_1 = require("../services/profileSelfLogic");
const responseHelper_1 = require("../helpers/responseHelper");
const userResponse_1 = __importDefault(require("../responses/userResponse"));
const BaseController_1 = __importDefault(require("./BaseController"));
const Company_1 = __importDefault(require("../models/Company"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const Plan_1 = __importDefault(require("../models/Plan"));
const Role_1 = __importDefault(require("../models/Role"));
const paginate_1 = require("../utils/paginate");
const stripeHelper_1 = require("../helpers/stripeHelper");
const Site_1 = __importDefault(require("../models/Site"));
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const RateCard_1 = __importDefault(require("../models/Admin/RateCard"));
const CallRate_1 = __importDefault(require("../models/Admin/CallRate"));
const utils_1 = require("../utils");
const fs_1 = __importDefault(require("fs"));
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const RequestPlan_1 = __importDefault(require("../models/RequestPlan"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const Country_1 = __importDefault(require("../models/Country"));
const AuthValidator_1 = require("../validators/AuthValidator");
const AuthController_1 = __importDefault(require("./AuthController"));
const TenantApiService_1 = require("../services/TenantApiService");
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const RoleFeature_1 = __importDefault(require("../models/RoleFeature"));
const qs_1 = __importDefault(require("qs"));
const axios_1 = __importDefault(require("axios"));
const request_1 = require("../utils/request");
class CRMController extends BaseController_1.default {
    getToken(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const code = req.params.code;
            if (!code) {
                return this.sendError(res, "Authorization code is required.", null, 422);
            }
            const tokenUrl = 'https://api.hubapi.com/oauth/v1/token';
            const data = qs_1.default.stringify({
                grant_type: 'authorization_code',
                client_id: '29388753-8c59-49f8-a0e6-ee95bd16b419',
                client_secret: 'YOUR_C0c2fab5c-cf80-4f65-bf96-a30ce608ce3aLIENT_SECRET',
                redirect_uri: 'http://localhost:4000/api/v1/get-token',
                code: code,
            });
            try {
                const response = yield axios_1.default.post(tokenUrl, data, {
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                });
                return (0, responseHelper_1.sendSuccess)(res, "Success", response.data);
            }
            catch (error) {
                console.error('❌ Error getting access token:', ((_a = error.response) === null || _a === void 0 ? void 0 : _a.data) || error.message);
                throw error;
            }
        });
    }
    getUserDetail(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const getUserDetail = yield User_1.default.findOne({
                where: { uuid: uuid },
                attributes: ['first_name', 'last_name', 'extension']
            });
            if (!getUserDetail)
                return _super.sendError.call(this, res, 'User does not exist!');
            return (0, responseHelper_1.sendSuccess)(res, "Success", getUserDetail.dataValues);
        });
    }
    infoViaEmail(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { email } = req.body;
            let user = yield User_1.default.findOne({ where: { email } });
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
                where: { uuid: user.company_uuid },
                raw: true,
            });
            const response = {
                company_info: model,
            };
            const plan = yield Plan_1.default.findOne({
                where: { uuid: model === null || model === void 0 ? void 0 : model.plan_uuid },
            });
            // Fetch Plan Requests separately
            const plan_requests = yield RequestPlan_1.default.findOne({
                where: { company_uuid: user.company_uuid },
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
            const { search = null, page = 1, limit = 25, filter = [], } = req.body;
            const offset = (page - 1) * limit;
            const where = { company_uuid };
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
                        where: { plan_uuid: plan_uuid },
                        attributes: ["permission"],
                        required: false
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
                attributes: ['did_number', 'did_country', 'did_city', 'did_state', 'did_name', 'buy_date', 'renewal_date', 'monthly_cost', 'type', 'did_type', 'forward_call_actions'],
                required: false,
                where: {
                    company_uuid: company_uuid,
                },
            };
            if (Array.isArray(filter) && filter.length) {
                filter.forEach((_value) => {
                    const { key, value } = _value;
                    if (key === "site_name") {
                        includeSite["where"] = { name: { [sequelize_1.Op.like]: `${value}%` } };
                    }
                    else {
                        where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                    }
                });
            }
            if (search) {
                where[sequelize_1.Op.or] = [
                    { email: { [sequelize_1.Op.like]: `${search}%` } },
                    { extension: { [sequelize_1.Op.like]: `${search}%` } },
                    sequelize_1.Sequelize.where((0, sequelize_1.fn)("CONCAT", (0, sequelize_1.col)("first_name"), " ", (0, sequelize_1.col)("last_name")), { [sequelize_1.Op.like]: `%${search}%` }),
                ];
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
                    userData.role_data.permission = userData.role_data.plan_role_feature.permission;
                    delete userData.role_data.plan_role_feature;
                }
                const country_info = yield _super.getCountryInfo.call(this, userData.phone);
                return Object.assign(Object.assign({}, userData), { country_info });
            })));
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, users, { limit, page }));
        });
    }
    delete(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { uuid: user_uuid, db_name } = req.auth;
            const body = req.body;
            let transaction = yield database_1.sequelize.transaction();
            try {
                yield User_1.default.update({ caller_id: "" }, // Set the field to an empty string
                { where: { uuid } } // Specify the record by UUID
                );
                yield User_1.default.destroy({
                    where: { uuid },
                });
                yield DIDNumber_1.default.update({
                    user_uuid: null,
                    type: "P",
                    forward_call_actions: null,
                    settings: null,
                }, { where: { user_uuid: uuid } });
                yield transaction.commit();
                try {
                    // Call the tenant API using the service
                    const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `department/delete-member-status/${uuid}`, // Tenant API endpoint
                    "POST", body, // Data if it's a POST request
                    req === null || req === void 0 ? void 0 : req.auth);
                    // Handle the response (pass it back to client)
                    return res.status(200).json(tenantApiResponse.data);
                }
                catch (error) {
                    if (error instanceof TenantApiService_1.TenantApiError) {
                        // Handle tenant API-specific errors
                        return res.status(error.statusCode).json({
                            message: error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
                        });
                    }
                    else {
                        // Handle generic errors
                        return res.status(500).json({ message: "Something went wrong" });
                    }
                }
            }
            catch (error) {
                yield transaction.rollback();
                return _super.sendError.call(this, res, error === null || error === void 0 ? void 0 : error.message);
            }
            return _super.sendSuccess.call(this, res, userResponse_1.default.DELETE);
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
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page }));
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
                where: { uuid: company_uuid },
            });
            if (companyInfo) {
                const cards = yield (0, stripeHelper_1.listSavedCards)((_a = companyInfo.stripe_token) !== null && _a !== void 0 ? _a : "", company_uuid);
                return _super.sendSuccess.call(this, res, 'Card list retrieved successfully', cards);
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
            var _a, _b, _c, _d;
            // let { uuid } = req.params;
            let uuid = (0, request_1.getString)(req.params.uuid);
            let requestUser = req.auth;
            if (!uuid) {
                uuid = requestUser.uuid;
            }
            let { first_name, last_name, profile, job_title, settings, greetings, caller_id, role_uuid = null, custom_role_uuid = null, site_uuid, call_forwarding, } = req.body;
            let obj = {};
            const rawProfileValues = { first_name, last_name, job_title };
            const suppliedProfileValues = Object.fromEntries(Object.entries(rawProfileValues)
                .filter(([, fieldValue]) => fieldValue !== undefined));
            let centralProfileValues = {};
            if (Object.keys(suppliedProfileValues).length) {
                const checked = (0, profileSelfLogic_1.sanitiseSelfProfile)(suppliedProfileValues);
                if (!checked.ok) return _super.sendError.call(this, res, checked.message, null, 422);
                centralProfileValues = checked.values;
            }
            if (profile) {
                obj["profile"] = profile;
            }
            if (site_uuid) {
                obj["site_uuid"] = site_uuid;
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
                obj["call_forwarding"] = call_forwarding;
            }
            if ((0, utils_1.isValidJson)(settings)) {
                let role = (_c = (_b = (_a = JSON.parse(settings)) === null || _a === void 0 ? void 0 : _a.role) === null || _b === void 0 ? void 0 : _b.value) !== null && _c !== void 0 ? _c : "AGENT";
                obj["role"] = role;
            }
            else if ((0, utils_1.isValidJson)(settings !== null && settings !== void 0 ? settings : "")) {
                obj["role"] = (_d = settings === null || settings === void 0 ? void 0 : settings.role) === null || _d === void 0 ? void 0 : _d.value;
            }
            const getUser = yield User_1.default.findOne({ where: { uuid: uuid, company_uuid: requestUser.company_uuid } });
            if (!getUser) return _super.sendError.call(this, res, "User not found", null, 404);
            let getCustomRole;
            if (custom_role_uuid) {
                getCustomRole = yield CustomRole_1.default.findOne({ where: { uuid: custom_role_uuid }, attributes: ['uuid', 'role_uuid', 'name'] });
                if (getCustomRole) {
                    const getParentRole = yield Role_1.default.findOne({ where: { uuid: getCustomRole === null || getCustomRole === void 0 ? void 0 : getCustomRole.role_uuid }, attributes: ['uuid', 'name'] });
                    if (getParentRole) {
                        role_uuid = getParentRole === null || getParentRole === void 0 ? void 0 : getParentRole.uuid;
                    }
                    else {
                        return _super.sendError.call(this, res, "System role not assigned to custom role");
                    }
                }
            }
            let userRequestObj = Object.assign(Object.assign({}, obj), { notification_settings: getUser === null || getUser === void 0 ? void 0 : getUser.notification_settings });
            if (role_uuid || custom_role_uuid) {
                userRequestObj.role_uuid = role_uuid;
                userRequestObj.custom_role_uuid = custom_role_uuid;
            }
            yield User_1.default.update(userRequestObj, {
                where: {
                    uuid,
                    company_uuid: requestUser.company_uuid,
                },
            });
            if (Object.keys(centralProfileValues).length) {
                const profileResult = yield (0, ProfileSelfService_1.writeSelfProfile)({
                    userUuid: uuid,
                    tenantId: requestUser.company_uuid,
                    actorUuid: requestUser.uuid,
                    actorType: "user",
                    correlationId: req.header("x-correlation-id"),
                    values: centralProfileValues,
                });
                if (!profileResult.profile) return _super.sendError.call(this, res, "User not found", null, 404);
            }
            yield CommonHelper_1.default.profileAndRoleUpdates(req, uuid);
            return _super.sendSuccess.call(this, res, 'User details updated successfully');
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
                where: { uuid: plan_uuid },
                attributes: ["outbound_ratecard_uuid", "inbound_ratecard_uuid"],
            });
            if (model) {
                const ratecardInfo = yield RateCard_1.default.findOne({
                    where: {
                        uuid: (type === null || type === void 0 ? void 0 : type.startsWith("out"))
                            ? (_a = model.outbound_ratecard_uuid) !== null && _a !== void 0 ? _a : undefined
                            : (_b = model.inbound_ratecard_uuid) !== null && _b !== void 0 ? _b : undefined,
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
                            [sequelize_1.Sequelize.literal(`'${ratecardInfo.service}'`), "service"],
                            [sequelize_1.Sequelize.literal(`'${ratecardInfo.type}'`), "type"],
                        ],
                    };
                    if (search) {
                        const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(search);
                        if (prefixValueArr.length > 0) {
                            queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { [sequelize_1.Op.or]: [
                                    { "dialprefix": { [sequelize_1.Op.in]: prefixValueArr } }
                                ] });
                        }
                    }
                    if (destination) {
                        queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { destination: destination });
                    }
                    // Execute query
                    const response = yield CallRate_1.default.findAndCountAll(queryOptions);
                    return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, response, { limit, page: parseInt(page) }), 200);
                }
                return _super.sendSuccess.call(this, res, "No ratecard found.", []);
            }
            return _super.sendSuccess.call(this, res, "No plan found.", []);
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
                    where: {}
                };
                if (dialprefix) {
                    const prefixValueArr = yield CommonHelper_1.default.advanceNumberFilter(dialprefix);
                    if (prefixValueArr.length > 0) {
                        queryOptions.where = Object.assign(Object.assign({}, queryOptions.where), { "dialprefix": { [sequelize_1.Op.in]: prefixValueArr } });
                    }
                }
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
                    attributes: [
                        "alpha2code",
                        "countryprefix",
                        "countryname",
                    ],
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
            const { uuid } = req.params;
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
                        extension: { [sequelize_1.Op.in]: extensions },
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
                    ],
                    where: {
                        extension: { [sequelize_1.Op.in]: extensions },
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
            var _a;
            const { type, value } = req.body;
            const typeFieldMap = {
                email: 'email',
                phone: 'phone',
                extension: 'extension',
            };
            if (typeFieldMap[type]) {
                const whereClause = { [typeFieldMap[type]]: value };
                if (type === 'extension') {
                    whereClause.company_uuid = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid;
                }
                const existingUser = yield User_1.default.findOne({ where: whereClause });
                if (existingUser) {
                    const errorMessage = type === 'email'
                        ? 'Email already exists!'
                        : type === 'phone'
                            ? 'Phone number already exists!'
                            : 'Extension already exists!';
                    return _super.sendError.call(this, res, errorMessage);
                }
            }
            return _super.sendSuccess.call(this, res, "User validated successfully", { type });
        });
    }
    updateAutoRecharge(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.auth;
            const auto_recharge_setting = req.body;
            yield User_1.default.update({ auto_recharge_setting: auto_recharge_setting }, {
                where: {
                    uuid,
                },
            });
            return _super.sendSuccess.call(this, res, "Auto recharge settings updated successfully ");
        });
    }
    updateUserStatus(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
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
                    where: { uuid: user === null || user === void 0 ? void 0 : user.uuid }
                });
                if (!checkUserExist) {
                    return _super.sendError.call(this, response, "User does not exist");
                }
                let updated_call_forwarding = checkUserExist === null || checkUserExist === void 0 ? void 0 : checkUserExist.call_forwarding;
                updated_call_forwarding.dnd = (socket_status === 'dnd') ? true : false;
                yield User_1.default.update({
                    socket_status: socket_status,
                    call_forwarding: updated_call_forwarding
                }, {
                    where: { uuid: user === null || user === void 0 ? void 0 : user.uuid }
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
}
exports.default = CRMController;
