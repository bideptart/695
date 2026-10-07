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
const sequelize_1 = require("sequelize");
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const paginate_1 = require("../utils/paginate");
const BaseController_1 = __importDefault(require("./BaseController"));
const Billing_1 = __importDefault(require("../models/Billing"));
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const PaymentDispute_1 = __importDefault(require("../models/PaymentDispute"));
class BillingController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { page = "1", search = null, sort_col = "id", sort_dir = "DESC", filter = [], filter_date = [] } = req.body;
            const { uuid, company_uuid } = req.auth;
            const limit = parseInt((_a = req.body.limit) !== null && _a !== void 0 ? _a : "25"); // Directly parsing req.body.limit
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            let where = { company_uuid };
            /*MCM_NUMBERS_ROUND3_V1*/
            /* The same as the numbers list: { key: "company_uuid", value: "" }
               answered every company's payments. The filter may name only a
               column of the bill that is searched by (helpers/exposure:
               listFilter, BILLING_LIST_COLUMNS - the portal sends bill_no). */
            {
                require("../helpers/exposure").listFilter(filter, require("../helpers/exposure").BILLING_LIST_COLUMNS).forEach(({ key, value }) => {
                    where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                });
            }
            if ((filter_date === null || filter_date === void 0 ? void 0 : filter_date.from) && (filter_date === null || filter_date === void 0 ? void 0 : filter_date.to)) {
                where["created_at"] = {
                    [sequelize_1.Op.between]: [
                        `${filter_date.from} 00:00:00`,
                        `${filter_date.to} 23:59:59`,
                    ],
                };
            }
            const include = [
                {
                    model: DIDNumber_1.default,
                    as: "did_detail",
                    attributes: ['did_number'],
                    required: false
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
                }
            ];
            // Build query options
            const queryOptions = {
                limit,
                offset,
                where,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The columns the billing screens read, and no others
                   (helpers/exposure: BILLING_LIST_SHOWN). Every column of the
                   payment was answered - the provider's charge id and
                   payment-method id, the address it was paid from - to any
                   member of the company. */
                attributes: [...require("../helpers/exposure").BILLING_LIST_SHOWN],
                include
            };
            // Execute query
            const model = yield Billing_1.default.findAndCountAll(Object.assign({}, queryOptions));
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
}
exports.default = BillingController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
