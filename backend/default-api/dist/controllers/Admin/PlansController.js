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
const Plan_1 = __importDefault(require("../../models/Plan"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const BaseController_1 = __importDefault(require("../BaseController"));
const joi_1 = __importDefault(require("joi"));
const sequelize_1 = require("sequelize");
const filterHelper_1 = require("../../helpers/filterHelper");
const Country_1 = __importDefault(require("../../models/Country"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const PlanRequest_1 = __importDefault(require("../../models/PlanRequest"));
const PlanRequestAdminReply_1 = __importDefault(require("../../models/PlanRequestAdminReply"));
const Role_1 = __importDefault(require("../../models/Role"));
const RoleFeature_1 = __importDefault(require("../../models/RoleFeature"));
const sequelize_2 = __importDefault(require("sequelize"));
const CallRate_1 = __importDefault(require("../../models/Admin/CallRate"));
const SmsRate_1 = __importDefault(require("../../models/Admin/SmsRate"));
const request_1 = require("../../utils/request");
const SmsController_1 = require("../SmsController");
class PlansController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
        this.info = this.info.bind(this);
        this.changeStatus = this.changeStatus.bind(this);
    }
    /* A price row that cannot be right never reaches the pricing page: a
       "discount" above the list price, or a longer cycle cheaper than a
       shorter one (a year cheaper than a month). The page would otherwise
       print "Let's talk" for the plan and the admin would not know why. */
    priceRowsFault(cost, billingModel, poolSize) {
        var _a, _b;
        const model = billingModel || "PER_SEAT";
        /* A quote plan never shows a price, so there is nothing to check. */
        if (model === "QUOTE")
            return null;
        if (!Array.isArray(cost)) {
            if (model === "POOL")
                return "A pool plan needs a monthly price for the pool, and this plan has no prices at all.";
            return null;
        }
        const months = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 };
        const rows = [];
        for (const row of cost) {
            const list = Number((_a = row === null || row === void 0 ? void 0 : row.original_price) !== null && _a !== void 0 ? _a : 0);
            const disc = Number((_b = row === null || row === void 0 ? void 0 : row.discount_price) !== null && _b !== void 0 ? _b : 0);
            if (!((row === null || row === void 0 ? void 0 : row.type) in months))
                continue;
            if (list < 0 || disc < 0)
                return `${row.type}: a price cannot be negative.`;
            if ((row === null || row === void 0 ? void 0 : row.discount_enabled) && disc > list)
                return `${row.type}: the discounted price ($${disc}) is above the list price ($${list}).`;
            rows.push({ type: row.type, list, charged: (row === null || row === void 0 ? void 0 : row.discount_enabled) && disc > 0 ? disc : list });
        }
        const monthly = rows.find((r) => r.type === "MONTHLY");
        /* A pool is sold as one block, not per user: it must carry a monthly
           price for the block and say how many conversations the block holds.
           The per-seat cycle comparison does not apply to it. */
        if (model === "POOL") {
            if (!monthly || monthly.list <= 0)
                return "A pool plan needs a MONTHLY price above zero for the whole pool, and this one has none.";
            const size = Number(poolSize !== null && poolSize !== void 0 ? poolSize : 0);
            if (!(size > 0))
                return "A pool plan needs a pool size above zero, so the card can say how many conversations are included.";
            return null;
        }
        if (!monthly || monthly.list <= 0)
            return null;
        for (const r of rows) {
            if (r.type === "MONTHLY" || r.list <= 0)
                continue;
            if (r.list < monthly.list)
                return `${r.type}: $${r.list} for ${months[r.type]} months is cheaper than one month ($${monthly.list}).`;
        }
        return null;
    }
    listOLD(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { length = '25', page = '1', search = null, sort_col = "id", sort_dir = "DESC", filter = [] } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : '25') || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const where = {};
            if (search) {
                where.plan_name = { [sequelize_1.Op.like]: `%${search}%` };
            }
            if (filter.length) {
                filter.forEach(({ key, value }) => {
                    where[key] = value;
                });
            }
            // Build query options
            const queryOptions = {
                where,
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ['id'], // Exclude company_uuid from the result
                },
            };
            // Execute query
            const sites = yield Plan_1.default.findAndCountAll(queryOptions);
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, sites, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { limit = 25, page = '1', search = null, sort_col = 'created_at', sort_dir = 'DESC', filter = [], } = req.body;
                const pageNo = Number(page) || 1;
                const offset = (pageNo - 1) * limit;
                const where = {};
                const include = [
                    {
                        model: RoleFeature_1.default,
                        as: "role_features",
                        required: false,
                        attributes: ["plan_uuid", "permission", "role_uuid", "description"],
                        include: [
                            {
                                model: Role_1.default,
                                as: "role",
                                required: false,
                                attributes: ["uuid", "name"],
                            },
                        ],
                    }
                ];
                /* 🔍 simple global search */
                if (search) {
                    where[sequelize_1.Op.or] = [
                        { plan_name: { [sequelize_1.Op.like]: `%${search}%` } },
                        { licenses: { [sequelize_1.Op.like]: `%${search}%` } },
                    ];
                }
                /* 🗂  advanced filters (PHP common_filter port) */
                if (Array.isArray(filter) && filter.length) {
                    (0, filterHelper_1.applyCommonFilter)(where, include, filter);
                }
                /* 📦  final query options */
                const queryOptions = {
                    where,
                    include,
                    limit,
                    offset,
                    distinct: true, // ✅ IMPORTANT
                    // col: 'Plan.uuid',             // ✅ count unique plans
                    order: sort_col ? [[sort_col, sort_dir]] : undefined,
                    attributes: { exclude: ['id'] },
                };
                /* 🚀  run query & paginate */
                const plans = yield Plan_1.default.findAndCountAll(queryOptions);
                /*MCM_BACK_OFFICE_API_V1*/
                /* Each plan also says how many companies are on it, whether
                   the signed-out plan list returns it (and why not), and how
                   it sells each add-on - the public list's own cell, with the
                   setting stored for this plan beside it. The companies are
                   counted in one statement for the page and the settings read
                   in one (helpers/backOfficeStore.adminPlanRows). It never
                   throws: the list is answered as it was if this cannot be
                   added. The rows come back as plain objects - what they
                   would have been written out as anyway. */
                plans.rows = yield require("../../helpers/backOfficeStore").adminPlanRows(plans.rows, req.auth && req.auth.org_id);
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, plans, { limit, page: pageNo }), 200);
            }
            catch (err) {
                console.error(err);
                return this.sendError(res, 'Unable to fetch plans', 500);
            }
        });
    }
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const data = req.body;
            const planSchema = joi_1.default.object({
                uuid: joi_1.default.string().optional(),
                plan_name: joi_1.default.string().required().min(3).max(255),
                licenses: joi_1.default.number().allow(null).required(),
                trial_period: joi_1.default.number().strict().allow(null).optional(),
                number_of_agents: joi_1.default.number().integer().min(0).optional(),
                ai_message_free_reply: joi_1.default.number().integer().min(0).optional(),
                ai_call_free_minutes: joi_1.default.number().integer().min(0).optional(),
                sms_rate_card_uuid: joi_1.default.string().uuid().allow(null, "").optional(),
                mms_rate_card_uuid: joi_1.default.string().uuid().allow(null, "").optional(),
                fax_rate_card_uuid: joi_1.default.string().uuid().allow(null, "").optional(),
                did_countries: joi_1.default.array().items(joi_1.default.string()).optional(),
                did_number_type: joi_1.default.array().items(joi_1.default.string().valid("Local", "Mobile", "Toll Free")).unique().allow(null).optional(),
                credits: joi_1.default.number().min(0).optional(),
                status: joi_1.default.string().valid("A", "D").optional(),
                /* Pricing-page controls. */
                show_on_pricing: joi_1.default.number().valid(0, 1).optional(),
                sort_order: joi_1.default.number().integer().min(0).max(999).optional(),
                is_popular: joi_1.default.number().valid(0, 1).optional(),
                trial_requires_card: joi_1.default.string().valid("Y", "N").optional(),
                pricing_bullets: joi_1.default.array().items(joi_1.default.string().trim().max(120)).max(8).allow(null).optional(),
                /* Product lines. */
                // support-line-sales-led
                product_line: joi_1.default.string().valid("BUSINESS", "SUPPORT", "SELL", "AI", "CX").optional(),
                sales_led: joi_1.default.number().valid(0, 1).optional(),
                tier: joi_1.default.string().trim().max(40).allow("", null).optional(),
                tier_rank: joi_1.default.number().integer().min(0).max(99).optional(),
                min_seats: joi_1.default.number().integer().min(1).max(9999).optional(),
                billing_model: joi_1.default.string().valid("PER_SEAT", "POOL", "QUOTE").optional(),
                pool_size: joi_1.default.number().integer().min(1).max(10000000).allow(null).optional(),
            }).unknown(true); // <-- allow extra fields
            const { error } = planSchema.validate(data, { abortEarly: false });
            if (error) {
                return this.sendError(res, error.details.map(d => d.message).join(', '));
            }
            const priceFault = this.priceRowsFault(data.cost, data.billing_model, data.pool_size);
            if (priceFault) {
                return this.sendError(res, priceFault);
            }
            const existingPlan = yield Plan_1.default.findOne({
                where: Object.assign({ plan_name: data.plan_name }, (data.uuid ? { uuid: { [sequelize_1.Op.ne]: data.uuid } } : {}))
            });
            if (existingPlan) {
                return this.sendError(res, 'Plan name must be unique');
            }
            /* Two plans on the same rung of the same product ladder would sit on
               top of each other on the pricing page, so say which one clashes. */
            if (Number((_a = data.show_on_pricing) !== null && _a !== void 0 ? _a : 0) === 1 && ((_b = data.status) !== null && _b !== void 0 ? _b : 'A') === 'A') {
                const clash = yield Plan_1.default.findOne({
                    where: Object.assign({ product_line: (_c = data.product_line) !== null && _c !== void 0 ? _c : 'BUSINESS', tier_rank: Number((_d = data.tier_rank) !== null && _d !== void 0 ? _d : 0), status: 'A', show_on_pricing: 1 }, (data.uuid ? { uuid: { [sequelize_1.Op.ne]: data.uuid } } : {}))
                });
                if (clash) {
                    return this.sendError(res, `"${clash.plan_name}" is already at position ${Number((_e = data.tier_rank) !== null && _e !== void 0 ? _e : 0)} in the ${(_f = data.product_line) !== null && _f !== void 0 ? _f : 'BUSINESS'} line. Give this plan a different tier rank.`);
                }
            }
            if (data.call_countries) {
                data.call_countries = (yield this.getCountryDetail(data === null || data === void 0 ? void 0 : data.call_countries));
            }
            if (data.sms_countries) {
                data.sms_countries = yield this.getCountryDetail(data === null || data === void 0 ? void 0 : data.sms_countries);
            }
            if (data.did_countries) {
                data.did_countries = yield this.getCountryDetail(data.did_countries);
            }
            if (data.fax_countries) {
                data.fax_countries = yield this.getCountryDetail(data === null || data === void 0 ? void 0 : data.fax_countries);
            }
            // /* ---------- 2. Defaults for features ----------------------- */
            // if (!data.features) {
            //     data.features = this.defaultTrialFeatures();
            // }
            /* ---------- 3. insert or update (upsert) ------------------ */
            let plan;
            let message;
            if (data.uuid) {
                // Update flow
                yield Plan_1.default.update(data, {
                    where: { uuid: data.uuid },
                    individualHooks: true
                });
                plan = yield Plan_1.default.findOne({ where: { uuid: data.uuid } });
                yield this.autoAssignRolePermissionsUpdate(data.uuid, data.features, plan === null || plan === void 0 ? void 0 : plan.plan_name);
                message = 'Plan updated successfully';
            }
            else {
                // Create flow
                plan = yield Plan_1.default.create(data);
                //auto assign role
                yield this.autoAssignRolePermissions(plan.uuid, data.features, plan === null || plan === void 0 ? void 0 : plan.plan_name);
                message = 'Plan created successfully';
            }
            const include = [
                {
                    model: RoleFeature_1.default,
                    as: "role_features",
                    required: false,
                    attributes: ["plan_uuid", "permission", "role_uuid", "description"],
                    include: [
                        {
                            model: Role_1.default,
                            as: "role",
                            attributes: ["uuid", "name"],
                            required: false,
                        },
                    ],
                },
            ];
            const planData = yield Plan_1.default.findOne({ where: { uuid: plan === null || plan === void 0 ? void 0 : plan.uuid }, include });
            return this.sendSuccess(res, message, planData, 200);
        });
    }
    autoAssignRolePermissions(plan_uuid, features, plan_name) {
        return __awaiter(this, void 0, void 0, function* () {
            const roles = ["AGENT", "SUB-ADMIN", "MANAGER", "SUPERVISOR"];
            // 3️⃣ Fetch role UUIDs
            const roleRecords = yield Role_1.default.findAll({
                where: { name: roles },
                attributes: ["uuid", "name"],
                // transaction,
            });
            // 4️⃣ Prepare RoleFeature rows
            const roleFeaturesData = roleRecords.map((role) => ({
                plan_uuid: plan_uuid,
                role_uuid: role.uuid,
                permission: features, // JSON
                description: `Default features for ${role.name} (${plan_name})`,
            }));
            // 5️⃣ Insert role features
            // await RoleFeature.bulkCreate(roleFeaturesData);
            // 🔥 UPSERT (INSERT or UPDATE)
            yield RoleFeature_1.default.bulkCreate(roleFeaturesData, {
                updateOnDuplicate: ["permission", "description"],
            });
        });
    }
    autoAssignRolePermissionsUpdate(plan_uuid, 
    /* Nullable on the plan record: the Basic plan carries no feature set. */
    features, plan_name) {
        return __awaiter(this, void 0, void 0, function* () {
            const roles = ["AGENT", "SUB-ADMIN", "MANAGER", "SUPERVISOR"];
            const roleRecords = yield Role_1.default.findAll({
                where: { name: roles },
                attributes: ["uuid", "name"],
            });
            const partialPermission = {
                plan_features: Object.fromEntries(Object.entries((features === null || features === void 0 ? void 0 : features.plan_features) || {}).map(([key, value]) => [
                    key,
                    {
                        access: value.access,
                        IS_SHOW: value.IS_SHOW,
                    },
                ])),
            };
            for (const role of roleRecords) {
                yield RoleFeature_1.default.update({
                    description: `Default features for ${role.name} (${plan_name})`,
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The same statement, with the features handed to it as a
                       VALUE. They were pasted between quotes into the
                       statement's own text: a quote or a backslash in a
                       feature's name or label broke the statement, and could
                       have been made to end it and begin another. */
                    permission: sequelize_2.default.fn("JSON_MERGE_PATCH", sequelize_2.default.col("permission"), JSON.stringify(partialPermission)),
                }, {
                    where: {
                        plan_uuid,
                        role_uuid: role.uuid,
                    },
                });
            }
        });
    }
    getCountryDetail(prefixes) {
        return __awaiter(this, void 0, void 0, function* () {
            const cleanPrefixes = prefixes.map(p => p.replace(/^\+/, '')); // strip leading '+'
            const records = yield Country_1.default.findAll({
                where: { countryprefix: { [sequelize_1.Op.in]: cleanPrefixes } },
                attributes: [
                    ['countryname', 'country_name'],
                    ['countryprefix', 'country_prefix'],
                    ['countrycode', 'country_code_iso3'],
                    ['alpha2code', 'country_code_iso2'],
                ],
                raw: true,
            });
            return records;
        });
    }
    // private defaultTrialFeaturesOLD(): FeatureFlagsOLD {
    //     return {
    //         plan_features: {
    //             phone_system: {
    //                 EXTENSION: true,
    //                 DEPARTMENT: false,
    //                 IVR: false,
    //                 MULTIIVR: false,
    //                 VOICEMAIL: true,
    //                 VOICEMAILGROUP: false,
    //                 PHONE: true,
    //                 QUEUE: false,
    //                 AUTODIALER: false,
    //                 CAMPAIGN: false,
    //                 ANNOUNCEMENT: true
    //             },
    //             messages: {
    //                 IS_SHOW: true,
    //                 SMS: true,
    //                 FAX: false,
    //                 MMS: false
    //             },
    //             chat: {
    //                 IS_SHOW: true,
    //                 DIRECT_MESSAGE: true,
    //                 TEAM_MESSAGE: true
    //             },
    //             omni_channel: {
    //                 IS_SHOW: false,
    //                 FACEBOOK: false,
    //                 INSTAGRAM: false,
    //                 WHATSAPP: false
    //             },
    //             video: {
    //                 IS_SHOW: false,
    //                 RECORDIND: false,
    //                 TRANSCRIPTION: false,
    //                 SCREEN_SHARING: false,
    //                 RAISE_HAND: false,
    //                 CONFERENCING: false,
    //                 GRID_VIEW: false,
    //                 CHAT: false,
    //                 MULTI_INVITE: false,
    //                 TEAM_INVITE: false
    //             },
    //             integration: {
    //                 IS_SHOW: false,
    //                 ZAIPER: false,
    //                 ZOHO: false,
    //                 CRM: false
    //             },
    //             advanced_Call_management: {
    //                 RECORDING: false,
    //                 TRANSFER: true,
    //                 CONFERENCE: false,
    //                 TRANSCRIPTION: false,
    //                 REALTIME: false
    //             },
    //             calling_rates: {
    //                 IS_SHOW: false,
    //                 OUTBOUND_RATES: true,
    //                 INBOUND_RATES: true
    //             },
    //             billing: {
    //                 IS_SHOW: true,
    //                 PLAN: true,
    //                 PURCHASE: true,
    //                 INVOICE: true
    //             },
    //             reports: {
    //                 IS_SHOW: true,
    //                 CALL_LOG: true,
    //                 SMS_LOG: true
    //             },
    //             settings: {
    //                 GENERAL: false,
    //                 VIDEO: false,
    //                 PHONE: false,
    //                 NOTIFICATION: true,
    //                 GREETING: true,
    //                 AUTO_RECHARGE: false
    //             },
    //             virtual_numbers: {
    //                 IS_SHOW: true,
    //                 BUY_VIRTUAL_NUMBER: true,
    //                 LOCAL: true,
    //                 TOLL_FREE: true
    //             },
    //             trail_plan_settings: {
    //                 ADD_USER: true
    //             }
    //         }
    //     } as FeatureFlagsOLD;
    // }
    // private defaultTrialFeatures(): FeatureFlags {
    //     return {
    //         plan_features: {
    //             chat: {
    //                 IS_SHOW: true,
    //                 access: {
    //                     TEAM_MESSAGE: true,
    //                     DIRECT_MESSAGE: true
    //                 },
    //                 action: {
    //                     add: false,
    //                     edit: false,
    //                     delete: false,
    //                     reply: false,
    //                     reaction: false,
    //                     upload_files: false
    //                 }
    //             },
    //             omni_channel: {
    //                 access: {
    //                     FACEBOOK: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add_team: false,
    //                             edit: false,
    //                             delete: false,
    //                             reply: false,
    //                             reaction: false,
    //                             upload_files: false
    //                         }
    //                     },
    //                     WHATSAPP: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add_team: false,
    //                             edit: false,
    //                             delete: false,
    //                             reply: false,
    //                             reaction: false,
    //                             upload_files: false
    //                         }
    //                     },
    //                     INSTAGRAM: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add_team: false,
    //                             edit: false,
    //                             delete: false,
    //                             reply: false,
    //                             reaction: false,
    //                             upload_files: false
    //                         }
    //                     }
    //                 }
    //             },
    //             messages: {
    //                 IS_SHOW: true,
    //                 access: {
    //                     FAX: false,
    //                     MMS: false,
    //                     SMS: true
    //                 }
    //             },
    //             video: {
    //                 IS_SHOW: false,
    //                 access: {
    //                     CHAT: false,
    //                     GRID_VIEW: false,
    //                     RECORDIND: false,
    //                     RAISE_HAND: false,
    //                     TEAM_INVITE: false,
    //                     CONFERENCING: false,
    //                     MULTI_INVITE: false,
    //                     TRANSCRIPTION: false,
    //                     SCREEN_SHARING: false
    //                 }
    //             },
    //             account_setting: {
    //                 access: {
    //                     USER: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false,
    //                             assign_number: false,
    //                             is_call: false,
    //                             is_chat: false
    //                         }
    //                     },
    //                     SITE: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     },
    //                     PROFILE: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             edit: false
    //                         }
    //                     }
    //                 }
    //             },
    //             billing: {
    //                 access: {
    //                     PLAN: {
    //                         IS_SHOW: true,
    //                         action: {
    //                             change_plan: false,
    //                             request_plan: false
    //                         }
    //                     },
    //                     INVOICE: { IS_SHOW: true },
    //                     PURCHASE: { IS_SHOW: true },
    //                     AUTO_RECHARGE: { IS_SHOW: false }
    //                 }
    //             },
    //             reports: {
    //                 access: {
    //                     CALL_LOG: {
    //                         IS_SHOW: true,
    //                         action: {
    //                             call: false,
    //                             sms: false,
    //                             call_recording_listen: false
    //                         },
    //                         call_report_permission: {
    //                             all: false,
    //                             himself: false,
    //                             team: false
    //                         }
    //                     },
    //                     SMS_LOG: {
    //                         IS_SHOW: true,
    //                         sms_report_permission: {
    //                             all: false
    //                         }
    //                     }
    //                 }
    //             },
    //             settings: {
    //                 access: {
    //                     GENERAL: false,
    //                     VIDEO: false,
    //                     PHONE: false,
    //                     GREETING: true,
    //                     NOTIFICATION: true,
    //                     AUTO_RECHARGE: false
    //                 }
    //             },
    //             integration: {
    //                 access: {
    //                     CRM: false,
    //                     ZOHO: false,
    //                     ZAIPER: false,
    //                     IS_SHOW: false
    //                 }
    //             },
    //             phone_system_services: {
    //                 access: {
    //                     IVR: false,
    //                     PHONE: true,
    //                     QUEUE: false,
    //                     CAMPAIGN: false,
    //                     AUTODIALER: false,
    //                     DEPARTMENT: false
    //                 }
    //             },
    //             phone_system_action: {
    //                 access: {
    //                     IVR: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     },
    //                     QUEUE: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     },
    //                     DEPARTMENT: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false
    //                         }
    //                     }
    //                 }
    //             },
    //             auto_dialer: {
    //                 access: {
    //                     POWER_DIALER: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false,
    //                             pause: false,
    //                             summery: false
    //                         }
    //                     },
    //                     PREDICTIVE_DIALER: {
    //                         IS_SHOW: false,
    //                         action: {
    //                             add: false,
    //                             edit: false,
    //                             delete: false,
    //                             pause: false,
    //                             summery: false
    //                         }
    //                     }
    //                 }
    //             },
    //             calling_rates: {
    //                 IS_SHOW: false,
    //                 access: {
    //                     INBOUND_RATES: true,
    //                     OUTBOUND_RATES: true
    //                 }
    //             },
    //             virtual_numbers: {
    //                 access: {
    //                     VIRTUAL_NUMBER: {
    //                         IS_SHOW: true,
    //                         action: {
    //                             buy: true,
    //                             assign_number: false,
    //                             set_forwarding: false,
    //                             update_forwarding: false,
    //                             remove_forwarding: false
    //                         },
    //                         LOCAL: true,
    //                         TOLL_FREE: true
    //                     }
    //                 }
    //             },
    //             advance_call_management: {
    //                 access: {
    //                     REALTIME: false,
    //                     TRANSFER: true,
    //                     RECORDING: false,
    //                     CONFERENCE: false,
    //                     TRANSCRIPTION: false,
    //                     CALL_DIALER: false
    //                 }
    //             },
    //             // monitoring: {
    //             //     access: {
    //             //         ALL_CALLS: false,
    //             //         DEPARTMENT: false,
    //             //         CALL_QUEUE: false
    //             //     },
    //             //     action: {
    //             //         barge: false,
    //             //         wishper: false,
    //             //         listen: false,
    //             //         hangup: false
    //             //     }
    //             // },
    //             // contact: {
    //             //     IS_SHOW: false,
    //             //     action: {
    //             //         add: false,
    //             //         edit: false,
    //             //         delete: false
    //             //     }
    //             // }
    //         }
    //     } as FeatureFlags;
    // }
    // public async upsert(req: IRequestAdmin, res: Response) {
    //     const { uuid = null } = req.params as { uuid?: string };
    //     const validator = Joi.object({
    //         plan_name: Joi.string().required().min(3).max(40),
    //         inbound_ratecard_uuid: Joi.string().max(36).allow(null),
    //         outbound_ratecard_uuid: Joi.string().max(36).allow(null),
    //         free_calls: Joi.number().min(0).default(0),
    //         free_sms: Joi.number().min(0).default(0),
    //         call_countries: Joi.string().allow(null),
    //         description: Joi.string().allow(null),
    //         status: Joi.string().valid("A", "D").default("A"),
    //         custom_plan: Joi.string().valid("Yes", "No").default("Yes"),
    //     });
    //     const { error, value } = validator.validate(req.body) as {
    //         error: ValidationError;
    //         value: Record<string, any>;
    //     };
    //     if (error) {
    //         return this.sendError(res, error.details[0].message)
    //     }
    //     const planData: PlanCreationAttributes = {
    //         plan_name: value.plan_name ?? "Default Plan", // Provide a default
    //         inbound_ratecard_uuid: value.inbound_ratecard_uuid ?? null,
    //         outbound_ratecard_uuid: value.outbound_ratecard_uuid ?? null,
    //         free_calls: value.free_calls ?? 0,
    //         free_sms: value.free_sms ?? 0,
    //         call_countries: value.call_countries ?? null,
    //         description: value.description ?? null,
    //         status: value.status ?? "A",
    //         deleted_at: value.deleted_at ?? null,
    //         custom_plan: value.custom_plan ?? "No",
    //     };
    //     if (uuid) {
    //         await Plan.update(planData, { where: { uuid } })
    //     } else {
    //         await Plan.create(planData);
    //     }
    //     if (value.custom_plan === "No") {
    //         const data = await Plan.findAll({ where: { custom_plan: "No" } })
    //         const jsonData = JSON.stringify(data, null, 2);
    //         if (!fs.existsSync('documents')) {
    //             fs.mkdirSync('documents', { recursive: true }); // Create the folder if not exists
    //         }
    //         fs.writeFileSync("documents/plans.json", jsonData, "utf-8");
    //     }
    //     return this.sendSuccess(res, `Record ${uuid ? "updated" : "inserted"} successfully.`);
    // }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const plan = yield Plan_1.default.findOne({ where: { uuid } });
            if (plan) {
                yield plan.destroy(); // ✅ Triggers afterDestroy
            }
            return this.sendSuccess(res, "Record deleted successfully.");
        });
    }
    info(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const model = yield Plan_1.default.findOne({ where: { uuid }, attributes: { exclude: ['id'] } });
            if (!model)
                return this.sendError(res, "Record not found", null, 404);
            return this.sendSuccess(res, "Success", model);
        });
    }
    changeStatus(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, status } = req.params;
            // Validate incoming status
            if (!["A", "D"].includes((0, request_1.getString)(status))) {
                return this.sendError(res, "Invalid status value. Must be 'A' or 'D'.");
            }
            // Find the plan
            const model = yield Plan_1.default.findOne({
                where: { uuid },
                attributes: { exclude: ['id'] }
            });
            if (!model) {
                return this.sendError(res, "Plan not found", null, 404);
            }
            /* No cap on active plans: the pricing page decides what is shown and in
               what order (show_on_pricing / sort_order), and lays out any number of
               cards. The old cap of four only blocked the admin. */
            // Update status
            model.status = status;
            yield model.save();
            const action = status === "A" ? "activated" : "deactivated";
            return this.sendSuccess(res, `Plan ${action} successfully`);
        });
    }
    calculatePlanTax(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            try {
                const headerOrgId = (_a = request.headers) === null || _a === void 0 ? void 0 : _a["x-org-id"];
                const resolvedHeaderOrgId = typeof headerOrgId === "string" ? headerOrgId.trim() : "";
                let { plan_uuid, company_uuid, website_uuid, org_id, licenses, plan_duration, line1, country, city, state, postal_code, type } = request.body;
                const resolvedCompanyUuid = String((_c = company_uuid !== null && company_uuid !== void 0 ? company_uuid : (_b = request === null || request === void 0 ? void 0 : request.auth) === null || _b === void 0 ? void 0 : _b.company_uuid) !== null && _c !== void 0 ? _c : "").trim() || null;
                const resolvedWebsiteUuid = String((_f = (_d = website_uuid !== null && website_uuid !== void 0 ? website_uuid : org_id) !== null && _d !== void 0 ? _d : (_e = request === null || request === void 0 ? void 0 : request.auth) === null || _e === void 0 ? void 0 : _e.org_id) !== null && _f !== void 0 ? _f : resolvedHeaderOrgId).trim() || null;
                let taxResponse = yield CommonHelper_1.default.calculatePlanTax(plan_uuid, resolvedCompanyUuid, licenses, plan_duration, line1, country, city, state, postal_code, null, type, resolvedWebsiteUuid);
                return _super.sendSuccess.call(this, response, "Tax details retrieved successfully", taxResponse);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    customizePlan(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const { limit = 25, page = 1, search = null, sort_col = 'created_at', sort_dir = 'DESC', filter = [], } = request.body;
                const pageNo = Number(page) || 1;
                const offset = (pageNo - 1) * limit;
                const where = {};
                const include = [
                    {
                        model: PlanRequestAdminReply_1.default,
                        as: "admin_replies",
                        attributes: [
                            "uuid",
                            "plan_request_uuid",
                            "reply",
                            "created_at",
                            "updated_at"
                        ],
                        required: false
                    }
                ];
                if (search) {
                    where[sequelize_1.Op.or] = [
                        { email: { [sequelize_1.Op.like]: `%${search}%` } },
                        { contact: { [sequelize_1.Op.like]: `%${search}%` } },
                        { full_name: { [sequelize_1.Op.like]: `%${search}%` } },
                    ];
                }
                if (Array.isArray(filter) && filter.length) {
                    (0, filterHelper_1.applyCommonFilter)(where, include, filter);
                }
                const plans = yield PlanRequest_1.default.findAll({
                    where,
                    include,
                    order: [[sort_col, sort_dir]],
                    attributes: [
                        "uuid",
                        "website_uuid",
                        "full_name",
                        "email",
                        "contact",
                        "message",
                        "created_at",
                        "updated_at"
                    ]
                });
                // -------- Mongo Style Grouping --------
                const grouped = {};
                const toTime = (value) => {
                    const time = new Date(value).getTime();
                    return Number.isFinite(time) ? time : 0;
                };
                for (const item of plans) {
                    const data = item.toJSON();
                    const email = data.email;
                    if (!grouped[email]) {
                        grouped[email] = {
                            _id: email,
                            id: data.uuid,
                            email: data.email,
                            website_uuid: (_a = data.website_uuid) !== null && _a !== void 0 ? _a : null,
                            name: data.full_name,
                            contact_no: data.contact,
                            created_at: data.created_at,
                            updated_at: data.updated_at,
                            _latest_created_at: toTime(data.created_at),
                            _latest_updated_at: toTime(data.updated_at),
                            requests: []
                        };
                    }
                    else {
                        const candidateCreatedAt = toTime(data.created_at);
                        const candidateUpdatedAt = toTime(data.updated_at);
                        const currentCreatedAt = (_b = grouped[email]._latest_created_at) !== null && _b !== void 0 ? _b : 0;
                        const currentUpdatedAt = (_c = grouped[email]._latest_updated_at) !== null && _c !== void 0 ? _c : 0;
                        if (candidateCreatedAt > currentCreatedAt ||
                            (candidateCreatedAt === currentCreatedAt && candidateUpdatedAt > currentUpdatedAt)) {
                            grouped[email].id = data.uuid;
                            grouped[email].website_uuid = (_d = data.website_uuid) !== null && _d !== void 0 ? _d : null;
                            grouped[email].name = data.full_name;
                            grouped[email].contact_no = data.contact;
                            grouped[email].created_at = data.created_at;
                            grouped[email].updated_at = data.updated_at;
                            grouped[email]._latest_created_at = candidateCreatedAt;
                            grouped[email]._latest_updated_at = candidateUpdatedAt;
                        }
                    }
                    grouped[email].requests.push({
                        _id: data.uuid,
                        website_uuid: (_e = data.website_uuid) !== null && _e !== void 0 ? _e : null,
                        name: data.full_name,
                        contact_no: data.contact,
                        message: data.message,
                        reply: data.admin_replies || [],
                        created_at: data.created_at,
                        updated_at: data.updated_at
                    });
                }
                const rows = Object.values(grouped).map((row) => {
                    delete row._latest_created_at;
                    delete row._latest_updated_at;
                    return row;
                });
                const paginatedRows = rows.slice(offset, offset + limit);
                return _super.sendSuccess.call(this, response, globalResponse_1.default.SUCCESS, {
                    total: rows.length,
                    page: pageNo,
                    limit,
                    totalPages: Math.ceil(rows.length / limit),
                    rows: paginatedRows
                }, 200);
            }
            catch (err) {
                console.error(err);
                return _super.sendError.call(this, response, 'Unable to fetch plans', 500);
            }
        });
    }
    customizePlanReply(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request;
                const schema = joi_1.default.object({
                    uuid: joi_1.default.string().uuid().required(),
                    reply_message: joi_1.default.string().trim().min(1).required(),
                });
                const { error, value } = schema.validate(req.body);
                if (error) {
                    return _super.sendError.call(this, response, error.details[0].message, 422);
                }
                const { uuid, reply_message } = value;
                const planRequest = yield PlanRequest_1.default.findOne({ where: { uuid } });
                if (!planRequest) {
                    return _super.sendError.call(this, response, "Plan request not found", null, 404);
                }
                const planRequestWebsiteUuid = String((_a = planRequest.website_uuid) !== null && _a !== void 0 ? _a : "").trim();
                if (!planRequestWebsiteUuid) {
                    return _super.sendError.call(this, response, "website_uuid not found for plan request", null, 422);
                }
                const planRequestAdminReply = yield PlanRequestAdminReply_1.default.create({
                    plan_request_uuid: planRequest.uuid,
                    reply: reply_message,
                });
                let notificationPayloadData = {
                    type: 'customize_plan_reply',
                    email_notification: {
                        subject: `Regarding Your Custom Plan Request`,
                        body: 'CUSTOM_PLAN_REPLY_NOTIFICATION',
                        template: true,
                        data: {
                            name: planRequest.full_name,
                            reply_message: typeof reply_message === "string" ? reply_message : JSON.stringify(reply_message, null, 2),
                            year: new Date().getFullYear()
                        }
                    },
                    // socket_notification: {
                    //   data: {
                    //     name: `${userData.first_name} ${userData.last_name}`,
                    //     current_date: moment().format("YYYY-MM-DD"),
                    //   }
                    // },
                    sms_notification: null
                };
                SmsController_1.SmsController.sendNotificationByWebsiteUuid(notificationPayloadData, planRequest.email, planRequestWebsiteUuid, null, request).catch(err => {
                });
                return _super.sendSuccess.call(this, response, "Reply sent successfully", planRequestAdminReply, 200);
            }
            catch (error) {
                console.error("CustomizePlanReply Error:", error);
                return _super.sendError.call(this, response, error.message || "Something went wrong", 500);
            }
        });
    }
    customizePlanView(request, response) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid } = request.body;
                const planRequest = yield PlanRequest_1.default.findOne({ where: { uuid }, attributes: ['uuid', 'website_uuid', 'full_name', 'email', 'contact', 'message'] });
                return _super.sendSuccess.call(this, response, "Success", planRequest);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    addRoleBasedFeatures(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { role, features, plan_uuid } = request.body;
                const validRoles = ["SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
                if (!validRoles.includes(role.toUpperCase())) {
                    return _super.sendError.call(this, response, "Invalid role provided", null, 422);
                }
                const roledata = yield Role_1.default.findOne({ where: { name: role.toUpperCase() }, attributes: ['uuid'] });
                if (!roledata) {
                    return _super.sendError.call(this, response, "Role not found", null, 422);
                }
                const plan = yield Plan_1.default.findOne({ where: { uuid: plan_uuid }, attributes: ['uuid', 'plan_name'] });
                if (!plan) {
                    return _super.sendError.call(this, response, "Plan not found", null, 422);
                }
                const existing = yield RoleFeature_1.default.findOne({
                    where: {
                        plan_uuid,
                        role_uuid: roledata.uuid,
                    },
                });
                if (existing) {
                    yield existing.update({
                        permission: features,
                        description: `For ${role} (${plan.plan_name})`,
                    });
                }
                else {
                    yield RoleFeature_1.default.create({
                        plan_uuid,
                        role_uuid: roledata.uuid,
                        permission: features,
                        description: `For ${role} (${plan.plan_name})`,
                    });
                }
                const roleFeature = yield RoleFeature_1.default.findOne({
                    where: {
                        plan_uuid,
                        role_uuid: roledata.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "Success", roleFeature);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    getRoleBasedFeatures(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { role, plan_uuid } = request.query;
                const validRoles = ["SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
                if (!validRoles.includes(role.toUpperCase())) {
                    return _super.sendError.call(this, response, "Invalid role provided", null, 422);
                }
                const roledata = yield Role_1.default.findOne({ where: { name: role.toUpperCase() }, attributes: ['uuid'] });
                if (!roledata) {
                    return _super.sendError.call(this, response, "Role not found", null, 404);
                }
                const roleFeature = yield RoleFeature_1.default.findOne({
                    where: {
                        plan_uuid: plan_uuid,
                        role_uuid: roledata.uuid,
                    },
                });
                return _super.sendSuccess.call(this, response, "Success", roleFeature);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
    getCountryMinutesRate(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { price, alpha2code, ratecard_uuid, type } = req.body;
                const usesSmsRates = type === "sms" || type === "fax" || type === "mms";
                const model = usesSmsRates ? SmsRate_1.default : CallRate_1.default;
                const perUnitAlias = type === "sms"
                    ? "sms_per_unit"
                    : type === "fax"
                        ? "fax_per_unit"
                        : type === "mms"
                            ? "mms_per_unit"
                            : "minutes_per_unit";
                const rateDetails = yield model.findAll({
                    attributes: [
                        "ratecard_uuid",
                        "alpha2code",
                        "country_name",
                        "type",
                        [(0, sequelize_1.fn)("MIN", (0, sequelize_1.col)("country_prefix")), "country_prefix"],
                        [(0, sequelize_1.literal)(`CEIL(${Number(price)} / NULLIF(MAX(rate), 0))`), perUnitAlias],
                        [(0, sequelize_1.fn)("MAX", (0, sequelize_1.col)("rate")), "rate"]
                    ],
                    where: Object.assign(Object.assign({ ratecard_uuid }, (usesSmsRates && { service: String(type).toUpperCase() })), { alpha2code: {
                            [sequelize_1.Op.in]: alpha2code
                        } }),
                    group: ["type", "country_name", "alpha2code", "ratecard_uuid"],
                    order: [["country_name", "ASC"]],
                    raw: true
                });
                return _super.sendSuccess.call(this, res, "Success", rateDetails);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message);
            }
        });
    }
}
exports.default = PlansController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
/*MCM_BACK_OFFICE_API_CUT 22b8deea0512*/
