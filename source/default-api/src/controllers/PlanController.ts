import { Request, Response } from "express";
import BaseController from "./BaseController";
import fs from "fs";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import RequestPlan from "@/models/RequestPlan";
import API_RESPONSE from "@/responses/globalResponse";
import { log } from "console";
import Company from "@/models/Company";
import moment from "moment";
import Plan from "@/models/Plan";
import Stripe from "stripe";
import User from "@/models/User";
import Card from "@/models/Card";
import { Op, col, fn, literal } from "sequelize";
import { IQuery } from "@/interfaces/IQuery";
import { paginate } from "@/utils/paginate";
import { SmsController } from "./SmsController";
import CommonHelper from "@/helpers/CommonHelper";
import Joi from "joi";
import PlanRequest from "@/models/PlanRequest";
import { MediaApiService } from "@/services/MediaApiService";
import { createPaymentIntent } from "@/helpers/stripeHelper";
import CallRate from "@/models/Admin/CallRate";
import SmsRate from "@/models/Admin/SmsRate";
import { sequelize } from "@/config/database";
import jwt from "jsonwebtoken"; // plan-list-visibility

export default class PlanController extends BaseController {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.info = this.info.bind(this);
        this.changePlanRequest = this.changePlanRequest.bind(this);
        this.cancelPlanRequest = this.cancelPlanRequest.bind(this);
    }
    public async list(req: any, res: Response): Promise<object | Array<Object>> {
        // const rawData = fs.readFileSync(`documents/plans.json`, "utf-8");
        // const jsonData = JSON.parse(rawData);
        // const activePlans = jsonData.filter((plan: any) => plan.status === 'A');
        // return this.sendSuccess(res, "Success", { data: activePlans });


        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "ASC",
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length, 25) || 25;
        const offset = (parseInt(page, 25) - 1) * limit;

        // plan-list-visibility: the public list is what is for sale (show_on_pricing).
        // A signed-in caller also gets the plan their company is on, even when it is
        // hidden from new customers - the Plan, Storage and Change plan screens look
        // their own plan up in this list. An invalid or absent token means the public
        // list, never an error: the pricing page calls this with no token at all.
        let ownPlanUuid: string | null = null;
        try {
            const header = String(req.headers?.authorization || "");
            const parts = header.split(" ");
            if (parts.length === 2 && parts[0] === "Bearer" && process.env.JWT_SECRET) {
                const decoded: any = jwt.verify(parts[1], process.env.JWT_SECRET as string);
                const userUuid = String(decoded?.uuid ?? "").trim();
                if (userUuid) {
                    const user: any = await User.findOne({ where: { uuid: userUuid }, attributes: ["uuid", "company_uuid"] });
                    if (user?.company_uuid) {
                        const company: any = await Company.findOne({ where: { uuid: user.company_uuid }, attributes: ["uuid", "plan_uuid"] });
                        ownPlanUuid = company?.plan_uuid ? String(company.plan_uuid) : null;
                    }
                }
            }
        } catch {
            ownPlanUuid = null;
        }
        const visibility = ownPlanUuid
            ? { [Op.or]: [{ show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
            : { show_on_pricing: 1 };
        // Build query options
        const queryOptions = {
            where: {
                ...(search && {
                    name: { [Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                }),
                status: 'A',
                ...visibility,
            },
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ["company_uuid"], // Exclude company_uuid from the result
            },
        } as IQuery;

        // Execute query

        const sites = await Plan.findAndCountAll(queryOptions);

        // Return the result
        return this.sendSuccess(
            res,
            API_RESPONSE.SUCCESS,
            await paginate(req, sites, { limit, page: parseInt(page) }),
            200
        );
    }

    // Should be releasedd in future
    public async info(req: Request, res: Response): Promise<object> {
        try {
            const { plan_uuid } = req.params

            const planDetail = await Plan.findOne({
                attributes: ['uuid', 'plan_name', 'cost', 'licenses', 'did_countries'],
                where: { uuid: plan_uuid }
            });
            if (!planDetail) { return this.sendError(res, "Plan does not exist"); }

            return this.sendSuccess(res, "Plan details retrieved successfully", planDetail);
        } catch (error: any) {
            throw new Error(`${error?.message}`);
        }
    }

    public async changePlanRequest(req: IRequest, res: Response): Promise<object> {
        const { company_uuid, domain, extension, caller_id, email } = req.auth as IAuth;
        const { requested_plan_uuid, type, duration, action_type } = req.body

        const companyDetail: any = await Company.findOne({ where: { uuid: company_uuid }, attributes: ['plan_expiration_date', 'licenses'] });

        if (type === 'IMMEDIATE') {
            await Company.update(
                {
                    plan_uuid: requested_plan_uuid,
                    plan_duration: duration,
                },
                {
                    where: { uuid: company_uuid }
                }
            );
        } else {

            // const company_licenses = await CompanyLicense.findAll({
            //   where: { company_uuid }
            // });

            // let revoked_licenses = 0;
            // let free_licenses = 0;
            // let free_revoked_licenses = 0;
            // let user_revoked_licenses = 0;
            // let used_licenses = 0;

            // for (let license of company_licenses) {
            //   if (license?.user_uuid && !license?.is_license_revoked) {
            //     used_licenses++;
            //   }

            //   if (license?.is_license_revoked) {
            //     revoked_licenses++;
            //   }

            //   if (!license?.is_license_revoked && !license?.user_uuid) {
            //     free_licenses++;
            //   }

            //   if (license?.is_license_revoked && !license?.user_uuid) {
            //     free_revoked_licenses++;
            //   }

            //   if (license?.is_license_revoked && license?.user_uuid) {
            //     user_revoked_licenses++;
            //   }
            // }

            // let downgrade_limit: any;

            // if (action_type === "DOWNGRADE") {
            //   const upcoming_plan_detail: any = await Plan.findOne({
            //     where: { uuid: requested_plan_uuid },
            //     attributes: ["licenses"]
            //   });

            //   if (upcoming_plan_detail) {
            //     let allowed_licenses = Number(upcoming_plan_detail.licenses);
            //     let current_licenses = used_licenses + free_licenses;

            //     if (allowed_licenses !== current_licenses) {
            //       let revoke_license_request =
            //         Number(companyDetail.licenses) - allowed_licenses;

            //       let min_user_downgrade =
            //         used_licenses > allowed_licenses
            //           ? used_licenses - allowed_licenses
            //           : 0;

            //       downgrade_limit = {
            //         min_user_downgrade,
            //         free_downgrade:
            //           revoke_license_request - min_user_downgrade
            //       };
            //       return super.sendSuccess(res, "Success", downgrade_limit);
            //     }
            //   }
            // }

            let notification_message = `We received your plan change request. It’ll apply from the next billing date unless cancelled.`;
            if (action_type === 'CANCEL') {
                notification_message = `We received your plan cancel request. It’ll apply from the next billing date unless cancelled.`;
            }
            let notificationPayloadData: any = {
                type: 'change_plan_request',
                // email_notification: {
                //   subject: 'Password Reset',
                //   body: 'FORGOT_PASSWORD_NOTIFICATION',
                //   template: true,
                //   data: {
                //     name: `${getUser.first_name} ${getUser.last_name}`,
                //     forgot_password_link: verificationLink
                //   }
                // },
                email_notification: null,
                socket_notification: {
                    data: {
                        domain: domain,
                        extension: extension,
                        type: 'change_plan_request',
                        from: 'INTERNAL',
                        didNumber: caller_id,
                        time: new Date(),
                        description: notification_message
                    }
                },
                sms_notification: {
                    data: {
                        body: notification_message
                    }
                }
            }

            await SmsController.sendNotification(notificationPayloadData, email, null, req, company_uuid ?? null);
            const checkDuplicate = await RequestPlan.findOne({
                where: {
                    company_uuid,
                    status: "P",
                },
            });
            if (!checkDuplicate) {
                await RequestPlan.create({
                    company_uuid,
                    plan_uuid: requested_plan_uuid,
                    type,
                    duration,
                    status: "P",
                    action_type,
                    next_billing_date: new Date(moment.utc(companyDetail?.plan_expiration_date, 'YYYY-MM-DD').add(1, 'day').format('YYYY-MM-DD')),
                    description: 'Plan request',
                });
            } else {
                await RequestPlan.update({
                    plan_uuid: requested_plan_uuid,
                    type,
                    duration,
                    status: "P",
                    action_type,
                    next_billing_date: new Date(moment.utc(companyDetail?.plan_expiration_date, 'YYYY-MM-DD').add(1, 'day').format('YYYY-MM-DD')),
                    description: 'Plan request'
                }, {
                    where: {
                        company_uuid: company_uuid
                    }
                });
            }
        }

        return super.sendSuccess(res, "Success");
    }

    public async cancelPlanRequest(req: IRequest, res: Response): Promise<object> {
        const { uuid } = req.params;
        const { company_uuid } = req.auth as IAuth;
        const model = await RequestPlan.findOne({ where: { uuid, company_uuid } });
        if (model) {
            await RequestPlan.destroy({ where: { uuid, company_uuid } });
            return this.sendSuccess(res, "Request cancelled successfully.");
        }
        return this.sendError(res, "Not found");
    }

    public async calculatePlanTax(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const headerOrgId = req.headers["x-org-id"];
            const resolvedHeaderOrgId =
                typeof headerOrgId === "string" ? headerOrgId.trim() : "";

            let {
                plan_uuid,
                company_uuid,
                website_uuid,
                org_id,
                licenses,
                plan_duration,
                line1,
                country,
                city,
                state,
                postal_code,
                type,
            } = req.body;

            const resolvedCompanyUuid =
                String(company_uuid ?? req.auth?.company_uuid ?? "").trim() || null;
            const resolvedWebsiteUuid =
                String(
                    website_uuid ?? org_id ?? req.auth?.org_id ?? resolvedHeaderOrgId,
                ).trim() || null;

            let taxResponse = await CommonHelper.calculatePlanTax(
                plan_uuid,
                resolvedCompanyUuid,
                licenses,
                plan_duration,
                line1,
                country,
                city,
                state,
                postal_code,
                null,
                type,
                resolvedWebsiteUuid,
            );

            return super.sendSuccess(response, "Tax details retrieved successfully", taxResponse);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }


    public async customizePlan(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;

            const schema = Joi.object({
                name: Joi.string().trim().min(2).max(255).required(),
                email: Joi.string().email().required(),
                contact: Joi.string().trim().optional(),
                message: Joi.alternatives().try(Joi.object(), Joi.string()).required(),
                website_uuid: Joi.string().uuid().optional().allow(null, ""),
            });

            const { error, value } = schema.validate(req.body);
            if (error) {
                return super.sendError(response, error.details[0].message, 422);
            }

            const { name, email, contact, message, website_uuid } = value;
            const normalizedWebsiteUuid = String(website_uuid ?? "").trim() || null;

            const planRequest = await PlanRequest.create({
                website_uuid: normalizedWebsiteUuid,
                full_name: name,
                email,
                contact,
                message,
            });


            return super.sendSuccess(
                response,
                "Plan request submitted successfully",
                planRequest,
                201
            );

        } catch (error: any) {
            console.error("Customize plan error:", error);
            return super.sendError(response, error.message || "Something went wrong", 500);
        }
    }

    public async getCompanyBucketSize(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const companyUuid = req.auth?.company_uuid;

            const company = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "plan_uuid", "extra_storage_space"],
            });
            if (!company) {
                return super.sendError(response, "Company not found", null, 422);
            }

            const plan = await Plan.findOne({
                where: { uuid: company.plan_uuid },
                attributes: ["uuid", "free_storage"],
            });
            if (!plan) {
                return super.sendError(response, "Plan not found", null, 422);
            }

            const requestData = {
                uuid: companyUuid
            }

            const mediaApiResponse = await MediaApiService.callMediaApi(
                "get-bucket-size",
                "POST",
                requestData, // Data if it's a POST request
            );

            const responseData = {
                used_storage: mediaApiResponse?.data?.data?.result,
                extra_storage_space_gb: Number(company.extra_storage_space ?? 0),
                plan_free_storage_gb: Number(plan.free_storage ?? 0),
                total_allowed_storage_gb: Number(plan.free_storage ?? 0) + Number(company.extra_storage_space ?? 0)
            }

            return super.sendSuccess(
                response,
                "Success",
                responseData,
                200
            );
        } catch (error: any) {
            return super.sendError(response, error?.message, null, 500);
        }
    }

    public async buyExtraStorage(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const requestedData = req.body;
            const companyUuid = req.auth?.company_uuid;

            const company = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "plan_uuid", "extra_storage_space", "stripe_token"],
            });
            if (!company) {
                return super.sendError(response, "Company not found", null, 422);
            }

            const plan = await Plan.findOne({
                where: { uuid: company.plan_uuid },
                attributes: ["uuid", "free_storage", "per_gb_price"],
            });
            if (!plan) {
                return super.sendError(response, "Plan not found", null, 422);
            }

            const requestedExtraStorageSpace = Number(requestedData?.extra_storage_space ?? 0);
            if (!Number.isFinite(requestedExtraStorageSpace) || requestedExtraStorageSpace <= 0) {
                return super.sendError(response, "extra_storage_space must be a valid number greater than 0", null, 422);
            }

            const currentExtraStorageSpace = Number(company.extra_storage_space ?? 0);
            const extraStorageSpace = requestedExtraStorageSpace + currentExtraStorageSpace;
            const perGbPrice = Number(plan.per_gb_price ?? 0);
            const price = Number((requestedExtraStorageSpace * perGbPrice).toFixed(2));
            const getMonthlyProratedCost = await CommonHelper.getMonthlyProratedCost(price);
            const proratedCost = Number(getMonthlyProratedCost?.proratedCost ?? 0);
            const chargeAmountInCents = Number(getMonthlyProratedCost?.proratedCostInCents ?? 0);
            const proratedPerGbPrice = Number((proratedCost / requestedExtraStorageSpace).toFixed(2));

            if (chargeAmountInCents <= 0) {
                return super.sendError(response, "Calculated amount must be greater than 0", null, 422);
            }

            const requestedPaymentMethodId = String(requestedData?.payment_method_id ?? "").trim();
            const requestedCardId = String(requestedData?.card_id ?? "").trim();
            let paymentMethodId = requestedPaymentMethodId;

            if (!paymentMethodId && requestedCardId) {
                const selectedCard = await Card.findOne({
                    where: {
                        company_uuid: companyUuid,
                        [Op.or]: [{ uuid: requestedCardId }, { card_id: requestedCardId }],
                    },
                    attributes: ["payment_method_id"],
                });
                paymentMethodId = String(selectedCard?.payment_method_id ?? "").trim();
            }

            if (!paymentMethodId) {
                return super.sendError(response, "Please provide payment_method_id or card_id", null, 422);
            }

            const customerId = String(company.stripe_token ?? "").trim();
            if (!customerId) {
                return super.sendError(response, "Payment customer not found", null, 422);
            }

            let paymentRequest = await createPaymentIntent(
                chargeAmountInCents,
                "usd",
                customerId,
                paymentMethodId,
                {
                    purpose: "buy_extra_storage",
                    triggered_by: "buy_extra_storage",
                    user_id: req.auth?.uuid,
                    company_uuid: companyUuid,
                    company_id: companyUuid,
                    current_extra_storage_space_gb: currentExtraStorageSpace,
                    requested_extra_storage_space_gb: requestedExtraStorageSpace,
                    total_extra_storage_space_gb: extraStorageSpace,
                    amount: proratedPerGbPrice,
                    per_gb_price: perGbPrice,
                    prorated_per_gb_price: proratedPerGbPrice,
                    totalAmount: proratedCost,
                    actual_totalAmount: price,
                    prorated_cost_in_cents: chargeAmountInCents,
                    notification_message: `Extra storage purchase initiated for ${requestedExtraStorageSpace}GB.`,
                },
                companyUuid,
            );

            if (!paymentRequest.success) {
                return super.sendError(response, String(paymentRequest?.message ?? "Unable to create payment intent"), null, 422);
            }

            const paymentResponse = paymentRequest.data as Stripe.PaymentIntent;
            if (!paymentResponse) {
                return super.sendError(response, "Payment intent response not found", null, 422);
            }

            if (paymentResponse.status !== "succeeded" && paymentResponse.status !== "requires_action") {
                return super.sendError(response, `Payment failed with status: ${paymentResponse.status}`, null, 422);
            }

            const responseData = {
                requested_extra_storage_space_gb: requestedExtraStorageSpace,
                current_extra_storage_space_gb: currentExtraStorageSpace,
                extra_storage_space_gb: extraStorageSpace,
                per_gb_price: perGbPrice,
                prorated_per_gb_price: proratedPerGbPrice,
                price,
                prorated_cost: proratedCost,
                prorated_cost_in_cents: chargeAmountInCents,
                requires_action: paymentResponse.status === "requires_action",
                payment_intent_id: paymentResponse.client_secret,
                payment_verified: paymentResponse.status === "succeeded",
            };

            return super.sendSuccess(
                response,
                "Success",
                responseData,
                200
            );
        } catch (error: any) {
            return super.sendError(response, error?.message, null, 500);
        }
    }

    public async getProratedCost(request: IRequest, response: Response) {
        try {
            const req = request as IRequest;
            const requestedData = req.body;

            const getMonthlyProratedCost = await CommonHelper.getMonthlyProratedCost(requestedData?.cost);

            return super.sendSuccess(
                response,
                "Success",
                getMonthlyProratedCost,
                200
            );
        } catch (error: any) {
            return super.sendError(response, error?.message, null, 500);
        }
    }

    public async getCountryMinutesRate(request: IRequest, response: Response) {
        try {
            const { price, alpha2code, ratecard_uuid, type } = request.body;
            const usesSmsRates = type === "sms" || type === "fax" || type === "mms";
            const model: any = usesSmsRates ? SmsRate : CallRate;
            const perUnitAlias = type === "sms"
                ? "sms_per_unit"
                : type === "fax"
                    ? "fax_per_unit"
                    : type === "mms"
                        ? "mms_per_unit"
                        : "minutes_per_unit";

            const rateDetails = await model.findAll({
                attributes: [
                    "ratecard_uuid",
                    "alpha2code",
                    "country_name",
                    "type",
                    [fn("MIN", col("country_prefix")), "country_prefix"],
                    [literal(`CEIL(${Number(price)} / NULLIF(MAX(rate), 0))`), perUnitAlias],
                    [fn("MAX", col("rate")), "rate"],
                ],
                where: {
                    ratecard_uuid,
                    ...(usesSmsRates && { service: String(type).toUpperCase() }),
                    alpha2code: {
                        [Op.in]: alpha2code,
                    },
                },
                group: ["type", "country_name", "alpha2code", "ratecard_uuid"],
                order: [["country_name", "ASC"]],
                raw: true,
            });

            return super.sendSuccess(response, "Success", rateDetails);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }

    public async getSmsRate(request: IRequest, response: Response) {
        try {
            const { company_uuid } = request.auth as IAuth;
            const { phone, segment, alpha2code } = request.body;

            const company: any = await Company.findOne({
                where: {
                    uuid: company_uuid,
                },
                attributes: ["uuid", "plan_uuid", "credits", "allow_sms_countries"],
                raw: true,
            });

            if (!company) {
                return super.sendError(response, "Company not found.", null, 422);
            }

            const plan: any = await Plan.findOne({
                where: {
                    uuid: company.plan_uuid,
                },
                attributes: ["uuid", "sms_rate_card_uuid"],
                raw: true,
            });

            if (!plan?.sms_rate_card_uuid) {
                return super.sendError(response, "SMS rate card is not configured for the company plan.", null, 422);
            }

            const normalizedPhone = String(phone ?? "").replace(/\D/g, "");
            const smsRate: any = await SmsRate.findOne({
                where: {
                    [Op.and]: literal(
                        `${sequelize.escape(normalizedPhone)} LIKE CONCAT(\`dialprefix\`, '%')`
                    ),
                    ratecard_uuid: plan.sms_rate_card_uuid,
                    service: "SMS",
                    status: "A",
                    alpha2code
                },
                attributes: [
                    "uuid",
                    "ratecard_uuid",
                    "dialprefix",
                    "destination",
                    "rate",
                    "type",
                    "alpha2code",
                    "country_prefix",
                    "country_name",
                    "billingblock",
                    "progressiveblock",
                    "description",
                ],
                order: [
                    [fn("CHAR_LENGTH", col("dialprefix")), "DESC"],
                    ["rate", "DESC"],
                ],
                raw: true,
            });

            if (!smsRate) {
                return super.sendError(response, "No active SMS rate was found for the destination.", null, 422);
            }

            const smsRateValue = Number(smsRate.rate || 0);
            if (!Number.isFinite(smsRateValue) || smsRateValue <= 0) {
                return super.sendError(response, "No active SMS rate was found for the destination.", null, 422);
            }

            const requestedSegments = Number(segment || 1);
            const segments = Number.isFinite(requestedSegments) && requestedSegments > 0 ? requestedSegments : 1;
            const smsCost = Number((smsRateValue * segments).toFixed(4));
            const credits = Number(company.credits || 0);
            const destinationCountryCode = String(smsRate?.alpha2code ?? "")
                .trim()
                .toUpperCase();
            const allowedSmsCountries = Array.isArray(company.allow_sms_countries)
                ? company.allow_sms_countries
                : [];
            const isSmsCountryAllowed = allowedSmsCountries.some((country: any) =>
                String(country?.country_code_iso2 ?? "").trim().toUpperCase() ===
                destinationCountryCode
            );
            const appliedCredits = isSmsCountryAllowed ? Math.min(credits, smsCost) : 0;
            const appliedSmsCost = Number(Math.max(smsCost - appliedCredits, 0).toFixed(4));

            const rateDetails: any = {
                phone,
                segments,
                sms_rate: smsRateValue,
                sms_cost: smsCost,
                credits,
                applied_credits: Number(appliedCredits.toFixed(4)),
                is_sms_country_allowed: isSmsCountryAllowed,
                destination_country: destinationCountryCode || null,
                applied_sms_cost: appliedSmsCost,
                rate: smsRate,
            };

            return super.sendSuccess(response, "Success", rateDetails);
        } catch (error: any) {
            return super.sendError(response, error.message);
        }
    }
}
