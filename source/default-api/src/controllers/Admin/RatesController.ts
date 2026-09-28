import BaseController from "../BaseController";
import { v4 as uuidv4 } from "uuid";
import path from "path";
import { IRequestAdmin } from "@/interfaces/IRequest";
import { Response } from "express";
import fs from "fs";
import csv from "csv-parser";
import {
    col,
    fn,
    literal,
    Model,
    ModelStatic,
    or,
    Transaction,
} from "sequelize";
import { sequelize } from "@/config/database";
import RateCard from "@/models/Admin/RateCard";
import CallRate from "@/models/Admin/CallRate";
import { Op } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import SmsRate, { services } from "@/models/Admin/SmsRate";
import Country from "@/models/Country";
import { parseRateFile } from "@/helpers/fileParser";

export default class RatesController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.insert = this.insert.bind(this);
        this.remove = this.remove.bind(this);
        this.upsert = this.upsert.bind(this);
        this.callRateDetail = this.callRateDetail.bind(this);
    }

    public async list(req: IRequestAdmin, res: Response) {
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            service,
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length ?? "25") || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;

        // Build query options
        const queryOptions: any = {
            where: {
                ...(search && {
                    name: { [Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                }),
            },
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ["id"], // Exclude company_uuid from the result
            },
        } as IQuery;
        if (service) {
            queryOptions.where.service = service;
        }

        // Execute query

        const model = await RateCard.findAndCountAll(queryOptions);

        // Return the result
        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, model, { limit, page: parseInt(page ?? "1") }),
            200,
        );
    }

    public async insertOLD(req: IRequestAdmin, res: Response): Promise<any> {
        const file = req.file;

        if (!file) {
            return this.sendError(res, "No file uploaded");
        }

        const { name } = req.body;
        const service = String(req.body.service ?? "").trim().toUpperCase() as
            "CALL" | "DID" | "SMS" | "FAX" | "MMS";

        const existing = await RateCard.findOne({ where: { name } });

        if (existing) {
            return this.sendError(res, "Ratecard name already exists.");
        }

        const uploadedFilename = req?.file?.filename as string;
        const filePath = path.join(process.cwd(), "rates", uploadedFilename);
        const results: any[] = [];
        fs.createReadStream(filePath)
            .pipe(
                csv({
                    mapHeaders: ({ header }) =>
                        header.trim().toLowerCase().replace(/\s+/g, "_"),
                }),
            )
            .on("data", (data) => {
                results.push(data);
            })
            .on("end", async () => {
                // Optionally delete the file after processing
                fs.unlinkSync(filePath);
                if (results.length) {
                    const bulkData = [];
                    const uuid = uuidv4();
                    for (let record of results) {
                        if (
                            (record["dialprefix"] || record["prefix"]) &&
                            (record["destination"] || record["country"]) &&
                            record["rate"]
                        ) {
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
                        let transaction: Transaction = await sequelize.transaction();
                        try {
                            await RateCard.create({
                                uuid,
                                name,
                                service,
                                total_rates: bulkData.length,
                            });
                            if (service === "CALL") {
                                await CallRate.bulkCreate(bulkData as any, { transaction });
                            } else if (service === "SMS" || service === "FAX" || service === "MMS") {
                                await SmsRate.bulkCreate(bulkData as any, { transaction });
                            }
                            await transaction.commit();
                            return this.sendSuccess(res, "Ratecard uploaded successfully.", {
                                total: results.length,
                                uploaded: bulkData.length,
                            });
                        } catch (error: any) {
                            await transaction.rollback();
                            return this.sendError(
                                res,
                                error.message ?? "Database error occured.",
                            );
                        }
                    } else {
                        return this.sendError(res, "Data format Issue.");
                    }
                } else {
                    return this.sendError(res, "No data found in csv/xlsx file.");
                }
            })
            .on("error", (err) => {
                res
                    .status(500)
                    .json({ error: "Error reading CSV file", details: err.message });
            });
    }

    public async insert(req: IRequestAdmin, res: Response): Promise<any> {
        const file = req.file;
        if (!file) return this.sendError(res, "No file uploaded");

        const { name } = req.body;
        const service = String(req.body.service ?? "").trim().toUpperCase() as "CALL" | "DID" | "SMS" | "FAX" | "MMS";

        // uniqueness check
        const existing = await RateCard.findOne({ where: { name } });
        if (existing) {
            return this.sendError(res, "Ratecard name already exists.");
        }

        const filePath = path.join(process.cwd(), "rates", file.filename);

        let rows: any[];
        try {
            rows = await parseRateFile(filePath, file.mimetype);
        } catch (err: any) {
            fs.unlinkSync(filePath);
            return this.sendError(res, err.message || "File parsing failed");
        }

        fs.unlinkSync(filePath);

        if (!rows.length) {
            return this.sendError(res, "No data found in file");
        }

        const ratecardUuid = uuidv4();
        const bulkData = rows
            .filter(
                (r) =>
                    (r.dialprefix || r.prefix) && (r.destination || r.country) && r.rate,
            )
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

        const transaction = await sequelize.transaction();

        try {
            await RateCard.create(
                {
                    uuid: ratecardUuid,
                    name,
                    service,
                    total_rates: bulkData.length,
                },
                { transaction },
            );

            if (service === "CALL") {
                await CallRate.bulkCreate(bulkData as any, { transaction });
            } else if (service === "SMS" || service === "FAX" || service === "MMS") {
                await SmsRate.bulkCreate(bulkData as any, { transaction });
            }

            await transaction.commit();

            return this.sendSuccess(res, "Ratecard uploaded successfully", {
                total: rows.length,
                uploaded: bulkData.length,
            });
        } catch (err: any) {
            await transaction.rollback();
            return this.sendError(res, err.message || "Database error occurred");
        }
    }

    public async remove(req: IRequestAdmin, res: Response): Promise<object | null> {
        const { uuid } = req.params;

        let transaction: Transaction = await sequelize.transaction();
        try {
            await RateCard.destroy({ where: { uuid } });
            await CallRate.destroy({ where: { ratecard_uuid: uuid } });
            await SmsRate.destroy({ where: { ratecard_uuid: uuid } });
            await transaction.commit();
        } catch (error: any) {
            await transaction.rollback();
            return this.sendError(res, error.message ?? "Error in deleting records.");
        }
        return this.sendSuccess(res, "Record deleted successfully.");
    }

    public async upsert(
        req: IRequestAdmin,
        res: Response,
    ): Promise<object | null> {
        const { uuid } = req.params as { uuid: string };
        const { name, service } = req.body;

        // 🔍 Check if name exists for a DIFFERENT record
        const exists = await RateCard.findOne({
            where: {
                name,
                uuid: { [Op.ne]: uuid },
            },
        });

        if (exists) {
            return this.sendError(res, "Rate card name already exists.");
        }

        await RateCard.update({ name, service }, { where: { uuid } });
        return this.sendSuccess(res, "Record updated successfully.");
    }

    public async callRateDetail(
        req: IRequestAdmin,
        res: Response,
    ): Promise<Object> {
        const { prefix } = req.params;
        const { uuid, type, page } = req.query as {
            uuid?: string;
            type?: string | null | undefined;
            page?: string; // Ensure it's always a string
        };

        const search = typeof req.query.search === "string" ? req.query.search : "";
        const length = req.query.length
            ? parseInt(req.query.length as string, 25) || 25
            : 25;
        const pageNumber = page ? parseInt(page, 25) || 1 : 1;

        let whereCondition: Record<string, any> = {};

        whereCondition.dialprefix = { [Op.like]: `${prefix}%` };
        if (uuid) {
            whereCondition.ratecard_uuid = uuid;
        }

        if (search) {
            whereCondition.dialprefix = { [Op.like]: `${search}%` };
        }

        if (type === "did") {
            // DID Type: No grouping, normal pagination
            const didRates = await CallRate.findAndCountAll({
                where: whereCondition,
                limit: length,
                offset: 0, // Adjust for pagination
            });

            return { success: true, message: "Success", data: didRates };
        } else {
            const offset = (pageNumber - 1) * length;
            // CALL Type: Grouped results (Requires separate count query)
            const callRates = await CallRate.findAll({
                where: whereCondition,
                attributes: [
                    "dialprefix",
                    "destination",
                    [literal("COUNT(dialprefix)"), "total"],
                ],
                group: ["destination"],
                limit: length,
                offset, // Adjust for pagination
            });

            // Separate count query (without grouping)
            const totalCount = await CallRate.count({ where: whereCondition });

            const result = {
                success: true,
                message: "Call rate retrieved successfully",
                data: { count: totalCount, rows: callRates },
            };
            return this.sendSuccess(res, "Record fetched successfully.", result);
        }
    }

    public async callRateList(
        req: IRequestAdmin,
        res: Response,
    ): Promise<object | null> {
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            ratecard_uuid,
            service,
            filter,
        } = req.body as Record<string, string | undefined>;
        const limit = parseInt(length ?? "25") || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;

        const { ratecard_uuid: ratecard_uuid_val, service: service_val } = req.body;

        const where: any = {
            ratecard_uuid: ratecard_uuid_val,
        };

        if (service_val === "SMS" || service_val === "FAX" || service_val === "MMS") {
            where.service = service_val;
        }

        //filters
        if (Array.isArray(filter)) {
            filter.forEach((f: any) => {
                if (f.key && f.value !== undefined) {
                    where[f.key] = f.value;
                }
            });
        }

        //global search
        if (search) {
            where[Op.or] = [
                {
                    destination: {
                        [Op.like]: `%${search}%`,
                    },
                },
                {
                    dialprefix: {
                        [Op.like]: `%${search}%`,
                    },
                },
                {
                    rate: {
                        [Op.like]: `%${search}%`,
                    },
                },
                {
                    type: {
                        [Op.like]: `%${search}%`,
                    },
                },
                {
                    rate: {
                        [Op.like]: `%${search}%`,
                    },
                },
            ];
        }

        // Build query options
        const queryOptions: any = {
            where,
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ["id"], // Exclude company_uuid from the result
            },
        } as IQuery;

        //filter

        // Execute query

        let model: any;
        if (service_val === "CALL") {
            model = await CallRate.findAndCountAll(queryOptions);
        } else {
            model = await SmsRate.findAndCountAll(queryOptions);
        }

        await RateCard.update(
            { total_rates: model.count },
            { where: { uuid: ratecard_uuid } },
        );

        // Return the result
        return super.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, model, { limit, page: parseInt(page ?? "1") }),
            200,
        );
    }

    public async callRateUpsert(
        req: IRequestAdmin,
        res: Response,
    ): Promise<object | null> {
        const {
            uuid,
            destination,
            dialprefix,
            rate,
            ratecard_uuid,
            type,
            service: service_val,
        } = req.body;

        let countryData = null;
        if (destination) {
            countryData = await Country.findOne({
                where: {
                    countryname: destination,
                },
            });
        }

        let Model: ModelStatic<any>;

        const usesSmsRates = service_val === "SMS" || service_val === "FAX" || service_val === "MMS";
        Model = usesSmsRates ? SmsRate : CallRate;

        if (uuid) {
            // UPDATE existing record
            const [affectedRows] = await Model.update(
                {
                    destination,
                    dialprefix,
                    rate,
                    ratecard_uuid,
                    type,
                    ...(usesSmsRates && { service: service_val }),
                    country_name: countryData?.countryname ?? null,
                    country_prefix: countryData?.countryprefix ?? null,
                    alpha2code: countryData?.alpha2code ?? null,
                },
                { where: { uuid } },
            );

            return super.sendSuccess(
                res,
                "Record updated successfully.",
                affectedRows,
            );
        } else {
            // CREATE new record
            const createdRecord = await Model.create({
                destination,
                dialprefix,
                rate,
                ratecard_uuid,
                type,
                ...(usesSmsRates && { service: service_val }),
                country_name: countryData?.countryname ?? null,
                country_prefix: countryData?.countryprefix ?? null,
                alpha2code: countryData?.alpha2code ?? null,
            });

            return super.sendSuccess(
                res,
                "Record Created successfully.",
                createdRecord,
            );
        }
    }
    public async callRateRemove(
        req: IRequestAdmin,
        res: Response,
    ): Promise<object | null> {
        const { uuid } = req.params;
        const { service: service_val } = req.query;
        if (!service_val || !["SMS", "FAX", "MMS", "CALL"].includes(String(service_val))) {
            return super.sendError(
                res,
                "Service type is required and must be 'SMS', 'FAX', 'MMS', or 'CALL'.",
            );
        }

        let Model: ModelStatic<any>;
        Model = service_val === "SMS" || service_val === "FAX" || service_val === "MMS" ? SmsRate : CallRate;
        await Model.destroy({ where: { uuid } });
        return super.sendSuccess(res, "Record deleted successfully.");
    }

    public async callRateIncreaseDecrease(
        req: IRequestAdmin,
        res: Response,
    ): Promise<object | null> {
        const {
            ratecard_uuid,
            percentage,
            service: service_val,
            alpha2code,
            is_increase,
            type,
        } = req.body;

        let Model: ModelStatic<any>;
        const usesSmsRates = service_val === "SMS" || service_val === "FAX" || service_val === "MMS";
        Model = usesSmsRates ? SmsRate : CallRate;
        const absPercentage = Math.abs(percentage);

        const rateExpression = is_increase
            ? `rate + (rate * ${absPercentage} / 100)`
            : `GREATEST(rate - (rate * ${absPercentage} / 100), 0)`; // Ensure rate doesn't go below 0

        const [affectedRows] = await Model.update(
            { rate: sequelize.literal(rateExpression) },
            {
                where: {
                    ratecard_uuid,
                    alpha2code,
                    type,
                    ...(usesSmsRates && { service: service_val }),
                },
            },
        );

        return super.sendSuccess(res, "Rates updated successfully.", {
            percentage: absPercentage,
            is_increase,
            affectedRows,
        });
    }
}
