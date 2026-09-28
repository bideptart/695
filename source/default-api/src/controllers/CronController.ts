import User from "../models/User";
import USER from "../responses/userResponse";
import BaseController from "./BaseController";
import { sequelize } from "../config/database";
import Stripe from "stripe";
import Company from "../models/Company";
import { WhereOptions, Op, literal, IntegerDataType, Sequelize, col, fn } from "sequelize";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import moment from "moment";
import Plan from "@/models/Plan";
import Card from "@/models/Card";
import { date } from "joi";
import CommonHelper from "@/helpers/CommonHelper";
import Billing from "@/models/Billing";
import { VideoApiService } from "@/services/VideoApiService";
import { SmsController } from "./SmsController";
import { CalendarApiService } from "@/services/CalendarApiService";
import CompanyLicense from "@/models/CompanyLicense";
import { TenantApiService } from "@/services/TenantApiService";
import { formatDate, isValidJson } from "@/utils";
import { getDidTypeRequestData, sleep } from "@/utils/commonUtils";
import { CampaignApiService } from "@/services/CampaignApiService";
import DIDNumber from "@/models/DIDNumber";
import DeletedDIDNumber from "@/models/DeletedDIDNumber";
import RequestPlan from "@/models/RequestPlan";
import path from "path";
import fs from "fs/promises";
import { log } from "console";
import axios from "axios";
import { createPaymentIntent } from "@/helpers/stripeHelper";
import { chargeHeldAddons } from "@/helpers/AddonRenewal";
import DidwwControllerOwn from "./DID/DidwwControllerOwn";
import AzureTtsVoice from "@/models/AzureTtsVoice";
import { MediaApiService } from "@/services/MediaApiService";
import { SocketApiService } from "@/services/SocketApiService";
import { ca } from "zod/v4/locales";
import { CRMApiService } from "@/services/CRMApiService";
import { AlertService } from "@/services/alerts/AlertService";
import { QueueAlertService } from "@/services/alerts/QueueAlertService";
import AdminNotification from "@/models/Admin/AdminNotification";

const ADMIN_NOTIFICATION_BATCH_SIZE = 100;
type AdminNotificationRecipient = {
    userUuid: string;
    companyUuid: string;
    companyDomain: string;
};
type AdminNotificationPayload = {
    type: string;
    title: string | null;
    description: string | null;
    version: string | null;
    publishAt: Date | string | null;
};


export default class CronController extends BaseController {
    private static isCompanyUsedStorageSyncRunning = false;
    private static isLowBalanceEmailAlertRunning = false;
    private static isStorageLimitSocketNotificationRunning = false;
    private static isPlanExpiryCheckRunning = false;
    private static isAutoRechargeLowBalanceRunning = false;
    private static isAdminNotificationCronRunning = false;
    private static isQueueMetricAlertsRunning = false;
    constructor() {
        super();
        this.renewPlanCron = this.renewPlanCron.bind(this);
        this.sendEventTaskReminder = this.sendEventTaskReminder.bind(this);
        this.didPlanRenewalCron = this.didPlanRenewalCron.bind(this);
        this.renewExtraStorageCron = this.renewExtraStorageCron.bind(this);
        this.planInactive = this.planInactive.bind(this);
        this.cleanupDeletedDIDNumbersCron = this.cleanupDeletedDIDNumbersCron.bind(this);
        this.azureTtsVoices = this.azureTtsVoices.bind(this);
        this.syncCompanyUsedStorageCron = this.syncCompanyUsedStorageCron.bind(this);
        this.sendLowBalanceEmailAlertCron = this.sendLowBalanceEmailAlertCron.bind(this);
        this.notifyStorageLimitSocketCron = this.notifyStorageLimitSocketCron.bind(this);
        this.checkPlanExpiry = this.checkPlanExpiry.bind(this);
        this.autoRechargeLowBalanceHandler = this.autoRechargeLowBalanceHandler.bind(this);
        this.renewZohoWebhookSubscriptionsCron = this.renewZohoWebhookSubscriptionsCron.bind(this);
        this.publishAdminNotificationsCron = this.publishAdminNotificationsCron.bind(this);
        this.queueMetricAlertsCron = this.queueMetricAlertsCron.bind(this);
    }

    private getRecipientsByCompany(
        recipients: AdminNotificationRecipient[],
    ): Map<string, AdminNotificationRecipient[]> {
        const recipientsByCompany = new Map<string, AdminNotificationRecipient[]>();

        for (const recipient of recipients) {
            const companyRecipients = recipientsByCompany.get(recipient.companyUuid) ?? [];
            companyRecipients.push(recipient);
            recipientsByCompany.set(recipient.companyUuid, companyRecipients);
        }

        return recipientsByCompany;
    }

    private async sendAdminNotificationBatches(
        notificationKey: string,
        role: string,
        recipients: AdminNotificationRecipient[],
        notification: AdminNotificationPayload,
    ): Promise<void> {
        if (role === "GLOBAL") {
            const recipientsByCompany = this.getRecipientsByCompany(recipients);

            for (const companyRecipients of recipientsByCompany.values()) {
                for (let start = 0; start < companyRecipients.length; start += ADMIN_NOTIFICATION_BATCH_SIZE) {
                    const users = companyRecipients.slice(start, start + ADMIN_NOTIFICATION_BATCH_SIZE);

                    await SocketApiService.callSocketApi(
                        "admin-notification",
                        "POST",
                        {
                            adminNotificationUuid: notificationKey,
                            role,
                            users,
                            notification,
                            emitAfterPersist: start + ADMIN_NOTIFICATION_BATCH_SIZE >= companyRecipients.length,
                        },
                    );
                }
            }

            return;
        }

        for (let start = 0; start < recipients.length; start += ADMIN_NOTIFICATION_BATCH_SIZE) {
            await SocketApiService.callSocketApi(
                "admin-notification",
                "POST",
                {
                    adminNotificationUuid: notificationKey,
                    role,
                    users: recipients.slice(start, start + ADMIN_NOTIFICATION_BATCH_SIZE),
                    notification,
                },
            );
        }
    }

    private ingestAutoRechargeFailureAlert(user: any, payload: Record<string, any>): void {
        const userUuid = String(user?.uuid ?? "").trim() || null;
        const companyUuid = String(user?.company_uuid ?? user?.company?.uuid ?? "").trim() || null;
        const scopeValue = userUuid || companyUuid || "unknown";

        void AlertService.ingestSignal("auto_recharge_failure_velocity", {
            scopeType: userUuid ? "user" : companyUuid ? "company" : "system",
            scopeValue,
            userUuid,
            companyUuid,
            payload: {
                threshold_amount: payload.threshold_amount ?? null,
                refill_amount: payload.refill_amount ?? null,
                balance: payload.balance ?? null,
                payment_method_id: payload.payment_method_id ?? null,
                payment_intent_id: payload.payment_intent_id ?? null,
                status: payload.status ?? null,
                message: payload.message ?? null,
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
                        "CRON:- autoRechargeLowBalanceHandler notification failed:",
                        notificationError,
                    );
                });
            }
        }).catch((alertError: any) => {
            console.error("CRON:- autoRechargeLowBalanceHandler alert failed:", alertError);
        });
    }

    public async checkPlanExpiry(): Promise<boolean> {
        if (CronController.isPlanExpiryCheckRunning) {
            return true;
        }

        CronController.isPlanExpiryCheckRunning = true;

        try {
            const today = formatDate();
            const company = await Company.findAll({
                where: {
                    plan_status: "ACTIVE",
                    plan_expiration_date: {
                        [Op.lt]: today,
                    },
                },
            });

            await Company.update(
                {
                    plan_status: "EXPIRED",
                },
                {
                    where: {
                        plan_expiration_date: {
                            [Op.lt]: today,
                        },
                    },
                },
            );

            for (const expiredPlan of company) {
                const domain = expiredPlan.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");

                const user: any = await User.findOne({
                    where: {
                        company_uuid: expiredPlan.uuid,
                    }
                });

                const notificationPayloadData: any = {
                    type: "",
                    email_notification: {
                        subject: "Plan Expired",
                        body: "PLAN_EXPIRED",
                        template: true,
                        data: {
                            name: `${user.first_name} ${user.last_name}`,
                        }
                    },
                    socket_notification: {
                        data: {
                            domain,
                            extension: user?.extension,
                            type: "payment_event_socket",
                            from: "INTERNAL",
                            didNumber: user?.caller_id,
                            time: new Date(),
                            description: "Your plan has expired. Renew now to continue using our services.",
                        },
                    },
                    sms_notification: {
                        data: {
                            body: "Your plan has expired. Renew now to continue using our services.",
                        }
                    },
                };

                SmsController.sendNotification(
                    notificationPayloadData,
                    user?.email,
                    null,
                    null,
                    expiredPlan?.uuid ?? user?.company_uuid ?? null,
                );
            }

            console.log(`CRON:- checkPlanExpiry completed. Total=${company.length}, Processed=${company.length}, Failed=0.`);

            return true;
        } catch (error: any) {
            console.error(`CRON:- checkPlanExpiry failed: ${error?.message ?? error}`);

            return false;
        } finally {
            CronController.isPlanExpiryCheckRunning = false;
        }
    }

    /** Per-company "last refill" clock (in-process second belt beside the Stripe idempotency key). */
    private static autoRechargeLastRun: Map<string, number> = new Map();

    /**
     * Auto-recharge, made impossible to double-charge.
     *
     * Old behaviour: every user, in parallel, one PaymentIntent per qualifying
     * USER, no idempotency key, guarded only by a per-process static - so two
     * enabled users in one company, or two boxes running the same tick, or an
     * overlapping tick before the webhook credited the wallet, all charged twice.
     *
     * Now: one runner (MySQL advisory lock), ONE candidate per company,
     * sequential, a Stripe idempotency key per company per 15-minute window,
     * and an in-process minimum interval. Alerts and metadata are unchanged.
     */
    /* Queue metric alerts (9 Sep): one pass over every company's rules. */
    public async queueMetricAlertsCron(): Promise<boolean> {
        if (CronController.isQueueMetricAlertsRunning) {
            console.log("CRON:- queueMetricAlertsCron is already running.");
            return true;
        }
        CronController.isQueueMetricAlertsRunning = true;
        try {
            const summary = await QueueAlertService.runQueueMetricAlerts(new Date());
            if (summary.companies_with_rules > 0 || summary.failed > 0) {
                console.log(`CRON:- queueMetricAlertsCron completed. Companies=${summary.companies}, WithRules=${summary.companies_with_rules}, Rules=${summary.rules}, Breached=${summary.breached}, Notified=${summary.notified}, Recovered=${summary.recovered}, Failed=${summary.failed}.`);
            }
            return true;
        } catch (error: any) {
            console.error(`CRON:- queueMetricAlertsCron failed: ${error?.message ?? error}`);
            return false;
        } finally {
            CronController.isQueueMetricAlertsRunning = false;
        }
    }

    public async autoRechargeLowBalanceHandler(): Promise<boolean> {
        if (CronController.isAutoRechargeLowBalanceRunning) {
            return true;
        }
        CronController.isAutoRechargeLowBalanceRunning = true;
        let gotLock = false;
        try {
            try {
                const [rows]: any = await sequelize.query("SELECT GET_LOCK('cron:auto-recharge', 0) AS got");
                gotLock = Array.isArray(rows) && rows.length > 0 && Number(rows[0].got) === 1;
            } catch {
                gotLock = false;
            }
            if (!gotLock) {
                console.log("CRON:- autoRechargeLowBalanceHandler: lock held elsewhere, skipped");
                return true;
            }

            const users: any = await User.findAll({
                attributes: ["uuid", "company_uuid", "auto_recharge_setting", "extension", "caller_id"],
                include: [
                    {
                        model: Company,
                        as: "company",
                        required: false,
                        attributes: ["uuid", "amount", "stripe_token"],
                    },
                ],
            });

            // ONE candidate per company, never one per user.
            const byCompany = new Map<string, any>();
            for (const user of users) {
                const companyUuid = user?.company?.uuid ? String(user.company.uuid) : "";
                if (!companyUuid || byCompany.has(companyUuid)) continue;
                const setting = user?.auto_recharge_setting || {};
                if (setting.enabled !== true) continue;
                const balance = Number(user.company.amount);
                const threshold = Number(setting.threshold_amount);
                if (!(balance && threshold) || !(balance < threshold)) continue;
                byCompany.set(companyUuid, user);
            }

            const MIN_INTERVAL_MS = 15 * 60 * 1000;
            const bucket = Math.floor(Date.now() / MIN_INTERVAL_MS);
            for (const [companyUuid, user] of byCompany) {
                const last = CronController.autoRechargeLastRun.get(companyUuid) || 0;
                if (Date.now() - last < MIN_INTERVAL_MS) continue;

                const getCard = await Card.findOne({ where: { user_uuid: user.uuid, is_primary: 1 } });
                const amount_balance = user.company.amount;
                const threshold_amount = Number(user.auto_recharge_setting.threshold_amount);
                const refill_amount = user.auto_recharge_setting.refill_amount;
                const payment_method_id = getCard?.payment_method_id;
                if (!payment_method_id) {
                    this.ingestAutoRechargeFailureAlert(user, {
                        threshold_amount, refill_amount, balance: amount_balance,
                        message: "Primary payment method not found.",
                    });
                    continue;
                }
                try {
                    const stripeDetails = await CommonHelper.getStripeDetails(companyUuid);
                    const stripe = new Stripe(stripeDetails.stripe_secret_key);
                    const paymentMethod = await stripe.paymentMethods.retrieve(payment_method_id);
                    if (!paymentMethod || !paymentMethod.card) {
                        this.ingestAutoRechargeFailureAlert(user, {
                            threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                            message: "Primary payment method is invalid or not a card.",
                        });
                        continue;
                    }
                    // Same company + same 15-minute window = same key = one charge, across every process.
                    const idempotencyKey = `auto-recharge:${companyUuid}:${bucket}`;
                    const paymentIntent = await stripe.paymentIntents.create(
                        {
                            amount: refill_amount * 100,
                            currency: "usd",
                            customer: user.company.stripe_token,
                            payment_method: payment_method_id,
                            confirm: true,
                            off_session: true,
                            metadata: {
                                purpose: "auto_recharge",
                                user_id: user.uuid,
                                company_id: companyUuid,
                                triggered_by: "cron_job",
                                threshold_amount,
                                refill_amount,
                                balance: amount_balance,
                                notification_message: `Auto recharge of amount $${refill_amount} has been successful`,
                                ip_address: null,
                                user_agent: null,
                            },
                        },
                        { idempotencyKey },
                    );
                    CronController.autoRechargeLastRun.set(companyUuid, Date.now());
                    if (
                        paymentIntent.status !== "succeeded" &&
                        paymentIntent.status !== "requires_capture" &&
                        paymentIntent.status !== "processing"
                    ) {
                        this.ingestAutoRechargeFailureAlert(user, {
                            threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                            payment_intent_id: paymentIntent.id, status: paymentIntent.status,
                            message:
                                paymentIntent.last_payment_error?.message ||
                                `Auto recharge payment returned status: ${paymentIntent.status}`,
                        });
                    }
                } catch (error: any) {
                    this.ingestAutoRechargeFailureAlert(user, {
                        threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                        status: error?.statusCode ?? error?.status ?? null,
                        message: error?.message || "Auto recharge payment failed.",
                    });
                    console.error("CRON:- autoRechargeLowBalanceHandler:", {
                        success: false,
                        message: `Error during payment: ${error?.message}`,
                    });
                }
            }
            return true;
        } catch (error: any) {
            console.error(`CRON:- autoRechargeLowBalanceHandler failed: ${error?.message ?? error}`);
            return false;
        } finally {
            if (gotLock) {
                try { await sequelize.query("SELECT RELEASE_LOCK('cron:auto-recharge')"); } catch { /* best effort */ }
            }
            CronController.isAutoRechargeLowBalanceRunning = false;
        }
    }

    public async renewZohoWebhookSubscriptionsCron(): Promise<boolean> {
        try {
            const crmApiResponse = await CRMApiService.callCRMApi(
                "zoho/renew-webhooks",
                "POST",
                {},
            );
            const result = crmApiResponse?.data?.data?.result || crmApiResponse?.data?.data?.data?.result || crmApiResponse?.data;

            console.log("CRON:- renewZohoWebhookSubscriptionsCron completed:", result);

            return true;
        } catch (error: any) {
            console.error("CRON:- renewZohoWebhookSubscriptionsCron failed:", error?.message || error);

            return false;
        }
    }
    private getCompanyDomainFromDbName(dbName: string | null | undefined): string {
        const normalizedDbName = String(dbName ?? "").trim();
        if (!normalizedDbName) {
            return "";
        }

        return normalizedDbName.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");
    }

    public async publishAdminNotificationsCron(): Promise<boolean> {
        if (CronController.isAdminNotificationCronRunning) {
            return true;
        }

        CronController.isAdminNotificationCronRunning = true;

        try {
            const notifications: any[] = await AdminNotification.findAll({
                where: {
                    status: "PUBLISHED",
                    publish_at: {
                        [Op.lte]: new Date(),
                    },
                    dispatched_at: {
                        [Op.is]: null,
                    },
                },
                attributes: [
                    "uuid",
                    "title",
                    "description",
                    "role",
                    "version",
                    "publish_at",
                    "updated_at",
                ],
                raw: true,
            });

            if (!notifications.length) {
                return true;
            }

            let sentNotifications = 0;
            let skippedNotifications = 0;
            let failedNotifications = 0;

            const companies: any[] = await Company.findAll({
                attributes: ["uuid", "db_name"],
                where: {
                    plan_status: "ACTIVE",
                },
                raw: true,
            });
            const companiesByUuid = new Map(
                companies
                    .map((company) => {
                        const companyUuid = String(company?.uuid ?? "").trim();
                        const companyDomain = this.getCompanyDomainFromDbName(company?.db_name);

                        return companyUuid && companyDomain
                            ? [companyUuid, companyDomain]
                            : null;
                    })
                    .filter(Boolean) as Array<[string, string]>,
            );

            if (!companiesByUuid.size) {
                return true;
            }

            const companyUuids = Array.from(companiesByUuid.keys());
            const recipientsByRole = new Map<string, AdminNotificationRecipient[]>();

            for (const notification of notifications) {
                const notificationUuid = String(notification?.uuid ?? "").trim();
                const role = notification?.role || "GLOBAL";

                if (!notificationUuid) {
                    skippedNotifications += 1;
                    continue;
                }

                try {
                    let userPayload = recipientsByRole.get(role);

                    if (!userPayload) {
                        const users: any[] = await User.findAll({
                            attributes: ["uuid", "company_uuid"],
                            where: {
                                company_uuid: { [Op.in]: companyUuids },
                                status: "ACTIVE",
                                ...(role !== "GLOBAL" ? { role } : {}),
                            },
                            raw: true,
                        });
                        userPayload = users
                            .map((user) => {
                                const userUuid = String(user?.uuid ?? "").trim();
                                const companyUuid = String(user?.company_uuid ?? "").trim();
                                const companyDomain = companiesByUuid.get(companyUuid);

                                return userUuid && companyDomain
                                    ? { userUuid, companyUuid, companyDomain }
                                    : null;
                            })
                            .filter(Boolean) as AdminNotificationRecipient[];
                        recipientsByRole.set(role, userPayload);
                    }

                    if (!userPayload.length) {
                        await AdminNotification.update(
                            { dispatched_at: new Date() },
                            { where: { uuid: notificationUuid } },
                        );
                        skippedNotifications += 1;
                        continue;
                    }

                    const notificationVersion = String(notification?.version ?? "default").trim() || "default";
                    const updatedAt = new Date(notification?.updated_at ?? new Date()).getTime();
                    const notificationKey = `${notificationUuid}:${notificationVersion}:${updatedAt}`;

                    await this.sendAdminNotificationBatches(
                        notificationKey,
                        role,
                        userPayload,
                        {
                            type: "system_update",
                            title: notification?.title ?? null,
                            description: notification?.description ?? null,
                            version: notification?.version ?? null,
                            publishAt: notification?.publish_at ?? null,
                        },
                    );

                    await AdminNotification.update(
                        { dispatched_at: new Date() },
                        { where: { uuid: notificationUuid } },
                    );
                    sentNotifications += 1;
                } catch (error: any) {
                    failedNotifications += 1;
                    console.error(
                        `CRON:- publishAdminNotificationsCron failed for notification ${notificationUuid}:`,
                        error?.message ?? error,
                    );
                }
            }

            console.log(`CRON:- publishAdminNotificationsCron completed. Notifications=${notifications.length}, Sent=${sentNotifications}, Skipped=${skippedNotifications}, Failed=${failedNotifications}.`);

            return true;
        } catch (error: any) {
            console.error(
                `CRON:- publishAdminNotificationsCron failed: ${error?.message ?? error}`,
            );
            return false;
        } finally {
            CronController.isAdminNotificationCronRunning = false;
        }
    }

    private getStorageUsedPercentage(usedStorage: number, totalAllowedStorage: number): number {
        if (!Number.isFinite(totalAllowedStorage) || totalAllowedStorage <= 0) {
            return 0;
        }

        const percentage = (usedStorage / totalAllowedStorage) * 100;
        return Number(percentage.toFixed(2));
    }

    public async syncCompanyUsedStorageCron() {
        if (CronController.isCompanyUsedStorageSyncRunning) {
            const message = "Company used storage sync cron is already running.";
            console.log(`CRON:- syncCompanyUsedStorageCron ${message}`);

            return true;
        }

        CronController.isCompanyUsedStorageSyncRunning = true;

        try {
            const companies: any[] = await Company.findAll({
                attributes: ["uuid"],
                raw: true,
                where: {
                    plan_status: "ACTIVE"
                }
            });

            console.log(`CRON:- syncCompanyUsedStorageCron found ${companies.length} companies for used storage sync.`);

            let processedCompanies = 0;
            let updatedCompanies = 0;
            let failedCompanies = 0;
            const failures: { uuid: string; error: string }[] = [];

            for (const company of companies) {
                const companyUuid = String(company?.uuid ?? "").trim();

                if (!companyUuid) {
                    failedCompanies += 1;
                    failures.push({
                        uuid: "",
                        error: "Company uuid is missing.",
                    });
                    continue;
                }

                try {
                    const mediaApiResponse = await MediaApiService.callMediaApi(
                        "get-bucket-size",
                        "POST",
                        { uuid: companyUuid },
                    );

                    await Company.update(
                        {
                            used_storage: mediaApiResponse?.data?.data?.result?.total_size_gb ?? 0,
                        },
                        { where: { uuid: companyUuid } },
                    );

                    processedCompanies += 1;
                    updatedCompanies += 1;
                } catch (error: any) {
                    processedCompanies += 1;
                    failedCompanies += 1;

                    const errorMessage = String(error?.message ?? "Unknown error");
                    console.error(`CRON:- syncCompanyUsedStorageCron failed to sync used storage for company ${companyUuid}: ${errorMessage}`);

                    failures.push({
                        uuid: companyUuid,
                        error: errorMessage,
                    });
                }
            }

            const summary = {
                total_companies: companies.length,
                processed_companies: processedCompanies,
                updated_companies: updatedCompanies,
                failed_companies: failedCompanies,
                failures,
            };

            console.log(`CRON:- syncCompanyUsedStorageCron completed. Total=${summary.total_companies}, Processed=${summary.processed_companies}, Updated=${summary.updated_companies}, Failed=${summary.failed_companies}.`);

            return true;
        } catch (error: any) {
            console.error(`CRON:- syncCompanyUsedStorageCron failed: ${error?.message ?? error}`);

            return false;
        } finally {
            CronController.isCompanyUsedStorageSyncRunning = false;
        }
    }

    public async notifyStorageLimitSocketCron() {
        if (CronController.isStorageLimitSocketNotificationRunning) {
            const message = "Storage limit socket notification cron is already running.";
            console.log(`CRON:- notifyStorageLimitSocketCron ${message}`);

            return true;
        }

        CronController.isStorageLimitSocketNotificationRunning = true;

        try {
            const companies: any[] = await Company.findAll({
                attributes: ["uuid", "db_name", "plan_uuid", "extra_storage_space", "used_storage"],
                raw: true,
                where: {
                    plan_status: "ACTIVE"
                }
            });

            const planUuids = Array.from(new Set(
                companies.map((company) => String(company?.plan_uuid ?? "").trim()).filter((planUuid) => !!planUuid)
            ));

            const plans: any[] = planUuids.length
                ? await Plan.findAll({
                    where: {
                        uuid: {
                            [Op.in]: planUuids,
                        },
                        status: "A"
                    },
                    attributes: ["uuid", "free_storage"],
                    raw: true,
                })
                : [];

            const planStorageByUuid = new Map<string, number>();
            for (const plan of plans) {
                const planUuid = String(plan?.uuid ?? "").trim();
                if (!planUuid) {
                    continue;
                }

                planStorageByUuid.set(planUuid, Number(plan?.free_storage ?? 0));
            }

            let notifiedCompanies = 0;
            let skippedCompanies = 0;
            let failedCompanies = 0;
            const failures: { uuid: string; error: string }[] = [];

            for (const company of companies) {
                const companyUuid = String(company?.uuid ?? "").trim();
                const planUuid = String(company?.plan_uuid ?? "").trim();
                const domain = this.getCompanyDomainFromDbName(company?.db_name);

                if (!companyUuid || !planUuid) {
                    failedCompanies += 1;
                    failures.push({
                        uuid: companyUuid,
                        error: "Company uuid or plan uuid is missing.",
                    });
                    continue;
                }

                if (!planStorageByUuid.has(planUuid)) {
                    failedCompanies += 1;
                    failures.push({
                        uuid: companyUuid,
                        error: "Plan not found for company.",
                    });
                    continue;
                }

                const planFreeStorage = Number(planStorageByUuid.get(planUuid) ?? 0);
                const extraStorageSpace = Number(company?.extra_storage_space ?? 0);
                const totalAllowedStorage = planFreeStorage + extraStorageSpace;
                const usedStorage = Number(company?.used_storage ?? 0);
                const storageUsedPercentage = this.getStorageUsedPercentage(usedStorage, totalAllowedStorage);

                if (!domain || totalAllowedStorage <= 0 || storageUsedPercentage <= 80) {
                    skippedCompanies += 1;
                    continue;
                }

                try {
                    const payload = {
                        socketId: domain,
                        emitter: "storage-limit",
                        data: {
                            total_storage: totalAllowedStorage,
                            used_storage: usedStorage,
                            storage_used_percentage: storageUsedPercentage,
                        },
                    };

                    await SocketApiService.callSocketApi("storage-limit-data", "POST", payload);
                    notifiedCompanies += 1;
                } catch (error: any) {
                    failedCompanies += 1;
                    const errorMessage = String(error?.message ?? "Unknown error");
                    console.error(`CRON:- notifyStorageLimitSocketCron failed to notify storage limit for company ${companyUuid}: ${errorMessage}`);
                    failures.push({
                        uuid: companyUuid,
                        error: errorMessage,
                    });
                }
            }

            const summary = {
                total_companies: companies.length,
                notified_companies: notifiedCompanies,
                skipped_companies: skippedCompanies,
                failed_companies: failedCompanies,
                failures,
            };

            console.log(`CRON:- notifyStorageLimitSocketCron completed. Total=${summary.total_companies}, Notified=${summary.notified_companies}, Skipped=${summary.skipped_companies}, Failed=${summary.failed_companies}.`);

            return true;
        } catch (error: any) {
            console.error(`CRON:- notifyStorageLimitSocketCron failed: ${error?.message ?? error}`);

            return false;
        } finally {
            CronController.isStorageLimitSocketNotificationRunning = false;
        }
    }

    public async sendLowBalanceEmailAlertCron() {
        if (CronController.isLowBalanceEmailAlertRunning) {
            const message = "Low balance email alert cron is already running.";
            console.log(`CRON:- sendLowBalanceEmailAlertCron ${message}`);

            return true;
        }

        CronController.isLowBalanceEmailAlertRunning = true;

        try {
            const users: any[] = await User.findAll({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "auto_recharge_setting",
                    "low_balance_settings",
                ],
                include: [
                    {
                        model: Company,
                        as: "company",
                        required: false,
                        attributes: ["uuid", "name", "amount"],
                    },
                ],
                where: {
                    status: "ACTIVE"
                }
            });

            let processedUsers = 0;
            let alertedUsers = 0;
            let skippedUsers = 0;
            let failedUsers = 0;
            const failures: { uuid: string; error: string }[] = [];

            for (const user of users) {
                const userUuid = String(user?.uuid ?? "").trim();
                processedUsers += 1;

                try {
                    const autoRechargeEnabled = Boolean(user?.auto_recharge_setting?.enabled);
                    const lowBalanceEnabled = Boolean(user?.low_balance_settings?.enabled);
                    const emailSendEnabled = user?.low_balance_settings?.email_send !== false;
                    const alertAmount = Number(user?.low_balance_settings?.on_amount ?? NaN);
                    const companyBalance = Number(user?.company?.amount ?? NaN);

                    if (
                        !user?.email ||
                        autoRechargeEnabled ||
                        !lowBalanceEnabled ||
                        !emailSendEnabled ||
                        !Number.isFinite(alertAmount) ||
                        !Number.isFinite(companyBalance) ||
                        companyBalance > alertAmount
                    ) {
                        skippedUsers += 1;
                        continue;
                    }

                    const formattedBalance = companyBalance.toFixed(2);
                    const formattedAlertAmount = alertAmount.toFixed(2);

                    const notificationPayloadData: any = {
                        type: "low_balance_alert",
                        email_notification: {
                            subject: "Low balance alert",
                            body: 'LOW_BALANCE_NOTIFICATION',
                            template: true,
                            data: {
                                name: `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim(),
                                company_name: user?.company?.name ?? "",
                                current_balance: formattedBalance,
                                alert_amount: formattedAlertAmount,
                            },
                        },
                        socket_notification: null,
                        sms_notification: null,
                    };

                    await SmsController.sendNotification(
                        notificationPayloadData,
                        user.email,
                        null,
                        null,
                        user?.company_uuid ?? user?.company?.uuid ?? null,
                    );

                    await user.update({
                        low_balance_settings: {
                            ...(user?.low_balance_settings ?? {}),
                            email_send: false,
                        },
                    });

                    alertedUsers += 1;
                } catch (error: any) {
                    failedUsers += 1;
                    const errorMessage = String(error?.message ?? "Unknown error");
                    failures.push({
                        uuid: userUuid,
                        error: errorMessage,
                    });
                    console.error(`CRON:- sendLowBalanceEmailAlertCron failed to send low balance alert for user ${userUuid}: ${errorMessage}`);
                }
            }

            const summary = {
                total_users: users.length,
                processed_users: processedUsers,
                alerted_users: alertedUsers,
                skipped_users: skippedUsers,
                failed_users: failedUsers,
                failures,
            };

            console.log(`CRON:- sendLowBalanceEmailAlertCron completed. Total=${summary.total_users}, Processed=${summary.processed_users}, Alerted=${summary.alerted_users}, Skipped=${summary.skipped_users}, Failed=${summary.failed_users}.`);

            return true;
        } catch (error: any) {
            console.error(`CRON:- sendLowBalanceEmailAlertCron failed: ${error?.message ?? error}`);

            return false;
        } finally {
            CronController.isLowBalanceEmailAlertRunning = false;
        }
    }

    private async createFailedStorageBilling(params: {
        companyUuid: string;
        extraStorageSpaceGb: number;
        renewAt: string | null;
        desc: string;
        paidDate: Date;
        perGbPrice?: number;
        totalAmount?: number;
    }): Promise<void> {
        const {
            companyUuid,
            extraStorageSpaceGb,
            renewAt,
            desc,
            paidDate,
            perGbPrice = 0,
            totalAmount = 0,
        } = params;

        await Billing.create({
            bill_no: await CommonHelper.generateUniqueTimeString(),
            user_uuid: null,
            company_uuid: companyUuid,
            type: "Storage Payment",
            mode: "Credit Card",
            desc,
            amount: perGbPrice,
            total_amount: totalAmount,
            status: "Failed",
            ip_address: "0",
            user_agent: null,
            paid_date: paidDate,
            purchase_detail: {
                extra_storage_space_gb: extraStorageSpaceGb,
                renew_at: renewAt,
            },
        });
    }

    public async releaseInactiveDID() {
        try {
            const thirtyDaysAgo = moment().subtract(30, 'days').format('YYYY-MM-DD');

            const expiredCompanies = await Company.findAll({
                where: {
                    plan_expiration_date: {
                        [Op.lt]: thirtyDaysAgo
                    },
                    plan_status: 'EXPIRED'
                },
                attributes: ['uuid', 'db_name']
            });

            if (expiredCompanies.length > 0) {
                for (const company of expiredCompanies) {
                    const getCompanyDid: any = await DIDNumber.findAll({ where: { company_uuid: company?.uuid }, attributes: ['uuid', 'did_number'] });
                    for (let did of getCompanyDid) {
                        await CommonHelper.releaseDidForwarding(company?.db_name, did?.did_number)
                    }
                }
                return "Success";
            } else {
                return "No records found"
            }
        } catch (error: any) {
            console.error(`CRON:- releaseInactiveDID failed: ${error?.message ?? error}`);
        }
        return true;
    }

    private async releaseDidNumberWithRetry(didw: DidwwControllerOwn, didNumber: string, userData: { uuid: string | null; company_uuid: string | null }): Promise<void> {
        const maxAttempts = 3;
        let attempt = 0;
        let lastError: any = null;

        while (attempt < maxAttempts) {
            attempt += 1;
            try {
                await didw.releaseNumber(didNumber, userData);
                return;
            } catch (error: any) {
                lastError = error;
                console.error(`CRON:- releaseDidNumberWithRetry DID release attempt ${attempt}/${maxAttempts} failed for ${didNumber}: ${error?.message}`);
                if (attempt < maxAttempts) {
                    await sleep(2000);
                }
            }
        }

        throw lastError;
    }

    private async releaseDidForwardingForPurge(dbName: string, didNumber: string): Promise<void> {
        const transaction = await sequelize.transaction();

        try {
            const ivrs: string[] = [];
            const didModel: any = await DIDNumber.findOne({
                where: {
                    did_number: didNumber,
                },
                paranoid: false,
                transaction,
            });

            if (!didModel) {
                throw new Error("DID number not found");
            }

            const assignedUserUuid = didModel.user_uuid;

            if (didModel.forward_call_actions && isValidJson(didModel.forward_call_actions)) {
                const { call_handling } = JSON.parse(didModel.forward_call_actions);

                if (call_handling?.business_hours?.type === "IVR" && call_handling.business_hours.value) {
                    ivrs.push(call_handling.business_hours.value);
                }

                if (call_handling?.closed_hours?.type === "IVR" && call_handling.closed_hours.value) {
                    ivrs.push(call_handling.closed_hours.value);
                }
            }

            didModel.forward_call_actions = null;
            didModel.site_uuid = null;
            didModel.user_uuid = null;

            await didModel.save({ transaction });

            if (ivrs.length) {
                await sequelize.query(
                    `UPDATE ${dbName}.ivrs SET did_number = NULL WHERE extension IN (:ivrs)`,
                    {
                        replacements: {
                            ivrs,
                        },
                        transaction,
                    },
                );
            }

            if (assignedUserUuid) {
                const user: any = await User.findOne({
                    where: {
                        uuid: assignedUserUuid,
                    },
                    transaction,
                });

                if (user) {
                    const callForwarding: any = user.call_forwarding ?? {};
                    callForwarding.outgoing_calls = {
                        ...(callForwarding.outgoing_calls ?? {}),
                        default_caller_id: "",
                    };

                    await User.update(
                        {
                            caller_id: null,
                            call_forwarding: callForwarding,
                        },
                        {
                            where: {
                                uuid: user.uuid,
                            },
                            transaction,
                        },
                    );
                }
            }

            await transaction.commit();
        } catch (error: any) {
            await transaction.rollback();
            throw error;
        }
    }

    public async cleanupDeletedDIDNumbersCron() {
        // A number is removed for a stale renewal_date only when the account
        // itself has lapsed. This was one blanket UPDATE: everything 30 days
        // past renewal_date was soft-deleted, and 30 days later released at
        // the carrier and purged - with no regard for whether anyone had ever
        // tried to bill it. Included numbers are never billed, so their date
        // never moved and they aged out on a timer nobody set.
        //
        // Three rules now, and every kept row says why it was kept:
        //   - an included number is never removed for a stale date;
        //   - a number whose company still holds an ACTIVE plan is never
        //     removed. An overdue renewal is a billing problem; taking the
        //     customer's number away is not the way to raise it;
        //   - if the company row cannot be read, nothing is removed. A
        //     number is not destroyed on missing information.
        // (Ported from patch_did_renewal_never_deletes_included.py, 14 Sep 2026.)
        const renewalDateCutoff = moment().subtract(30, "days").format("YYYY-MM-DD");
        const staleRows: any[] = await DIDNumber.findAll({
            where: {
                deleted_at: {
                    [Op.is]: null,
                },
                renewal_date: {
                    [Op.not]: null,
                    [Op.lte]: renewalDateCutoff,
                },
            },
            attributes: ["uuid", "did_number", "type", "company_uuid", "renewal_date"],
        });
        let softDeletedByRenewal = 0;
        let keptIncluded = 0;
        let keptActivePlan = 0;
        let keptUnknownCompany = 0;
        for (const stale of staleRows) {
            if (String(stale.type || "").toUpperCase() === "F") {
                keptIncluded += 1;
                console.log(`CRON:- cleanupDeletedDIDNumbersCron KEEPING included DID ${stale.did_number} (renewal_date ${stale.renewal_date}). Included numbers are not billed and are not removed for a stale date.`);
                continue;
            }
            const staleCompany: any = stale.company_uuid
                ? await Company.findOne({
                    where: { uuid: stale.company_uuid },
                    attributes: ["uuid", "plan_status"],
                })
                : null;
            if (!staleCompany) {
                keptUnknownCompany += 1;
                console.error(`CRON:- cleanupDeletedDIDNumbersCron KEEPING DID ${stale.did_number}: company ${String(stale.company_uuid)} could not be read. Not removing a number on missing information.`);
                continue;
            }
            if (String(staleCompany.plan_status || "").toUpperCase() === "ACTIVE") {
                keptActivePlan += 1;
                console.log(`CRON:- cleanupDeletedDIDNumbersCron KEEPING DID ${stale.did_number}: company ${staleCompany.uuid} plan is ACTIVE. Renewal is overdue, which is a billing problem, not a reason to take the number away.`);
                continue;
            }
            await DIDNumber.update({ deleted_at: new Date() }, { where: { uuid: stale.uuid } });
            softDeletedByRenewal += 1;
            console.log(`CRON:- cleanupDeletedDIDNumbersCron removing DID ${stale.did_number}: renewal_date ${stale.renewal_date} is over 30 days old and company ${staleCompany.uuid} plan_status=${String(staleCompany.plan_status)}.`);
        }

        if (softDeletedByRenewal > 0) {
            console.log(`CRON:- cleanupDeletedDIDNumbersCron marked ${softDeletedByRenewal} DID numbers as deleted because renewal_date is older than 30 days and the account has lapsed.`);
        }
        if (keptIncluded || keptActivePlan || keptUnknownCompany) {
            console.log(`CRON:- cleanupDeletedDIDNumbersCron kept ${keptIncluded} included, ${keptActivePlan} on an active plan, ${keptUnknownCompany} with an unreadable company.`);
        }

        const cutoffDate = moment().subtract(30, "days").toDate();
        const didRows = await DIDNumber.findAll({
            where: {
                deleted_at: {
                    [Op.not]: null,
                    [Op.lte]: cutoffDate,
                },
            },
            paranoid: false,
        });

        console.log(`CRON:- cleanupDeletedDIDNumbersCron found ${didRows.length} soft-deleted DID numbers older than 30 days.`);

        if (!didRows.length) {
            return true;
        }

        const didw = new DidwwControllerOwn();
        let processedCount = 0;
        let failedCount = 0;

        for (const did of didRows) {
            const didNumber = String(did.did_number ?? "").trim();
            if (!didNumber) {
                failedCount += 1;
                console.error(`CRON:- cleanupDeletedDIDNumbersCron skipping DID uuid=${did.uuid} because did_number is empty.`);
                continue;
            }

            if (!did.company_uuid) {
                failedCount += 1;
                console.error(`CRON:- cleanupDeletedDIDNumbersCron skipping DID ${didNumber} because company_uuid is missing.`);
                continue;
            }

            const company = await Company.findOne({
                where: {
                    uuid: did.company_uuid,
                },
                attributes: ["db_name"],
            });

            if (!company?.db_name) {
                failedCount += 1;
                console.error(`CRON:- cleanupDeletedDIDNumbersCron skipping DID ${didNumber} because company db_name was not found.`);
                continue;
            }

            const didSnapshot = did.get({ plain: true }) as any;
            const archivedDidSnapshot = {
                ...didSnapshot,
                did_type: getDidTypeRequestData(didSnapshot?.did_type) ?? "L",
            };
            const authLikePayload = {
                uuid: did.user_uuid ?? did.created_by ?? null,
                company_uuid: did.company_uuid ?? null,
            };

            try {
                await this.releaseDidForwardingForPurge(company.db_name, didNumber);
                await this.releaseDidNumberWithRetry(didw, didNumber, authLikePayload);

                await sequelize.transaction(async (transaction) => {
                    const existingArchivedDid = archivedDidSnapshot?.uuid
                        ? await DeletedDIDNumber.findOne({
                            where: {
                                uuid: archivedDidSnapshot.uuid,
                            },
                            transaction,
                        })
                        : null;

                    if (existingArchivedDid) {
                        await existingArchivedDid.update(archivedDidSnapshot, { transaction });
                    } else {
                        await DeletedDIDNumber.create(archivedDidSnapshot, { transaction });
                    }

                    const destroyWhere = did.uuid ? { uuid: did.uuid } : { id: did.id };
                    await DIDNumber.destroy({
                        where: destroyWhere,
                        force: true,
                        transaction,
                    });
                });

                processedCount += 1;
            } catch (error: any) {
                failedCount += 1;
                console.error(`CRON:- cleanupDeletedDIDNumbersCron failed to archive/purge DID ${didNumber} (uuid=${did.uuid}): ${error?.message}`);
            }
        }

        console.log(`CRON:- cleanupDeletedDIDNumbersCron completed. Processed=${processedCount}, Failed=${failedCount}.`);
        return true;
    }

    public async planInactive() {
        try {
            const sevenDaysAgo = moment().subtract(7, 'days').format('YYYY-MM-DD');

            const expiredCompanies = await Company.findAll({
                where: {
                    plan_expiration_date: {
                        [Op.lt]: sevenDaysAgo
                    },
                    // plan_status: 'EXPIRED'
                },
                attributes: ['uuid', 'db_name']
            });

            let processedCount = 0;
            let failedCount = 0;

            for (const company of expiredCompanies) {
                try {
                    await User.update({ status: 'INACTIVE' }, { where: { company_uuid: company.uuid } });
                    await DeviceSecurity.destroy({ where: { company_uuid: company.uuid } });
                    processedCount += 1;
                } catch (error: any) {
                    failedCount += 1;
                    console.error(`CRON:- planInactive failed for company ${company.uuid}: ${error?.message ?? error}`);
                }
            }

            console.log(`CRON:- planInactive completed. Total=${expiredCompanies.length}, Processed=${processedCount}, Failed=${failedCount}.`);

            const summary = {
                total: expiredCompanies.length,
                processed: processedCount,
                failed: failedCount,
            };
            const message = expiredCompanies.length > 0 ? "Success" : "No records found";

            return message;
        } catch (error: any) {
            console.error(`CRON:- planInactive failed: ${error?.message ?? error}`);

            return false;
        }
    }

    public async azureTtsVoices() {
        type AzureVoicePayload = {
            Name?: string;
            DisplayName?: string;
            LocalName?: string;
            ShortName?: string;
            Gender?: string;
            Locale?: string;
            LocaleName?: string;
            SampleRateHertz?: string | number;
            VoiceType?: string;
            Status?: string;
            VoiceTag?: {
                ModelSeries?: string[];
                Source?: string[];
            };
        };

        const speechKey = String(process.env.AZURE_GLOBAL_SPEECH_KEY ?? "").trim();
        const speechRegion = String(process.env.AZURE_GLOBAL_SPEECH_REGION ?? "").trim();

        try {
            if (!speechKey || !speechRegion) {
                const errorData = {
                    missing: [
                        ...(!speechKey ? ["AZURE_GLOBAL_SPEECH_KEY"] : []),
                        ...(!speechRegion ? ["AZURE_GLOBAL_SPEECH_REGION"] : []),
                    ],
                };

                console.error("azureTtsVoices Azure Speech credentials are not configured.", errorData);

                return false;
            }

            const endpoint = `https://${speechRegion}.tts.speech.microsoft.com/cognitiveservices/voices/list`;
            const { data } = await axios.get(endpoint, {
                headers: {
                    "Ocp-Apim-Subscription-Key": speechKey,
                },
                timeout: 15000,
            });

            const voices = Array.isArray(data) ? (data as AzureVoicePayload[]) : [];
            if (!voices.length) {
                console.error("azureTtsVoices No voice data found from Azure.");

                return false;
            }

            const rowsByShortName = new Map<string, any>();
            voices
                .map((voice: AzureVoicePayload) => {
                    const shortName = String(voice?.ShortName ?? "").trim();
                    if (!shortName) {
                        return null;
                    }

                    return {
                        name: String(voice?.Name ?? "").trim(),
                        display_name: String(voice?.DisplayName ?? "").trim(),
                        local_name: String(voice?.LocalName ?? "").trim(),
                        short_name: shortName,
                        gender: String(voice?.Gender ?? "").trim(),
                        locale: String(voice?.Locale ?? "").trim(),
                        locale_name: String(voice?.LocaleName ?? "").trim(),
                        sample_rate_hertz: Number(voice?.SampleRateHertz ?? 0) || 0,
                        voice_type: String(voice?.VoiceType ?? "").trim(),
                        status: String(voice?.Status ?? "").trim(),
                        voice_tag_model_series: Array.isArray(voice?.VoiceTag?.ModelSeries)
                            ? voice.VoiceTag?.ModelSeries
                            : [],
                        voice_tag_source: Array.isArray(voice?.VoiceTag?.Source)
                            ? voice.VoiceTag?.Source
                            : [],
                    };
                })
                .filter((row): row is NonNullable<typeof row> => Boolean(row))
                .forEach((row) => rowsByShortName.set(row.short_name, row));

            const mappedRows = Array.from(rowsByShortName.values());

            if (!mappedRows.length) {
                console.error("azureTtsVoices No valid voice rows found. ShortName is required.");

                return false;
            }

            await AzureTtsVoice.bulkCreate(mappedRows, {
                updateOnDuplicate: [
                    "name",
                    "display_name",
                    "local_name",
                    "gender",
                    "locale",
                    "locale_name",
                    "sample_rate_hertz",
                    "voice_type",
                    "status",
                    "voice_tag_model_series",
                    "voice_tag_source",
                    "updated_at",
                ],
            });

            const result = {
                total_synced: mappedRows.length,
            };

            console.log(`CRON:- azureTtsVoices completed. Total synced=${result.total_synced}.`);

            return true;
        } catch (error: any) {
            const errorMessage = error?.response?.data?.error?.message
                ?? error?.response?.data?.message
                ?? error?.message
                ?? "Unable to fetch or insert Azure voices";
            console.error(`CRON:- azureTtsVoices failed: ${errorMessage}`);

            return false;
        }
    }

    public async sendMeetingReminderLegacy() {
        try {
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/send-reminder",
                "POST",
            );
            let videoRequestPayload = videoApiResponse?.data?.data?.result ?? null;
            if (videoRequestPayload.length > 0) {
                for (let reminderMeetingObj of videoRequestPayload) {
                    const allUuids = new Set<string>();
                    const inviteeEmail = new Set<string>();
                    const companyUuid = reminderMeetingObj?.companyId ?? null;
                    if (reminderMeetingObj?.creatorId) {
                        allUuids.add(reminderMeetingObj.creatorId);
                    }

                    if (Array.isArray(reminderMeetingObj?.invitees)) {
                        for (const invitee of reminderMeetingObj.invitees) {
                            if (invitee) {
                                inviteeEmail.add(invitee);
                            }
                        }
                    }
                    const reminder_user_uuids = Array.from(allUuids);
                    const invitee_emails = Array.from(inviteeEmail);
                    const getUserWhere: any = {
                        [Op.or]: [
                            { uuid: { [Op.in]: reminder_user_uuids } },
                            { email: { [Op.in]: invitee_emails } }
                        ]
                    };
                    if (companyUuid) {
                        getUserWhere.company_uuid = companyUuid;
                    }

                    let getUser: any = await User.findAll({
                        attributes: ['company_uuid', 'email', 'extension', 'caller_id'],
                        where: getUserWhere
                    });
                    const meetingWebsiteUrl = companyUuid ? await CommonHelper.getWebsiteUrl(companyUuid) : "";
                    const reminderCompany: any = companyUuid
                        ? await Company.findOne({
                            attributes: ['db_name'],
                            where: { uuid: companyUuid }
                        })
                        : null;
                    const domain = reminderCompany?.db_name
                        ? reminderCompany.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".")
                        : "";
                    const existingUserEmails = new Set(getUser.map((user: { email: any; }) => user.email));
                    const getExternalMemberEmails = invitee_emails.filter(email => !existingUserEmails.has(email));

                    for (let email of getExternalMemberEmails) {
                        let notificationPayloadData: any = {
                            type: 'meeting_reminder',
                            email_notification: {
                                subject: 'Upcoming Meeting Reminder',
                                body: 'MEETING_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    meeting_name: reminderMeetingObj?.name,
                                    url: `${meetingWebsiteUrl}/video-meet?meetCode=${reminderMeetingObj?.meetingId}`,
                                }
                            },
                            socket_notification: null,
                            sms_notification: null
                        }

                        SmsController.sendNotification(notificationPayloadData, email, null, null, companyUuid);
                    }

                    for (let user of getUser) {
                        let notificationPayloadData: any = {
                            type: 'meeting_reminder',
                            email_notification: {
                                subject: 'Upcoming Meeting Reminder',
                                body: 'MEETING_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    meeting_name: reminderMeetingObj?.name,
                                    url: `${meetingWebsiteUrl}/video-meet?meetCode=${reminderMeetingObj?.meetingId}`,
                                }
                            },
                            socket_notification: {
                                data: {
                                    domain: domain,
                                    extension: user?.extension,
                                    type: 'meeting_reminder',
                                    from: 'INTERNAL',
                                    didNumber: user?.caller_id,
                                    time: new Date(),
                                    description: `This is a quick reminder that your meeting ${reminderMeetingObj?.name} is scheduled to start soon.`,
                                    payload: reminderMeetingObj
                                }
                            },
                            sms_notification: null
                        }

                        SmsController.sendNotification(notificationPayloadData, user?.email, null, null, companyUuid);
                    }
                }
            }
        } catch (err: any) {
            console.error(`CRON:- sendMeetingReminder failed: ${err?.message}`);
        }

        return true;
    }

    // public async sendEventTaskReminderLegacy() {
    //     try {
    //         const calendarApiResponse = await CalendarApiService.callCalendarApi(
    //             "calendar/event-task/send-reminder",
    //             "POST",
    //         );

    //         let reminderRequestPayload = calendarApiResponse?.data?.data?.result ?? null;

    //         if (reminderRequestPayload.length > 0) {
    //             for (let reminderEventTaskObj of reminderRequestPayload) {

    //                 const allUuids = new Set<string>();
    //                 const inviteeEmail = new Set<string>();
    //                 if (reminderEventTaskObj?.creatorId) {
    //                     if (!reminderEventTaskObj.reminderSentUserUuids.includes(reminderEventTaskObj?.creatorId)) {
    //                         allUuids.add(reminderEventTaskObj.creatorId);
    //                     }
    //                 }

    //                 if (Array.isArray(reminderEventTaskObj?.invitees)) {
    //                     for (const invitee of reminderEventTaskObj.invitees) {

    //                         if (!reminderEventTaskObj.reminderSentUserUuids.includes(invitee?.userId)) {
    //                             if (invitee) {
    //                                 inviteeEmail.add(invitee?.email);
    //                             }
    //                         }
    //                     }
    //                 }
    //                 const reminder_user_uuids = Array.from(allUuids);

    //                 const invitee_emails = Array.from(inviteeEmail);

    //                 let getUser: any = await User.findAll({
    //                     attributes: ['uuid', 'company_uuid', 'email', 'extension', 'caller_id'],
    //                     where: {
    //                         [Op.or]: [
    //                             { uuid: { [Op.in]: reminder_user_uuids } },
    //                             { email: { [Op.in]: invitee_emails } }
    //                         ]
    //                     }
    //                 });
    //                 const existingUserEmails = new Set(getUser.map((user: { email: any; }) => user.email));

    //                 const getExternalMemberEmails = invitee_emails.filter(email => !existingUserEmails.has(email));

    //                 let reminderStatusUpdatePayload: any = { eventTaskId: reminderEventTaskObj?.eventTaskId, userUuids: [] }

    //                 for (let email of getExternalMemberEmails) {

    //                     let notificationPayloadData: any = {
    //                         type: 'event_reminder',
    //                         email_notification: {
    //                             subject: 'Upcoming Event Reminder',
    //                             body: 'EVENT_REMINDER',
    //                             template: true,
    //                             data: {
    //                                 event_name: reminderEventTaskObj?.name,
    //                                 // url: `${getWebsiteUrl}/video-meet?meetCode=${reminderEventTaskObj?.meetingId}`
    //                             }
    //                         },
    //                         socket_notification: null,
    //                         sms_notification: null
    //                     }

    //                     if (reminderEventTaskObj.reminderSentUserUuids?.length === 0) {
    //                         await SmsController.sendNotification(notificationPayloadData, email);
    //                         reminderStatusUpdatePayload.userUuids.push(email);
    //                     }

    //                 }

    //                 for (let user of getUser) {
    //                     let getCompany: any = await Company.findOne({
    //                         attributes: ['db_name'],
    //                         where: { uuid: user?.company_uuid }
    //                     });

    //                     const domain = getCompany.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");

    //                     let socketNotificationMsg: string = "";
    //                     if (reminderEventTaskObj?.mode === 'CALL' && reminderEventTaskObj?.category === 'TASK') {
    //                         socketNotificationMsg = `Reminder: You have a scheduled call with ${reminderEventTaskObj?.contactDetail?.name}(${reminderEventTaskObj?.contactDetail?.phone}) at ${reminderEventTaskObj?.startTimeLocal}`
    //                     } else if (reminderEventTaskObj?.category === 'EVENT') {
    //                         //socketNotificationMsg = `Reminder: Your event ${reminderEventTaskObj?.name} is about to begin shortly.`
    //                         socketNotificationMsg = `Reminder: ${reminderEventTaskObj?.name}.`
    //                     } else if (reminderEventTaskObj?.category === 'TASK') {
    //                         //socketNotificationMsg = `Reminder: Your task ${reminderEventTaskObj?.name} is about to start in a few minutes.`
    //                         socketNotificationMsg = `Reminder: ${reminderEventTaskObj?.name} .`
    //                     }

    //                     let notificationPayloadData: any = {
    //                         type: 'event_reminder',
    //                         email_notification: {
    //                             subject: 'Upcoming Event Reminder',
    //                             body: 'EVENT_REMINDER',
    //                             template: true,
    //                             data: {
    //                                 event_name: reminderEventTaskObj?.name,
    //                                 // url: `${getWebsiteUrl}/video-meet?meetCode=${reminderEventTaskObj?.meetingId}`
    //                             }
    //                         },
    //                         socket_notification: {
    //                             data: {
    //                                 domain: domain,
    //                                 extension: user?.extension,
    //                                 type: (reminderEventTaskObj?.mode == 'CALL') ? 'campaign_callback_scheduled' : 'event_reminder',
    //                                 from: 'INTERNAL',
    //                                 didNumber: user?.caller_id,
    //                                 time: new Date(),
    //                                 description: socketNotificationMsg,
    //                                 category: reminderEventTaskObj?.category,
    //                                 meetingId: reminderEventTaskObj?.meetingId,
    //                                 startUtc: reminderEventTaskObj?.startUtc,
    //                                 contactName: reminderEventTaskObj?.contactDetail?.name,
    //                                 details: {
    //                                     meetingId: reminderEventTaskObj?.meetingId,
    //                                     category: reminderEventTaskObj?.category,
    //                                     startUtc: reminderEventTaskObj?.startUtc,
    //                                     endUtc: reminderEventTaskObj?.startUtc,
    //                                     eventId: reminderEventTaskObj?.eventTaskId,
    //                                     contactName: reminderEventTaskObj?.contactDetail?.name,
    //                                     contactPhone: reminderEventTaskObj?.contactDetail?.phone,
    //                                 },
    //                                 value: reminderEventTaskObj?.contactDetail?.phone,
    //                                 endUtc: reminderEventTaskObj?.endUtc
    //                             }
    //                         },
    //                         sms_notification: null
    //                     }

    //                     await SmsController.sendNotification(notificationPayloadData, user?.email);
    //                     reminderStatusUpdatePayload.userUuids.push(user?.uuid);

    //                 }

    //                 const calendarApiResponse = await CalendarApiService.callCalendarApi(
    //                     "calendar/event-task/update-reminder-status",
    //                     "POST",
    //                     reminderStatusUpdatePayload
    //                 );
    //             }
    //         }
    //     } catch (err: any) {
    //         console.error("CronController ~ sendEventTaskReminder ~ err:", err);
    //     }

    //     return true;
    // }

    public async sendEventTaskReminder() {
        try {
            console.log("CRON:- sendEventTaskReminder started at:", moment().format('YYYY-MM-DD HH:mm:ss'));
            const calendarApiResponse = await CalendarApiService.callCalendarApi(
                "calendar/event-task/send-reminder",
                "POST",
            );

            const reminderRequestPayload = calendarApiResponse?.data?.data?.result ?? [];
            console.log("CRON:- sendEventTaskReminder reminderRequestPayload:", reminderRequestPayload);

            if (!Array.isArray(reminderRequestPayload) || reminderRequestPayload.length === 0) {
                return true;
            }

            for (let reminderEventTaskObj of reminderRequestPayload) {
                const reminderSentUserUuids = Array.isArray(reminderEventTaskObj?.reminderSentUserUuids)
                    ? reminderEventTaskObj.reminderSentUserUuids
                    : [];
                const rawReminderMode = reminderEventTaskObj?.reminderMode;
                const reminderModes = (
                    Array.isArray(rawReminderMode)
                        ? rawReminderMode
                        : typeof rawReminderMode === 'string'
                            ? rawReminderMode.split(',')
                            : []
                ).map((mode: any) => String(mode).trim().toUpperCase()).filter(Boolean);
                const shouldSendEmail = reminderModes.includes('EMAIL');
                const shouldSendNotification = reminderModes.includes('NOTIFICATION');
                const category = String(reminderEventTaskObj?.category ?? '').toUpperCase();
                const isEvent = category === 'EVENT';
                const isTask = category === 'TASK';

                const allUuids = new Set<string>();
                const inviteeEmail = new Set<string>();

                if (reminderEventTaskObj?.creatorId && !reminderSentUserUuids.includes(reminderEventTaskObj.creatorId)) {
                    allUuids.add(reminderEventTaskObj.creatorId);
                }

                if (Array.isArray(reminderEventTaskObj?.invitees)) {
                    for (const invitee of reminderEventTaskObj.invitees) {
                        if (!invitee) {
                            continue;
                        }

                        if (!invitee?.userId || !reminderSentUserUuids.includes(invitee.userId)) {
                            if (invitee?.email) {
                                inviteeEmail.add(invitee.email);
                            }
                        }
                    }
                }

                const reminder_user_uuids = Array.from(allUuids);
                const invitee_emails = Array.from(inviteeEmail);

                let getUser: any = await User.findAll({
                    attributes: ['uuid', 'company_uuid', 'email', 'extension', 'caller_id'],
                    where: {
                        [Op.or]: [
                            { uuid: { [Op.in]: reminder_user_uuids } },
                            { email: { [Op.in]: invitee_emails } }
                        ]
                    }
                });

                const existingUserEmails = new Set(getUser.map((user: { email: any; }) => user.email));
                const getExternalMemberEmails = invitee_emails.filter(email => !existingUserEmails.has(email));

                let reminderStatusUpdatePayload: any = { eventTaskId: reminderEventTaskObj?.eventTaskId, userUuids: [] }
                const fallbackWebsiteUrl = getUser?.[0]?.company_uuid ? await CommonHelper.getWebsiteUrl(getUser[0].company_uuid) : "";

                for (let email of getExternalMemberEmails) {
                    if (!shouldSendEmail || reminderSentUserUuids.length > 0) {
                        continue;
                    }

                    let notificationPayloadData: any = {
                        type: isEvent ? 'meeting_reminder' : 'calendar_task',
                        email_notification: null,
                        socket_notification: null,
                        sms_notification: null
                    }

                    if (isEvent) {
                        notificationPayloadData.email_notification = {
                            subject: 'Upcoming Meeting Reminder',
                            body: 'MEETING_REMINDER_NOTIFICATION',
                            template: true,
                            data: {
                                meeting_name: reminderEventTaskObj?.name,
                                url: `${fallbackWebsiteUrl}/video-meet?meetCode=${reminderEventTaskObj?.meetingId}`,
                            }
                        }
                    } else if (isTask) {
                        notificationPayloadData.email_notification = {
                            subject: 'Upcoming Task Reminder',
                            body: 'TASK_REMINDER_NOTIFICATION',
                            template: true,
                            data: {
                                name: reminderEventTaskObj?.name,
                                description: reminderEventTaskObj?.description,
                                startUtc: moment(reminderEventTaskObj?.startTime).format('YYYY-MM-DD HH:mm:ss'),
                                status: reminderEventTaskObj?.status ?? null,
                                support_email: process.env.SUPPORT_EMAIL ?? "support@example.com",
                                year: new Date().getFullYear()
                            }
                        }
                    }

                    if (!notificationPayloadData.email_notification) {
                        continue;
                    }

                    await SmsController.sendNotification(notificationPayloadData, email);
                    reminderStatusUpdatePayload.userUuids.push(email);
                }

                for (let user of getUser) {
                    let getCompany: any = await Company.findOne({
                        attributes: ['db_name'],
                        where: { uuid: user?.company_uuid }
                    });

                    const domain = getCompany?.db_name
                        ? getCompany.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".")
                        : "";
                    const getWebsiteUrl = user?.company_uuid ? await CommonHelper.getWebsiteUrl(user.company_uuid) : "";
                    let notificationPayloadData: any = {
                        type: isEvent ? 'meeting_reminder' : 'calendar_task',
                        email_notification: null,
                        socket_notification: null,
                        sms_notification: null
                    }

                    if (isEvent) {
                        if (shouldSendEmail) {
                            notificationPayloadData.email_notification = {
                                subject: 'Upcoming Meeting Reminder',
                                body: 'MEETING_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    meeting_name: reminderEventTaskObj?.name,
                                    url: `${getWebsiteUrl}/video-meet?meetCode=${reminderEventTaskObj?.meetingId}`,
                                }
                            }
                        }

                        if (shouldSendNotification) {
                            notificationPayloadData.socket_notification = {
                                data: {
                                    domain: domain,
                                    extension: user?.extension,
                                    type: 'meeting_reminder',
                                    from: 'INTERNAL',
                                    didNumber: user?.caller_id,
                                    time: new Date(),
                                    description: `This is a quick reminder that your meeting ${reminderEventTaskObj?.name} is scheduled to start soon.`,
                                    payload: reminderEventTaskObj
                                }
                            }
                        }
                    } else if (isTask) {
                        if (shouldSendEmail) {
                            notificationPayloadData.email_notification = {
                                subject: 'Upcoming Task Reminder',
                                body: 'TASK_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    name: reminderEventTaskObj?.name,
                                    description: reminderEventTaskObj?.description,
                                    startUtc: moment(reminderEventTaskObj?.startTime).format('YYYY-MM-DD HH:mm:ss'),
                                    status: reminderEventTaskObj?.status ?? null,
                                    support_email: process.env.SUPPORT_EMAIL ?? "support@example.com",
                                    year: new Date().getFullYear()
                                }
                            }
                        }

                        if (shouldSendNotification) {
                            let description = `This is a quick reminder that your event ${reminderEventTaskObj?.name} is scheduled at ${reminderEventTaskObj?.startTimeLocal}.`;

                            if (reminderEventTaskObj?.mode === 'CALL') {
                                description = `You have a scheduled call with ${reminderEventTaskObj?.contactDetail?.name} (${reminderEventTaskObj?.contactDetail?.phone}) at ${reminderEventTaskObj?.startTimeLocal}`;
                            }

                            notificationPayloadData.socket_notification = {
                                data: {
                                    domain: domain,
                                    extension: user?.extension,
                                    type: 'calendar_task',
                                    from: 'INTERNAL',
                                    didNumber: user?.caller_id,
                                    time: new Date(),
                                    description: description,
                                    category: reminderEventTaskObj?.category ?? null,
                                    startUtc: moment(reminderEventTaskObj?.startTime).format('YYYY-MM-DD HH:mm:ss'),
                                    eventTaskId: reminderEventTaskObj?._id
                                }
                            }
                        }
                    }

                    if (!notificationPayloadData.email_notification && !notificationPayloadData.socket_notification) {
                        continue;
                    }

                    await SmsController.sendNotification(notificationPayloadData, user?.email, null, null, user?.company_uuid ?? null);
                    reminderStatusUpdatePayload.userUuids.push(user?.uuid);
                }

                await CalendarApiService.callCalendarApi(
                    "calendar/event-task/update-reminder-status",
                    "POST",
                    reminderStatusUpdatePayload
                );
            }
        } catch (err: any) {
            console.error("CRON:- sendEventTaskReminder failed:", err);
        }

        return true;
    }

    public async renewPlanCron() {
        try {
            const today = formatDate();
            const companyResult = await Company.findAll({
                attributes: [
                    'uuid', 'db_name', 'plan_uuid', 'licenses', 'plan_duration', 'stripe_token', 'amount', 'plan_expiration_date',
                    [literal('DATEDIFF(CURDATE(), plan_expiration_date)'), 'DiffDate']
                ],
                where: {
                    plan_status: {
                        [Op.in]: ['ACTIVE', 'EXPIRED']
                    },
                    plan_expiration_date: {
                        [Op.lte]: today
                    }
                },
                raw: true
            });

            if (companyResult.length) {
                const todayDate = new Date(moment().format("YYYY-MM-DD"));
                for (let company of companyResult) {
                    let billingPayload = {
                        bill_no: await CommonHelper.generateUniqueTimeString(),
                        user_uuid: null,
                        company_uuid: company.uuid,
                        type: 'Plan Payment',
                        mode: 'Credit Card',
                        amount: 0,
                        total_amount: 0,
                        status: 'Failed',
                        ip_address: "0",
                        user_agent: null,
                        paid_date: todayDate,
                    };

                    try {
                        const invokeLicensesRequestCount = await CompanyLicense.count({ where: { company_uuid: company?.uuid, is_license_revoked: 1 } });
                        if (invokeLicensesRequestCount > 0) {
                            const [affectedRows] = await Company.update({ licenses: Sequelize.literal(`licenses - ${invokeLicensesRequestCount}`) },
                                { where: { uuid: company?.uuid } });

                            if (affectedRows > 0) {
                                await sequelize.transaction(async (t) => {
                                    try {
                                        // Check only user license and only delete user license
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
                                                // const didDetail = await DIDNumber.findAll({ where: { user_uuid: { [Op.in]: userUuids }, attribute: ["user_uuid"] } });
                                                // for (let detail of didDetail) {
                                                //     if (detail.did_number) await CommonHelper.releaseDidForwarding(company?.db_name, detail.did_number)
                                                // }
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

                                        // Check only license and only delete license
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
                                            const licensesUuids = revokedOnlyLicenses[0].uuids.split(',').filter((u: string) => u && u.trim() !== '');

                                            await CompanyLicense.destroy({
                                                where: {
                                                    company_uuid: company?.uuid,
                                                    uuid: { [Op.in]: licensesUuids },
                                                    is_license_revoked: 1
                                                },
                                                force: true,
                                                transaction: t
                                            });
                                        }
                                    } catch (err) {
                                        console.error(`CRON:- renewPlanCron transaction error for company ${company.uuid}:`, err);
                                        // Optionally, you could handle specific types of errors here
                                    }
                                });
                            }
                        }

                        // check request plan
                        const checkPlanRequest: any = await RequestPlan.findOne({ where: { company_uuid: company?.uuid }, attributes: ['uuid', 'plan_uuid', 'action_type', 'duration'] });

                        let plan_uuid = company?.plan_uuid;
                        let plan_duration = company?.plan_duration;

                        if (checkPlanRequest && checkPlanRequest?.action_type === 'CANCEL') {
                            // Deactivating user and company here
                            await Company.update({ plan_status: 'EXPIRED' }, { where: { uuid: company?.uuid } });
                            await User.update({ status: 'INACTIVE' }, { where: { company_uuid: company?.uuid } });
                            await DeviceSecurity.destroy({ where: { company_uuid: company?.uuid } });
                        } else {
                            if (checkPlanRequest) {
                                plan_uuid = checkPlanRequest?.plan_uuid;
                                plan_duration = checkPlanRequest?.duration;
                            }

                            const plan: any = await Plan.findOne({ where: { uuid: plan_uuid } });

                            // const free_did = await DIDNumber.findAll({
                            //     where: { company_uuid: company?.uuid, user_uuid: null, type: 'F' }
                            // });

                            // if (free_did.length > plan?.licenses) {
                            //     let remove_did_count = (free_did.length - plan?.licenses);
                            //     let index = 0;
                            //     for (let detail of free_did) {
                            //         if (index === remove_did_count) break;
                            //         if (detail.did_number) await CommonHelper.releaseDidForwarding(company?.db_name, detail.did_number)
                            //         index++;
                            //     }
                            // }

                            const getLatestCompanyDetail: any = await Company.findOne({ where: { uuid: company?.uuid } });
                            const card = await Card.findOne({ where: { company_uuid: company?.uuid, is_primary: 1 } });

                            let licenses = getLatestCompanyDetail?.licenses as number;
                            // Check plan type
                            let plan_cost_obj: any;
                            if (getLatestCompanyDetail?.is_trial === 'Y') {
                                plan_cost_obj = typeof getLatestCompanyDetail?.purchase_plan_detail === 'string'
                                    ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                                    : getLatestCompanyDetail?.purchase_plan_detail;
                            } else {
                                /* Charge what they bought, for as long as they are on it.
                                   Editing a plan in super-admin used to reprice every company
                                   already on it at their next renewal. A trial already honoured
                                   the price stored at purchase; a paid renewal now does too,
                                   unless the company has since changed plan or billing cycle. */
                                const DURATION_TYPE: Record<number, string> = { 1: "MONTHLY", 3: "QUARTERLY", 6: "SIX_MONTH", 12: "YEARLY" };
                                let bought: any = null;
                                try {
                                    bought = typeof getLatestCompanyDetail?.purchase_plan_detail === "string"
                                        ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                                        : getLatestCompanyDetail?.purchase_plan_detail;
                                } catch (e) {
                                    bought = null;
                                }
                                const samePlan = bought && String(bought.plan_uuid || "") === String(plan_uuid || "");
                                const sameCycle = bought && String(bought.type || "") === DURATION_TYPE[Number(plan_duration)];
                                const priced = bought && Number(bought.original_price) >= 0;
                                if (samePlan && sameCycle && priced) {
                                    plan_cost_obj = bought;
                                    console.log(`CRON:- renewPlanCron company ${company?.uuid} charged its purchased price (${bought.type} ${bought.original_price}), not the plan's current price.`);
                                } else {
                                    plan_cost_obj = await CommonHelper.planPricing(plan_uuid, licenses, plan_duration);
                                }
                            }

                            if (card) {
                                const days_diff = company?.DiffDate as number;
                                let uuid = company?.uuid as string;
                                let plan_uuid = plan?.uuid as string;
                                let amount = company.amount;
                                let payment_method_id = card?.payment_method_id as string;
                                let customerId = company.stripe_token;
                                let currency = 'USD';
                                let plan_expiration_date_value = company?.plan_expiration_date || null;

                                // Calculate tax
                                let taxResponse = await CommonHelper.calculatePlanTax(plan_uuid, getLatestCompanyDetail.uuid, licenses, getLatestCompanyDetail.plan_duration, getLatestCompanyDetail.address, getLatestCompanyDetail.country, getLatestCompanyDetail.city, getLatestCompanyDetail.state, getLatestCompanyDetail.postal_code, plan_cost_obj, 'RENEWAL');
                                let total_cost = taxResponse?.total_cost;

                                const stripeDetails = await CommonHelper.getStripeDetails(company?.uuid as string);
                                const stripe = new Stripe(stripeDetails.stripe_secret_key);
                                let paymentMethod = await stripe.paymentMethods.retrieve(payment_method_id);

                                if (!paymentMethod) { continue; }
                                const isAlreadyAttached = paymentMethod.customer !== null;

                                if (isAlreadyAttached && paymentMethod.customer !== customerId) {
                                    await Billing.create({
                                        ...billingPayload,
                                        amount: plan_cost_obj?.original_price,
                                        total_amount: plan_cost_obj?.original_price,
                                        desc: "This payment method is already attached to a different customer.",
                                    });
                                    console.log("CRON:- renewPlanCron this payment method is already attached to a different customer.");
                                    continue;
                                }

                                let totalCostFinal = Number((total_cost * 100).toFixed(2));
                                const planRenewIdempotencyKey = `plan-renew-${company?.uuid}-${plan_uuid}-${plan_duration}-${licenses}-${totalCostFinal}-${today}`;

                                const paymentRequest = await createPaymentIntent(
                                    totalCostFinal,
                                    currency,
                                    customerId as string,
                                    paymentMethod.id,
                                    {
                                        purpose: 'Plan Renew',
                                        user_id: card?.user_uuid,
                                        triggered_by: 'plan_renew',
                                        plan_uuid: plan_uuid,
                                        company_uuid: company?.uuid,
                                        company_id: company?.uuid,
                                        plan_duration: plan_duration as number,
                                        licenses: licenses,
                                        plan_cost_obj: JSON.stringify(plan_cost_obj),
                                        planActualAmount: plan_cost_obj?.original_price,
                                        totalAmount: total_cost,
                                        ip_address: null,
                                        user_agent: null,
                                        tax_calculation_id: taxResponse?.tax_calculation_id,
                                        tax_amount: taxResponse?.tax_amount,
                                        tax_percentage: taxResponse?.tax_percentage,
                                        tax_detail: JSON.stringify(taxResponse),
                                        notification_message: `Your plan has been renewed successfully. An amount of $${total_cost} has been deducted from your card ending with ********${paymentMethod?.card?.last4}.`
                                    },
                                    company?.uuid as string,
                                    true,
                                    {
                                        idempotencyKey: planRenewIdempotencyKey,
                                    },
                                );

                                if (!paymentRequest?.success) {
                                    await Billing.create({
                                        ...billingPayload,
                                        amount: plan_cost_obj?.original_price,
                                        total_amount: total_cost,
                                        desc: `Plan renewal failed: ${String(paymentRequest?.message ?? "Unknown payment error")}`,
                                    });

                                    if (days_diff >= 2) {
                                        await User.update({ status: 'INACTIVE' }, { where: { company_uuid: uuid } });
                                        await Company.update({ plan_status: 'INACTIVE' }, { where: { uuid: uuid } });
                                    }
                                    continue;
                                }

                                const paymentIntent = paymentRequest.data as Stripe.PaymentIntent;

                                if (paymentIntent.status === "succeeded") {
                                    await Company.update(
                                        CommonHelper.getPlanAiFreeMinutes(plan, Number(plan_duration)),
                                        { where: { uuid: company.uuid } },
                                    );

                                    if (checkPlanRequest && (checkPlanRequest?.action_type === 'UPGRADE' || checkPlanRequest?.action_type === 'DOWNGRADE')) {
                                        await DeviceSecurity.destroy({ where: { company_uuid: company.uuid } });
                                        await RequestPlan.destroy({ where: { company_uuid: company.uuid } });
                                    }
                                    console.log(`CRON:- renewPlanCron company ${company?.uuid} has renewed successfully.`);
                                    /* Add-ons held on the plan renew on the same card, as their own charge. */
                                    await chargeHeldAddons({ company: getLatestCompanyDetail ?? company, paymentMethod, customerId: customerId as string, today, plan_duration: Number(plan_duration), userUuid: card?.user_uuid });
                                } else {
                                    if (days_diff >= 2) {
                                        await User.update({ status: 'INACTIVE' }, { where: { company_uuid: uuid } });
                                        await Company.update({ plan_status: 'INACTIVE' }, { where: { uuid: uuid } });
                                    }
                                }
                            } else {
                                await Billing.create({
                                    ...billingPayload,
                                    amount: plan_cost_obj?.original_price,
                                    total_amount: plan_cost_obj?.original_price,
                                    desc: "Renewal skipped - no card",
                                });
                                console.log(`CRON:- renewPlanCron company ${company?.uuid} has no card.`);
                            }
                        }
                    } catch (err: any) {
                        await Billing.create({
                            ...billingPayload,
                            desc: `Error processing company ${company?.uuid}: ${err?.message}`,

                        });
                        console.error(`CRON:- renewPlanCron error processing company ${company?.uuid}:`, err?.message);
                        // Continue to the next iteration even if there's an error
                    }
                }
            }
        } catch (err: any) {
            console.error("CRON:- renewPlanCron failed:", err?.message);
        }

        return true;
    }

    public async didPlanRenewalCron() {
        try {
            const today = formatDate();
            const didResult: any = await DIDNumber.findAll({
                where: {
                    renewal_date: {
                        [Op.lte]: today
                    }
                },
                attributes: ['uuid', 'did_number', 'renewal_date', 'monthly_cost', 'company_uuid', 'type']
            });
            console.log(`CRON:- didPlanRenewalCron found ${didResult.length} DIDs that require renewal.`);

            if (!didResult.length) {
                console.log("CRON:- didPlanRenewalCron no DIDs to renew today.");
                return true;
            }

            for (let did of didResult) {
                try {
                    // 3️⃣ Fetch company
                    const company: any = await Company.findOne({
                        where: { uuid: did?.company_uuid },
                        attributes: ['uuid', 'plan_uuid', 'stripe_token', 'plan_status', 'plan_expiration_date']
                    });

                    if (!company) {
                        console.log("CRON:- didPlanRenewalCron company not found. Skipping DID.");
                        continue;
                    }

                    // Included numbers renew with the plan, at no charge.
                    //
                    // This used to sit below the primary-card lookup and simply
                    // `continue`. Nothing else advances renewal_date - only the
                    // did_renew Stripe webhook does - so an included number kept the
                    // date its purchase gave it, and cleanupDeletedDIDNumbersCron
                    // soft-deletes anything 30 days past renewal_date. Every number
                    // handed out with a licence was on a timer nobody set.
                    //
                    // While the plan is ACTIVE the date follows the plan's own expiry
                    // and is never nearer than 30 days out, so the deletion window
                    // cannot be reached. If the plan is not ACTIVE the date is left
                    // alone on purpose: that is the one case where a number should age
                    // out, and it does so through the guard in
                    // cleanupDeletedDIDNumbersCron, which can say why.
                    // (Ported from patch_did_renewal_never_deletes_included.py, 14 Sep 2026.)
                    if (String(did?.type || "").toUpperCase() === "F") {
                        const planStatus = String(company?.plan_status || "").toUpperCase();
                        if (planStatus !== "ACTIVE") {
                            console.log(`CRON:- didPlanRenewalCron included DID ${did?.did_number} NOT extended: company ${company.uuid} plan_status=${planStatus || "unknown"}. Held, not billed, not purged while the account is unresolved.`);
                            continue;
                        }
                        const includedFloor = moment().add(30, "days");
                        const includedPlanEnd = company?.plan_expiration_date ? moment(company.plan_expiration_date) : null;
                        const includedNext = (includedPlanEnd && includedPlanEnd.isValid() && includedPlanEnd.isAfter(includedFloor))
                            ? includedPlanEnd
                            : includedFloor;
                        await DIDNumber.update({ renewal_date: includedNext.format("YYYY-MM-DD") }, { where: { uuid: did?.uuid } });
                        console.log(`CRON:- didPlanRenewalCron included DID ${did?.did_number} renewed with the plan to ${includedNext.format("YYYY-MM-DD")} at no charge.`);
                        continue;
                    }

                    // 4️⃣ Fetch Primary Card
                    const card = await Card.findOne({
                        where: { company_uuid: company?.uuid, is_primary: 1 }
                    });

                    if (!card) {
                        console.log(`CRON:- didPlanRenewalCron no primary card found for company: ${company?.uuid} `);
                        continue;
                    }

                    let did_duration = 1; // monthly
                    let payment_method_id = card?.payment_method_id;
                    let customerId = company.stripe_token;
                    let currency = "USD";
                    let did_cost = did?.monthly_cost;

                    // type "F" is handled above, before the card lookup. What reaches
                    // here is a paid number, so a zero or missing price is a data
                    // fault rather than a free number: advance the date and charge
                    // nothing, instead of sending Stripe an empty charge and leaving
                    // the row to age into the deletion window.
                    if (!(Number(did_cost) > 0)) {
                        const zeroCostRenewal = moment().add(30, "days").format("YYYY-MM-DD");
                        await DIDNumber.update({ renewal_date: zeroCostRenewal }, { where: { uuid: did?.uuid } });
                        console.log(`CRON:- didPlanRenewalCron DID ${did?.did_number} has monthly_cost ${String(did_cost)}; nothing to bill. Renewal date moved to ${zeroCostRenewal}.`);
                        continue;
                    }

                    const stripeDetails = await CommonHelper.getStripeDetails(company?.uuid as string);
                    const stripe = new Stripe(stripeDetails.stripe_secret_key);

                    const paymentMethod = await stripe.paymentMethods.retrieve(payment_method_id);

                    if (!paymentMethod) {
                        console.log("CRON:- didPlanRenewalCron payment method not found.");
                        continue;
                    }

                    const isAlreadyAttached = paymentMethod.customer !== null;
                    if (isAlreadyAttached && paymentMethod.customer !== customerId) {
                        console.log("CRON:- didPlanRenewalCron payment method is attached to a different customer.");
                    }

                    const idempotencyKey = `did-renew-${did?.uuid}-${today}`;

                    const paymentRequest = await createPaymentIntent(
                        did_cost * 100,
                        currency,
                        customerId,
                        paymentMethod.id,
                        {
                            purpose: 'DID Renew',
                            user_id: card?.user_uuid,
                            triggered_by: 'did_renew',
                            did_uuid: did?.uuid,
                            did_number: did?.did_number,
                            company_uuid: company?.uuid,
                            did_duration,
                            planActualAmount: did_cost,
                            totalAmount: did_cost,
                            ip_address: null,
                            user_agent: null,
                            notification_message: `Your DID renewal number ${did?.did_number} was successful.A charge of $${Number(did_cost).toFixed(2)} was applied to the card ending with ${paymentMethod?.card?.last4}.`
                        },
                        company?.uuid as string,
                        true,
                        {
                            idempotencyKey,
                        },
                    );

                    if (!paymentRequest?.success) {
                        console.log(`CRON:- didPlanRenewalCron DID renewal failed for DID ${did.uuid}: ${String(paymentRequest?.message ?? "Unknown payment error")}`);
                        continue;
                    }

                    const paymentIntent = paymentRequest.data as Stripe.PaymentIntent;

                    if (paymentIntent.status === "succeeded") {
                        console.log(`CRON:- didPlanRenewalCron SUCCESS: DID ${did.uuid} renewed for company ${company.uuid}`);
                    } else {
                        console.log(`CRON:- didPlanRenewalCron payment did not succeed for DID ${did.uuid}. Status: ${paymentIntent.status}`);
                    }

                } catch (err: any) {
                    console.error("CRON:- didPlanRenewalCron error processing DID renewal:", err?.message);
                    continue; // continue with next DID
                }
            }
            console.log("CRON:- didPlanRenewalCron completed");
        } catch (err: any) {
            console.error("CRON:- didPlanRenewalCron failed:", err?.message);
        }
        return true;
    }

    public async renewExtraStorageCron() {
        const todayMoment = moment().startOf("day");
        const today = todayMoment.format("YYYY-MM-DD");
        const nextMonthStartDate = moment().add(1, "months").startOf("month").format("YYYY-MM-DD");

        // One-time backfill for old records:
        // if extra storage exists but renew date is missing, initialize renewal to next month 1st day.
        const [backfilledRows] = await Company.update(
            { extra_storage_renew_at: nextMonthStartDate },
            {
                where: {
                    extra_storage_space: { [Op.gt]: 0 },
                    extra_storage_renew_at: { [Op.is]: null },
                },
            },
        );

        if (backfilledRows > 0) {
            console.log(`CRON:- renewExtraStorageCron backfilled extra_storage_renew_at for ${backfilledRows} companies to ${nextMonthStartDate}.`);
        }

        const companies: any[] = await Company.findAll({
            where: {
                extra_storage_space: { [Op.gt]: 0 },
                extra_storage_renew_at: {
                    [Op.lte]: today,
                    [Op.ne]: null,
                },
            },
            attributes: ["uuid", "plan_uuid", "stripe_token", "extra_storage_space", "extra_storage_renew_at"],
            raw: true,
        });

        console.log(`CRON:- renewExtraStorageCron found ${companies.length} companies for extra storage renewal.`);

        if (!companies.length) {
            return true;
        }

        for (const company of companies) {
            const companyUuid = String(company?.uuid ?? "").trim();
            const renewDate = moment(String(company?.extra_storage_renew_at ?? ""), "YYYY-MM-DD", true).startOf("day");
            const extraStorageSpaceGb = Number(company?.extra_storage_space ?? 0);
            const paidDate = new Date(today);
            const renewAt = company?.extra_storage_renew_at ?? null;

            try {
                if (!companyUuid || !renewDate.isValid() || extraStorageSpaceGb <= 0) {
                    continue;
                }

                const graceDate = renewDate.clone().add(7, "days").startOf("day");
                const graceDateString = graceDate.format("YYYY-MM-DD");
                const nextRenewDate = renewDate.clone().add(1, "months").startOf("month").format("YYYY-MM-DD");

                if (todayMoment.isAfter(graceDate, "day")) {
                    await Company.update(
                        {
                            extra_storage_space: 0,
                            extra_storage_renew_at: null,
                        },
                        { where: { uuid: companyUuid } },
                    );
                    await this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: `Extra storage removed after grace period (${graceDateString}).`,
                        paidDate,
                    });
                    continue;
                }

                const plan: any = await Plan.findOne({
                    where: { uuid: company?.plan_uuid },
                    attributes: ["uuid", "per_gb_price"],
                });

                if (!plan) {
                    await this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: "Extra storage renewal skipped - plan not found.",
                        paidDate,
                    });
                    continue;
                }

                const perGbPrice = Number(plan?.per_gb_price ?? 0);
                const totalAmount = Number((extraStorageSpaceGb * perGbPrice).toFixed(2));
                const chargeAmountInCents = Math.round(totalAmount * 100);

                if (!Number.isFinite(chargeAmountInCents) || chargeAmountInCents <= 0) {
                    await this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: "Extra storage renewal skipped - invalid amount.",
                        paidDate,
                        perGbPrice,
                        totalAmount,
                    });
                    continue;
                }

                const customerId = String(company?.stripe_token ?? "").trim();
                if (!customerId) {
                    await this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: "Extra storage renewal skipped - payment customer not found.",
                        paidDate,
                        perGbPrice,
                        totalAmount,
                    });
                    continue;
                }

                const card: any = await Card.findOne({
                    where: { company_uuid: companyUuid, is_primary: 1 },
                    attributes: ["user_uuid", "payment_method_id"],
                });

                const paymentMethodId = String(card?.payment_method_id ?? "").trim();
                if (!paymentMethodId) {
                    await this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: "Extra storage renewal skipped - no primary card.",
                        paidDate,
                        perGbPrice,
                        totalAmount,
                    });
                    continue;
                }

                const paymentRequest = await createPaymentIntent(
                    chargeAmountInCents,
                    "usd",
                    customerId,
                    paymentMethodId,
                    {
                        purpose: "renew_extra_storage",
                        triggered_by: "extra_storage_renew",
                        user_id: card?.user_uuid ?? null,
                        company_uuid: companyUuid,
                        company_id: companyUuid,
                        extra_storage_space_gb: extraStorageSpaceGb,
                        amount: perGbPrice,
                        per_gb_price: perGbPrice,
                        totalAmount,
                        current_extra_storage_renew_at: renewDate.format("YYYY-MM-DD"),
                        next_extra_storage_renew_at: nextRenewDate,
                        grace_end_at: graceDateString,
                        notification_message: `Extra storage renewed successfully for ${extraStorageSpaceGb}GB.`,
                    },
                    companyUuid,
                    true,
                    {
                        idempotencyKey: `extra-storage-renew-${companyUuid}-${extraStorageSpaceGb}-${chargeAmountInCents}-${today}`,
                    },
                );

                if (!paymentRequest?.success) {
                    await this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: `Extra storage renewal failed: ${String(paymentRequest?.message ?? "Unknown payment error")}`,
                        paidDate,
                        perGbPrice,
                        totalAmount,
                    });
                    continue;
                }
            } catch (error: any) {
                await this.createFailedStorageBilling({
                    companyUuid,
                    extraStorageSpaceGb,
                    renewAt,
                    desc: `Error processing extra storage renewal for company ${companyUuid}: ${error?.message}`,
                    paidDate,
                });
                console.error(`CRON:- renewExtraStorageCron error processing extra storage renewal for company ${companyUuid}:`, error?.message);
            }
        }

        return true;
    }

}
