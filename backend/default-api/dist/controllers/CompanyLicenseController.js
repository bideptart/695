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
const responseHelper_1 = require("../helpers/responseHelper");
const BaseController_1 = __importDefault(require("./BaseController"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const paginate_1 = require("../utils/paginate");
const sequelize_1 = require("sequelize");
const CompanyLicense_1 = __importDefault(require("../models/CompanyLicense"));
class CompanyLicenseController extends BaseController_1.default {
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
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", } = req.body;
            const limit = parseInt(length, 25) || 25;
            const offset = (parseInt(page, 25) - 1) * limit;
            // Build query options
            const queryOptions = {
                where: Object.assign({ company_uuid }, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["company_uuid"], // Exclude company_uuid from the result
                },
            };
            const companyLicense = yield CompanyLicense_1.default.findAndCountAll(queryOptions);
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, companyLicense, { limit, page: parseInt(page) }), 200);
        });
    }
}
exports.default = CompanyLicenseController;
