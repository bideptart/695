import { IAuth, IRequestAdmin } from "@/interfaces/IRequest";
import BaseController from "../BaseController";
import Site from "@/models/Site";
import { Response } from "express";
import { Op } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import { paginate } from "@/utils/paginate";
import Joi, { ValidationError } from "joi";
import { ISiteCreationAttributes } from "@/interfaces/ISite";
import CommonHelper from "@/helpers/CommonHelper";
import { hasHtmlMarkup } from "@/utils/inputSecurity";

export default class SiteController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.upsert = this.upsert.bind(this);
        this.remove = this.remove.bind(this);
    }



    public async list(req: IRequestAdmin, res: Response) {
        const { length = '25', page = '1', search = null, sort_col = "id", sort_dir = "DESC", filter = [] } = req.body as Record<string, any>;
        const { company_uuid } = req.body;
        const limit = parseInt(length ?? '25') || 25;
        const offset = (parseInt(page ?? "1") - 1) * limit;
        const where = { company_uuid } as Record<string, string | object>

        if (search) {

            Object.assign(
                where,
                CommonHelper.buildSearch(search, [
                    'name',
                    'address',
                    'country',
                    'city',
                    'state',
                    'email',
                    'phone',
                ])
            );
        }

        if (filter.length) {
            filter.forEach(({ key, value }: { key: string, value: string }): void => {
                where[key] = value
            })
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
        } as IQuery;

        // Execute query

        const sites = await Site.findAndCountAll(queryOptions);

        // Return the result
        return this.sendSuccess(res, "Success", await paginate(req, sites, { limit, page: parseInt(page ?? "1") }), 200);
    }

    public async upsert(req: IRequestAdmin, res: Response) {
        const { company_uuid } = req.auth as IAuth;
        const { uuid = null } = req.params as { uuid?: string };
        const validator = Joi.object({
            name: Joi.string().optional().min(3).max(40).custom((value, helpers) => {
                if (hasHtmlMarkup(value)) {
                    return helpers.error("string.html");
                }
                return value.trim();
            }).messages({
                "string.html": "Site name cannot contain HTML markup.",
            }),
            address: Joi.string().optional(),
            city: Joi.string().optional(),
            state: Joi.string().optional(),
            country: Joi.string().optional(),
            postal_code: Joi.string().optional()
        });
        const { error, value } = validator.validate(req.body) as {
            error: ValidationError;
            value: Record<string, any>;
        };

        if (error) {
            return this.sendError(res, error.details[0].message)
        }


        if (uuid) {
            await Site.update(value, { where: { uuid, company_uuid } })
        } else {
            const siteData: ISiteCreationAttributes = {
                company_uuid: company_uuid,
                name: value?.name,
                address: value?.address,
                city: value?.city,
                state: value?.state,
                country: value?.country,
                postal_code: value?.postal_code,
                caller_id_type: value?.caller_id_type ?? "CUSTOM",
            };
            await Site.create(siteData);
        }

        return this.sendSuccess(res, `Record ${uuid ? "updated" : "inserted"} successfully.`);
    }

    public async remove(req: IRequestAdmin, res: Response) {
        const { uuid } = req.params;
        await Site.destroy({ where: { uuid } })
        return this.sendSuccess(res, "Record deleted successfully.");
    }
}
