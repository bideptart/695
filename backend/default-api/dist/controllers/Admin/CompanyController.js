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
const database_1 = require("../../config/database");
const authHelper_1 = require("../../helpers/authHelper");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const filterHelper_1 = require("../../helpers/filterHelper");
const IUser_1 = require("../../interfaces/IUser");
const Billing_1 = __importDefault(require("../../models/Billing"));
const Company_1 = __importDefault(require("../../models/Company"));
const CompanyLicense_1 = __importDefault(require("../../models/CompanyLicense"));
const Country_1 = __importDefault(require("../../models/Country"));
const PaymentDispute_1 = __importDefault(require("../../models/PaymentDispute"));
const Plan_1 = __importDefault(require("../../models/Plan"));
const Role_1 = __importDefault(require("../../models/Role"));
const Site_1 = __importDefault(require("../../models/Site"));
const User_1 = __importDefault(require("../../models/User"));
const authResponse_1 = __importDefault(require("../../responses/authResponse"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const userResponse_1 = __importDefault(require("../../responses/userResponse"));
const SummaryLogsService_1 = require("../../services/SummaryLogsService");
const utils_1 = require("../../utils");
const paginate_1 = require("../../utils/paginate");
const UserValidator_1 = require("../../validators/UserValidator");
const bcryptjs_1 = require("bcryptjs");
const joi_1 = __importDefault(require("joi"));
const sequelize_1 = require("sequelize");
const stripe_1 = __importDefault(require("stripe"));
const AuthController_1 = __importDefault(require("../AuthController"));
const BaseController_1 = __importDefault(require("../BaseController"));
const SmsController_1 = require("../SmsController");
const DeviceSecurityModel_1 = __importDefault(require("../../models/DeviceSecurityModel"));
const SmsApiService_1 = require("../../services/SmsApiService");
const VideoApiService_1 = require("../../services/admin/VideoApiService");
const TenantApiService_1 = require("../../services/TenantApiService");
const Organisation_1 = __importDefault(require("../../models/Admin/Organisation"));
class CompanyController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.listSms = this.listSms.bind(this);
        this.listVideo = this.listVideo.bind(this);
        this.listTenant = this.listTenant.bind(this);
        this.info = this.info.bind(this);
        this.upsert = this.upsert.bind(this);
        this.billingList = this.billingList.bind(this);
        this.memberList = this.memberList.bind(this);
        this.companySettings = this.companySettings.bind(this);
        this.action = this.action.bind(this);
        this.planUpdate = this.planUpdate.bind(this);
        this.create = this.create.bind(this);
        this.verifyPayment = this.verifyPayment.bind(this);
        // this.createStripePaymentLink = this.createStripePaymentLink.bind(this);
        //this.settings = this.settings.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { page = "1", search = null, filter = [], sort_col = "id", sort_dir = "DESC", log_key = null, value = null, } = req.body;
            const { org_id } = req === null || req === void 0 ? void 0 : req.auth;
            if (!org_id) {
                return this.sendError(res, "organisation headers missing");
            }
            const org = yield Organisation_1.default.findOne({
                where: { uuid: org_id },
                attributes: ["source_name"],
                raw: true,
            });
            if (!org) {
                return this.sendError(res, "invalid organisation id");
            }
            const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const include = [
                {
                    model: Plan_1.default,
                    as: "plan",
                    attributes: ["plan_name", "cost"],
                    required: false,
                    // where: search
                    //     ? { plan_name: { [Op.like]: `%${search}%` } }
                    //     : undefined,
                },
                {
                    model: CompanyLicense_1.default,
                    as: "companyLicense",
                    required: false, // left join to include all companies
                },
            ];
            /* global search --------------------------------------------------------- */
            // andClauses.push(buildGlobalSearchFilter(search, ['name', 'plan_status', 'plan_uuid'], ['plan.plan_name']));
            let where = {};
            if (search) {
                where = {
                    [sequelize_1.Op.or]: [
                        { name: { [sequelize_1.Op.like]: `%${search}%` } },
                        { plan_status: { [sequelize_1.Op.like]: `%${search}%` } },
                        { amount: { [sequelize_1.Op.like]: `%${search}%` } },
                        //{ '$plan.plan_name$': { [Op.like]: `%${search}%` } },
                    ],
                };
                /* admin-company-ops-104-131: the same search bar finds a company by any of its users'
                   emails. At most 500 matching users are read; each adds its company to the OR. */
                const emailHits = String(search).trim().length >= 3 ? yield User_1.default.findAll({
                    where: { email: { [sequelize_1.Op.like]: `%${String(search).trim()}%` } },
                    attributes: ["company_uuid"],
                    raw: true,
                    limit: 500,
                }) : [];
                const emailCompanyUuids = [...new Set(emailHits.map((u) => u.company_uuid).filter(Boolean))];
                if (emailCompanyUuids.length) {
                    where[sequelize_1.Op.or].push({ uuid: { [sequelize_1.Op.in]: emailCompanyUuids } });
                }
            }
            /* explicit filters ------------------------------------------------------ */
            if (Array.isArray(filter) && filter.length) {
                (0, filterHelper_1.applyCommonFilter)(where, include, filter);
            }
            //summery logs
            const getPlans = yield Plan_1.default.findAll({
                attributes: ["uuid", "plan_name"],
                where: { status: "A" },
            });
            let planObj = {};
            for (let plan of getPlans) {
                if (!plan.plan_name) {
                    console.error("plan_name missing for plan:", plan);
                    continue;
                }
                planObj[plan.plan_name.trim()] = {
                    plan_uuid: plan.uuid,
                    plan_status: "Active",
                };
            }
            const { logs, specs } = yield (0, SummaryLogsService_1.companySummaryLogs)(Company_1.default, log_key, planObj, null, org_id);
            // const finalWhere = {
            //     ...(log_key && log_key == 'plan_uuid') && {
            //         plan_uuid: value, plan_status: "Active",
            //     },
            //     ...(where ?? {}),
            //     ...(log_key && specs[log_key] ? specs[log_key] : {}),
            // };
            const finalWhere = Object.assign(Object.assign(Object.assign({ website_uuid: org_id }, (log_key === "plan_uuid" && {
                plan_uuid: value,
                plan_status: "Active",
            })), (where !== null && where !== void 0 ? where : {})), (log_key && specs[log_key] ? specs[log_key] : {}));
            const queryOptions = {
                where: finalWhere,
                distinct: true,
                //  subQuery: false,
                attributes: [
                    [
                        sequelize_1.Sequelize.literal(`(SELECT COUNT(*) FROM sites AS Site WHERE Site.company_uuid = Company.uuid AND Site.deleted_at IS NULL)`),
                        "site_count",
                    ],
                    [
                        sequelize_1.Sequelize.literal(`(SELECT COUNT(*) FROM did_numbers AS did WHERE did.company_uuid = Company.uuid AND did.deleted_at IS NULL)`),
                        "did_count",
                    ],
                    [
                        sequelize_1.Sequelize.literal(`(
                        SELECT COUNT(*)
                        FROM company_licenses AS cl
                        WHERE cl.company_uuid = Company.uuid
                        AND cl.is_license_revoked = 1
                    )`),
                        "revoked_license_count",
                    ],
                    [
                        sequelize_1.Sequelize.literal(`(SELECT COUNT(*) FROM users WHERE users.company_uuid = Company.uuid AND users.deleted_at IS NULL)`),
                        "members_count",
                    ],
                    /*MCM_STRIPE_MODES_V2*/
                    [
                        sequelize_1.Sequelize.literal(`(SELECT COALESCE(Company.stripe_mode, ws.stripe_default_mode, CASE WHEN ws.stripe_publish_key LIKE 'pk_live_%' THEN 'live' WHEN ws.stripe_publish_key LIKE 'pk_test_%' THEN 'test' END) FROM website_settings AS ws WHERE ws.uuid = Company.website_uuid)`),
                        "stripe_mode",
                    ],
                    "uuid",
                    "name",
                    "plan_start_date",
                    "plan_expiration_date",
                    "plan_status",
                    "created_at",
                    "plan_duration",
                    "is_trial",
                    "identity_proofs",
                    "email_verified",
                    "payment_verified",
                    "free_did",
                    "plan_uuid",
                    "amount",
                    "licenses",
                    "db_status",
                    "purchase_plan_detail",
                    "created_at",
                ],
                include,
                limit,
                offset,
                order: [["created_at", "DESC"]],
            };
            const model = yield Company_1.default.findAndCountAll(queryOptions);
            const planBreakdown = yield Company_1.default.findAll({
                attributes: [
                    "plan_uuid",
                    [
                        sequelize_1.Sequelize.fn("COUNT", sequelize_1.Sequelize.col("Company.plan_uuid")),
                        "company_count",
                    ],
                ],
                where: {
                    plan_status: "ACTIVE",
                    is_trial: "N",
                },
                include: [
                    {
                        model: Plan_1.default,
                        as: "plan",
                        attributes: ["plan_name", "cost"],
                        required: true,
                    },
                ],
                group: ["Company.plan_uuid", "plan.plan_name"],
            });
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, Object.assign({ logs,
                planBreakdown }, (yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }))), 200);
        });
    }
    listSms(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { search = null } = req.body;
            const { org_id } = req === null || req === void 0 ? void 0 : req.auth;
            if (!org_id) {
                return this.sendError(res, "organisation headers missing");
            }
            const org = yield Organisation_1.default.findOne({
                where: { uuid: org_id },
                attributes: ["source_name"],
                raw: true,
            });
            if (!org) {
                return this.sendError(res, "invalid organisation id");
            }
            let where = {
                website_uuid: org_id,
            };
            if (search) {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: [{ name: { [sequelize_1.Op.like]: `%${search}%` } }] });
            }
            const queryOptions = {
                where,
                distinct: true,
                //  subQuery: false,
                attributes: ["uuid", "name"],
                order: [["created_at", "DESC"]],
            };
            const model = yield Company_1.default.findAndCountAll(queryOptions);
            let sms = req.body;
            const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("sms/company-list", "POST", sms, // Data if it's a POST request
            req.auth);
            const { success, data, message } = smsApiResponse.data;
            if (success) {
                const rowsWithSms = model.rows.map((company) => {
                    var _a, _b;
                    const smsData = (_a = data === null || data === void 0 ? void 0 : data.result) === null || _a === void 0 ? void 0 : _a.find((sms) => sms.company_uuid === company.uuid);
                    return Object.assign(Object.assign({}, company.toJSON()), { sms_count: (_b = smsData === null || smsData === void 0 ? void 0 : smsData.total_records) !== null && _b !== void 0 ? _b : 0 });
                });
                model.rows = rowsWithSms.sort((a, b) => {
                    var _a, _b;
                    if (b.sms_count !== a.sms_count)
                        return b.sms_count - a.sms_count;
                    return String((_a = a.name) !== null && _a !== void 0 ? _a : "").localeCompare(String((_b = b.name) !== null && _b !== void 0 ? _b : ""));
                });
            }
            else {
                console.error("Failed to fetch SMS data:", message);
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, model, 200);
        });
    }
    listVideo(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { search = null } = req.body;
            const { org_id } = req === null || req === void 0 ? void 0 : req.auth;
            if (!org_id) {
                return this.sendError(res, "organisation headers missing");
            }
            const org = yield Organisation_1.default.findOne({
                where: { uuid: org_id },
                attributes: ["source_name"],
                raw: true,
            });
            if (!org) {
                return this.sendError(res, "invalid organisation id");
            }
            let where = {
                website_uuid: org_id,
            };
            if (search) {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: [{ name: { [sequelize_1.Op.like]: `%${search}%` } }] });
            }
            const queryOptions = {
                where,
                distinct: true,
                //  subQuery: false,
                attributes: ["uuid", "name"],
                order: [["created_at", "DESC"]],
            };
            const model = yield Company_1.default.findAndCountAll(queryOptions);
            let video = req.body;
            const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("video/company-list", "POST", video, // Data if it's a POST request
            req.auth);
            const { success, data, message } = videoApiResponse.data;
            if (success) {
                const rowsWithVideo = model.rows.map((company) => {
                    var _a, _b;
                    const videoData = (_a = data === null || data === void 0 ? void 0 : data.result) === null || _a === void 0 ? void 0 : _a.find((video) => video.company_uuid === company.uuid);
                    return Object.assign(Object.assign({}, company.toJSON()), { video_count: (_b = videoData === null || videoData === void 0 ? void 0 : videoData.total_records) !== null && _b !== void 0 ? _b : 0 });
                });
                model.rows = rowsWithVideo.sort((a, b) => {
                    var _a, _b;
                    if (b.video_count !== a.video_count)
                        return b.video_count - a.video_count;
                    return String((_a = a.name) !== null && _a !== void 0 ? _a : "").localeCompare(String((_b = b.name) !== null && _b !== void 0 ? _b : ""));
                });
            }
            else {
                console.error("Failed to fetch video data:", message);
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, model, 200);
        });
    }
    listTenant(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { search = null } = req.body;
            let where = {};
            if (search) {
                where = {
                    [sequelize_1.Op.or]: [{ name: { [sequelize_1.Op.like]: `%${search}%` } }],
                };
            }
            const queryOptions = {
                where,
                distinct: true,
                //  subQuery: false,
                attributes: ["uuid", "name"],
                order: [["created_at", "DESC"]],
            };
            const model = yield Company_1.default.findAndCountAll(queryOptions);
            const company = yield Company_1.default.findAll({
                attributes: ["db_name"],
            });
            // const dbs = company.map(c => c.db_name);
            const dbs = ["mcm_1734069136661", "mcm_1733991282944"];
            try {
                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApiMutiDB(dbs.join(","), "tenant/company-list", "POST", { tenantDbName: dbs }, req === null || req === void 0 ? void 0 : req.auth);
                const { success, data, message } = tenantApiResponse.data;
                if (success) {
                    model.rows = model.rows.map((company) => {
                        var _a;
                        const tenantData = (_a = data === null || data === void 0 ? void 0 : data.result) === null || _a === void 0 ? void 0 : _a.find((tenant) => tenant.company_uuid === company.uuid);
                        return Object.assign(Object.assign({}, company.toJSON()), { tenant_count: (tenantData === null || tenantData === void 0 ? void 0 : tenantData.hasCalls) ? 1 : 0 });
                    });
                }
                else {
                    console.error("Failed to fetch tenant data:", message);
                }
                return _super.sendSuccess.call(this, res, "Success", model);
            }
            catch (error) {
                console.error("Error calling tenant API:", error);
                return _super.sendError.call(this, res, `Failed to fetch tenant data ${error.message}`, 500);
            }
        });
    }
    info(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const model = yield Company_1.default.findOne({
                where: { uuid },
                attributes: {
                    // exclude: ["is_trial"],
                    include: [
                        // Subquery to get DID count
                        [
                            sequelize_1.Sequelize.literal(`(
                        SELECT COUNT(*)
                        FROM did_numbers AS did
                        WHERE did.company_uuid = Company.uuid
                    )`),
                            "did_count",
                        ],
                        [
                            sequelize_1.Sequelize.literal(`(
                        SELECT COUNT(*)
                        FROM users 
                        WHERE users.company_uuid = Company.uuid
                        AND users.deleted_at IS NULL
                    )`),
                            "members_count",
                        ],
                    ],
                },
                include: [
                    {
                        model: Plan_1.default,
                        as: "plan",
                        attributes: [
                            "uuid",
                            "plan_name",
                            "free_storage",
                            "per_gb_price",
                        ],
                    },
                    // {
                    //     model: DIDNumber,
                    //     as: "did",
                    //     attributes: ["uuid", "company_uuid", "did-number"], // don't include full DID data
                    // }
                ],
            });
            if (!model)
                return this.sendError(res, "Company not found");
            return this.sendSuccess(res, "Success", model.toJSON());
        });
    }
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            /**
             * @type {validator} - schema to check the params are in proper format
             * @returns {error,value}
             */
            const upsertUserValidator = joi_1.default.object({
                uuid: joi_1.default.string().optional(),
                name: joi_1.default.string().optional(),
                address: joi_1.default.string().optional(),
                city: joi_1.default.string().optional(),
                state: joi_1.default.string().optional(),
                country: joi_1.default.string().optional(),
                postal_code: joi_1.default.string().optional(),
                plan_features: joi_1.default.object().optional(),
                allow_country: joi_1.default.array().items(joi_1.default.string()).optional(), // accept array
            });
            const { error, value } = upsertUserValidator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message, 422);
            }
            let { uuid = null, name, address, city, state, country, postal_code, plan_features, allow_country, } = value;
            if (Array.isArray(allow_country)) {
                allow_country = yield this.getCountryDetail(allow_country);
            }
            const data = {
                name,
                address,
                city,
                state,
                country,
                postal_code,
                plan_features,
                allow_country,
            };
            if (uuid) {
                const company = yield Company_1.default.update(data, { where: { uuid } });
                if (company[0] == 0) {
                    return this.sendError(res, `Company not found`, null, 422);
                }
            }
            else {
                // await Company.create(data)
            }
            return this.sendSuccess(res, `Company ${uuid ? "updated" : "created"} successfully`);
        });
    }
    getCountryDetail(countries) {
        return __awaiter(this, void 0, void 0, function* () {
            const cleanPrefixes = countries.map((prefix) => prefix.replace(/^\+/, ""));
            const countryDetails = yield Country_1.default.findAll({
                where: {
                    countryprefix: cleanPrefixes,
                },
                attributes: ["countryname", "countryprefix", "countrycode", "alpha2code"],
            });
            return countryDetails.map((country) => country.toJSON());
        });
    }
    billingListOLD(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { company_uuid, type, page = 1, limit = 25, sort_col = "id", sort_dir = "DESC", } = req.body;
                const offset = (page - 1) * limit;
                // 3️⃣ Map request types → DB types
                const TYPE_MAP = {
                    TOPUP: "TOPUP",
                    DID_CHARGES: ["DID Charges", "DID PURCHASE"],
                    TRIAL_PLAN: "Trial Plan",
                };
                const dbType = TYPE_MAP[type];
                if (!dbType) {
                    return this.sendError(res, "Invalid billing type", 422);
                }
                const where = {
                    company_uuid,
                };
                if (Array.isArray(dbType)) {
                    where.type = {
                        [sequelize_1.Op.in]: dbType,
                    };
                }
                else {
                    where.type = dbType;
                }
                // 5️⃣ Build query options
                const queryOptions = {
                    where,
                    limit,
                    offset,
                    order: [[sort_col, sort_dir]],
                    attributes: [
                        "bill_no",
                        "type",
                        "mode",
                        "desc",
                        "amount",
                        "total_amount",
                        "status",
                        "created_at",
                    ],
                };
                // 6️⃣ Include relations only for TRIAL_PLAN
                if (type === "TRIAL_PLAN") {
                    queryOptions.include = [
                        {
                            model: Plan_1.default,
                            as: "plan",
                            attributes: ["uuid", "plan_name"],
                            required: false,
                        },
                        {
                            model: Company_1.default,
                            as: "company",
                            attributes: [
                                "uuid",
                                "name",
                                "plan_start_date",
                                "plan_expiration_date",
                            ],
                            required: false,
                        },
                    ];
                }
                // 7️⃣ Query DB
                const result = yield Billing_1.default.findAndCountAll(queryOptions);
                // 8️⃣ Paginated response
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, result, { limit, page }), 200);
            }
            catch (err) {
                console.error("Billing List Error:", err);
                return this.sendError(res, (_a = err.message) !== null && _a !== void 0 ? _a : "Something went wrong", 500);
            }
        });
    }
    billingList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { company_uuid, type, page = 1, limit = 25, sort_col = "id", sort_dir = "DESC", filter = [], search = null, } = req.body;
                const offset = (page - 1) * limit;
                const where = {
                    company_uuid,
                };
                if (filter && Array.isArray(filter) && filter.length) {
                    (0, filterHelper_1.applyCommonFilter)(where, [], filter);
                }
                if (search) {
                    where[sequelize_1.Op.or] = [
                        { type: { [sequelize_1.Op.like]: `%${search}%` } },
                        { mode: { [sequelize_1.Op.like]: `%${search}%` } },
                        { desc: { [sequelize_1.Op.like]: `%${search}%` } },
                        { amount: { [sequelize_1.Op.like]: `%${search}%` } },
                        { total_amount: { [sequelize_1.Op.like]: `%${search}%` } },
                        { status: { [sequelize_1.Op.like]: `%${search}%` } },
                        sequelize_1.Sequelize.where((0, sequelize_1.fn)("DATE_FORMAT", (0, sequelize_1.col)("created_at"), "%Y-%m-%d"), {
                            [sequelize_1.Op.like]: `%${search}%`,
                        }),
                    ];
                }
                const include = [
                    {
                        model: Plan_1.default,
                        as: "plan",
                        attributes: [
                            "uuid",
                            "plan_name",
                            "cost",
                        ],
                        required: false,
                    },
                    {
                        model: Company_1.default,
                        as: "company",
                        attributes: [
                            "uuid",
                            "name",
                            "plan_start_date",
                            "plan_expiration_date",
                        ],
                        required: false,
                    },
                    {
                        model: PaymentDispute_1.default,
                        as: "payment_dispute",
                        attributes: [
                            "dispute_id",
                            "event_type",
                            "status",
                            "reason",
                            "case_type",
                            "amount",
                            "currency",
                            "due_by",
                            "closed_at",
                            "funds_withdrawn_at",
                            "funds_reinstated_at",
                            "updated_at",
                        ],
                        required: false,
                    },
                ];
                // 5️⃣ Build query options
                const queryOptions = {
                    where,
                    limit,
                    offset,
                    order: [[sort_col, sort_dir]],
                    attributes: [
                        "bill_no",
                        "type",
                        "mode",
                        "desc",
                        "amount",
                        "total_amount",
                        "status",
                        "created_at",
                    ],
                    include,
                };
                // 7️⃣ Query DB
                const result = yield Billing_1.default.findAndCountAll(queryOptions);
                // 8️⃣ Paginated response
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, result, { limit, page }), 200);
            }
            catch (err) {
                console.error("Billing List Error:", err);
                return this.sendError(res, (_a = err.message) !== null && _a !== void 0 ? _a : "Something went wrong", 500);
            }
        });
    }
    memberList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const value = req.body;
                const { company_uuid, page = 1, sort_col = "id", sort_dir = "DESC", search = null, filter = [], } = value;
                const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25");
                const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
                const where = {};
                if (company_uuid) {
                    where.company_uuid = company_uuid;
                }
                const include = [];
                if (Array.isArray(filter) && filter.length) {
                    (0, filterHelper_1.applyCommonFilter)(where, include, filter);
                }
                /* ================= ADDED ROLE JOIN ================= */
                include.push({
                    model: Role_1.default,
                    as: "role_data",
                    attributes: ["uuid", "name"],
                    required: false,
                });
                /* ===================================================== */
                const model = yield User_1.default.findAndCountAll({
                    attributes: [
                        "uuid",
                        "first_name",
                        "last_name",
                        "email",
                        "phone",
                        "extension",
                        "role",
                        "role_uuid",
                        "status",
                        "profile",
                        "company_uuid",
                        "created_by",
                    ],
                    where: Object.assign(Object.assign({}, where), (search && {
                        [sequelize_1.Op.or]: [
                            { email: { [sequelize_1.Op.like]: `%${search}%` } },
                            { phone: { [sequelize_1.Op.like]: `%${search}%` } },
                            { extension: { [sequelize_1.Op.like]: `%${search}%` } },
                            { role: { [sequelize_1.Op.like]: `%${search}%` } },
                            { status: { [sequelize_1.Op.like]: `%${search}%` } },
                            sequelize_1.Sequelize.where((0, sequelize_1.fn)("CONCAT", (0, sequelize_1.col)("first_name"), " ", (0, sequelize_1.col)("last_name")), {
                                [sequelize_1.Op.like]: `%${search}%`,
                            }),
                        ],
                    })),
                    include,
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                });
                /* ================= ADDED ROLE MAPPING ================= */
                if ((_b = model === null || model === void 0 ? void 0 : model.rows) === null || _b === void 0 ? void 0 : _b.length) {
                    model.rows = model.rows.map((user) => {
                        var _a;
                        const data = user.toJSON();
                        if ((_a = data === null || data === void 0 ? void 0 : data.role_data) === null || _a === void 0 ? void 0 : _a.name) {
                            data.role = data.role_data.name;
                        }
                        delete data.role_data;
                        return data;
                    });
                }
                /* ===================================================== */
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
            }
            catch (error) {
                console.error("Error in memberList:", error);
                return this.sendError(res, (error === null || error === void 0 ? void 0 : error.message) || "Something went wrong", 500);
            }
        });
    }
    companySettings(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const schema = joi_1.default.object({
                type: joi_1.default.string().valid("plan", "add_fund", "deduct_fund").required(),
                value: joi_1.default.string().required(),
                uuid: joi_1.default.string().uuid().required(),
                plan_duration: joi_1.default.string().optional(),
            });
            const { error, value } = schema.validate(req.body);
            if (error)
                return res.status(422).json({ message: error.details[0].message });
            const { type, value: settingValue, uuid, plan_duration } = value;
            const company = yield Company_1.default.findOne({
                where: { uuid },
                attributes: ["amount"],
            });
            if (!company)
                return res.status(404).json({ message: "Company not found" });
            let currentAmount = (company === null || company === void 0 ? void 0 : company.amount) || 0;
            let newAmount = 0;
            try {
                let result;
                let updated_data = {};
                switch (type) {
                    case "plan":
                        const today = new Date();
                        const durationInMonths = parseInt(plan_duration !== null && plan_duration !== void 0 ? plan_duration : "1");
                        const expiration = new Date(today);
                        expiration.setMonth(expiration.getMonth() + durationInMonths);
                        const formatDate = (date) => {
                            const yyyy = date.getFullYear();
                            const mm = String(date.getMonth() + 1).padStart(2, "0");
                            const dd = String(date.getDate()).padStart(2, "0");
                            return `${yyyy}-${mm}-${dd} 00:00:00`;
                        };
                        updated_data = {
                            plan_uuid: settingValue,
                            plan_duration,
                            plan_start_date: formatDate(new Date()), // today's date
                            plan_expiration_date: formatDate(expiration),
                            plan_status: "ACTIVE",
                        };
                        break;
                    case "add_fund":
                        newAmount = Number(settingValue);
                        if (isNaN(newAmount) || newAmount <= 0) {
                            return res.status(422).json({ message: "Invalid amount" });
                        }
                        yield Company_1.default.increment({ amount: newAmount }, { where: { uuid } });
                        yield Billing_1.default.create({
                            company_uuid: uuid,
                            type: "TOPUP",
                            mode: "Cash",
                            desc: `Admin added fund of amount $${newAmount}`,
                            amount: newAmount,
                            total_amount: currentAmount + newAmount,
                            status: "Completed",
                            user_agent: "SYSTEM",
                        });
                        //  return res.status(200).json({ message: "Funds added successfully" });
                        break;
                    case "deduct_fund":
                        newAmount = Number(settingValue);
                        if (isNaN(newAmount) || newAmount <= 0) {
                            return res.status(422).json({ message: "Invalid amount" });
                        }
                        if (Number(company.amount) < newAmount) {
                            return res.status(422).json({ message: "Insufficient balance" });
                        }
                        yield Company_1.default.decrement({ amount: newAmount }, { where: { uuid } });
                        break;
                    default:
                        return res.status(422).json({ message: "Unsupported type." });
                }
                result = yield Company_1.default.update(updated_data, { where: { uuid } });
                return res.status(200).json({ message: "Settings updated", result });
            }
            catch (err) {
                console.error(err);
                return res.status(500).json({ message: "Something went wrong" });
            }
        });
    }
    //company plan or user active deactive
    action(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const schema = joi_1.default.object({
                type: joi_1.default.string().valid("company_plan", "member").required(),
                action: joi_1.default.string().required(), //active or deactive
                uuid: joi_1.default.string().uuid().required(),
            });
            const { error, value } = schema.validate(req.body);
            if (error)
                return res.status(422).json({ message: error.details[0].message });
            const { type, action, uuid } = value;
            let result;
            let message = "";
            let updated_data = {};
            switch (type) {
                case "company_plan":
                    updated_data = { plan_status: action };
                    if (action === "ACTIVE") {
                        yield AuthController_1.default.databaseHandle(uuid);
                    }
                    const actionMap = {
                        EXPIRED: "INACTIVE",
                        ACTIVE: "ACTIVE",
                    };
                    const mappedAction = actionMap[action] || action;
                    result = yield Company_1.default.update({ plan_status: mappedAction }, { where: { uuid } });
                    yield User_1.default.update({ status: mappedAction }, { where: { company_uuid: uuid } });
                    if (action === "EXPIRED") {
                        yield DeviceSecurityModel_1.default.destroy({ where: { company_uuid: uuid } });
                    }
                    message = `Company ${mappedAction} successfully`;
                    break;
                case "member":
                    updated_data = { status: action };
                    //  result = await User.update(updated_data, { where: { uuid } });
                    message = `User ${action} successfully`;
                    const user = yield User_1.default.findOne({ where: { uuid } });
                    if (!user) {
                        return res.status(404).json({ message: "User not found" });
                    }
                    if (user && user.role == "ADMIN") {
                        yield User_1.default.update(updated_data, {
                            where: { company_uuid: user.company_uuid },
                        });
                        if (action === "INACTIVE") {
                            yield DeviceSecurityModel_1.default.destroy({
                                where: { company_uuid: user.company_uuid },
                            });
                        }
                    }
                    else {
                        yield User_1.default.update(updated_data, { where: { uuid } });
                        if (action === "INACTIVE") {
                            yield DeviceSecurityModel_1.default.destroy({ where: { user_uuid: uuid } });
                        }
                    }
                    // if (action === 'INACTIVE') {
                    //     const user = await User.findOne({ where: { uuid } });
                    //     if (user && user.role == "ADMIN") {
                    //         await User.update(updated_data, { where: { company_uuid: user.company_uuid } });
                    //         await DeviceSecurity.destroy({ where: { company_uuid: user.company_uuid } });
                    //     } else {
                    //         await DeviceSecurity.destroy({ where: { user_uuid: uuid } });
                    //     }
                    // }
                    break;
                default:
                    return res.status(422).json({ message: "Unsupported type." });
            }
            return res.status(200).json({ message });
        });
    }
    planUpdate(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const schema = joi_1.default.object({
                action: joi_1.default.string().required(), //active or deactive
                uuid: joi_1.default.string().uuid().required(),
            });
            const { error, value } = schema.validate(req.body);
            if (error)
                return res.status(422).json({ message: error.details[0].message });
            const { type, action, uuid } = value;
        });
    }
    create2(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const schema = joi_1.default.object({
                name: joi_1.default.string().required(),
                address: joi_1.default.string().optional(),
                city: joi_1.default.string().optional(),
                state: joi_1.default.string().optional(),
                country: joi_1.default.string().optional(),
                postal_code: joi_1.default.string().optional(),
                /*MCM_PLAN_ID_V1*/ /* a plan id is a key, not a GUID (helpers/planId) */
                plan_uuid: require("../../helpers/planId").rule(joi_1.default).required(),
                plan_duration: joi_1.default.number().integer().min(1).max(12).default(1), // 1 to 12 months
                is_trial: joi_1.default.boolean().default(false),
                allow_country: joi_1.default.array().items(joi_1.default.string()).optional(), // accept array
            });
            const { error, value } = schema.validate(req.body);
            if (error)
                return res.status(422).json({ message: error.details[0].message });
            const { name, address, city, state, country, postal_code, plan_uuid, plan_duration, is_trial, allow_country, } = value;
            /*MCM_PLAN_ID_V1*/
            /* ...and so the plan is looked up before anything is written:
               this handler never did, and wrote the company whatever the
               plan id was. */
            const knownPlan = yield Plan_1.default.findOne({ where: { uuid: plan_uuid }, attributes: ["uuid"] });
            if (!knownPlan)
                return res.status(422).json({ message: "Invalid Plan" });
            if (Array.isArray(allow_country)) {
                value.allow_country = yield this.getCountryDetail(allow_country);
            }
            const newCompany = yield Company_1.default.create(Object.assign(Object.assign({}, value), { plan_status: "ACTIVE", plan_start_date: new Date(), plan_expiration_date: new Date(new Date().setMonth(new Date().getMonth() + plan_duration)) }));
            return this.sendSuccess(res, "Company created successfully", newCompany);
        });
    }
    // public async getPaymentLink(req: Request, res: Response) {
    //     const plan_cost_obj = await CommonHelper.planPricing(
    //         "a7b0c1d2-e3f4-5678-g9h0-123456789abc",
    //         1,
    //         1,
    //         "SIGNUP",
    //     );
    //     const amount = plan_cost_obj?.discount_enabled ? plan_cost_obj?.discount_price : plan_cost_obj?.original_price;
    //     return super.sendSuccess(res, "Plan Cost Object", {
    //         plan_cost_obj,
    //         amount,
    //     });
    //     const paymentLink = await CommonHelper.createStripePaymentLink({
    //         amount: 6000,
    //         userId: "6e51c889-44a9-476e-b112-fff5d026769a",
    //         companyUuid: "6e51c889-44a9-476e-b112-fff5d026769a",
    //         email: "heena123456789@yopmail.com",
    //     });
    //     return super.sendSuccess(res, "Company created successfully", {
    //         paymentLink,
    //     });
    // }
    create(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            calculateExpirationDate: { get: () => super.calculateExpirationDate },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const { error, value } = UserValidator_1.signupCompanyAdmin.validate(req.body);
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message);
            }
            const { org_id } = req === null || req === void 0 ? void 0 : req.auth;
            if (!org_id) {
                return this.sendError(res, "Organization headers missing");
            }
            const org = yield Organisation_1.default.findOne({
                where: { uuid: org_id },
                attributes: ["uuid", "source_name"],
                raw: true,
            });
            if (!org) {
                return this.sendError(res, "Invalid Organization ID");
            }
            const company_exists = yield Company_1.default.findOne({
                where: { name: value.company_name },
                attributes: ["uuid", "name"],
            });
            if (company_exists) {
                return _super.sendError.call(this, res, `Company with name ${value.company_name} already exists.`);
            }
            const exists = yield User_1.default.findOne({
                where: {
                    [sequelize_1.Op.or]: [
                        { email: value.email }, // Check for the provided email
                        { phone: CommonHelper_1.default.sanitizePhoneNumber(value.phone) }, // Check for the provided phone
                    ],
                },
            });
            if (!exists) {
                const { plan_uuid, licenses, plan_duration, first_name, last_name, phone, email, company_name, company_address, company_city, company_state, company_country, company_postal_code, timezone, payment, tax_calculation_id } = value;
                const is_trial = value.is_trial;
                const is_direct = value.is_direct;
                let _createUser, _createCompany, _createSite, db_name, domain;
                let planInfo = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
                if (!planInfo) {
                    return _super.sendError.call(this, res, userResponse_1.default.PLAN_UNAVAILABLE);
                }
                let plan_start_date = (0, utils_1.formatDate)();
                let plan_expiration_date;
                if (is_trial === "Y") {
                    plan_expiration_date = (0, utils_1.addDays)(plan_start_date, (_a = planInfo === null || planInfo === void 0 ? void 0 : planInfo.trial_period) !== null && _a !== void 0 ? _a : 14);
                }
                else {
                    plan_expiration_date = (0, utils_1.addDays)(plan_start_date, plan_duration === 12 ? 360 : plan_duration * 30);
                }
                if (payment && !payment.payment_method_id) {
                    return _super.sendError.call(this, res, userResponse_1.default.METHOD_REQUIRED);
                }
                /****
                 * CREATE CUSTOMER
                 */
                let password = (0, authHelper_1.generatePassword)();
                while (yield CommonHelper_1.default.isBreachedPassword(password)) {
                    password = (0, authHelper_1.generatePassword)();
                }
                const salt = yield (0, bcryptjs_1.genSalt)(10);
                let hashedPassword = yield (0, bcryptjs_1.hash)(!password ? "Country@123" : password, salt);
                let customerTxn = yield database_1.sequelize.transaction();
                let extension = process.env.DEFAULT_EXTENSION;
                const siteTimezone = String(timezone !== null && timezone !== void 0 ? timezone : "").trim();
                const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, "SIGNUP");
                try {
                    const newDate = `${Date.now().toString()}`;
                    db_name = `mcm_${newDate}`;
                    domain = `${newDate
                        .concat((_b = process.env.DOMAIN_SUFFIX) !== null && _b !== void 0 ? _b : "")
                        .replace("@", ".")}`;
                    // Plan related details
                    let plan_start_date = (0, utils_1.formatDate)();
                    const plan_expiration_date = _super.calculateExpirationDate.call(this, plan_duration);
                    _createCompany = yield Company_1.default.create(Object.assign(Object.assign({ db_name, name: company_name, address: company_address, city: company_city, state: company_state, country: company_country, plan_start_date,
                        plan_expiration_date, purchase_plan_detail: plan_cost_obj, postal_code: company_postal_code, call_duration: planInfo === null || planInfo === void 0 ? void 0 : planInfo.free_calls }, CommonHelper_1.default.getPlanAiFreeMinutes(planInfo, plan_duration)), { allow_sms_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.sms_countries, allow_fax_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.fax_countries, allow_did_countries: planInfo === null || planInfo === void 0 ? void 0 : planInfo.did_countries, credits: planInfo === null || planInfo === void 0 ? void 0 : planInfo.credits, plan_features: planInfo === null || planInfo === void 0 ? void 0 : planInfo.features, plan_duration,
                        plan_uuid,
                        licenses,
                        is_trial, website_uuid: org_id, email_verified: true, plan_status: is_direct === "Y" ? "ACTIVE" : "INACTIVE", payment_status: 1 }), { returning: true, transaction: customerTxn });
                    _createSite = yield Site_1.default.create({
                        company_uuid: _createCompany.uuid,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        timezone: siteTimezone || null,
                        is_default: true,
                    }, { returning: true, transaction: customerTxn });
                    const getRole = yield Role_1.default.findOne({
                        where: { name: "ADMIN" },
                        attributes: ["uuid"],
                    });
                    _createUser = yield User_1.default.create({
                        first_name,
                        last_name,
                        role: "ADMIN",
                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,
                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: is_direct === "Y" ? "ACTIVE" : "PENDING",
                        created_by: IUser_1.CreatedByEnum2.SUPER_ADMIN,
                        password: hashedPassword,
                    }, { returning: true, transaction: customerTxn });
                    yield customerTxn.commit();
                }
                catch (error) {
                    yield customerTxn.rollback();
                    return _super.sendError.call(this, res, error);
                }
                // if (is_direct === "Y") {
                yield AuthController_1.default.databaseHandle(_createCompany.uuid);
                // }
                if (is_direct === "N") {
                    const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, "SIGNUP");
                    let actual_cost = yield CommonHelper_1.default.getPlanCost(plan_cost_obj);
                    // Calculate tax
                    let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(String(tax_calculation_id), actual_cost, licenses, null, false, org_id);
                    const amount = Number((plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_enabled) ? plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_price : plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price);
                    if (!Number.isFinite(amount) || amount <= 0) {
                        return _super.sendError.call(this, res, "Invalid plan amount. Please verify plan pricing configuration.");
                    }
                    const metaData = {
                        purpose: "admin_plan_purchase",
                        user_id: _createUser === null || _createUser === void 0 ? void 0 : _createUser.uuid,
                        company_id: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                        company_uuid: _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid,
                        plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                        plan_duration: plan_duration,
                        licenses: licenses,
                        actual_cost: actual_cost,
                        plan_cost_obj: JSON.stringify(plan_cost_obj),
                        plan_original_price: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price,
                        totalAmount: total_cost,
                        tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                        tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                        tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                        tax_detail: JSON.stringify(taxResponse),
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers["user-agent"]) || "Unknown",
                        triggered_by: "admin_signup",
                        notification_message: `Hi ${_createUser === null || _createUser === void 0 ? void 0 : _createUser.first_name}, Welcome! Your signup was successful.`,
                    };
                    const paymentLink = yield CommonHelper_1.default.createStripePaymentLink({
                        amount: amount,
                        email: _createUser.email,
                        metaData
                    });
                    let notificationPayloadData = {
                        type: "payment_link",
                        email_notification: {
                            subject: `Complete Your Payment`,
                            body: "PAYMENT_LINK_NOTIFICATION",
                            template: true,
                            data: {
                                name: `${_createUser.first_name} ${_createUser.last_name}`,
                                payment_link: paymentLink,
                                support_email: (_c = process.env.SUPPORT_EMAIL) !== null && _c !== void 0 ? _c : "support@example.com",
                                year: new Date().getFullYear(),
                            },
                        },
                        sms_notification: null,
                    };
                    yield SmsController_1.SmsController.sendNotification(notificationPayloadData, _createUser === null || _createUser === void 0 ? void 0 : _createUser.email, null, req, (_d = _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) !== null && _d !== void 0 ? _d : null).catch((err) => {
                        console.error("CompanyController ~ create ~ err ~ paymentLinkNotification:", err);
                    });
                }
                /****
                 * CREATE PAYMENT REQUEST
                 */
                let responsePayload = {
                    auth: {
                        plan_uuid,
                        first_name,
                        last_name,
                        phone,
                        email,
                        company_name,
                        uuid: _createUser.uuid,
                        company_uuid: _createCompany.uuid,
                    },
                    token: (0, authHelper_1.generateToken)({ uuid: _createUser.uuid }),
                };
                const getWebsiteUrl = yield CommonHelper_1.default.getWebsiteUrl(_createCompany.uuid);
                let notificationPayloadData = {
                    type: "signup",
                    email_notification: {
                        subject: "Login Credentials",
                        body: "SIGNUP_LOGIN_CREDENTIALS_NOTIFICATION",
                        template: true,
                        data: {
                            name: `${_createUser.first_name} ${_createUser.last_name}`,
                            email: email,
                            password: password,
                            login_url: `${getWebsiteUrl}`,
                        },
                    },
                    socket_notification: null,
                    sms_notification: null,
                };
                SmsController_1.SmsController.sendNotification(notificationPayloadData, _createUser.email, null, req, (_e = _createCompany === null || _createCompany === void 0 ? void 0 : _createCompany.uuid) !== null && _e !== void 0 ? _e : null);
                return _super.sendSuccess.call(this, res, userResponse_1.default.INSERT, responsePayload);
            }
            else {
                return _super.sendError.call(this, res, value.email === exists.email ? authResponse_1.default.EMAIL_NOT_UNIQUE : authResponse_1.default.PHONE_NOT_UNIQUE);
            }
        });
    }
    verifyPayment(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            calculateExpirationDate: { get: () => super.calculateExpirationDate },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const schema = joi_1.default.object({
                user_uuid: joi_1.default.string().uuid().required(),
                session_id: joi_1.default.string().required(),
            });
            const { error, value } = schema.validate(req.body);
            if (error)
                return _super.sendError.call(this, res, error.details[0].message);
            const { user_uuid, session_id } = value;
            const user = yield User_1.default.findOne({
                where: { uuid: user_uuid },
                attributes: ["uuid", "email", "first_name", "last_name", "company_uuid"],
            });
            if (!user) {
                return _super.sendError.call(this, res, "User not found");
            }
            const stripeDetails = yield CommonHelper_1.default.getStripeDetails(user.company_uuid);
            const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
            const session = yield stripe.checkout.sessions.retrieve(session_id);
            if (session.payment_status === "paid") {
                // activate plan
                const company = yield Company_1.default.findOne({
                    where: { uuid: user.company_uuid },
                    attributes: ["uuid", "plan_status"],
                });
                if (!company) {
                    return _super.sendError.call(this, res, "Company not found");
                }
                if (company.plan_status !== "ACTIVE") {
                    const today = new Date();
                    let plan_duration = 1;
                    // let plan_expiration_date = new Date(today);
                    //  plan_expiration_date.setMonth(plan_expiration_date.getMonth() + plan_duration);
                    let plan_start_date = (0, utils_1.formatDate)();
                    const plan_expiration_date = _super.calculateExpirationDate.call(this, plan_duration);
                    yield Company_1.default.update({
                        plan_status: "ACTIVE",
                        plan_start_date,
                        plan_expiration_date,
                    }, { where: { uuid: company.uuid } });
                }
                yield AuthController_1.default.databaseHandle(company.uuid);
                return _super.sendSuccess.call(this, res, "Payment verified successfully", session);
            }
            else {
                return _super.sendError.call(this, res, "Payment not completed");
            }
        });
    }
}
exports.default = CompanyController;
/*MCM_PLAN_ID_CUT d27a5cc6c46b*/
/*MCM_STRIPE_MODES_CUT 10525fd4a43f*/
