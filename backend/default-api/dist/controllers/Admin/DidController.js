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
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const BaseController_1 = __importDefault(require("../BaseController"));
const joi_1 = __importDefault(require("joi"));
const sequelize_1 = require("sequelize");
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const Site_1 = __importDefault(require("../../models/Site"));
const User_1 = __importDefault(require("../../models/User"));
const Company_1 = __importDefault(require("../../models/Company"));
const filterHelper_1 = require("../../helpers/filterHelper");
const utils_1 = require("../../utils");
const SummaryLogsService_1 = require("../../services/SummaryLogsService");
const searchFiltersGlobal_1 = require("../../utils/searchFiltersGlobal");
const DIDPackageCost_1 = __importDefault(require("../../models/DIDPackageCost"));
const Country_1 = __importDefault(require("../../models/Country"));
const didPackage_1 = require("../../constants/didPackage");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const DidwwService_1 = require("../../services/DidwwService");
const DidCountryModel_1 = __importDefault(require("../../models/Admin/DidCountryModel"));
const Organisation_1 = __importDefault(require("../../models/Admin/Organisation"));
const DeletedDIDNumber_1 = __importDefault(require("../../models/DeletedDIDNumber"));
class DidController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.companyDidList = this.companyDidList.bind(this);
        // this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
        this.addPackage = this.addPackage.bind(this);
        this.listPackage = this.listPackage.bind(this);
        this.updatePackageStatus = this.updatePackageStatus.bind(this);
        this.updatePackage = this.updatePackage.bind(this);
        this.isExistDIDCost = this.isExistDIDCost.bind(this);
        this.addDID = this.addDID.bind(this);
        this.unassignedDIDList = this.unassignedDIDList.bind(this);
        this.releasedNumberList = this.releasedNumberList.bind(this);
        this.getInventoryLevels = this.getInventoryLevels.bind(this);
        this.getInventoryList = this.getInventoryList.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { limit = 25, page = 1, search = null, sort_col = "id", sort_dir = "DESC", filter = [], company_uuid, log_key = null, listType = null, } = req.body;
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
            const parsedLimit = parseInt(limit);
            const pageNumber = parseInt(page);
            const offset = (pageNumber - 1) * parsedLimit;
            const where = {};
            if (company_uuid) {
                where.company_uuid = company_uuid;
                // where.created_by = {
                //     [Op.ne]: req.auth?.uuid ?? ""
                // }
            }
            if (listType === 'unassigned') {
                where.user_uuid = null;
                where.created_by = (_b = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "";
            }
            const companyInclude = {
                model: Company_1.default,
                as: 'company_details',
                attributes: ['name'],
                required: false,
            };
            if (search) {
                where[sequelize_1.Op.or] = [
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('did_name')), {
                        [sequelize_1.Op.like]: `%${search.toLowerCase()}%`
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('did_number')), {
                        [sequelize_1.Op.like]: `%${search.toLowerCase()}%`
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('user_details.first_name')), {
                        [sequelize_1.Op.like]: `%${search.toLowerCase()}%`
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn('LOWER', sequelize_1.Sequelize.col('user_details.last_name')), {
                        [sequelize_1.Op.like]: `%${search.toLowerCase()}%`
                    }),
                ];
            }
            const include = [
                {
                    model: Site_1.default,
                    as: 'site_data',
                    attributes: ['name'],
                },
                companyInclude,
                {
                    model: User_1.default,
                    as: 'user_details',
                    attributes: ['first_name', 'last_name'],
                },
            ];
            if (Array.isArray(filter) && filter.length) {
                (0, filterHelper_1.applyCommonFilter)(where, include, filter);
            }
            const companies = yield Company_1.default.findAll({
                where: { website_uuid: org_id },
                attributes: ['uuid']
            });
            const companyUuids = company_uuid ? [company_uuid] : companies.map(c => c.get('uuid'));
            const { logs, specs } = yield (0, SummaryLogsService_1.didSummaryLogs)(DIDNumber_1.default, companyUuids);
            const finalWhere = Object.assign(Object.assign(Object.assign({}, where), { company_uuid: companyUuids }), (log_key && specs[log_key] ? specs[log_key] : {}));
            const result = yield DIDNumber_1.default.findAndCountAll({
                where: finalWhere,
                limit: parsedLimit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: [
                    'did_number',
                    'uuid',
                    'company_uuid',
                    'site_uuid',
                    'user_uuid',
                    'created_by',
                    'forward_call_actions',
                    'buy_date',
                    'renewal_date',
                    'did_name',
                    'did_country',
                    'did_type',
                    'did_state',
                    'monthly_cost'
                ],
                include,
                distinct: true,
            });
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, Object.assign({ logs }, (yield (0, paginate_1.paginate)(req, result, {
                limit: parsedLimit,
                page: pageNumber,
            }))), 200);
        });
    }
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
    //         await DIDNumber.update(planData, { where: { uuid } })
    //     } else {
    //         await DIDNumber.create(planData);
    //     }
    //     if (value.custom_plan === "No") {
    //         const data = await DIDNumber.findAll({ where: { custom_plan: "No" } })
    //         const jsonData = JSON.stringify(data, null, 2);
    //         if (!fs.existsSync('documents')) {
    //             fs.mkdirSync('documents', { recursive: true }); // Create the folder if not exists
    //         }
    //         fs.writeFileSync("documents/Did.json", jsonData, "utf-8");
    //     }
    //     return this.sendSuccess(res, `Record ${uuid ? "updated" : "inserted"} successfully.`);
    // }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const didRecord = yield DIDNumber_1.default.findOne({
                where: { uuid },
                attributes: ['did_number']
            });
            if (!didRecord) {
                return this.sendError(res, "DID record not found.");
            }
            const response = yield DIDNumber_1.default.destroy({ where: { uuid } });
            if (!response) {
                return this.sendError(res, "Unable to delete DID record.");
            }
            return this.sendSuccess(res, "Record deleted successfully.");
        });
    }
    companyDidList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.params;
            const did = yield DIDNumber_1.default.findAll({
                where: { company_uuid },
                attributes: [
                    'did_number',
                    'uuid',
                    'company_uuid',
                    'did_name',
                    'did_country',
                    'did_type'
                ]
            });
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, did, 200);
        });
    }
    releasedNumberList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { limit = 25, page = 1, search = null, sort_col = "id", sort_dir = "DESC", company_uuid = null, } = req.body;
            const parsedLimit = parseInt(limit) || 25;
            const pageNumber = parseInt(page) || 1;
            const offset = (pageNumber - 1) * parsedLimit;
            const where = {};
            if (company_uuid) {
                where.company_uuid = company_uuid;
            }
            if (search) {
                where[sequelize_1.Op.or] = [
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("DeletedDIDNumber.did_name")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("DeletedDIDNumber.did_number")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("user_details.first_name")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("user_details.last_name")), {
                        [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%`,
                    }),
                ];
            }
            const releasedDidList = yield DeletedDIDNumber_1.default.findAndCountAll({
                where,
                limit: parsedLimit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: [
                    "did_number",
                    "uuid",
                    "company_uuid",
                    "site_uuid",
                    "user_uuid",
                    "created_by",
                    "buy_date",
                    "renewal_date",
                    "did_name",
                    "did_country",
                    "did_type",
                    "did_state",
                    "monthly_cost",
                ],
                include: [
                    {
                        model: Site_1.default,
                        as: "site_data",
                        attributes: ["name"],
                        required: false,
                    },
                    {
                        model: Company_1.default,
                        as: "company_details",
                        attributes: ["name"],
                        required: false,
                    },
                    {
                        model: User_1.default,
                        as: "user_details",
                        attributes: ["first_name", "last_name"],
                        required: false,
                    },
                ],
                distinct: true,
            });
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, releasedDidList, {
                limit: parsedLimit,
                page: pageNumber,
            }), 200);
        });
    }
    getCountryDetail(alpha2code) {
        return __awaiter(this, void 0, void 0, function* () {
            const record = yield Country_1.default.findOne({
                where: { alpha2code },
                attributes: [
                    ['countryname', 'country_name'],
                    ['countryprefix', 'country_prefix'],
                    ['countrycode', 'country_code_iso3'],
                    ['alpha2code', 'country_code_iso2'],
                ],
                raw: true,
            });
            return record;
        });
    }
    getCountryDetailALL(alpha2code) {
        return __awaiter(this, void 0, void 0, function* () {
            const records = yield Country_1.default.findAll({
                where: { alpha2code },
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
    isExistDIDCost(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const validator = joi_1.default.object({
                did_country: joi_1.default.string().required(),
                packages_type: joi_1.default.string().valid(...didPackage_1.PACKAGE_TYPES).required(),
            });
            const { error, value } = validator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message);
            }
            const { did_country, packages_type } = value;
            // Get country details
            const countryDetails = yield this.getCountryDetailALL(did_country);
            if (!countryDetails || countryDetails.length === 0) {
                return this.sendError(res, "Country not found");
            }
            // 🔍 Search by packages_type + JSON country match
            const matchingPackage = yield DIDPackageCost_1.default.findOne({
                where: {
                    packages_type: packages_type,
                    [sequelize_1.Op.and]: sequelize_1.Sequelize.literal(`
                JSON_CONTAINS(
                JSON_EXTRACT(did_country, '$'),
                JSON_OBJECT('country_code_iso2', '${did_country.toUpperCase()}')
                )
            `)
                }
            });
            if (matchingPackage) {
                return this.sendSuccess(res, "Cost for this country and package already exists.", { "is_exists": true });
            }
            return this.sendSuccess(res, "Not exist", { "is_exists": false });
        });
    }
    addDidCountry(request, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { countries } = request.body;
            for (let data of countries) {
                const getCountryData = yield Country_1.default.findOne({
                    where: { countryname: data === null || data === void 0 ? void 0 : data.name }
                });
                const checkIfExist = yield DidCountryModel_1.default.findOne({ where: { country_code_iso2: data === null || data === void 0 ? void 0 : data.iso_code } });
                if (checkIfExist) {
                    return _super.sendError.call(this, res, 'DID Country already exist');
                }
                yield DidCountryModel_1.default.create({
                    country_code_iso2: data === null || data === void 0 ? void 0 : data.iso_code,
                    country_code_iso3: getCountryData === null || getCountryData === void 0 ? void 0 : getCountryData.countrycode,
                    dial_code: ((CommonHelper_1.default.addPlusIfNotExist(getCountryData === null || getCountryData === void 0 ? void 0 : getCountryData.countryprefix))).toString(),
                    country_name: data === null || data === void 0 ? void 0 : data.name,
                    region: data === null || data === void 0 ? void 0 : data.region,
                });
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
    updateDidCountry(request, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuids, status, packages_cost } = request.body;
            let response;
            if (packages_cost) {
                yield DidCountryModel_1.default.update({ packages_cost }, { where: { uuid: { [sequelize_1.Op.in]: uuids } } });
                response = `DID Country rates updated successfully`;
            }
            else {
                yield DidCountryModel_1.default.update({ status }, { where: { uuid: uuids[0] } });
                response = `DID country ${(status) ? 'activated' : 'deactivated'} successfully`;
            }
            return _super.sendSuccess.call(this, res, response);
        });
    }
    getDidCountryV2(request, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { limit = 25, page = 1, search = null, sort_col = "id", sort_dir = "ASC", filter = [], } = request.body;
            const parsedLimit = Math.max(parseInt(limit), 1) || 25;
            const pageNumber = Math.max(parseInt(page), 1) || 1;
            const offset = (pageNumber - 1) * parsedLimit;
            let queryOptions = {
                attributes: [
                    "uuid",
                    "country_code_iso3",
                    "country_code_iso2",
                    "country_name",
                    "dial_code",
                    "packages_cost",
                    "region",
                    "status",
                    "created_at",
                ],
                offset,
                limit: parsedLimit,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                where: {}
            };
            if (filter.length > 0) {
                filter.forEach(({ key, value }) => {
                    queryOptions.where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                });
            }
            if (search) {
                queryOptions.where[sequelize_1.Op.or] = [
                    { country_name: { [sequelize_1.Op.like]: `${search}%` } },
                    { dial_code: { [sequelize_1.Op.like]: `${search}%` } },
                    { country_code_iso2: { [sequelize_1.Op.like]: `${search}%` } },
                ];
            }
            const getDidCountryList = yield DidCountryModel_1.default.findAndCountAll(queryOptions);
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(request, getDidCountryList, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    getCountryList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const response = yield DidwwService_1.DidwwService.callDidwwGetRequest('countries');
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, response);
        });
    }
    removeDidCountry(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield DidCountryModel_1.default.destroy({ where: { uuid } });
            return _super.sendSuccess.call(this, res, "Record deleted successfully.");
        });
    }
    addDID(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { did_number, did_name, did_country, did_city, did_state, did_type, monthly_cost, company_uuid } = req.body;
            const existingDID = yield DIDNumber_1.default.findOne({ where: { did_number } });
            if (existingDID) {
                return this.sendError(res, "DID number already exists.");
            }
            const newDID = yield DIDNumber_1.default.create({
                did_number,
                did_name,
                did_country,
                did_city,
                did_state,
                did_type,
                monthly_cost,
                company_uuid,
                buy_date: new Date(),
                renewal_date: (0, utils_1.getRenewalDate)(30),
                created_by: (_b = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "",
            });
            return this.sendSuccess(res, "DID added successfully.", newDID);
        });
    }
    // public async uploadDID(req: IRequestAdmin, res: Response) {
    //     if (!req.file) {
    //         return this.sendError(res, "No file uploaded.");
    //     }
    //     const filePath = req.file.path;
    //     try {
    //         const fileContent = fs.readFileSync(filePath, 'utf-8');
    //         const lines = fileContent.split('\n').filter(line => line.trim() !== '');
    //         const didEntries = lines.map(line => {
    //             const [did_number, did_name, did_country, did_city, did_state, did_type, monthly_cost, company_uuid] = line.split(',').map(item => item.trim());
    //             return {
    //                 did_number,
    //                 did_name,
    //                 did_country,
    //                 did_city,
    //                 did_state,
    //                 did_type,
    //                 monthly_cost: parseFloat(monthly_cost),
    //                 company_uuid: req.body.company_uuid,
    //                 created_by: req.auth?.uuid ?? "",
    //             };
    //         });
    //         const createdDIDs = [];
    //         for (const entry of didEntries) {
    //             const existingDID = await DIDNumber.findOne({ where: { did_number: entry.did_number } });
    //             if (existingDID) {
    //                 continue; // Skip duplicates
    //             }
    //             const newDID = await DIDNumber.create(entry);
    //             createdDIDs.push(newDID);
    //         }
    //         return this.sendSuccess(res, "DIDs uploaded successfully.", createdDIDs);
    //     } catch (err) {
    //         return this.sendError(res, "Error processing file.");
    //     } finally {
    //         fs.unlinkSync(filePath); // Clean up the uploaded file
    //     }
    // }
    addPackage(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const validator = joi_1.default.object({
                did_country: joi_1.default.string().required(),
                packages_type: joi_1.default.string().valid(...didPackage_1.PACKAGE_TYPES).required(),
                cost: joi_1.default.object().unknown(true).required()
            });
            const { error, value } = validator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message);
            }
            const { uuid, did_country, packages_type, cost } = value;
            // Get country details
            const countryDetails = yield this.getCountryDetailALL(did_country);
            if (!countryDetails || countryDetails.length === 0) {
                return this.sendError(res, "Country not found");
            }
            let resultPackage;
            // 🔍 Search by packages_type + JSON country match
            const matchingPackage = yield DIDPackageCost_1.default.findOne({
                where: {
                    packages_type: packages_type,
                    [sequelize_1.Op.and]: sequelize_1.Sequelize.literal(`
            JSON_CONTAINS(
              JSON_EXTRACT(did_country, '$'),
              JSON_OBJECT('country_code_iso2', '${did_country.toUpperCase()}')
            )
          `)
                }
            });
            if (matchingPackage) {
                resultPackage = yield matchingPackage.update(Object.assign(Object.assign({}, value), { did_country: countryDetails }));
                return this.sendSuccess(res, "Package updated successfully.");
            }
            else {
                resultPackage = yield DIDPackageCost_1.default.create(Object.assign(Object.assign({}, value), { did_country: countryDetails }));
            }
            return this.sendSuccess(res, "Package added successfully.");
        });
    }
    //used for update
    updatePackage(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const validator = joi_1.default.object({
                did_country: joi_1.default.string().optional().trim().uppercase().regex(/^[A-Z]{2}$/),
                packages_type: joi_1.default.string().valid(...didPackage_1.PACKAGE_TYPES).optional(),
                cost: joi_1.default.object().unknown(true).required()
            });
            const { error, value } = validator.validate(req.body);
            if (error) {
                return this.sendError(res, error.details[0].message);
            }
            const { did_country, packages_type, cost } = value;
            const existingByUuid = yield DIDPackageCost_1.default.findOne({ where: { uuid } });
            if (!existingByUuid) {
                return this.sendError(res, "Package with provided UUID not found.");
            }
            let countryDetails = existingByUuid.did_country;
            if (did_country) {
                // Get country details
                countryDetails = (yield this.getCountryDetailALL(did_country));
                if (!countryDetails || countryDetails.length === 0) {
                    return this.sendError(res, "Country not found");
                }
            }
            // 🚫 Prevent duplicate country+package_type in other records
            if (did_country && packages_type) {
                const conflictPackage = yield DIDPackageCost_1.default.findOne({
                    where: {
                        uuid: { [sequelize_1.Op.ne]: uuid },
                        packages_type: packages_type,
                        [sequelize_1.Op.and]: sequelize_1.Sequelize.literal(`
                        JSON_CONTAINS(
                        JSON_EXTRACT(did_country, '$'),
                        JSON_OBJECT('country_code_iso2', '${did_country.toUpperCase()}')
                    )`)
                    }
                });
                if (conflictPackage) {
                    return this.sendError(res, "A package with this country and type already exists.");
                }
            }
            const resultPackage = yield existingByUuid.update(Object.assign(Object.assign({}, value), { did_country: countryDetails }));
            if (!resultPackage) {
                return this.sendError(res, "Failed to update package.");
            }
            return this.sendSuccess(res, "Package updated successfully.");
        });
    }
    /**did cost package list**/
    listPackage(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { limit = 25, page = 1, search = null, sort_col = "id", sort_dir = "DESC", filter = [], company_uuid, log_key = null, } = req.body;
            const parsedLimit = parseInt(limit) || 25;
            const pageNumber = parseInt(page) || 1;
            const offset = (pageNumber - 1) * parsedLimit;
            const where = {};
            const include = [];
            if (search) {
                (0, searchFiltersGlobal_1.globalSearchFilterDIDPackageCost)(search, where);
            }
            if (Array.isArray(filter) && filter.length) {
                (0, filterHelper_1.applyCommonFilter)(where, include, filter);
            }
            //summery logs
            const { logs, specs } = yield (0, SummaryLogsService_1.didSummaryLogs)(DIDNumber_1.default);
            const { startOfDay, endOfDay } = (0, utils_1.getTodayDateRange)();
            const finalQuery = Object.assign(Object.assign({}, where), (log_key && specs[log_key] ? (specs[log_key] == 'SUM') ? {
                buy_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
                type: 'F',
            } : specs[log_key] : {}));
            const queryOptions = {
                where: finalQuery,
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                include,
            };
            const sites = yield DIDPackageCost_1.default.findAndCountAll(queryOptions);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, Object.assign({}, (yield (0, paginate_1.paginate)(req, sites, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }))), 200);
        });
    }
    updatePackageStatus(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { status } = req.body;
            if (status !== 0 && status !== 1) {
                return this.sendError(res, "Invalid status value. Use 0 for inactive and 1 for active.");
            }
            const packageToUpdate = yield DIDPackageCost_1.default.findOne({ where: { uuid } });
            if (!packageToUpdate) {
                return this.sendError(res, "Package not found.");
            }
            yield packageToUpdate.update({ status });
            return this.sendSuccess(res, `Package  ${status === 1 ? "active" : "inactive"} successfully.`);
        });
    }
    unassignedDIDList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.body;
            const unassignedDIDs = yield DIDNumber_1.default.findAll({
                where: {
                    company_uuid,
                    user_uuid: null
                },
                attributes: ['did_number', 'uuid', 'did_name', 'did_country', 'did_city', 'did_type']
            });
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, unassignedDIDs);
        });
    }
    actionDID(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, action } = req.body;
            const didRecord = yield DIDNumber_1.default.findOne({ where: { uuid, company_uuid } });
            if (!didRecord) {
                return this.sendError(res, "DID record not found.");
            }
            switch (action) {
                case 'assign':
                    if (didRecord.user_uuid) {
                        return this.sendError(res, "DID is already assigned to a user.");
                    }
                    // For demonstration, assigning to a default user. Adjust as needed.
                    const defaultUser = yield User_1.default.findOne({ where: { company_uuid } });
                    if (!defaultUser) {
                        return this.sendError(res, "No users found in the company to assign the DID.");
                    }
                    yield didRecord.update({ user_uuid: defaultUser.uuid });
                    return this.sendSuccess(res, "DID assigned to user successfully.");
                case 'unassign':
                    if (!didRecord.user_uuid) {
                        return this.sendError(res, "DID is already unassigned.");
                    }
                    yield didRecord.update({ user_uuid: null });
                    return this.sendSuccess(res, "DID unassigned from user successfully.");
                case 'delete':
                    yield didRecord.destroy();
                    return this.sendSuccess(res, "DID deleted successfully.");
                case 'release':
                    yield didRecord.destroy();
                    return this.sendSuccess(res, "DID released and deleted successfully.");
                case 'renew':
                    const renewalDate = (0, utils_1.getRenewalDate)(30);
                    yield didRecord.update({ renewal_date: renewalDate });
                    return this.sendSuccess(res, "DID renewed successfully.");
                // case 'activate':
                //     await didRecord.update({ status: 'A' });
                //     return this.sendSuccess(res, "DID activated successfully.");
                // case 'deactivate':
                //     await didRecord.update({ status: 'D' });
                //     return this.sendSuccess(res, "DID deactivated successfully.");
                default:
                    return this.sendError(res, "Invalid action specified.");
            }
        });
    }
    /* Number stock (ucaas.in only - added 11 Sep 2026).
     *
     * The DIDInventory screen in the admin portal was built against these two
     * routes but they were never implemented, so the page 404'd. ucaas.in has
     * no DIDWW numbers at all (India is not a country DIDWW sells) - what it
     * has instead is a shelf of numbers bought in bulk from the Tata trunk,
     * sitting in this same did_numbers table with company_uuid = NULL until a
     * company claims one (see DidController (tenant-facing)
     * listIndiaInventory / claimIndiaInventoryNumber, and ucaas-india's
     * Add Number screen, which claims from the same shelf). "free" here is
     * exactly that: company_uuid IS NULL. "sold" is everything else. There is
     * no live carrier order for this model, so "held" (mid-checkout) and
     * "failed" (order rejected) never apply and are always 0 - not omitted,
     * so the frontend's fixed summary/legend still renders sensibly. */
    /* did-stock-lifecycle-104-131: every number in one of four states (assigned, free, expired,
       released) across did_numbers and deleted_did_numbers, any country - see helpers/DidStockLifecycle.js.
       The response keeps the old fields (free, sold, held, failed; status, region_name) as well. */
    getInventoryLevels(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const stock = require("../../helpers/DidStockLifecycle");
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield stock.levels(DIDNumber_1.default.sequelize, req));
        });
    }
    getInventoryList(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const stock = require("../../helpers/DidStockLifecycle");
            /*MCM_BACK_OFFICE_API_V1*/
            /* Each number also says whether it is a fax line and, while it is
               on a company's account, which company it is sold to. Nothing
               the list said before is changed (helpers/backOfficeStore.
               stockAnswer; one statement for the page, and it never throws). */
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield require("../../helpers/backOfficeStore").stockAnswer(yield stock.list(DIDNumber_1.default.sequelize, req)));
        });
    }
}
exports.default = DidController;
/*MCM_BACK_OFFICE_API_CUT 22b8deea0512*/
