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
const TenantApiService_1 = require("../../services/TenantApiService");
const CampaignApiService_1 = require("../../services/CampaignApiService");
const User_1 = __importDefault(require("../../models/User"));
const Site_1 = __importDefault(require("../../models/Site"));
const Role_1 = __importDefault(require("../../models/Role"));
const CustomRole_1 = __importDefault(require("../../models/CustomRole"));
const RoleFeature_1 = __importDefault(require("../../models/RoleFeature"));
const sequelize_1 = require("sequelize");
class TenantForwardingActionController extends BaseController_1.default {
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
    list(req, res) {
        const _super = Object.create(null, {
            getCountryInfo: { get: () => super.getCountryInfo }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { db_name, plan_uuid, company_uuid } = req.auth;
            const body = req.body;
            try {
                const { limit = 100, page = 1, sort, site_uuid, type, search } = body;
                const offset = (page - 1) * limit;
                if (type == "EXTENSION" || type == "VOICEMAIL") {
                    let where = {};
                    if (site_uuid) {
                        const validateSite = yield Site_1.default.findOne({
                            where: { uuid: site_uuid },
                        });
                        if (!validateSite) {
                            return res.status(422).json({ message: "Invalid Site ID" });
                        }
                        where = {
                            site_uuid,
                            company_uuid,
                        };
                        if (search) {
                            const searchTerm = search.trim();
                            where = {
                                site_uuid,
                                company_uuid,
                                [sequelize_1.Op.or]: [
                                    { email: { [sequelize_1.Op.like]: `%${searchTerm}%` } },
                                    { extension: { [sequelize_1.Op.like]: `%${searchTerm}%` } },
                                    {
                                        [sequelize_1.Op.or]: [
                                            sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${searchTerm}%` }),
                                            sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("last_name"), " ", sequelize_1.Sequelize.col("first_name")), { [sequelize_1.Op.like]: `%${searchTerm}%` }),
                                        ],
                                    },
                                ],
                            };
                        }
                    }
                    const queryObject = {
                        where,
                        include: [
                            {
                                model: Role_1.default,
                                as: "role_data",
                                required: false,
                                include: [
                                    {
                                        model: RoleFeature_1.default,
                                        as: "plan_role_feature",
                                        where: { plan_uuid: plan_uuid },
                                        required: false,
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
                        limit,
                        offset,
                        order: [[(_a = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _a !== void 0 ? _a : "created_at", (_b = sort === null || sort === void 0 ? void 0 : sort.desc) !== null && _b !== void 0 ? _b : "desc"]],
                    };
                    let { count, rows } = yield User_1.default.findAndCountAll(queryObject);
                    if (rows.length > 0) {
                        rows = yield Promise.all(rows.map((user) => __awaiter(this, void 0, void 0, function* () {
                            var _a, _b;
                            const userData = user.toJSON();
                            if ((_b = (_a = userData === null || userData === void 0 ? void 0 : userData.role_data) === null || _a === void 0 ? void 0 : _a.plan_role_feature) === null || _b === void 0 ? void 0 : _b.permission) {
                                userData.role_data.permission = userData.role_data.plan_role_feature.permission;
                                delete userData.role_data.plan_role_feature;
                            }
                            const country_info = yield _super.getCountryInfo.call(this, userData.phone);
                            return Object.assign(Object.assign({}, userData), { country_info });
                        })));
                    }
                    const totalPages = Math.ceil(count / limit);
                    let response = {
                        success: true,
                        data: {
                            message: "Success",
                            result: {
                                limit,
                                currentPage: page,
                                totalItems: count,
                                totalPages,
                                rows,
                            },
                        },
                    };
                    return res.status(200).json(response);
                }
                // Call the tenant API using the service
                if (type == "DEPARTMENT" || type == "IVR") {
                    const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "forwarding-action/type", // Tenant API endpoint
                    "POST", body, // Data if it's a POST request
                    req === null || req === void 0 ? void 0 : req.auth);
                    return res.status(200).json(tenantApiResponse.data);
                }
                if (type == "QUEUE") {
                    const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/list", "POST", body, req === null || req === void 0 ? void 0 : req.auth);
                    return res.status(200).json(campaignApiResponse.data);
                }
                // Handle the response (pass it back to client)
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Handle tenant API-specific errors
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service,
                    });
                }
                else if (error instanceof CampaignApiService_1.CampaignApiError) {
                    return res.status(error.statusCode).json({
                        message: error.message,
                        service: error === null || error === void 0 ? void 0 : error.service,
                    });
                }
                else {
                    // Handle generic errors
                    return res.status(500).json({ message: "Something went wrong" });
                }
            }
        });
    }
}
exports.default = TenantForwardingActionController;
