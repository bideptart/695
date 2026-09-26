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
const uuid_1 = require("uuid");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const csv_parser_1 = __importDefault(require("csv-parser"));
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const RateCard_1 = __importDefault(require("../../models/Admin/RateCard"));
const CallRate_1 = __importDefault(require("../../models/Admin/CallRate"));
const sequelize_2 = require("sequelize");
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const SmsRate_1 = __importDefault(require("../../models/Admin/SmsRate"));
const Country_1 = __importDefault(require("../../models/Country"));
const fileParser_1 = require("../../helpers/fileParser");
class RatesController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.insert = this.insert.bind(this);
        this.remove = this.remove.bind(this);
        this.upsert = this.upsert.bind(this);
        this.callRateDetail = this.callRateDetail.bind(this);
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", service, } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : "25") || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            // Build query options
            const queryOptions = {
                where: Object.assign({}, (search && {
                    name: { [sequelize_2.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })),
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["id"], // Exclude company_uuid from the result
                },
            };
            if (service) {
                queryOptions.where.service = service;
            }
            // Execute query
            const model = yield RateCard_1.default.findAndCountAll(queryOptions);
            // Return the result
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    insertOLD(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const file = req.file;
            if (!file) {
                return this.sendError(res, "No file uploaded");
            }
            const { name } = req.body;
            const service = String((_a = req.body.service) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
            const existing = yield RateCard_1.default.findOne({ where: { name } });
            if (existing) {
                return this.sendError(res, "Ratecard name already exists.");
            }
            const uploadedFilename = (_b = req === null || req === void 0 ? void 0 : req.file) === null || _b === void 0 ? void 0 : _b.filename;
            const filePath = path_1.default.join(process.cwd(), "rates", uploadedFilename);
            const results = [];
            fs_1.default.createReadStream(filePath)
                .pipe((0, csv_parser_1.default)({
                mapHeaders: ({ header }) => header.trim().toLowerCase().replace(/\s+/g, "_"),
            }))
                .on("data", (data) => {
                results.push(data);
            })
                .on("end", () => __awaiter(this, void 0, void 0, function* () {
                var _a;
                // Optionally delete the file after processing
                fs_1.default.unlinkSync(filePath);
                if (results.length) {
                    const bulkData = [];
                    const uuid = (0, uuid_1.v4)();
                    for (let record of results) {
                        if ((record["dialprefix"] || record["prefix"]) &&
                            (record["destination"] || record["country"]) &&
                            record["rate"]) {
                            bulkData.push({
                                ratecard_uuid: uuid,
                                dialprefix: record["dialprefix"] || record["prefix"],
                                destination: record["destination"] || record["country"],
                                country_name: record["country_name"],
                                country_prefix: record["country_prefix"],
                                alpha2code: record["alpha2code"],
                                rate: record["rate"],
                                minutes: record["minutes"],
                                service: service || "CALL",
                                type: record["type"] || "Mobile",
                            });
                        }
                    }
                    if (bulkData.length) {
                        let transaction = yield database_1.sequelize.transaction();
                        try {
                            yield RateCard_1.default.create({
                                uuid,
                                name,
                                service,
                                total_rates: bulkData.length,
                            });
                            if (service === "CALL") {
                                yield CallRate_1.default.bulkCreate(bulkData, { transaction });
                            }
                            else if (service === "SMS" || service === "FAX" || service === "MMS") {
                                yield SmsRate_1.default.bulkCreate(bulkData, { transaction });
                            }
                            yield transaction.commit();
                            return this.sendSuccess(res, "Ratecard uploaded successfully.", {
                                total: results.length,
                                uploaded: bulkData.length,
                            });
                        }
                        catch (error) {
                            yield transaction.rollback();
                            return this.sendError(res, (_a = error.message) !== null && _a !== void 0 ? _a : "Database error occured.");
                        }
                    }
                    else {
                        return this.sendError(res, "Data format Issue.");
                    }
                }
                else {
                    return this.sendError(res, "No data found in csv/xlsx file.");
                }
            }))
                .on("error", (err) => {
                res
                    .status(500)
                    .json({ error: "Error reading CSV file", details: err.message });
            });
        });
    }
    insert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const file = req.file;
            if (!file)
                return this.sendError(res, "No file uploaded");
            const { name } = req.body;
            const service = String((_a = req.body.service) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
            // uniqueness check
            const existing = yield RateCard_1.default.findOne({ where: { name } });
            if (existing) {
                return this.sendError(res, "Ratecard name already exists.");
            }
            const filePath = path_1.default.join(process.cwd(), "rates", file.filename);
            let rows;
            try {
                rows = yield (0, fileParser_1.parseRateFile)(filePath, file.mimetype);
            }
            catch (err) {
                fs_1.default.unlinkSync(filePath);
                return this.sendError(res, err.message || "File parsing failed");
            }
            fs_1.default.unlinkSync(filePath);
            if (!rows.length) {
                return this.sendError(res, "No data found in file");
            }
            const ratecardUuid = (0, uuid_1.v4)();
            const bulkData = rows
                .filter((r) => (r.dialprefix || r.prefix) && (r.destination || r.country) && r.rate)
                .map((r) => ({
                ratecard_uuid: ratecardUuid,
                dialprefix: r.dialprefix || r.prefix,
                destination: r.destination || r.country,
                country_name: r.country_name,
                country_prefix: r.country_prefix,
                alpha2code: r.alpha2code,
                rate: r.rate,
                minutes: r.minutes,
                service: service,
                type: r.type || "Mobile",
            }));
            if (!bulkData.length) {
                return this.sendError(res, "Invalid data format");
            }
            const transaction = yield database_1.sequelize.transaction();
            try {
                yield RateCard_1.default.create({
                    uuid: ratecardUuid,
                    name,
                    service,
                    total_rates: bulkData.length,
                }, { transaction });
                if (service === "CALL") {
                    yield CallRate_1.default.bulkCreate(bulkData, { transaction });
                }
                else if (service === "SMS" || service === "FAX" || service === "MMS") {
                    yield SmsRate_1.default.bulkCreate(bulkData, { transaction });
                }
                yield transaction.commit();
                return this.sendSuccess(res, "Ratecard uploaded successfully", {
                    total: rows.length,
                    uploaded: bulkData.length,
                });
            }
            catch (err) {
                yield transaction.rollback();
                return this.sendError(res, err.message || "Database error occurred");
            }
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { uuid } = req.params;
            let transaction = yield database_1.sequelize.transaction();
            try {
                yield RateCard_1.default.destroy({ where: { uuid } });
                yield CallRate_1.default.destroy({ where: { ratecard_uuid: uuid } });
                yield SmsRate_1.default.destroy({ where: { ratecard_uuid: uuid } });
                yield transaction.commit();
            }
            catch (error) {
                yield transaction.rollback();
                return this.sendError(res, (_a = error.message) !== null && _a !== void 0 ? _a : "Error in deleting records.");
            }
            return this.sendSuccess(res, "Record deleted successfully.");
        });
    }
    upsert(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { name, service } = req.body;
            // 🔍 Check if name exists for a DIFFERENT record
            const exists = yield RateCard_1.default.findOne({
                where: {
                    name,
                    uuid: { [sequelize_2.Op.ne]: uuid },
                },
            });
            if (exists) {
                return this.sendError(res, "Rate card name already exists.");
            }
            yield RateCard_1.default.update({ name, service }, { where: { uuid } });
            return this.sendSuccess(res, "Record updated successfully.");
        });
    }
    callRateDetail(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { prefix } = req.params;
            const { uuid, type, page } = req.query;
            const search = typeof req.query.search === "string" ? req.query.search : "";
            const length = req.query.length
                ? parseInt(req.query.length, 25) || 25
                : 25;
            const pageNumber = page ? parseInt(page, 25) || 1 : 1;
            let whereCondition = {};
            whereCondition.dialprefix = { [sequelize_2.Op.like]: `${prefix}%` };
            if (uuid) {
                whereCondition.ratecard_uuid = uuid;
            }
            if (search) {
                whereCondition.dialprefix = { [sequelize_2.Op.like]: `${search}%` };
            }
            if (type === "did") {
                // DID Type: No grouping, normal pagination
                const didRates = yield CallRate_1.default.findAndCountAll({
                    where: whereCondition,
                    limit: length,
                    offset: 0, // Adjust for pagination
                });
                return { success: true, message: "Success", data: didRates };
            }
            else {
                const offset = (pageNumber - 1) * length;
                // CALL Type: Grouped results (Requires separate count query)
                const callRates = yield CallRate_1.default.findAll({
                    where: whereCondition,
                    attributes: [
                        "dialprefix",
                        "destination",
                        [(0, sequelize_1.literal)("COUNT(dialprefix)"), "total"],
                    ],
                    group: ["destination"],
                    limit: length,
                    offset, // Adjust for pagination
                });
                // Separate count query (without grouping)
                const totalCount = yield CallRate_1.default.count({ where: whereCondition });
                const result = {
                    success: true,
                    message: "Call rate retrieved successfully",
                    data: { count: totalCount, rows: callRates },
                };
                return this.sendSuccess(res, "Record fetched successfully.", result);
            }
        });
    }
    callRateList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", ratecard_uuid, service, filter, } = req.body;
            const limit = parseInt(length !== null && length !== void 0 ? length : "25") || 25;
            const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
            const { ratecard_uuid: ratecard_uuid_val, service: service_val } = req.body;
            const where = {
                ratecard_uuid: ratecard_uuid_val,
            };
            if (service_val === "SMS" || service_val === "FAX" || service_val === "MMS") {
                where.service = service_val;
            }
            //filters
            if (Array.isArray(filter)) {
                filter.forEach((f) => {
                    if (f.key && f.value !== undefined) {
                        where[f.key] = f.value;
                    }
                });
            }
            //global search
            if (search) {
                where[sequelize_2.Op.or] = [
                    {
                        destination: {
                            [sequelize_2.Op.like]: `%${search}%`,
                        },
                    },
                    {
                        dialprefix: {
                            [sequelize_2.Op.like]: `%${search}%`,
                        },
                    },
                    {
                        rate: {
                            [sequelize_2.Op.like]: `%${search}%`,
                        },
                    },
                    {
                        type: {
                            [sequelize_2.Op.like]: `%${search}%`,
                        },
                    },
                    {
                        rate: {
                            [sequelize_2.Op.like]: `%${search}%`,
                        },
                    },
                ];
            }
            // Build query options
            const queryOptions = {
                where,
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ["id"], // Exclude company_uuid from the result
                },
            };
            //filter
            // Execute query
            let model;
            if (service_val === "CALL") {
                model = yield CallRate_1.default.findAndCountAll(queryOptions);
            }
            else {
                model = yield SmsRate_1.default.findAndCountAll(queryOptions);
            }
            yield RateCard_1.default.update({ total_rates: model.count }, { where: { uuid: ratecard_uuid } });
            // Return the result
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, model, { limit, page: parseInt(page !== null && page !== void 0 ? page : "1") }), 200);
        });
    }
    callRateUpsert(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const { uuid, destination, dialprefix, rate, ratecard_uuid, type, service: service_val, } = req.body;
            let countryData = null;
            if (destination) {
                countryData = yield Country_1.default.findOne({
                    where: {
                        countryname: destination,
                    },
                });
            }
            let Model;
            const usesSmsRates = service_val === "SMS" || service_val === "FAX" || service_val === "MMS";
            Model = usesSmsRates ? SmsRate_1.default : CallRate_1.default;
            if (uuid) {
                // UPDATE existing record
                const [affectedRows] = yield Model.update(Object.assign(Object.assign({ destination,
                    dialprefix,
                    rate,
                    ratecard_uuid,
                    type }, (usesSmsRates && { service: service_val })), { country_name: (_a = countryData === null || countryData === void 0 ? void 0 : countryData.countryname) !== null && _a !== void 0 ? _a : null, country_prefix: (_b = countryData === null || countryData === void 0 ? void 0 : countryData.countryprefix) !== null && _b !== void 0 ? _b : null, alpha2code: (_c = countryData === null || countryData === void 0 ? void 0 : countryData.alpha2code) !== null && _c !== void 0 ? _c : null }), { where: { uuid } });
                return _super.sendSuccess.call(this, res, "Record updated successfully.", affectedRows);
            }
            else {
                // CREATE new record
                const createdRecord = yield Model.create(Object.assign(Object.assign({ destination,
                    dialprefix,
                    rate,
                    ratecard_uuid,
                    type }, (usesSmsRates && { service: service_val })), { country_name: (_d = countryData === null || countryData === void 0 ? void 0 : countryData.countryname) !== null && _d !== void 0 ? _d : null, country_prefix: (_e = countryData === null || countryData === void 0 ? void 0 : countryData.countryprefix) !== null && _e !== void 0 ? _e : null, alpha2code: (_f = countryData === null || countryData === void 0 ? void 0 : countryData.alpha2code) !== null && _f !== void 0 ? _f : null }));
                return _super.sendSuccess.call(this, res, "Record Created successfully.", createdRecord);
            }
        });
    }
    callRateRemove(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { service: service_val } = req.query;
            if (!service_val || !["SMS", "FAX", "MMS", "CALL"].includes(String(service_val))) {
                return _super.sendError.call(this, res, "Service type is required and must be 'SMS', 'FAX', 'MMS', or 'CALL'.");
            }
            let Model;
            Model = service_val === "SMS" || service_val === "FAX" || service_val === "MMS" ? SmsRate_1.default : CallRate_1.default;
            yield Model.destroy({ where: { uuid } });
            return _super.sendSuccess.call(this, res, "Record deleted successfully.");
        });
    }
    callRateIncreaseDecrease(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { ratecard_uuid, percentage, service: service_val, alpha2code, is_increase, type, } = req.body;
            let Model;
            const usesSmsRates = service_val === "SMS" || service_val === "FAX" || service_val === "MMS";
            Model = usesSmsRates ? SmsRate_1.default : CallRate_1.default;
            const absPercentage = Math.abs(percentage);
            const rateExpression = is_increase
                ? `rate + (rate * ${absPercentage} / 100)`
                : `GREATEST(rate - (rate * ${absPercentage} / 100), 0)`; // Ensure rate doesn't go below 0
            const [affectedRows] = yield Model.update({ rate: database_1.sequelize.literal(rateExpression) }, {
                where: Object.assign({ ratecard_uuid,
                    alpha2code,
                    type }, (usesSmsRates && { service: service_val })),
            });
            return _super.sendSuccess.call(this, res, "Rates updated successfully.", {
                percentage: absPercentage,
                is_increase,
                affectedRows,
            });
        });
    }
}
exports.default = RatesController;
