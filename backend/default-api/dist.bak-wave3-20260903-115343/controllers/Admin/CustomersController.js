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
const sequelize_1 = require("sequelize");
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const User_1 = __importDefault(require("../../models/User"));
const joi_1 = __importDefault(require("joi"));
const Plan_1 = __importDefault(require("../../models/Plan"));
const Company_1 = __importDefault(require("../../models/Company"));
const TempUser_1 = __importDefault(require("../../models/TempUser"));
const emailHelper_1 = require("../../helpers/emailHelper");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const fs_1 = __importDefault(require("fs"));
class CustomersController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
        this.removeInvited = this.removeInvited.bind(this);
        this.info = this.info.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { page = "1", search = null, filter = [], sort_col = "id", sort_dir = "DESC", } = req.body;
            const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const filters = Array.isArray(filter) ? filter : [];
            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign({ role: "ADMIN" }, (search && {
                    [sequelize_1.Op.and]: [
                        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("CONCAT", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${search}%` }),
                    ],
                })), (filters.length > 0 && {
                    [sequelize_1.Op.and]: filters.map(({ key, value }) => {
                        if (key === "name") {
                            return {
                                [sequelize_1.Op.or]: [
                                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("CONCAT", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${value}%` }),
                                ],
                            };
                        }
                        if (typeof value === "object" && value) {
                            return { [key]: value }; // Handling { label, value } objects
                        }
                        return { [key]: value };
                    }),
                })),
                include: [
                    {
                        model: Company_1.default,
                        as: "company", // Ensure this matches the association in your models
                        attributes: [
                            "uuid",
                            "name",
                            "address",
                            "city",
                            "state",
                            "country",
                            "postal_code",
                        ], // Select only necessary fields
                        include: [
                            {
                                model: Plan_1.default,
                                as: "plan",
                                attributes: [
                                    "uuid",
                                    "plan_name",
                                ], // Fetch plan details
                            },
                        ],
                    },
                ],
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["id", "password"], // Exclude company_uuid from the result
                },
            };
            // Execute query
            const model = yield User_1.default.findAndCountAll(queryOptions);
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            /**
             * @type {validator} - schema to check the params are in proper format
             * @returns {error,value}
             */
            var _a, _b, _c;
            const upsertUserValidator = joi_1.default.object({
                uuid: joi_1.default.string().optional(),
                first_name: joi_1.default.string().required().min(3).max(20),
                last_name: joi_1.default.string().required().min(1).max(20),
                phone: joi_1.default.string().required().max(15),
                email: joi_1.default.alternatives().conditional("uuid", {
                    is: joi_1.default.exist(),
                    then: joi_1.default.string().email().max(60).optional(),
                    otherwise: joi_1.default.string().email().max(60).required(),
                }),
                company_name: joi_1.default.string().required().max(100),
                company_address: joi_1.default.string().required().max(100),
                city: joi_1.default.string().required().min(3).max(35),
                state: joi_1.default.string().required().min(3).max(35),
                country: joi_1.default.string().required().min(3).max(35),
                postal_code: joi_1.default.string().required().min(4).max(10),
                plan_uuid: joi_1.default.string().required(),
            });
            const { error, value } = upsertUserValidator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message, 422);
            }
            const { uuid = null, first_name, last_name, phone, email, company_name, company_address, city, state, country, postal_code, plan_uuid, } = value;
            /**
             * Duplicate email check in temp_users table
             * @returns {Object} - An object indicating whether the email already exists or not.
             */
            if (!uuid) {
                const tempEmailCheck = yield TempUser_1.default.findOne({ where: { email } });
                if (tempEmailCheck) {
                    // Email duplciate
                    return this.sendError(res, "Email already exists in invited users.");
                }
                /**
                 * Duplicate email check in users table
                 * @returns {Object} - An object indicating whether the email already exists or not.
                 */
                const emailCheck = yield User_1.default.findOne({ where: { email } });
                if (emailCheck) {
                    // Email duplciate
                    return this.sendError(res, "Email already exists.");
                }
            }
            /***
             * Check if, given plans exists
             * @return {Object} - means the plan exists.
             */
            const planCheck = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
            if (!planCheck) {
                // Plan not found
                return this.sendError(res, "Plan not found.");
            }
            if (uuid) {
                yield TempUser_1.default.update({
                    first_name,
                    last_name,
                    phone,
                    company_name,
                    company_address,
                    city,
                    state,
                    country,
                    postal_code,
                    plan_uuid,
                }, { where: { uuid }, returning: true });
            }
            else {
                /**
                 * INSERT CASE
                 * @return {SUCCESS|ERROR}
                 */
                const newUser = yield TempUser_1.default.create({
                    first_name,
                    last_name,
                    phone,
                    email,
                    company_name,
                    company_address,
                    city,
                    state,
                    country,
                    postal_code,
                    plan_uuid,
                });
                const orgId = (_b = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.org_id) !== null && _b !== void 0 ? _b : "";
                const requestWebsiteUrl = String((_c = req.headers.origin) !== null && _c !== void 0 ? _c : "");
                const getWebsiteUrl = orgId
                    ? yield CommonHelper_1.default.getWebsiteUrl(orgId)
                    : requestWebsiteUrl;
                const _websiteUrl = `${getWebsiteUrl}/invitation/${newUser.uuid}`;
                (0, emailHelper_1.sendEmail)({
                    email,
                    subject: "Welcome Email",
                    template_data: { url: _websiteUrl, email },
                    template: "invitation",
                })
                    .then((_response) => {
                })
                    .catch((error) => {
                });
            }
            if (!fs_1.default.existsSync("documents")) {
                fs_1.default.mkdirSync("documents", { recursive: true }); // Create the folder if not exists
            }
            const data = yield TempUser_1.default.findAll({
                attributes: [
                    "uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "company_name",
                    "company_address",
                    "plan_uuid",
                    ["city", "company_city"],
                    ["state", "company_state"],
                    ["country", "company_country"],
                    ["postal_code", "company_postal_code"],
                ],
            });
            const jsonData = JSON.stringify(data, null, 2);
            fs_1.default.writeFileSync("documents/temp_users.json", jsonData, "utf-8");
            return this.sendSuccess(res, "Customer created successfully");
        });
    }
    // public async update(req: IRequestAdmin, res: Response): Promise<Object> {
    // }
    invited(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { page = "1", search = null, sort_col = "id", sort_dir = "DESC", filter = [], } = req.body;
            const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const filters = Array.isArray(filter) ? filter : [];
            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign({}, (search && {
                    [sequelize_1.Op.and]: [
                        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("CONCAT", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${search}%` }),
                    ],
                })), (filters.length > 0 && {
                    [sequelize_1.Op.and]: filters.map(({ key, value }) => {
                        if (key === "name") {
                            return {
                                [sequelize_1.Op.or]: [
                                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("CONCAT", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${value}%` }),
                                ],
                            };
                        }
                        return { [key]: value };
                    }),
                })),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["id"], // Exclude company_uuid from the result
                },
            };
            // Execute query
            let model = yield TempUser_1.default.findAndCountAll(queryOptions);
            model = yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") });
            // Return the result
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, model);
        });
    }
    removeInvited(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield TempUser_1.default.destroy({ where: { uuid } });
            // Stripe disable still needs to be done
            return this.sendSuccess(res, "Invited User deleted successfully");
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield User_1.default.destroy({ where: { uuid } });
            // Stripe disable still needs to be done
            return this.sendSuccess(res, "Customer deleted successfully");
        });
    }
    info(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const user = yield User_1.default.findOne({ where: { uuid } });
            return this.sendSuccess(res, "Customer get successfully", user);
        });
    }
}
exports.default = CustomersController;
