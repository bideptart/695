import BaseController from "../BaseController";
import { IAuth, IRequestAdmin } from "@/interfaces/IRequest";
import { Response } from "express";
import { Op, Sequelize } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import User from "@/models/User";
import Joi from "joi";
import Plan from "@/models/Plan";
import Company from "@/models/Company";
import TempUser from "@/models/TempUser";
import { sendEmail } from "@/helpers/emailHelper";
import CommonHelper from "@/helpers/CommonHelper";
import fs from "fs";
import { log } from "console";

export default class CustomersController extends BaseController {
  constructor() {
    super();
    this.list = this.list.bind(this);
    this.upsert = this.upsert.bind(this);
    this.remove = this.remove.bind(this);
    this.removeInvited = this.removeInvited.bind(this);
    this.info = this.info.bind(this);
  }

  public async list(req: IRequestAdmin, res: Response) {
    const {
      page = "1",
      search = null,
      filter = [],
      sort_col = "id",
      sort_dir = "DESC",
    } = req.body as Record<string, string | undefined>;

    const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
    const offset = (parseInt(page ?? "1") - 1) * limit;
    const filters = Array.isArray(filter) ? filter : [];
    // Build query options
    const queryOptions = {
      where: {
        role: "ADMIN",
        ...(search && {
          [Op.and]: [
            Sequelize.where(
              Sequelize.fn(
                "CONCAT",
                Sequelize.col("first_name"),
                " ",
                Sequelize.col("last_name"),
              ),
              { [Op.like]: `%${search}%` },
            ),
          ],
        }),
        ...(filters.length > 0 && {
          [Op.and]: filters.map(({ key, value }) => {
            if (key === "name") {
              return {
                [Op.or]: [
                  Sequelize.where(
                    Sequelize.fn(
                      "CONCAT",
                      Sequelize.col("first_name"),
                      " ",
                      Sequelize.col("last_name"),
                    ),
                    { [Op.like]: `%${value}%` },
                  ),
                ],
              };
            }
            if (typeof value === "object" && value) {
              return { [key]: value }; // Handling { label, value } objects
            }
            return { [key]: value };
          }),
        }),
      },
      include: [
        {
          model: Company,
          as: "company", // Ensure this matches the association in your models
          attributes: [
            "uuid",
            "name",
            "address",
            "city",
            "state",
            "country",
            "postal_code",
          ], // Select only necessary fields
          include: [
            {
              model: Plan,
              as: "plan",
              attributes: [
                "uuid",
                "plan_name",
              ], // Fetch plan details
            },
          ],
        },
      ],
      limit,
      offset,
      order: sort_col ? [[sort_col, sort_dir]] : [],
      attributes: {
        exclude: ["id", "password"], // Exclude company_uuid from the result
      },
    } as IQuery;

    // Execute query

    const model = await User.findAndCountAll(queryOptions);

    // Return the result
    return this.sendSuccess(
      res,
      API_RESPONSE.SUCCESS,
      await paginate(req, model, { limit, page: parseInt(page ?? "1") }),
      200,
    );
  }

  public async upsert(req: IRequestAdmin, res: Response) {
    /**
     * @type {validator} - schema to check the params are in proper format
     * @returns {error,value}
     */

    const upsertUserValidator = Joi.object({
      uuid: Joi.string().optional(),
      first_name: Joi.string().required().min(3).max(20),
      last_name: Joi.string().required().min(1).max(20),
      phone: Joi.string().required().max(15),
      email: Joi.alternatives().conditional("uuid", {
        is: Joi.exist(),
        then: Joi.string().email().max(60).optional(),
        otherwise: Joi.string().email().max(60).required(),
      }),
      company_name: Joi.string().required().max(100),
      company_address: Joi.string().required().max(100),
      city: Joi.string().required().min(3).max(35),
      state: Joi.string().required().min(3).max(35),
      country: Joi.string().required().min(3).max(35),
      postal_code: Joi.string().required().min(4).max(10),
      plan_uuid: Joi.string().required(),
    });

    const { error, value } = upsertUserValidator.validate(req.body);

    if (error) {
      return this.sendError(res, error.details[0].message, 422);
    }

    const {
      uuid = null,
      first_name,
      last_name,
      phone,
      email,
      company_name,
      company_address,
      city,
      state,
      country,
      postal_code,
      plan_uuid,
    } = value;

    /**
     * Duplicate email check in temp_users table
     * @returns {Object} - An object indicating whether the email already exists or not.
     */
    if (!uuid) {
      const tempEmailCheck = await TempUser.findOne({ where: { email } });

      if (tempEmailCheck) {
        // Email duplciate
        return this.sendError(res, "Email already exists in invited users.");
      }

      /**
       * Duplicate email check in users table
       * @returns {Object} - An object indicating whether the email already exists or not.
       */

      const emailCheck = await User.findOne({ where: { email } });

      if (emailCheck) {
        // Email duplciate
        return this.sendError(res, "Email already exists.");
      }
    }

    /***
     * Check if, given plans exists
     * @return {Object} - means the plan exists.
     */

    const planCheck = await Plan.findOne({ where: { uuid: plan_uuid } });

    if (!planCheck) {
      // Plan not found
      return this.sendError(res, "Plan not found.");
    }

    if (uuid) {
      await TempUser.update(
        {
          first_name,
          last_name,
          phone,
          company_name,
          company_address,
          city,
          state,
          country,
          postal_code,
          plan_uuid,
        },
        { where: { uuid }, returning: true },
      );
    } else {
      /**
       * INSERT CASE
       * @return {SUCCESS|ERROR}
       */
      const newUser = await TempUser.create({
        first_name,
        last_name,
        phone,
        email,
        company_name,
        company_address,
        city,
        state,
        country,
        postal_code,
        plan_uuid,
      });

      const orgId = (req.auth as IAuth)?.org_id ?? "";
      const requestWebsiteUrl = String(req.headers.origin ?? "");
      const getWebsiteUrl = orgId
        ? await CommonHelper.getWebsiteUrl(orgId)
        : requestWebsiteUrl;
      const _websiteUrl = `${getWebsiteUrl}/invitation/${newUser.uuid}`;
      sendEmail({
        email,
        subject: "Welcome Email",
        template_data: { url: _websiteUrl, email },
        template: "invitation",
      })
        .then((_response) => {
        })
        .catch((error) => {
        });
    }

    if (!fs.existsSync("documents")) {
      fs.mkdirSync("documents", { recursive: true }); // Create the folder if not exists
    }

    const data = await TempUser.findAll({
      attributes: [
        "uuid",
        "first_name",
        "last_name",
        "email",
        "phone",
        "company_name",
        "company_address",
        "plan_uuid",
        ["city", "company_city"],
        ["state", "company_state"],
        ["country", "company_country"],
        ["postal_code", "company_postal_code"],
      ],
    });
    const jsonData = JSON.stringify(data, null, 2);
    fs.writeFileSync("documents/temp_users.json", jsonData, "utf-8");

    return this.sendSuccess(res, "Customer created successfully");
  }

  // public async update(req: IRequestAdmin, res: Response): Promise<Object> {

  // }

  public async invited(req: IRequestAdmin, res: Response): Promise<Object> {
    const {
      page = "1",
      search = null,
      sort_col = "id",
      sort_dir = "DESC",
      filter = [],
    } = req.body as Record<string, string | undefined>;

    const limit = parseInt(req.body.limit ?? "25"); // Directly parsing req.body.limit
    const offset = (parseInt(page ?? "1") - 1) * limit;
    const filters = Array.isArray(filter) ? filter : [];

    // Build query options
    const queryOptions = {
      where: {
        ...(search && {
          [Op.and]: [
            Sequelize.where(
              Sequelize.fn(
                "CONCAT",
                Sequelize.col("first_name"),
                " ",
                Sequelize.col("last_name"),
              ),
              { [Op.like]: `%${search}%` },
            ),
          ],
        }),
        ...(filters.length > 0 && {
          [Op.and]: filters.map(({ key, value }) => {
            if (key === "name") {
              return {
                [Op.or]: [
                  Sequelize.where(
                    Sequelize.fn(
                      "CONCAT",
                      Sequelize.col("first_name"),
                      " ",
                      Sequelize.col("last_name"),
                    ),
                    { [Op.like]: `%${value}%` },
                  ),
                ],
              };
            }
            return { [key]: value };
          }),
        }),
      },
      limit,
      offset,
      order: sort_col ? [[sort_col, sort_dir]] : [],
      attributes: {
        exclude: ["id"], // Exclude company_uuid from the result
      },
    } as IQuery;

    // Execute query

    let model: any = await TempUser.findAndCountAll(queryOptions);
    model = await paginate(req, model, { limit, page: parseInt(page ?? "1") });

    // Return the result
    return super.sendSuccess(res, API_RESPONSE.SUCCESS, model);
  }

  public async removeInvited(
    req: IRequestAdmin,
    res: Response,
  ): Promise<Object> {
    const { uuid } = req.params;
    await TempUser.destroy({ where: { uuid } });
    // Stripe disable still needs to be done
    return this.sendSuccess(res, "Invited User deleted successfully");
  }

  public async remove(req: IRequestAdmin, res: Response): Promise<Object> {
    const { uuid } = req.params;
    await User.destroy({ where: { uuid } });
    // Stripe disable still needs to be done
    return this.sendSuccess(res, "Customer deleted successfully");
  }

  public async info(req: IRequestAdmin, res: Response): Promise<Object> {
    const { uuid } = req.params;
    const user = await User.findOne({ where: { uuid } });

    return this.sendSuccess(res, "Customer get successfully", user);
  }
}
