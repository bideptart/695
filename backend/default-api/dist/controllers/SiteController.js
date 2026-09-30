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
const Site_1 = __importDefault(require("../models/Site"));
const SiteValidator_1 = __importDefault(require("../validators/SiteValidator"));
const sequelize_1 = require("sequelize");
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const paginate_1 = require("../utils/paginate");
const User_1 = __importDefault(require("../models/User"));
class SiteController extends BaseController_1.default {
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
            // Execute query
            const sites = yield Site_1.default.findAndCountAll(queryOptions);
            // Return the result
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, sites, { limit, page: parseInt(page) }), 200);
        });
    }
    upsert(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = SiteValidator_1.default.validate(req.body);
            const { company_uuid } = req.auth;
            const { uuid = null } = req.params;
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message, 422);
            }
            let site;
            const { name, address, state, city, country, caller_id_type, caller_id_name, postal_code, timezone, } = value; // time_format, language, greeting_language, regional_format, business_hour_type, business_hour_value
            const existingSite = yield Site_1.default.findOne({
                where: { name, address, postal_code },
            });
            if (!uuid && existingSite) {
                return _super.sendError.call(this, res, "A site with the same name, address, and postal code already exists.", 422);
            }
            if (uuid) {
                site = yield Site_1.default.update({
                    name,
                    address,
                    state,
                    city,
                    country,
                    caller_id_type,
                    caller_id_name,
                    postal_code,
                    timezone,
                }, { where: { uuid }, returning: true });
            }
            else {
                site = yield Site_1.default.create({
                    name,
                    address,
                    state,
                    city,
                    country,
                    company_uuid,
                    caller_id_type,
                    caller_id_name,
                    postal_code,
                    timezone,
                });
            }
            return (0, responseHelper_1.sendSuccess)(res, uuid ? globalResponse_1.default.UPDATE : globalResponse_1.default.INSERT, site, 201);
        });
    }
    rDelete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield Site_1.default.destroy({ where: { uuid } });
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS);
        });
    }
    siteUserList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", type = "outbound", site_uuid, } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : "25") || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const queryOptions = {
                where: {
                    site_uuid: site_uuid,
                    company_uuid: (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid,
                },
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : []
            };
            // Execute query
            const response = yield User_1.default.findAndCountAll(queryOptions);
            if (response) {
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, response, { limit, page: parseInt(page) }), 200);
            }
        });
    }
}
exports.default = SiteController;
