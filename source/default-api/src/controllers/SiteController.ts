import { Response } from "express";
import { sendSuccess } from "../helpers/responseHelper";
import BaseController from "./BaseController";
import Site from "../models/Site";
import { ISiteCreationAttributes } from "../interfaces/ISite";
import { IAuth, IRequest } from "../interfaces/IRequest";
import insertValidate from "../validators/SiteValidator";
import { Op } from "sequelize";
import API_RESPONSE from "../responses/globalResponse";
import { IQuery } from "../interfaces/IQuery";
import { paginate } from "@/utils/paginate";
import User from "@/models/User";

export default class SiteController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

  public async list(req: IRequest, res: Response) {
    const { company_uuid } = req.auth as IAuth;
    const {
      length = "25",
      page = "1",
      search = null,
      sort_col = "id",
      sort_dir = "DESC",
    } = req.body as Record<string, string | undefined>;

    const limit = parseInt(length, 25) || 25;
    const offset = (parseInt(page, 25) - 1) * limit;

    // Build query options
    const queryOptions = {
      where: {
        company_uuid,
        ...(search && {
          name: { [Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
        }),
      },
      limit,
      offset,
      order: sort_col ? [[sort_col, sort_dir]] : [],
      attributes: {
        exclude: ["company_uuid"], // Exclude company_uuid from the result
      },
    } as IQuery;

    // Execute query

    const sites = await Site.findAndCountAll(queryOptions);

    // Return the result
    return sendSuccess(
      res,
      API_RESPONSE.SUCCESS,
      await paginate(req, sites, { limit, page: parseInt(page) }),
      200
    );
  }

  public async upsert(req: IRequest, res: Response): Promise<object | null> {
    const { error, value } = insertValidate.validate(req.body);
    const { company_uuid } = req.auth as IAuth;
    const { uuid = null } = req.params as { uuid?: string | null };

    if (error) {
      return super.sendError(res, error.details[0].message, 422);
    }

    let site;

    const {
      name,
      address,
      state,
      city,
      country,
      caller_id_type,
      caller_id_name,
      postal_code,
      timezone,
    } = value as ISiteCreationAttributes; // time_format, language, greeting_language, regional_format, business_hour_type, business_hour_value

    const existingSite = await Site.findOne({
      where: { name, address, postal_code },
    });

    if (!uuid && existingSite) {
      return super.sendError(
        res,
        "A site with the same name, address, and postal code already exists.",
        422
      );
    }

    if (uuid) {
      site = await Site.update(
        {
          name,
          address,
          state,
          city,
          country,
          caller_id_type,
          caller_id_name,
          postal_code,
          timezone,
        },
        { where: { uuid }, returning: true }
      );
    } else {
      site = await Site.create({
        name,
        address,
        state,
        city,
        country,
        company_uuid,
        caller_id_type,
        caller_id_name,
        postal_code,
        timezone,
      });
    }

    return sendSuccess(
      res,
      uuid ? API_RESPONSE.UPDATE : API_RESPONSE.INSERT,
      site,
      201
    );
  }

  public async rDelete(req: IRequest, res: Response): Promise<object | null> {
    const { uuid } = req.params;
    await Site.destroy({ where: { uuid } });
    return sendSuccess(res, API_RESPONSE.SUCCESS);
  }

  public async siteUserList(req: IRequest, res: Response) {
    const {
      length = "25",
      page = "1",
      search = null,
      sort_col = "id",
      sort_dir = "DESC",
      type = "outbound",
      site_uuid,
    } = req.body as Record<string, string | undefined>;
    const limit = parseInt(length ?? "25") || 25;
    const offset = (parseInt(page ?? "1") - 1) * limit;
    const queryOptions = {
      where: {
        site_uuid: site_uuid,
        company_uuid: req.auth?.company_uuid,
      },
      limit,
      offset,
      order: sort_col ? [[sort_col, sort_dir]] : []
    } as IQuery;

    // Execute query
    const response = await User.findAndCountAll(queryOptions);

    if (response) {
      return sendSuccess(
        res,
        API_RESPONSE.SUCCESS,
        await paginate(req, response, { limit, page: parseInt(page) }),
        200
      );
    }
  }
}
