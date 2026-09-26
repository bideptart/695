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
const Payment_1 = __importDefault(require("../../models/Payment"));
const User_1 = __importDefault(require("../../models/User"));
const Billing_1 = __importDefault(require("../../models/Billing"));
const Company_1 = __importDefault(require("../../models/Company"));
const SummaryLogsService_1 = require("../../services/SummaryLogsService");
const filterHelper_1 = require("../../helpers/filterHelper");
const searchFiltersGlobal_1 = require("../../utils/searchFiltersGlobal");
const Plan_1 = __importDefault(require("../../models/Plan"));
const Organisation_1 = __importDefault(require("../../models/Admin/Organisation"));
class BillingsController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.remove = this.remove.bind(this);
        this.info = this.info.bind(this);
    }
    listOLD(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { page = "1", search = null, sort_col = "id", sort_dir = "DESC", filter = [], log_key = null, } = req.body;
            const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const filters = Array.isArray(filter) ? filter : [];
            // Build query options
            const queryOptions = {
                limit,
                offset,
                attributes: [
                    'bill_no',
                    'paid_date',
                    'mode',
                    'type',
                    'amount',
                    'total_amount',
                    'uuid',
                    'user_uuid',
                    'company_uuid',
                    'desc'
                ],
                include: [
                    {
                        model: User_1.default,
                        as: "user",
                        attributes: [
                            // 'first_name',
                            // 'last_name',
                            'email',
                            [sequelize_1.Sequelize.literal("CONCAT(`user`.`first_name`, ' ', `user`.`last_name`)"), 'name']
                        ],
                        required: false
                    },
                    {
                        model: Company_1.default,
                        as: "company_details",
                        attributes: ['name'],
                        required: false
                    }
                ],
                where: Object.assign(Object.assign({}, (search && {
                    where: sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('CONCAT', sequelize_1.Sequelize.col('user.first_name'), ' ', sequelize_1.Sequelize.col('user.last_name')), {
                        [sequelize_1.Op.like]: `%${search}%`
                    })
                })), (filters.length > 0 && {
                    [sequelize_1.Op.and]: filters.map(({ key, value }) => {
                        if (key == "amount") {
                            return sequelize_1.Sequelize.where(sequelize_1.Sequelize.literal("amount / 100"), { [sequelize_1.Op.eq]: parseFloat(value) });
                        }
                        if (key == "name") {
                            return sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("CONCAT", sequelize_1.Sequelize.col("user.first_name"), " ", sequelize_1.Sequelize.col("user.last_name")), { [sequelize_1.Op.like]: `%${value}%` });
                        }
                        if (key == "company_name") {
                            return sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("CONCAT", sequelize_1.Sequelize.col("company_details.name"), " "), { [sequelize_1.Op.like]: `%${value}%` });
                        }
                        if (key == "date") {
                            if (typeof value === 'object' && value && 'from' in value && 'to' in value) {
                                const dateRange = value;
                                return {
                                    paid_date: {
                                        [sequelize_1.Op.between]: [new Date(dateRange.from), new Date(dateRange.to)],
                                    }
                                };
                            }
                            return {};
                        }
                        return { [key]: value };
                    })
                })),
                order: sort_col ? [[sort_col, sort_dir]] : [],
            };
            //summery logs
            const { logs, specs } = yield (0, SummaryLogsService_1.billingSummaryLogs)(Billing_1.default);
            const model = yield Billing_1.default.findAndCountAll(queryOptions);
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, Object.assign({ logs }, (yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }))), 200);
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { page = "1", search = null, sort_col = "id", sort_dir = "DESC", filter = [], log_key = null, value = null, // Added value for log_key filtering
            listType = null, // Added listType for filtering based on status or type
             } = req.body;
            const { org_id } = req === null || req === void 0 ? void 0 : req.auth;
            if (!org_id) {
                return this.sendError(res, "organisation headers missing");
            }
            const org = yield Organisation_1.default.findOne({
                where: { uuid: org_id },
                attributes: ['source_name'],
                raw: true
            });
            if (!org) {
                return this.sendError(res, "invalid organisation id");
            }
            const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const where = {
                "type": {
                    [sequelize_1.Op.in]: [
                        'Refund',
                        'DID Charges',
                        'DID Monthly Charges',
                        'TOPUP',
                        'DID Renew',
                        'Plan Renew',
                        'License Purchase',
                        'Plan Payment',
                        'DID Purchase',
                    ]
                }
            }; // Base where condition to exclude TOPUP transactions
            if (listType === 'completed') {
                where.status = 'Completed';
            }
            else if (listType === 'pending') {
                where.status = 'Pending';
            }
            else if (listType === 'failed') {
                where.status = 'Failed';
            }
            else if (listType === 'refund') {
                where.status = 'Refunded';
            }
            if (search) {
                (0, searchFiltersGlobal_1.globalSearchFilterBilling)(search, where);
            }
            const include = [
                {
                    model: User_1.default,
                    as: "user",
                    attributes: [
                        'email',
                        [sequelize_1.Sequelize.literal("CONCAT(`user`.`first_name`, ' ', `user`.`last_name`)"), 'name']
                    ],
                    required: false
                },
                {
                    model: Company_1.default,
                    as: "company_details",
                    attributes: ['name'],
                    required: false
                }
            ];
            if (Array.isArray(filter) && filter.length) {
                (0, filterHelper_1.applyCommonFilter)(where, include, filter);
            }
            const companies = yield Company_1.default.findAll({
                where: { website_uuid: org_id },
                attributes: ['uuid']
            });
            const companyUuids = companies.map(c => c.get('uuid'));
            const { logs, specs } = yield (0, SummaryLogsService_1.billingSummaryLogs)(Billing_1.default);
            const finalWhere = Object.assign(Object.assign(Object.assign({ company_uuid: companyUuids }, where), (log_key && specs[log_key] ? specs[log_key] : {})), (log_key === 'plan_uuid' && value ? { plan_uuid: value } : {}));
            const queryOptions = {
                where: finalWhere,
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: ['bill_no',
                    'paid_date',
                    'mode',
                    'type',
                    'amount',
                    'total_amount',
                    'uuid',
                    'user_uuid',
                    'company_uuid',
                    'desc', 'status', 'plan_uuid'],
                include,
            };
            const model = yield Billing_1.default.findAndCountAll(queryOptions);
            const planBreakdown = yield Billing_1.default.findAll({
                attributes: [
                    'plan_uuid',
                    [sequelize_1.Sequelize.fn('COUNT', sequelize_1.Sequelize.col('Billing.plan_uuid')), 'count'],
                    [sequelize_1.Sequelize.fn('SUM', sequelize_1.Sequelize.col('total_amount')), 'total_amount_sum']
                ],
                where: {
                    plan_uuid: {
                        [sequelize_1.Op.ne]: 0
                    },
                },
                include: [
                    {
                        model: Plan_1.default,
                        as: 'plan',
                        attributes: ['plan_name', 'cost'],
                        // required: true, // 🔥 Only include companies with existing Plan inner join
                    }
                ],
                group: ['Billing.plan_uuid', 'plan.plan_name']
            });
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, Object.assign({ logs, planBreakdown }, (yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }))), 200);
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield Payment_1.default.destroy({ where: { uuid } });
            return this.sendSuccess(res, "Record deleted successfully.");
        });
    }
    info(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const model = yield Payment_1.default.findOne({ where: { uuid } });
            return this.sendSuccess(res, "Success", model);
        });
    }
}
exports.default = BillingsController;
