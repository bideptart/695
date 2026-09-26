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
const Site_1 = __importDefault(require("../../models/Site"));
const paginate_1 = require("../../utils/paginate");
const joi_1 = __importDefault(require("joi"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const inputSecurity_1 = require("../../utils/inputSecurity");
class SiteController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { length = '25', page = '1', search = null, sort_col = "id", sort_dir = "DESC", filter = [] } = req.body;
            const { company_uuid } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : '25') || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const where = { company_uuid };
            if (search) {
                Object.assign(where, CommonHelper_1.default.buildSearch(search, [
                    'name',
                    'address',
                    'country',
                    'city',
                    'state',
                    'email',
                    'phone',
                ]));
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
            const sites = yield Site_1.default.findAndCountAll(queryOptions);
            // Return the result
            return this.sendSuccess(res, "Success", yield (0, paginate_1.paginate)(req, sites, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const { uuid = null } = req.params;
            const validator = joi_1.default.object({
                name: joi_1.default.string().optional().min(3).max(40).custom((value, helpers) => {
                    if ((0, inputSecurity_1.hasHtmlMarkup)(value)) {
                        return helpers.error("string.html");
                    }
                    return value.trim();
                }).messages({
                    "string.html": "Site name cannot contain HTML markup.",
                }),
                address: joi_1.default.string().optional(),
                city: joi_1.default.string().optional(),
                state: joi_1.default.string().optional(),
                country: joi_1.default.string().optional(),
                postal_code: joi_1.default.string().optional()
            });
            const { error, value } = validator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message);
            }
            if (uuid) {
                yield Site_1.default.update(value, { where: { uuid, company_uuid } });
            }
            else {
                const siteData = {
                    company_uuid: company_uuid,
                    name: value === null || value === void 0 ? void 0 : value.name,
                    address: value === null || value === void 0 ? void 0 : value.address,
                    city: value === null || value === void 0 ? void 0 : value.city,
                    state: value === null || value === void 0 ? void 0 : value.state,
                    country: value === null || value === void 0 ? void 0 : value.country,
                    postal_code: value === null || value === void 0 ? void 0 : value.postal_code,
                    caller_id_type: (_a = value === null || value === void 0 ? void 0 : value.caller_id_type) !== null && _a !== void 0 ? _a : "CUSTOM",
                };
                yield Site_1.default.create(siteData);
            }
            return this.sendSuccess(res, `Record ${uuid ? "updated" : "inserted"} successfully.`);
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield Site_1.default.destroy({ where: { uuid } });
            return this.sendSuccess(res, "Record deleted successfully.");
        });
    }
}
exports.default = SiteController;
