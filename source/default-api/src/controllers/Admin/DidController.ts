import { ICountryDetail, PlanCreationAttributes } from "@/interfaces/IPlan";
import { IQuery } from "@/interfaces/IQuery";
import { IAuth, IRequestAdmin } from "@/interfaces/IRequest";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import BaseController from "@controllers/BaseController";
import { Response } from "express";
import Joi, { ValidationError } from "joi";
import { Includeable, Op, Sequelize, WhereOptions } from "sequelize";
import fs from "fs";
import DIDNumber from "@/models/DIDNumber";
import Site from "@/models/Site";
import User from "@/models/User";
import Company from "@/models/Company";
import { applyCommonFilter } from "@/helpers/filterHelper";
import { getAfterTomorrowDateRange, getTodayDateRange, getRenewalDate } from "@/utils";
import { didSummaryLogs } from "@/services/SummaryLogsService";
import { globalSearchFilterDID, globalSearchFilterDIDPackageCost } from "@/utils/searchFiltersGlobal";
import DIDPackageCost from "@/models/DIDPackageCost";
import { IDidCost } from "@/interfaces/IDIDCost";
import Country from "@/models/Country";
import { PACKAGE_TYPES } from "@/constants/didPackage";
import CommonHelper from "@/helpers/CommonHelper";
import { DidwwService } from "@/services/DidwwService";
import DidCountryPackageCostModel from "@/models/Admin/DidCountryModel";
import WebsiteSettings from "@/models/Admin/Organisation";
import DeletedDIDNumber from "@/models/DeletedDIDNumber";


export default class DidController extends BaseController {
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


    public async list(req: IRequestAdmin, res: Response) {
        const {
            limit = 25,
            page = 1,
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            filter = [],
            company_uuid,
            log_key = null,
            listType = null,
        } = req.body as Record<string, any>;

        const { org_id } = req?.auth as IAuth;

        if (!org_id) {
            return this.sendError(res, "organisation headers missing")
        }

        const org = await WebsiteSettings.findOne({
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

        const where: any = {};

        if (company_uuid) {
            where.company_uuid = company_uuid;

            // where.created_by = {
            //     [Op.ne]: req.auth?.uuid ?? ""
            // }
        }

        if (listType === 'unassigned') {

            where.user_uuid = null;
            where.created_by = req.auth?.uuid ?? "";
        }

        const companyInclude: any = {
            model: Company,
            as: 'company_details',
            attributes: ['name'],
            required: false,
        };
        if (search) {
            where[Op.or] = [
                Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('did_name')), {
                    [Op.like]: `%${search.toLowerCase()}%`
                }),
                Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('did_number')), {
                    [Op.like]: `%${search.toLowerCase()}%`
                }),
                Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('user_details.first_name')), {
                    [Op.like]: `%${search.toLowerCase()}%`
                }),
                Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('user_details.last_name')), {
                    [Op.like]: `%${search.toLowerCase()}%`
                }),
            ];
        }

        const include: Includeable[] = [
            {
                model: Site,
                as: 'site_data',
                attributes: ['name'],
            },
            companyInclude,
            {
                model: User,
                as: 'user_details',
                attributes: ['first_name', 'last_name'],
            },
        ];

        if (Array.isArray(filter) && filter.length) {
            applyCommonFilter(where, include, filter);
        }

        const companies = await Company.findAll({
            where: { website_uuid: org_id },
            attributes: ['uuid']
        });

        const companyUuids = company_uuid ? [company_uuid] : companies.map(c => c.get('uuid'));
        const { logs, specs } = await didSummaryLogs(DIDNumber, companyUuids) as any;



        const finalWhere = {
            ...where,
            company_uuid: companyUuids,
            ...(log_key && specs[log_key] ? specs[log_key] : {}),
        };

        const result = await DIDNumber.findAndCountAll({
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

        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            {
                logs,
                ...(await paginate(req, result, {
                    limit: parsedLimit,
                    page: pageNumber,
                })),
            },
            200
        );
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

    public async remove(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        const didRecord = await DIDNumber.findOne({
            where: { uuid },
            attributes: ['did_number']
        });
        if (!didRecord) {
            return this.sendError(res, "DID record not found.");
        }
        const response = await DIDNumber.destroy({ where: { uuid } });
        if (!response) {
            return this.sendError(res, "Unable to delete DID record.");
        }

        return this.sendSuccess(res, "Record deleted successfully.");
    }

    public async companyDidList(req: IRequestAdmin, res: Response) {
        const { company_uuid } = req.params as { company_uuid: string };

        const did = await DIDNumber.findAll({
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

        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            did,
            200
        );

    }

    public async releasedNumberList(req: IRequestAdmin, res: Response) {
        const {
            limit = 25,
            page = 1,
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            company_uuid = null,
        } = req.body as Record<string, any>;

        const parsedLimit = parseInt(limit) || 25;
        const pageNumber = parseInt(page) || 1;
        const offset = (pageNumber - 1) * parsedLimit;
        const where: any = {};

        if (company_uuid) {
            where.company_uuid = company_uuid;
        }

        if (search) {
            where[Op.or] = [
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("DeletedDIDNumber.did_name")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("DeletedDIDNumber.did_number")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("user_details.first_name")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
                Sequelize.where(Sequelize.fn("LOWER", Sequelize.col("user_details.last_name")), {
                    [Op.like]: `%${String(search).toLowerCase()}%`,
                }),
            ];
        }

        const releasedDidList = await DeletedDIDNumber.findAndCountAll({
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
                    model: Site,
                    as: "site_data",
                    attributes: ["name"],
                    required: false,
                },
                {
                    model: Company,
                    as: "company_details",
                    attributes: ["name"],
                    required: false,
                },
                {
                    model: User,
                    as: "user_details",
                    attributes: ["first_name", "last_name"],
                    required: false,
                },
            ],
            distinct: true,
        });

        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, releasedDidList, {
                limit: parsedLimit,
                page: pageNumber,
            }),
            200,
        );
    }

    public async getCountryDetail(alpha2code: string): Promise<any> {
        const record = await Country.findOne({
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
    }



    public async getCountryDetailALL(alpha2code: Array<string>): Promise<any[]> {
        const records = await Country.findAll({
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
    }


    public async isExistDIDCost(req: IRequestAdmin, res: Response) {

        const validator = Joi.object({
            did_country: Joi.string().required(),
            packages_type: Joi.string().valid(...PACKAGE_TYPES).required(),
        });

        const { error, value } = validator.validate(req.body);
        if (error) {
            return this.sendError(res, error.details[0].message);
        }

        const { did_country, packages_type } = value;

        // Get country details
        const countryDetails = await this.getCountryDetailALL(did_country) as Array<ICountryDetail>;
        if (!countryDetails || countryDetails.length === 0) {
            return this.sendError(res, "Country not found");
        }


        // 🔍 Search by packages_type + JSON country match
        const matchingPackage = await DIDPackageCost.findOne({
            where: {
                packages_type: packages_type,
                [Op.and]: Sequelize.literal(`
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

    }

    public async addDidCountry(request: any, res: Response): Promise<object | boolean> {
        const { countries } = request.body;
        for (let data of countries) {
            const getCountryData: any = await Country.findOne({
                where: { countryname: data?.name }
            });

            const checkIfExist = await DidCountryPackageCostModel.findOne({ where: { country_code_iso2: data?.iso_code } });
            if (checkIfExist) { return super.sendError(res, 'DID Country already exist'); }

            await DidCountryPackageCostModel.create({
                country_code_iso2: data?.iso_code,
                country_code_iso3: getCountryData?.countrycode,
                dial_code: ((CommonHelper.addPlusIfNotExist(getCountryData?.countryprefix))).toString(),
                country_name: data?.name,
                region: data?.region,
            });
        }
        return super.sendSuccess(res, API_RESPONSE.SUCCESS);
    }

    public async updateDidCountry(request: any, res: Response): Promise<object | boolean> {
        const { uuids, status, packages_cost } = request.body;
        let response: any;
        if (packages_cost) {
            await DidCountryPackageCostModel.update(
                { packages_cost },
                { where: { uuid: { [Op.in]: uuids } } }
            );
            response = `DID Country rates updated successfully`
        } else {
            await DidCountryPackageCostModel.update(
                { status },
                { where: { uuid: uuids[0] } }
            );
            response = `DID country ${(status) ? 'activated' : 'deactivated'} successfully`
        }
        return super.sendSuccess(res, response);
    }

    public async getDidCountryV2(request: any, res: Response) {
        const {
            limit = 25,
            page = 1,
            search = null,
            sort_col = "id",
            sort_dir = "ASC",
            filter = [],
        } = request.body;

        const parsedLimit = Math.max(parseInt(limit), 1) || 25;
        const pageNumber = Math.max(parseInt(page), 1) || 1;
        const offset = (pageNumber - 1) * parsedLimit;

        let queryOptions: any = {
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
            filter.forEach(({ key, value }: { key: string, value: string }): void => {
                queryOptions.where[key] = { [Op.like]: `%${value}%` }
            })
        }

        if (search) {
            queryOptions.where[Op.or] = [
                { country_name: { [Op.like]: `${search}%` } },
                { dial_code: { [Op.like]: `${search}%` } },
                { country_code_iso2: { [Op.like]: `${search}%` } },
            ];
        }

        const getDidCountryList = await DidCountryPackageCostModel.findAndCountAll(queryOptions);
        return super.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(request, getDidCountryList, { limit, page: parseInt(page ?? "1") }),
            200
        );
    }

    public async getCountryList(req: any, res: Response): Promise<object> {
        const response = await DidwwService.callDidwwGetRequest('countries');
        return super.sendSuccess(res, API_RESPONSE.SUCCESS, response);
    }

    public async removeDidCountry(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        await DidCountryPackageCostModel.destroy({ where: { uuid } })
        return super.sendSuccess(res, "Record deleted successfully.");
    }

    public async addDID(req: IRequestAdmin, res: Response) {
        const { did_number, did_name, did_country, did_city, did_state, did_type, monthly_cost, company_uuid } = req.body;
        const existingDID = await DIDNumber.findOne({ where: { did_number } });
        if (existingDID) {
            return this.sendError(res, "DID number already exists.");
        }
        const newDID = await DIDNumber.create({
            did_number,
            did_name,
            did_country,
            did_city,
            did_state,
            did_type,
            monthly_cost,
            company_uuid,
            buy_date: new Date(),
            renewal_date: getRenewalDate(30),
            created_by: req.auth?.uuid ?? "",
        });
        return this.sendSuccess(res, "DID added successfully.", newDID);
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

    public async addPackage(req: IRequestAdmin, res: Response) {

        const validator = Joi.object({
            did_country: Joi.string().required(),
            packages_type: Joi.string().valid(...PACKAGE_TYPES).required(),
            cost: Joi.object().unknown(true).required()
        });

        const { error, value } = validator.validate(req.body);
        if (error) {
            return this.sendError(res, error.details[0].message);
        }

        const { uuid, did_country, packages_type, cost } = value;

        // Get country details
        const countryDetails = await this.getCountryDetailALL(did_country) as Array<ICountryDetail>;
        if (!countryDetails || countryDetails.length === 0) {
            return this.sendError(res, "Country not found");
        }

        let resultPackage;


        // 🔍 Search by packages_type + JSON country match
        const matchingPackage = await DIDPackageCost.findOne({
            where: {
                packages_type: packages_type,
                [Op.and]: Sequelize.literal(`
            JSON_CONTAINS(
              JSON_EXTRACT(did_country, '$'),
              JSON_OBJECT('country_code_iso2', '${did_country.toUpperCase()}')
            )
          `)
            }
        });

        if (matchingPackage) {
            resultPackage = await matchingPackage.update({ ...value, did_country: countryDetails });
            return this.sendSuccess(res, "Package updated successfully.");
        } else {
            resultPackage = await DIDPackageCost.create({ ...value, did_country: countryDetails });
        }
        return this.sendSuccess(res, "Package added successfully.");

    }


    //used for update
    public async updatePackage(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params as { uuid: string };

        const validator = Joi.object({
            did_country: Joi.string().optional().trim().uppercase().regex(/^[A-Z]{2}$/),
            packages_type: Joi.string().valid(...PACKAGE_TYPES).optional(),
            cost: Joi.object().unknown(true).required()
        });

        const { error, value } = validator.validate(req.body);
        if (error) {
            return this.sendError(res, error.details[0].message);
        }

        const { did_country, packages_type, cost } = value;

        const existingByUuid = await DIDPackageCost.findOne({ where: { uuid } });

        if (!existingByUuid) {
            return this.sendError(res, "Package with provided UUID not found.");
        }

        let countryDetails = existingByUuid.did_country as Array<ICountryDetail>;

        if (did_country) {
            // Get country details
            countryDetails = await this.getCountryDetailALL(did_country) as Array<ICountryDetail>;
            if (!countryDetails || countryDetails.length === 0) {
                return this.sendError(res, "Country not found");
            }
        }

        // 🚫 Prevent duplicate country+package_type in other records
        if (did_country && packages_type) {
            const conflictPackage = await DIDPackageCost.findOne({
                where: {
                    uuid: { [Op.ne]: uuid },
                    packages_type: packages_type,
                    [Op.and]: Sequelize.literal(`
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

        const resultPackage = await existingByUuid.update({ ...value, did_country: countryDetails });
        if (!resultPackage) {
            return this.sendError(res, "Failed to update package.");
        }

        return this.sendSuccess(res, "Package updated successfully.");

    }


    /**did cost package list**/
    public async listPackage(req: IRequestAdmin, res: Response) {
        const {
            limit = 25,
            page = 1,
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            filter = [],
            company_uuid,
            log_key = null,
        } = req.body as Record<string, any>;

        const parsedLimit = parseInt(limit) || 25;
        const pageNumber = parseInt(page) || 1;
        const offset = (pageNumber - 1) * parsedLimit;

        const where: WhereOptions = {};


        const include: Includeable[] = [];

        if (search) {
            globalSearchFilterDIDPackageCost(search, where);
        }

        if (Array.isArray(filter) && filter.length) {
            applyCommonFilter(where, include, filter);
        }


        //summery logs
        const { logs, specs } = await didSummaryLogs(DIDNumber) as any;
        const { startOfDay, endOfDay } = getTodayDateRange();

        const finalQuery = {
            ...where,
            ...(log_key && specs[log_key] ? (specs[log_key] == 'SUM') ? {
                buy_date: { [Op.between]: [startOfDay, endOfDay] },
                type: 'F',
            } : specs[log_key] : {}),
        }
        const queryOptions = {
            where: finalQuery,
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            include,
        } as IQuery;

        const sites = await DIDPackageCost.findAndCountAll(queryOptions);

        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            {
                //logs,
                ...(await paginate(req, sites, { limit, page: parseInt(page ?? "1") }))
            },
            200
        );
    }

    public async updatePackageStatus(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params as { uuid: string };
        const { status } = req.body as { status: 0 | 1 };

        if (status !== 0 && status !== 1) {
            return this.sendError(res, "Invalid status value. Use 0 for inactive and 1 for active.");
        }

        const packageToUpdate = await DIDPackageCost.findOne({ where: { uuid } });

        if (!packageToUpdate) {
            return this.sendError(res, "Package not found.");
        }

        await packageToUpdate.update({ status });

        return this.sendSuccess(res, `Package  ${status === 1 ? "active" : "inactive"} successfully.`);
    }
    public async unassignedDIDList(req: IRequestAdmin, res: Response) {
        const { company_uuid } = req.body as { company_uuid: string };
        const unassignedDIDs = await DIDNumber.findAll({
            where: {
                company_uuid,
                user_uuid: null
            },
            attributes: ['did_number', 'uuid', 'did_name', 'did_country', 'did_city', 'did_type']
        });
        return super.sendSuccess(res, API_RESPONSE.SUCCESS, unassignedDIDs);
    }

    public async actionDID(req: IRequestAdmin, res: Response) {
        const { company_uuid, uuid, action } = req.body as { company_uuid: string, uuid: string, action: 'assign' | 'unassign' | 'delete' | 'release' | 'renew' | 'activate' | 'deactivate' };
        const didRecord = await DIDNumber.findOne({ where: { uuid, company_uuid } });
        if (!didRecord) {
            return this.sendError(res, "DID record not found.");
        }
        switch (action) {
            case 'assign':
                if (didRecord.user_uuid) {
                    return this.sendError(res, "DID is already assigned to a user.");
                }
                // For demonstration, assigning to a default user. Adjust as needed.
                const defaultUser = await User.findOne({ where: { company_uuid } });
                if (!defaultUser) {
                    return this.sendError(res, "No users found in the company to assign the DID.");
                }
                await didRecord.update({ user_uuid: defaultUser.uuid });
                return this.sendSuccess(res, "DID assigned to user successfully.");
            case 'unassign':
                if (!didRecord.user_uuid) {
                    return this.sendError(res, "DID is already unassigned.");
                }
                await didRecord.update({ user_uuid: null });
                return this.sendSuccess(res, "DID unassigned from user successfully.");
            case 'delete':
                await didRecord.destroy();
                return this.sendSuccess(res, "DID deleted successfully.");
            case 'release':
                await didRecord.destroy();
                return this.sendSuccess(res, "DID released and deleted successfully.");
            case 'renew':
                const renewalDate = getRenewalDate(30);
                await didRecord.update({ renewal_date: renewalDate });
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
    public async getInventoryLevels(req: IRequestAdmin, res: Response) {
        const rows: any[] = await DIDNumber.findAll({
            where: { did_country: "India", status: "A" },
            attributes: [
                "did_type",
                [Sequelize.fn("COALESCE", Sequelize.col("did_state"), Sequelize.literal("'national'")), "region"],
                [Sequelize.literal("SUM(CASE WHEN company_uuid IS NULL THEN 1 ELSE 0 END)"), "free"],
                [Sequelize.literal("SUM(CASE WHEN company_uuid IS NOT NULL THEN 1 ELSE 0 END)"), "sold"],
                [Sequelize.fn("COUNT", Sequelize.col("id")), "total"],
                [Sequelize.fn("AVG", Sequelize.col("monthly_cost")), "monthly_cost"],
            ],
            group: ["did_type", Sequelize.fn("COALESCE", Sequelize.col("did_state"), Sequelize.literal("'national'"))],
            raw: true,
        });

        const typeLabel = (t: string) => (t === "L" ? "local" : t === "T" ? "tollfree" : String(t || "").toLowerCase());

        const levels = rows.map((r: any) => ({
            did_type: typeLabel(r.did_type),
            region: r.region,
            free: Number(r.free || 0),
            held: 0,
            sold: Number(r.sold || 0),
            failed: 0,
            total: Number(r.total || 0),
            monthly_cost: Number(r.monthly_cost || 0),
        }));

        return this.sendSuccess(res, API_RESPONSE.SUCCESS, levels);
    }

    public async getInventoryList(req: IRequestAdmin, res: Response) {
        const {
            limit = 25,
            page = 1,
            status = "",
            region_name = "",
            search = "",
        } = req.query as Record<string, any>;

        const parsedLimit = Math.min(parseInt(limit) || 25, 200);
        const pageNumber = Math.max(parseInt(page) || 1, 1);
        const offset = (pageNumber - 1) * parsedLimit;

        const where: any = { did_country: "India", status: "A" };

        // Only "free"/"sold" are real states in this model (see
        // getInventoryLevels) - "held"/"failed" match nothing, correctly.
        if (status === "free") {
            where.company_uuid = null;
        } else if (status === "sold") {
            where.company_uuid = { [Op.ne]: null };
        } else if (status) {
            where.company_uuid = "__none__"; // held/failed: always empty
        }

        if (region_name) {
            where.did_state = region_name === "national" ? null : region_name;
        }

        if (search) {
            where.did_number = { [Op.like]: `%${search}%` };
        }

        const result = await DIDNumber.findAndCountAll({
            where,
            attributes: [
                "uuid",
                "did_number",
                "did_name",
                "did_type",
                "did_state",
                "did_city",
                "company_uuid",
                "monthly_cost",
                "created_at",
            ],
            order: [["did_number", "ASC"]],
            limit: parsedLimit,
            offset,
        });

        return this.sendSuccess(res, API_RESPONSE.SUCCESS, {
            rows: result.rows.map((r: any) => ({
                ...r.toJSON(),
                status: r.company_uuid ? "sold" : "free",
            })),
            count: result.count,
        });
    }

}
