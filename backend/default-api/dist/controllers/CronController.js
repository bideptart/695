"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const User_1 = __importDefault(require("../models/User"));
const BaseController_1 = __importDefault(require("./BaseController"));
const database_1 = require("../config/database");
const stripe_1 = __importDefault(require("stripe"));
const Company_1 = __importDefault(require("../models/Company"));
const sequelize_1 = require("sequelize");
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const moment_1 = __importDefault(require("moment"));
const Plan_1 = __importDefault(require("../models/Plan"));
const Card_1 = __importDefault(require("../models/Card"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const Billing_1 = __importDefault(require("../models/Billing"));
const VideoApiService_1 = require("../services/VideoApiService");
const SmsController_1 = require("./SmsController");
const CalendarApiService_1 = require("../services/CalendarApiService");
const CompanyLicense_1 = __importDefault(require("../models/CompanyLicense"));
const utils_1 = require("../utils");
const commonUtils_1 = require("../utils/commonUtils");
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const DeletedDIDNumber_1 = __importDefault(require("../models/DeletedDIDNumber"));
const RequestPlan_1 = __importDefault(require("../models/RequestPlan"));
const axios_1 = __importDefault(require("axios"));
const stripeHelper_1 = require("../helpers/stripeHelper");
const AddonRenewal_1 = require("../helpers/AddonRenewal");
const DidwwControllerOwn_1 = __importDefault(require("./DID/DidwwControllerOwn"));
/*MCM_FAX_SETTLEMENT_V1*/
const TelnyxService_1 = require("../services/TelnyxService");
const faxSettlement = require("../helpers/faxSettlement");
/*MCM_FAX_RELEASE_V2*/
const faxCarrier = require("../helpers/faxCarrier");
/*MCM_NUMBERS_ROUND3_V1*/
const numbersRound3 = require("../helpers/numbersRound3");
const numbersRound3Store = require("../helpers/numbersRound3Store");
const voiceCarrier = require("../helpers/voiceCarrier");
const AzureTtsVoice_1 = __importDefault(require("../models/AzureTtsVoice"));
const MediaApiService_1 = require("../services/MediaApiService");
const SocketApiService_1 = require("../services/SocketApiService");
const CRMApiService_1 = require("../services/CRMApiService");
const AlertService_1 = require("../services/alerts/AlertService");
const QueueAlertService_1 = require("../services/alerts/QueueAlertService");
const AdminNotification_1 = __importDefault(require("../models/Admin/AdminNotification"));
const ADMIN_NOTIFICATION_BATCH_SIZE = 100;
class CronController extends BaseController_1.default {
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
    getRecipientsByCompany(recipients) {
        var _a;
        const recipientsByCompany = new Map();
        for (const recipient of recipients) {
            const companyRecipients = (_a = recipientsByCompany.get(recipient.companyUuid)) !== null && _a !== void 0 ? _a : [];
            companyRecipients.push(recipient);
            recipientsByCompany.set(recipient.companyUuid, companyRecipients);
        }
        return recipientsByCompany;
    }
    sendAdminNotificationBatches(notificationKey, role, recipients, notification) {
        return __awaiter(this, void 0, void 0, function* () {
            if (role === "GLOBAL") {
                const recipientsByCompany = this.getRecipientsByCompany(recipients);
                for (const companyRecipients of recipientsByCompany.values()) {
                    for (let start = 0; start < companyRecipients.length; start += ADMIN_NOTIFICATION_BATCH_SIZE) {
                        const users = companyRecipients.slice(start, start + ADMIN_NOTIFICATION_BATCH_SIZE);
                        yield SocketApiService_1.SocketApiService.callSocketApi("admin-notification", "POST", {
                            adminNotificationUuid: notificationKey,
                            role,
                            users,
                            notification,
                            emitAfterPersist: start + ADMIN_NOTIFICATION_BATCH_SIZE >= companyRecipients.length,
                        });
                    }
                }
                return;
            }
            for (let start = 0; start < recipients.length; start += ADMIN_NOTIFICATION_BATCH_SIZE) {
                yield SocketApiService_1.SocketApiService.callSocketApi("admin-notification", "POST", {
                    adminNotificationUuid: notificationKey,
                    role,
                    users: recipients.slice(start, start + ADMIN_NOTIFICATION_BATCH_SIZE),
                    notification,
                });
            }
        });
    }
    ingestAutoRechargeFailureAlert(user, payload) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
        const userUuid = String((_a = user === null || user === void 0 ? void 0 : user.uuid) !== null && _a !== void 0 ? _a : "").trim() || null;
        const companyUuid = String((_d = (_b = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _b !== void 0 ? _b : (_c = user === null || user === void 0 ? void 0 : user.company) === null || _c === void 0 ? void 0 : _c.uuid) !== null && _d !== void 0 ? _d : "").trim() || null;
        const scopeValue = userUuid || companyUuid || "unknown";
        void AlertService_1.AlertService.ingestSignal("auto_recharge_failure_velocity", {
            scopeType: userUuid ? "user" : companyUuid ? "company" : "system",
            scopeValue,
            userUuid,
            companyUuid,
            payload: {
                threshold_amount: (_e = payload.threshold_amount) !== null && _e !== void 0 ? _e : null,
                refill_amount: (_f = payload.refill_amount) !== null && _f !== void 0 ? _f : null,
                balance: (_g = payload.balance) !== null && _g !== void 0 ? _g : null,
                payment_method_id: (_h = payload.payment_method_id) !== null && _h !== void 0 ? _h : null,
                payment_intent_id: (_j = payload.payment_intent_id) !== null && _j !== void 0 ? _j : null,
                status: (_k = payload.status) !== null && _k !== void 0 ? _k : null,
                message: (_l = payload.message) !== null && _l !== void 0 ? _l : null,
            },
        }).then((alertResult) => {
            var _a;
            if ((alertResult === null || alertResult === void 0 ? void 0 : alertResult.shouldNotify) && userUuid) {
                CommonHelper_1.default.sendSecurityAlertNotification(alertResult.alert, userUuid, {
                    actionPath: (_a = alertResult === null || alertResult === void 0 ? void 0 : alertResult.rule) === null || _a === void 0 ? void 0 : _a.actionPath,
                }).catch((notificationError) => {
                    console.error("CRON:- autoRechargeLowBalanceHandler notification failed:", notificationError);
                });
            }
        }).catch((alertError) => {
            console.error("CRON:- autoRechargeLowBalanceHandler alert failed:", alertError);
        });
    }
    checkPlanExpiry() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            if (CronController.isPlanExpiryCheckRunning) {
                return true;
            }
            CronController.isPlanExpiryCheckRunning = true;
            try {
                const today = (0, utils_1.formatDate)();
                const company = yield Company_1.default.findAll({
                    where: {
                        plan_status: "ACTIVE",
                        plan_expiration_date: {
                            [sequelize_1.Op.lt]: today,
                        },
                    },
                });
                yield Company_1.default.update({
                    plan_status: "EXPIRED",
                }, {
                    where: {
                        /* admin-company-ops-104-131: only ACTIVE companies expire, as the query above
                           selects. A switched-off (INACTIVE) company must stay off until a super-admin
                           turns it back on; flipping it to EXPIRED let its admin renew it back to life. */
                        plan_status: "ACTIVE",
                        plan_expiration_date: {
                            [sequelize_1.Op.lt]: today,
                        },
                    },
                });
                for (const expiredPlan of company) {
                    const domain = expiredPlan.db_name.replace("mcm_", "").concat((_a = process.env.DOMAIN_SUFFIX) !== null && _a !== void 0 ? _a : "").replace("@", ".");
                    const user = yield User_1.default.findOne({
                        where: {
                            company_uuid: expiredPlan.uuid,
                        }
                    });
                    const notificationPayloadData = {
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
                                extension: user === null || user === void 0 ? void 0 : user.extension,
                                type: "payment_event_socket",
                                from: "INTERNAL",
                                didNumber: user === null || user === void 0 ? void 0 : user.caller_id,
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
                    SmsController_1.SmsController.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, null, (_c = (_b = expiredPlan === null || expiredPlan === void 0 ? void 0 : expiredPlan.uuid) !== null && _b !== void 0 ? _b : user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _c !== void 0 ? _c : null);
                }
                console.log(`CRON:- checkPlanExpiry completed. Total=${company.length}, Processed=${company.length}, Failed=0.`);
                return true;
            }
            catch (error) {
                console.error(`CRON:- checkPlanExpiry failed: ${(_d = error === null || error === void 0 ? void 0 : error.message) !== null && _d !== void 0 ? _d : error}`);
                return false;
            }
            finally {
                CronController.isPlanExpiryCheckRunning = false;
            }
        });
    }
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
    queueMetricAlertsCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (CronController.isQueueMetricAlertsRunning) {
                console.log("CRON:- queueMetricAlertsCron is already running.");
                return true;
            }
            CronController.isQueueMetricAlertsRunning = true;
            try {
                const summary = yield QueueAlertService_1.QueueAlertService.runQueueMetricAlerts(new Date());
                if (summary.companies_with_rules > 0 || summary.failed > 0) {
                    console.log(`CRON:- queueMetricAlertsCron completed. Companies=${summary.companies}, WithRules=${summary.companies_with_rules}, Rules=${summary.rules}, Breached=${summary.breached}, Notified=${summary.notified}, Recovered=${summary.recovered}, Failed=${summary.failed}.`);
                }
                return true;
            }
            catch (error) {
                console.error(`CRON:- queueMetricAlertsCron failed: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}`);
                return false;
            }
            finally {
                CronController.isQueueMetricAlertsRunning = false;
            }
        });
    }
    autoRechargeLowBalanceHandler() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            if (CronController.isAutoRechargeLowBalanceRunning) {
                return true;
            }
            CronController.isAutoRechargeLowBalanceRunning = true;
            let gotLock = false;
            try {
                try {
                    const [rows] = yield database_1.sequelize.query("SELECT GET_LOCK('cron:auto-recharge', 0) AS got");
                    gotLock = Array.isArray(rows) && rows.length > 0 && Number(rows[0].got) === 1;
                }
                catch (_f) {
                    gotLock = false;
                }
                if (!gotLock) {
                    console.log("CRON:- autoRechargeLowBalanceHandler: lock held elsewhere, skipped");
                    return true;
                }
                const users = yield User_1.default.findAll({
                    attributes: ["uuid", "company_uuid", "auto_recharge_setting", "extension", "caller_id"],
                    include: [
                        {
                            model: Company_1.default,
                            as: "company",
                            required: false,
                            attributes: ["uuid", "amount", "stripe_token"],
                        },
                    ],
                });
                // ONE candidate per company, never one per user.
                const byCompany = new Map();
                for (const user of users) {
                    const companyUuid = ((_a = user === null || user === void 0 ? void 0 : user.company) === null || _a === void 0 ? void 0 : _a.uuid) ? String(user.company.uuid) : "";
                    if (!companyUuid || byCompany.has(companyUuid))
                        continue;
                    const setting = (user === null || user === void 0 ? void 0 : user.auto_recharge_setting) || {};
                    if (setting.enabled !== true)
                        continue;
                    const balance = Number(user.company.amount);
                    const threshold = Number(setting.threshold_amount);
                    if (!(balance && threshold) || !(balance < threshold))
                        continue;
                    byCompany.set(companyUuid, user);
                }
                const MIN_INTERVAL_MS = 15 * 60 * 1000;
                const bucket = Math.floor(Date.now() / MIN_INTERVAL_MS);
                for (const [companyUuid, user] of byCompany) {
                    const last = CronController.autoRechargeLastRun.get(companyUuid) || 0;
                    if (Date.now() - last < MIN_INTERVAL_MS)
                        continue;
                    const getCard = yield Card_1.default.findOne({ where: { user_uuid: user.uuid, is_primary: 1 } });
                    const amount_balance = user.company.amount;
                    const threshold_amount = Number(user.auto_recharge_setting.threshold_amount);
                    const refill_amount = user.auto_recharge_setting.refill_amount;
                    const payment_method_id = getCard === null || getCard === void 0 ? void 0 : getCard.payment_method_id;
                    if (!payment_method_id) {
                        this.ingestAutoRechargeFailureAlert(user, {
                            threshold_amount, refill_amount, balance: amount_balance,
                            message: "Primary payment method not found.",
                        });
                        continue;
                    }
                    try {
                        const stripeDetails = yield CommonHelper_1.default.getStripeDetails(companyUuid);
                        const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                        const paymentMethod = yield stripe.paymentMethods.retrieve(payment_method_id);
                        if (!paymentMethod || !paymentMethod.card) {
                            this.ingestAutoRechargeFailureAlert(user, {
                                threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                                message: "Primary payment method is invalid or not a card.",
                            });
                            continue;
                        }
                        // Same company + same 15-minute window = same key = one charge, across every process.
                        const idempotencyKey = `auto-recharge:${companyUuid}:${bucket}`;
                        const paymentIntent = yield stripe.paymentIntents.create({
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
                        }, { idempotencyKey });
                        CronController.autoRechargeLastRun.set(companyUuid, Date.now());
                        if (paymentIntent.status !== "succeeded" &&
                            paymentIntent.status !== "requires_capture" &&
                            paymentIntent.status !== "processing") {
                            this.ingestAutoRechargeFailureAlert(user, {
                                threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                                payment_intent_id: paymentIntent.id, status: paymentIntent.status,
                                message: ((_b = paymentIntent.last_payment_error) === null || _b === void 0 ? void 0 : _b.message) ||
                                    `Auto recharge payment returned status: ${paymentIntent.status}`,
                            });
                        }
                    }
                    catch (error) {
                        this.ingestAutoRechargeFailureAlert(user, {
                            threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                            status: (_d = (_c = error === null || error === void 0 ? void 0 : error.statusCode) !== null && _c !== void 0 ? _c : error === null || error === void 0 ? void 0 : error.status) !== null && _d !== void 0 ? _d : null,
                            message: (error === null || error === void 0 ? void 0 : error.message) || "Auto recharge payment failed.",
                        });
                        console.error("CRON:- autoRechargeLowBalanceHandler:", {
                            success: false,
                            message: `Error during payment: ${error === null || error === void 0 ? void 0 : error.message}`,
                        });
                    }
                }
                return true;
            }
            catch (error) {
                console.error(`CRON:- autoRechargeLowBalanceHandler failed: ${(_e = error === null || error === void 0 ? void 0 : error.message) !== null && _e !== void 0 ? _e : error}`);
                return false;
            }
            finally {
                if (gotLock) {
                    try {
                        yield database_1.sequelize.query("SELECT RELEASE_LOCK('cron:auto-recharge')");
                    }
                    catch ( /* best effort */_g) { /* best effort */ }
                }
                CronController.isAutoRechargeLowBalanceRunning = false;
            }
        });
    }
    renewZohoWebhookSubscriptionsCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const crmApiResponse = yield CRMApiService_1.CRMApiService.callCRMApi("zoho/renew-webhooks", "POST", {});
                const result = ((_b = (_a = crmApiResponse === null || crmApiResponse === void 0 ? void 0 : crmApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || ((_e = (_d = (_c = crmApiResponse === null || crmApiResponse === void 0 ? void 0 : crmApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result) || (crmApiResponse === null || crmApiResponse === void 0 ? void 0 : crmApiResponse.data);
                console.log("CRON:- renewZohoWebhookSubscriptionsCron completed:", result);
                return true;
            }
            catch (error) {
                console.error("CRON:- renewZohoWebhookSubscriptionsCron failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                return false;
            }
        });
    }
    getCompanyDomainFromDbName(dbName) {
        var _a;
        const normalizedDbName = String(dbName !== null && dbName !== void 0 ? dbName : "").trim();
        if (!normalizedDbName) {
            return "";
        }
        return normalizedDbName.replace("mcm_", "").concat((_a = process.env.DOMAIN_SUFFIX) !== null && _a !== void 0 ? _a : "").replace("@", ".");
    }
    publishAdminNotificationsCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            if (CronController.isAdminNotificationCronRunning) {
                return true;
            }
            CronController.isAdminNotificationCronRunning = true;
            try {
                const notifications = yield AdminNotification_1.default.findAll({
                    where: {
                        status: "PUBLISHED",
                        publish_at: {
                            [sequelize_1.Op.lte]: new Date(),
                        },
                        dispatched_at: {
                            [sequelize_1.Op.is]: null,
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
                const companies = yield Company_1.default.findAll({
                    attributes: ["uuid", "db_name"],
                    where: {
                        plan_status: "ACTIVE",
                    },
                    raw: true,
                });
                const companiesByUuid = new Map(companies
                    .map((company) => {
                    var _a;
                    const companyUuid = String((_a = company === null || company === void 0 ? void 0 : company.uuid) !== null && _a !== void 0 ? _a : "").trim();
                    const companyDomain = this.getCompanyDomainFromDbName(company === null || company === void 0 ? void 0 : company.db_name);
                    return companyUuid && companyDomain
                        ? [companyUuid, companyDomain]
                        : null;
                })
                    .filter(Boolean));
                if (!companiesByUuid.size) {
                    return true;
                }
                const companyUuids = Array.from(companiesByUuid.keys());
                const recipientsByRole = new Map();
                for (const notification of notifications) {
                    const notificationUuid = String((_a = notification === null || notification === void 0 ? void 0 : notification.uuid) !== null && _a !== void 0 ? _a : "").trim();
                    const role = (notification === null || notification === void 0 ? void 0 : notification.role) || "GLOBAL";
                    if (!notificationUuid) {
                        skippedNotifications += 1;
                        continue;
                    }
                    try {
                        let userPayload = recipientsByRole.get(role);
                        if (!userPayload) {
                            const users = yield User_1.default.findAll({
                                attributes: ["uuid", "company_uuid"],
                                where: Object.assign({ company_uuid: { [sequelize_1.Op.in]: companyUuids }, status: "ACTIVE" }, (role !== "GLOBAL" ? { role } : {})),
                                raw: true,
                            });
                            userPayload = users
                                .map((user) => {
                                var _a, _b;
                                const userUuid = String((_a = user === null || user === void 0 ? void 0 : user.uuid) !== null && _a !== void 0 ? _a : "").trim();
                                const companyUuid = String((_b = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _b !== void 0 ? _b : "").trim();
                                const companyDomain = companiesByUuid.get(companyUuid);
                                return userUuid && companyDomain
                                    ? { userUuid, companyUuid, companyDomain }
                                    : null;
                            })
                                .filter(Boolean);
                            recipientsByRole.set(role, userPayload);
                        }
                        if (!userPayload.length) {
                            yield AdminNotification_1.default.update({ dispatched_at: new Date() }, { where: { uuid: notificationUuid } });
                            skippedNotifications += 1;
                            continue;
                        }
                        const notificationVersion = String((_b = notification === null || notification === void 0 ? void 0 : notification.version) !== null && _b !== void 0 ? _b : "default").trim() || "default";
                        const updatedAt = new Date((_c = notification === null || notification === void 0 ? void 0 : notification.updated_at) !== null && _c !== void 0 ? _c : new Date()).getTime();
                        const notificationKey = `${notificationUuid}:${notificationVersion}:${updatedAt}`;
                        yield this.sendAdminNotificationBatches(notificationKey, role, userPayload, {
                            type: "system_update",
                            title: (_d = notification === null || notification === void 0 ? void 0 : notification.title) !== null && _d !== void 0 ? _d : null,
                            description: (_e = notification === null || notification === void 0 ? void 0 : notification.description) !== null && _e !== void 0 ? _e : null,
                            version: (_f = notification === null || notification === void 0 ? void 0 : notification.version) !== null && _f !== void 0 ? _f : null,
                            publishAt: (_g = notification === null || notification === void 0 ? void 0 : notification.publish_at) !== null && _g !== void 0 ? _g : null,
                        });
                        yield AdminNotification_1.default.update({ dispatched_at: new Date() }, { where: { uuid: notificationUuid } });
                        sentNotifications += 1;
                    }
                    catch (error) {
                        failedNotifications += 1;
                        console.error(`CRON:- publishAdminNotificationsCron failed for notification ${notificationUuid}:`, (_h = error === null || error === void 0 ? void 0 : error.message) !== null && _h !== void 0 ? _h : error);
                    }
                }
                console.log(`CRON:- publishAdminNotificationsCron completed. Notifications=${notifications.length}, Sent=${sentNotifications}, Skipped=${skippedNotifications}, Failed=${failedNotifications}.`);
                return true;
            }
            catch (error) {
                console.error(`CRON:- publishAdminNotificationsCron failed: ${(_j = error === null || error === void 0 ? void 0 : error.message) !== null && _j !== void 0 ? _j : error}`);
                return false;
            }
            finally {
                CronController.isAdminNotificationCronRunning = false;
            }
        });
    }
    getStorageUsedPercentage(usedStorage, totalAllowedStorage) {
        if (!Number.isFinite(totalAllowedStorage) || totalAllowedStorage <= 0) {
            return 0;
        }
        const percentage = (usedStorage / totalAllowedStorage) * 100;
        return Number(percentage.toFixed(2));
    }
    syncCompanyUsedStorageCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            if (CronController.isCompanyUsedStorageSyncRunning) {
                const message = "Company used storage sync cron is already running.";
                console.log(`CRON:- syncCompanyUsedStorageCron ${message}`);
                return true;
            }
            CronController.isCompanyUsedStorageSyncRunning = true;
            try {
                const companies = yield Company_1.default.findAll({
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
                const failures = [];
                for (const company of companies) {
                    const companyUuid = String((_a = company === null || company === void 0 ? void 0 : company.uuid) !== null && _a !== void 0 ? _a : "").trim();
                    if (!companyUuid) {
                        failedCompanies += 1;
                        failures.push({
                            uuid: "",
                            error: "Company uuid is missing.",
                        });
                        continue;
                    }
                    try {
                        const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("get-bucket-size", "POST", { uuid: companyUuid });
                        yield Company_1.default.update({
                            used_storage: (_e = (_d = (_c = (_b = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result) === null || _d === void 0 ? void 0 : _d.total_size_gb) !== null && _e !== void 0 ? _e : 0,
                        }, { where: { uuid: companyUuid } });
                        processedCompanies += 1;
                        updatedCompanies += 1;
                    }
                    catch (error) {
                        processedCompanies += 1;
                        failedCompanies += 1;
                        const errorMessage = String((_f = error === null || error === void 0 ? void 0 : error.message) !== null && _f !== void 0 ? _f : "Unknown error");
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
            }
            catch (error) {
                console.error(`CRON:- syncCompanyUsedStorageCron failed: ${(_g = error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : error}`);
                return false;
            }
            finally {
                CronController.isCompanyUsedStorageSyncRunning = false;
            }
        });
    }
    notifyStorageLimitSocketCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            if (CronController.isStorageLimitSocketNotificationRunning) {
                const message = "Storage limit socket notification cron is already running.";
                console.log(`CRON:- notifyStorageLimitSocketCron ${message}`);
                return true;
            }
            CronController.isStorageLimitSocketNotificationRunning = true;
            try {
                const companies = yield Company_1.default.findAll({
                    attributes: ["uuid", "db_name", "plan_uuid", "extra_storage_space", "used_storage"],
                    raw: true,
                    where: {
                        plan_status: "ACTIVE"
                    }
                });
                const planUuids = Array.from(new Set(companies.map((company) => { var _a; return String((_a = company === null || company === void 0 ? void 0 : company.plan_uuid) !== null && _a !== void 0 ? _a : "").trim(); }).filter((planUuid) => !!planUuid)));
                const plans = planUuids.length
                    ? yield Plan_1.default.findAll({
                        where: {
                            uuid: {
                                [sequelize_1.Op.in]: planUuids,
                            },
                            status: "A"
                        },
                        attributes: ["uuid", "free_storage"],
                        raw: true,
                    })
                    : [];
                const planStorageByUuid = new Map();
                for (const plan of plans) {
                    const planUuid = String((_a = plan === null || plan === void 0 ? void 0 : plan.uuid) !== null && _a !== void 0 ? _a : "").trim();
                    if (!planUuid) {
                        continue;
                    }
                    planStorageByUuid.set(planUuid, Number((_b = plan === null || plan === void 0 ? void 0 : plan.free_storage) !== null && _b !== void 0 ? _b : 0));
                }
                let notifiedCompanies = 0;
                let skippedCompanies = 0;
                let failedCompanies = 0;
                const failures = [];
                for (const company of companies) {
                    const companyUuid = String((_c = company === null || company === void 0 ? void 0 : company.uuid) !== null && _c !== void 0 ? _c : "").trim();
                    const planUuid = String((_d = company === null || company === void 0 ? void 0 : company.plan_uuid) !== null && _d !== void 0 ? _d : "").trim();
                    const domain = this.getCompanyDomainFromDbName(company === null || company === void 0 ? void 0 : company.db_name);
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
                    const planFreeStorage = Number((_e = planStorageByUuid.get(planUuid)) !== null && _e !== void 0 ? _e : 0);
                    const extraStorageSpace = Number((_f = company === null || company === void 0 ? void 0 : company.extra_storage_space) !== null && _f !== void 0 ? _f : 0);
                    const totalAllowedStorage = planFreeStorage + extraStorageSpace;
                    const usedStorage = Number((_g = company === null || company === void 0 ? void 0 : company.used_storage) !== null && _g !== void 0 ? _g : 0);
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
                        yield SocketApiService_1.SocketApiService.callSocketApi("storage-limit-data", "POST", payload);
                        notifiedCompanies += 1;
                    }
                    catch (error) {
                        failedCompanies += 1;
                        const errorMessage = String((_h = error === null || error === void 0 ? void 0 : error.message) !== null && _h !== void 0 ? _h : "Unknown error");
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
            }
            catch (error) {
                console.error(`CRON:- notifyStorageLimitSocketCron failed: ${(_j = error === null || error === void 0 ? void 0 : error.message) !== null && _j !== void 0 ? _j : error}`);
                return false;
            }
            finally {
                CronController.isStorageLimitSocketNotificationRunning = false;
            }
        });
    }
    sendLowBalanceEmailAlertCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t;
            if (CronController.isLowBalanceEmailAlertRunning) {
                const message = "Low balance email alert cron is already running.";
                console.log(`CRON:- sendLowBalanceEmailAlertCron ${message}`);
                return true;
            }
            CronController.isLowBalanceEmailAlertRunning = true;
            try {
                const users = yield User_1.default.findAll({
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
                            model: Company_1.default,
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
                const failures = [];
                for (const user of users) {
                    const userUuid = String((_a = user === null || user === void 0 ? void 0 : user.uuid) !== null && _a !== void 0 ? _a : "").trim();
                    processedUsers += 1;
                    try {
                        const autoRechargeEnabled = Boolean((_b = user === null || user === void 0 ? void 0 : user.auto_recharge_setting) === null || _b === void 0 ? void 0 : _b.enabled);
                        const lowBalanceEnabled = Boolean((_c = user === null || user === void 0 ? void 0 : user.low_balance_settings) === null || _c === void 0 ? void 0 : _c.enabled);
                        const emailSendEnabled = ((_d = user === null || user === void 0 ? void 0 : user.low_balance_settings) === null || _d === void 0 ? void 0 : _d.email_send) !== false;
                        const alertAmount = Number((_f = (_e = user === null || user === void 0 ? void 0 : user.low_balance_settings) === null || _e === void 0 ? void 0 : _e.on_amount) !== null && _f !== void 0 ? _f : NaN);
                        const companyBalance = Number((_h = (_g = user === null || user === void 0 ? void 0 : user.company) === null || _g === void 0 ? void 0 : _g.amount) !== null && _h !== void 0 ? _h : NaN);
                        if (!(user === null || user === void 0 ? void 0 : user.email) ||
                            autoRechargeEnabled ||
                            !lowBalanceEnabled ||
                            !emailSendEnabled ||
                            !Number.isFinite(alertAmount) ||
                            !Number.isFinite(companyBalance) ||
                            companyBalance > alertAmount) {
                            skippedUsers += 1;
                            continue;
                        }
                        const formattedBalance = companyBalance.toFixed(2);
                        const formattedAlertAmount = alertAmount.toFixed(2);
                        const notificationPayloadData = {
                            type: "low_balance_alert",
                            email_notification: {
                                subject: "Low balance alert",
                                body: 'LOW_BALANCE_NOTIFICATION',
                                template: true,
                                data: {
                                    name: `${(_j = user === null || user === void 0 ? void 0 : user.first_name) !== null && _j !== void 0 ? _j : ""} ${(_k = user === null || user === void 0 ? void 0 : user.last_name) !== null && _k !== void 0 ? _k : ""}`.trim(),
                                    company_name: (_m = (_l = user === null || user === void 0 ? void 0 : user.company) === null || _l === void 0 ? void 0 : _l.name) !== null && _m !== void 0 ? _m : "",
                                    current_balance: formattedBalance,
                                    alert_amount: formattedAlertAmount,
                                },
                            },
                            socket_notification: null,
                            sms_notification: null,
                        };
                        yield SmsController_1.SmsController.sendNotification(notificationPayloadData, user.email, null, null, (_q = (_o = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _o !== void 0 ? _o : (_p = user === null || user === void 0 ? void 0 : user.company) === null || _p === void 0 ? void 0 : _p.uuid) !== null && _q !== void 0 ? _q : null);
                        yield user.update({
                            low_balance_settings: Object.assign(Object.assign({}, ((_r = user === null || user === void 0 ? void 0 : user.low_balance_settings) !== null && _r !== void 0 ? _r : {})), { email_send: false }),
                        });
                        alertedUsers += 1;
                    }
                    catch (error) {
                        failedUsers += 1;
                        const errorMessage = String((_s = error === null || error === void 0 ? void 0 : error.message) !== null && _s !== void 0 ? _s : "Unknown error");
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
            }
            catch (error) {
                console.error(`CRON:- sendLowBalanceEmailAlertCron failed: ${(_t = error === null || error === void 0 ? void 0 : error.message) !== null && _t !== void 0 ? _t : error}`);
                return false;
            }
            finally {
                CronController.isLowBalanceEmailAlertRunning = false;
            }
        });
    }
    createFailedStorageBilling(params) {
        return __awaiter(this, void 0, void 0, function* () {
            const { companyUuid, extraStorageSpaceGb, renewAt, desc, paidDate, perGbPrice = 0, totalAmount = 0, } = params;
            yield Billing_1.default.create({
                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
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
        });
    }
    releaseInactiveDID() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const thirtyDaysAgo = (0, moment_1.default)().subtract(30, 'days').format('YYYY-MM-DD');
                const expiredCompanies = yield Company_1.default.findAll({
                    where: {
                        plan_expiration_date: {
                            [sequelize_1.Op.lt]: thirtyDaysAgo
                        },
                        plan_status: 'EXPIRED'
                    },
                    attributes: ['uuid', 'db_name']
                });
                /*MCM_SAFE_EXPIRY_V1*/
                /* A licensing company is never touched here (its lifecycle is).
                   LICENSING_SAFE_EXPIRY=on (the default) touches nobody and logs
                   what it would have done; =off is the old behaviour, exactly. */
                const safeExpiry = require("../helpers/licensing/safeExpiry");
                const licensingCompanyUuids = yield safeExpiry.licensingCompanies();
                const oldJobCompanies = expiredCompanies.filter((company) => !licensingCompanyUuids.has(company.uuid));
                if (safeExpiry.on()) {
                    yield safeExpiry.wouldRelease(DIDNumber_1.default, oldJobCompanies);
                    return expiredCompanies.length > 0 ? "Success" : "No records found";
                }
                expiredCompanies.splice(0, expiredCompanies.length, ...oldJobCompanies);
                if (expiredCompanies.length > 0) {
                    for (const company of expiredCompanies) {
                        const getCompanyDid = yield DIDNumber_1.default.findAll({ where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid }, attributes: ['uuid', 'did_number'] });
                        for (let did of getCompanyDid) {
                            /*MCM_NUMBERS_ROUND3_V1*/
                            /* This company's row, by its id - not whichever
                               row holds the number. */
                            yield CommonHelper_1.default.releaseDidForwarding(company === null || company === void 0 ? void 0 : company.db_name, did === null || did === void 0 ? void 0 : did.did_number, { uuid: did === null || did === void 0 ? void 0 : did.uuid, company_uuid: company === null || company === void 0 ? void 0 : company.uuid });
                        }
                    }
                    return "Success";
                }
                else {
                    return "No records found";
                }
            }
            catch (error) {
                console.error(`CRON:- releaseInactiveDID failed: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}`);
            }
            return true;
        });
    }
    releaseDidNumberWithRetry(didw, didNumber, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            const maxAttempts = 3;
            let attempt = 0;
            let lastError = null;
            while (attempt < maxAttempts) {
                attempt += 1;
                try {
                    yield didw.releaseNumber(didNumber, userData);
                    return;
                }
                catch (error) {
                    lastError = error;
                    console.error(`CRON:- releaseDidNumberWithRetry DID release attempt ${attempt}/${maxAttempts} failed for ${didNumber}: ${error === null || error === void 0 ? void 0 : error.message}`);
                    if (attempt < maxAttempts) {
                        yield (0, commonUtils_1.sleep)(2000);
                    }
                }
            }
            throw lastError;
        });
    }
    /*MCM_FAX_SETTLEMENT_V1*/
    /*MCM_FAX_RELEASE_V1*/
    /*MCM_FAX_RELEASE_V2*/
    /* The last step for a fax number that was let go. It is held at Telnyx,
       not at the voice carrier, so that is where it is given back - and it is
       given back BY ITS NUMBER.

       The id on the row (did_id) is not trusted: what a number order answers
       with is the order line's id, not the number's, and a release by it
       fails. So Telnyx is asked for the number first (helpers/faxCarrier):

         it lists the number    released by the id Telnyx has just given
         it does not list it    there is nothing to give back and nothing
                                being paid for: the row is archived as
                                released. This is the ONLY thing that means
                                "already released" - not a 404 from a release
         it cannot be asked     no key, no answer, an answer that cannot be
                                read: thrown

       Anything thrown here is logged by the caller, which keeps the row; the
       number is tried again the next night and is never forgotten while it
       may still be being paid for. */
    releaseFaxNumberForPurge(dbName, didNumber, did, faxRelease) {
        return __awaiter(this, void 0, void 0, function* () {
            if (faxRelease.refuse) {
                throw new Error(faxRelease.refuse);
            }
            let held;
            try {
                held = yield faxCarrier.findNumber(didNumber, did.company_uuid);
            }
            catch (lookupError) {
                throw new Error(faxSettlement.releaseRefusedLine({ didNumber, carrierId: faxRelease.carrierId, error: lookupError, asking: true }));
            }
            yield this.releaseDidForwardingForPurge(dbName, didNumber, did.uuid);
            if (!held.listed) {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron ${faxSettlement.alreadyReleasedLine({ didNumber, carrierId: faxRelease.carrierId })}`);
                return;
            }
            try {
                yield faxCarrier.deleteNumber(held.id, did.company_uuid);
            }
            catch (carrierError) {
                throw new Error(faxSettlement.releaseRefusedLine({ didNumber, carrierId: held.id, error: carrierError }));
            }
        });
    }
    /*MCM_NUMBERS_ROUND3_V1*/
    /* The last step for a call number that was let go: it is given back to
       the voice carrier, BY ITS NUMBER, once.

       The carrier is asked for the number first (helpers/voiceCarrier):

         it lists it, live        the carrier is told to terminate it, by the
                                  id it has just given - when that has been
                                  switched on (VOICE_NUMBER_RELEASE_MODE=
                                  release); otherwise the row is kept and the
                                  line says what would have been done
         it lists it, terminated  it has been told already (a release that
                                  got as far as the carrier and no further):
                                  it is not asked a second time
         it does not list it      there is nothing to give back and nothing
                                  being paid for. This is the ONLY thing that
                                  means "already gone"
         it cannot be asked       no address, no answer, an answer that cannot
                                  be read: thrown

       Anything thrown here is logged by the caller, which keeps the row; the
       number is tried again the next night and is never forgotten while it
       may still be being paid for. A row the caller goes on to archive can no
       longer be found by Undo, so a number the carrier has let go cannot be
       brought back. Resolves to how the carrier gave the number up:
       "released", "already" or "absent". */
    releaseVoiceNumberForPurge(dbName, didNumber, did) {
        return __awaiter(this, void 0, void 0, function* () {
            let held;
            try {
                held = yield voiceCarrier.findNumber(didNumber);
            }
            catch (lookupError) {
                throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, error: lookupError, asking: true }));
            }
            const step = numbersRound3.voiceReleaseStep(held, Boolean(dbName));
            /* Telling the carrier is off unless it has been switched on
               (helpers/numbersRound3: voiceReleaseMode). What does not touch
               the carrier - archiving a row whose number it no longer has -
               goes on either way. */
            if (step === "terminate" && numbersRound3.voiceReleaseMode(process.env.VOICE_NUMBER_RELEASE_MODE) !== "release") {
                throw numbersRound3.voiceReleaseReport({ didNumber, carrierId: held.id });
            }
            if (step === "keep") {
                throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, carrierId: held.id, error: new Error(numbersRound3.NO_COMPANY_DATABASE) }));
            }
            yield this.releaseDidForwardingForPurge(dbName, didNumber, did.uuid);
            if (step === "terminate") {
                try {
                    yield voiceCarrier.terminateNumber(held.id);
                }
                catch (carrierError) {
                    throw new Error(numbersRound3.voiceReleaseRefusedLine({ didNumber, carrierId: held.id, error: carrierError }));
                }
                console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.voiceReleasedLine({ didNumber, carrierId: held.id })}`);
            }
            else {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.voiceAlreadyReleasedLine({ didNumber, carrierId: held.id, terminated: step === "already" })}`);
            }
            const outcome = step === "terminate" ? "released" : step;
            yield numbersRound3Store.recordRelease(numbersRound3.releaseAudit({ didNumber, did, outcome, carrierId: held.id }));
            /* How the carrier gave the number up: the caller marks its stock row by it. */
            return outcome;
        });
    }
    /*MCM_NUMBERS_ROUND3_V1*/
    /* `rowUuid` is the row the job is working on. This found the number by
       the number alone, released rows included - and could find another row
       of the same number than the one being released. */
    releaseDidForwardingForPurge(dbName, didNumber, rowUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const transaction = yield database_1.sequelize.transaction();
            try {
                const ivrs = [];
                const didModel = yield DIDNumber_1.default.findOne({
                    where: rowUuid ? { uuid: rowUuid } : { did_number: didNumber },
                    paranoid: false,
                    transaction,
                });
                if (!didModel) {
                    throw new Error("DID number not found");
                }
                const assignedUserUuid = didModel.user_uuid;
                if (didModel.forward_call_actions && (0, utils_1.isValidJson)(didModel.forward_call_actions)) {
                    const { call_handling } = JSON.parse(didModel.forward_call_actions);
                    if (((_a = call_handling === null || call_handling === void 0 ? void 0 : call_handling.business_hours) === null || _a === void 0 ? void 0 : _a.type) === "IVR" && call_handling.business_hours.value) {
                        ivrs.push(call_handling.business_hours.value);
                    }
                    if (((_b = call_handling === null || call_handling === void 0 ? void 0 : call_handling.closed_hours) === null || _b === void 0 ? void 0 : _b.type) === "IVR" && call_handling.closed_hours.value) {
                        ivrs.push(call_handling.closed_hours.value);
                    }
                }
                didModel.forward_call_actions = null;
                didModel.site_uuid = null;
                didModel.user_uuid = null;
                yield didModel.save({ transaction });
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The call menus are in the company's own database. When that
                   could not be found this ran against a database called
                   "null", failed, and the row was kept - every night, for
                   ever. The menu is left as it is, a line says so, and the
                   release goes on. */
                if (ivrs.length && !dbName) {
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.menuNotUnlinkedLine({ didNumber })}`);
                }
                if (ivrs.length && dbName) {
                    yield database_1.sequelize.query(`UPDATE ${dbName}.ivrs SET did_number = NULL WHERE extension IN (:ivrs)`, {
                        replacements: {
                            ivrs,
                        },
                        transaction,
                    });
                }
                if (assignedUserUuid) {
                    const user = yield User_1.default.findOne({
                        where: {
                            uuid: assignedUserUuid,
                        },
                        transaction,
                    });
                    if (user) {
                        const callForwarding = (_c = user.call_forwarding) !== null && _c !== void 0 ? _c : {};
                        callForwarding.outgoing_calls = Object.assign(Object.assign({}, ((_d = callForwarding.outgoing_calls) !== null && _d !== void 0 ? _d : {})), { default_caller_id: "" });
                        yield User_1.default.update({
                            caller_id: null,
                            call_forwarding: callForwarding,
                        }, {
                            where: {
                                uuid: user.uuid,
                            },
                            transaction,
                        });
                    }
                }
                yield transaction.commit();
            }
            catch (error) {
                yield transaction.rollback();
                throw error;
            }
        });
    }
    cleanupDeletedDIDNumbersCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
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
            const renewalDateCutoff = (0, moment_1.default)().subtract(30, "days").format("YYYY-MM-DD");
            const staleRows = yield DIDNumber_1.default.findAll({
                where: {
                    deleted_at: {
                        [sequelize_1.Op.is]: null,
                    },
                    renewal_date: {
                        [sequelize_1.Op.not]: null,
                        [sequelize_1.Op.lte]: renewalDateCutoff,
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
                const staleCompany = stale.company_uuid
                    ? yield Company_1.default.findOne({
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
                yield DIDNumber_1.default.update({ deleted_at: new Date() }, { where: { uuid: stale.uuid } });
                softDeletedByRenewal += 1;
                console.log(`CRON:- cleanupDeletedDIDNumbersCron removing DID ${stale.did_number}: renewal_date ${stale.renewal_date} is over 30 days old and company ${staleCompany.uuid} plan_status=${String(staleCompany.plan_status)}.`);
            }
            if (softDeletedByRenewal > 0) {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron marked ${softDeletedByRenewal} DID numbers as deleted because renewal_date is older than 30 days and the account has lapsed.`);
            }
            if (keptIncluded || keptActivePlan || keptUnknownCompany) {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron kept ${keptIncluded} included, ${keptActivePlan} on an active plan, ${keptUnknownCompany} with an unreadable company.`);
            }
            const cutoffDate = (0, moment_1.default)().subtract(30, "days").toDate();
            const didRows = yield DIDNumber_1.default.findAll({
                where: {
                    deleted_at: {
                        [sequelize_1.Op.not]: null,
                        [sequelize_1.Op.lte]: cutoffDate,
                    },
                },
                paranoid: false,
            });
            console.log(`CRON:- cleanupDeletedDIDNumbersCron found ${didRows.length} soft-deleted DID numbers older than 30 days.`);
            if (!didRows.length) {
                return true;
            }
            const didw = new DidwwControllerOwn_1.default();
            let processedCount = 0;
            let failedCount = 0;
            /*MCM_NUMBERS_ROUND3_V1*/
            /* Call numbers past their 30 days that the voice carrier still
               holds and the job may not release (VOICE_NUMBER_RELEASE_MODE).
               They are not failures; they are work waiting on a person, and
               the last line of the run says how many. */
            let voiceHeldCount = 0;
            for (const did of didRows) {
                const didNumber = String((_a = did.did_number) !== null && _a !== void 0 ? _a : "").trim();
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
                const company = yield Company_1.default.findOne({
                    where: {
                        uuid: did.company_uuid,
                    },
                    attributes: ["db_name"],
                });
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The row was SKIPPED here when its company's database name
                   could not be found - every night, before anything asked
                   which carrier holds the number. A fax number in that state
                   would never have been given back to Telnyx. The tenant
                   database is only needed to unhook a number from a call
                   menu, so the release goes on without it: a fax number is
                   found at Telnyx and given back as ever; a call number is
                   archived if its carrier no longer has it, and kept, with a
                   line saying why, if the carrier still does. */
                const companyDbName = company && company.db_name ? company.db_name : null;
                if (!companyDbName) {
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.noCompanyDatabaseLine({ didNumber, companyUuid: did.company_uuid })}`);
                }
                const didSnapshot = did.get({ plain: true });
                const archivedDidSnapshot = Object.assign(Object.assign({}, didSnapshot), { did_type: (_b = (0, commonUtils_1.getDidTypeRequestData)(didSnapshot === null || didSnapshot === void 0 ? void 0 : didSnapshot.did_type)) !== null && _b !== void 0 ? _b : "L" });
                const authLikePayload = {
                    uuid: (_d = (_c = did.user_uuid) !== null && _c !== void 0 ? _c : did.created_by) !== null && _d !== void 0 ? _d : null,
                    company_uuid: (_e = did.company_uuid) !== null && _e !== void 0 ? _e : null,
                };
                try {
                    /*MCM_FAX_SETTLEMENT_V1*/
                    /* A fax number goes back to Telnyx. It used to be sent to
                       the voice carrier with every other number, which does
                       not hold it. FAX_NUMBER_RELEASE_MODE=report in .env
                       keeps fax numbers (and only those) and logs instead. */
                    const faxRelease = faxSettlement.carrierReleaseFor(didSnapshot, process.env.FAX_NUMBER_RELEASE_MODE);
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* FIRST: is the number in use again? A released number
                       that is on an account again, was released a second
                       time since, or is back in the platform's own stock
                       must not be given back to its carrier on account of
                       this old row - that would take a number away from
                       whoever has it now. Such a row is archived and no
                       carrier is told anything; nor is the number's routing
                       touched (it is found by the number, and the row found
                       could be the one in use). If it cannot be found out,
                       this throws and the row is kept. */
                    const inUseAgain = yield numbersRound3Store.numberInUseAgain(didSnapshot);
                    /* How the number's carrier gave it up, once it has:
                       "released", "already" or "absent". Stays null for a
                       number that is in use again - its carrier was told
                       nothing, and its stock row is not this row's. */
                    let givenUp = null;
                    if (inUseAgain.reused) {
                        console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.releaseSupersededLine({ didNumber, reuse: inUseAgain })}`);
                    }
                    else if (faxRelease.carrier === "telnyx") {
                        yield this.releaseFaxNumberForPurge(companyDbName, didNumber, didSnapshot, faxRelease);
                        givenUp = "released";
                    }
                    else {
                        /* A call number goes back to the voice carrier the
                           carrier's own way. What was called here
                           (DidwwControllerOwn.releaseNumber) posts to an
                           address the carrier does not have: it could only
                           fail, and the row was then kept and retried for
                           ever. The carrier is only TOLD to let a number go
                           when VOICE_NUMBER_RELEASE_MODE=release is set in
                           .env; until then the job says what it would do. */
                        givenUp = yield this.releaseVoiceNumberForPurge(companyDbName, didNumber, didSnapshot);
                    }
                    yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                        const existingArchivedDid = (archivedDidSnapshot === null || archivedDidSnapshot === void 0 ? void 0 : archivedDidSnapshot.uuid)
                            ? yield DeletedDIDNumber_1.default.findOne({
                                where: {
                                    uuid: archivedDidSnapshot.uuid,
                                },
                                transaction,
                            })
                            : null;
                        if (existingArchivedDid) {
                            yield existingArchivedDid.update(archivedDidSnapshot, { transaction });
                        }
                        else {
                            yield DeletedDIDNumber_1.default.create(archivedDidSnapshot, { transaction });
                        }
                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* A number that came off the platform's own stock has
                           a row there that says `sold`, to this company, for
                           as long as nothing changes it. Now that the carrier
                           has given the number up it says `released` - not
                           `sold` (nobody has it) and not `free` (it cannot be
                           sold: the carrier no longer has it). In the same
                           transaction as the archive: both, or neither and
                           the row is kept for the next night. */
                        if (givenUp) {
                            yield numbersRound3Store.shelfGivenUp(didSnapshot, givenUp, transaction);
                        }
                        const destroyWhere = did.uuid ? { uuid: did.uuid } : { id: did.id };
                        yield DIDNumber_1.default.destroy({
                            where: destroyWhere,
                            force: true,
                            transaction,
                        });
                    }));
                    processedCount += 1;
                }
                catch (error) {
                    /*MCM_NUMBERS_ROUND3_V1*/
                    if (numbersRound3.isVoiceReleaseReport(error)) {
                        voiceHeldCount += 1;
                        console.error(`CRON:- cleanupDeletedDIDNumbersCron ${error.message}`);
                    }
                    else {
                        failedCount += 1;
                        console.error(`CRON:- cleanupDeletedDIDNumbersCron failed to archive/purge DID ${didNumber} (uuid=${did.uuid}): ${error === null || error === void 0 ? void 0 : error.message}`);
                    }
                }
            }
            /*MCM_NUMBERS_ROUND3_V1*/
            /* One line for the whole run: how many call numbers are waiting
               on VOICE_NUMBER_RELEASE_MODE. An error line when there are any,
               so that it stands out where errors are read. */
            (voiceHeldCount > 0 ? console.error : console.log)(`CRON:- cleanupDeletedDIDNumbersCron ${numbersRound3.voiceReleasePendingLine(voiceHeldCount)}`);
            console.log(`CRON:- cleanupDeletedDIDNumbersCron completed. Processed=${processedCount}, Failed=${failedCount}, HeldNotReleased=${voiceHeldCount}.`);
            return true;
        });
    }
    planInactive() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const sevenDaysAgo = (0, moment_1.default)().subtract(7, 'days').format('YYYY-MM-DD');
                const expiredCompanies = yield Company_1.default.findAll({
                    where: {
                        plan_expiration_date: {
                            [sequelize_1.Op.lt]: sevenDaysAgo
                        },
                        // plan_status: 'EXPIRED'
                    },
                    attributes: ['uuid', 'db_name']
                });
                /*MCM_SAFE_EXPIRY_V1*/
                /* A licensing company is never touched here (its lifecycle is).
                   LICENSING_SAFE_EXPIRY=on (the default) touches nobody and logs
                   what it would have done; =off is the old behaviour, exactly. */
                const safeExpiry = require("../helpers/licensing/safeExpiry");
                const licensingCompanyUuids = yield safeExpiry.licensingCompanies();
                const oldJobCompanies = expiredCompanies.filter((company) => !licensingCompanyUuids.has(company.uuid));
                if (safeExpiry.on()) {
                    yield safeExpiry.wouldDeactivate(User_1.default, oldJobCompanies);
                    return expiredCompanies.length > 0 ? "Success" : "No records found";
                }
                expiredCompanies.splice(0, expiredCompanies.length, ...oldJobCompanies);
                let processedCount = 0;
                let failedCount = 0;
                for (const company of expiredCompanies) {
                    try {
                        yield User_1.default.update({ status: 'INACTIVE' }, { where: { company_uuid: company.uuid } });
                        yield DeviceSecurityModel_1.default.destroy({ where: { company_uuid: company.uuid } });
                        processedCount += 1;
                    }
                    catch (error) {
                        failedCount += 1;
                        console.error(`CRON:- planInactive failed for company ${company.uuid}: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}`);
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
            }
            catch (error) {
                console.error(`CRON:- planInactive failed: ${(_b = error === null || error === void 0 ? void 0 : error.message) !== null && _b !== void 0 ? _b : error}`);
                return false;
            }
        });
    }
    azureTtsVoices() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
            const speechKey = String((_a = process.env.AZURE_GLOBAL_SPEECH_KEY) !== null && _a !== void 0 ? _a : "").trim();
            const speechRegion = String((_b = process.env.AZURE_GLOBAL_SPEECH_REGION) !== null && _b !== void 0 ? _b : "").trim();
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
                const { data } = yield axios_1.default.get(endpoint, {
                    headers: {
                        "Ocp-Apim-Subscription-Key": speechKey,
                    },
                    timeout: 15000,
                });
                const voices = Array.isArray(data) ? data : [];
                if (!voices.length) {
                    console.error("azureTtsVoices No voice data found from Azure.");
                    return false;
                }
                const rowsByShortName = new Map();
                voices
                    .map((voice) => {
                    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p;
                    const shortName = String((_a = voice === null || voice === void 0 ? void 0 : voice.ShortName) !== null && _a !== void 0 ? _a : "").trim();
                    if (!shortName) {
                        return null;
                    }
                    return {
                        name: String((_b = voice === null || voice === void 0 ? void 0 : voice.Name) !== null && _b !== void 0 ? _b : "").trim(),
                        display_name: String((_c = voice === null || voice === void 0 ? void 0 : voice.DisplayName) !== null && _c !== void 0 ? _c : "").trim(),
                        local_name: String((_d = voice === null || voice === void 0 ? void 0 : voice.LocalName) !== null && _d !== void 0 ? _d : "").trim(),
                        short_name: shortName,
                        gender: String((_e = voice === null || voice === void 0 ? void 0 : voice.Gender) !== null && _e !== void 0 ? _e : "").trim(),
                        locale: String((_f = voice === null || voice === void 0 ? void 0 : voice.Locale) !== null && _f !== void 0 ? _f : "").trim(),
                        locale_name: String((_g = voice === null || voice === void 0 ? void 0 : voice.LocaleName) !== null && _g !== void 0 ? _g : "").trim(),
                        sample_rate_hertz: Number((_h = voice === null || voice === void 0 ? void 0 : voice.SampleRateHertz) !== null && _h !== void 0 ? _h : 0) || 0,
                        voice_type: String((_j = voice === null || voice === void 0 ? void 0 : voice.VoiceType) !== null && _j !== void 0 ? _j : "").trim(),
                        status: String((_k = voice === null || voice === void 0 ? void 0 : voice.Status) !== null && _k !== void 0 ? _k : "").trim(),
                        voice_tag_model_series: Array.isArray((_l = voice === null || voice === void 0 ? void 0 : voice.VoiceTag) === null || _l === void 0 ? void 0 : _l.ModelSeries)
                            ? (_m = voice.VoiceTag) === null || _m === void 0 ? void 0 : _m.ModelSeries
                            : [],
                        voice_tag_source: Array.isArray((_o = voice === null || voice === void 0 ? void 0 : voice.VoiceTag) === null || _o === void 0 ? void 0 : _o.Source)
                            ? (_p = voice.VoiceTag) === null || _p === void 0 ? void 0 : _p.Source
                            : [],
                    };
                })
                    .filter((row) => Boolean(row))
                    .forEach((row) => rowsByShortName.set(row.short_name, row));
                const mappedRows = Array.from(rowsByShortName.values());
                if (!mappedRows.length) {
                    console.error("azureTtsVoices No valid voice rows found. ShortName is required.");
                    return false;
                }
                yield AzureTtsVoice_1.default.bulkCreate(mappedRows, {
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
            }
            catch (error) {
                const errorMessage = (_k = (_j = (_f = (_e = (_d = (_c = error === null || error === void 0 ? void 0 : error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.message) !== null && _f !== void 0 ? _f : (_h = (_g = error === null || error === void 0 ? void 0 : error.response) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.message) !== null && _j !== void 0 ? _j : error === null || error === void 0 ? void 0 : error.message) !== null && _k !== void 0 ? _k : "Unable to fetch or insert Azure voices";
                console.error(`CRON:- azureTtsVoices failed: ${errorMessage}`);
                return false;
            }
        });
    }
    sendMeetingReminderLegacy() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/send-reminder", "POST");
                let videoRequestPayload = (_c = (_b = (_a = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) !== null && _c !== void 0 ? _c : null;
                if (videoRequestPayload.length > 0) {
                    for (let reminderMeetingObj of videoRequestPayload) {
                        const allUuids = new Set();
                        const inviteeEmail = new Set();
                        const companyUuid = (_d = reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.companyId) !== null && _d !== void 0 ? _d : null;
                        if (reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.creatorId) {
                            allUuids.add(reminderMeetingObj.creatorId);
                        }
                        if (Array.isArray(reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.invitees)) {
                            for (const invitee of reminderMeetingObj.invitees) {
                                if (invitee) {
                                    inviteeEmail.add(invitee);
                                }
                            }
                        }
                        const reminder_user_uuids = Array.from(allUuids);
                        const invitee_emails = Array.from(inviteeEmail);
                        const getUserWhere = {
                            [sequelize_1.Op.or]: [
                                { uuid: { [sequelize_1.Op.in]: reminder_user_uuids } },
                                { email: { [sequelize_1.Op.in]: invitee_emails } }
                            ]
                        };
                        if (companyUuid) {
                            getUserWhere.company_uuid = companyUuid;
                        }
                        let getUser = yield User_1.default.findAll({
                            attributes: ['company_uuid', 'email', 'extension', 'caller_id'],
                            where: getUserWhere
                        });
                        const meetingWebsiteUrl = companyUuid ? yield CommonHelper_1.default.getWebsiteUrl(companyUuid) : "";
                        const reminderCompany = companyUuid
                            ? yield Company_1.default.findOne({
                                attributes: ['db_name'],
                                where: { uuid: companyUuid }
                            })
                            : null;
                        const domain = (reminderCompany === null || reminderCompany === void 0 ? void 0 : reminderCompany.db_name)
                            ? reminderCompany.db_name.replace("mcm_", "").concat((_e = process.env.DOMAIN_SUFFIX) !== null && _e !== void 0 ? _e : "").replace("@", ".")
                            : "";
                        const existingUserEmails = new Set(getUser.map((user) => user.email));
                        const getExternalMemberEmails = invitee_emails.filter(email => !existingUserEmails.has(email));
                        for (let email of getExternalMemberEmails) {
                            let notificationPayloadData = {
                                type: 'meeting_reminder',
                                email_notification: {
                                    subject: 'Upcoming Meeting Reminder',
                                    body: 'MEETING_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        meeting_name: reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.name,
                                        url: `${meetingWebsiteUrl}/video-meet?meetCode=${reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.meetingId}`,
                                    }
                                },
                                socket_notification: null,
                                sms_notification: null
                            };
                            SmsController_1.SmsController.sendNotification(notificationPayloadData, email, null, null, companyUuid);
                        }
                        for (let user of getUser) {
                            let notificationPayloadData = {
                                type: 'meeting_reminder',
                                email_notification: {
                                    subject: 'Upcoming Meeting Reminder',
                                    body: 'MEETING_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        meeting_name: reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.name,
                                        url: `${meetingWebsiteUrl}/video-meet?meetCode=${reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.meetingId}`,
                                    }
                                },
                                socket_notification: {
                                    data: {
                                        domain: domain,
                                        extension: user === null || user === void 0 ? void 0 : user.extension,
                                        type: 'meeting_reminder',
                                        from: 'INTERNAL',
                                        didNumber: user === null || user === void 0 ? void 0 : user.caller_id,
                                        time: new Date(),
                                        description: `This is a quick reminder that your meeting ${reminderMeetingObj === null || reminderMeetingObj === void 0 ? void 0 : reminderMeetingObj.name} is scheduled to start soon.`,
                                        payload: reminderMeetingObj
                                    }
                                },
                                sms_notification: null
                            };
                            SmsController_1.SmsController.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, null, companyUuid);
                        }
                    }
                }
            }
            catch (err) {
                console.error(`CRON:- sendMeetingReminder failed: ${err === null || err === void 0 ? void 0 : err.message}`);
            }
            return true;
        });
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
    sendEventTaskReminder() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p;
            try {
                console.log("CRON:- sendEventTaskReminder started at:", (0, moment_1.default)().format('YYYY-MM-DD HH:mm:ss'));
                const calendarApiResponse = yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/send-reminder", "POST");
                const reminderRequestPayload = (_c = (_b = (_a = calendarApiResponse === null || calendarApiResponse === void 0 ? void 0 : calendarApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) !== null && _c !== void 0 ? _c : [];
                console.log("CRON:- sendEventTaskReminder reminderRequestPayload:", reminderRequestPayload);
                if (!Array.isArray(reminderRequestPayload) || reminderRequestPayload.length === 0) {
                    return true;
                }
                for (let reminderEventTaskObj of reminderRequestPayload) {
                    const reminderSentUserUuids = Array.isArray(reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.reminderSentUserUuids)
                        ? reminderEventTaskObj.reminderSentUserUuids
                        : [];
                    const rawReminderMode = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.reminderMode;
                    const reminderModes = (Array.isArray(rawReminderMode)
                        ? rawReminderMode
                        : typeof rawReminderMode === 'string'
                            ? rawReminderMode.split(',')
                            : []).map((mode) => String(mode).trim().toUpperCase()).filter(Boolean);
                    const shouldSendEmail = reminderModes.includes('EMAIL');
                    const shouldSendNotification = reminderModes.includes('NOTIFICATION');
                    const category = String((_d = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.category) !== null && _d !== void 0 ? _d : '').toUpperCase();
                    const isEvent = category === 'EVENT';
                    const isTask = category === 'TASK';
                    const allUuids = new Set();
                    const inviteeEmail = new Set();
                    if ((reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.creatorId) && !reminderSentUserUuids.includes(reminderEventTaskObj.creatorId)) {
                        allUuids.add(reminderEventTaskObj.creatorId);
                    }
                    if (Array.isArray(reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.invitees)) {
                        for (const invitee of reminderEventTaskObj.invitees) {
                            if (!invitee) {
                                continue;
                            }
                            if (!(invitee === null || invitee === void 0 ? void 0 : invitee.userId) || !reminderSentUserUuids.includes(invitee.userId)) {
                                if (invitee === null || invitee === void 0 ? void 0 : invitee.email) {
                                    inviteeEmail.add(invitee.email);
                                }
                            }
                        }
                    }
                    const reminder_user_uuids = Array.from(allUuids);
                    const invitee_emails = Array.from(inviteeEmail);
                    let getUser = yield User_1.default.findAll({
                        attributes: ['uuid', 'company_uuid', 'email', 'extension', 'caller_id'],
                        where: {
                            [sequelize_1.Op.or]: [
                                { uuid: { [sequelize_1.Op.in]: reminder_user_uuids } },
                                { email: { [sequelize_1.Op.in]: invitee_emails } }
                            ]
                        }
                    });
                    const existingUserEmails = new Set(getUser.map((user) => user.email));
                    const getExternalMemberEmails = invitee_emails.filter(email => !existingUserEmails.has(email));
                    let reminderStatusUpdatePayload = { eventTaskId: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.eventTaskId, userUuids: [] };
                    const fallbackWebsiteUrl = ((_e = getUser === null || getUser === void 0 ? void 0 : getUser[0]) === null || _e === void 0 ? void 0 : _e.company_uuid) ? yield CommonHelper_1.default.getWebsiteUrl(getUser[0].company_uuid) : "";
                    for (let email of getExternalMemberEmails) {
                        if (!shouldSendEmail || reminderSentUserUuids.length > 0) {
                            continue;
                        }
                        let notificationPayloadData = {
                            type: isEvent ? 'meeting_reminder' : 'calendar_task',
                            email_notification: null,
                            socket_notification: null,
                            sms_notification: null
                        };
                        if (isEvent) {
                            notificationPayloadData.email_notification = {
                                subject: 'Upcoming Meeting Reminder',
                                body: 'MEETING_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    meeting_name: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.name,
                                    url: `${fallbackWebsiteUrl}/video-meet?meetCode=${reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.meetingId}`,
                                }
                            };
                        }
                        else if (isTask) {
                            notificationPayloadData.email_notification = {
                                subject: 'Upcoming Task Reminder',
                                body: 'TASK_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    name: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.name,
                                    description: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.description,
                                    startUtc: (0, moment_1.default)(reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.startTime).format('YYYY-MM-DD HH:mm:ss'),
                                    status: (_f = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.status) !== null && _f !== void 0 ? _f : null,
                                    support_email: (_g = process.env.SUPPORT_EMAIL) !== null && _g !== void 0 ? _g : "support@example.com",
                                    year: new Date().getFullYear()
                                }
                            };
                        }
                        if (!notificationPayloadData.email_notification) {
                            continue;
                        }
                        yield SmsController_1.SmsController.sendNotification(notificationPayloadData, email);
                        reminderStatusUpdatePayload.userUuids.push(email);
                    }
                    for (let user of getUser) {
                        let getCompany = yield Company_1.default.findOne({
                            attributes: ['db_name'],
                            where: { uuid: user === null || user === void 0 ? void 0 : user.company_uuid }
                        });
                        const domain = (getCompany === null || getCompany === void 0 ? void 0 : getCompany.db_name)
                            ? getCompany.db_name.replace("mcm_", "").concat((_h = process.env.DOMAIN_SUFFIX) !== null && _h !== void 0 ? _h : "").replace("@", ".")
                            : "";
                        const getWebsiteUrl = (user === null || user === void 0 ? void 0 : user.company_uuid) ? yield CommonHelper_1.default.getWebsiteUrl(user.company_uuid) : "";
                        let notificationPayloadData = {
                            type: isEvent ? 'meeting_reminder' : 'calendar_task',
                            email_notification: null,
                            socket_notification: null,
                            sms_notification: null
                        };
                        if (isEvent) {
                            if (shouldSendEmail) {
                                notificationPayloadData.email_notification = {
                                    subject: 'Upcoming Meeting Reminder',
                                    body: 'MEETING_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        meeting_name: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.name,
                                        url: `${getWebsiteUrl}/video-meet?meetCode=${reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.meetingId}`,
                                    }
                                };
                            }
                            if (shouldSendNotification) {
                                notificationPayloadData.socket_notification = {
                                    data: {
                                        domain: domain,
                                        extension: user === null || user === void 0 ? void 0 : user.extension,
                                        type: 'meeting_reminder',
                                        from: 'INTERNAL',
                                        didNumber: user === null || user === void 0 ? void 0 : user.caller_id,
                                        time: new Date(),
                                        description: `This is a quick reminder that your meeting ${reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.name} is scheduled to start soon.`,
                                        payload: reminderEventTaskObj
                                    }
                                };
                            }
                        }
                        else if (isTask) {
                            if (shouldSendEmail) {
                                notificationPayloadData.email_notification = {
                                    subject: 'Upcoming Task Reminder',
                                    body: 'TASK_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        name: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.name,
                                        description: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.description,
                                        startUtc: (0, moment_1.default)(reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.startTime).format('YYYY-MM-DD HH:mm:ss'),
                                        status: (_j = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.status) !== null && _j !== void 0 ? _j : null,
                                        support_email: (_k = process.env.SUPPORT_EMAIL) !== null && _k !== void 0 ? _k : "support@example.com",
                                        year: new Date().getFullYear()
                                    }
                                };
                            }
                            if (shouldSendNotification) {
                                let description = `This is a quick reminder that your event ${reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.name} is scheduled at ${reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.startTimeLocal}.`;
                                if ((reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.mode) === 'CALL') {
                                    description = `You have a scheduled call with ${(_l = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.contactDetail) === null || _l === void 0 ? void 0 : _l.name} (${(_m = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.contactDetail) === null || _m === void 0 ? void 0 : _m.phone}) at ${reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.startTimeLocal}`;
                                }
                                notificationPayloadData.socket_notification = {
                                    data: {
                                        domain: domain,
                                        extension: user === null || user === void 0 ? void 0 : user.extension,
                                        type: 'calendar_task',
                                        from: 'INTERNAL',
                                        didNumber: user === null || user === void 0 ? void 0 : user.caller_id,
                                        time: new Date(),
                                        description: description,
                                        category: (_o = reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.category) !== null && _o !== void 0 ? _o : null,
                                        startUtc: (0, moment_1.default)(reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj.startTime).format('YYYY-MM-DD HH:mm:ss'),
                                        eventTaskId: reminderEventTaskObj === null || reminderEventTaskObj === void 0 ? void 0 : reminderEventTaskObj._id
                                    }
                                };
                            }
                        }
                        if (!notificationPayloadData.email_notification && !notificationPayloadData.socket_notification) {
                            continue;
                        }
                        yield SmsController_1.SmsController.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, null, (_p = user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _p !== void 0 ? _p : null);
                        reminderStatusUpdatePayload.userUuids.push(user === null || user === void 0 ? void 0 : user.uuid);
                    }
                    yield CalendarApiService_1.CalendarApiService.callCalendarApi("calendar/event-task/update-reminder-status", "POST", reminderStatusUpdatePayload);
                }
            }
            catch (err) {
                console.error("CRON:- sendEventTaskReminder failed:", err);
            }
            return true;
        });
    }
    renewPlanCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const today = (0, utils_1.formatDate)();
                const companyResult = yield Company_1.default.findAll({
                    attributes: [
                        'uuid', 'db_name', 'plan_uuid', 'licenses', 'plan_duration', 'stripe_token', 'amount', 'plan_expiration_date',
                        [(0, sequelize_1.literal)('DATEDIFF(CURDATE(), plan_expiration_date)'), 'DiffDate']
                    ],
                    where: {
                        /*MCM_LICENSING_V1 a company on per-seat licensing is renewed by
                          helpers/licensing/renewalJob, never here as well. */
                        uuid: { [sequelize_1.Op.notIn]: (0, sequelize_1.literal)("(SELECT company_uuid FROM licensing_subscriptions)") },
                        plan_status: {
                            [sequelize_1.Op.in]: ['ACTIVE', 'EXPIRED']
                        },
                        plan_expiration_date: {
                            [sequelize_1.Op.lte]: today
                        }
                    },
                    raw: true
                });
                if (companyResult.length) {
                    const todayDate = new Date((0, moment_1.default)().format("YYYY-MM-DD"));
                    for (let company of companyResult) {
                        let billingPayload = {
                            bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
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
                            const invokeLicensesRequestCount = yield CompanyLicense_1.default.count({ where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid, is_license_revoked: 1 } });
                            if (invokeLicensesRequestCount > 0) {
                                const [affectedRows] = yield Company_1.default.update({ licenses: sequelize_1.Sequelize.literal(`licenses - ${invokeLicensesRequestCount}`) }, { where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
                                if (affectedRows > 0) {
                                    yield database_1.sequelize.transaction((t) => __awaiter(this, void 0, void 0, function* () {
                                        var _a;
                                        try {
                                            // Check only user license and only delete user license
                                            const revokedUserLicenses = yield CompanyLicense_1.default.findAll({
                                                attributes: [
                                                    'company_uuid',
                                                    [(0, sequelize_1.fn)('GROUP_CONCAT', (0, sequelize_1.col)('user_uuid')), 'user_uuids']
                                                ],
                                                where: {
                                                    company_uuid: { [sequelize_1.Op.like]: company === null || company === void 0 ? void 0 : company.uuid },
                                                    is_license_revoked: 1,
                                                    [sequelize_1.Op.or]: [
                                                        { user_uuid: { [sequelize_1.Op.not]: null } },
                                                        { user_uuid: { [sequelize_1.Op.ne]: '' } }
                                                    ]
                                                },
                                                group: ['company_uuid'],
                                                raw: true,
                                                transaction: t
                                            });
                                            const userUuids = typeof ((_a = revokedUserLicenses === null || revokedUserLicenses === void 0 ? void 0 : revokedUserLicenses[0]) === null || _a === void 0 ? void 0 : _a.user_uuids) === 'string'
                                                ? revokedUserLicenses[0].user_uuids.split(',').filter((u) => u && u.trim() !== '')
                                                : [];
                                            if (userUuids.length) {
                                                const [updatedUsers] = yield User_1.default.update({ status: 'INACTIVE', deleted_at: new Date() }, {
                                                    where: {
                                                        uuid: { [sequelize_1.Op.in]: userUuids },
                                                    },
                                                    transaction: t,
                                                });
                                                if (updatedUsers > 0) {
                                                    // const didDetail = await DIDNumber.findAll({ where: { user_uuid: { [Op.in]: userUuids }, attribute: ["user_uuid"] } });
                                                    // for (let detail of didDetail) {
                                                    //     if (detail.did_number) await CommonHelper.releaseDidForwarding(company?.db_name, detail.did_number)
                                                    // }
                                                    yield CompanyLicense_1.default.destroy({
                                                        where: {
                                                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                                                            user_uuid: { [sequelize_1.Op.in]: userUuids },
                                                            is_license_revoked: 1
                                                        },
                                                        force: true,
                                                        transaction: t
                                                    });
                                                }
                                            }
                                            // Check only license and only delete license
                                            const revokedOnlyLicenses = yield CompanyLicense_1.default.findAll({
                                                attributes: [
                                                    'company_uuid',
                                                    [(0, sequelize_1.fn)('GROUP_CONCAT', (0, sequelize_1.col)('uuid')), 'uuids']
                                                ],
                                                where: {
                                                    company_uuid: { [sequelize_1.Op.like]: company === null || company === void 0 ? void 0 : company.uuid },
                                                    is_license_revoked: 1,
                                                },
                                                group: ['company_uuid'],
                                                raw: true,
                                                transaction: t
                                            });
                                            if (revokedOnlyLicenses.length) {
                                                const licensesUuids = revokedOnlyLicenses[0].uuids.split(',').filter((u) => u && u.trim() !== '');
                                                yield CompanyLicense_1.default.destroy({
                                                    where: {
                                                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                                                        uuid: { [sequelize_1.Op.in]: licensesUuids },
                                                        is_license_revoked: 1
                                                    },
                                                    force: true,
                                                    transaction: t
                                                });
                                            }
                                        }
                                        catch (err) {
                                            console.error(`CRON:- renewPlanCron transaction error for company ${company.uuid}:`, err);
                                            // Optionally, you could handle specific types of errors here
                                        }
                                    }));
                                }
                            }
                            // check request plan
                            const checkPlanRequest = yield RequestPlan_1.default.findOne({ where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid }, attributes: ['uuid', 'plan_uuid', 'action_type', 'duration'] });
                            let plan_uuid = company === null || company === void 0 ? void 0 : company.plan_uuid;
                            let plan_duration = company === null || company === void 0 ? void 0 : company.plan_duration;
                            if (checkPlanRequest && (checkPlanRequest === null || checkPlanRequest === void 0 ? void 0 : checkPlanRequest.action_type) === 'CANCEL') {
                                // Deactivating user and company here
                                yield Company_1.default.update({ plan_status: 'EXPIRED' }, { where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
                                yield User_1.default.update({ status: 'INACTIVE' }, { where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid } });
                                yield DeviceSecurityModel_1.default.destroy({ where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid } });
                            }
                            else {
                                if (checkPlanRequest) {
                                    plan_uuid = checkPlanRequest === null || checkPlanRequest === void 0 ? void 0 : checkPlanRequest.plan_uuid;
                                    plan_duration = checkPlanRequest === null || checkPlanRequest === void 0 ? void 0 : checkPlanRequest.duration;
                                }
                                const plan = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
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
                                const getLatestCompanyDetail = yield Company_1.default.findOne({ where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
                                const card = yield Card_1.default.findOne({ where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid, is_primary: 1 } });
                                let licenses = getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.licenses;
                                // Check plan type
                                /*MCM_NUMBERS_ROUND3_V1*/
                                /* WHICH PRICE THE PLAN RENEWS AT. The rule that was written out
                                   here - a trial at the price it was bought at; a paid company
                                   at the price it bought at while it is on that plan and cycle,
                                   otherwise at the plan's price today - is now in
                                   helpers/planWiring (renewalCostChoice), moved word for word,
                                   and this job calls it. So does the next bill a company is
                                   shown (UserController.userCurrentPlanDetail): what is shown
                                   and what is charged come from one piece of code. */
                                let plan_cost_obj = yield require("../helpers/planWiringStore").renewalPlanCost(getLatestCompanyDetail, plan_uuid, licenses, plan_duration, (bought) => console.log(`CRON:- renewPlanCron company ${company === null || company === void 0 ? void 0 : company.uuid} charged its purchased price (${bought.type} ${bought.original_price}), not the plan's current price.`));
                                if (card) {
                                    const days_diff = company === null || company === void 0 ? void 0 : company.DiffDate;
                                    let uuid = company === null || company === void 0 ? void 0 : company.uuid;
                                    let plan_uuid = plan === null || plan === void 0 ? void 0 : plan.uuid;
                                    let amount = company.amount;
                                    let payment_method_id = card === null || card === void 0 ? void 0 : card.payment_method_id;
                                    let customerId = company.stripe_token;
                                    let currency = 'USD';
                                    let plan_expiration_date_value = (company === null || company === void 0 ? void 0 : company.plan_expiration_date) || null;
                                    // Calculate tax
                                    let taxResponse = yield CommonHelper_1.default.calculatePlanTax(plan_uuid, getLatestCompanyDetail.uuid, licenses, getLatestCompanyDetail.plan_duration, getLatestCompanyDetail.address, getLatestCompanyDetail.country, getLatestCompanyDetail.city, getLatestCompanyDetail.state, getLatestCompanyDetail.postal_code, plan_cost_obj, 'RENEWAL');
                                    let total_cost = taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.total_cost;
                                    const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company === null || company === void 0 ? void 0 : company.uuid);
                                    const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                                    let paymentMethod = yield stripe.paymentMethods.retrieve(payment_method_id);
                                    if (!paymentMethod) {
                                        continue;
                                    }
                                    const isAlreadyAttached = paymentMethod.customer !== null;
                                    if (isAlreadyAttached && paymentMethod.customer !== customerId) {
                                        yield Billing_1.default.create(Object.assign(Object.assign({}, billingPayload), { amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price, total_amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price, desc: "This payment method is already attached to a different customer." }));
                                        console.log("CRON:- renewPlanCron this payment method is already attached to a different customer.");
                                        continue;
                                    }
                                    let totalCostFinal = Number((total_cost * 100).toFixed(2));
                                    const planRenewIdempotencyKey = `plan-renew-${company === null || company === void 0 ? void 0 : company.uuid}-${plan_uuid}-${plan_duration}-${licenses}-${totalCostFinal}-${today}`;
                                    const paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(totalCostFinal, currency, customerId, paymentMethod.id, {
                                        purpose: 'Plan Renew',
                                        user_id: card === null || card === void 0 ? void 0 : card.user_uuid,
                                        triggered_by: 'plan_renew',
                                        plan_uuid: plan_uuid,
                                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                                        company_id: company === null || company === void 0 ? void 0 : company.uuid,
                                        plan_duration: plan_duration,
                                        licenses: licenses,
                                        plan_cost_obj: JSON.stringify(plan_cost_obj),
                                        planActualAmount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price,
                                        totalAmount: total_cost,
                                        ip_address: null,
                                        user_agent: null,
                                        tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                                        tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                                        tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                                        tax_detail: JSON.stringify(taxResponse),
                                        notification_message: `Your plan has been renewed successfully. An amount of $${total_cost} has been deducted from your card ending with ********${(_a = paymentMethod === null || paymentMethod === void 0 ? void 0 : paymentMethod.card) === null || _a === void 0 ? void 0 : _a.last4}.`
                                    }, company === null || company === void 0 ? void 0 : company.uuid, true, {
                                        idempotencyKey: planRenewIdempotencyKey,
                                    });
                                    if (!(paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.success)) {
                                        yield Billing_1.default.create(Object.assign(Object.assign({}, billingPayload), { amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price, total_amount: total_cost, desc: `Plan renewal failed: ${String((_b = paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) !== null && _b !== void 0 ? _b : "Unknown payment error")}` }));
                                        if (days_diff >= 2) {
                                            yield User_1.default.update({ status: 'INACTIVE' }, { where: { company_uuid: uuid } });
                                            yield Company_1.default.update({ plan_status: 'INACTIVE' }, { where: { uuid: uuid } });
                                        }
                                        continue;
                                    }
                                    const paymentIntent = paymentRequest.data;
                                    if (paymentIntent.status === "succeeded") {
                                        yield Company_1.default.update(CommonHelper_1.default.getPlanAiFreeMinutes(plan, Number(plan_duration)), { where: { uuid: company.uuid } });
                                        if (checkPlanRequest && ((checkPlanRequest === null || checkPlanRequest === void 0 ? void 0 : checkPlanRequest.action_type) === 'UPGRADE' || (checkPlanRequest === null || checkPlanRequest === void 0 ? void 0 : checkPlanRequest.action_type) === 'DOWNGRADE')) {
                                            yield DeviceSecurityModel_1.default.destroy({ where: { company_uuid: company.uuid } });
                                            yield RequestPlan_1.default.destroy({ where: { company_uuid: company.uuid } });
                                        }
                                        console.log(`CRON:- renewPlanCron company ${company === null || company === void 0 ? void 0 : company.uuid} has renewed successfully.`);
                                        /* Add-ons held on the plan renew on the same card, as their own charge. */
                                        /*MCM_NUMBERS_ROUND3_V1*/
                                        /* `plan_uuid` is the plan that has just been charged for - the
                                           one the company is on from now. The company's row read above
                                           still names the plan it was on (the payment webhook moves it),
                                           so an add-on the NEW plan includes was charged for, on the word
                                           of the old plan, at the first renewal after a change. */
                                        yield (0, AddonRenewal_1.chargeHeldAddons)({ company: getLatestCompanyDetail !== null && getLatestCompanyDetail !== void 0 ? getLatestCompanyDetail : company, paymentMethod, customerId: customerId, today, plan_duration: Number(plan_duration), userUuid: card === null || card === void 0 ? void 0 : card.user_uuid, plan_uuid: plan_uuid });
                                    }
                                    else {
                                        if (days_diff >= 2) {
                                            yield User_1.default.update({ status: 'INACTIVE' }, { where: { company_uuid: uuid } });
                                            yield Company_1.default.update({ plan_status: 'INACTIVE' }, { where: { uuid: uuid } });
                                        }
                                    }
                                }
                                else {
                                    yield Billing_1.default.create(Object.assign(Object.assign({}, billingPayload), { amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price, total_amount: plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.original_price, desc: "Renewal skipped - no card" }));
                                    console.log(`CRON:- renewPlanCron company ${company === null || company === void 0 ? void 0 : company.uuid} has no card.`);
                                }
                            }
                        }
                        catch (err) {
                            yield Billing_1.default.create(Object.assign(Object.assign({}, billingPayload), { desc: `Error processing company ${company === null || company === void 0 ? void 0 : company.uuid}: ${err === null || err === void 0 ? void 0 : err.message}` }));
                            console.error(`CRON:- renewPlanCron error processing company ${company === null || company === void 0 ? void 0 : company.uuid}:`, err === null || err === void 0 ? void 0 : err.message);
                            // Continue to the next iteration even if there's an error
                        }
                    }
                }
            }
            catch (err) {
                console.error("CRON:- renewPlanCron failed:", err === null || err === void 0 ? void 0 : err.message);
            }
            return true;
        });
    }
    didPlanRenewalCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const today = (0, utils_1.formatDate)();
                const didResult = yield DIDNumber_1.default.findAll({
                    where: {
                        renewal_date: {
                            [sequelize_1.Op.lte]: today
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
                        const company = yield Company_1.default.findOne({
                            where: { uuid: did === null || did === void 0 ? void 0 : did.company_uuid },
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
                        if (String((did === null || did === void 0 ? void 0 : did.type) || "").toUpperCase() === "F") {
                            const planStatus = String((company === null || company === void 0 ? void 0 : company.plan_status) || "").toUpperCase();
                            if (planStatus !== "ACTIVE") {
                                console.log(`CRON:- didPlanRenewalCron included DID ${did === null || did === void 0 ? void 0 : did.did_number} NOT extended: company ${company.uuid} plan_status=${planStatus || "unknown"}. Held, not billed, not purged while the account is unresolved.`);
                                continue;
                            }
                            const includedFloor = (0, moment_1.default)().add(30, "days");
                            const includedPlanEnd = (company === null || company === void 0 ? void 0 : company.plan_expiration_date) ? (0, moment_1.default)(company.plan_expiration_date) : null;
                            const includedNext = (includedPlanEnd && includedPlanEnd.isValid() && includedPlanEnd.isAfter(includedFloor))
                                ? includedPlanEnd
                                : includedFloor;
                            yield DIDNumber_1.default.update({ renewal_date: includedNext.format("YYYY-MM-DD") }, { where: { uuid: did === null || did === void 0 ? void 0 : did.uuid } });
                            console.log(`CRON:- didPlanRenewalCron included DID ${did === null || did === void 0 ? void 0 : did.did_number} renewed with the plan to ${includedNext.format("YYYY-MM-DD")} at no charge.`);
                            continue;
                        }
                        // 4️⃣ Fetch Primary Card
                        const card = yield Card_1.default.findOne({
                            where: { company_uuid: company === null || company === void 0 ? void 0 : company.uuid, is_primary: 1 }
                        });
                        if (!card) {
                            console.log(`CRON:- didPlanRenewalCron no primary card found for company: ${company === null || company === void 0 ? void 0 : company.uuid} `);
                            continue;
                        }
                        let did_duration = 1; // monthly
                        let payment_method_id = card === null || card === void 0 ? void 0 : card.payment_method_id;
                        let customerId = company.stripe_token;
                        let currency = "USD";
                        let did_cost = did === null || did === void 0 ? void 0 : did.monthly_cost;
                        // type "F" is handled above, before the card lookup. What reaches
                        // here is a paid number, so a zero or missing price is a data
                        // fault rather than a free number: advance the date and charge
                        // nothing, instead of sending Stripe an empty charge and leaving
                        // the row to age into the deletion window.
                        if (!(Number(did_cost) > 0)) {
                            const zeroCostRenewal = (0, moment_1.default)().add(30, "days").format("YYYY-MM-DD");
                            yield DIDNumber_1.default.update({ renewal_date: zeroCostRenewal }, { where: { uuid: did === null || did === void 0 ? void 0 : did.uuid } });
                            console.log(`CRON:- didPlanRenewalCron DID ${did === null || did === void 0 ? void 0 : did.did_number} has monthly_cost ${String(did_cost)}; nothing to bill. Renewal date moved to ${zeroCostRenewal}.`);
                            continue;
                        }
                        const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company === null || company === void 0 ? void 0 : company.uuid);
                        const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                        const paymentMethod = yield stripe.paymentMethods.retrieve(payment_method_id);
                        if (!paymentMethod) {
                            console.log("CRON:- didPlanRenewalCron payment method not found.");
                            continue;
                        }
                        const isAlreadyAttached = paymentMethod.customer !== null;
                        if (isAlreadyAttached && paymentMethod.customer !== customerId) {
                            console.log("CRON:- didPlanRenewalCron payment method is attached to a different customer.");
                        }
                        const idempotencyKey = `did-renew-${did === null || did === void 0 ? void 0 : did.uuid}-${today}`;
                        const paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(did_cost * 100, currency, customerId, paymentMethod.id, {
                            purpose: 'DID Renew',
                            user_id: card === null || card === void 0 ? void 0 : card.user_uuid,
                            triggered_by: 'did_renew',
                            did_uuid: did === null || did === void 0 ? void 0 : did.uuid,
                            did_number: did === null || did === void 0 ? void 0 : did.did_number,
                            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                            did_duration,
                            planActualAmount: did_cost,
                            totalAmount: did_cost,
                            ip_address: null,
                            user_agent: null,
                            notification_message: `Your DID renewal number ${did === null || did === void 0 ? void 0 : did.did_number} was successful.A charge of $${Number(did_cost).toFixed(2)} was applied to the card ending with ${(_a = paymentMethod === null || paymentMethod === void 0 ? void 0 : paymentMethod.card) === null || _a === void 0 ? void 0 : _a.last4}.`
                        }, company === null || company === void 0 ? void 0 : company.uuid, true, {
                            idempotencyKey,
                        });
                        if (!(paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.success)) {
                            console.log(`CRON:- didPlanRenewalCron DID renewal failed for DID ${did.uuid}: ${String((_b = paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) !== null && _b !== void 0 ? _b : "Unknown payment error")}`);
                            continue;
                        }
                        const paymentIntent = paymentRequest.data;
                        if (paymentIntent.status === "succeeded") {
                            console.log(`CRON:- didPlanRenewalCron SUCCESS: DID ${did.uuid} renewed for company ${company.uuid}`);
                        }
                        else {
                            console.log(`CRON:- didPlanRenewalCron payment did not succeed for DID ${did.uuid}. Status: ${paymentIntent.status}`);
                        }
                    }
                    catch (err) {
                        console.error("CRON:- didPlanRenewalCron error processing DID renewal:", err === null || err === void 0 ? void 0 : err.message);
                        continue; // continue with next DID
                    }
                }
                console.log("CRON:- didPlanRenewalCron completed");
            }
            catch (err) {
                console.error("CRON:- didPlanRenewalCron failed:", err === null || err === void 0 ? void 0 : err.message);
            }
            return true;
        });
    }
    renewExtraStorageCron() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            const todayMoment = (0, moment_1.default)().startOf("day");
            const today = todayMoment.format("YYYY-MM-DD");
            const nextMonthStartDate = (0, moment_1.default)().add(1, "months").startOf("month").format("YYYY-MM-DD");
            // One-time backfill for old records:
            // if extra storage exists but renew date is missing, initialize renewal to next month 1st day.
            const [backfilledRows] = yield Company_1.default.update({ extra_storage_renew_at: nextMonthStartDate }, {
                where: {
                    extra_storage_space: { [sequelize_1.Op.gt]: 0 },
                    extra_storage_renew_at: { [sequelize_1.Op.is]: null },
                },
            });
            if (backfilledRows > 0) {
                console.log(`CRON:- renewExtraStorageCron backfilled extra_storage_renew_at for ${backfilledRows} companies to ${nextMonthStartDate}.`);
            }
            const companies = yield Company_1.default.findAll({
                where: {
                    extra_storage_space: { [sequelize_1.Op.gt]: 0 },
                    extra_storage_renew_at: {
                        [sequelize_1.Op.lte]: today,
                        [sequelize_1.Op.ne]: null,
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
                const companyUuid = String((_a = company === null || company === void 0 ? void 0 : company.uuid) !== null && _a !== void 0 ? _a : "").trim();
                const renewDate = (0, moment_1.default)(String((_b = company === null || company === void 0 ? void 0 : company.extra_storage_renew_at) !== null && _b !== void 0 ? _b : ""), "YYYY-MM-DD", true).startOf("day");
                const extraStorageSpaceGb = Number((_c = company === null || company === void 0 ? void 0 : company.extra_storage_space) !== null && _c !== void 0 ? _c : 0);
                const paidDate = new Date(today);
                const renewAt = (_d = company === null || company === void 0 ? void 0 : company.extra_storage_renew_at) !== null && _d !== void 0 ? _d : null;
                try {
                    if (!companyUuid || !renewDate.isValid() || extraStorageSpaceGb <= 0) {
                        continue;
                    }
                    const graceDate = renewDate.clone().add(7, "days").startOf("day");
                    const graceDateString = graceDate.format("YYYY-MM-DD");
                    const nextRenewDate = renewDate.clone().add(1, "months").startOf("month").format("YYYY-MM-DD");
                    if (todayMoment.isAfter(graceDate, "day")) {
                        yield Company_1.default.update({
                            extra_storage_space: 0,
                            extra_storage_renew_at: null,
                        }, { where: { uuid: companyUuid } });
                        yield this.createFailedStorageBilling({
                            companyUuid,
                            extraStorageSpaceGb,
                            renewAt,
                            desc: `Extra storage removed after grace period (${graceDateString}).`,
                            paidDate,
                        });
                        continue;
                    }
                    const plan = yield Plan_1.default.findOne({
                        where: { uuid: company === null || company === void 0 ? void 0 : company.plan_uuid },
                        attributes: ["uuid", "per_gb_price"],
                    });
                    if (!plan) {
                        yield this.createFailedStorageBilling({
                            companyUuid,
                            extraStorageSpaceGb,
                            renewAt,
                            desc: "Extra storage renewal skipped - plan not found.",
                            paidDate,
                        });
                        continue;
                    }
                    const perGbPrice = Number((_e = plan === null || plan === void 0 ? void 0 : plan.per_gb_price) !== null && _e !== void 0 ? _e : 0);
                    const totalAmount = Number((extraStorageSpaceGb * perGbPrice).toFixed(2));
                    const chargeAmountInCents = Math.round(totalAmount * 100);
                    if (!Number.isFinite(chargeAmountInCents) || chargeAmountInCents <= 0) {
                        yield this.createFailedStorageBilling({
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
                    const customerId = String((_f = company === null || company === void 0 ? void 0 : company.stripe_token) !== null && _f !== void 0 ? _f : "").trim();
                    if (!customerId) {
                        yield this.createFailedStorageBilling({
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
                    const card = yield Card_1.default.findOne({
                        where: { company_uuid: companyUuid, is_primary: 1 },
                        attributes: ["user_uuid", "payment_method_id"],
                    });
                    const paymentMethodId = String((_g = card === null || card === void 0 ? void 0 : card.payment_method_id) !== null && _g !== void 0 ? _g : "").trim();
                    if (!paymentMethodId) {
                        yield this.createFailedStorageBilling({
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
                    const paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(chargeAmountInCents, "usd", customerId, paymentMethodId, {
                        purpose: "renew_extra_storage",
                        triggered_by: "extra_storage_renew",
                        user_id: (_h = card === null || card === void 0 ? void 0 : card.user_uuid) !== null && _h !== void 0 ? _h : null,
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
                    }, companyUuid, true, {
                        idempotencyKey: `extra-storage-renew-${companyUuid}-${extraStorageSpaceGb}-${chargeAmountInCents}-${today}`,
                    });
                    if (!(paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.success)) {
                        yield this.createFailedStorageBilling({
                            companyUuid,
                            extraStorageSpaceGb,
                            renewAt,
                            desc: `Extra storage renewal failed: ${String((_j = paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) !== null && _j !== void 0 ? _j : "Unknown payment error")}`,
                            paidDate,
                            perGbPrice,
                            totalAmount,
                        });
                        continue;
                    }
                }
                catch (error) {
                    yield this.createFailedStorageBilling({
                        companyUuid,
                        extraStorageSpaceGb,
                        renewAt,
                        desc: `Error processing extra storage renewal for company ${companyUuid}: ${error === null || error === void 0 ? void 0 : error.message}`,
                        paidDate,
                    });
                    console.error(`CRON:- renewExtraStorageCron error processing extra storage renewal for company ${companyUuid}:`, error === null || error === void 0 ? void 0 : error.message);
                }
            }
            return true;
        });
    }
}
CronController.isCompanyUsedStorageSyncRunning = false;
CronController.isLowBalanceEmailAlertRunning = false;
CronController.isStorageLimitSocketNotificationRunning = false;
CronController.isPlanExpiryCheckRunning = false;
CronController.isAutoRechargeLowBalanceRunning = false;
CronController.isAdminNotificationCronRunning = false;
CronController.isQueueMetricAlertsRunning = false;
/** Per-company "last refill" clock (in-process second belt beside the Stripe idempotency key). */
CronController.autoRechargeLastRun = new Map();
exports.default = CronController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
