import { sequelize } from "@/config/database";
import { generatePassword, generateToken } from "@/helpers/authHelper";
import CommonHelper from "@/helpers/CommonHelper";
import { applyCommonFilter } from "@/helpers/filterHelper";
import { IQuery } from "@/interfaces/IQuery";
import { IAuth, IRequest, IRequestAdmin } from "@/interfaces/IRequest";
import { CreatedByEnum2, UserCompanyAttribute } from "@/interfaces/IUser";
import Billing from "@/models/Billing";
import Company from "@/models/Company";
import CompanyLicense from "@/models/CompanyLicense";
import Country from "@/models/Country";
import PaymentDispute from "@/models/PaymentDispute";
import Plan from "@/models/Plan";
import Role from "@/models/Role";
import Site from "@/models/Site";
import User from "@/models/User";
import AUTH from "@/responses/authResponse";
import API_RESPONSE from "@/responses/globalResponse";
import USER from "@/responses/userResponse";
import { companySummaryLogs } from "@/services/SummaryLogsService";
import { addDays, formatDate } from "@/utils";
import { paginate } from "@/utils/paginate";
import { signupCompanyAdmin } from "@/validators/UserValidator";
import { genSalt, hash } from "bcryptjs";
import { Response } from "express";
import Joi, { ValidationError } from "joi";
import nodemailer from "nodemailer";
import {
    col,
    fn,
    Includeable,
    Op,
    Sequelize,
    Transaction,
    WhereOptions,
} from "sequelize";
import Stripe from "stripe";
import AuthController from "../AuthController";
import BaseController from "../BaseController";
import { SmsController } from "../SmsController";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import { SmsApiService } from "@/services/SmsApiService";
import { VideoApiService } from "@/services/admin/VideoApiService";
import { TenantApiService } from "@/services/TenantApiService";
import WebsiteSettings from "@/models/Admin/Organisation";

export default class CompanyController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.listSms = this.listSms.bind(this);
        this.listVideo = this.listVideo.bind(this);
        this.listTenant = this.listTenant.bind(this);
        this.info = this.info.bind(this);
        this.upsert = this.upsert.bind(this);
        this.billingList = this.billingList.bind(this);
        this.memberList = this.memberList.bind(this);
        this.companySettings = this.companySettings.bind(this);
        this.action = this.action.bind(this);
        this.planUpdate = this.planUpdate.bind(this);
        this.create = this.create.bind(this);
        this.verifyPayment = this.verifyPayment.bind(this);
        // this.createStripePaymentLink = this.createStripePaymentLink.bind(this);
        //this.settings = this.settings.bind(this);
    }

    public async list(req: IRequest, res: Response) {
        const {
            page = "1",
            search = null,
            filter = [],
            sort_col = "id",
            sort_dir = "DESC",
            log_key = null,
            value = null,
        } = req.body as Record<string, string | undefined>;
        const { org_id } = req?.auth as IAuth;

        if (!org_id) {
            return this.sendError(res, "organisation headers missing");
        }

        const org = await WebsiteSettings.findOne({
            where: { uuid: org_id },
            attributes: ["source_name"],
            raw: true,
        });

        if (!org) {
            return this.sendError(res, "invalid organisation id");
        }

        const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
        const offset = (parseInt(page ?? "1") - 1) * limit;

        const include: Includeable[] = [
            {
                model: Plan,
                as: "plan",
                attributes: ["plan_name", "cost"],
                required: false,
                // where: search
                //     ? { plan_name: { [Op.like]: `%${search}%` } }
                //     : undefined,
            },
            {
                model: CompanyLicense,
                as: "companyLicense",
                required: false, // left join to include all companies
            },
        ];

        /* global search --------------------------------------------------------- */

        // andClauses.push(buildGlobalSearchFilter(search, ['name', 'plan_status', 'plan_uuid'], ['plan.plan_name']));
        let where: any = {};

        if (search) {
            where = {
                [Op.or]: [
                    { name: { [Op.like]: `%${search}%` } },
                    { plan_status: { [Op.like]: `%${search}%` } },
                    { amount: { [Op.like]: `%${search}%` } },
                    //{ '$plan.plan_name$': { [Op.like]: `%${search}%` } },
                ],
            };
        }

        /* explicit filters ------------------------------------------------------ */
        if (Array.isArray(filter) && filter.length) {
            applyCommonFilter(where, include, filter);
        }

        //summery logs
        const getPlans: any = await Plan.findAll({
            attributes: ["uuid", "plan_name"],
            where: { status: "A" },
        });
        let planObj: any = {};
        for (let plan of getPlans) {
            if (!plan.plan_name) {
                console.error("plan_name missing for plan:", plan);
                continue;
            }
            planObj[plan.plan_name.trim()] = {
                plan_uuid: plan.uuid,
                plan_status: "Active",
            };
        }
        const { logs, specs } = await companySummaryLogs(
            Company,
            log_key,
            planObj,
            null,
            org_id,
        );

        // const finalWhere = {
        //     ...(log_key && log_key == 'plan_uuid') && {
        //         plan_uuid: value, plan_status: "Active",
        //     },
        //     ...(where ?? {}),
        //     ...(log_key && specs[log_key] ? specs[log_key] : {}),
        // };

        const finalWhere = {
            website_uuid: org_id,

            ...(log_key === "plan_uuid" && {
                plan_uuid: value,
                plan_status: "Active",
            }),

            ...(where ?? {}),

            ...(log_key && specs[log_key] ? specs[log_key] : {}),
        };

        const queryOptions = {
            where: finalWhere,
            distinct: true,
            //  subQuery: false,
            attributes: [
                [
                    Sequelize.literal(
                        `(SELECT COUNT(*) FROM sites AS Site WHERE Site.company_uuid = Company.uuid AND Site.deleted_at IS NULL)`,
                    ),
                    "site_count",
                ],
                [
                    Sequelize.literal(
                        `(SELECT COUNT(*) FROM did_numbers AS did WHERE did.company_uuid = Company.uuid AND did.deleted_at IS NULL)`,
                    ),
                    "did_count",
                ],
                [
                    Sequelize.literal(`(
                        SELECT COUNT(*)
                        FROM company_licenses AS cl
                        WHERE cl.company_uuid = Company.uuid
                        AND cl.is_license_revoked = 1
                    )`),
                    "revoked_license_count",
                ],
                [
                    Sequelize.literal(
                        `(SELECT COUNT(*) FROM users WHERE users.company_uuid = Company.uuid AND users.deleted_at IS NULL)`,
                    ),
                    "members_count",
                ],

                "uuid",
                "name",
                "plan_start_date",
                "plan_expiration_date",
                "plan_status",
                "created_at",
                "plan_duration",
                "is_trial",
                "identity_proofs",
                "email_verified",
                "payment_verified",
                "free_did",
                "plan_uuid",
                "amount",
                "licenses",
                "db_status",
                "purchase_plan_detail",
                "created_at",
            ],

            include,
            limit,
            offset,
            order: [["created_at", "DESC"]],
        } as IQuery;

        const model = await Company.findAndCountAll(queryOptions);

        const planBreakdown = await Company.findAll({
            attributes: [
                "plan_uuid",
                [
                    Sequelize.fn("COUNT", Sequelize.col("Company.plan_uuid")),
                    "company_count",
                ],
            ],
            where: {
                plan_status: "ACTIVE",
                is_trial: "N",
            },
            include: [
                {
                    model: Plan,
                    as: "plan",
                    attributes: ["plan_name", "cost"],
                    required: true,
                },
            ],
            group: ["Company.plan_uuid", "plan.plan_name"],
        });

        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            {
                logs,
                planBreakdown,
                ...(await paginate(req, model, { limit, page: parseInt(page ?? "1") })),
            },
            200,
        );
    }
    public async listSms(req: IRequestAdmin, res: Response) {
        const { search = null } = req.body as Record<string, string | undefined>;

        const { org_id } = req?.auth as IAuth;

        if (!org_id) {
            return this.sendError(res, "organisation headers missing");
        }

        const org = await WebsiteSettings.findOne({
            where: { uuid: org_id },
            attributes: ["source_name"],
            raw: true,
        });

        if (!org) {
            return this.sendError(res, "invalid organisation id");
        }
        let where: any = {
            website_uuid: org_id,
        };

        if (search) {
            where = {
                ...where,
                [Op.or]: [{ name: { [Op.like]: `%${search}%` } }],
            };
        }

        const queryOptions = {
            where,
            distinct: true,
            //  subQuery: false,
            attributes: ["uuid", "name"],
            order: [["created_at", "DESC"]],
        } as IQuery;

        const model = await Company.findAndCountAll(queryOptions);

        let sms = req.body;

        const smsApiResponse = await SmsApiService.callSmsApi(
            "sms/company-list",
            "POST",
            sms, // Data if it's a POST request
            req.auth as IAuth,
        );

        const { success, data, message } = smsApiResponse.data;
        if (success) {
            const rowsWithSms = model.rows.map((company: any) => {
                const smsData = data?.result?.find(
                    (sms: any) => sms.company_uuid === company.uuid,
                );
                return {
                    ...company.toJSON(),
                    sms_count: smsData?.total_records ?? 0,
                };
            });

            model.rows = rowsWithSms.sort((a: any, b: any) => {
                if (b.sms_count !== a.sms_count) return b.sms_count - a.sms_count;
                return String(a.name ?? "").localeCompare(String(b.name ?? ""));
            });
        } else {
            console.error("Failed to fetch SMS data:", message);
        }

        return super.sendSuccess(res, API_RESPONSE.SUCCESS, model, 200);
    }

    public async listVideo(req: IRequestAdmin, res: Response) {
        const { search = null } = req.body as Record<string, string | undefined>;

        const { org_id } = req?.auth as IAuth;

        if (!org_id) {
            return this.sendError(res, "organisation headers missing");
        }

        const org = await WebsiteSettings.findOne({
            where: { uuid: org_id },
            attributes: ["source_name"],
            raw: true,
        });

        if (!org) {
            return this.sendError(res, "invalid organisation id");
        }
        let where: any = {
            website_uuid: org_id,
        };

        if (search) {
            where = {
                ...where,
                [Op.or]: [{ name: { [Op.like]: `%${search}%` } }],
            };
        }
        const queryOptions = {
            where,
            distinct: true,
            //  subQuery: false,
            attributes: ["uuid", "name"],
            order: [["created_at", "DESC"]],
        } as IQuery;

        const model = await Company.findAndCountAll(queryOptions);

        let video = req.body;

        const videoApiResponse = await VideoApiService.callVideoApi(
            "video/company-list",
            "POST",
            video, // Data if it's a POST request
            req.auth as IAuth,
        );

        const { success, data, message } = videoApiResponse.data;
        if (success) {
            const rowsWithVideo = model.rows.map((company: any) => {
                const videoData = data?.result?.find(
                    (video: any) => video.company_uuid === company.uuid,
                );
                return {
                    ...company.toJSON(),
                    video_count: videoData?.total_records ?? 0,
                };
            });

            model.rows = rowsWithVideo.sort((a: any, b: any) => {
                if (b.video_count !== a.video_count)
                    return b.video_count - a.video_count;
                return String(a.name ?? "").localeCompare(String(b.name ?? ""));
            });
        } else {
            console.error("Failed to fetch video data:", message);
        }
        return super.sendSuccess(res, API_RESPONSE.SUCCESS, model, 200);
    }

    public async listTenant(req: IRequest, res: Response) {
        const { search = null } = req.body as Record<string, string | undefined>;
        let where: any = {};
        if (search) {
            where = {
                [Op.or]: [{ name: { [Op.like]: `%${search}%` } }],
            };
        }

        const queryOptions = {
            where,
            distinct: true,
            //  subQuery: false,
            attributes: ["uuid", "name"],
            order: [["created_at", "DESC"]],
        } as IQuery;

        const model = await Company.findAndCountAll(queryOptions);

        const company = await Company.findAll({
            attributes: ["db_name"],
        });
        // const dbs = company.map(c => c.db_name);
        const dbs = ["mcm_1734069136661", "mcm_1733991282944"];

        try {
            // Call the tenant API using the service
            const tenantApiResponse = await TenantApiService.callTenantApiMutiDB(
                dbs.join(","),
                "tenant/company-list",
                "POST",
                { tenantDbName: dbs },
                req?.auth,
            );
            const { success, data, message } = tenantApiResponse.data;
            if (success) {
                model.rows = model.rows.map((company: any) => {
                    const tenantData = data?.result?.find(
                        (tenant: any) => tenant.company_uuid === company.uuid,
                    );

                    return {
                        ...company.toJSON(),
                        tenant_count: tenantData?.hasCalls ? 1 : 0,
                    };
                });
            } else {
                console.error("Failed to fetch tenant data:", message);
            }

            return super.sendSuccess(res, "Success", model);
        } catch (error: any) {
            console.error("Error calling tenant API:", error);
            return super.sendError(
                res,
                `Failed to fetch tenant data ${error.message}`,
                500,
            );
        }
    }

    public async info(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        const model = await Company.findOne({
            where: { uuid },
            attributes: {
                // exclude: ["is_trial"],
                include: [
                    // Subquery to get DID count
                    [
                        Sequelize.literal(`(
                        SELECT COUNT(*)
                        FROM did_numbers AS did
                        WHERE did.company_uuid = Company.uuid
                    )`),
                        "did_count",
                    ],
                    [
                        Sequelize.literal(`(
                        SELECT COUNT(*)
                        FROM users 
                        WHERE users.company_uuid = Company.uuid
                        AND users.deleted_at IS NULL
                    )`),
                        "members_count",
                    ],
                ],
            },
            include: [
                {
                    model: Plan,
                    as: "plan",
                    attributes: [
                        "uuid",
                        "plan_name",
                        "free_storage",
                        "per_gb_price",
                    ],
                },
                // {
                //     model: DIDNumber,
                //     as: "did",
                //     attributes: ["uuid", "company_uuid", "did-number"], // don't include full DID data
                // }
            ],
        });
        if (!model) return this.sendError(res, "Company not found");

        return this.sendSuccess(res, "Success", model.toJSON());
    }

    public async upsert(req: IRequestAdmin, res: Response) {
        /**
         * @type {validator} - schema to check the params are in proper format
         * @returns {error,value}
         */

        const upsertUserValidator = Joi.object({
            uuid: Joi.string().optional(),
            name: Joi.string().optional(),
            address: Joi.string().optional(),
            city: Joi.string().optional(),
            state: Joi.string().optional(),
            country: Joi.string().optional(),
            postal_code: Joi.string().optional(),
            plan_features: Joi.object().optional(),
            allow_country: Joi.array().items(Joi.string()).optional(), // accept array
        });

        const { error, value } = upsertUserValidator.validate(req.body);
        if (error) {
            return this.sendError(res, error.details[0].message, 422);
        }
        let {
            uuid = null,
            name,
            address,
            city,
            state,
            country,
            postal_code,
            plan_features,
            allow_country,
        } = value;

        if (Array.isArray(allow_country)) {
            allow_country = await this.getCountryDetail(allow_country);
        }

        const data = {
            name,
            address,
            city,
            state,
            country,
            postal_code,
            plan_features,
            allow_country,
        };
        if (uuid) {
            const company = await Company.update(data, { where: { uuid } });
            if (company[0] == 0) {
                return this.sendError(res, `Company not found`, null, 422);
            }
        } else {
            // await Company.create(data)
        }

        return this.sendSuccess(
            res,
            `Company ${uuid ? "updated" : "created"} successfully`,
        );
    }

    async getCountryDetail(countries: string[]) {
        const cleanPrefixes = countries.map((prefix) => prefix.replace(/^\+/, ""));

        const countryDetails = await Country.findAll({
            where: {
                countryprefix: cleanPrefixes,
            },
            attributes: ["countryname", "countryprefix", "countrycode", "alpha2code"],
        });

        return countryDetails.map((country) => country.toJSON());
    }

    public async billingListOLD(req: IRequestAdmin, res: Response) {
        try {
            const {
                company_uuid,
                type,
                page = 1,
                limit = 25,
                sort_col = "id",
                sort_dir = "DESC",
            } = req.body;

            const offset = (page - 1) * limit;

            // 3️⃣ Map request types → DB types
            const TYPE_MAP: Record<string, string | string[]> = {
                TOPUP: "TOPUP",
                DID_CHARGES: ["DID Charges", "DID PURCHASE"],
                TRIAL_PLAN: "Trial Plan",
            };

            const dbType = TYPE_MAP[type];
            if (!dbType) {
                return this.sendError(res, "Invalid billing type", 422);
            }

            const where: any = {
                company_uuid,
            };

            if (Array.isArray(dbType)) {
                where.type = {
                    [Op.in]: dbType,
                };
            } else {
                where.type = dbType;
            }

            // 5️⃣ Build query options
            const queryOptions: any = {
                where,
                limit,
                offset,
                order: [[sort_col, sort_dir]],
                attributes: [
                    "bill_no",
                    "type",
                    "mode",
                    "desc",
                    "amount",
                    "total_amount",
                    "status",
                    "created_at",
                ],
            };

            // 6️⃣ Include relations only for TRIAL_PLAN
            if (type === "TRIAL_PLAN") {
                queryOptions.include = [
                    {
                        model: Plan,
                        as: "plan",
                        attributes: ["uuid", "plan_name"],
                        required: false,
                    },
                    {
                        model: Company,
                        as: "company",
                        attributes: [
                            "uuid",
                            "name",
                            "plan_start_date",
                            "plan_expiration_date",
                        ],
                        required: false,
                    },
                ];
            }

            // 7️⃣ Query DB
            const result = await Billing.findAndCountAll(queryOptions);

            // 8️⃣ Paginated response
            return this.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                await paginate(req, result, { limit, page }),
                200,
            );
        } catch (err: any) {
            console.error("Billing List Error:", err);
            return this.sendError(res, err.message ?? "Something went wrong", 500);
        }
    }

    public async billingList(req: IRequestAdmin, res: Response) {
        try {
            const {
                company_uuid,
                type,
                page = 1,
                limit = 25,
                sort_col = "id",
                sort_dir = "DESC",
                filter = [],
                search = null,
            } = req.body;

            const offset = (page - 1) * limit;

            const where: any = {
                company_uuid,
            };

            if (filter && Array.isArray(filter) && filter.length) {
                applyCommonFilter(where, [], filter);
            }

            if (search) {
                where[Op.or] = [
                    { type: { [Op.like]: `%${search}%` } },
                    { mode: { [Op.like]: `%${search}%` } },
                    { desc: { [Op.like]: `%${search}%` } },
                    { amount: { [Op.like]: `%${search}%` } },
                    { total_amount: { [Op.like]: `%${search}%` } },
                    { status: { [Op.like]: `%${search}%` } },
                    Sequelize.where(fn("DATE_FORMAT", col("created_at"), "%Y-%m-%d"), {
                        [Op.like]: `%${search}%`,
                    }),
                ];
            }

            const include: Includeable[] = [
                {
                    model: Plan,
                    as: "plan",
                    attributes: [
                        "uuid",
                        "plan_name",
                        "cost",
                    ],
                    required: false,
                },
                {
                    model: Company,
                    as: "company",
                    attributes: [
                        "uuid",
                        "name",
                        "plan_start_date",
                        "plan_expiration_date",
                    ],
                    required: false,
                },
                {
                    model: PaymentDispute,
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
                },
            ];

            // 5️⃣ Build query options
            const queryOptions: any = {
                where,
                limit,
                offset,
                order: [[sort_col, sort_dir]],
                attributes: [
                    "bill_no",
                    "type",
                    "mode",
                    "desc",
                    "amount",
                    "total_amount",
                    "status",
                    "created_at",
                ],
                include,
            };

            // 7️⃣ Query DB
            const result = await Billing.findAndCountAll(queryOptions);

            // 8️⃣ Paginated response
            return this.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                await paginate(req, result, { limit, page }),
                200,
            );
        } catch (err: any) {
            console.error("Billing List Error:", err);
            return this.sendError(res, err.message ?? "Something went wrong", 500);
        }
    }

    public async memberList(req: IRequestAdmin, res: Response) {
        try {
            const value = req.body;
            const {
                company_uuid,
                page = 1,
                sort_col = "id",
                sort_dir = "DESC",
                search = null,
                filter = [],
            } = value;

            const limit = parseInt(req.body.limit ?? "25");
            const offset = (parseInt(page ?? "1") - 1) * limit;

            const where: WhereOptions = {};

            if (company_uuid) {
                where.company_uuid = company_uuid;
            }

            const include: Includeable[] = [];

            if (Array.isArray(filter) && filter.length) {
                applyCommonFilter(where, include, filter);
            }

            /* ================= ADDED ROLE JOIN ================= */

            include.push({
                model: Role,
                as: "role_data",
                attributes: ["uuid", "name"],
                required: false,
            });

            /* ===================================================== */

            const model = await User.findAndCountAll({
                attributes: [
                    "uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "extension",
                    "role",
                    "role_uuid",
                    "status",
                    "profile",
                    "company_uuid",
                    "created_by",
                ],
                where: {
                    ...where,
                    ...(search && {
                        [Op.or]: [
                            { email: { [Op.like]: `%${search}%` } },
                            { phone: { [Op.like]: `%${search}%` } },
                            { extension: { [Op.like]: `%${search}%` } },
                            { role: { [Op.like]: `%${search}%` } },
                            { status: { [Op.like]: `%${search}%` } },
                            Sequelize.where(
                                fn("CONCAT", col("first_name"), " ", col("last_name")),
                                {
                                    [Op.like]: `%${search}%`,
                                },
                            ),
                        ],
                    }),
                },
                include,
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
            });

            /* ================= ADDED ROLE MAPPING ================= */

            if (model?.rows?.length) {
                model.rows = model.rows.map((user: any) => {
                    const data = user.toJSON();

                    if (data?.role_data?.name) {
                        data.role = data.role_data.name;
                    }

                    delete data.role_data;

                    return data;
                });
            }

            /* ===================================================== */

            return this.sendSuccess(
                res,
                API_RESPONSE.SUCCESS,
                await paginate(req, model, { limit, page: parseInt(page ?? "1") }),
                200,
            );
        } catch (error: any) {
            console.error("Error in memberList:", error);
            return this.sendError(
                res,
                error?.message || "Something went wrong",
                500,
            );
        }
    }
    public async companySettings(req: Request, res: Response) {
        const schema = Joi.object({
            type: Joi.string().valid("plan", "add_fund", "deduct_fund").required(),
            value: Joi.string().required(),
            uuid: Joi.string().uuid().required(),
            plan_duration: Joi.string().optional(),
        });

        const { error, value } = schema.validate(req.body);
        if (error)
            return res.status(422).json({ message: error.details[0].message });

        const { type, value: settingValue, uuid, plan_duration } = value;

        const company = await Company.findOne({
            where: { uuid },
            attributes: ["amount"],
        });
        if (!company) return res.status(404).json({ message: "Company not found" });

        let currentAmount = company?.amount || 0;

        let newAmount = 0;
        try {
            let result;
            let updated_data = {};

            switch (type) {
                case "plan":
                    const today = new Date();
                    const durationInMonths = parseInt(plan_duration ?? "1");

                    const expiration = new Date(today);
                    expiration.setMonth(expiration.getMonth() + durationInMonths);

                    const formatDate = (date: Date) => {
                        const yyyy = date.getFullYear();
                        const mm = String(date.getMonth() + 1).padStart(2, "0");
                        const dd = String(date.getDate()).padStart(2, "0");
                        return `${yyyy}-${mm}-${dd} 00:00:00`;
                    };

                    updated_data = {
                        plan_uuid: settingValue,
                        plan_duration,
                        plan_start_date: formatDate(new Date()), // today's date
                        plan_expiration_date: formatDate(expiration),
                        plan_status: "ACTIVE",
                    };
                    break;

                case "add_fund":
                    newAmount = Number(settingValue);

                    if (isNaN(newAmount) || newAmount <= 0) {
                        return res.status(422).json({ message: "Invalid amount" });
                    }

                    await Company.increment({ amount: newAmount }, { where: { uuid } });

                    await Billing.create({
                        company_uuid: uuid,
                        type: "TOPUP",
                        mode: "Cash",
                        desc: `Admin added fund of amount $${newAmount}`,
                        amount: newAmount,
                        total_amount: currentAmount + newAmount,
                        status: "Completed",
                        user_agent: "SYSTEM",
                    });

                    //  return res.status(200).json({ message: "Funds added successfully" });
                    break;

                case "deduct_fund":
                    newAmount = Number(settingValue);

                    if (isNaN(newAmount) || newAmount <= 0) {
                        return res.status(422).json({ message: "Invalid amount" });
                    }

                    if (Number(company.amount) < newAmount) {
                        return res.status(422).json({ message: "Insufficient balance" });
                    }

                    await Company.decrement({ amount: newAmount }, { where: { uuid } });

                    break;

                default:
                    return res.status(422).json({ message: "Unsupported type." });
            }

            result = await Company.update(updated_data, { where: { uuid } });

            return res.status(200).json({ message: "Settings updated", result });
        } catch (err) {
            console.error(err);
            return res.status(500).json({ message: "Something went wrong" });
        }
    }

    //company plan or user active deactive
    public async action(req: Request, res: Response) {
        const schema = Joi.object({
            type: Joi.string().valid("company_plan", "member").required(),
            action: Joi.string().required(), //active or deactive
            uuid: Joi.string().uuid().required(),
        });

        const { error, value } = schema.validate(req.body);
        if (error)
            return res.status(422).json({ message: error.details[0].message });

        const { type, action, uuid } = value;

        let result;
        let message = "";
        let updated_data = {};

        switch (type) {
            case "company_plan":
                updated_data = { plan_status: action };
                if (action === "ACTIVE") {
                    await AuthController.databaseHandle(uuid);
                }

                const actionMap: Record<string, string> = {
                    EXPIRED: "INACTIVE",
                    ACTIVE: "ACTIVE",
                };

                const mappedAction = actionMap[action] || action;

                result = await Company.update(
                    { plan_status: mappedAction },
                    { where: { uuid } },
                );

                await User.update(
                    { status: mappedAction },
                    { where: { company_uuid: uuid } },
                );

                if (action === "EXPIRED") {
                    await DeviceSecurity.destroy({ where: { company_uuid: uuid } });
                }

                message = `Company ${mappedAction} successfully`;

                break;

            case "member":
                updated_data = { status: action };
                //  result = await User.update(updated_data, { where: { uuid } });
                message = `User ${action} successfully`;

                const user = await User.findOne({ where: { uuid } });

                if (!user) {
                    return res.status(404).json({ message: "User not found" });
                }
                if (user && user.role == "ADMIN") {
                    await User.update(updated_data, {
                        where: { company_uuid: user.company_uuid },
                    });

                    if (action === "INACTIVE") {
                        await DeviceSecurity.destroy({
                            where: { company_uuid: user.company_uuid },
                        });
                    }
                } else {
                    await User.update(updated_data, { where: { uuid } });
                    if (action === "INACTIVE") {
                        await DeviceSecurity.destroy({ where: { user_uuid: uuid } });
                    }
                }

                // if (action === 'INACTIVE') {
                //     const user = await User.findOne({ where: { uuid } });
                //     if (user && user.role == "ADMIN") {
                //         await User.update(updated_data, { where: { company_uuid: user.company_uuid } });
                //         await DeviceSecurity.destroy({ where: { company_uuid: user.company_uuid } });
                //     } else {
                //         await DeviceSecurity.destroy({ where: { user_uuid: uuid } });
                //     }

                // }
                break;

            default:
                return res.status(422).json({ message: "Unsupported type." });
        }

        return res.status(200).json({ message });
    }

    public async planUpdate(req: IRequestAdmin, res: Response) {
        const schema = Joi.object({
            action: Joi.string().required(), //active or deactive
            uuid: Joi.string().uuid().required(),
        });

        const { error, value } = schema.validate(req.body);
        if (error)
            return res.status(422).json({ message: error.details[0].message });

        const { type, action, uuid } = value;
    }

    public async create2(req: IRequestAdmin, res: Response) {
        const schema = Joi.object({
            name: Joi.string().required(),
            address: Joi.string().optional(),
            city: Joi.string().optional(),
            state: Joi.string().optional(),
            country: Joi.string().optional(),
            postal_code: Joi.string().optional(),
            plan_uuid: Joi.string().uuid().required(),
            plan_duration: Joi.number().integer().min(1).max(12).default(1), // 1 to 12 months
            is_trial: Joi.boolean().default(false),
            allow_country: Joi.array().items(Joi.string()).optional(), // accept array
        });

        const { error, value } = schema.validate(req.body);
        if (error)
            return res.status(422).json({ message: error.details[0].message });

        const {
            name,
            address,
            city,
            state,
            country,
            postal_code,
            plan_uuid,
            plan_duration,
            is_trial,
            allow_country,
        } = value;

        if (Array.isArray(allow_country)) {
            value.allow_country = await this.getCountryDetail(allow_country);
        }

        const newCompany = await Company.create({
            ...value,
            plan_status: "ACTIVE",
            plan_start_date: new Date(),
            plan_expiration_date: new Date(
                new Date().setMonth(new Date().getMonth() + plan_duration),
            ),
        });

        return this.sendSuccess(res, "Company created successfully", newCompany);
    }

    // public async getPaymentLink(req: Request, res: Response) {
    //     const plan_cost_obj = await CommonHelper.planPricing(
    //         "a7b0c1d2-e3f4-5678-g9h0-123456789abc",
    //         1,
    //         1,
    //         "SIGNUP",
    //     );
    //     const amount = plan_cost_obj?.discount_enabled ? plan_cost_obj?.discount_price : plan_cost_obj?.original_price;
    //     return super.sendSuccess(res, "Plan Cost Object", {
    //         plan_cost_obj,
    //         amount,
    //     });

    //     const paymentLink = await CommonHelper.createStripePaymentLink({
    //         amount: 6000,
    //         userId: "6e51c889-44a9-476e-b112-fff5d026769a",
    //         companyUuid: "6e51c889-44a9-476e-b112-fff5d026769a",
    //         email: "heena123456789@yopmail.com",
    //     });

    //     return super.sendSuccess(res, "Company created successfully", {
    //         paymentLink,
    //     });
    // }

    public async create(req: IRequest, res: Response): Promise<object> {
        const { error, value } = signupCompanyAdmin.validate(req.body) as {
            error: ValidationError;
            value: UserCompanyAttribute;
        };

        if (error) {
            return super.sendError(res, error.details[0].message);
        }

        const { org_id } = req?.auth as IAuth;

        if (!org_id) {
            return this.sendError(res, "Organization headers missing");
        }

        const org = await WebsiteSettings.findOne({
            where: { uuid: org_id },
            attributes: ["uuid", "source_name"],
            raw: true,
        });

        if (!org) {
            return this.sendError(res, "Invalid Organization ID");
        }

        const company_exists = await Company.findOne({
            where: { name: value.company_name },
            attributes: ["uuid", "name"],
        });
        if (company_exists) {
            return super.sendError(
                res,
                `Company with name ${value.company_name} already exists.`,
            );
        }

        const exists = await User.findOne({
            where: {
                [Op.or]: [
                    { email: value.email }, // Check for the provided email
                    { phone: CommonHelper.sanitizePhoneNumber(value.phone) }, // Check for the provided phone
                ],
            },
        });

        if (!exists) {
            const {
                plan_uuid,
                licenses,
                plan_duration,
                first_name,
                last_name,
                phone,
                email,
                company_name,
                company_address,
                company_city,
                company_state,
                company_country,
                company_postal_code,
                timezone,
                payment,
                tax_calculation_id
            } = value;

            const is_trial = value.is_trial as "Y" | "N";
            const is_direct = value.is_direct as "Y" | "N";

            let _createUser, _createCompany, _createSite, db_name, domain;

            let planInfo = await Plan.findOne({ where: { uuid: plan_uuid } });
            if (!planInfo) {
                return super.sendError(res, USER.PLAN_UNAVAILABLE);
            }

            let plan_start_date: Date | any = formatDate();
            let plan_expiration_date: Date | any;
            if (is_trial === "Y") {
                plan_expiration_date = addDays(
                    plan_start_date,
                    planInfo?.trial_period ?? 14,
                );
            } else {
                plan_expiration_date = addDays(
                    plan_start_date,
                    plan_duration === 12 ? 360 : plan_duration * 30,
                );
            }

            if (payment && !payment.payment_method_id) {
                return super.sendError(res, USER.METHOD_REQUIRED);
            }

            /****
             * CREATE CUSTOMER
             */
            let password = generatePassword();
            while (await CommonHelper.isBreachedPassword(password)) {
                password = generatePassword();
            }
            const salt = await genSalt(10);
            let hashedPassword = await hash(
                !password ? "Country@123" : password,
                salt,
            );

            let customerTxn: Transaction = await sequelize.transaction();
            let extension = process.env.DEFAULT_EXTENSION as unknown as number;
            const siteTimezone = String(timezone ?? "").trim();
            const plan_cost_obj = await CommonHelper.planPricing(
                plan_uuid,
                licenses,
                plan_duration,
                "SIGNUP",
            );
            try {
                const newDate = `${Date.now().toString()}`;
                db_name = `mcm_${newDate}`;
                domain = `${newDate
                    .concat(process.env.DOMAIN_SUFFIX ?? "")
                    .replace("@", ".")}`;

                // Plan related details

                let plan_start_date: any = formatDate();
                const plan_expiration_date = super.calculateExpirationDate(
                    plan_duration,
                );

                _createCompany = await Company.create(
                    {
                        db_name,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        plan_start_date,
                        plan_expiration_date,
                        purchase_plan_detail: plan_cost_obj,
                        postal_code: company_postal_code,
                        call_duration: planInfo?.free_calls,
                        ...CommonHelper.getPlanAiFreeMinutes(planInfo, plan_duration),
                        allow_sms_countries: planInfo?.sms_countries,
                        allow_fax_countries: planInfo?.fax_countries,
                        allow_did_countries: planInfo?.did_countries,
                        credits: planInfo?.credits,
                        plan_features: planInfo?.features,
                        plan_duration,
                        plan_uuid,
                        licenses,
                        is_trial,
                        website_uuid: org_id,
                        email_verified: true,
                        plan_status: is_direct === "Y" ? "ACTIVE" : "INACTIVE",
                        payment_status: 1,
                    },
                    { returning: true, transaction: customerTxn },
                );

                _createSite = await Site.create(
                    {
                        company_uuid: _createCompany.uuid,
                        name: company_name,
                        address: company_address,
                        city: company_city,
                        state: company_state,
                        country: company_country,
                        postal_code: company_postal_code,
                        timezone: siteTimezone || null,
                        is_default: true,
                    },
                    { returning: true, transaction: customerTxn },
                );

                const getRole = await Role.findOne({
                    where: { name: "ADMIN" },
                    attributes: ["uuid"],
                });

                _createUser = await User.create(
                    {
                        first_name,
                        last_name,
                        role: "ADMIN",
                        role_uuid: getRole?.uuid,
                        phone: CommonHelper.sanitizePhoneNumber(phone),
                        email,
                        extension,
                        company_uuid: _createCompany.uuid,
                        site_uuid: _createSite.uuid,
                        status: is_direct === "Y" ? "ACTIVE" : "PENDING",
                        created_by: CreatedByEnum2.SUPER_ADMIN,
                        password: hashedPassword,
                    },
                    { returning: true, transaction: customerTxn },
                );
                await customerTxn.commit();
            } catch (error: any) {
                await customerTxn.rollback();
                return super.sendError(res, error);
            }

            // if (is_direct === "Y") {
                await AuthController.databaseHandle(_createCompany.uuid);
            // }

            if (is_direct === "N") {
                const plan_cost_obj = await CommonHelper.planPricing(
                    plan_uuid,
                    licenses,
                    plan_duration,
                    "SIGNUP",
                );

                let actual_cost = await CommonHelper.getPlanCost(plan_cost_obj);
                // Calculate tax
                let { total_cost, taxResponse } =
                    await CommonHelper.getCalculatedTaxDetail(
                        String(tax_calculation_id),
                        actual_cost,
                        licenses,
                        null,
                        false,
                        org_id,
                    );

                const amount = Number(plan_cost_obj?.discount_enabled ? plan_cost_obj?.discount_price : plan_cost_obj?.original_price);
                if (!Number.isFinite(amount) || amount <= 0) {
                    return super.sendError(res, "Invalid plan amount. Please verify plan pricing configuration.");
                }

                const metaData = {
                    purpose: "admin_plan_purchase",
                    user_id: _createUser?.uuid,
                    company_id: _createCompany?.uuid,
                    company_uuid: _createCompany?.uuid,
                    plan_uuid: planInfo?.uuid,
                    plan_duration: plan_duration as number,
                    licenses: licenses as number,
                    actual_cost: actual_cost,
                    plan_cost_obj: JSON.stringify(plan_cost_obj),
                    plan_original_price: plan_cost_obj?.original_price,
                    totalAmount: total_cost,
                    tax_calculation_id: taxResponse?.tax_calculation_id,
                    tax_amount: taxResponse?.tax_amount,
                    tax_percentage: taxResponse?.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers["user-agent"] || "Unknown",
                    triggered_by: "admin_signup",
                    notification_message: `Hi ${_createUser?.first_name}, Welcome! Your signup was successful.`,
                };

                const paymentLink = await CommonHelper.createStripePaymentLink({
                    amount: amount,
                    email: _createUser.email,
                    metaData
                });

                let notificationPayloadData: any = {
                    type: "payment_link",
                    email_notification: {
                        subject: `Complete Your Payment`,
                        body: "PAYMENT_LINK_NOTIFICATION",
                        template: true,
                        data: {
                            name: `${_createUser.first_name} ${_createUser.last_name}`,
                            payment_link: paymentLink,
                            support_email: process.env.SUPPORT_EMAIL ?? "support@example.com",
                            year: new Date().getFullYear(),
                        },
                    },
                    sms_notification: null,
                };

                await SmsController.sendNotification(
                    notificationPayloadData,
                    _createUser?.email,
                    null,
                    req,
                    _createCompany?.uuid ?? null,
                ).catch((err) => {
                    console.error("CompanyController ~ create ~ err ~ paymentLinkNotification:", err);                    
                });
            }

            /****
             * CREATE PAYMENT REQUEST
             */
            let responsePayload: any = {
                auth: {
                    plan_uuid,
                    first_name,
                    last_name,
                    phone,
                    email,
                    company_name,
                    uuid: _createUser.uuid,
                    company_uuid: _createCompany.uuid,
                },
                token: generateToken({ uuid: _createUser.uuid }),
            };

            const getWebsiteUrl = await CommonHelper.getWebsiteUrl(
                _createCompany.uuid,
            );
            let notificationPayloadData: any = {
                type: "signup",
                email_notification: {
                    subject: "Login Credentials",
                    body: "SIGNUP_LOGIN_CREDENTIALS_NOTIFICATION",
                    template: true,
                    data: {
                        name: `${_createUser.first_name} ${_createUser.last_name}`,
                        email: email,
                        password: password,
                        login_url: `${getWebsiteUrl}`,
                    },
                },
                socket_notification: null,
                sms_notification: null,
            };

            SmsController.sendNotification(
                notificationPayloadData,
                _createUser.email,
                null,
                req,
                _createCompany?.uuid ?? null,
            );

            return super.sendSuccess(res, USER.INSERT, responsePayload);
        } else {
            return super.sendError(res, value.email === exists.email ? AUTH.EMAIL_NOT_UNIQUE : AUTH.PHONE_NOT_UNIQUE);
        }
    }

    public async verifyPayment(req: Request, res: Response): Promise<object> {
        const schema = Joi.object({
            user_uuid: Joi.string().uuid().required(),
            session_id: Joi.string().required(),
        });
        const { error, value } = schema.validate(req.body);
        if (error) return super.sendError(res, error.details[0].message);
        const { user_uuid, session_id } = value;

        const user = await User.findOne({
            where: { uuid: user_uuid },
            attributes: ["uuid", "email", "first_name", "last_name", "company_uuid"],
        });
        if (!user) {
            return super.sendError(res, "User not found");
        }
        const stripeDetails = await CommonHelper.getStripeDetails(
            user.company_uuid,
        );
        const stripe = new Stripe(stripeDetails.stripe_secret_key);
        const session = await stripe.checkout.sessions.retrieve(session_id);

        if (session.payment_status === "paid") {
            // activate plan

            const company = await Company.findOne({
                where: { uuid: user.company_uuid },
                attributes: ["uuid", "plan_status"],
            });
            if (!company) {
                return super.sendError(res, "Company not found");
            }

            if (company.plan_status !== "ACTIVE") {
                const today = new Date();
                let plan_duration = 1;
                // let plan_expiration_date = new Date(today);
                //  plan_expiration_date.setMonth(plan_expiration_date.getMonth() + plan_duration);

                let plan_start_date: any = formatDate();
                const plan_expiration_date = super.calculateExpirationDate(
                    plan_duration,
                );
                await Company.update(
                    {
                        plan_status: "ACTIVE",
                        plan_start_date,
                        plan_expiration_date,
                    },
                    { where: { uuid: company.uuid } },
                );
            }

            await AuthController.databaseHandle(company.uuid);
            return super.sendSuccess(res, "Payment verified successfully", session);
        } else {
            return super.sendError(res, "Payment not completed");
        }
    }
}
