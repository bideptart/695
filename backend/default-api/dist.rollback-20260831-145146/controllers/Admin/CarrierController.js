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
const Provider_1 = __importDefault(require("../../models/Admin/Provider"));
const sequelize_1 = require("sequelize");
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
class CarrierController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { length = "25", page = "1", search = null, sort_col = "providerID", sort_dir = "DESC", } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : "25") || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            // Build query options
            const queryOptions = {
                where: Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["providerID"], // Exclude company_uuid from the result
                },
            };
            // Execute query
            const model = yield Provider_1.default.findAndCountAll(queryOptions);
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
}
exports.default = CarrierController;
