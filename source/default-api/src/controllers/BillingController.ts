import { Response, Request } from "express";
import { Includeable, Op, Sequelize } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import User from "@/models/User";
import BaseController from "./BaseController";
import Billing from "@/models/Billing";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import DIDNumber from "@/models/DIDNumber";
import PaymentDispute from "@/models/PaymentDispute";

export default class BillingController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
    }

    public async list(req: IRequest, res: Response) {
        const {
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
            filter = [],
            filter_date = []
        }: any = req.body as Record<string, string | undefined>;
        const { uuid, company_uuid } = req.auth as IAuth;

        const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
        const offset = (parseInt(page ?? "1") - 1) * limit;
        let where: any = { company_uuid };

        if (filter.length > 0) {
            filter.forEach(({ key, value }: { key: string, value: string }): void => {
                where[key] = { [Op.like]: `%${value}%` }
            })
        }

        if (filter_date?.from && filter_date?.to) {
            where["created_at"] = {
                [Op.between]: [
                    `${filter_date.from} 00:00:00`,
                    `${filter_date.to} 23:59:59`,
                ],
            };
        }

        const include: Includeable[] = [
            {
                model: DIDNumber,
                as: "did_detail",
                attributes: ['did_number'],
                required: false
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
            }
        ];

        // Build query options
        const queryOptions = {
            limit,
            offset,
            where,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ["id"], // Exclude company_uuid from the result
            },
            include
        } as unknown as IQuery;

        // Execute query

        const model = await Billing.findAndCountAll({
            ...queryOptions,
        });

        // Return the result
        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, model, { limit, page: parseInt(page ?? "1") }),
            200
        );
    }
}
