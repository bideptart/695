import { Response, Request } from "express";
import { sendSuccess } from "../helpers/responseHelper";
import BaseController from "./BaseController";
import { IRequest, IAuth } from "../interfaces/IRequest";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import { Op, fn, col, Sequelize, Transaction } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import CompanyLicense from "@/models/CompanyLicense";

interface UpsertRequest {
  first_name?: string;
  last_name?: string;
  site_uuid?: string;
  profile?: string;
  caller_id?: string;
  job_title?: string;
  settings?: string;
  greetings?: string;
  call_forwarding?: string;
}
export default class CompanyLicenseController extends BaseController {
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


  public async list(req: IRequest, res: Response): Promise<object> {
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

    const companyLicense = await CompanyLicense.findAndCountAll(queryOptions);

    return sendSuccess(
      res,
      API_RESPONSE.SUCCESS,
      await paginate(req, companyLicense, { limit, page: parseInt(page) }),
      200
    );
  }
}
