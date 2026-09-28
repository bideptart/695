import { Response, Request } from "express";
import BaseController from "../BaseController";
import { Includeable, Sequelize, WhereOptions, Op } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import User from "@/models/User";
import Billing from "@/models/Billing";
import Company from "@/models/Company";
import { getAfterTomorrowDateRange, getTodayDateRange } from "@/utils";
import { billingSummaryLogs } from "@/services/SummaryLogsService";
import { applyCommonFilter } from "@/helpers/filterHelper";
import { globalSearchFilterBilling } from "@/utils/searchFiltersGlobal";
import Plan from "@/models/Plan";
import { IAuth, IRequestAdmin } from "@/interfaces/IRequest";
import WebsiteSettings from "@/models/Admin/Organisation";

export default class BillingsController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
    }

    public async listOLD(req: Request, res: Response) {
        const {
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            filter = [],
            log_key = null,
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
        const offset = (parseInt(page ?? "1") - 1) * limit;
        const filters = Array.isArray(filter) ? filter : [];

        // Build query options
        const queryOptions = {
            limit,
            offset,
            attributes: [
                'bill_no',
                'paid_date',
                'mode',
                'type',
                'amount',
                'total_amount',
                'uuid',
                'user_uuid',
                'company_uuid',
                'desc'
            ],
            include: [
                {
                    model: User,
                    as: "user",
                    attributes: [
                        // 'first_name',
                        // 'last_name',
                        'email',
                        [Sequelize.literal("CONCAT(`user`.`first_name`, ' ', `user`.`last_name`)"), 'name']
                    ],
                    required: false
                },
                {
                    model: Company,
                    as: "company_details",
                    attributes: ['name'],
                    required: false
                }
            ],
            where: {
                ...(search && {
                    where: Sequelize.where(
                        Sequelize.fn(
                            'CONCAT',
                            Sequelize.col('user.first_name'),
                            ' ',
                            Sequelize.col('user.last_name')
                        ),
                        {
                            [Op.like]: `%${search}%`
                        }
                    )
                }),
                ...(filters.length > 0 && {
                    [Op.and]: filters.map(({ key, value }) => {
                        if (key == "amount") {
                            return Sequelize.where(
                                Sequelize.literal("amount / 100"),
                                { [Op.eq]: parseFloat(value) }
                            );
                        }
                        if (key == "name") {
                            return Sequelize.where(
                                Sequelize.fn(
                                    "CONCAT",
                                    Sequelize.col("user.first_name"),
                                    " ",
                                    Sequelize.col("user.last_name")
                                ),
                                { [Op.like]: `%${value}%` }
                            );
                        }
                        if (key == "company_name") {
                            return Sequelize.where(
                                Sequelize.fn(
                                    "CONCAT",
                                    Sequelize.col("company_details.name"),
                                    " ",
                                ),
                                { [Op.like]: `%${value}%` }
                            );
                        }
                        if (key == "date") {
                            if (typeof value === 'object' && value && 'from' in value && 'to' in value) {
                                const dateRange = value as { from: string; to: string };
                                return {
                                    paid_date: {
                                        [Op.between]: [new Date(dateRange.from), new Date(dateRange.to)],
                                    }
                                };
                            }
                            return {};
                        }
                        return { [key]: value };
                    })
                })
            },
            order: sort_col ? [[sort_col, sort_dir]] : [],
        } as unknown as IQuery;

        //summery logs
        const { logs, specs } = await billingSummaryLogs(Billing);

        const model = await Billing.findAndCountAll(queryOptions);

        // Return the result
        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            {
                logs,
                ...(await paginate(req, model, { limit, page: parseInt(page ?? "1") }))
            },
            200
        );
    }

    public async list(req: IRequestAdmin, res: Response) {
        const {
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            filter = [],
            log_key = null,
            value = null, // Added value for log_key filtering
            listType = null, // Added listType for filtering based on status or type
        } = req.body as Record<string, string | undefined>;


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

        const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
        const offset = (parseInt(page ?? "1") - 1) * limit;



        const where: WhereOptions = {
            "type": {
                [Op.in]: [
                    'Refund',
                    'DID Charges',
                    'DID Monthly Charges',
                    'TOPUP',
                    'DID Renew',
                    'Plan Renew',
                    'License Purchase',
                    'Plan Payment',
                    'DID Purchase',
                ]
            }
        }; // Base where condition to exclude TOPUP transactions

        if (listType === 'completed') {
            where.status = 'Completed';
        } else if (listType === 'pending') {
            where.status = 'Pending';
        } else if (listType === 'failed') {
            where.status = 'Failed';
        } else if (listType === 'refund') {
            where.status = 'Refunded';
        }

        if (search) {
            globalSearchFilterBilling(search, where);
        }
        const include: Includeable[] = [
            {
                model: User,
                as: "user",
                attributes: [
                    'email',
                    [Sequelize.literal("CONCAT(`user`.`first_name`, ' ', `user`.`last_name`)"), 'name']
                ],
                required: false
            },
            {
                model: Company,
                as: "company_details",
                attributes: ['name'],
                required: false
            }
        ];

        if (Array.isArray(filter) && filter.length) {
            applyCommonFilter(where, include, filter);
        }

        const companies = await Company.findAll({
            where: { website_uuid: org_id },
            attributes: ['uuid']
        });

        const companyUuids = companies.map(c => c.get('uuid'));

        const { logs, specs } = await billingSummaryLogs(Billing);

        const finalWhere: WhereOptions = {
            company_uuid: companyUuids,
            ...where,
            ...(log_key && specs[log_key] ? specs[log_key] : {}),
            ...(log_key === 'plan_uuid' && value ? { plan_uuid: value } : {})
        };

        const queryOptions = {
            where: finalWhere,
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: ['bill_no',
                'paid_date',
                'mode',
                'type',
                'amount',
                'total_amount',
                'uuid',
                'user_uuid',
                'company_uuid',
                'desc', 'status', 'plan_uuid'],
            include,
        } as IQuery;




        const model = await Billing.findAndCountAll(queryOptions);

        const planBreakdown = await Billing.findAll({
            attributes: [
                'plan_uuid',
                [Sequelize.fn('COUNT', Sequelize.col('Billing.plan_uuid')), 'count'],
                [Sequelize.fn('SUM', Sequelize.col('total_amount')), 'total_amount_sum']
            ],
            where: {
                plan_uuid: {
                    [Op.ne]: 0
                },

            },
            include: [
                {
                    model: Plan,
                    as: 'plan',
                    attributes: ['plan_name', 'cost'],
                    // required: true, // 🔥 Only include companies with existing Plan inner join
                }
            ],
            group: ['Billing.plan_uuid', 'plan.plan_name']
        });

        // Return the result
        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            {
                logs, planBreakdown,
                ...(await paginate(req, model, { limit, page: parseInt(page ?? "1") }))
            },
            200
        );
    }

}
