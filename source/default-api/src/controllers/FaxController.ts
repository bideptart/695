import { Request, Response } from "express";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { IFaxRequest } from "@/interfaces/ISmsRequest";
import { TelnyxService } from "@/services/TelnyxService";
import DidCountryPackageCostModel from "@/models/Admin/DidCountryModel";
import SmsRate from "@/models/Admin/SmsRate";
import Company from "@/models/Company";
import Plan from "@/models/Plan";
import DIDNumber from "@/models/DIDNumber";
import User from "@/models/User";
import Webhook from "@/models/WebhookModel";
import { Op, Sequelize } from "sequelize";
import BaseController from "./BaseController";
import API_RESPONSE from "@/responses/globalResponse";
import { paginate } from "@/utils/paginate";
import CommonHelper from "@/helpers/CommonHelper";
import DidController from "./DID/DidController";
import { SmsApiError, SmsApiService } from "@/services/SmsApiService";
import { ResponseModel } from "@/base/ResponseModel";
import { createPaymentIntent } from "@/helpers/stripeHelper";
import CompanyUsageBillingHelper, {
    CompanyUsageCharge,
} from "@/helpers/CompanyUsageBillingHelper";

type FaxWebhookUser = Pick<
    IAuth,
    | "uuid"
    | "company_uuid"
    | "site_uuid"
    | "first_name"
    | "last_name"
    | "email"
    | "caller_id"
    | "extension"
    | "role"
    | "status"
    | "db_name"
    | "domain"
>;

export default class FaxController extends BaseController {
    private createAppError(message: string, statusCode: number): Error & { statusCode: number } {
        const error = new Error(message) as Error & { statusCode: number };
        error.statusCode = statusCode;
        return error;
    }

    private async getFaxRate(to: string, companyUuid: string): Promise<{ rate: number; allowCredits: boolean }> {
        const company = await Company.findOne({
            where: { uuid: companyUuid },
            attributes: ["plan_uuid", "allow_fax_countries"],
        });
        if (!company) {
            throw this.createAppError("Company not found.", 422);
        }

        const plan = await Plan.findOne({
            where: { uuid: company.plan_uuid },
            attributes: ["fax_rate_card_uuid"],
        });
        const faxRateCardUuid = String(plan?.fax_rate_card_uuid || "").trim();
        if (!faxRateCardUuid) {
            throw this.createAppError("FAX rate card is not configured for the company plan.", 422);
        }

        const prefixes = await CommonHelper.advanceNumberFilter(to);
        const rate = prefixes.length
            ? await SmsRate.findOne({
                where: {
                    ratecard_uuid: faxRateCardUuid,
                    dialprefix: { [Op.in]: prefixes },
                    service: "FAX",
                    status: "A",
                },
                attributes: ["rate", "alpha2code"],
                order: [
                    [
                        Sequelize.fn(
                            "CHAR_LENGTH",
                            Sequelize.col("dialprefix"),
                        ),
                        "DESC",
                    ],
                    ["rate", "DESC"],
                ],
            })
            : null;

        const resolvedRate = Number(rate?.rate || 0);
        if (!Number.isFinite(resolvedRate) || resolvedRate <= 0) {
            throw this.createAppError("No active FAX rate was found for the destination.", 422);
        }

        const destinationCountry = String(rate?.alpha2code || "").trim().toUpperCase();
        const allowedFaxCountries = Array.isArray(company.allow_fax_countries) ? company.allow_fax_countries : [];
        const allowCredits = allowedFaxCountries.some((country: any) =>
            String(country?.country_code_iso2 || "").trim().toUpperCase() === destinationCountry
        );

        return { rate: resolvedRate, allowCredits };
    }

    private async reserveFaxUsage(companyUuid: string, faxCost: number, allowCredits: boolean): Promise<CompanyUsageCharge> {
        return CompanyUsageBillingHelper.reserve(
            companyUuid,
            faxCost,
            "fax",
            allowCredits,
        );
    }

    private async rollbackFaxUsage(
        companyUuid: string,
        charge: Pick<CompanyUsageCharge, "creditsDeducted" | "walletDeducted">,
    ): Promise<void> {
        await CompanyUsageBillingHelper.rollback(companyUuid, charge);
    }

    public sendFax = async (request: IRequest, response: Response): Promise<Response> => {
        try {
            const req = request.auth as IAuth;
            let fax: IFaxRequest = request.body;

            if (!fax?.from || !fax?.to || !fax?.mediaUrl) {
                throw this.createAppError("From, to and mediaUrl are required.", 422);
            }

            const pageCount = Number(fax.pageCount);
            if (!Number.isInteger(pageCount) || pageCount < 1) {
                throw this.createAppError("Page count must be a positive integer.", 422);
            }

            const companyUuid = String(req?.company_uuid || "").trim();
            if (!companyUuid) {
                throw this.createAppError("Company UUID not found for logged in user.", 422);
            }

            const telnyxDetails = await CommonHelper.getTelnyxDetails(companyUuid);
            if (!telnyxDetails?.telnyx_api_key || !telnyxDetails?.telnyx_fax_connection_id) {
                throw this.createAppError("Telnyx fax configuration not found for company.", 422);
            }

            const from = CommonHelper.sanitizePhoneNumber(fax.from, false);
            const to = CommonHelper.sanitizePhoneNumber(fax.to, false);

            if (!from || !to) {
                throw this.createAppError("Valid from and to phone numbers are required.", 422);
            }

            if (from === to) {
                throw this.createAppError("Message sender and Receiver phone number should not be same.", 422);
            }

            const [receiver, senderDid, receiverDid, faxRateDetails] =
                await Promise.all([
                    DidController.getToNumberData(to),
                    DIDNumber.findOne({
                        where: {
                            company_uuid: companyUuid,
                            did_number: from,
                            deleted_at: null,
                        },
                        attributes: ["company_uuid", "did_number"],
                    }),
                    DIDNumber.findOne({
                        where: {
                            did_number: to,
                            deleted_at: null,
                        },
                        attributes: ["company_uuid", "did_number"],
                    }),
                    this.getFaxRate(to, companyUuid),
                ]);

            const faxRate = faxRateDetails.rate;
            const faxCost = CompanyUsageBillingHelper.normalizeCharge(faxRate * pageCount);

            if (senderDid && receiverDid && String(senderDid.company_uuid) === String(receiverDid.company_uuid)) {
                throw this.createAppError("You can not send fax to your own company DID number.", 422);
            }

            const receiverData = receiver as {
                tenant_uuid?: string;
                user_uuid?: string;
                user_name?: string;
                user_profile?: string;
            };

            fax = {
                ...fax,
                from,
                to,
                receiver_uuid: receiverData.user_uuid,
                receiver_companyId: receiverData.tenant_uuid,
                receiver_full_name: receiverData.user_name,
                receiver_profile: receiverData.user_profile,
                pageCount,
                fax_rate: faxRate,
                fax_cost: faxCost,
            };

            const reservation = await this.reserveFaxUsage(
                companyUuid,
                faxCost,
                faxRateDetails.allowCredits,
            );

            let faxApiResponse;
            try {
                faxApiResponse = await SmsApiService.callSmsApi(
                    "fax/send",
                    "POST",
                    {
                        ...fax,
                        telnyx_details: telnyxDetails,
                        usage_charge_deducted: true,
                        usage_webhook_fulfilled: false,
                        usage_deducted_amount: reservation.totalCharge,
                        usage_credits_deducted: reservation.creditsDeducted,
                        usage_wallet_deducted: reservation.walletDeducted,
                    },
                    req,
                );
            } catch (error) {
                await this.rollbackFaxUsage(companyUuid, reservation);
                throw error;
            }

            return response.status(200).json({
                ...faxApiResponse.data,
                data: {
                    fax_details: {
                        fax_rate: fax.fax_rate,
                        page_count: pageCount,
                        fax_cost: reservation.totalCharge,
                        credits_used: reservation.creditsDeducted,
                        credits_remaining: reservation.creditsRemaining,
                        wallet_amount_used: reservation.walletDeducted,
                        usage_charge_deducted: true,
                        usage_webhook_fulfilled: false,
                    },
                },
            });
        } catch (error: any) {
            const requestedStatus =
                error instanceof SmsApiError
                    ? error.statusCode
                    : Number(error?.statusCode || error?.status || 500);
            const statusCode =
                Number.isInteger(requestedStatus) &&
                    requestedStatus >= 400 &&
                    requestedStatus <= 599
                    ? requestedStatus
                    : 500;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message || API_RESPONSE.FAILURE,
                        ...(error instanceof SmsApiError
                            ? { service: error.service }
                            : {}),
                    },
                }),
            );
        }
    };

    public faxToNumberList = async (request: IRequest, response: Response): Promise<Response> => {
        try {
            const req = request.auth as IAuth;
            const faxApiResponse = await SmsApiService.callSmsApi(
                "fax/to-number-list",
                "POST",
                request.body,
                req,
            );

            return response.status(200).json(faxApiResponse.data);
        } catch (error: any) {
            const requestedStatus =
                error instanceof SmsApiError ? error.statusCode : 500;
            const statusCode =
                Number.isInteger(requestedStatus) &&
                    requestedStatus >= 400 &&
                    requestedStatus <= 599
                    ? requestedStatus
                    : 500;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message || API_RESPONSE.FAILURE,
                        ...(error instanceof SmsApiError
                            ? { service: error.service }
                            : {}),
                    },
                }),
            );
        }
    };

    public faxList = async (
        request: IRequest,
        response: Response,
    ): Promise<Response> => {
        try {
            const req = request.auth as IAuth;
            const faxApiResponse = await SmsApiService.callSmsApi(
                "fax/list",
                "POST",
                request.body,
                req,
            );

            return response.status(200).json(faxApiResponse.data);
        } catch (error: any) {
            const requestedStatus =
                error instanceof SmsApiError ? error.statusCode : 500;
            const statusCode =
                Number.isInteger(requestedStatus) &&
                    requestedStatus >= 400 &&
                    requestedStatus <= 599
                    ? requestedStatus
                    : 500;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message || API_RESPONSE.FAILURE,
                        ...(error instanceof SmsApiError
                            ? { service: error.service }
                            : {}),
                    },
                }),
            );
        }
    };

    public reserveFaxDidNumber = async (req: IRequest, res: Response): Promise<Response> => {
        const { company_uuid, uuid: user_uuid } = req.auth as IAuth;
        const didNumber = CommonHelper.sanitizePhoneNumber(req.body.did_number, false);

        if (!company_uuid || !user_uuid || !didNumber) {
            throw this.createAppError("Invalid fax DID reservation request.", 422);
        }

        const existingDid = await DIDNumber.findOne({
            where: { did_number: didNumber },
            attributes: ["uuid"],
        });
        if (existingDid) {
            throw this.createAppError("DID already in use. Please choose another number.", 422);
        }

        const reservation = await TelnyxService.reserveFaxDidNumber(
            didNumber,
            company_uuid,
            user_uuid,
        );

        return this.sendSuccess(res, "Fax DID reserved successfully.", reservation);
    };

    public faxAssignedNumberList = async (req: IRequest, res: Response): Promise<Response> => {
        const { company_uuid, uuid: user_uuid } = req.auth as IAuth;
        const page = Number(req.body.page) || 1;
        const standardLimit = Number(req.body.limit) || 25;
        const firstPageLimit = 200;
        const limit = page === 1 ? firstPageLimit : standardLimit;
        const offset = page === 1 ? 0 : firstPageLimit + (page - 2) * standardLimit;
        const search = String(req.body.search ?? "").trim();
        const where: Record<string | symbol, any> = {
            company_uuid,
            user_uuid,
            is_fax_enabled: true,
        };

        if (search) {
            where.did_number = { [Op.like]: `%${search.replace(/\s/g, "")}%` };
        }

        const result = await DIDNumber.findAndCountAll({
            where,
            attributes: ["uuid", "did_number", "did_name"],
            order: [["created_at", "DESC"]],
            offset,
            limit,
        });

        const totalPages = result.count <= firstPageLimit
            ? 1
            : 1 + Math.ceil((result.count - firstPageLimit) / standardLimit);

        return this.sendSuccess(res, "Assigned DID Number List", {
            rows: result.rows,
            pagination: {
                total: result.count,
                page,
                limit,
                totalPages,
            },
        });
    };

    public faxDidCountryList = async (req: Request, res: Response): Promise<Response> => {
        try {
            const {
                page = 1,
                limit = 10,
                search,
                sort,
                filters,
            } = req.body;
            const pageNumber = Number(page) || 1;
            const limitNumber = Number(limit) || 10;
            const where: Record<string | symbol, any> = { status: 1 };
            const andConditions: any[] = [];

            if (search) {
                where[Op.or] = [
                    { country_name: { [Op.like]: `%${String(search).trim()}%` } },
                    { country_code_iso2: { [Op.like]: `%${String(search).trim()}%` } },
                ];
            }

            if (Array.isArray(filters)) {
                for (const { key, value } of filters as Array<{ key: string; value: unknown }>) {
                    if (!key || value === undefined || value === null) {
                        continue;
                    }

                    const normalizedValue = typeof value === "string"
                        ? value.trim().toLowerCase()
                        : value;
                    let booleanValue: boolean | null = null;

                    if (typeof normalizedValue === "boolean") {
                        booleanValue = normalizedValue;
                    } else if (typeof normalizedValue === "number") {
                        booleanValue = normalizedValue === 1;
                    } else if (["true", "1", "yes", "active"].includes(String(normalizedValue))) {
                        booleanValue = true;
                    } else if (["false", "0", "no", "inactive"].includes(String(normalizedValue))) {
                        booleanValue = false;
                    }

                    if (key === "status") {
                        where.status = (booleanValue ?? true) ? 1 : 0;
                    } else if (key === "isInTop") {
                        where.is_top_country = booleanValue ?? false;
                    } else if (key === "availableStatus.LOCAL_DID") {
                        andConditions.push(
                            Sequelize.where(
                                Sequelize.json("local.isAvailable") as any,
                                booleanValue ?? false,
                            ),
                        );
                    } else if (key === "availableStatus.TOLLFREE_DID") {
                        andConditions.push(
                            Sequelize.where(
                                Sequelize.json("toll_free.isAvailable") as any,
                                booleanValue ?? false,
                            ),
                        );
                    } else if (
                        key === "availableStatus.MOBILE_DID"
                        && (booleanValue ?? false)
                    ) {
                        where.uuid = null;
                    }
                }
            }

            if (andConditions.length > 0) {
                where[Op.and] = andConditions;
            }

            const sortKeyMap: Record<string, string> = {
                created_at: "created_at",
                updated_at: "updated_at",
                country_name: "country_name",
                country_code_iso2: "country_code_iso2",
                status: "status",
                isInTop: "is_top_country",
                display_order: "display_order",
                "availableStatus.LOCAL_DID": "local.isAvailable",
                "availableStatus.TOLLFREE_DID": "toll_free.isAvailable",
                "local.cost": "local.cost",
                "toll_free.cost": "toll_free.cost",
            };
            const safeSortKey = sortKeyMap[String(sort?.key ?? "created_at")] || "created_at";
            const safeSortOrder = sort?.desc === false ? "ASC" : "DESC";
            const isJsonSort = safeSortKey.includes(".");
            const order: any[] = [
                [isJsonSort ? Sequelize.json(safeSortKey) : safeSortKey, safeSortOrder],
                ["uuid", safeSortOrder],
            ];

            const result = await DidCountryPackageCostModel.findAndCountAll({
                attributes: [
                    "uuid",
                    "country_code_iso2",
                    "country_name",
                    "local",
                    "toll_free",
                    "display_order",
                    "is_top_country",
                ],
                where,
                order,
                offset: (pageNumber - 1) * limitNumber,
                limit: limitNumber,
                raw: true,
            });

            return this.sendSuccess(res, API_RESPONSE.SUCCESS, await paginate(req, result, { page: pageNumber, limit: limitNumber }), 200);
        } catch (error: any) {
            return this.sendError(res, error?.message || API_RESPONSE.FAILURE);
        }
    };

    public forFaxAvailableDidNumbers = async (request: IRequest, res: Response): Promise<Response> => {
        try {
            const req = request.auth as IAuth;
            const companyUuid = String(req?.company_uuid ?? "").trim();
            if (!companyUuid) {
                return this.sendError(res, "Company UUID not found for logged in user.", null, 422);
            }

            const result = await TelnyxService.availableDidNumbers(request.body, companyUuid);
            return this.sendSuccess(res, API_RESPONSE.SUCCESS, result as any, 200);
        } catch (error: any) {
            const requestedStatus = Number(error?.status ?? error?.statusCode ?? 500);
            const status = Number.isInteger(requestedStatus) && requestedStatus >= 400 ? requestedStatus : 500;
            return this.sendError(res, error?.message || API_RESPONSE.FAILURE, null, status);
        }
    };

    public buyFaxDidNumber = async (request: IRequest, res: Response): Promise<Response> => {
        const req = request.auth as IAuth;
        const companyUuid = String(req?.company_uuid ?? "").trim();
        const userUuid = String(req?.uuid ?? "").trim();
        const didNumber = CommonHelper.sanitizePhoneNumber(request.body.did_number, false);
        if (!companyUuid || !userUuid || !didNumber) {
            throw this.createAppError("Invalid fax DID purchase request.", 422);
        }

        const existingDid = await DIDNumber.findOne({
            where: { did_number: didNumber },
            attributes: ["uuid"],
        });
        if (existingDid) {
            throw this.createAppError("DID already in use. Please choose another number.", 422);
        }

        const didType = String(request.body.did_type ?? "L").toUpperCase();
        const didPackage: any = await DidCountryPackageCostModel.findOne({
            where: { uuid: request.body.package_uuid, status: 1 },
            attributes: ["uuid", "country_code_iso2", "country_name", "local", "toll_free"],
            raw: true,
        });

        if (!didPackage) {
            throw this.createAppError("Selected DID package was not found or is inactive.", 422);
        }

        if (String(didPackage.country_code_iso2 ?? "").toUpperCase() !== String(request.body.country_iso).toUpperCase()) {
            throw this.createAppError("Selected DID package does not match the requested country.", 422);
        }

        const packageCost = CommonHelper.safeParseJSON<any>(
            didType === "T" ? didPackage.toll_free : didPackage.local,
            {},
        );
        if (!packageCost?.isAvailable) {
            throw this.createAppError("Selected fax DID type is not available for this package.", 422);
        }

        const monthlyCost = Math.max(Number(packageCost.cost) || 0, 0);
        const setupCost = Math.max(Number(packageCost.setupFee) || 0, 0);
        const company: any = await Company.findOne({
            where: { uuid: companyUuid },
            attributes: ["uuid", "plan_duration", "plan_expiration_date"],
        });
        if (!company) {
            throw this.createAppError("Company does not exist.", 422);
        }

        const { remainingDays, planDays } = await CommonHelper.calculateRemainingAndPlanDays(
            company.plan_expiration_date,
            Number(company.plan_duration),
        );
        const proratedMonthlyCost = await CommonHelper.calculateDeductCost(
            monthlyCost,
            planDays,
            remainingDays,
            "DID",
        );
        const payableCost = Number((proratedMonthlyCost + setupCost).toFixed(2));
        if (!Number.isFinite(payableCost) || payableCost <= 0) {
            throw this.createAppError("Selected fax DID package has no payable cost.", 422);
        }

        const savedCard: any = await CommonHelper.saveCard(
            req,
            request.body.payment_method_id,
            request.body.save,
        );
        if (!savedCard?.success || !savedCard?.customer_id) {
            throw this.createAppError(savedCard?.message || "Unable to prepare payment method.", 422);
        }

        const features = JSON.stringify(request.body.features || []);
        const payment = await createPaymentIntent(
            Math.round(payableCost * 100),
            "usd",
            savedCard.customer_id,
            request.body.payment_method_id,
            {
                purpose: "DID Purchase",
                triggered_by: "did_purchase",
                did_provider: "TELNYX",
                is_fax_enabled: "true",
                user_uuid: userUuid,
                company_uuid: companyUuid,
                did_ids: didNumber,
                did_country: String(didPackage.country_name || request.body.country_name).trim(),
                did_country_iso: String(request.body.country_iso).toUpperCase(),
                did_city: String(request.body.city ?? "").trim(),
                did_state: String(request.body.state ?? "").trim(),
                did_name: "Fax DID",
                did_site_uuid: String(req.site_uuid ?? "").trim(),
                did_type: didType,
                did_package_uuid: didPackage.uuid,
                did_reservation_id: String(request.body.reservation_id ?? "").trim(),
                did_features: features.length <= 450 ? features : "[]",
                did_monthly_cost: monthlyCost,
                did_setup_cost: setupCost,
                remaining_days: remainingDays,
                original_price: monthlyCost,
                cost: payableCost,
                ip_address: await CommonHelper.getClientIp(request),
                user_agent: request.headers["user-agent"] || "Unknown",
            },
            companyUuid,
            false,
            undefined,
            { manualCapture: true },
        );

        if (!payment.success || !payment.data) {
            throw this.createAppError(payment.message || "Unable to authorize fax DID payment.", 422);
        }

        const paymentIntent: any = payment.data;
        if (!["requires_capture", "requires_action"].includes(paymentIntent.status)) {
            throw this.createAppError(paymentIntent.last_payment_error?.message || "Unable to authorize fax DID payment.", 422);
        }

        const requiresAction = paymentIntent.status === "requires_action";
        return this.sendSuccess(
            res,
            requiresAction
                ? "Payment requires additional action."
                : "Payment authorized successfully. Fax DID purchase is being processed.",
            {
                success: true,
                requires_action: requiresAction,
                payment_intent: paymentIntent.client_secret,
                payment_status: requiresAction ? "action_required" : "authorized",
                did_status: "processing",
                amount: payableCost,
            },
        );
    };

    private getFaxWebhookNumber(value: any): string {
        return String(
            value?.phone_number || value?.[0]?.phone_number || value || "",
        ).trim();
    }

    private async getFaxWebhookUser(
        localNumber: string,
        remoteNumber: string,
    ): Promise<FaxWebhookUser> {
        const sanitizedLocalNumber = CommonHelper.sanitizePhoneNumber(
            localNumber,
            false,
        );
        const sanitizedRemoteNumber = remoteNumber
            ? CommonHelper.sanitizePhoneNumber(remoteNumber, false)
            : null;
        const did = await DIDNumber.findOne({
            where: {
                did_number: sanitizedLocalNumber,
                deleted_at: null,
            },
            attributes: ["company_uuid", "user_uuid", "created_by"],
        });

        if (!did) {
            throw this.createAppError("DID details not found.", 404);
        }

        const companyUuid = String(did.company_uuid || "").trim();
        if (!companyUuid) {
            throw this.createAppError("Fax company UUID not found.", 404);
        }

        if (sanitizedRemoteNumber) {
            const sameCompanyDid = await DIDNumber.findOne({
                where: {
                    company_uuid: companyUuid,
                    did_number: sanitizedRemoteNumber,
                    deleted_at: null,
                },
                attributes: ["uuid"],
            });

            if (sameCompanyDid) {
                throw this.createAppError(
                    "You can not send fax to your own company DID number.",
                    422,
                );
            }
        }

        const user = await User.findOne({
            where: { uuid: did.user_uuid || did.created_by },
            attributes: [
                "uuid",
                "company_uuid",
                "site_uuid",
                "first_name",
                "last_name",
                "email",
                "caller_id",
                "extension",
                "role",
                "status",
            ],
        });

        if (!user) {
            throw this.createAppError("Fax user details not found.", 404);
        }

        const company = await Company.findOne({
            where: { uuid: companyUuid },
            attributes: ["db_name"],
        });

        if (!company?.db_name) {
            throw this.createAppError("Fax company database not found.", 404);
        }

        const domain = company.db_name
            .replace("mcm_", "")
            .concat(process.env.DOMAIN_SUFFIX || "")
            .replace("@", ".");

        return {
            uuid: user.uuid,
            company_uuid: user.company_uuid,
            site_uuid: user.site_uuid,
            first_name: user.first_name,
            last_name: user.last_name,
            email: user.email,
            caller_id: user.caller_id,
            extension: user.extension,
            role: user.role,
            status: user.status,
            db_name: company.db_name,
            domain,
        };
    }

    public handleInboundFaxWebhook = async (request: Request, response: Response): Promise<Response> => {
        const webhookData = request.body;
        await Webhook.create({ response: JSON.stringify(webhookData) });

        const payload = webhookData?.data?.payload || {};
        const direction = String(payload.direction || "").toLowerCase();
        const senderIdentifier = this.getFaxWebhookNumber(payload.from);
        const toNumber = this.getFaxWebhookNumber(payload.to);
        const isPhoneNumber = /^\+\d{8,15}$/.test(senderIdentifier);
        let senderPhoneNumber = isPhoneNumber ? senderIdentifier : "";

        if (!isPhoneNumber && payload?.tags?.[0]) {
            try {
                const tagData = JSON.parse(payload.tags[0]);
                senderPhoneNumber = String(
                    tagData?.senderPhoneNumber || "",
                ).trim();
            } catch {
                senderPhoneNumber = "";
            }
        }

        const localNumber = direction === "outbound" ? senderPhoneNumber : toNumber;
        const remoteNumber = direction === "outbound" ? toNumber : senderPhoneNumber;

        if (!localNumber) {
            throw this.createAppError("Invalid fax webhook payload.", 422);
        }

        const [faxUser, remoteUserDetails] = await Promise.all([
            this.getFaxWebhookUser(localNumber, remoteNumber),
            remoteNumber ? DidController.getToNumberData(remoteNumber) : Promise.resolve({}),
        ]);
        const remoteUser = remoteUserDetails as {
            tenant_uuid?: string;
            user_uuid?: string;
            user_name?: string;
        };

        webhookData.fromNumber = localNumber;
        webhookData.toNumber = remoteNumber;
        webhookData.direction = direction;
        webhookData.SMS_ID = await CommonHelper.generateUniqueTimeString();
        webhookData.receiver_user_uuid = remoteUser.user_uuid || "";
        webhookData.receiver_company_uuid = remoteUser.tenant_uuid || "";
        webhookData.receiver_full_name = remoteUser.user_name || "";
        webhookData.sender_user_uuid = faxUser.uuid;
        webhookData.sender_company_uuid = faxUser.company_uuid;
        webhookData.sender_full_name = [
            faxUser.first_name,
            faxUser.last_name,
        ].filter(Boolean).join(" ").trim();

        const faxWebhookResponse = await SmsApiService.callSmsApi(
            "fax/webhook/inbound",
            "POST",
            webhookData,
            faxUser,
        );

        const billingAction = faxWebhookResponse?.data?.data?.result?.billing;
        if (billingAction?.action === "refund") {
            await this.rollbackFaxUsage(faxUser.company_uuid, {
                creditsDeducted: Number(billingAction.credits_deducted || 0),
                walletDeducted: Number(billingAction.wallet_deducted || 0),
            });
        }

        return response.status(200).send(
            new ResponseModel({
                success: true,
                data: {
                    message: "FAX",
                    getResponseData: webhookData,
                },
            }),
        );
    };

    public handleFaxFailoverWebhook = async (request: Request, response: Response): Promise<Response> => {
        const webhookData = request.body;
        await Webhook.create({ response: JSON.stringify(webhookData) });

        return response.status(200).send(
            new ResponseModel({
                success: true,
                data: {
                    message: "FAX",
                    getResponseData: webhookData,
                },
            }),
        );
    };

}
