import { Request, response, Response } from "express";
import { sequelize } from "../../config/database";
import BaseController from "../BaseController";
import Company from "@/models/Company";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import Stripe from "stripe";
import Plan from "@/models/Plan";
import CommonHelper from "@/helpers/CommonHelper";
import moment from "moment";
import Billing from "@/models/Billing";
import Card from "@/models/Card";
import User from "@/models/User";
import { addDays, formatDate } from "@/utils";
import {
    buildMetadataListPatch,
    cancelPaymentIntent,
    capturePaymentIntent,
    createCustomer,
    createPaymentIntent,
    parseMetadataList,
    retrievePaymentIntent,
    saveCard,
    updatePaymentIntentMetadata,
} from "@/helpers/stripeHelper";
import { generateToken } from "@/helpers/authHelper";
import USER from "@/responses/userResponse";
import AuthController from "../AuthController";
import { SmsController } from "../SmsController";
import { findDID } from "@/helpers/didHelper";
import DidwwControllerOwn from "../DID/DidwwControllerOwn";
import RoleFeature from "@/models/RoleFeature";
import CompanyLicense from "@/models/CompanyLicense";
import CompanyAddon from "@/models/CompanyAddon";
import { entitlementPatch, findAddon, recordShape, setDeep } from "@/helpers/AddonCatalogue";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import { WhereOptions, Op, literal, IntegerDataType, Sequelize, col, fn, UniqueConstraintError } from "sequelize";
import DIDNumber from "@/models/DIDNumber";
import { log } from "console";
import RequestPlan from "@/models/RequestPlan";
import { SocketApiService } from "@/services/SocketApiService";
import PaymentWebhook from "@/models/PaymentWebhook";
import PaymentDispute from "@/models/PaymentDispute";
import { TelnyxService } from "@/services/TelnyxService";
import { AlertService } from "@/services/alerts/AlertService";
const dotenv = require("dotenv");

dotenv.config();

export default class PaymentController extends BaseController {

    constructor() {
        super();
        this.paymentStatusWebhook = this.paymentStatusWebhook.bind(this);
        this.handleExtraStorageRenewWebhookSuccess = this.handleExtraStorageRenewWebhookSuccess.bind(this);
    }

    private async resetLowBalanceEmailFlag(userUuid?: string | null) {
        const normalizedUserUuid = String(userUuid ?? "").trim();

        if (!normalizedUserUuid) {
            return;
        }

        const user: any = await User.findOne({
            where: { uuid: normalizedUserUuid },
            attributes: ["uuid", "low_balance_settings"],
        });

        if (!user) {
            return;
        }

        await user.update({
            low_balance_settings: {
                ...(user?.low_balance_settings ?? {}),
                email_send: true,
            },
        });
    }

    private ingestPaymentFailureAlert(params: {
        paymentIntent?: any;
        user?: any;
        company?: any;
        amount?: number | null;
        paymentMethodId?: string | null;
        message?: string | null;
        paymentType?: string | null;
        extraPayload?: Record<string, any>;
    }): void {
        const paymentIntent = params.paymentIntent;
        const metadata = paymentIntent?.metadata ?? {};
        const userUuid =
            String(params.user?.uuid ?? metadata?.user_id ?? metadata?.user_uuid ?? "").trim() ||
            null;
        const companyUuid =
            String(
                params.company?.uuid ??
                params.company?.company_uuid ??
                metadata?.company_uuid ??
                metadata?.company_id ??
                "",
            ).trim() || null;
        const paymentIntentId = this.extractStripeReferenceId(paymentIntent?.id);
        const paymentMethodId =
            params.paymentMethodId ??
            this.extractStripeReferenceId(paymentIntent?.payment_method) ??
            this.extractStripeReferenceId(paymentIntent?.last_payment_error?.payment_method);
        const amount =
            params.amount ??
            (Number.isFinite(Number(paymentIntent?.amount))
                ? Number(paymentIntent.amount) / 100
                : null);
        const scopeValue = userUuid || companyUuid || paymentIntentId || "unknown";

        void AlertService.ingestSignal("payment_failed_velocity", {
            scopeType: userUuid ? "user" : companyUuid ? "company" : "system",
            scopeValue,
            userUuid,
            companyUuid,
            payload: {
                payment_intent_id: paymentIntentId || null,
                payment_method_id: paymentMethodId || null,
                charge_amount: amount,
                currency: paymentIntent?.currency ?? null,
                status: paymentIntent?.status ?? null,
                payment_type:
                    params.paymentType ??
                    metadata?.triggered_by ??
                    metadata?.purpose ??
                    null,
                triggered_by: metadata?.triggered_by ?? null,
                purpose: metadata?.purpose ?? null,
                message:
                    params.message ??
                    paymentIntent?.last_payment_error?.message ??
                    null,
                failure_code: paymentIntent?.last_payment_error?.code ?? null,
                failure_decline_code:
                    paymentIntent?.last_payment_error?.decline_code ?? null,
                ip_address: metadata?.ip_address ?? null,
                user_agent: metadata?.user_agent ?? null,
                ...(params.extraPayload ?? {}),
            },
        }).then((alertResult: any) => {
            if (alertResult?.shouldNotify && userUuid) {
                CommonHelper.sendSecurityAlertNotification(
                    alertResult.alert,
                    userUuid,
                    {
                        actionPath: alertResult?.rule?.actionPath,
                    },
                ).catch((notificationError: any) => {
                    console.error(
                        "PaymentController ~ ingestPaymentFailureAlert ~ notification error:",
                        notificationError,
                    );
                });
            }
        }).catch((alertError: any) => {
            console.error("PaymentController ~ ingestPaymentFailureAlert ~ error:", alertError);
        });
    }

    private ingestAutoRechargeFailureAlert(params: {
        paymentIntent?: any;
        user?: any;
        company?: any;
        amount?: number | null;
        message?: string | null;
    }): void {
        const paymentIntent = params.paymentIntent;
        const metadata = paymentIntent?.metadata ?? {};
        const userUuid =
            String(params.user?.uuid ?? metadata?.user_id ?? metadata?.user_uuid ?? "").trim() ||
            null;
        const companyUuid =
            String(
                params.company?.uuid ??
                params.company?.company_uuid ??
                metadata?.company_uuid ??
                metadata?.company_id ??
                "",
            ).trim() || null;
        const scopeValue =
            userUuid || companyUuid || this.extractStripeReferenceId(paymentIntent?.id) || "unknown";

        void AlertService.ingestSignal("auto_recharge_failure_velocity", {
            scopeType: userUuid ? "user" : companyUuid ? "company" : "system",
            scopeValue,
            userUuid,
            companyUuid,
            payload: {
                payment_intent_id: this.extractStripeReferenceId(paymentIntent?.id) || null,
                refill_amount: metadata?.refill_amount ?? params.amount ?? null,
                threshold_amount: metadata?.threshold_amount ?? null,
                balance: metadata?.balance ?? null,
                message:
                    params.message ??
                    paymentIntent?.last_payment_error?.message ??
                    null,
                status: paymentIntent?.status ?? null,
                ip_address: metadata?.ip_address ?? null,
                user_agent: metadata?.user_agent ?? null,
            },
        }).then((alertResult: any) => {
            if (alertResult?.shouldNotify && userUuid) {
                CommonHelper.sendSecurityAlertNotification(
                    alertResult.alert,
                    userUuid,
                    {
                        actionPath: alertResult?.rule?.actionPath,
                    },
                ).catch((notificationError: any) => {
                    console.error(
                        "PaymentController ~ ingestAutoRechargeFailureAlert ~ notification error:",
                        notificationError,
                    );
                });
            }
        }).catch((alertError: any) => {
            console.error("PaymentController ~ ingestAutoRechargeFailureAlert ~ error:", alertError);
        });
    }

    private async ingestPaymentSuccessVelocityAlert(params: {
        paymentIntent?: any;
        user?: any;
        company?: any;
        amount?: number | null;
        billing?: any;
    }): Promise<void> {
        try {
            const paymentIntent = params.paymentIntent;
            const metadata = paymentIntent?.metadata ?? {};
            const userUuid =
                String(params.user?.uuid ?? metadata?.user_id ?? metadata?.user_uuid ?? "").trim() ||
                null;

            if (!userUuid) {
                return;
            }

            const user: any = params.user?.created_at
                ? params.user
                : await User.findOne({
                    where: { uuid: userUuid },
                    attributes: ["uuid", "company_uuid", "created_at"],
                    raw: true,
                });

            if (!user?.created_at) {
                return;
            }

            const accountAgeDays = Math.abs(moment().diff(moment(user.created_at), "days"));
            if (accountAgeDays > 7) {
                return;
            }

            const companyUuid =
                String(
                    params.company?.uuid ??
                    params.company?.company_uuid ??
                    user?.company_uuid ??
                    metadata?.company_uuid ??
                    metadata?.company_id ??
                    "",
                ).trim() || null;
            const paymentIp = String(
                metadata?.ip_address ?? params.billing?.ip_address ?? "",
            ).trim() || null;
            const baseWhere: any = {
                user_uuid: userUuid,
                type: {
                    [Op.in]: ["Account Refill", "TOPUP", "AUTO_RECHARGE"],
                },
                status: "Completed",
            };
            const [countOneHour, countOneDay, amountOneHour, amountOneDay] = await Promise.all([
                Billing.count({
                    where: {
                        ...baseWhere,
                        created_at: {
                            [Op.gte]: moment().subtract(1, "hour").toDate(),
                        },
                    },
                }),
                Billing.count({
                    where: {
                        ...baseWhere,
                        created_at: {
                            [Op.gte]: moment().subtract(24, "hours").toDate(),
                        },
                    },
                }),
                Billing.sum("amount", {
                    where: {
                        ...baseWhere,
                        created_at: {
                            [Op.gte]: moment().subtract(1, "hour").toDate(),
                        },
                    },
                }),
                Billing.sum("amount", {
                    where: {
                        ...baseWhere,
                        created_at: {
                            [Op.gte]: moment().subtract(24, "hours").toDate(),
                        },
                    },
                }),
            ]);
            const alertContext = {
                scopeType: "user",
                scopeValue: userUuid,
                userUuid,
                companyUuid,
                payload: {
                    ip_address: paymentIp,
                    account_age_days: accountAgeDays,
                    payment_intent_id: this.extractStripeReferenceId(paymentIntent?.id),
                    billing_uuid: params.billing?.uuid || null,
                    amount: params.amount ?? null,
                    triggered_by: metadata?.triggered_by ?? null,
                    purpose: metadata?.purpose ?? null,
                },
            };
            const countAlert = await AlertService.evaluateMetric(
                "payment_success_velocity_new_account",
                [
                    { label: "1 hour", value: Number(countOneHour || 0) },
                    { label: "24 hours", value: Number(countOneDay || 0) },
                ],
                alertContext,
            );

            if (countAlert?.shouldNotify) {
                await CommonHelper.sendSecurityAlertNotification(
                    countAlert.alert,
                    userUuid,
                    {
                        actionPath: countAlert?.rule?.actionPath,
                    },
                ).catch((notificationError: any) => {
                    console.error(
                        "PaymentController ~ ingestPaymentSuccessVelocityAlert ~ count notification error:",
                        notificationError,
                    );
                });
            }

            const amountAlert = await AlertService.evaluateMetric(
                "payment_amount_velocity_new_account",
                [
                    { label: "1 hour", value: Number(amountOneHour || 0) },
                    { label: "24 hours", value: Number(amountOneDay || 0) },
                ],
                {
                    ...alertContext,
                    ...(paymentIp
                        ? {
                            scopeType: "ip",
                            scopeValue: paymentIp,
                        }
                        : {}),
                },
            );

            if (amountAlert?.shouldNotify) {
                await CommonHelper.sendSecurityAlertNotification(
                    amountAlert.alert,
                    userUuid,
                    {
                        actionPath: amountAlert?.rule?.actionPath,
                    },
                ).catch((notificationError: any) => {
                    console.error(
                        "PaymentController ~ ingestPaymentSuccessVelocityAlert ~ amount notification error:",
                        notificationError,
                    );
                });
            }
        } catch (error: any) {
            console.error("PaymentController ~ ingestPaymentSuccessVelocityAlert ~ error:", error);
        }
    }

    private parseJsonMetadata(value: any, fallback: any = null): any {
        if (value === null || value === undefined) return fallback;
        if (typeof value !== "string") return value;
        try {
            return JSON.parse(value);
        } catch {
            return fallback;
        }
    }

    private stringifyWebhookPayload(value: any): string | null {
        if (value === null || value === undefined) return null;
        if (Buffer.isBuffer(value)) return value.toString("utf8");
        if (typeof value === "string") return value;
        try {
            return JSON.stringify(value);
        } catch {
            return null;
        }
    }

    private buildStripeWebhookLogResponse(event: Stripe.Event): string | null {
        const eventObject: any = event?.data?.object ?? {};
        return this.stringifyWebhookPayload({
            event_id: String(event?.id ?? "").trim(),
            event_type: String(event?.type ?? "").trim(),
            object_id: String(eventObject?.id ?? "").trim() || null,
            created: event?.created ?? null,
        });
    }

    private async acquireStripeWebhookLock(event: Stripe.Event): Promise<boolean> {
        const eventId = String(event?.id ?? "").trim();
        if (!eventId) {
            throw new Error("Stripe webhook event id is missing.");
        }

        try {
            await PaymentWebhook.create({
                provider: "stripe",
                event_id: eventId,
                response: this.buildStripeWebhookLogResponse(event),
            });
            return true;
        } catch (error: any) {
            if (error instanceof UniqueConstraintError) {
                return false;
            }
            throw error;
        }
    }

    private extractStripeReferenceId(value: any): string {
        if (!value) return "";
        if (typeof value === "string") return value.trim();
        if (typeof value === "object") return String(value?.id ?? "").trim();
        return String(value).trim();
    }

    private buildStripeDateFromTimestamp(value: any): Date | null {
        const timestamp = Number(value);
        if (!Number.isFinite(timestamp) || timestamp <= 0) return null;
        return new Date(timestamp * 1000);
    }

    private async findCompanyByStripeCustomerId(customerId: string): Promise<any> {
        const resolvedCustomerId = String(customerId ?? "").trim();
        if (!resolvedCustomerId) return null;

        return Company.findOne({
            where: { stripe_token: resolvedCustomerId },
        });
    }

    private async resolveStripePaymentContext(paymentIntentId: string): Promise<{
        billing: any;
        company: any;
        user: any;
    }> {
        const resolvedPaymentIntentId = this.extractStripeReferenceId(paymentIntentId);
        let billing: any = null;
        let company: any = null;
        let user: any = null;

        if (resolvedPaymentIntentId) {
            billing = await Billing.findOne({
                where: { charge_token: resolvedPaymentIntentId },
                order: [["created_at", "DESC"]],
            });

            if (billing?.company_uuid) {
                company = await Company.findOne({
                    where: { uuid: billing.company_uuid },
                });
            }

            if (billing?.user_uuid) {
                user = await User.findOne({
                    where: { uuid: billing.user_uuid },
                });
            }
        }

        if (!user && company) {
            user = await User.findOne({
                where: { company_uuid: company.uuid },
            });
        }

        return { billing, company, user };
    }

    private async resolveStripeWebhookContextFromObject(eventObject: any): Promise<{
        companyUuid: string;
        company: any;
        user: any;
        billing: any;
    }> {
        const metadata: any = eventObject?.metadata ?? {};
        const metadataCompanyUuid = String(metadata?.company_uuid ?? metadata?.company_id ?? "").trim();
        const metadataUserUuid = String(metadata?.user_id ?? metadata?.user_uuid ?? "").trim();
        const customerId = this.extractStripeReferenceId(eventObject?.customer);
        const paymentIntentId = this.extractStripeReferenceId(eventObject?.payment_intent);

        let company: any = null;
        let user: any = null;
        let billing: any = null;

        if (metadataCompanyUuid) {
            company = await Company.findOne({
                where: { uuid: metadataCompanyUuid },
            });
        }

        if (metadataUserUuid) {
            user = await User.findOne({
                where: { uuid: metadataUserUuid },
            });
        }

        if (!company && customerId) {
            company = await this.findCompanyByStripeCustomerId(customerId);
        }

        if (paymentIntentId && (!company || !user)) {
            const paymentContext = await this.resolveStripePaymentContext(paymentIntentId);
            billing = paymentContext.billing;
            company = company ?? paymentContext.company;
            user = user ?? paymentContext.user;
        }

        if (!company && user?.company_uuid) {
            company = await Company.findOne({
                where: { uuid: user.company_uuid },
            });
        }

        if (!user && company) {
            user = await User.findOne({
                where: { company_uuid: company.uuid },
            });
        }

        return {
            companyUuid: String(company?.uuid ?? metadataCompanyUuid ?? "").trim(),
            company,
            user,
            billing,
        };
    }

    private normalizeStringList(value: any): string[] {
        if (Array.isArray(value)) {
            return Array.from(
                new Set(
                    value
                        .map((item) => String(item ?? "").trim())
                        .filter(Boolean),
                ),
            );
        }

        if (typeof value === "string") {
            const trimmedValue = value.trim();
            if (!trimmedValue) return [];

            if (trimmedValue.startsWith("[")) {
                const parsedArray = this.parseJsonMetadata(trimmedValue, []);
                if (Array.isArray(parsedArray)) {
                    return this.normalizeStringList(parsedArray);
                }
            }

            return Array.from(
                new Set(
                    trimmedValue
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean),
                ),
            );
        }

        return [];
    }

    private buildDidPurchaseRequestFromMetadata(metadata: Record<string, any>): any {
        const resolvedDidCity = String(metadata?.did_city ?? metadata?.city ?? "").trim();
        const resolvedDidState = String(metadata?.did_state ?? metadata?.state ?? "").trim();

        return {
            amount: Number(metadata?.cost ?? 0),
            country: String(metadata?.did_country ?? "").trim(),
            country_iso: String(metadata?.did_country_iso ?? "").trim(),
            city: resolvedDidCity,
            did_city: resolvedDidCity,
            state: resolvedDidState,
            did_state: resolvedDidState,
            name: String(metadata?.did_name ?? "").trim(),
            site: String(metadata?.did_site_uuid ?? "").trim(),
            did_type: String(metadata?.did_type ?? "").trim() || "L",
            package_uuid: String(metadata?.did_package_uuid ?? "").trim() || null,
            features: this.parseJsonMetadata(metadata?.did_features, null),
            reservation_id: String(metadata?.did_reservation_id ?? "").trim() || null,
            monthly_cost: Number(metadata?.did_monthly_cost ?? metadata?.original_price ?? 0),
            setup_cost: Number(metadata?.did_setup_cost ?? 0),
            did_provider: String(metadata?.did_provider ?? "").trim(),
            is_fax_enabled: String(metadata?.is_fax_enabled ?? "").toLowerCase() === "true",
            callback_url: String(metadata?.did_callback_url ?? "").trim() || null,
        };
    }

    private resolveNotificationDomain(company: any, user: any): string {
        const companyDbName = String(company?.db_name ?? "").trim();
        if (companyDbName) {
            return companyDbName
                .replace("mcm_", "")
                .concat(process.env.DOMAIN_SUFFIX ?? "")
                .replace("@", ".");
        }

        return String(user?.domain ?? "").trim();
    }

    private async sendDidPurchaseFailureSocketNotification(params: {
        company: any;
        user: any;
        didNumbers?: string[];
        failureMessage?: string;
    }): Promise<void> {
        const {
            company,
            user,
            didNumbers = [],
            failureMessage,
        } = params;

        const resolvedEmail = String(user?.email ?? "").trim();
        if (!resolvedEmail) {
            return;
        }

        const formattedDidNumbers = didNumbers
            .map((value) => String(value ?? "").trim())
            .filter(Boolean);
        const didNumberText = formattedDidNumbers.join(", ");
        const domain = this.resolveNotificationDomain(company, user);
        const description = didNumberText
            ? `Your DID purchase for ${didNumberText} could not be completed. The payment authorization was canceled.`
            : "Your DID purchase could not be completed. The payment authorization was canceled.";

        await SmsController.sendNotification(
            {
                type: "did_purchase",
                email_notification: null,
                socket_notification: {
                    data: {
                        domain,
                        extension: user?.extension,
                        type: "did_purchase",
                        status: "failed",
                        from: "INTERNAL",
                        didNumber: didNumberText,
                        time: new Date(),
                        description,
                        error_message: String(failureMessage ?? "").trim() || null,
                    },
                },
                sms_notification: null,
            },
            resolvedEmail,
            null,
            null,
            company?.uuid ?? user?.company_uuid ?? null,
        );
    }

    private async rollbackManualCaptureDidPurchase(params: {
        providerDidEntries?: any[];
        createdDidRecords?: any[];
        userData: any;
    }): Promise<void> {
        const {
            providerDidEntries = [],
            createdDidRecords = [],
            userData,
        } = params;

        const didw = new DidwwControllerOwn();
        const releasedDids = new Set<string>();
        const didEntries = [
            ...createdDidRecords.map((record) => ({
                uuid: record?.uuid ?? null,
                did_number: record?.did_number ?? null,
                provider: record?.is_fax_enabled ? "telnyx" : "didww",
                provider_id: record?.did_id ?? null,
            })),
            ...providerDidEntries.map((record) => ({
                uuid: null,
                did_number: record?.didNumber ?? record?.did_number ?? null,
                provider: String(record?.provider ?? "didww").toLowerCase(),
                provider_id: record?.id ?? record?.did_id ?? null,
            })),
        ];

        for (const entry of didEntries) {
            const rawDidNumber = String(entry?.did_number ?? "").trim();
            const didUuid = String(entry?.uuid ?? "").trim();
            const provider = String(entry?.provider ?? "didww").toLowerCase();
            const providerId = String(entry?.provider_id ?? "").trim();
            const normalizedDidNumber = rawDidNumber ? CommonHelper.sanitizePhoneNumber(rawDidNumber, false) : "";
            const releaseKey = provider === "telnyx" ? `${provider}:${providerId}` : `${provider}:${rawDidNumber}`;

            if ((rawDidNumber || providerId) && !releasedDids.has(releaseKey)) {
                releasedDids.add(releaseKey);
                try {
                    if (provider === "telnyx") {
                        await TelnyxService.releaseFaxDidNumber(providerId, userData?.company_uuid);
                    } else {
                        await didw.releaseNumber(rawDidNumber, userData);
                    }
                } catch (releaseError: any) {
                    console.error(
                        `Failed to release DID ${rawDidNumber} after manual-capture error:`,
                        releaseError?.message,
                    );
                }
            }

            const whereClauses: Record<string, string>[] = [];
            if (didUuid) whereClauses.push({ uuid: didUuid });
            if (rawDidNumber) whereClauses.push({ did_number: rawDidNumber });
            if (normalizedDidNumber && normalizedDidNumber !== rawDidNumber) {
                whereClauses.push({ did_number: normalizedDidNumber });
            }

            if (whereClauses.length === 0) {
                continue;
            }

            try {
                await DIDNumber.update(
                    {
                        deleted_at: new Date(),
                        forward_call_actions: null,
                        settings: null,
                    },
                    {
                        where: {
                            [Op.or]: whereClauses,
                        },
                    },
                );
            } catch (deleteError: any) {
                console.error(
                    `Failed to soft-delete DID after manual-capture error (${rawDidNumber || didUuid}):`,
                    deleteError?.message,
                );
            }
        }
    }

    private async sendDidPurchaseEmailNotification(params: {
        company: any;
        user: any;
        requestedData: any;
        createdDidRecords?: any[];
        providerDidEntries?: any[];
        fallbackDidNumbers?: string[];
        totalAmount?: number;
    }): Promise<void> {
        const {
            company,
            user,
            requestedData,
            createdDidRecords = [],
            providerDidEntries = [],
            fallbackDidNumbers = [],
            totalAmount,
        } = params;

        const resolvedEmail = String(user?.email ?? "").trim();
        if (!resolvedEmail) {
            return;
        }

        const actualDidNumbers = Array.from(
            new Set(
                [
                    ...createdDidRecords.map((did: any) => did?.did_number),
                    ...providerDidEntries.map((did: any) => did?.didNumber ?? did?.did_number),
                ]
                    .map((value) => CommonHelper.normalizePurchasedDidNumber(value))
                    .filter(Boolean),
            ),
        );
        const fallbackDidNumberList = Array.from(
            new Set(
                fallbackDidNumbers
                    .map((value) => CommonHelper.normalizePurchasedDidNumber(value))
                    .filter(Boolean),
            ),
        );
        const didNumbers = Array.from(
            new Set(
                actualDidNumbers.length > 0 ? actualDidNumbers : fallbackDidNumberList,
            ),
        );

        if (didNumbers.length === 0) {
            return;
        }

        const firstProviderDid = providerDidEntries[0] ?? {};
        const normalizedAmount = Number(totalAmount ?? requestedData?.amount ?? 0);
        const amount = Number.isFinite(normalizedAmount)
            ? normalizedAmount.toFixed(2)
            : String(totalAmount ?? requestedData?.amount ?? "");
        const domain = this.resolveNotificationDomain(company, user);
        const didNumberText = didNumbers.join(", ");
        const description = didNumberText
            ? `You've successfully purchased DID ${didNumberText}. You're all set!`
            : "You've successfully purchased your DID. You're all set!";

        await SmsController.sendNotification(
            {
                type: "did_purchase",
                email_notification: {
                    subject: "Your main number is ready",
                    body: "BUY_DID_NOTIFICATION",
                    template: true,
                    data: {
                        name: `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim(),
                        did_number: didNumbers.join(", "),
                        did_country: String(
                            firstProviderDid?.country ??
                            requestedData?.country ??
                            "",
                        ).trim(),
                        did_state: String(
                            firstProviderDid?.state ??
                            requestedData?.state ??
                            "",
                        ).trim(),
                        did_type: String(requestedData?.did_type ?? "L").trim(),
                        buy_date: formatDate(),
                        amount,
                    },
                },
                socket_notification: {
                    data: {
                        domain,
                        extension: user?.extension,
                        type: "did_purchase",
                        status: "success",
                        from: "INTERNAL",
                        didNumber: didNumberText,
                        time: new Date(),
                        description,
                    },
                },
                sms_notification: null,
            },
            resolvedEmail,
            null,
            null,
            company?.uuid ?? user?.company_uuid ?? null,
        );
    }

    private async processManualCaptureDidPurchase(
        paymentIntent: Stripe.PaymentIntent,
        company: any,
        user: any,
    ): Promise<void> {
        const metadata = (paymentIntent?.metadata ?? {}) as Record<string, any>;
        if (metadata?.triggered_by !== "did_purchase" || paymentIntent.status !== "requires_capture") {
            return;
        }

        const companyUuid = String(
            company?.uuid ?? metadata?.company_uuid ?? metadata?.company_id ?? "",
        ).trim();
        if (!companyUuid) {
            throw new Error("company_uuid missing for DID manual-capture flow.");
        }
        let resolvedCompany: any = company;
        if (!resolvedCompany) {
            resolvedCompany = await Company.findOne({
                where: { uuid: companyUuid },
            });
        }

        const existingState = String(metadata?.did_manual_capture_status ?? "")
            .trim()
            .toLowerCase();
        if (["processing", "captured", "canceled", "cancelled"].includes(existingState)) {
            return;
        }

        const didIds = parseMetadataList(metadata, "did_ids");
        if (didIds.length === 0) {
            const failureMessage = "Missing did_ids metadata for DID purchase authorization.";
            await updatePaymentIntentMetadata(
                paymentIntent.id,
                {
                    did_manual_capture_status: "failed",
                    did_manual_capture_error: failureMessage.slice(0, 450),
                },
                companyUuid,
            );
            await cancelPaymentIntent(paymentIntent.id, companyUuid, "abandoned");
            throw new Error(failureMessage);
        }

        let resolvedUser: any = user;
        const userUuid = String(metadata?.user_uuid ?? metadata?.user_id ?? "").trim();
        if (!resolvedUser && userUuid) {
            resolvedUser = await User.findOne({ where: { uuid: userUuid } });
        }
        if (!resolvedUser) {
            resolvedUser = await User.findOne({ where: { company_uuid: companyUuid } });
        }
        if (!resolvedUser) {
            const failureMessage = "Unable to resolve user for DID manual-capture flow.";
            await updatePaymentIntentMetadata(
                paymentIntent.id,
                {
                    did_manual_capture_status: "failed",
                    did_manual_capture_error: failureMessage.slice(0, 450),
                },
                companyUuid,
            );
            await cancelPaymentIntent(paymentIntent.id, companyUuid, "abandoned");
            throw new Error(failureMessage);
        }

        const stateUpdate = await updatePaymentIntentMetadata(
            paymentIntent.id,
            { did_manual_capture_status: "processing" },
            companyUuid,
        );
        if (!stateUpdate.success) {
            console.error(
                `Failed to set manual-capture processing state for ${paymentIntent.id}:`,
                stateUpdate.message,
            );
        }

        const didw = new DidwwControllerOwn();
        const requestedData = this.buildDidPurchaseRequestFromMetadata(metadata);
        let providerDidEntries: any[] = [];
        let createdDidRecords: any[] = [];

        try {
            if (requestedData.did_provider === "TELNYX" && requestedData.is_fax_enabled) {
                const didNumber = CommonHelper.sanitizePhoneNumber(didIds[0], false);
                const existingDid = await DIDNumber.findOne({
                    where: { did_number: didNumber },
                    attributes: ["uuid"],
                });
                if (existingDid) {
                    throw new Error("DID already in use. Please choose another number.");
                }

                const order = await TelnyxService.buyFaxDidNumber(
                    {
                        did_number: didNumber,
                        country_name: requestedData.country,
                        country_iso: requestedData.country_iso,
                        package_uuid: requestedData.package_uuid,
                        city: requestedData.city,
                        state: requestedData.state,
                        did_type: requestedData.did_type,
                        features: requestedData.features,
                        reservation_id: requestedData.reservation_id,
                    },
                    companyUuid,
                );
                const providerDid = order.phone_numbers?.[0];
                providerDidEntries = [{
                    provider: "telnyx",
                    id: providerDid?.id ?? null,
                    did_number: providerDid?.phone_number ?? didNumber,
                    country: requestedData.country,
                    state: requestedData.state,
                }];

                const createdDid: any = await DIDNumber.create({
                    company_uuid: companyUuid,
                    site_uuid: requestedData.site || null,
                    user_uuid: resolvedUser.uuid,
                    created_by: resolvedUser.uuid,
                    did_number: didNumber,
                    did_country: requestedData.country,
                    did_city: requestedData.city || null,
                    did_state: requestedData.state || null,
                    did_name: requestedData.name || "Fax DID",
                    buy_date: formatDate(),
                    renewal_date: addDays(formatDate(), 30),
                    monthly_cost: requestedData.monthly_cost,
                    setup_cost: requestedData.setup_cost,
                    type: "P",
                    did_type: requestedData.did_type,
                    is_fax_enabled: true,
                    did_order_id: order.id,
                    did_id: providerDid?.id || null,
                    package_uuid: requestedData.package_uuid,
                    features: requestedData.features,
                    forward_call_actions: null,
                    settings: null,
                    status: "A",
                });
                createdDidRecords = [createdDid];
            } else {
                const information = await didw.createOrderInternal(
                    didIds,
                    resolvedUser,
                    requestedData,
                );

                if (information?.status !== "success" && information?.status !== 200) {
                    throw new Error(
                        String(
                            information?.message ??
                            "DID order failed after payment authorization.",
                        ),
                    );
                }

                providerDidEntries = Array.isArray(information?.data) ? information.data : [];
                if (providerDidEntries.length === 0) {
                    throw new Error("DID provider did not return purchased numbers.");
                }

                const didSaveResult: any = await CommonHelper.addDidNumber(
                    providerDidEntries,
                    requestedData,
                    resolvedUser,
                );
                createdDidRecords = Array.isArray(didSaveResult?.created_dids)
                    ? didSaveResult.created_dids
                    : [];

                if (didSaveResult?.success !== true) {
                    throw new Error(
                        String(didSaveResult?.message ?? "Unable to save DID purchase."),
                    );
                }
            }

            const createdDidUuids = createdDidRecords
                .map((did: any) => String(did?.uuid ?? "").trim())
                .filter(Boolean);
            const metadataPatch = {
                did_manual_capture_status: "provisioned",
                ...buildMetadataListPatch("dispute_did_uuids", createdDidUuids),
            };
            const metadataUpdate = await updatePaymentIntentMetadata(
                paymentIntent.id,
                metadataPatch,
                companyUuid,
            );
            if (!metadataUpdate.success) {
                console.error(
                    `Failed to save DID dispute metadata for payment intent ${paymentIntent.id}:`,
                    metadataUpdate.message,
                );
            }

            const capturedIntent = await capturePaymentIntent(
                paymentIntent.id,
                companyUuid,
            );
            if (capturedIntent.status !== "succeeded") {
                throw new Error(
                    `Payment capture failed with status ${capturedIntent.status}.`,
                );
            }

            const capturedStateUpdate = await updatePaymentIntentMetadata(
                paymentIntent.id,
                { did_manual_capture_status: "captured" },
                companyUuid,
            );
            if (!capturedStateUpdate.success) {
                console.error(
                    `Failed to mark payment intent ${paymentIntent.id} as captured:`,
                    capturedStateUpdate.message,
                );
            }

            try {
                await this.sendDidPurchaseEmailNotification({
                    company: resolvedCompany,
                    user: resolvedUser,
                    requestedData,
                    createdDidRecords,
                    providerDidEntries,
                    fallbackDidNumbers: didIds,
                    totalAmount: Number(metadata?.cost ?? requestedData?.amount ?? 0),
                });
            } catch (notificationError: any) {
                console.error(
                    `Failed to send DID purchase email for payment intent ${paymentIntent.id}:`,
                    notificationError?.message,
                );
            }
        } catch (error: any) {
            console.error(
                `Manual-capture DID provisioning failed for payment_intent ${paymentIntent.id}:`,
                error?.message,
            );

            try {
                await this.rollbackManualCaptureDidPurchase({
                    providerDidEntries,
                    createdDidRecords,
                    userData: resolvedUser,
                });
            } catch (rollbackError: any) {
                console.error(
                    `Failed rollback for payment_intent ${paymentIntent.id}:`,
                    rollbackError?.message,
                );
            }

            try {
                const latestPaymentIntent = await retrievePaymentIntent(
                    paymentIntent.id,
                    companyUuid,
                );
                if (latestPaymentIntent.status === "requires_capture") {
                    await cancelPaymentIntent(
                        paymentIntent.id,
                        companyUuid,
                        "requested_by_customer",
                    );
                }
            } catch (cancelError: any) {
                console.error(
                    `Failed to cancel payment intent ${paymentIntent.id} after DID error:`,
                    cancelError?.message,
                );
            }

            const failureMessage = String(
                error?.message ?? "DID provisioning failed after payment authorization.",
            ).slice(0, 450);
            const failureUpdate = await updatePaymentIntentMetadata(
                paymentIntent.id,
                {
                    did_manual_capture_status: "failed",
                    did_manual_capture_error: failureMessage,
                },
                companyUuid,
            );
            if (!failureUpdate.success) {
                console.error(
                    `Failed to save DID failure metadata for payment intent ${paymentIntent.id}:`,
                    failureUpdate.message,
                );
            }

            try {
                await this.sendDidPurchaseFailureSocketNotification({
                    company: resolvedCompany,
                    user: resolvedUser,
                    didNumbers: didIds,
                    failureMessage,
                });
            } catch (notificationError: any) {
                console.error(
                    `Failed to send DID purchase failure socket for payment_intent ${paymentIntent.id}:`,
                    notificationError?.message,
                );
            }

            throw error;
        }
    }

    private getBillingPurchaseDetail(billing: any): any {
        if (!billing) return null;
        return this.parseJsonMetadata(billing?.purchase_detail, billing?.purchase_detail ?? null);
    }

    private extractReferenceListFromPurchaseDetail(purchaseDetail: any, keys: string[]): string[] {
        const normalizedKeys = keys
            .map((key) => String(key ?? "").trim())
            .filter(Boolean);

        if (!purchaseDetail || normalizedKeys.length === 0) {
            return [];
        }

        if (Array.isArray(purchaseDetail)) {
            return Array.from(
                new Set(
                    purchaseDetail.flatMap((item) =>
                        this.extractReferenceListFromPurchaseDetail(item, normalizedKeys),
                    ),
                ),
            );
        }

        if (typeof purchaseDetail !== "object") {
            return [];
        }

        const references = normalizedKeys.flatMap((key) =>
            this.normalizeStringList((purchaseDetail as Record<string, any>)?.[key]),
        );

        return Array.from(new Set(references));
    }

    private async fetchStripePaymentIntentMetadata(
        paymentIntentId: string,
        companyUuid: string,
    ): Promise<Record<string, string>> {
        const resolvedPaymentIntentId = this.extractStripeReferenceId(paymentIntentId);
        const resolvedCompanyUuid = String(companyUuid ?? "").trim();

        if (!resolvedPaymentIntentId || !resolvedCompanyUuid) {
            return {};
        }

        try {
            const paymentIntent = await retrievePaymentIntent(
                resolvedPaymentIntentId,
                resolvedCompanyUuid,
            );
            return (paymentIntent?.metadata ?? {}) as Record<string, string>;
        } catch (error: any) {
            console.error(
                `Failed to retrieve payment intent metadata for ${resolvedPaymentIntentId}:`,
                error?.message,
            );
            return {};
        }
    }

    private async resolveDisputeReferenceList(params: {
        billing?: any;
        companyUuid: string;
        paymentIntentId?: string;
        purchaseDetailKeys: string[];
        metadataKey?: string;
    }): Promise<string[]> {
        const {
            billing = null,
            companyUuid,
            paymentIntentId = "",
            purchaseDetailKeys,
            metadataKey = "",
        } = params;

        const purchaseDetailReferences = this.extractReferenceListFromPurchaseDetail(
            this.getBillingPurchaseDetail(billing),
            purchaseDetailKeys,
        );
        if (purchaseDetailReferences.length > 0) {
            return purchaseDetailReferences;
        }

        if (!metadataKey) {
            return [];
        }

        const paymentIntentMetadata = await this.fetchStripePaymentIntentMetadata(
            paymentIntentId,
            companyUuid,
        );
        return parseMetadataList(paymentIntentMetadata, metadataKey);
    }

    private async upsertStripeDisputeRecord(params: {
        event: Stripe.Event;
        dispute: Stripe.Dispute;
        company?: any;
        user?: any;
        billing?: any;
    }): Promise<{
        previousStatus: string | null;
        currentStatus: string;
        transitionedToLost: boolean;
    }> {
        const { event, dispute, company = null, user = null, billing = null } = params;
        const disputeId = String(dispute?.id ?? "").trim();
        if (!disputeId) {
            throw new Error("Stripe dispute id is missing.");
        }

        const existingDispute: any = await PaymentDispute.findOne({
            where: {
                provider: "stripe",
                dispute_id: disputeId,
            },
        });

        const disputeStatus = String((dispute as any)?.status ?? "").trim() || existingDispute?.status || "unknown";
        const normalizedPreviousStatus = String(existingDispute?.status ?? "").trim().toLowerCase() || null;
        const normalizedCurrentStatus = String(disputeStatus ?? "").trim().toLowerCase() || "unknown";
        const dueBy = this.buildStripeDateFromTimestamp((dispute as any)?.evidence_details?.due_by) ?? existingDispute?.due_by ?? null;
        const eventCreatedAt = this.buildStripeDateFromTimestamp(event?.created) ?? new Date();
        const paymentIntentId = this.extractStripeReferenceId((dispute as any)?.payment_intent) || existingDispute?.payment_intent_id || null;
        const chargeId = this.extractStripeReferenceId((dispute as any)?.charge) || existingDispute?.charge_id || null;
        const customerId = this.extractStripeReferenceId((dispute as any)?.customer) || company?.stripe_token || existingDispute?.customer_id || null;
        const reason = String((dispute as any)?.reason ?? "").trim() || existingDispute?.reason || null;
        const caseType = String((dispute as any)?.payment_method_details?.card?.case_type ?? "").trim() || existingDispute?.case_type || null;
        const amount = Number(((dispute as any)?.amount ?? 0) / 100) || Number(existingDispute?.amount ?? 0);
        const currency = String((dispute as any)?.currency ?? "").trim() || existingDispute?.currency || null;
        const rawResponse = this.stringifyWebhookPayload(dispute);

        const payload = {
            provider: "stripe",
            dispute_id: disputeId,
            company_uuid: company?.uuid ?? billing?.company_uuid ?? existingDispute?.company_uuid ?? null,
            user_uuid: user?.uuid ?? billing?.user_uuid ?? existingDispute?.user_uuid ?? null,
            billing_uuid: billing?.uuid ?? existingDispute?.billing_uuid ?? null,
            payment_intent_id: paymentIntentId,
            charge_id: chargeId,
            customer_id: customerId,
            event_id: String(event?.id ?? "").trim(),
            event_type: String(event?.type ?? "").trim(),
            status: disputeStatus,
            reason,
            case_type: caseType,
            amount,
            currency,
            due_by: dueBy,
            closed_at:
                event?.type === "charge.dispute.closed"
                    ? eventCreatedAt
                    : existingDispute?.closed_at ?? (
                        ["won", "lost", "warning_closed", "prevented"].includes(disputeStatus)
                            ? eventCreatedAt
                            : null
                    ),
            funds_withdrawn_at:
                event?.type === "charge.dispute.funds_withdrawn"
                    ? eventCreatedAt
                    : existingDispute?.funds_withdrawn_at ?? null,
            funds_reinstated_at:
                event?.type === "charge.dispute.funds_reinstated"
                    ? eventCreatedAt
                    : existingDispute?.funds_reinstated_at ?? null,
            raw_response: rawResponse ?? existingDispute?.raw_response ?? null,
        };

        if (existingDispute) {
            await existingDispute.update(payload);
            return {
                previousStatus: normalizedPreviousStatus,
                currentStatus: normalizedCurrentStatus,
                transitionedToLost: normalizedCurrentStatus === "lost" && normalizedPreviousStatus !== "lost",
            };
        }

        await PaymentDispute.create(payload);
        return {
            previousStatus: null,
            currentStatus: normalizedCurrentStatus,
            transitionedToLost: normalizedCurrentStatus === "lost",
        };
    }

    private async suspendCompanyForLostPlanPaymentDispute(params: {
        dispute: Stripe.Dispute;
        company?: any;
        billing?: any;
        transitionedToLost?: boolean;
    }): Promise<void> {
        const { dispute, company = null, billing = null, transitionedToLost = false } = params;
        if (!transitionedToLost) {
            return;
        }

        const disputeStatus = String((dispute as any)?.status ?? "").trim().toLowerCase();
        if (disputeStatus !== "lost") {
            return;
        }

        const billingType = String(billing?.type ?? "").trim();
        if (billingType !== "Plan Payment") {
            return;
        }

        let resolvedCompany = company;
        if (!resolvedCompany && billing?.company_uuid) {
            resolvedCompany = await Company.findOne({
                where: { uuid: billing.company_uuid },
            });
        }

        if (!resolvedCompany?.uuid) {
            return;
        }

        await sequelize.transaction(async (transaction) => {
            await Company.update(
                {
                    plan_status: "INACTIVE",
                    payment_status: 0,
                },
                {
                    where: { uuid: resolvedCompany.uuid },
                    transaction,
                },
            );

            await User.update(
                {
                    status: "INACTIVE",
                },
                {
                    where: { company_uuid: resolvedCompany.uuid },
                    transaction,
                },
            );

            await DeviceSecurity.destroy({
                where: { company_uuid: resolvedCompany.uuid },
                transaction,
            });
        });
    }

    private async releaseDidServiceForLostDispute(params: {
        dispute: Stripe.Dispute;
        company?: any;
        billing?: any;
        transitionedToLost?: boolean;
    }): Promise<void> {
        const { dispute, company = null, billing = null, transitionedToLost = false } = params;
        if (!transitionedToLost) {
            return;
        }

        const disputeStatus = String((dispute as any)?.status ?? "").trim().toLowerCase();
        if (disputeStatus !== "lost") {
            return;
        }

        const billingType = String(billing?.type ?? "").trim();
        const didBillingTypes = ["DID Renew", "DID Charges", "DID Monthly Charges", "DID Purchase"];
        if (!didBillingTypes.includes(billingType)) {
            return;
        }

        let resolvedCompany = company;
        if (!resolvedCompany && billing?.company_uuid) {
            resolvedCompany = await Company.findOne({
                where: { uuid: billing.company_uuid },
                attributes: ["uuid", "db_name"],
            });
        }

        const companyDbName = String(resolvedCompany?.db_name ?? "").trim();
        if (!companyDbName) {
            return;
        }

        const paymentIntentId = this.extractStripeReferenceId(
            billing?.charge_token ?? (dispute as any)?.payment_intent,
        );
        const disputeDidUuids = Array.from(
            new Set(
                [
                    ...this.normalizeStringList(billing?.did_uuid),
                    ...await this.resolveDisputeReferenceList({
                        billing,
                        companyUuid: resolvedCompany.uuid,
                        paymentIntentId,
                        purchaseDetailKeys: ["did_uuids", "did_uuid"],
                        metadataKey: "dispute_did_uuids",
                    }),
                ],
            ),
        );

        if (disputeDidUuids.length === 0) {
            return;
        }

        const didModels: any[] = await DIDNumber.findAll({
            where: {
                uuid: { [Op.in]: disputeDidUuids },
                company_uuid: resolvedCompany.uuid,
            },
            paranoid: false,
        });

        for (const didModel of didModels) {
            const didNumber = String(didModel?.did_number ?? "").trim();
            if (!didNumber) {
                continue;
            }

            try {
                await CommonHelper.releaseDidForwarding(companyDbName, didNumber);
            } catch (error: any) {
                console.error(
                    `Failed to release DID service for lost dispute ${String((dispute as any)?.id ?? "").trim()}:`,
                    error?.message,
                );
            }
        }
    }

    private async reverseWalletForLostFundDispute(params: {
        dispute: Stripe.Dispute;
        company?: any;
        billing?: any;
        transitionedToLost?: boolean;
    }): Promise<void> {
        const { dispute, company = null, billing = null, transitionedToLost = false } = params;
        if (!transitionedToLost) {
            return;
        }

        const disputeStatus = String((dispute as any)?.status ?? "").trim().toLowerCase();
        if (disputeStatus !== "lost") {
            return;
        }

        const billingType = String(billing?.type ?? "").trim();
        if (billingType !== "Account Refill") {
            return;
        }

        let resolvedCompany = company;
        if (!resolvedCompany && billing?.company_uuid) {
            resolvedCompany = await Company.findOne({
                where: { uuid: billing.company_uuid },
                attributes: ["uuid", "amount", "db_name"],
            });
        }

        if (!resolvedCompany?.uuid) {
            return;
        }

        const reversalAmount = Number(
            billing?.total_amount ??
            billing?.amount ??
            Number(((dispute as any)?.amount ?? 0) / 100),
        );

        if (!Number.isFinite(reversalAmount) || reversalAmount <= 0) {
            return;
        }

        await sequelize.transaction(async (transaction) => {
            await Company.decrement(
                { amount: reversalAmount },
                {
                    where: { uuid: resolvedCompany.uuid },
                    transaction,
                },
            );
        });

        try {
            const refreshedCompany: any = await Company.findOne({
                where: { uuid: resolvedCompany.uuid },
                attributes: ["amount", "db_name"],
            });

            const companyDomain = refreshedCompany?.db_name
                ? refreshedCompany.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".")
                : "";

            if (companyDomain) {
                const payload = {
                    socketId: companyDomain,
                    emitter: "wallet-updated",
                    data: {
                        amount: refreshedCompany?.amount,
                    },
                };

                void SocketApiService.callSocketApi(
                    "user/wallet-updated",
                    "POST",
                    payload,
                ).catch((error: any) => {
                    console.error(
                        "Failed to send wallet-updated socket event:",
                        error?.message,
                    );
                });
            }
        } catch (error: any) {
            console.error("Failed to send wallet-updated after lost fund dispute:", error?.message);
        }
    }

    private async reverseCompanyLicensesForLostDispute(params: {
        companyUuid: string;
        licenseUuids: string[];
    }): Promise<void> {
        const { companyUuid, licenseUuids } = params;
        const normalizedLicenseUuids = Array.from(
            new Set(
                licenseUuids
                    .map((licenseUuid) => String(licenseUuid ?? "").trim())
                    .filter(Boolean),
            ),
        );

        if (!companyUuid || normalizedLicenseUuids.length === 0) {
            return;
        }

        const disputeLicenses: any[] = await CompanyLicense.findAll({
            where: {
                company_uuid: companyUuid,
                uuid: { [Op.in]: normalizedLicenseUuids },
            },
        });

        if (disputeLicenses.length === 0) {
            return;
        }

        const resolvedLicenseUuids = disputeLicenses
            .map((license) => String(license?.uuid ?? "").trim())
            .filter(Boolean);
        const userUuids = Array.from(
            new Set(
                disputeLicenses
                    .map((license) => String(license?.user_uuid ?? "").trim())
                    .filter(Boolean),
            ),
        );

        await sequelize.transaction(async (transaction) => {
            if (userUuids.length > 0) {
                await User.update(
                    {
                        status: "INACTIVE",
                        deleted_at: new Date(),
                    },
                    {
                        where: {
                            uuid: { [Op.in]: userUuids },
                        },
                        transaction,
                    },
                );

                await DeviceSecurity.destroy({
                    where: {
                        user_uuid: { [Op.in]: userUuids },
                    },
                    transaction,
                });

                await DIDNumber.update(
                    {
                        user_uuid: null,
                        type: "P",
                        forward_call_actions: null,
                        settings: null,
                    },
                    {
                        where: {
                            user_uuid: { [Op.in]: userUuids },
                        },
                        transaction,
                    },
                );
            }

            await CompanyLicense.destroy({
                where: {
                    company_uuid: companyUuid,
                    uuid: { [Op.in]: resolvedLicenseUuids },
                },
                force: true,
                transaction,
            });

            const lockedCompany: any = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["licenses"],
                transaction,
                lock: transaction.LOCK.UPDATE,
            });

            const currentLicenses = Number(lockedCompany?.licenses ?? 0);
            const nextLicenseCount = Math.max(
                currentLicenses - resolvedLicenseUuids.length,
                0,
            );

            await Company.update(
                { licenses: nextLicenseCount },
                {
                    where: { uuid: companyUuid },
                    transaction,
                },
            );
        });
    }

    private async reverseStorageForLostDispute(params: {
        dispute: Stripe.Dispute;
        company?: any;
        billing?: any;
        transitionedToLost?: boolean;
    }): Promise<void> {
        const { dispute, company = null, billing = null, transitionedToLost = false } = params;
        if (!transitionedToLost) {
            return;
        }

        const disputeStatus = String((dispute as any)?.status ?? "").trim().toLowerCase();
        if (disputeStatus !== "lost") {
            return;
        }

        const billingType = String(billing?.type ?? "").trim();
        if (billingType !== "Storage Payment") {
            return;
        }

        let resolvedCompany = company;
        if (!resolvedCompany && billing?.company_uuid) {
            resolvedCompany = await Company.findOne({
                where: { uuid: billing.company_uuid },
                attributes: ["uuid", "extra_storage_space", "extra_storage_renew_at"],
            });
        }

        if (!resolvedCompany?.uuid) {
            return;
        }

        const purchaseDetail = this.getBillingPurchaseDetail(billing);
        const currentExtraStorageSpace = Number(
            purchaseDetail?.current_extra_storage_space_gb,
        );
        const requestedExtraStorageSpace = Number(
            purchaseDetail?.requested_extra_storage_space_gb,
        );

        if (
            Number.isFinite(requestedExtraStorageSpace) &&
            requestedExtraStorageSpace > 0 &&
            Number.isFinite(currentExtraStorageSpace)
        ) {
            const revertedRenewAt = currentExtraStorageSpace > 0
                ? String(
                    purchaseDetail?.extra_storage_renew_at ??
                    resolvedCompany?.extra_storage_renew_at ??
                    "",
                ).trim() || null
                : null;

            await Company.update(
                {
                    extra_storage_space: currentExtraStorageSpace,
                    extra_storage_renew_at: revertedRenewAt,
                },
                { where: { uuid: resolvedCompany.uuid } },
            );
            return;
        }

        if (
            purchaseDetail &&
            (Object.prototype.hasOwnProperty.call(purchaseDetail, "current_extra_storage_renew_at") ||
                Object.prototype.hasOwnProperty.call(purchaseDetail, "next_extra_storage_renew_at"))
        ) {
            const revertedRenewAt = String(
                purchaseDetail?.current_extra_storage_renew_at ?? "",
            ).trim() || null;

            await Company.update(
                {
                    extra_storage_renew_at: revertedRenewAt,
                },
                { where: { uuid: resolvedCompany.uuid } },
            );
        }
    }

    private async reverseLicensePurchaseForLostDispute(params: {
        dispute: Stripe.Dispute;
        company?: any;
        billing?: any;
        transitionedToLost?: boolean;
    }): Promise<void> {
        const { dispute, company = null, billing = null, transitionedToLost = false } = params;
        if (!transitionedToLost) {
            return;
        }

        const disputeStatus = String((dispute as any)?.status ?? "").trim().toLowerCase();
        if (disputeStatus !== "lost") {
            return;
        }

        const billingType = String(billing?.type ?? "").trim();
        if (billingType !== "License Purchase") {
            return;
        }

        let resolvedCompany = company;
        if (!resolvedCompany && billing?.company_uuid) {
            resolvedCompany = await Company.findOne({
                where: { uuid: billing.company_uuid },
                attributes: ["uuid"],
            });
        }

        if (!resolvedCompany?.uuid) {
            return;
        }

        const paymentIntentId = this.extractStripeReferenceId(
            billing?.charge_token ?? (dispute as any)?.payment_intent,
        );
        let disputeLicenseUuids = await this.resolveDisputeReferenceList({
            billing,
            companyUuid: resolvedCompany.uuid,
            paymentIntentId,
            purchaseDetailKeys: ["license_uuids", "company_license_uuids"],
            metadataKey: "dispute_company_license_uuids",
        });

        if (disputeLicenseUuids.length === 0) {
            const fallbackCount = Number(billing?.total_license ?? 0);
            if (fallbackCount > 0) {
                const fallbackLicenses: any[] = await CompanyLicense.findAll({
                    attributes: ["uuid"],
                    where: {
                        company_uuid: resolvedCompany.uuid,
                        user_uuid: null,
                        is_license_revoked: 0,
                    },
                    order: [["created_at", "DESC"]],
                    limit: fallbackCount,
                });

                disputeLicenseUuids = fallbackLicenses
                    .map((license) => String(license?.uuid ?? "").trim())
                    .filter(Boolean);
            }
        }

        if (disputeLicenseUuids.length === 0) {
            return;
        }

        await this.reverseCompanyLicensesForLostDispute({
            companyUuid: resolvedCompany.uuid,
            licenseUuids: disputeLicenseUuids,
        });
    }

    private async reverseAddMemberForLostDispute(params: {
        dispute: Stripe.Dispute;
        company?: any;
        billing?: any;
        transitionedToLost?: boolean;
    }): Promise<void> {
        const { dispute, company = null, billing = null, transitionedToLost = false } = params;
        if (!transitionedToLost) {
            return;
        }

        const disputeStatus = String((dispute as any)?.status ?? "").trim().toLowerCase();
        if (disputeStatus !== "lost") {
            return;
        }

        const billingType = String(billing?.type ?? "").trim();
        if (billingType !== "Add Member") {
            return;
        }

        let resolvedCompany = company;
        if (!resolvedCompany && billing?.company_uuid) {
            resolvedCompany = await Company.findOne({
                where: { uuid: billing.company_uuid },
                attributes: ["uuid"],
            });
        }

        if (!resolvedCompany?.uuid) {
            return;
        }

        const paymentIntentId = this.extractStripeReferenceId(
            billing?.charge_token ?? (dispute as any)?.payment_intent,
        );
        const disputeLicenseUuids = await this.resolveDisputeReferenceList({
            billing,
            companyUuid: resolvedCompany.uuid,
            paymentIntentId,
            purchaseDetailKeys: ["company_license_uuids", "license_uuids"],
            metadataKey: "dispute_company_license_uuids",
        });

        if (disputeLicenseUuids.length === 0) {
            return;
        }

        await this.reverseCompanyLicensesForLostDispute({
            companyUuid: resolvedCompany.uuid,
            licenseUuids: disputeLicenseUuids,
        });
    }

    public async charge(req: IRequest, res: Response): Promise<object> {
        const { uuid: user_uuid } = req.auth as IAuth;
        const {
            amount,
            currency,
            payment_method_id,
            customer_email,
            company_uuid,
            plan_uuid,
            plan_duration,
            licenses,
            tax_calculation_id,
        } = req.body;
        const plan = await Plan.findOne({ where: { uuid: plan_uuid } });
        if (!plan) return super.sendError(res, "Invalid Plan");

        const company = await Company.findOne({ where: { uuid: company_uuid } });
        if (!company) return super.sendError(res, "Invalid Company");

        // Calculate prorated cost
        const plan_cost_obj = await CommonHelper.planPricing(plan_uuid, licenses, plan_duration, 'PLAN_UPGRADE');
        let actual_cost = await CommonHelper.getPlanCost(plan_cost_obj);

        // Calculate and add tax
        let { total_cost, taxResponse } = await CommonHelper.getCalculatedTaxDetail(
            tax_calculation_id,
            actual_cost,
            licenses,
            company_uuid,
        );


        const stripeDetails = await CommonHelper.getStripeDetails(company_uuid);
        const stripe = new Stripe(stripeDetails.stripe_secret_key);
        let customerIsNew = false;

        try {
            // Step 1: Use existing customer or create a new one
            let customerId = company.stripe_token;
            if (!customerId) {
                const customer = await stripe.customers.create({ email: customer_email });
                customerId = customer.id;
                await company.update({ stripe_token: customerId });
                customerIsNew = true;
            }

            // Step 2: Retrieve payment method
            let paymentMethod = await stripe.paymentMethods.retrieve(payment_method_id);

            // Step 3: Check and attach if needed
            const isAlreadyAttached = paymentMethod.customer !== null;

            if (isAlreadyAttached) {
                if (paymentMethod.customer !== customerId) {
                    return super.sendError(
                        res,
                        "This payment method is already attached to a different customer."
                    );
                }
                // already attached to correct customer, proceed
            } else {
                // Not attached, attach to this customer
                paymentMethod = await stripe.paymentMethods.attach(payment_method_id, {
                    customer: customerId,
                });
            }
            // Step 4: Set default payment method for customer
            if (customerIsNew) {
                await stripe.customers.update(customerId, {
                    invoice_settings: {
                        default_payment_method: paymentMethod.id,
                    },
                });
            }

            // Step 5: Create PaymentIntent
            const paymentIntent = await stripe.paymentIntents.create({
                amount: total_cost * 100,
                currency,
                customer: customerId,
                payment_method: paymentMethod.id,
                confirm: true,
                automatic_payment_methods: {
                    enabled: true,
                    allow_redirects: "never", // prevent 3DS browser redirect
                },
                metadata: {
                    purpose: 'Plan Upgrade',
                    triggered_by: 'plan_upgrade',
                    plan_uuid: plan_uuid,
                    company_uuid: company_uuid,
                    user_uuid: user_uuid,
                    plan_duration: plan_duration,
                    licenses: licenses,
                    actual_cost: actual_cost,
                    plan_cost_obj: JSON.stringify(plan_cost_obj),
                    total_license: licenses,
                    tax_amount: taxResponse?.tax_amount,
                    tax_percentage: taxResponse?.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    notification_message: `Your plan has been changed successfully.`,
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers['user-agent'] || 'Unknown'
                },
            });

            // Step 6: Handle PaymentIntent status
            if (paymentIntent.status === "succeeded") {
                return super.sendSuccess(res, "Payment successful", paymentIntent);
            } else if (
                paymentIntent.status === "requires_action" ||
                paymentIntent.status === "requires_payment_method"
            ) {
                // Handle 3D Secure required
                return super.sendSuccess(
                    res,
                    "Payment requires additional action",
                    { client_secret: paymentIntent.client_secret, status: paymentIntent.status }
                );
            } else {
                this.ingestPaymentFailureAlert({
                    paymentIntent,
                    user: { uuid: user_uuid },
                    company,
                    amount: total_cost,
                    paymentMethodId: paymentMethod.id,
                    message: paymentIntent.last_payment_error?.message || "Payment failed",
                    paymentType: "plan_upgrade",
                });
                return super.sendError(res, paymentIntent.last_payment_error?.message || "Payment failed");
            }

        } catch (error: any) {
            this.ingestPaymentFailureAlert({
                user: { uuid: user_uuid },
                company,
                amount: total_cost,
                paymentMethodId: payment_method_id,
                message: error.message || "Payment processing error-B",
                paymentType: "plan_upgrade",
            });
            return super.sendError(res, error.message || "Payment processing error-B");
        }
    }

    public async addFundV2(req: IRequest, res: Response): Promise<object | boolean> {
        try {
            const request = req.body;
            const userData: any = req.auth;
            const { uuid, company_uuid, email, first_name, last_name } = req.auth as IAuth;
            const stripeDetails = await CommonHelper.getStripeDetails(company_uuid);
            const stripe = new Stripe(stripeDetails.stripe_secret_key);
            const { type, charge_amount, payment_method_id, card_id, save = false } = request;
            let payment_method: string;
            let customer_id: string;
            const getCompanyDetail = await Company.findOne({ where: { uuid: company_uuid } });
            if (!getCompanyDetail) { return super.sendError(res, "Invalid company uuid!"); }
            const cardExist = await Card.findOne({ where: { user_uuid: uuid } });

            if (type == 'saved-card') {
                const cardDetail = await Card.findOne({ where: { uuid: card_id } });
                if (!cardDetail) { return super.sendError(res, "Invalid card!"); }
                payment_method = cardDetail.payment_method_id;
            } else {
                payment_method = payment_method_id;
            }



            // Add card process start
            let saveCard: any = await CommonHelper.saveCard(userData, payment_method, save);

            // if (getCompanyDetail?.stripe_token) {
            //   customer_id = getCompanyDetail?.stripe_token

            //   await stripe.paymentMethods.attach(
            //     payment_method,
            //     { customer: customer_id }
            //   );

            // } else {
            //   /* Create Customer */
            //   const createCustomer = {
            //     description: 'Create customer for MCM',
            //     email: email,
            //     name: `${first_name} ${last_name}`
            //   };
            //   const customer = await stripe.customers.create(createCustomer);
            //   await getCompanyDetail.update({
            //     stripe_token: customer?.id
            //   });
            //   customer_id = customer?.id;

            //   // Attach the Payment Method to the Customer
            //   await stripe.paymentMethods.attach(
            //     payment_method,
            //     { customer: customer_id }
            //   );

            //   // Set the Payment Method as Default in new customer case
            //   if (!cardExist) {
            //     await stripe.customers.update(customer_id, {
            //       invoice_settings: {
            //         default_payment_method: payment_method,
            //       },
            //     });
            //   }
            // }

            // const paymentMethodDetail = await stripe.paymentMethods.retrieve(payment_method);

            // if (type == 'new-card') {
            //   if (paymentMethodDetail.type === 'card' && paymentMethodDetail.card) {
            //     const encryptedCardId = await CommonHelper.encrypt(paymentMethodDetail.id);
            //     const expMonth = await CommonHelper.encrypt(paymentMethodDetail.card.exp_month.toString());
            //     const expYear = await CommonHelper.encrypt(paymentMethodDetail.card.exp_year.toString());

            //     let card = await Card.findOne({ where: { card_id: encryptedCardId } });
            //     if (!card) {
            //       await Card.create({
            //         user_uuid: uuid,
            //         company_uuid: company_uuid,
            //         card_id: encryptedCardId,
            //         last4: paymentMethodDetail.card.last4,
            //         payment_method_id: payment_method,
            //         exp_month: expMonth,
            //         exp_year: expYear,
            //         brand: paymentMethodDetail.card.brand,
            //         is_primary: (!cardExist) ? 1 : 0,
            //         last_used: new Date(moment().format("YYYY-MM-DD"))
            //       });
            //     }
            //   }
            // }

            // Add card process ends

            const previousAmount = Number(getCompanyDetail.amount) || 0;
            const totalAmount = (Number(getCompanyDetail.amount) + Number(charge_amount));
            const description = `Add Fund ${totalAmount}`;



            const paymentIntentPayload: Stripe.PaymentIntentCreateParams = {
                amount: charge_amount * 100, // amount in cents
                currency: 'usd',
                customer: saveCard?.customer_id,
                payment_method: payment_method,
                confirm: true,
                automatic_payment_methods: {
                    enabled: true,
                    allow_redirects: 'never',
                },
                metadata: {
                    purpose: 'Add Fund',
                    triggered_by: 'add_fund',
                    amount: totalAmount,
                    user_uuid: uuid,
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers['user-agent'] || 'Unknown'
                },
            };

            const paymentIntent: any = await stripe.paymentIntents.create(paymentIntentPayload);
            let responseObj: any = {};
            let stripeMessage = paymentIntent.last_payment_error?.message || paymentIntent.charges?.data?.[0]?.outcome?.seller_message ||
                paymentIntent.charges?.data?.[0]?.outcome?.reason ||
                `Payment attempt did not succeed. Status: ${paymentIntent.status}`;
            if (paymentIntent.status === 'succeeded') {
                responseObj = {
                    success: true,
                    requires_action: false,
                    payment_intent_id: paymentIntent.client_secret,
                }
                return super.sendSuccess(
                    res,
                    "Payment succeeded",
                    responseObj
                );
            } else if (paymentIntent.status === 'requires_action') {
                responseObj = {
                    success: true,
                    requires_action: true,
                    payment_intent_id: paymentIntent.client_secret,
                }

                return super.sendSuccess(
                    res,
                    "Payment initiated",
                    responseObj
                );
            }
            else {
                this.ingestPaymentFailureAlert({
                    paymentIntent,
                    user: userData,
                    company: getCompanyDetail,
                    amount: charge_amount,
                    paymentMethodId: payment_method,
                    message: stripeMessage || `Unexpected payment intent status: ${paymentIntent.status}`,
                    paymentType: "add_fund",
                });
                return super.sendError(res, (stripeMessage || `Unexpected payment intent status: ${paymentIntent.status}`));
            }
        } catch (error: any) {
            this.ingestPaymentFailureAlert({
                user: req.auth,
                amount: req.body?.charge_amount,
                paymentMethodId: req.body?.payment_method_id ?? req.body?.card_id,
                message: error.message || "Payment processing error-D",
                paymentType: "add_fund",
                extraPayload: {
                    payment_type: req.body?.type ?? null,
                },
            });
            return super.sendError(res, error.message || "Payment processing error-D");
        }
    }

    public async addFundTEST(req: IRequest, res: Response): Promise<object | boolean> {
        try {
            const request = req.body;
            const userData: any = req.auth;
            await CommonHelper.sendAddFundNotification(userData, request, 0, 0);
            return false;
        } catch (error: any) {
            return super.sendError(res, error.message || "Payment processing error-D");
        }
    }

    public async upgradeTrialPlan(req: IRequest, res: Response): Promise<object> {

        const { uuid } = req.auth as IAuth;
        let {
            currency,
            card_id,
            payment_method_id,
            customer_email,
            company_uuid,
            licenses,
            tax_calculation_id,
        } = req.body;


        const user = await User.findOne({ where: { uuid: uuid } });
        if (!user) return super.sendError(res, "Invalid user");


        const company = await Company.findOne({ where: { uuid: company_uuid } });
        if (!company) return super.sendError(res, "Invalid Company");

        const plan = await Plan.findOne({ where: { uuid: company?.plan_uuid } });
        if (!plan) return super.sendError(res, "Invalid Plan");

        // Calculate prorated cost
        const plan_cost_obj = await CommonHelper.planPricing(company?.plan_uuid, licenses, company?.plan_duration, 'TRIAL_PLAN_UPGRADE');
        let actual_cost = await CommonHelper.getPlanCost(plan_cost_obj);

        // Calculate and add tax
        let { total_cost, taxResponse } = await CommonHelper.getCalculatedTaxDetail(
            tax_calculation_id,
            actual_cost,
            licenses,
            company_uuid,
        );


        const stripeDetails = await CommonHelper.getStripeDetails(company_uuid);
        const stripe = new Stripe(stripeDetails.stripe_secret_key);
        let customerIsNew = false;

        try {
            // Step 1: Use existing customer or create a new one
            let customerId = company.stripe_token;
            if (!customerId) {
                const customer = await stripe.customers.create({ email: customer_email });
                customerId = customer.id;
                await company.update({ stripe_token: customerId });
                customerIsNew = true;
            }

            if (card_id) {
                const cardDetail = await Card.findOne({ where: { uuid: card_id } });
                if (!cardDetail) { return super.sendError(res, "Invalid card!"); }
                payment_method_id = cardDetail.payment_method_id;
            } else {
                payment_method_id = payment_method_id;
            }

            // Step 2: Retrieve payment method
            let paymentMethod = await stripe.paymentMethods.retrieve(payment_method_id);

            // Step 3: Check and attach if needed
            const isAlreadyAttached = paymentMethod.customer !== null;

            if (isAlreadyAttached) {
                if (paymentMethod.customer !== customerId) {
                    return super.sendError(
                        res,
                        "This payment method is already attached to a different customer."
                    );
                }
                // already attached to correct customer, proceed
            } else {
                // Not attached, attach to this customer
                paymentMethod = await stripe.paymentMethods.attach(payment_method_id, {
                    customer: customerId,
                });
            }
            // Step 4: Set default payment method for customer
            if (customerIsNew) {
                await stripe.customers.update(customerId, {
                    invoice_settings: {
                        default_payment_method: paymentMethod.id,
                    },
                });
            }

            // Step 5: Create PaymentIntent
            const paymentIntent = await stripe.paymentIntents.create({
                amount: total_cost * 100,
                currency,
                customer: customerId,
                payment_method: paymentMethod.id,
                confirm: true,
                automatic_payment_methods: {
                    enabled: true,
                    allow_redirects: "never", // prevent 3DS browser redirect
                },
                metadata: {
                    purpose: 'Plan Upgrade',
                    triggered_by: 'trial_plan_upgrade',
                    plan_uuid: company?.plan_uuid,
                    plan_duration: company?.plan_duration,
                    licenses: licenses,
                    user_uuid: uuid,
                    plan_cost_obj: JSON.stringify(plan_cost_obj),
                    notification_message: `Trial plan upgraded.`,
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers['user-agent'] || 'Unknown',
                    tax_calculation_id: taxResponse?.tax_calculation_id,
                    tax_amount: taxResponse?.tax_amount,
                    tax_percentage: taxResponse?.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                },
            });

            // Step 6: Handle PaymentIntent status
            if (paymentIntent.status === "succeeded") {
                return super.sendSuccess(res, "Trial plan upgraded successfully", paymentIntent);
            } else if (
                paymentIntent.status === "requires_action" ||
                paymentIntent.status === "requires_payment_method"
            ) {
                // Handle 3D Secure required
                return super.sendSuccess(
                    res,
                    "Payment requires additional action",
                    { client_secret: paymentIntent.client_secret, status: paymentIntent.status }
                );
            } else {
                this.ingestPaymentFailureAlert({
                    paymentIntent,
                    user,
                    company,
                    amount: total_cost,
                    paymentMethodId: paymentMethod.id,
                    message: paymentIntent.last_payment_error?.message || "Payment failed",
                    paymentType: "trial_plan_upgrade",
                });
                return super.sendError(res, paymentIntent.last_payment_error?.message || "Payment failed");
            }

        } catch (error: any) {
            this.ingestPaymentFailureAlert({
                user,
                company,
                amount: total_cost,
                paymentMethodId: payment_method_id ?? card_id,
                message: error.message || "Payment processing error-E",
                paymentType: "trial_plan_upgrade",
            });
            return super.sendError(res, error.message || "Payment processing error-E");
        }
    }

    private async handleBuyExtraStorageWebhookSuccess(params: {
        paymentIntent: Stripe.PaymentIntent;
        company: any;
        user: any;
        paymentMethodId: string;
        paymentStatus: string;
        today: Date;
        last4: string;
        brand: string;
        amount: number;
    }): Promise<any> {
        const {
            paymentIntent,
            company,
            user,
            paymentMethodId,
            paymentStatus,
            today,
            last4,
            brand,
            amount,
        } = params;

        const requestedExtraStorageSpace = Number(
            paymentIntent.metadata?.requested_extra_storage_space_gb ?? 0,
        );
        const currentExtraStorageSpace = Number(
            paymentIntent.metadata?.current_extra_storage_space_gb ?? company?.extra_storage_space ?? 0,
        );
        const totalExtraStorageSpace = Number(
            paymentIntent.metadata?.total_extra_storage_space_gb ??
            currentExtraStorageSpace + requestedExtraStorageSpace,
        );
        const perGbPrice = Number(paymentIntent.metadata?.per_gb_price ?? 0);
        const unitAmount = Number(paymentIntent.metadata?.amount ?? perGbPrice);
        const totalAmount = Number(paymentIntent.metadata?.totalAmount ?? amount);
        const existingRenewAt = String(company?.extra_storage_renew_at ?? "").trim();
        const nextExtraStorageRenewAt = existingRenewAt && moment(existingRenewAt, "YYYY-MM-DD", true).isValid()
            ? existingRenewAt
            : moment().add(1, "months").startOf("month").format("YYYY-MM-DD");

        if (!Number.isFinite(requestedExtraStorageSpace) || requestedExtraStorageSpace <= 0) {
            throw new Error("Invalid requested_extra_storage_space_gb in payment metadata");
        }

        await Company.update(
            {
                extra_storage_space: totalExtraStorageSpace,
                extra_storage_renew_at: nextExtraStorageRenewAt,
            },
            { where: { uuid: company?.uuid } },
        );

        return {
            bill_no: await CommonHelper.generateUniqueTimeString(),
            user_uuid: user?.uuid ?? null,
            company_uuid: company?.uuid,
            type: "Storage Payment",
            mode: "Credit Card",
            desc: `Extra storage purchase (${requestedExtraStorageSpace}GB)`,
            amount: unitAmount,
            total_amount: totalAmount,
            payment_method_id: paymentMethodId,
            paid_date: today,
            last_four_digit: last4,
            brand: brand,
            status: paymentStatus,
            total_license: 0,
            purchase_detail: {
                requested_extra_storage_space_gb: requestedExtraStorageSpace,
                current_extra_storage_space_gb: currentExtraStorageSpace,
                total_extra_storage_space_gb: totalExtraStorageSpace,
                per_gb_price: perGbPrice,
                extra_storage_renew_at: nextExtraStorageRenewAt,
            },
            ip_address: paymentIntent.metadata?.ip_address,
            user_agent: paymentIntent.metadata?.user_agent,
        };
    }

    private async handleExtraStorageRenewWebhookSuccess(params: {
        paymentIntent: Stripe.PaymentIntent;
        company: any;
        user: any;
        paymentMethodId: string;
        paymentStatus: string;
        today: Date;
        last4: string;
        brand: string;
        amount: number;
    }): Promise<any> {
        const {
            paymentIntent,
            company,
            user,
            paymentMethodId,
            paymentStatus,
            today,
            last4,
            brand,
            amount,
        } = params;

        const storageSpaceGb = Number(
            paymentIntent.metadata?.extra_storage_space_gb ?? company?.extra_storage_space ?? 0,
        );
        const perGbPrice = Number(paymentIntent.metadata?.per_gb_price ?? 0);
        const unitAmount = Number(paymentIntent.metadata?.amount ?? perGbPrice);
        const totalAmount = Number(paymentIntent.metadata?.totalAmount ?? amount);

        const currentRenewAt = String(paymentIntent.metadata?.current_extra_storage_renew_at ?? company?.extra_storage_renew_at ?? "").trim();
        const nextRenewAtFromMetadata = String(paymentIntent.metadata?.next_extra_storage_renew_at ?? "").trim();
        const nextExtraStorageRenewAt = nextRenewAtFromMetadata && moment(nextRenewAtFromMetadata, "YYYY-MM-DD", true).isValid()
            ? nextRenewAtFromMetadata
            : (currentRenewAt && moment(currentRenewAt, "YYYY-MM-DD", true).isValid()
                ? moment(currentRenewAt).add(1, "months").startOf("month").format("YYYY-MM-DD")
                : moment().add(1, "months").startOf("month").format("YYYY-MM-DD"));

        await Company.update(
            { extra_storage_renew_at: nextExtraStorageRenewAt },
            { where: { uuid: company?.uuid } },
        );

        return {
            bill_no: await CommonHelper.generateUniqueTimeString(),
            user_uuid: user?.uuid ?? null,
            company_uuid: company?.uuid,
            type: "Storage Payment",
            mode: "Credit Card",
            desc: `Extra storage renewal (${storageSpaceGb}GB)`,
            amount: unitAmount,
            total_amount: totalAmount,
            payment_method_id: paymentMethodId,
            paid_date: today,
            last_four_digit: last4,
            brand: brand,
            status: paymentStatus,
            total_license: 0,
            purchase_detail: {
                extra_storage_space_gb: storageSpaceGb,
                per_gb_price: perGbPrice,
                current_extra_storage_renew_at: currentRenewAt || null,
                next_extra_storage_renew_at: nextExtraStorageRenewAt,
            },
            ip_address: paymentIntent.metadata?.ip_address,
            user_agent: paymentIntent.metadata?.user_agent,
        };
    }

    public async paymentStatusWebhook(request: any, res: Response): Promise<boolean | object> {
        try {

            // Webhook route receives raw body (Buffer). Parse it first so metadata/customer can be read.
            const rawPayload = request?.rawBody ?? request?.body;
            let parsedPayload: any = {};
            if (Buffer.isBuffer(rawPayload)) {
                try {
                    parsedPayload = JSON.parse(rawPayload.toString("utf8"));
                } catch {
                    parsedPayload = {};
                }
            } else if (typeof rawPayload === "string") {
                try {
                    parsedPayload = JSON.parse(rawPayload);
                } catch {
                    parsedPayload = {};
                }
            } else if (rawPayload && typeof rawPayload === "object") {
                parsedPayload = rawPayload;
            }

            const requestObject = parsedPayload?.data?.object ?? request?.body?.data?.object ?? {};
            const preWebhookContext = await this.resolveStripeWebhookContextFromObject(requestObject);
            let webhookCompanyUuid = String(preWebhookContext?.companyUuid ?? "").trim();

            if (!webhookCompanyUuid) {
                return res.status(422).send("Webhook Error: company_uuid is required for Stripe config.");
            }

            const stripeDetails = await CommonHelper.getStripeDetails(webhookCompanyUuid);
            const stripeSecretKey = String(stripeDetails?.stripe_secret_key ?? "").trim();

            if (!stripeSecretKey) {
                console.error("Stripe webhook configuration missing:", {
                    event_id: parsedPayload?.id,
                    event_type: parsedPayload?.type,
                    company_uuid: webhookCompanyUuid,
                    website_uuid: preWebhookContext?.company?.website_uuid ?? null,
                    customer_id: this.extractStripeReferenceId(requestObject?.customer),
                    payment_intent_id: this.extractStripeReferenceId(requestObject?.payment_intent),
                });

                return res.status(500).send(`Webhook Error: stripe_secret_key is not configured for company ${webhookCompanyUuid}.`);
            }

            const stripe = new Stripe(stripeSecretKey);
            const sig = request.headers['stripe-signature'] as string;
            const webhookSecret = String(stripeDetails?.stripe_webhook_secret ?? "").trim();
            if (!webhookSecret) {
                return res.status(422).send("Webhook Error: stripe_webhook_secret is not configured.");
            }
            const today = new Date(moment().format("YYYY-MM-DD"));
            let event;
            let company: any
            let user: any
            let notification_message: any;
            let customerId: any;

            try {
                // Properly construct the event with raw body
                event = stripe.webhooks.constructEvent(
                    request?.rawBody ?? request?.body,
                    sig,
                    webhookSecret,
                );
                const hasWebhookLock = await this.acquireStripeWebhookLock(event);
                if (!hasWebhookLock) {
                    return res.status(200).send({ received: true, duplicate: true });
                }

                const eventObject: any = event.data.object ?? {};
                const metadata: any = eventObject?.metadata ?? {};

                customerId = this.extractStripeReferenceId(eventObject?.customer);
                notification_message = typeof metadata?.notification_message === "string" && metadata.notification_message.trim()
                    ? metadata.notification_message.trim()
                    : null;

                const verifiedWebhookContext = await this.resolveStripeWebhookContextFromObject(eventObject);
                company = verifiedWebhookContext.company ?? preWebhookContext.company;
                user = verifiedWebhookContext.user ?? preWebhookContext.user;

            } catch (err: any) {
                console.error('Stripe webhook signature verification failed:', err.message);
                return res.status(422).send(`Webhook Error: ${err.message}`);
            }

            const allowCompanyOptionalEvents = [
                "checkout.session.completed",
                "checkout.session.async_payment_succeeded",
                "checkout.session.async_payment_failed",
                "charge.dispute.created",
                "charge.dispute.updated",
                "charge.dispute.closed",
                "charge.dispute.funds_withdrawn",
                "charge.dispute.funds_reinstated",
            ];
            if (company || allowCompanyOptionalEvents.includes(String(event?.type ?? ""))) {

                // Handle different event types
                switch (event.type) {
                    case 'checkout.session.completed':
                    case 'checkout.session.async_payment_succeeded': {
                        const session = event.data.object as Stripe.Checkout.Session;
                        const metadata: any = session?.metadata ?? {};
                        const isAdminPlanPurchase = metadata?.purpose === "admin_plan_purchase" || metadata?.triggered_by === "admin_signup";

                        if (!isAdminPlanPurchase) {
                            break;
                        }

                        let checkoutCompany: any = company;
                        const companyUuid = String(metadata?.company_uuid ?? metadata?.company_id ?? "").trim();
                        if (!checkoutCompany && companyUuid) {
                            checkoutCompany = await Company.findOne({ where: { uuid: companyUuid } });
                        }

                        const userUuid = String(metadata?.user_id ?? metadata?.user_uuid ?? "").trim();
                        let checkoutUser: any = user;
                        if (!checkoutUser && userUuid) {
                            checkoutUser = await User.findOne({ where: { uuid: userUuid } });
                        }
                        user = checkoutUser ?? user;

                        if (!checkoutCompany && checkoutUser?.company_uuid) {
                            checkoutCompany = await Company.findOne({ where: { uuid: checkoutUser.company_uuid } });
                        }

                        if (!checkoutCompany) {
                            break;
                        }
                        company = checkoutCompany;

                        let paymentMethodId: any = null;
                        let amount = Number(session?.amount_total ?? 0) / 100;
                        let chargeToken = String(session?.payment_intent ?? session?.id ?? "").trim();
                        let last4: any = null;
                        let brand: any = null;

                        const sessionPaymentIntentId = typeof session?.payment_intent === "string"
                            ? session?.payment_intent
                            : (session?.payment_intent as any)?.id;

                        if (sessionPaymentIntentId) {
                            const checkoutPaymentIntent = await stripe.paymentIntents.retrieve(sessionPaymentIntentId);
                            paymentMethodId = checkoutPaymentIntent?.payment_method;
                            chargeToken = String(checkoutPaymentIntent?.id ?? chargeToken).trim();
                            amount = Number(checkoutPaymentIntent?.amount ?? amount * 100) / 100;
                            customerId = customerId || checkoutPaymentIntent?.customer;
                        }

                        const existingBilling = await Billing.findOne({
                            where: {
                                charge_token: chargeToken,
                                status: 'Completed',
                            }
                        });

                        if (existingBilling) {
                            const duplicateLicenses = Number(metadata?.licenses ?? checkoutCompany?.licenses ?? 0);
                            await Company.update(
                                {
                                    plan_status: "ACTIVE",
                                    payment_status: 1,
                                    payment_verified: true,
                                    licenses: duplicateLicenses || checkoutCompany?.licenses,
                                    stripe_token: customerId || checkoutCompany?.stripe_token,
                                },
                                { where: { uuid: checkoutCompany.uuid } },
                            );
                            await User.update(
                                { status: "ACTIVE" },
                                {
                                    where: checkoutUser?.uuid
                                        ? { uuid: checkoutUser.uuid }
                                        : { company_uuid: checkoutCompany.uuid },
                                },
                            );
                            notification_message = null;
                            break;
                        }

                        if (paymentMethodId) {
                            const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(String(paymentMethodId));
                            last4 = paymentMethodDetail?.card?.last4 ?? null;
                            brand = paymentMethodDetail?.card?.brand ?? null;

                            const savedPaymentMethodCustomerId = this.extractStripeReferenceId(paymentMethodDetail?.customer);
                            const isSavedForFutureUse =
                                savedPaymentMethodCustomerId === String(customerId ?? "").trim() &&
                                paymentMethodDetail?.allow_redisplay === "always";

                            if (isSavedForFutureUse && checkoutCompany?.uuid) {
                                const cardId = await CommonHelper.encrypt(paymentMethodDetail?.id);
                                const expMonth = await CommonHelper.encrypt(paymentMethodDetail?.card?.exp_month);
                                const expYear = await CommonHelper.encrypt(paymentMethodDetail?.card?.exp_year);
                                let existingCard = await Card.findOne({
                                    where: {
                                        card_id: cardId,
                                        company_uuid: checkoutCompany.uuid,
                                    },
                                });

                                if (!existingCard) {
                                    existingCard = await Card.create({
                                        card_id: cardId,
                                        user_uuid: checkoutUser?.uuid,
                                        company_uuid: checkoutCompany?.uuid,
                                        last4: last4,
                                        exp_month: expMonth,
                                        exp_year: expYear,
                                        brand: brand,
                                        is_primary: 0,
                                        payment_method_id: paymentMethodId,
                                    });
                                } else {
                                    await existingCard.update({
                                        user_uuid: existingCard.user_uuid || checkoutUser?.uuid,
                                        last4: last4,
                                        exp_month: expMonth,
                                        exp_year: expYear,
                                        brand: brand,
                                        payment_method_id: paymentMethodId,
                                    });
                                }

                                if (customerId) {
                                    await stripe.customers.update(String(customerId), {
                                        invoice_settings: {
                                            default_payment_method: String(paymentMethodId),
                                        },
                                    });
                                }

                                await Card.update(
                                    {
                                        is_primary: 0,
                                    },
                                    {
                                        where: {
                                            company_uuid: checkoutCompany.uuid,
                                        },
                                    },
                                );

                                await Card.update(
                                    {
                                        is_primary: 1,
                                    },
                                    {
                                        where: {
                                            card_id: cardId,
                                            company_uuid: checkoutCompany.uuid,
                                        },
                                    },
                                );
                            }
                        }

                        const licenses = Number(metadata?.licenses ?? 0);
                        const planDuration = Number(metadata?.plan_duration ?? checkoutCompany?.plan_duration ?? 1);
                        const planStartDate: any = formatDate();
                        const planExpirationDate: any = addDays(
                            planStartDate,
                            planDuration === 12 ? 360 : planDuration * 30,
                        );

                        await Company.update(
                            {
                                plan_start_date: planStartDate,
                                plan_expiration_date: planExpirationDate,
                                plan_status: 'ACTIVE',
                                payment_status: 1,
                                payment_verified: true,
                                licenses: licenses || checkoutCompany?.licenses,
                                stripe_token: customerId || checkoutCompany?.stripe_token,
                            },
                            { where: { uuid: checkoutCompany.uuid } }
                        );
                        await User.update(
                            { status: 'ACTIVE' },
                            {
                                where: checkoutUser?.uuid
                                    ? { uuid: checkoutUser.uuid }
                                    : { company_uuid: checkoutCompany.uuid },
                            }
                        );

                        if (licenses > 0) {
                            await CompanyLicense.create({
                                user_uuid: checkoutUser?.uuid,
                                company_uuid: checkoutCompany.uuid,
                            });

                            const remainingLicenses = licenses - 1;
                            if (remainingLicenses > 0) {
                                const licenseRecords = Array.from({ length: remainingLicenses }).map(() => ({
                                    company_uuid: checkoutCompany.uuid,
                                }));
                                await CompanyLicense.bulkCreate(licenseRecords);
                            }
                        }

                        const getPlan = await Plan.findOne({
                            where: {
                                uuid: String(metadata?.plan_uuid ?? checkoutCompany?.plan_uuid ?? "").trim(),
                            }
                        });

                        await Billing.create({
                            bill_no: await CommonHelper.generateUniqueTimeString(),
                            user_uuid: checkoutUser?.uuid ?? null,
                            company_uuid: checkoutCompany.uuid,
                            plan_uuid: getPlan?.uuid ?? metadata?.plan_uuid ?? checkoutCompany?.plan_uuid,
                            type: 'Plan Payment',
                            mode: 'Credit Card',
                            desc: `Plan purchased`,
                            amount: Number(metadata?.plan_original_price ?? metadata?.actual_cost ?? amount),
                            total_amount: Number(metadata?.totalAmount ?? amount),
                            payment_method_id: paymentMethodId,
                            paid_date: today,
                            last_four_digit: last4,
                            brand: brand,
                            status: 'Completed',
                            total_license: licenses,
                            purchase_detail: this.parseJsonMetadata(metadata?.plan_cost_obj, {}),
                            ip_address: metadata?.ip_address ?? "0",
                            user_agent: metadata?.user_agent ?? "Unknown",
                            tax_calculation_id: metadata?.tax_calculation_id ?? null,
                            tax_amount: Number(metadata?.tax_amount ?? 0),
                            tax_percentage: Number(metadata?.tax_percentage ?? 0),
                            tax_detail: this.parseJsonMetadata(metadata?.tax_detail, null),
                            charge_token: chargeToken,
                            response_text: "Success",
                        });

                        break;
                    }

                    case 'checkout.session.async_payment_failed': {
                        const session = event.data.object as Stripe.Checkout.Session;
                        const metadata: any = session?.metadata ?? {};
                        const isAdminPlanPurchase = metadata?.purpose === "admin_plan_purchase" || metadata?.triggered_by === "admin_signup";

                        if (!isAdminPlanPurchase) {
                            break;
                        }

                        let checkoutCompany: any = company;
                        const companyUuid = String(metadata?.company_uuid ?? metadata?.company_id ?? "").trim();
                        if (!checkoutCompany && companyUuid) {
                            checkoutCompany = await Company.findOne({ where: { uuid: companyUuid } });
                        }

                        const userUuid = String(metadata?.user_id ?? metadata?.user_uuid ?? "").trim();
                        let checkoutUser: any = user;
                        if (!checkoutUser && userUuid) {
                            checkoutUser = await User.findOne({ where: { uuid: userUuid } });
                        }
                        user = checkoutUser ?? user;

                        if (!checkoutCompany && checkoutUser?.company_uuid) {
                            checkoutCompany = await Company.findOne({ where: { uuid: checkoutUser.company_uuid } });
                        }

                        if (!checkoutCompany) {
                            break;
                        }

                        notification_message = null;

                        let paymentMethodId: any = null;
                        let amount = Number(session?.amount_total ?? 0) / 100;
                        let chargeToken = String(session?.payment_intent ?? session?.id ?? "").trim();
                        let last4: any = null;
                        let brand: any = null;

                        const sessionPaymentIntentId = typeof session?.payment_intent === "string"
                            ? session?.payment_intent
                            : (session?.payment_intent as any)?.id;

                        if (sessionPaymentIntentId) {
                            const checkoutPaymentIntent = await stripe.paymentIntents.retrieve(sessionPaymentIntentId);
                            paymentMethodId = checkoutPaymentIntent?.payment_method;
                            chargeToken = String(checkoutPaymentIntent?.id ?? chargeToken).trim();
                            amount = Number(checkoutPaymentIntent?.amount ?? amount * 100) / 100;
                        }

                        const existingFailureBilling = await Billing.findOne({
                            where: {
                                charge_token: chargeToken,
                                status: 'Failed',
                            }
                        });

                        if (existingFailureBilling) {
                            break;
                        }

                        if (paymentMethodId) {
                            const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(String(paymentMethodId));
                            last4 = paymentMethodDetail?.card?.last4 ?? null;
                            brand = paymentMethodDetail?.card?.brand ?? null;
                        }

                        await Billing.create({
                            bill_no: await CommonHelper.generateUniqueTimeString(),
                            user_uuid: checkoutUser?.uuid ?? null,
                            company_uuid: checkoutCompany.uuid,
                            plan_uuid: metadata?.plan_uuid ?? checkoutCompany?.plan_uuid,
                            type: 'Plan Payment',
                            mode: 'Credit Card',
                            desc: `Plan purchase failed`,
                            amount: Number(metadata?.plan_original_price ?? metadata?.actual_cost ?? amount),
                            total_amount: Number(metadata?.totalAmount ?? amount),
                            payment_method_id: paymentMethodId,
                            paid_date: today,
                            last_four_digit: last4,
                            brand: brand,
                            status: 'Failed',
                            total_license: Number(metadata?.licenses ?? 0),
                            purchase_detail: this.parseJsonMetadata(metadata?.plan_cost_obj, {}),
                            ip_address: metadata?.ip_address ?? "0",
                            user_agent: metadata?.user_agent ?? "Unknown",
                            tax_calculation_id: metadata?.tax_calculation_id ?? null,
                            tax_amount: Number(metadata?.tax_amount ?? 0),
                            tax_percentage: Number(metadata?.tax_percentage ?? 0),
                            tax_detail: this.parseJsonMetadata(metadata?.tax_detail, null),
                            charge_token: chargeToken,
                            response_text: String(session?.payment_status ?? "failed"),
                        });

                        break;
                    }

                    case 'payment_intent.amount_capturable_updated': {
                        const paymentIntent = event.data.object as Stripe.PaymentIntent;

                        if (paymentIntent.metadata?.triggered_by !== 'did_purchase') {
                            break;
                        }
                        notification_message = null;

                        try {
                            await this.processManualCaptureDidPurchase(
                                paymentIntent,
                                company,
                                user,
                            );
                        } catch (error: any) {
                            console.error(
                                `payment_intent.amount_capturable_updated failed for ${paymentIntent.id}:`,
                                error?.message,
                            );
                            notification_message = null;
                        }
                        break;
                    }

                    case 'payment_intent.payment_failed': {
                        const paymentIntent = event.data.object;
                        const customerId: any = paymentIntent.customer;
                        const paymentMethodId: any = this.extractStripeReferenceId(paymentIntent.payment_method) || this.extractStripeReferenceId(paymentIntent.last_payment_error?.payment_method);
                        const amount = paymentIntent.amount / 100;
                        const user_uuid = (paymentIntent.metadata?.user_id || paymentIntent.metadata?.user_uuid);
                        const paymentStatus = 'Failed';

                        let last4: string | null = null;
                        let brand: string | null = null;
                        if (paymentMethodId) {
                            try {
                                const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(paymentMethodId);
                                last4 = paymentMethodDetail?.card?.last4 ?? null;
                                brand = paymentMethodDetail?.card?.brand ?? null;
                            } catch (error: any) {
                                console.error(
                                    `Unable to retrieve payment method for failed payment_intent ${String(paymentIntent?.id ?? "").trim()}:`,
                                    error?.message,
                                );
                            }
                        }

                        const company: any = await Company.findOne({
                            where: { stripe_token: customerId }
                        });

                        const user: any = await User.findOne({
                            where: { uuid: user_uuid }
                        });

                        const failureMessage =
                            paymentIntent.last_payment_error?.message ||
                            `Payment failed with status: ${paymentIntent.status}`;

                        this.ingestPaymentFailureAlert({
                            paymentIntent,
                            user,
                            company,
                            amount,
                            paymentMethodId,
                            message: failureMessage,
                            extraPayload: {
                                last_four_digit: last4,
                                brand,
                            },
                        });

                        if (paymentIntent.metadata?.purpose === "auto_recharge") {
                            this.ingestAutoRechargeFailureAlert({
                                paymentIntent,
                                user,
                                company,
                                amount,
                                message: failureMessage,
                            });
                        }

                        const validTriggers = ['signup', 'admin_signup', 'add_fund', 'plan_upgrade', 'add_member', 'trial_plan_upgrade', 'did_purchase', 'plan_renew', 'did_renew'];
                        const validPurposes = ['auto_recharge', 'buy_extra_storage', 'renew_extra_storage'];
                        if (validTriggers.includes(paymentIntent.metadata?.triggered_by) || validPurposes.includes(paymentIntent.metadata?.purpose)) {
                            let billingPayload: any = {};
                            if (['signup', 'admin_signup'].includes(paymentIntent.metadata?.triggered_by)) {

                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Plan purchase`,
                                    amount: paymentIntent.metadata?.actual_cost,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.licenses,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                };

                            } else if (paymentIntent.metadata?.triggered_by === 'add_fund') {

                                notification_message = null;
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Account Refill',
                                    mode: 'Credit Card',
                                    desc: `Fund top-up`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }

                                // notification_message = paymentIntent.metadata?.notification_message;

                            } else if (paymentIntent.metadata?.purpose === 'auto_recharge') {

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Account Refill',
                                    mode: 'Credit Card',
                                    desc: `auto recharge amount $${amount}`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }
                            } else if (paymentIntent.metadata?.purpose === 'buy_extra_storage') {
                                const requestedExtraStorageSpace = Number(paymentIntent.metadata?.requested_extra_storage_space_gb ?? 0);
                                const currentExtraStorageSpace = Number(
                                    paymentIntent.metadata?.current_extra_storage_space_gb ?? company?.extra_storage_space ?? 0,
                                );
                                const totalExtraStorageSpace = Number(
                                    paymentIntent.metadata?.total_extra_storage_space_gb ??
                                    currentExtraStorageSpace + requestedExtraStorageSpace,
                                );
                                const perGbPrice = Number(paymentIntent.metadata?.per_gb_price ?? 0);
                                const unitAmount = Number(paymentIntent.metadata?.amount ?? perGbPrice);
                                const totalAmount = Number(paymentIntent.metadata?.totalAmount ?? amount);

                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid ?? null,
                                    company_uuid: company?.uuid,
                                    type: 'Storage Payment',
                                    mode: 'Credit Card',
                                    desc: `Extra storage purchase failed (${requestedExtraStorageSpace}GB)`,
                                    amount: unitAmount,
                                    total_amount: totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    purchase_detail: {
                                        requested_extra_storage_space_gb: requestedExtraStorageSpace,
                                        current_extra_storage_space_gb: currentExtraStorageSpace,
                                        total_extra_storage_space_gb: totalExtraStorageSpace,
                                        per_gb_price: perGbPrice,
                                    },
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                };

                            } else if (paymentIntent.metadata?.purpose === 'renew_extra_storage') {
                                const storageSpaceGb = Number(
                                    paymentIntent.metadata?.extra_storage_space_gb ?? company?.extra_storage_space ?? 0,
                                );
                                const perGbPrice = Number(paymentIntent.metadata?.per_gb_price ?? 0);
                                const unitAmount = Number(paymentIntent.metadata?.amount ?? perGbPrice);
                                const totalAmount = Number(paymentIntent.metadata?.totalAmount ?? amount);

                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid ?? null,
                                    company_uuid: company?.uuid,
                                    type: 'Storage Payment',
                                    mode: 'Credit Card',
                                    desc: `Extra storage renewal failed (${storageSpaceGb}GB)`,
                                    amount: unitAmount,
                                    total_amount: totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    purchase_detail: {
                                        extra_storage_space_gb: storageSpaceGb,
                                        per_gb_price: perGbPrice,
                                        current_extra_storage_renew_at: paymentIntent.metadata?.current_extra_storage_renew_at ?? null,
                                        next_extra_storage_renew_at: paymentIntent.metadata?.next_extra_storage_renew_at ?? null,
                                    },
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                };

                            } else if (paymentIntent.metadata?.triggered_by === 'plan_upgrade') {
                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Upgrade plan`,
                                    amount: paymentIntent.metadata?.actual_cost,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.licenses,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }

                            } else if (paymentIntent.metadata?.triggered_by === 'add_member') {
                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'Add Member',
                                    mode: 'Credit Card',
                                    desc: `Added Member`,
                                    amount: paymentIntent.metadata?.actual_amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.total_license,
                                    purchase_plan_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'trial_plan_upgrade') {

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Trial Plan Upgrade`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 1,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    purchase_plan_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'did_purchase') {
                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Account Refill',
                                    mode: 'Credit Card',
                                    desc: `DID Purchase`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }
                            }
                            else if (paymentIntent.metadata?.triggered_by === 'plan_renew') {

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user_uuid, //user?.uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Plan renewal`,
                                    amount: paymentIntent.metadata?.planActualAmount,
                                    total_amount: paymentIntent.metadata?.totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.licenses,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }

                            }
                            else if (paymentIntent.metadata?.triggered_by === 'did_renew') {

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user_uuid, //user?.uuid,
                                    did_uuid: paymentIntent.metadata?.did_uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'DID Renew',
                                    mode: 'Credit Card',
                                    desc: `DID renewal`,
                                    amount: paymentIntent.metadata?.planActualAmount,
                                    total_amount: paymentIntent.metadata?.totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: 'Failed',
                                    total_license: paymentIntent.metadata?.licenses,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }

                            }
                            await Billing.create(billingPayload);
                        }
                        break;
                    }

                    case 'payment_intent.succeeded': {
                        const paymentIntent = event.data.object;
                        if (paymentIntent.metadata?.triggered_by === 'did_purchase') {
                            notification_message = null;
                        }
                        const customerId: any = paymentIntent.customer;
                        const paymentMethodId: any = paymentIntent.payment_method;
                        const amount = paymentIntent.amount / 100;
                        const user_uuid = (paymentIntent.metadata?.user_id || paymentIntent.metadata?.user_uuid);
                        const paymentStatus = 'Completed';
                        const existingBilling = await Billing.findOne({
                            where: {
                                charge_token: paymentIntent.id,
                                status: paymentStatus,
                            }
                        });

                        if (existingBilling) {
                            notification_message = null;
                            break;
                        }

                        const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(paymentMethodId);

                        const last4 = paymentMethodDetail.card.last4;
                        const brand = paymentMethodDetail.card.brand;

                        const company: any = await Company.findOne({
                            where: { stripe_token: customerId }
                        });
                        let user: any
                        if (user_uuid) {
                            user = await User.findOne({
                                where: { uuid: user_uuid }
                            });
                        }


                        const validTriggers = ['signup', 'admin_signup', 'add_fund', 'plan_upgrade', 'add_member', 'trial_plan_upgrade', 'did_purchase', 'buy_license', 'plan_renew', 'did_renew', 'buy_addon', 'addon_renew'];
                        const validPurposes = ['auto_recharge', 'buy_extra_storage', 'renew_extra_storage'];
                        if (validTriggers.includes(paymentIntent.metadata?.triggered_by) || validPurposes.includes(paymentIntent.metadata?.purpose)) {
                            let billingPayload: any = {};
                            let skipDefaultBillingCreate = false;
                            let addFundNotificationContext: {
                                user: any;
                                charge_amount: number;
                                mode: string;
                                totalAmount: number;
                                previousAmount: number;
                            } | null = null;

                            if (['signup', 'admin_signup'].includes(paymentIntent.metadata?.triggered_by)) {
                                let plan_start_date: any = formatDate();
                                let plan_expiration_date: any = addDays(plan_start_date, company?.plan_duration === 12 ? 360 : company?.plan_duration * 30);

                                await Company.update(
                                    {
                                        plan_start_date,
                                        plan_expiration_date,
                                        plan_status: 'ACTIVE',
                                        payment_status: 1,
                                        payment_verified: true,
                                        licenses: Number(paymentIntent.metadata?.licenses)
                                    },
                                    { where: { uuid: company.uuid } }
                                );

                                await CompanyLicense.create({
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                });

                                let remaining_licenses: number = Number(Number(paymentIntent.metadata?.licenses) - 1);
                                if (remaining_licenses > 0) {
                                    const licenseRecords = Array.from({ length: remaining_licenses }).map(() => ({
                                        company_uuid: company.uuid,
                                    }));

                                    await CompanyLicense.bulkCreate(licenseRecords);
                                }

                                const savedPaymentMethodCustomerId = this.extractStripeReferenceId(paymentMethodDetail?.customer);
                                const isSavedForFutureUse =
                                    savedPaymentMethodCustomerId === String(customerId ?? "").trim() &&
                                    paymentMethodDetail?.allow_redisplay === "always";
                                const getPlan = await Plan.findOne({ where: { uuid: paymentIntent.metadata?.plan_uuid } });

                                if (isSavedForFutureUse && company?.uuid) {
                                    const cardId = await CommonHelper.encrypt(paymentMethodDetail?.id);
                                    const expMonth = await CommonHelper.encrypt(paymentMethodDetail?.card?.exp_month);
                                    const expYear = await CommonHelper.encrypt(paymentMethodDetail?.card?.exp_year);

                                    let card = await Card.findOne({
                                        where: {
                                            card_id: cardId,
                                            company_uuid: company.uuid,
                                        },
                                    });

                                    if (!card) {
                                        card = await Card.create({
                                            card_id: cardId,
                                            user_uuid: user?.uuid,
                                            company_uuid: company?.uuid,
                                            last4: last4,
                                            exp_month: expMonth,
                                            exp_year: expYear,
                                            brand: brand,
                                            is_primary: 0,
                                            payment_method_id: paymentMethodId,
                                        });
                                    } else {
                                        await card.update({
                                            user_uuid: card.user_uuid || user?.uuid,
                                            last4: last4,
                                            exp_month: expMonth,
                                            exp_year: expYear,
                                            brand: brand,
                                            payment_method_id: paymentMethodId,
                                        });
                                    }

                                    await stripe.customers.update(String(customerId), {
                                        invoice_settings: {
                                            default_payment_method: String(paymentMethodId),
                                        },
                                    });

                                    await Card.update(
                                        {
                                            is_primary: 0,
                                        },
                                        {
                                            where: {
                                                company_uuid: company.uuid,
                                            },
                                        },
                                    );

                                    await Card.update(
                                        {
                                            is_primary: 1,
                                        },
                                        {
                                            where: {
                                                card_id: cardId,
                                                company_uuid: company.uuid,
                                            },
                                        },
                                    );
                                }
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    plan_uuid: getPlan?.uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Plan purchased`,
                                    amount: paymentIntent.metadata?.plan_original_price,
                                    total_amount: paymentIntent.metadata?.totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.licenses,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail),
                                    response_text: "Success",
                                };
                            } else if (paymentIntent.metadata?.triggered_by === 'add_fund') {
                                notification_message = `$${amount} has been added to your wallet successfully.`;
                                const updatedWalletAmount = Number(paymentIntent.metadata?.amount) || 0;
                                const previousWalletAmount = updatedWalletAmount - Number(amount);
                                const billingMode = 'Credit Card';

                                company.amount = updatedWalletAmount
                                await company.save();
                                await this.resetLowBalanceEmailFlag(user?.uuid);

                                try {
                                    const companyDomain = company?.db_name
                                        ? company.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".")
                                        : "";
                                    const payload = {
                                        socketId: companyDomain,
                                        emitter: "wallet-updated",
                                        data: {
                                            amount: company?.amount
                                        }
                                    };

                                    void SocketApiService.callSocketApi(
                                        "user/wallet-updated",
                                        "POST",
                                        payload,
                                    ).catch((error: any) => {
                                        console.error(
                                            "Failed to send wallet-updated socket event:",
                                            error?.message,
                                        );
                                    });
                                } catch (error: any) {
                                    console.error("🚀 ~ PaymentController ~ paymentStatusWebhook ~ Socket ~ wallet-updated:", error);
                                }

                                addFundNotificationContext = {
                                    user,
                                    charge_amount: amount,
                                    mode: billingMode,
                                    totalAmount: updatedWalletAmount,
                                    previousAmount: previousWalletAmount,
                                };

                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Account Refill',
                                    mode: billingMode,
                                    desc: `Fund top-up`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }
                            } else if (paymentIntent.metadata?.purpose === 'auto_recharge') {
                                // Optionally update company's wallet amount
                                const totalAmount = (Number(company.amount) + Number(amount));
                                await company.update({ amount: totalAmount });
                                await this.resetLowBalanceEmailFlag(user?.uuid);

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Account Refill',
                                    mode: 'Credit Card',
                                    desc: `Auto recharge amount $${amount}`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }
                            } else if (paymentIntent.metadata?.purpose === 'buy_extra_storage') {
                                billingPayload = await this.handleBuyExtraStorageWebhookSuccess({
                                    paymentIntent,
                                    company,
                                    user,
                                    paymentMethodId,
                                    paymentStatus,
                                    today,
                                    last4,
                                    brand,
                                    amount,
                                });
                            } else if (paymentIntent.metadata?.purpose === 'renew_extra_storage') {
                                billingPayload = await this.handleExtraStorageRenewWebhookSuccess({
                                    paymentIntent,
                                    company,
                                    user,
                                    paymentMethodId,
                                    paymentStatus,
                                    today,
                                    last4,
                                    brand,
                                    amount,
                                });
                            } else if (paymentIntent.metadata?.triggered_by === 'plan_renew') {
                                const plan_expiration_date = super.calculateExpirationDate(Number(paymentIntent?.metadata?.plan_duration));
                                const getUpcomingPlan = await Plan.findOne({ where: { uuid: paymentIntent.metadata?.plan_uuid } });


                                await Company.update({
                                    plan_uuid: paymentIntent.metadata?.plan_uuid,
                                    plan_duration: Number(paymentIntent.metadata?.plan_duration),
                                    plan_start_date: new Date().toISOString().split("T")[0],
                                    plan_expiration_date,
                                    plan_status: "ACTIVE",
                                    licenses: Number(paymentIntent.metadata?.licenses),
                                    is_trial: "N",
                                    stripe_token: customerId,
                                    call_duration: getUpcomingPlan?.free_calls,
                                    ...CommonHelper.getPlanAiFreeMinutes(
                                        getUpcomingPlan,
                                        Number(paymentIntent.metadata?.plan_duration),
                                    ),
                                    allow_country: getUpcomingPlan?.call_countries,
                                    allow_sms_countries: getUpcomingPlan?.sms_countries,
                                    allow_fax_countries: getUpcomingPlan?.fax_countries,
                                    allow_did_countries: getUpcomingPlan?.did_countries,
                                    credits: getUpcomingPlan?.credits,
                                    plan_features: getUpcomingPlan?.features,
                                    purchase_plan_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    payment_status: 1
                                },
                                    {
                                        where: { uuid: paymentIntent.metadata?.company_uuid }
                                    });

                                await User.update(
                                    {
                                        status: 'ACTIVE',
                                    },
                                    {
                                        where: {
                                            company_uuid: paymentIntent.metadata?.company_uuid
                                        }
                                    }
                                );

                                await RequestPlan.destroy({ where: { company_uuid: paymentIntent.metadata?.company_uuid } });

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user_uuid, //user?.uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Plan renewal`,
                                    amount: paymentIntent.metadata?.planActualAmount,
                                    total_amount: paymentIntent.metadata?.totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.licenses,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'plan_upgrade') {

                                const plan_expiration_date = super.calculateExpirationDate(Number(paymentIntent?.metadata?.plan_duration));

                                const getUpcomingPlan = await Plan.findOne({ where: { uuid: paymentIntent.metadata?.plan_uuid } });

                                await Company.update({
                                    plan_uuid: paymentIntent.metadata?.plan_uuid,
                                    plan_duration: Number(paymentIntent.metadata?.plan_duration),
                                    plan_start_date: new Date().toISOString().split("T")[0],
                                    plan_expiration_date,
                                    plan_status: "ACTIVE",
                                    licenses: Number(paymentIntent.metadata?.licenses),
                                    is_trial: "N",
                                    stripe_token: customerId,
                                    call_duration: getUpcomingPlan?.free_calls,
                                    allow_country: getUpcomingPlan?.call_countries,
                                    allow_sms_countries: getUpcomingPlan?.sms_countries,
                                    allow_fax_countries: getUpcomingPlan?.fax_countries,
                                    allow_did_countries: getUpcomingPlan?.did_countries,
                                    credits: getUpcomingPlan?.credits,
                                    plan_features: getUpcomingPlan?.features,
                                    purchase_plan_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    payment_status: 1,
                                },
                                    {
                                        where: { uuid: paymentIntent.metadata?.company_uuid }
                                    });

                                await User.update(
                                    {
                                        status: 'ACTIVE',
                                        custom_role_uuid: null
                                    },
                                    {
                                        where: {
                                            company_uuid: paymentIntent.metadata?.company_uuid
                                        }
                                    }
                                );

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: null,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Plan Upgrade`,
                                    amount: paymentIntent.metadata?.actual_cost,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: paymentIntent.metadata?.licenses,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }

                                // Removed revoked licenses

                                await CompanyLicense.destroy({
                                    where: {
                                        company_uuid: paymentIntent.metadata?.company_uuid,
                                        is_license_revoked: 1
                                    }
                                });

                            } else if (paymentIntent.metadata?.triggered_by === 'add_member') {
                                notification_message = null;
                                const addMemberPurchaseDetail = this.parseJsonMetadata(
                                    paymentIntent.metadata?.plan_cost_obj,
                                    {},
                                );
                                const addMemberLicenseUuids = parseMetadataList(
                                    paymentIntent.metadata ?? {},
                                    "dispute_company_license_uuids",
                                );
                                const normalizedAddMemberPurchaseDetail =
                                    addMemberPurchaseDetail &&
                                        typeof addMemberPurchaseDetail === "object" &&
                                        !Array.isArray(addMemberPurchaseDetail)
                                        ? { ...addMemberPurchaseDetail }
                                        : { plan_cost_obj: addMemberPurchaseDetail };

                                if (addMemberLicenseUuids.length > 0) {
                                    normalizedAddMemberPurchaseDetail.company_license_uuids = addMemberLicenseUuids;
                                }

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'Add Member',
                                    mode: 'Credit Card',
                                    desc: `Added Member`,
                                    amount: paymentIntent.metadata?.actual_amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    total_license: paymentIntent.metadata?.total_license,
                                    purchase_detail: normalizedAddMemberPurchaseDetail,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'trial_plan_upgrade') {

                                const plan_expiration_date = super.calculateExpirationDate(Number(paymentIntent?.metadata?.plan_duration));
                                const getPlan = await Plan.findOne({ where: { uuid: paymentIntent.metadata?.plan_uuid } });
                                await Company.update({
                                    plan_uuid: paymentIntent.metadata?.plan_uuid,
                                    plan_duration: Number(paymentIntent.metadata?.plan_duration),
                                    plan_start_date: new Date().toISOString().split("T")[0],
                                    plan_expiration_date,
                                    plan_status: "ACTIVE",
                                    licenses: Number(paymentIntent.metadata?.licenses),
                                    is_trial: "N",
                                    stripe_token: customerId,
                                    call_duration: getPlan?.free_calls,
                                    allow_country: getPlan?.call_countries,
                                    allow_sms_countries: getPlan?.sms_countries,
                                    allow_fax_countries: getPlan?.fax_countries,
                                    allow_did_countries: getPlan?.did_countries,
                                    credits: getPlan?.credits,
                                    plan_features: getPlan?.features,
                                    payment_status: 1,
                                    purchase_plan_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                },
                                    {
                                        where: { uuid: company?.uuid }
                                    });

                                await User.update(
                                    {
                                        status: 'ACTIVE',
                                        custom_role_uuid: null
                                    },
                                    {
                                        where: {
                                            uuid: user_uuid
                                        }
                                    }
                                );

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'Plan Payment',
                                    mode: 'Credit Card',
                                    desc: `Trial Plan Upgrade`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 1,
                                    purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                    tax_amount: paymentIntent.metadata?.tax_amount,
                                    tax_percentage: paymentIntent.metadata?.tax_percentage,
                                    tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail)
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'did_purchase') {
                                let didObj = [];
                                const disputeDidUuids = parseMetadataList(
                                    paymentIntent.metadata ?? {},
                                    "dispute_did_uuids",
                                );
                                // let findValue = await findDID(paymentIntent.metadata?.did_ids);

                                const didPurchaseDetail: any = {
                                    // did_number: findValue?.number,
                                    cost: paymentIntent.metadata?.cost,
                                    remaining_days: paymentIntent.metadata?.remaining_days,
                                    original_price: paymentIntent.metadata?.original_price,
                                };

                                if (paymentIntent.metadata?.is_fax_enabled === "true") {
                                    didPurchaseDetail.did_number = paymentIntent.metadata?.did_ids;
                                    didPurchaseDetail.provider = paymentIntent.metadata?.did_provider;
                                    didPurchaseDetail.package_uuid = paymentIntent.metadata?.did_package_uuid;
                                    didPurchaseDetail.monthly_cost = paymentIntent.metadata?.did_monthly_cost;
                                    didPurchaseDetail.setup_cost = paymentIntent.metadata?.did_setup_cost;
                                    didPurchaseDetail.is_fax_enabled = true;
                                }

                                if (disputeDidUuids.length > 0) {
                                    didPurchaseDetail.did_uuids = disputeDidUuids;
                                }

                                didObj.push(didPurchaseDetail);

                                // Billing payload  
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user?.uuid,
                                    company_uuid: company.uuid,
                                    type: 'DID Purchase',
                                    mode: 'Credit Card',
                                    desc: `DID Purchase`,
                                    amount: amount,
                                    total_amount: amount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    total_license: 0,
                                    purchase_detail: didObj,
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent,
                                    // purchase_detail: JSON.stringify(didObj)
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'buy_license') {
                                const tx = await sequelize.transaction();
                                try {
                                    await Company.findOne({
                                        where: { uuid: company.uuid },
                                        transaction: tx,
                                        lock: tx.LOCK.UPDATE,
                                    });

                                    const billingAlreadyProcessed = await Billing.findOne({
                                        where: {
                                            charge_token: paymentIntent.id,
                                            status: paymentStatus,
                                        },
                                        transaction: tx,
                                        lock: tx.LOCK.UPDATE,
                                    });

                                    if (billingAlreadyProcessed) {
                                        notification_message = null;
                                        skipDefaultBillingCreate = true;
                                        await tx.rollback();
                                    } else {
                                        let licenses = Number(paymentIntent.metadata?.licenses) || 0;
                                        let createdLicenseUuids: string[] = [];
                                        if (licenses > 0) {
                                            const licenseRecords = Array.from({ length: licenses }).map(() => ({
                                                company_uuid: company.uuid,
                                            }));

                                            const createdLicenseRecords: any[] = await CompanyLicense.bulkCreate(
                                                licenseRecords,
                                                { transaction: tx },
                                            );
                                            createdLicenseUuids = createdLicenseRecords
                                                .map((license) => String(license?.uuid ?? "").trim())
                                                .filter(Boolean);
                                            await Company.update(
                                                { licenses: Sequelize.literal(`licenses + ${licenses}`) },
                                                { where: { uuid: company.uuid }, transaction: tx },
                                            );
                                        }

                                        const buyLicensePurchaseDetail = this.parseJsonMetadata(
                                            paymentIntent.metadata?.plan_cost_obj,
                                            {},
                                        );
                                        const normalizedBuyLicensePurchaseDetail =
                                            buyLicensePurchaseDetail &&
                                                typeof buyLicensePurchaseDetail === "object" &&
                                                !Array.isArray(buyLicensePurchaseDetail)
                                                ? { ...buyLicensePurchaseDetail }
                                                : { plan_cost_obj: buyLicensePurchaseDetail };

                                        if (createdLicenseUuids.length > 0) {
                                            normalizedBuyLicensePurchaseDetail.license_uuids = createdLicenseUuids;
                                        }

                                        // Billing payload
                                        billingPayload = {
                                            bill_no: await CommonHelper.generateUniqueTimeString(),
                                            user_uuid: user?.uuid,
                                            company_uuid: company.uuid,
                                            type: 'License Purchase',
                                            mode: 'Credit Card',
                                            desc: `license purchase`,
                                            amount: paymentIntent.metadata?.actual_cost,
                                            total_amount: amount,
                                            payment_method_id: paymentMethodId,
                                            paid_date: today,
                                            last_four_digit: last4,
                                            brand: brand,
                                            status: paymentStatus,
                                            total_license: licenses,
                                            purchase_detail: normalizedBuyLicensePurchaseDetail,
                                            ip_address: paymentIntent.metadata?.ip_address,
                                            user_agent: paymentIntent.metadata?.user_agent,
                                            tax_calculation_id: paymentIntent.metadata?.tax_calculation_id,
                                            tax_amount: paymentIntent.metadata?.tax_amount,
                                            tax_percentage: paymentIntent.metadata?.tax_percentage,
                                            tax_detail: JSON.parse(paymentIntent.metadata?.tax_detail),
                                            charge_token: paymentIntent.id,
                                        };

                                        await Billing.create(billingPayload, { transaction: tx });
                                        skipDefaultBillingCreate = true;
                                        await tx.commit();
                                    }
                                } catch (error) {
                                    await tx.rollback().catch(() => null);
                                    throw error;
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'addon_renew') {
                                /* Add-on renewal (helpers/AddonRenewal, from the plan renewal
                                   cron). One ledger row, and the entitlement switches put back -
                                   the plan renewal has just reset companies.plan_features. */
                                const tx = await sequelize.transaction();
                                try {
                                    const lockedCompany: any = await Company.findOne({ where: { uuid: company.uuid }, transaction: tx, lock: tx.LOCK.UPDATE });
                                    const billingAlreadyProcessed = await Billing.findOne({
                                        where: { charge_token: paymentIntent.id, status: paymentStatus },
                                        transaction: tx,
                                        lock: tx.LOCK.UPDATE,
                                    });
                                    if (billingAlreadyProcessed) {
                                        notification_message = null;
                                        skipDefaultBillingCreate = true;
                                        await tx.rollback();
                                    } else {
                                        const renewMeta: any = paymentIntent.metadata ?? {};
                                        let renewUuids: string[] = [];
                                        let renewLines: any[] = [];
                                        try { renewUuids = JSON.parse(renewMeta.addon_uuids || '[]'); } catch { renewUuids = []; }
                                        try { renewLines = JSON.parse(renewMeta.addon_lines || '[]'); } catch { renewLines = []; }
                                        if (renewUuids.length) {
                                            const heldRows = await CompanyAddon.findAll({ where: { uuid: renewUuids }, transaction: tx });
                                            let tree: any = lockedCompany?.plan_features;
                                            let changed = false;
                                            for (const held of heldRows) {
                                                const def = findAddon(held.addon_id);
                                                if (def?.entitlement_key) {
                                                    tree = setDeep(tree, def.entitlement_key, true);
                                                    changed = true;
                                                }
                                            }
                                            if (changed) {
                                                await Company.update({ plan_features: tree }, { where: { uuid: company.uuid }, transaction: tx });
                                            }
                                        }
                                        let renewTaxDetail: any = {};
                                        try { renewTaxDetail = JSON.parse(renewMeta.tax_detail || '{}'); } catch { renewTaxDetail = {}; }
                                        billingPayload = {
                                            bill_no: await CommonHelper.generateUniqueTimeString(),
                                            user_uuid: user?.uuid,
                                            company_uuid: company.uuid,
                                            type: 'Add-on Purchase',
                                            mode: 'Credit Card',
                                            desc: `Add-on renewal: ${renewMeta.addon_summary || ''}`.slice(0, 250),
                                            amount: renewMeta.actual_cost,
                                            total_amount: amount,
                                            payment_method_id: paymentMethodId,
                                            paid_date: today,
                                            last_four_digit: last4,
                                            brand: brand,
                                            status: paymentStatus,
                                            total_license: Number(renewMeta.qty_total) || 0,
                                            purchase_detail: { addon_uuids: renewUuids, months: Number(renewMeta.months) || 1, lines: renewLines },
                                            ip_address: renewMeta.ip_address,
                                            user_agent: renewMeta.user_agent,
                                            tax_calculation_id: renewMeta.tax_calculation_id || null,
                                            tax_amount: renewMeta.tax_amount,
                                            tax_percentage: renewMeta.tax_percentage,
                                            tax_detail: renewTaxDetail,
                                            charge_token: paymentIntent.id,
                                        };
                                        await Billing.create(billingPayload, { transaction: tx });
                                        skipDefaultBillingCreate = true;
                                        await tx.commit();
                                    }
                                } catch (error) {
                                    await tx.rollback().catch(() => null);
                                    throw error;
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'buy_addon') {
                                /* Add-on purchase (CompanyAddonController). Same shape as
                                   buy_license above: row-locked, idempotent on the intent id,
                                   the add-on recorded, the plan-features switch flipped where
                                   the add-on has one, one ledger row. */
                                const tx = await sequelize.transaction();
                                try {
                                    const lockedCompany: any = await Company.findOne({
                                        where: { uuid: company.uuid },
                                        transaction: tx,
                                        lock: tx.LOCK.UPDATE,
                                    });
                                    const billingAlreadyProcessed = await Billing.findOne({
                                        where: { charge_token: paymentIntent.id, status: paymentStatus },
                                        transaction: tx,
                                        lock: tx.LOCK.UPDATE,
                                    });
                                    if (billingAlreadyProcessed) {
                                        notification_message = null;
                                        skipDefaultBillingCreate = true;
                                        await tx.rollback();
                                    } else {
                                        const addonMeta: any = paymentIntent.metadata ?? {};
                                        const addonDef = findAddon(addonMeta.addon_id);
                                        const addonRow = recordShape(addonMeta, company.uuid, user?.uuid, paymentIntent.id, today);
                                        let addonUuid: string | null = null;
                                        if (addonRow) {
                                            const createdAddon = await CompanyAddon.create(addonRow, { transaction: tx });
                                            addonUuid = createdAddon?.uuid ?? null;
                                            const patchedFeatures = entitlementPatch(lockedCompany?.plan_features, addonDef);
                                            if (patchedFeatures) {
                                                await Company.update({ plan_features: patchedFeatures }, { where: { uuid: company.uuid }, transaction: tx });
                                            }
                                        }
                                        let addonTaxDetail: any = {};
                                        try {
                                            addonTaxDetail = JSON.parse(addonMeta.tax_detail || '{}');
                                        } catch {
                                            addonTaxDetail = {};
                                        }
                                        billingPayload = {
                                            bill_no: await CommonHelper.generateUniqueTimeString(),
                                            user_uuid: user?.uuid,
                                            company_uuid: company.uuid,
                                            type: 'Add-on Purchase',
                                            mode: 'Credit Card',
                                            desc: `Add-on: ${addonMeta.addon_name || addonMeta.addon_id} x ${addonMeta.qty}`,
                                            amount: addonMeta.actual_cost,
                                            total_amount: amount,
                                            payment_method_id: paymentMethodId,
                                            paid_date: today,
                                            last_four_digit: last4,
                                            brand: brand,
                                            status: paymentStatus,
                                            total_license: Number(addonMeta.qty) || 0,
                                            purchase_detail: {
                                                addon_id: addonMeta.addon_id,
                                                addon_uuid: addonUuid,
                                                qty: Number(addonMeta.qty) || 0,
                                                unit_price: addonMeta.unit_price,
                                                monthly_price: addonMeta.monthly_price,
                                                setup_fee: addonMeta.setup_fee,
                                                prorated_unit: addonMeta.actual_cost,
                                                entitlement_key: addonMeta.entitlement_key || null,
                                            },
                                            ip_address: addonMeta.ip_address,
                                            user_agent: addonMeta.user_agent,
                                            tax_calculation_id: addonMeta.tax_calculation_id,
                                            tax_amount: addonMeta.tax_amount,
                                            tax_percentage: addonMeta.tax_percentage,
                                            tax_detail: addonTaxDetail,
                                            charge_token: paymentIntent.id,
                                        };
                                        await Billing.create(billingPayload, { transaction: tx });
                                        skipDefaultBillingCreate = true;
                                        await tx.commit();
                                    }
                                } catch (error) {
                                    await tx.rollback().catch(() => null);
                                    throw error;
                                }
                            } else if (paymentIntent.metadata?.triggered_by === 'did_renew') {
                                const did_renewal_date = super.calculateExpirationDate(Number(paymentIntent?.metadata?.did_duration));

                                // const getUpcomingPlan = await Plan.findOne({ where: { uuid: paymentIntent.metadata?.plan_uuid } });

                                await DIDNumber.update(
                                    {
                                        renewal_date: did_renewal_date
                                    },
                                    { where: { uuid: paymentIntent.metadata?.did_uuid } }
                                );

                                // Billing payload
                                billingPayload = {
                                    bill_no: await CommonHelper.generateUniqueTimeString(),
                                    user_uuid: user_uuid, //user?.uuid,
                                    did_uuid: paymentIntent.metadata?.did_uuid,
                                    company_uuid: paymentIntent.metadata?.company_uuid,
                                    type: 'DID Renew',
                                    mode: 'Credit Card',
                                    desc: `DID renewal`,
                                    amount: paymentIntent.metadata?.planActualAmount,
                                    total_amount: paymentIntent.metadata?.totalAmount,
                                    payment_method_id: paymentMethodId,
                                    paid_date: today,
                                    last_four_digit: last4,
                                    brand: brand,
                                    status: paymentStatus,
                                    // total_license: paymentIntent.metadata?.licenses,
                                    // purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                    ip_address: paymentIntent.metadata?.ip_address,
                                    user_agent: paymentIntent.metadata?.user_agent
                                }
                            }
                            if (!skipDefaultBillingCreate) {
                                billingPayload.charge_token = paymentIntent.id;
                                const createdBilling: any = await Billing.create(billingPayload);

                                if (
                                    paymentIntent.metadata?.triggered_by === "add_fund" ||
                                    paymentIntent.metadata?.purpose === "auto_recharge"
                                ) {
                                    void this.ingestPaymentSuccessVelocityAlert({
                                        paymentIntent,
                                        user,
                                        company,
                                        amount,
                                        billing: createdBilling,
                                    });
                                }

                                if (addFundNotificationContext?.user?.email && createdBilling?.bill_no) {
                                    try {
                                        await CommonHelper.sendAddFundNotification(
                                            addFundNotificationContext.user,
                                            {
                                                charge_amount: addFundNotificationContext.charge_amount,
                                                mode: addFundNotificationContext.mode,
                                                reference_id: createdBilling.bill_no,
                                            },
                                            addFundNotificationContext.totalAmount,
                                            addFundNotificationContext.previousAmount,
                                        );
                                    } catch (error: any) {
                                        console.error("🚀 ~ PaymentController ~ paymentStatusWebhook ~ sendAddFundNotification:", error);
                                    }
                                }
                            }
                        }
                        break;
                    }

                    case 'charge.refunded': {
                        const charge = event.data.object;
                        const amountRefunded: any = charge.amount_refunded / 100;
                        const paymentMethodId: any = charge.payment_method;
                        const customerId: any = charge.customer;
                        const description = `Refunded ${amountRefunded}`;

                        const paymentMethodDetail: any = await stripe.paymentMethods.retrieve(paymentMethodId);
                        const last4 = paymentMethodDetail.card.last4;
                        const brand = paymentMethodDetail.card.brand;

                        const company: any = await Company.findOne({ where: { stripe_token: customerId } });
                        const user: any = await User.findOne({ where: { company_uuid: company.uuid } });

                        await Billing.create({
                            bill_no: await CommonHelper.generateUniqueTimeString(),
                            user_uuid: user?.uuid,
                            company_uuid: company.uuid,
                            type: 'Refund',
                            mode: 'Credit Card',
                            desc: description,
                            amount: amountRefunded,
                            total_amount: amountRefunded,
                            payment_method_id: paymentMethodId,
                            paid_date: today,
                            last_four_digit: last4,
                            brand: brand,
                            status: 'Refunded',
                            ip_address: "",
                            user_agent: ""
                        });
                        break;
                    }
                    case 'charge.dispute.created':
                    case 'charge.dispute.updated':
                    case 'charge.dispute.closed':
                    case 'charge.dispute.funds_withdrawn':
                    case 'charge.dispute.funds_reinstated': {
                        const dispute = event.data.object as Stripe.Dispute;
                        const disputePaymentIntentId = this.extractStripeReferenceId((dispute as any)?.payment_intent);
                        const paymentContext = await this.resolveStripePaymentContext(disputePaymentIntentId);
                        const resolvedCompany = company ?? paymentContext.company ?? null;
                        const resolvedUser = user ?? paymentContext.user ?? null;
                        const resolvedBilling = paymentContext.billing ?? null;

                        const disputeUpdateResult = await this.upsertStripeDisputeRecord({
                            event,
                            dispute,
                            company: resolvedCompany,
                            user: resolvedUser,
                            billing: resolvedBilling,
                        });

                        await this.suspendCompanyForLostPlanPaymentDispute({
                            dispute,
                            company: resolvedCompany,
                            billing: resolvedBilling,
                            transitionedToLost: disputeUpdateResult.transitionedToLost,
                        });

                        await this.releaseDidServiceForLostDispute({
                            dispute,
                            company: resolvedCompany,
                            billing: resolvedBilling,
                            transitionedToLost: disputeUpdateResult.transitionedToLost,
                        });

                        await this.reverseWalletForLostFundDispute({
                            dispute,
                            company: resolvedCompany,
                            billing: resolvedBilling,
                            transitionedToLost: disputeUpdateResult.transitionedToLost,
                        });

                        await this.reverseStorageForLostDispute({
                            dispute,
                            company: resolvedCompany,
                            billing: resolvedBilling,
                            transitionedToLost: disputeUpdateResult.transitionedToLost,
                        });

                        await this.reverseLicensePurchaseForLostDispute({
                            dispute,
                            company: resolvedCompany,
                            billing: resolvedBilling,
                            transitionedToLost: disputeUpdateResult.transitionedToLost,
                        });

                        await this.reverseAddMemberForLostDispute({
                            dispute,
                            company: resolvedCompany,
                            billing: resolvedBilling,
                            transitionedToLost: disputeUpdateResult.transitionedToLost,
                        });

                        company = resolvedCompany ?? company;
                        user = resolvedUser ?? user;
                        notification_message = null;
                        break;
                    }
                    default:
                }

                if (notification_message && company?.db_name) {
                    const domain = company.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");
                    let notificationPayloadData: any = {
                        type: 'payment_webhook',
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
                                extension: user?.extension,
                                type: 'payment_event_socket',
                                from: 'INTERNAL',
                                didNumber: (user?.caller_id ?? user?.phone),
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

                    try {
                        await SmsController.sendNotification(notificationPayloadData, user?.email, null, request, company?.uuid ?? user?.company_uuid ?? null);
                    } catch (notificationError: any) {
                        console.error("PaymentController ~ paymentStatusWebhook ~ sendNotification:", notificationError?.message);
                    }
                }
            } else {

            }
            return res.status(200).send({ received: true });

        } catch (error: any) {
            console.error('Payment processing error-F:', error.message);
            return res.status(500).send(`Payment processing error-F: ${error.message}`);
        }
    }

    public static async initialPlanPaymentProcessing(data: any, amount: any, req: any, taxResponse: any = null): Promise<any> {
        let responsePayload: any = { success: false, message: null };
        try {
            const getCompanyDetail: any = await Company.findOne({ where: { uuid: data?.company_uuid } });
            let planInfo: any = await Plan.findOne({ where: { uuid: getCompanyDetail?.plan_uuid } });

            let customer_id: string;
            if (getCompanyDetail?.stripe_token) {
                customer_id = getCompanyDetail?.stripe_token
            } else {
                let stripeUser = await createCustomer(
                    data?.email,
                    `${data?.first_name} ${data?.last_name}`,
                    {},
                    data?.company_uuid,
                );

                if (!stripeUser.success) { responsePayload.message = "Unable to create customer" }

                let customer = stripeUser?.data as Stripe.Customer;
                customer_id = customer?.id
                await Company.update(
                    { stripe_token: customer_id },
                    { where: { uuid: data?.company_uuid } }
                );
            }

            let userCard = await saveCard(
                customer_id,
                data?.payment?.payment_method_id,
                true,
                data?.company_uuid,
            );

            if (!userCard.success) { responsePayload.message = "Unable to attach payment method" }

            let savedCard = userCard?.data as Stripe.PaymentMethod;

            let purchased_plan: any = typeof getCompanyDetail?.purchase_plan_detail === 'string'
                ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                : getCompanyDetail?.purchase_plan_detail;

            let paymentRequest = await createPaymentIntent(
                amount * 100,
                "usd",
                customer_id,
                savedCard.id,
                {
                    purpose: 'plan_purchase',
                    user_id: data?.uuid,
                    company_id: data?.company_uuid,
                    licenses: data?.licenses,
                    triggered_by: 'signup',
                    plan_uuid: planInfo?.uuid,
                    plan_duration: getCompanyDetail?.plan_duration as number,
                    plan_cost_obj: JSON.stringify(getCompanyDetail?.purchase_plan_detail),
                    plan_original_price: purchased_plan?.original_price,
                    totalAmount: amount,
                    tax_calculation_id: taxResponse?.tax_calculation_id,
                    tax_amount: taxResponse?.tax_amount,
                    tax_percentage: taxResponse?.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers['user-agent'] || 'Unknown',
                    notification_message: `Hi ${data?.first_name}, welcome to UCAAS! Your signup was successful.`
                },
                data?.company_uuid,
            );

            if (!paymentRequest.success) { responsePayload.message = (paymentRequest?.message || "Unable to attach payment intent") }

            let paymentResponse = paymentRequest.data as Stripe.PaymentIntent;
            if (paymentResponse.status === "succeeded" || paymentResponse.status === 'requires_action') {
                responsePayload.success = true;
                responsePayload.message = "Payment Intent created successfully"
                responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false
                responsePayload.payment_intent = paymentResponse.client_secret;
            }
            return responsePayload;
        } catch (error: any) {
            console.error('Payment processing error-G:', error.message);
            responsePayload.message = `Payment processing error-G: ${error.message}`;
            return responsePayload
        }
    }

    public async initialPlanPayment(req: any, res: Response): Promise<boolean | object> {
        try {

            let { payment, uuid, email, first_name, last_name, company_uuid, licenses, is_trial, tax_calculation_id } = req.body;
            let paymentObj: any = { payment, uuid, email, first_name, last_name, company_uuid, licenses };

            const getCompanyDetail: any = await Company.findOne({ where: { uuid: company_uuid } });
            const getUserDetail = await User.findOne({ where: { uuid: uuid } });
            let planInfo: any = await Plan.findOne({ where: { uuid: getCompanyDetail?.plan_uuid } });

            const stripeDetails = await CommonHelper.getStripeDetails(company_uuid);
            const stripe = new Stripe(stripeDetails.stripe_secret_key);
            if (is_trial == 'Y') {

                let customer_id: string;
                if (getCompanyDetail?.stripe_token) {
                    customer_id = getCompanyDetail?.stripe_token
                } else {
                    let stripeUser = await createCustomer(
                        email,
                        `${first_name} ${last_name}`,
                        {},
                        company_uuid,
                    );

                    if (!stripeUser.success) {
                        return super.sendError(
                            res,
                            stripeUser?.message ?? "Unable to create Stripe customer. Please try again later."
                        );
                    }

                    let customer = stripeUser?.data as Stripe.Customer;
                    customer_id = customer?.id;
                }



                let userCard = await saveCard(
                    customer_id,
                    payment.payment_method_id,
                    true,
                    company_uuid,
                );

                if (!userCard.success) {
                    return super.sendError(res, userCard?.message ?? "Unable to save card");
                }

                // Get the payment method details
                let cardDetail = await stripe.paymentMethods.retrieve(payment.payment_method_id);

                const cardId = await CommonHelper.encrypt(cardDetail.id);
                const expMonth = await CommonHelper.encrypt(cardDetail.card?.exp_month);
                const expYear = await CommonHelper.encrypt(cardDetail.card?.exp_year);

                let card = await Card.findOne({ where: { card_id: cardId } });

                if (!card) {
                    card = await Card.create({
                        card_id: cardId,
                        user_uuid: getUserDetail?.uuid,
                        company_uuid: getCompanyDetail?.uuid,
                        last4: cardDetail.card?.last4,
                        exp_month: expMonth,
                        exp_year: expYear,
                        brand: cardDetail.card?.brand,
                        is_primary: 1,
                        payment_method_id: payment.payment_method_id
                    });
                }

                await Company.update(
                    { payment_verified: true, stripe_token: customer_id },
                    { where: { uuid: getCompanyDetail?.uuid } }
                );

                await Billing.create({
                    bill_no: await CommonHelper.generateUniqueTimeString(),
                    user_uuid: getUserDetail?.uuid,
                    company_uuid: getCompanyDetail?.uuid,
                    plan_uuid: planInfo?.uuid,
                    type: 'Trial Plan',
                    mode: 'Credit Card',
                    desc: 'Trial plan purchased',
                    amount: 0.00,
                    total_amount: 0.00,
                    payment_method_id: payment.payment_method_id,
                    paid_date: new Date(moment().format("YYYY-MM-DD")),
                    last_four_digit: cardDetail.card?.last4,
                    brand: cardDetail.card?.brand,
                    status: 'Completed',
                    total_license: 1,
                    purchase_detail: {
                        plan_uuid: planInfo?.uuid,
                        plan_name: planInfo?.plan_name
                    },
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers['user-agent'] || 'Unknown'
                });

                return super.sendSuccess(res, "Card added successfully");
            } else {
                let plan_start_date: any = formatDate();

                // Calculate prorated cost
                const plan_cost_obj = await CommonHelper.planPricing(planInfo?.uuid, licenses, getCompanyDetail?.plan_duration, 'SIGNUP');
                let actual_cost = await CommonHelper.getPlanCost(plan_cost_obj);

                // Calculate and add tax
                tax_calculation_id = String(tax_calculation_id);
                let { total_cost, taxResponse } = await CommonHelper.getCalculatedTaxDetail(
                    tax_calculation_id,
                    actual_cost,
                    licenses,
                    company_uuid,
                );

                let paymentProcessResponse = await PaymentController.initialPlanPaymentProcessing(paymentObj, total_cost, req, taxResponse);
                if (paymentProcessResponse.success) {
                    return super.sendSuccess(
                        res,
                        "Payment succeeded",
                        { requires_action: paymentProcessResponse?.requires_action, payment_intent: paymentProcessResponse?.payment_intent }
                    );
                } else {
                    return super.sendError(res, paymentProcessResponse.message);
                }
            }


        } catch (error: any) {
            console.error('Payment processing error-H:', error.message);
            return super.sendError(res, error.message || "Payment processing error-H");
        }
    }

    public async renewPlanPayment(req: IRequest, res: Response): Promise<object> {
        const { uuid: user_uuid, email, token: currentToken, access_scope, company_uuid: authCompanyUuid } = req.auth as IAuth;
        const { type, card_id, currency, payment_method_id, company_uuid, plan_uuid } = req.body;

        if (!card_id && !payment_method_id) return super.sendError(res, "Either Payment Method Id or Card Id is required.");
        if (authCompanyUuid !== company_uuid) return super.sendError(res, "You are not authorized to renew this company plan.");

        const plan = await Plan.findOne({ where: { uuid: plan_uuid } });

        if (!plan) return super.sendError(res, "Invalid Plan");

        const company = await Company.findOne({ where: { uuid: company_uuid, plan_uuid: plan_uuid } });

        if (!company) return super.sendError(res, "The company is invalid or the selected plan is not available.");
        let payment_method: string;
        let customer_id: string;

        if (type == 'saved-card') {
            const cardDetail = await Card.findOne({ where: { uuid: card_id } });
            if (!cardDetail) { return super.sendError(res, "Invalid card!"); }
            payment_method = cardDetail.payment_method_id;
        } else {
            payment_method = payment_method_id;
        }

        const invokeLicensesRequestCount = await CompanyLicense.count({ where: { company_uuid: company_uuid, is_license_revoked: 1 } });


        if (invokeLicensesRequestCount > 0) {

            const [affectedRows] = await Company.update({ licenses: Sequelize.literal(`licenses - ${invokeLicensesRequestCount}`) },
                { where: { uuid: company?.uuid } });

            if (affectedRows > 0) {

                await sequelize.transaction(async (t) => {
                    //Check only user license and only delete user license
                    // Start
                    const revokedUserLicenses: any = await CompanyLicense.findAll({
                        attributes: [
                            'company_uuid',
                            [fn('GROUP_CONCAT', col('user_uuid')), 'user_uuids']
                        ],
                        where: {
                            company_uuid: { [Op.like]: company?.uuid },
                            is_license_revoked: 1,
                            [Op.or]: [
                                { user_uuid: { [Op.not]: null } },
                                { user_uuid: { [Op.ne]: '' } }
                            ]
                        },
                        group: ['company_uuid'],
                        raw: true,
                        transaction: t
                    });

                    const userUuids = typeof revokedUserLicenses?.[0]?.user_uuids === 'string'
                        ? revokedUserLicenses[0].user_uuids.split(',').filter((u: string) => u && u.trim() !== '')
                        : [];

                    if (userUuids.length) {

                        // const deletedCount = await User.destroy(
                        //     {
                        //         where: {
                        //             uuid: { [Op.in]: userUuids }
                        //         },
                        //         transaction: t
                        //     }
                        // );
                        const [updatedUsers] = await User.update(
                            { status: 'INACTIVE', deleted_at: new Date() },
                            {
                                where: {
                                    uuid: { [Op.in]: userUuids },
                                },
                                transaction: t,
                            }
                        );

                        if (updatedUsers > 0) {
                            await CompanyLicense.destroy({
                                where: {
                                    company_uuid: company?.uuid,
                                    user_uuid: { [Op.in]: userUuids },
                                    is_license_revoked: 1
                                },
                                force: true,
                                transaction: t
                            });
                        }

                    }

                    //END 

                    //Check only license and only delete license
                    // Start
                    const revokedOnlyLicenses: any = await CompanyLicense.findAll({
                        attributes: [
                            'company_uuid',
                            [fn('GROUP_CONCAT', col('uuid')), 'uuids']
                        ],
                        where: {
                            company_uuid: { [Op.like]: company?.uuid },
                            is_license_revoked: 1,
                        },
                        group: ['company_uuid'],
                        raw: true,
                        transaction: t
                    });


                    if (revokedOnlyLicenses.length) {

                        const lincesUuIds = revokedOnlyLicenses[0].uuids.split(',')
                            .filter((u: string) => u && u.trim() !== '');


                        await CompanyLicense.destroy({
                            where: {
                                company_uuid: company_uuid,
                                uuid: { [Op.in]: lincesUuIds },
                                is_license_revoked: 1
                            },
                            force: true,
                            transaction: t
                        });
                    }

                    //END
                });

            }

        }

        let cost: any
        const getLatestCompanyDetail: any = await Company.findOne({ where: { uuid: company?.uuid } });

        let licenses = getLatestCompanyDetail?.licenses as number;

        let plan_duration = getLatestCompanyDetail?.plan_duration as number;

        if (getLatestCompanyDetail?.is_trial === 'Y') {

            cost = typeof getLatestCompanyDetail?.purchase_plan_detail === 'string'
                ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                : getLatestCompanyDetail?.purchase_plan_detail;

        } else {
            cost = await CommonHelper.planPricing(plan_uuid, licenses, getLatestCompanyDetail?.plan_duration);
        }

        let taxResponse: any = await CommonHelper.calculatePlanTax(plan_uuid, getLatestCompanyDetail.uuid, licenses, getLatestCompanyDetail.plan_duration, getLatestCompanyDetail.address, getLatestCompanyDetail.country, getLatestCompanyDetail.city, getLatestCompanyDetail.state, getLatestCompanyDetail.postal_code, cost, 'RENEWAL');

        let total_cost = taxResponse?.total_cost;

        const totalPlanChargeAmount = Number((total_cost).toFixed(2));

        const stripeDetails = await CommonHelper.getStripeDetails(company?.uuid);
        const stripe = new Stripe(stripeDetails.stripe_secret_key);
        let customerIsNew = false;

        try {

            // Step 1: Use existing customer or create a new one
            let customerId = company.stripe_token;
            if (!customerId) {
                const customer = await stripe.customers.create({ email: email });
                customerId = customer.id;
                await company.update({ stripe_token: customerId });
                customerIsNew = true;
            }

            // Step 2: Retrieve payment method
            let paymentMethod = await stripe.paymentMethods.retrieve(payment_method);

            // Step 3: Check and attach if needed
            const isAlreadyAttached = paymentMethod.customer !== null;

            if (isAlreadyAttached) {
                if (paymentMethod.customer !== customerId) {
                    return super.sendError(
                        res,
                        "This payment method is already attached to a different customer."
                    );
                }
                // already attached to correct customer, proceed
            } else {
                // Not attached, attach to this customer
                paymentMethod = await stripe.paymentMethods.attach(payment_method, {
                    customer: customerId,
                });
            }
            // Step 4: Set default payment method for customer
            if (customerIsNew) {
                await stripe.customers.update(customerId, {
                    invoice_settings: {
                        default_payment_method: paymentMethod.id,
                    },
                });
            }



            // Step 5: Create PaymentIntent
            const paymentIntent = await stripe.paymentIntents.create({
                amount: totalPlanChargeAmount * 100,
                currency,
                customer: customerId,
                payment_method: paymentMethod.id,
                confirm: true,
                automatic_payment_methods: {
                    enabled: true,
                    allow_redirects: "never", // prevent 3DS browser redirect
                },
                metadata: {
                    purpose: 'Plan Renew',
                    user_id: user_uuid,
                    triggered_by: 'plan_renew',
                    plan_uuid: plan_uuid,
                    company_uuid: company?.uuid,
                    plan_duration: plan_duration as number,
                    licenses: licenses,
                    plan_cost_obj: JSON.stringify(cost),
                    planActualAmount: cost?.original_price,
                    totalAmount: totalPlanChargeAmount,
                    ip_address: await CommonHelper.getClientIp(req),
                    user_agent: req?.headers['user-agent'] || 'Unknown',
                    tax_calculation_id: taxResponse?.tax_calculation_id,
                    tax_amount: taxResponse?.tax_amount,
                    tax_percentage: taxResponse?.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    notification_message: `Your plan has been successfully renewed and is now active.`
                },
            });

            // Step 6: Handle PaymentIntent status
            if (paymentIntent.status === "succeeded") {
                if (access_scope === "PLAN_RENEW") {
                    const fullAccessToken = generateToken({ uuid: user_uuid });
                    const encryptedCurrentToken = await CommonHelper.encrypt(currentToken);
                    const encryptedFullAccessToken = await CommonHelper.encrypt(fullAccessToken);
                    const [updatedRows] = await DeviceSecurity.update(
                        { token: encryptedFullAccessToken },
                        {
                            where: {
                                token: {
                                    [Op.in]: [encryptedCurrentToken, currentToken],
                                },
                            },
                        }
                    );

                    if (!updatedRows) {
                        return super.sendError(res, "Unable to upgrade session token. Please login again.");
                    }

                    return super.sendSuccess(res, "Payment successful", {
                        token_upgraded: true,
                        token: fullAccessToken,
                    });
                }
                return super.sendSuccess(res, "Payment successful");
            } else if (
                paymentIntent.status === "requires_action" ||
                paymentIntent.status === "requires_payment_method"
            ) {
                // Handle 3D Secure required
                return super.sendSuccess(
                    res,
                    "Payment requires additional action",
                    { client_secret: paymentIntent.client_secret, status: paymentIntent.status }
                );
            } else {
                this.ingestPaymentFailureAlert({
                    paymentIntent,
                    user: { uuid: user_uuid },
                    company,
                    amount: totalPlanChargeAmount,
                    paymentMethodId: payment_method,
                    message: paymentIntent.last_payment_error?.message || "Payment failed",
                    paymentType: "plan_renew",
                });
                return super.sendError(res, paymentIntent.last_payment_error?.message || "Payment failed");
            }

        } catch (error: any) {
            this.ingestPaymentFailureAlert({
                user: { uuid: user_uuid },
                company,
                amount: totalPlanChargeAmount,
                paymentMethodId: payment_method,
                message: error.message || "Payment processing error-B",
                paymentType: "plan_renew",
            });
            return super.sendError(res, error.message || "Payment processing error-B");
        }
    }

}
