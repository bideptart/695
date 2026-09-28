import { Response } from "express";
import User from "../models/User";
import { sendSuccess } from "../helpers/responseHelper";
import USER from "../responses/userResponse";
import BaseController from "./BaseController";
import { IRequest, IAuth } from "../interfaces/IRequest";
import Company from "@/models/Company";
import API_RESPONSE from "@/responses/globalResponse";
import { Op, ValidationError } from "sequelize";
import Plan from "@/models/Plan";
import Stripe from "stripe";
import { listSavedCards } from "@/helpers/stripeHelper";
import DIDNumber from "@/models/DIDNumber";
import AUTH from "@/responses/authResponse";
import CommonHelper from "@/helpers/CommonHelper";

export default class ValidatorController extends BaseController {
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

    public async did(req: IRequest, res: Response): Promise<object> {
        const { did_number } = req.body as unknown as { did_number: string };
        const count = await DIDNumber.count({ where: { did_number } });

        if (count > 0) return super.sendError(res, AUTH.DID_NOT_UNIQUE);

        return super.sendSuccess(res, API_RESPONSE.SUCCESS);
    }

    public async account(req: IRequest, res: Response) {
        const headerOrgId = req.headers["x-org-id"];
        const normalizedWebsiteUuid = typeof headerOrgId === "string" ? headerOrgId.trim() : "";

        const {
            email,
            company_name,
            plan_uuid,
            phone,
        } = req.body as unknown as {
            email: string;
            company_name: string;
            amount: any;
            plan_uuid: string;
            licenses: number;
            plan_duration: number;
            phone: string;
        };
        const normalizedPhone = CommonHelper.sanitizePhoneNumber(phone);
        // One person, one account: the email is matched without regard to case or
        // surrounding spaces, the way every mainstream provider treats it.
        const normalizedEmail = String(email ?? "").trim().toLowerCase();

        const userLookup: any = {
            where: {
                [Op.or]: [
                    { email: normalizedEmail }, // Check for the provided email
                    { phone: normalizedPhone }, // Check for the provided phone
                ],
            },
        };

        if (normalizedWebsiteUuid) {
            userLookup.include = [
                {
                    model: Company,
                    as: "company",
                    attributes: ["uuid", "website_uuid"],
                    where: {
                        website_uuid: normalizedWebsiteUuid,
                    },
                    required: true,
                },
            ];
        }

        let _user = await User.findOne(userLookup);
        if (_user)
            return super.sendError(
                res,
                String(_user.email ?? "").trim().toLowerCase() === normalizedEmail
                    ? AUTH.EMAIL_NOT_UNIQUE
                    : AUTH.PHONE_NOT_UNIQUE
            );

        const companyWhere: any = { name: company_name };

        if (normalizedWebsiteUuid) {
            companyWhere.website_uuid = normalizedWebsiteUuid;
        }

        let count = await Company.count({ where: companyWhere });

        if (count > 0) return super.sendError(res, AUTH.COMPANY_NOT_UNIQUE);

        let model = await Plan.findOne({ where: { uuid: plan_uuid } });

        if (!model) return super.sendError(res, USER.PLAN_UNAVAILABLE);
        // Seats never above the plan ceiling.
        if (Number(model.licenses) > 0 && Number(req.body?.licenses) > Number(model.licenses)) {
            return super.sendError(res, `This plan holds up to ${model.licenses} seats.`, { code: "SEATS_ABOVE_PLAN" }, 422);
        }

        // const license_cost = parseFloat(plan_cost) * licenses;
        // let total_cost = license_cost;

        // total_cost = parseFloat(total_cost.toFixed(2));

        // if (total_cost != parseFloat(amount))
        //   return super.sendSuccess(res, USER.PRICE_MISMATCH, {
        //     plan_cost,
        //     license_cost,
        //     total_cost,
        //   });

        return super.sendSuccess(res, API_RESPONSE.SUCCESS);
    }
}
