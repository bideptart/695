import BaseController from "../BaseController";
import { IRequestAdmin } from "@/interfaces/IRequest";
import { Response } from "express";
import Provider from "@/models/Admin/Provider";
import { Op } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";

export default class CarrierController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
    }

    public async list(req: IRequestAdmin, res: Response) {
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "providerID",
            sort_dir = "DESC",
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length ?? "25") || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;

        // Build query options
        const queryOptions = {
            where: {
                ...(search && {
                    name: { [Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                }),
            },
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ["providerID"], // Exclude company_uuid from the result
            },
        } as IQuery;

        // Execute query

        const model = await Provider.findAndCountAll(queryOptions);

        // Return the result
        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, model, { limit, page: parseInt(page ?? "1") }),
            200
        );
    }


}
