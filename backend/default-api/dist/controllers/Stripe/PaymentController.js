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
const database_1 = require("../../config/database");
const BaseController_1 = __importDefault(require("../BaseController"));
const Company_1 = __importDefault(require("../../models/Company"));
const stripe_1 = __importDefault(require("stripe"));
const Plan_1 = __importDefault(require("../../models/Plan"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const moment_1 = __importDefault(require("moment"));
const Billing_1 = __importDefault(require("../../models/Billing"));
const Card_1 = __importDefault(require("../../models/Card"));
const User_1 = __importDefault(require("../../models/User"));
const utils_1 = require("../../utils");
const stripeHelper_1 = require("../../helpers/stripeHelper");
const authHelper_1 = require("../../helpers/authHelper");
const SmsController_1 = require("../SmsController");
const DidwwControllerOwn_1 = __importDefault(require("../DID/DidwwControllerOwn"));
const CompanyLicense_1 = __importDefault(require("../../models/CompanyLicense"));
const CompanyAddon_1 = __importDefault(require("../../models/CompanyAddon"));
const AddonCatalogue_1 = require("../../helpers/AddonCatalogue");
const DeviceSecurityModel_1 = __importDefault(require("../../models/DeviceSecurityModel"));
const sequelize_1 = require("sequelize");
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const RequestPlan_1 = __importDefault(require("../../models/RequestPlan"));
const SocketApiService_1 = require("../../services/SocketApiService");
const PaymentWebhook_1 = __importDefault(require("../../models/PaymentWebhook"));
const PaymentDispute_1 = __importDefault(require("../../models/PaymentDispute"));
const TelnyxService_1 = require("../../services/TelnyxService");
const AlertService_1 = require("../../services/alerts/AlertService");
const dotenv = require("dotenv");
dotenv.config();
class PaymentController extends BaseController_1.default {
    constructor() {
        super();
        this.paymentStatusWebhook = this.paymentStatusWebhook.bind(this);
        this.handleExtraStorageRenewWebhookSuccess = this.handleExtraStorageRenewWebhookSuccess.bind(this);
        /*MCM_PAYMENT_BIND_V1*/
        /* The routes hand Express these methods bare (Main.charge, ...), so
           without a bound copy `this` is undefined inside them and a FAILED
           payment throws on this.ingestPaymentFailureAlert, hiding Stripe's
           reason and dropping the failure alert. */
        this.charge = this.charge.bind(this);
        this.addFundV2 = this.addFundV2.bind(this);
        this.upgradeTrialPlan = this.upgradeTrialPlan.bind(this);
        this.renewPlanPayment = this.renewPlanPayment.bind(this);
    }
    resetLowBalanceEmailFlag(userUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const normalizedUserUuid = String(userUuid !== null && userUuid !== void 0 ? userUuid : "").trim();
            if (!normalizedUserUuid) {
                return;
            }
            const user = yield User_1.default.findOne({
                where: { uuid: normalizedUserUuid },
                attributes: ["uuid", "low_balance_settings"],
            });
            if (!user) {
                return;
            }
            yield user.update({
                low_balance_settings: Object.assign(Object.assign({}, ((_a = user === null || user === void 0 ? void 0 : user.low_balance_settings) !== null && _a !== void 0 ? _a : {})), { email_send: true }),
            });
        });
    }
    ingestPaymentFailureAlert(params) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7;
        const paymentIntent = params.paymentIntent;
        const metadata = (_a = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) !== null && _a !== void 0 ? _a : {};
        const userUuid = String((_e = (_d = (_c = (_b = params.user) === null || _b === void 0 ? void 0 : _b.uuid) !== null && _c !== void 0 ? _c : metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _d !== void 0 ? _d : metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _e !== void 0 ? _e : "").trim() ||
            null;
        const companyUuid = String((_l = (_k = (_j = (_g = (_f = params.company) === null || _f === void 0 ? void 0 : _f.uuid) !== null && _g !== void 0 ? _g : (_h = params.company) === null || _h === void 0 ? void 0 : _h.company_uuid) !== null && _j !== void 0 ? _j : metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _k !== void 0 ? _k : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _l !== void 0 ? _l : "").trim() || null;
        const paymentIntentId = this.extractStripeReferenceId(paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.id);
        const paymentMethodId = (_o = (_m = params.paymentMethodId) !== null && _m !== void 0 ? _m : this.extractStripeReferenceId(paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.payment_method)) !== null && _o !== void 0 ? _o : this.extractStripeReferenceId((_p = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.last_payment_error) === null || _p === void 0 ? void 0 : _p.payment_method);
        const amount = (_q = params.amount) !== null && _q !== void 0 ? _q : (Number.isFinite(Number(paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.amount))
            ? Number(paymentIntent.amount) / 100
            : null);
        const scopeValue = userUuid || companyUuid || paymentIntentId || "unknown";
        void AlertService_1.AlertService.ingestSignal("payment_failed_velocity", {
            scopeType: userUuid ? "user" : companyUuid ? "company" : "system",
            scopeValue,
            userUuid,
            companyUuid,
            payload: Object.assign({ payment_intent_id: paymentIntentId || null, payment_method_id: paymentMethodId || null, charge_amount: amount, currency: (_r = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.currency) !== null && _r !== void 0 ? _r : null, status: (_s = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.status) !== null && _s !== void 0 ? _s : null, payment_type: (_v = (_u = (_t = params.paymentType) !== null && _t !== void 0 ? _t : metadata === null || metadata === void 0 ? void 0 : metadata.triggered_by) !== null && _u !== void 0 ? _u : metadata === null || metadata === void 0 ? void 0 : metadata.purpose) !== null && _v !== void 0 ? _v : null, triggered_by: (_w = metadata === null || metadata === void 0 ? void 0 : metadata.triggered_by) !== null && _w !== void 0 ? _w : null, purpose: (_x = metadata === null || metadata === void 0 ? void 0 : metadata.purpose) !== null && _x !== void 0 ? _x : null, message: (_0 = (_y = params.message) !== null && _y !== void 0 ? _y : (_z = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.last_payment_error) === null || _z === void 0 ? void 0 : _z.message) !== null && _0 !== void 0 ? _0 : null, failure_code: (_2 = (_1 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.last_payment_error) === null || _1 === void 0 ? void 0 : _1.code) !== null && _2 !== void 0 ? _2 : null, failure_decline_code: (_4 = (_3 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.last_payment_error) === null || _3 === void 0 ? void 0 : _3.decline_code) !== null && _4 !== void 0 ? _4 : null, ip_address: (_5 = metadata === null || metadata === void 0 ? void 0 : metadata.ip_address) !== null && _5 !== void 0 ? _5 : null, user_agent: (_6 = metadata === null || metadata === void 0 ? void 0 : metadata.user_agent) !== null && _6 !== void 0 ? _6 : null }, ((_7 = params.extraPayload) !== null && _7 !== void 0 ? _7 : {})),
        }).then((alertResult) => {
            var _a;
            if ((alertResult === null || alertResult === void 0 ? void 0 : alertResult.shouldNotify) && userUuid) {
                CommonHelper_1.default.sendSecurityAlertNotification(alertResult.alert, userUuid, {
                    actionPath: (_a = alertResult === null || alertResult === void 0 ? void 0 : alertResult.rule) === null || _a === void 0 ? void 0 : _a.actionPath,
                }).catch((notificationError) => {
                    console.error("PaymentController ~ ingestPaymentFailureAlert ~ notification error:", notificationError);
                });
            }
        }).catch((alertError) => {
            console.error("PaymentController ~ ingestPaymentFailureAlert ~ error:", alertError);
        });
    }
    ingestAutoRechargeFailureAlert(params) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w;
        const paymentIntent = params.paymentIntent;
        const metadata = (_a = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) !== null && _a !== void 0 ? _a : {};
        const userUuid = String((_e = (_d = (_c = (_b = params.user) === null || _b === void 0 ? void 0 : _b.uuid) !== null && _c !== void 0 ? _c : metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _d !== void 0 ? _d : metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _e !== void 0 ? _e : "").trim() ||
            null;
        const companyUuid = String((_l = (_k = (_j = (_g = (_f = params.company) === null || _f === void 0 ? void 0 : _f.uuid) !== null && _g !== void 0 ? _g : (_h = params.company) === null || _h === void 0 ? void 0 : _h.company_uuid) !== null && _j !== void 0 ? _j : metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _k !== void 0 ? _k : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _l !== void 0 ? _l : "").trim() || null;
        const scopeValue = userUuid || companyUuid || this.extractStripeReferenceId(paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.id) || "unknown";
        void AlertService_1.AlertService.ingestSignal("auto_recharge_failure_velocity", {
            scopeType: userUuid ? "user" : companyUuid ? "company" : "system",
            scopeValue,
            userUuid,
            companyUuid,
            payload: {
                payment_intent_id: this.extractStripeReferenceId(paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.id) || null,
                refill_amount: (_o = (_m = metadata === null || metadata === void 0 ? void 0 : metadata.refill_amount) !== null && _m !== void 0 ? _m : params.amount) !== null && _o !== void 0 ? _o : null,
                threshold_amount: (_p = metadata === null || metadata === void 0 ? void 0 : metadata.threshold_amount) !== null && _p !== void 0 ? _p : null,
                balance: (_q = metadata === null || metadata === void 0 ? void 0 : metadata.balance) !== null && _q !== void 0 ? _q : null,
                message: (_t = (_r = params.message) !== null && _r !== void 0 ? _r : (_s = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.last_payment_error) === null || _s === void 0 ? void 0 : _s.message) !== null && _t !== void 0 ? _t : null,
                status: (_u = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.status) !== null && _u !== void 0 ? _u : null,
                ip_address: (_v = metadata === null || metadata === void 0 ? void 0 : metadata.ip_address) !== null && _v !== void 0 ? _v : null,
                user_agent: (_w = metadata === null || metadata === void 0 ? void 0 : metadata.user_agent) !== null && _w !== void 0 ? _w : null,
            },
        }).then((alertResult) => {
            var _a;
            if ((alertResult === null || alertResult === void 0 ? void 0 : alertResult.shouldNotify) && userUuid) {
                CommonHelper_1.default.sendSecurityAlertNotification(alertResult.alert, userUuid, {
                    actionPath: (_a = alertResult === null || alertResult === void 0 ? void 0 : alertResult.rule) === null || _a === void 0 ? void 0 : _a.actionPath,
                }).catch((notificationError) => {
                    console.error("PaymentController ~ ingestAutoRechargeFailureAlert ~ notification error:", notificationError);
                });
            }
        }).catch((alertError) => {
            console.error("PaymentController ~ ingestAutoRechargeFailureAlert ~ error:", alertError);
        });
    }
    ingestPaymentSuccessVelocityAlert(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x;
            try {
                const paymentIntent = params.paymentIntent;
                const metadata = (_a = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) !== null && _a !== void 0 ? _a : {};
                const userUuid = String((_e = (_d = (_c = (_b = params.user) === null || _b === void 0 ? void 0 : _b.uuid) !== null && _c !== void 0 ? _c : metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _d !== void 0 ? _d : metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _e !== void 0 ? _e : "").trim() ||
                    null;
                if (!userUuid) {
                    return;
                }
                const user = ((_f = params.user) === null || _f === void 0 ? void 0 : _f.created_at)
                    ? params.user
                    : yield User_1.default.findOne({
                        where: { uuid: userUuid },
                        attributes: ["uuid", "company_uuid", "created_at"],
                        raw: true,
                    });
                if (!(user === null || user === void 0 ? void 0 : user.created_at)) {
                    return;
                }
                const accountAgeDays = Math.abs((0, moment_1.default)().diff((0, moment_1.default)(user.created_at), "days"));
                if (accountAgeDays > 7) {
                    return;
                }
                const companyUuid = String((_o = (_m = (_l = (_k = (_h = (_g = params.company) === null || _g === void 0 ? void 0 : _g.uuid) !== null && _h !== void 0 ? _h : (_j = params.company) === null || _j === void 0 ? void 0 : _j.company_uuid) !== null && _k !== void 0 ? _k : user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _l !== void 0 ? _l : metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _m !== void 0 ? _m : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _o !== void 0 ? _o : "").trim() || null;
                const paymentIp = String((_r = (_p = metadata === null || metadata === void 0 ? void 0 : metadata.ip_address) !== null && _p !== void 0 ? _p : (_q = params.billing) === null || _q === void 0 ? void 0 : _q.ip_address) !== null && _r !== void 0 ? _r : "").trim() || null;
                const baseWhere = {
                    user_uuid: userUuid,
                    type: {
                        [sequelize_1.Op.in]: ["Account Refill", "TOPUP", "AUTO_RECHARGE"],
                    },
                    status: "Completed",
                };
                const [countOneHour, countOneDay, amountOneHour, amountOneDay] = yield Promise.all([
                    Billing_1.default.count({
                        where: Object.assign(Object.assign({}, baseWhere), { created_at: {
                                [sequelize_1.Op.gte]: (0, moment_1.default)().subtract(1, "hour").toDate(),
                            } }),
                    }),
                    Billing_1.default.count({
                        where: Object.assign(Object.assign({}, baseWhere), { created_at: {
                                [sequelize_1.Op.gte]: (0, moment_1.default)().subtract(24, "hours").toDate(),
                            } }),
                    }),
                    Billing_1.default.sum("amount", {
                        where: Object.assign(Object.assign({}, baseWhere), { created_at: {
                                [sequelize_1.Op.gte]: (0, moment_1.default)().subtract(1, "hour").toDate(),
                            } }),
                    }),
                    Billing_1.default.sum("amount", {
                        where: Object.assign(Object.assign({}, baseWhere), { created_at: {
                                [sequelize_1.Op.gte]: (0, moment_1.default)().subtract(24, "hours").toDate(),
                            } }),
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
                        payment_intent_id: this.extractStripeReferenceId(paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.id),
                        billing_uuid: ((_s = params.billing) === null || _s === void 0 ? void 0 : _s.uuid) || null,
                        amount: (_t = params.amount) !== null && _t !== void 0 ? _t : null,
                        triggered_by: (_u = metadata === null || metadata === void 0 ? void 0 : metadata.triggered_by) !== null && _u !== void 0 ? _u : null,
                        purpose: (_v = metadata === null || metadata === void 0 ? void 0 : metadata.purpose) !== null && _v !== void 0 ? _v : null,
                    },
                };
                const countAlert = yield AlertService_1.AlertService.evaluateMetric("payment_success_velocity_new_account", [
                    { label: "1 hour", value: Number(countOneHour || 0) },
                    { label: "24 hours", value: Number(countOneDay || 0) },
                ], alertContext);
                if (countAlert === null || countAlert === void 0 ? void 0 : countAlert.shouldNotify) {
                    yield CommonHelper_1.default.sendSecurityAlertNotification(countAlert.alert, userUuid, {
                        actionPath: (_w = countAlert === null || countAlert === void 0 ? void 0 : countAlert.rule) === null || _w === void 0 ? void 0 : _w.actionPath,
                    }).catch((notificationError) => {
                        console.error("PaymentController ~ ingestPaymentSuccessVelocityAlert ~ count notification error:", notificationError);
                    });
                }
                const amountAlert = yield AlertService_1.AlertService.evaluateMetric("payment_amount_velocity_new_account", [
                    { label: "1 hour", value: Number(amountOneHour || 0) },
                    { label: "24 hours", value: Number(amountOneDay || 0) },
                ], Object.assign(Object.assign({}, alertContext), (paymentIp
                    ? {
                        scopeType: "ip",
                        scopeValue: paymentIp,
                    }
                    : {})));
                if (amountAlert === null || amountAlert === void 0 ? void 0 : amountAlert.shouldNotify) {
                    yield CommonHelper_1.default.sendSecurityAlertNotification(amountAlert.alert, userUuid, {
                        actionPath: (_x = amountAlert === null || amountAlert === void 0 ? void 0 : amountAlert.rule) === null || _x === void 0 ? void 0 : _x.actionPath,
                    }).catch((notificationError) => {
                        console.error("PaymentController ~ ingestPaymentSuccessVelocityAlert ~ amount notification error:", notificationError);
                    });
                }
            }
            catch (error) {
                console.error("PaymentController ~ ingestPaymentSuccessVelocityAlert ~ error:", error);
            }
        });
    }
    parseJsonMetadata(value, fallback = null) {
        if (value === null || value === undefined)
            return fallback;
        if (typeof value !== "string")
            return value;
        try {
            return JSON.parse(value);
        }
        catch (_a) {
            return fallback;
        }
    }
    stringifyWebhookPayload(value) {
        if (value === null || value === undefined)
            return null;
        if (Buffer.isBuffer(value))
            return value.toString("utf8");
        if (typeof value === "string")
            return value;
        try {
            return JSON.stringify(value);
        }
        catch (_a) {
            return null;
        }
    }
    buildStripeWebhookLogResponse(event) {
        var _a, _b, _c, _d, _e, _f;
        const eventObject = (_b = (_a = event === null || event === void 0 ? void 0 : event.data) === null || _a === void 0 ? void 0 : _a.object) !== null && _b !== void 0 ? _b : {};
        return this.stringifyWebhookPayload({
            event_id: String((_c = event === null || event === void 0 ? void 0 : event.id) !== null && _c !== void 0 ? _c : "").trim(),
            event_type: String((_d = event === null || event === void 0 ? void 0 : event.type) !== null && _d !== void 0 ? _d : "").trim(),
            object_id: String((_e = eventObject === null || eventObject === void 0 ? void 0 : eventObject.id) !== null && _e !== void 0 ? _e : "").trim() || null,
            created: (_f = event === null || event === void 0 ? void 0 : event.created) !== null && _f !== void 0 ? _f : null,
        });
    }
    acquireStripeWebhookLock(event) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const eventId = String((_a = event === null || event === void 0 ? void 0 : event.id) !== null && _a !== void 0 ? _a : "").trim();
            if (!eventId) {
                throw new Error("Stripe webhook event id is missing.");
            }
            try {
                yield PaymentWebhook_1.default.create({
                    provider: "stripe",
                    event_id: eventId,
                    response: this.buildStripeWebhookLogResponse(event),
                });
                return true;
            }
            catch (error) {
                if (error instanceof sequelize_1.UniqueConstraintError) {
                    return false;
                }
                throw error;
            }
        });
    }
    extractStripeReferenceId(value) {
        var _a;
        if (!value)
            return "";
        if (typeof value === "string")
            return value.trim();
        if (typeof value === "object")
            return String((_a = value === null || value === void 0 ? void 0 : value.id) !== null && _a !== void 0 ? _a : "").trim();
        return String(value).trim();
    }
    buildStripeDateFromTimestamp(value) {
        const timestamp = Number(value);
        if (!Number.isFinite(timestamp) || timestamp <= 0)
            return null;
        return new Date(timestamp * 1000);
    }
    findCompanyByStripeCustomerId(customerId) {
        return __awaiter(this, void 0, void 0, function* () {
            const resolvedCustomerId = String(customerId !== null && customerId !== void 0 ? customerId : "").trim();
            if (!resolvedCustomerId)
                return null;
            /*MCM_STRIPE_MODES_V2*/
            return require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, resolvedCustomerId);
        });
    }
    resolveStripePaymentContext(paymentIntentId) {
        return __awaiter(this, void 0, void 0, function* () {
            const resolvedPaymentIntentId = this.extractStripeReferenceId(paymentIntentId);
            let billing = null;
            let company = null;
            let user = null;
            if (resolvedPaymentIntentId) {
                billing = yield Billing_1.default.findOne({
                    where: { charge_token: resolvedPaymentIntentId },
                    order: [["created_at", "DESC"]],
                });
                if (billing === null || billing === void 0 ? void 0 : billing.company_uuid) {
                    company = yield Company_1.default.findOne({
                        where: { uuid: billing.company_uuid },
                    });
                }
                if (billing === null || billing === void 0 ? void 0 : billing.user_uuid) {
                    user = yield User_1.default.findOne({
                        where: { uuid: billing.user_uuid },
                    });
                }
            }
            if (!user && company) {
                user = yield User_1.default.findOne({
                    where: { company_uuid: company.uuid },
                });
            }
            return { billing, company, user };
        });
    }
    resolveStripeWebhookContextFromObject(eventObject) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const metadata = (_a = eventObject === null || eventObject === void 0 ? void 0 : eventObject.metadata) !== null && _a !== void 0 ? _a : {};
            const metadataCompanyUuid = String((_c = (_b = metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _b !== void 0 ? _b : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _c !== void 0 ? _c : "").trim();
            const metadataUserUuid = String((_e = (_d = metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _d !== void 0 ? _d : metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _e !== void 0 ? _e : "").trim();
            const customerId = this.extractStripeReferenceId(eventObject === null || eventObject === void 0 ? void 0 : eventObject.customer);
            const paymentIntentId = this.extractStripeReferenceId(eventObject === null || eventObject === void 0 ? void 0 : eventObject.payment_intent);
            let company = null;
            let user = null;
            let billing = null;
            if (metadataCompanyUuid) {
                company = yield Company_1.default.findOne({
                    where: { uuid: metadataCompanyUuid },
                });
            }
            if (metadataUserUuid) {
                user = yield User_1.default.findOne({
                    where: { uuid: metadataUserUuid },
                });
            }
            if (!company && customerId) {
                company = yield this.findCompanyByStripeCustomerId(customerId);
            }
            if (paymentIntentId && (!company || !user)) {
                const paymentContext = yield this.resolveStripePaymentContext(paymentIntentId);
                billing = paymentContext.billing;
                company = company !== null && company !== void 0 ? company : paymentContext.company;
                user = user !== null && user !== void 0 ? user : paymentContext.user;
            }
            if (!company && (user === null || user === void 0 ? void 0 : user.company_uuid)) {
                company = yield Company_1.default.findOne({
                    where: { uuid: user.company_uuid },
                });
            }
            if (!user && company) {
                user = yield User_1.default.findOne({
                    where: { company_uuid: company.uuid },
                });
            }
            return {
                companyUuid: String((_g = (_f = company === null || company === void 0 ? void 0 : company.uuid) !== null && _f !== void 0 ? _f : metadataCompanyUuid) !== null && _g !== void 0 ? _g : "").trim(),
                company,
                user,
                billing,
            };
        });
    }
    normalizeStringList(value) {
        if (Array.isArray(value)) {
            return Array.from(new Set(value
                .map((item) => String(item !== null && item !== void 0 ? item : "").trim())
                .filter(Boolean)));
        }
        if (typeof value === "string") {
            const trimmedValue = value.trim();
            if (!trimmedValue)
                return [];
            if (trimmedValue.startsWith("[")) {
                const parsedArray = this.parseJsonMetadata(trimmedValue, []);
                if (Array.isArray(parsedArray)) {
                    return this.normalizeStringList(parsedArray);
                }
            }
            return Array.from(new Set(trimmedValue
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean)));
        }
        return [];
    }
    buildDidPurchaseRequestFromMetadata(metadata) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t;
        const resolvedDidCity = String((_b = (_a = metadata === null || metadata === void 0 ? void 0 : metadata.did_city) !== null && _a !== void 0 ? _a : metadata === null || metadata === void 0 ? void 0 : metadata.city) !== null && _b !== void 0 ? _b : "").trim();
        const resolvedDidState = String((_d = (_c = metadata === null || metadata === void 0 ? void 0 : metadata.did_state) !== null && _c !== void 0 ? _c : metadata === null || metadata === void 0 ? void 0 : metadata.state) !== null && _d !== void 0 ? _d : "").trim();
        return {
            amount: Number((_e = metadata === null || metadata === void 0 ? void 0 : metadata.cost) !== null && _e !== void 0 ? _e : 0),
            country: String((_f = metadata === null || metadata === void 0 ? void 0 : metadata.did_country) !== null && _f !== void 0 ? _f : "").trim(),
            country_iso: String((_g = metadata === null || metadata === void 0 ? void 0 : metadata.did_country_iso) !== null && _g !== void 0 ? _g : "").trim(),
            city: resolvedDidCity,
            did_city: resolvedDidCity,
            state: resolvedDidState,
            did_state: resolvedDidState,
            name: String((_h = metadata === null || metadata === void 0 ? void 0 : metadata.did_name) !== null && _h !== void 0 ? _h : "").trim(),
            site: String((_j = metadata === null || metadata === void 0 ? void 0 : metadata.did_site_uuid) !== null && _j !== void 0 ? _j : "").trim(),
            did_type: String((_k = metadata === null || metadata === void 0 ? void 0 : metadata.did_type) !== null && _k !== void 0 ? _k : "").trim() || "L",
            package_uuid: String((_l = metadata === null || metadata === void 0 ? void 0 : metadata.did_package_uuid) !== null && _l !== void 0 ? _l : "").trim() || null,
            features: this.parseJsonMetadata(metadata === null || metadata === void 0 ? void 0 : metadata.did_features, null),
            reservation_id: String((_m = metadata === null || metadata === void 0 ? void 0 : metadata.did_reservation_id) !== null && _m !== void 0 ? _m : "").trim() || null,
            monthly_cost: Number((_p = (_o = metadata === null || metadata === void 0 ? void 0 : metadata.did_monthly_cost) !== null && _o !== void 0 ? _o : metadata === null || metadata === void 0 ? void 0 : metadata.original_price) !== null && _p !== void 0 ? _p : 0),
            setup_cost: Number((_q = metadata === null || metadata === void 0 ? void 0 : metadata.did_setup_cost) !== null && _q !== void 0 ? _q : 0),
            did_provider: String((_r = metadata === null || metadata === void 0 ? void 0 : metadata.did_provider) !== null && _r !== void 0 ? _r : "").trim(),
            is_fax_enabled: String((_s = metadata === null || metadata === void 0 ? void 0 : metadata.is_fax_enabled) !== null && _s !== void 0 ? _s : "").toLowerCase() === "true",
            callback_url: String((_t = metadata === null || metadata === void 0 ? void 0 : metadata.did_callback_url) !== null && _t !== void 0 ? _t : "").trim() || null,
        };
    }
    resolveNotificationDomain(company, user) {
        var _a, _b, _c;
        const companyDbName = String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "").trim();
        if (companyDbName) {
            return companyDbName
                .replace("mcm_", "")
                .concat((_b = process.env.DOMAIN_SUFFIX) !== null && _b !== void 0 ? _b : "")
                .replace("@", ".");
        }
        return String((_c = user === null || user === void 0 ? void 0 : user.domain) !== null && _c !== void 0 ? _c : "").trim();
    }
    sendDidPurchaseFailureSocketNotification(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company, user, didNumbers = [], failureMessage, } = params;
            const resolvedEmail = String((_a = user === null || user === void 0 ? void 0 : user.email) !== null && _a !== void 0 ? _a : "").trim();
            if (!resolvedEmail) {
                return;
            }
            const formattedDidNumbers = didNumbers
                .map((value) => String(value !== null && value !== void 0 ? value : "").trim())
                .filter(Boolean);
            const didNumberText = formattedDidNumbers.join(", ");
            const domain = this.resolveNotificationDomain(company, user);
            const description = didNumberText
                ? `Your DID purchase for ${didNumberText} could not be completed. The payment authorization was canceled.`
                : "Your DID purchase could not be completed. The payment authorization was canceled.";
            const failureEmailNumber = String(didNumberText || "").replace(/[<>&"]/g, "");
            const failureEmailHtml = [
                '<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;color:#1F2933;line-height:1.5">',
                "<p>Hello" + (String((user && user.first_name) || "").trim() ? " " + String(user.first_name).replace(/[<>&"]/g, "") : "") + ",</p>",
                "<p>We could not finish setting up " + (failureEmailNumber ? "<b>" + failureEmailNumber + "</b>" : "the number you ordered") + ", so the order was cancelled.</p>",
                '<p style="border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0"><b>Your card has not been charged.</b> The payment was only authorised, and that authorisation has been released. Depending on your bank it can take a few days to disappear from your statement.</p>',
                "<p>Nothing is reserved, so you can try again whenever you like. If this keeps happening, reply to this email and quote the number above.</p>",
                '<p style="color:#5A6572;font-size:13px">My Country Mobile</p>',
                "</div>",
            ].join("");
            yield SmsController_1.SmsController.sendNotification({
                type: "did_purchase",
                /* did-purchase-failure-email: this was `null`, so a failed
                   purchase reached only an open tab. template:false with a raw
                   html body is how personNotify already sends mail. */
                email_notification: {
                    subject: failureEmailNumber
                        ? "We could not complete your number purchase (" + failureEmailNumber + ")"
                        : "We could not complete your number purchase",
                    body: failureEmailHtml,
                    template: false,
                },
                socket_notification: {
                    data: {
                        domain,
                        extension: user === null || user === void 0 ? void 0 : user.extension,
                        type: "did_purchase",
                        status: "failed",
                        from: "INTERNAL",
                        didNumber: didNumberText,
                        time: new Date(),
                        description,
                        error_message: String(failureMessage !== null && failureMessage !== void 0 ? failureMessage : "").trim() || null,
                    },
                },
                sms_notification: null,
            }, resolvedEmail, null, null, (_c = (_b = company === null || company === void 0 ? void 0 : company.uuid) !== null && _b !== void 0 ? _b : user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _c !== void 0 ? _c : null);
        });
    }
    rollbackManualCaptureDidPurchase(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { providerDidEntries = [], createdDidRecords = [], userData, } = params;
            const didw = new DidwwControllerOwn_1.default();
            const releasedDids = new Set();
            const didEntries = [
                ...createdDidRecords.map((record) => {
                    var _a, _b, _c;
                    return ({
                        uuid: (_a = record === null || record === void 0 ? void 0 : record.uuid) !== null && _a !== void 0 ? _a : null,
                        did_number: (_b = record === null || record === void 0 ? void 0 : record.did_number) !== null && _b !== void 0 ? _b : null,
                        provider: (record === null || record === void 0 ? void 0 : record.is_fax_enabled) ? "telnyx" : "didww",
                        provider_id: (_c = record === null || record === void 0 ? void 0 : record.did_id) !== null && _c !== void 0 ? _c : null,
                    });
                }),
                ...providerDidEntries.map((record) => {
                    var _a, _b, _c, _d, _e;
                    return ({
                        uuid: null,
                        did_number: (_b = (_a = record === null || record === void 0 ? void 0 : record.didNumber) !== null && _a !== void 0 ? _a : record === null || record === void 0 ? void 0 : record.did_number) !== null && _b !== void 0 ? _b : null,
                        provider: String((_c = record === null || record === void 0 ? void 0 : record.provider) !== null && _c !== void 0 ? _c : "didww").toLowerCase(),
                        provider_id: (_e = (_d = record === null || record === void 0 ? void 0 : record.id) !== null && _d !== void 0 ? _d : record === null || record === void 0 ? void 0 : record.did_id) !== null && _e !== void 0 ? _e : null,
                    });
                }),
            ];
            for (const entry of didEntries) {
                const rawDidNumber = String((_a = entry === null || entry === void 0 ? void 0 : entry.did_number) !== null && _a !== void 0 ? _a : "").trim();
                const didUuid = String((_b = entry === null || entry === void 0 ? void 0 : entry.uuid) !== null && _b !== void 0 ? _b : "").trim();
                const provider = String((_c = entry === null || entry === void 0 ? void 0 : entry.provider) !== null && _c !== void 0 ? _c : "didww").toLowerCase();
                const providerId = String((_d = entry === null || entry === void 0 ? void 0 : entry.provider_id) !== null && _d !== void 0 ? _d : "").trim();
                const normalizedDidNumber = rawDidNumber ? CommonHelper_1.default.sanitizePhoneNumber(rawDidNumber, false) : "";
                const releaseKey = provider === "telnyx" ? `${provider}:${providerId}` : `${provider}:${rawDidNumber}`;
                if ((rawDidNumber || providerId) && !releasedDids.has(releaseKey)) {
                    releasedDids.add(releaseKey);
                    try {
                        if (provider === "telnyx") {
                            yield TelnyxService_1.TelnyxService.releaseFaxDidNumber(providerId, userData === null || userData === void 0 ? void 0 : userData.company_uuid);
                        }
                        else {
                            yield didw.releaseNumber(rawDidNumber, userData);
                        }
                    }
                    catch (releaseError) {
                        console.error(`Failed to release DID ${rawDidNumber} after manual-capture error:`, releaseError === null || releaseError === void 0 ? void 0 : releaseError.message);
                    }
                }
                const whereClauses = [];
                if (didUuid)
                    whereClauses.push({ uuid: didUuid });
                if (rawDidNumber)
                    whereClauses.push({ did_number: rawDidNumber });
                if (normalizedDidNumber && normalizedDidNumber !== rawDidNumber) {
                    whereClauses.push({ did_number: normalizedDidNumber });
                }
                if (whereClauses.length === 0) {
                    continue;
                }
                try {
                    yield DIDNumber_1.default.update({
                        deleted_at: new Date(),
                        forward_call_actions: null,
                        settings: null,
                    }, {
                        where: {
                            [sequelize_1.Op.or]: whereClauses,
                        },
                    });
                }
                catch (deleteError) {
                    console.error(`Failed to soft-delete DID after manual-capture error (${rawDidNumber || didUuid}):`, deleteError === null || deleteError === void 0 ? void 0 : deleteError.message);
                }
            }
        });
    }
    sendDidPurchaseEmailNotification(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
            const { company, user, requestedData, createdDidRecords = [], providerDidEntries = [], fallbackDidNumbers = [], totalAmount, } = params;
            const resolvedEmail = String((_a = user === null || user === void 0 ? void 0 : user.email) !== null && _a !== void 0 ? _a : "").trim();
            if (!resolvedEmail) {
                return;
            }
            const actualDidNumbers = Array.from(new Set([
                ...createdDidRecords.map((did) => did === null || did === void 0 ? void 0 : did.did_number),
                ...providerDidEntries.map((did) => { var _a; return (_a = did === null || did === void 0 ? void 0 : did.didNumber) !== null && _a !== void 0 ? _a : did === null || did === void 0 ? void 0 : did.did_number; }),
            ]
                .map((value) => CommonHelper_1.default.normalizePurchasedDidNumber(value))
                .filter(Boolean)));
            const fallbackDidNumberList = Array.from(new Set(fallbackDidNumbers
                .map((value) => CommonHelper_1.default.normalizePurchasedDidNumber(value))
                .filter(Boolean)));
            const didNumbers = Array.from(new Set(actualDidNumbers.length > 0 ? actualDidNumbers : fallbackDidNumberList));
            if (didNumbers.length === 0) {
                return;
            }
            const firstProviderDid = (_b = providerDidEntries[0]) !== null && _b !== void 0 ? _b : {};
            const normalizedAmount = Number((_c = totalAmount !== null && totalAmount !== void 0 ? totalAmount : requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount) !== null && _c !== void 0 ? _c : 0);
            const amount = Number.isFinite(normalizedAmount)
                ? normalizedAmount.toFixed(2)
                : String((_d = totalAmount !== null && totalAmount !== void 0 ? totalAmount : requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount) !== null && _d !== void 0 ? _d : "");
            const domain = this.resolveNotificationDomain(company, user);
            const didNumberText = didNumbers.join(", ");
            const description = didNumberText
                ? `You've successfully purchased DID ${didNumberText}. You're all set!`
                : "You've successfully purchased your DID. You're all set!";
            yield SmsController_1.SmsController.sendNotification({
                type: "did_purchase",
                email_notification: {
                    subject: "Your main number is ready",
                    body: "BUY_DID_NOTIFICATION",
                    template: true,
                    data: {
                        name: `${(_e = user === null || user === void 0 ? void 0 : user.first_name) !== null && _e !== void 0 ? _e : ""} ${(_f = user === null || user === void 0 ? void 0 : user.last_name) !== null && _f !== void 0 ? _f : ""}`.trim(),
                        did_number: didNumbers.join(", "),
                        did_country: String((_h = (_g = firstProviderDid === null || firstProviderDid === void 0 ? void 0 : firstProviderDid.country) !== null && _g !== void 0 ? _g : requestedData === null || requestedData === void 0 ? void 0 : requestedData.country) !== null && _h !== void 0 ? _h : "").trim(),
                        did_state: String((_k = (_j = firstProviderDid === null || firstProviderDid === void 0 ? void 0 : firstProviderDid.state) !== null && _j !== void 0 ? _j : requestedData === null || requestedData === void 0 ? void 0 : requestedData.state) !== null && _k !== void 0 ? _k : "").trim(),
                        did_type: String((_l = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_type) !== null && _l !== void 0 ? _l : "L").trim(),
                        buy_date: (0, utils_1.formatDate)(),
                        amount,
                    },
                },
                socket_notification: {
                    data: {
                        domain,
                        extension: user === null || user === void 0 ? void 0 : user.extension,
                        type: "did_purchase",
                        status: "success",
                        from: "INTERNAL",
                        didNumber: didNumberText,
                        time: new Date(),
                        description,
                    },
                },
                sms_notification: null,
            }, resolvedEmail, null, null, (_o = (_m = company === null || company === void 0 ? void 0 : company.uuid) !== null && _m !== void 0 ? _m : user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _o !== void 0 ? _o : null);
        });
    }
    processManualCaptureDidPurchase(paymentIntent, company, user) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
            const metadata = ((_a = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) !== null && _a !== void 0 ? _a : {});
            if ((metadata === null || metadata === void 0 ? void 0 : metadata.triggered_by) !== "did_purchase" || paymentIntent.status !== "requires_capture") {
                return;
            }
            const companyUuid = String((_d = (_c = (_b = company === null || company === void 0 ? void 0 : company.uuid) !== null && _b !== void 0 ? _b : metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _c !== void 0 ? _c : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _d !== void 0 ? _d : "").trim();
            if (!companyUuid) {
                throw new Error("company_uuid missing for DID manual-capture flow.");
            }
            let resolvedCompany = company;
            if (!resolvedCompany) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                });
            }
            const existingState = String((_e = metadata === null || metadata === void 0 ? void 0 : metadata.did_manual_capture_status) !== null && _e !== void 0 ? _e : "")
                .trim()
                .toLowerCase();
            if (["processing", "captured", "canceled", "cancelled"].includes(existingState)) {
                return;
            }
            const didIds = (0, stripeHelper_1.parseMetadataList)(metadata, "did_ids");
            if (didIds.length === 0) {
                const failureMessage = "Missing did_ids metadata for DID purchase authorization.";
                yield (0, stripeHelper_1.updatePaymentIntentMetadata)(paymentIntent.id, {
                    did_manual_capture_status: "failed",
                    did_manual_capture_error: failureMessage.slice(0, 450),
                }, companyUuid);
                yield (0, stripeHelper_1.cancelPaymentIntent)(paymentIntent.id, companyUuid, "abandoned");
                throw new Error(failureMessage);
            }
            let resolvedUser = user;
            const userUuid = String((_g = (_f = metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _f !== void 0 ? _f : metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _g !== void 0 ? _g : "").trim();
            if (!resolvedUser && userUuid) {
                resolvedUser = yield User_1.default.findOne({ where: { uuid: userUuid } });
            }
            if (!resolvedUser) {
                resolvedUser = yield User_1.default.findOne({ where: { company_uuid: companyUuid } });
            }
            if (!resolvedUser) {
                const failureMessage = "Unable to resolve user for DID manual-capture flow.";
                yield (0, stripeHelper_1.updatePaymentIntentMetadata)(paymentIntent.id, {
                    did_manual_capture_status: "failed",
                    did_manual_capture_error: failureMessage.slice(0, 450),
                }, companyUuid);
                yield (0, stripeHelper_1.cancelPaymentIntent)(paymentIntent.id, companyUuid, "abandoned");
                throw new Error(failureMessage);
            }
            const stateUpdate = yield (0, stripeHelper_1.updatePaymentIntentMetadata)(paymentIntent.id, { did_manual_capture_status: "processing" }, companyUuid);
            if (!stateUpdate.success) {
                console.error(`Failed to set manual-capture processing state for ${paymentIntent.id}:`, stateUpdate.message);
            }
            const didw = new DidwwControllerOwn_1.default();
            const requestedData = this.buildDidPurchaseRequestFromMetadata(metadata);
            let providerDidEntries = [];
            let createdDidRecords = [];
            try {
                if (requestedData.did_provider === "TELNYX" && requestedData.is_fax_enabled) {
                    const didNumber = CommonHelper_1.default.sanitizePhoneNumber(didIds[0], false);
                    const existingDid = yield DIDNumber_1.default.findOne({
                        where: { did_number: didNumber },
                        attributes: ["uuid"],
                    });
                    if (existingDid) {
                        throw new Error("DID already in use. Please choose another number.");
                    }
                    const order = yield TelnyxService_1.TelnyxService.buyFaxDidNumber({
                        did_number: didNumber,
                        country_name: requestedData.country,
                        country_iso: requestedData.country_iso,
                        package_uuid: requestedData.package_uuid,
                        city: requestedData.city,
                        state: requestedData.state,
                        did_type: requestedData.did_type,
                        features: requestedData.features,
                        reservation_id: requestedData.reservation_id,
                    }, companyUuid);
                    const providerDid = (_h = order.phone_numbers) === null || _h === void 0 ? void 0 : _h[0];
                    providerDidEntries = [{
                            provider: "telnyx",
                            id: (_j = providerDid === null || providerDid === void 0 ? void 0 : providerDid.id) !== null && _j !== void 0 ? _j : null,
                            did_number: (_k = providerDid === null || providerDid === void 0 ? void 0 : providerDid.phone_number) !== null && _k !== void 0 ? _k : didNumber,
                            country: requestedData.country,
                            state: requestedData.state,
                        }];
                    const createdDid = yield DIDNumber_1.default.create({
                        company_uuid: companyUuid,
                        site_uuid: requestedData.site || null,
                        /*MCM_FAX_PURCHASE_RULES_V1*/
                        /* The person the line was bought for, checked when the
                           payment was authorised; the buyer when nobody was named. */
                        user_uuid: require("../../helpers/faxPurchaseRules").ownerOfPurchasedNumber(metadata, resolvedUser.uuid),
                        created_by: resolvedUser.uuid,
                        did_number: didNumber,
                        did_country: requestedData.country,
                        did_city: requestedData.city || null,
                        did_state: requestedData.state || null,
                        did_name: requestedData.name || "Fax DID",
                        buy_date: (0, utils_1.formatDate)(),
                        renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
                        monthly_cost: requestedData.monthly_cost,
                        setup_cost: requestedData.setup_cost,
                        type: "P",
                        did_type: requestedData.did_type,
                        is_fax_enabled: true,
                        did_order_id: order.id,
                        did_id: (providerDid === null || providerDid === void 0 ? void 0 : providerDid.id) || null,
                        package_uuid: requestedData.package_uuid,
                        features: requestedData.features,
                        forward_call_actions: null,
                        settings: null,
                        status: "A",
                    });
                    createdDidRecords = [createdDid];
                }
                else {
                    const information = yield didw.createOrderInternal(didIds, resolvedUser, requestedData);
                    if ((information === null || information === void 0 ? void 0 : information.status) !== "success" && (information === null || information === void 0 ? void 0 : information.status) !== 200) {
                        throw new Error(String((_l = information === null || information === void 0 ? void 0 : information.message) !== null && _l !== void 0 ? _l : "DID order failed after payment authorization."));
                    }
                    providerDidEntries = Array.isArray(information === null || information === void 0 ? void 0 : information.data) ? information.data : [];
                    if (providerDidEntries.length === 0) {
                        throw new Error("DID provider did not return purchased numbers.");
                    }
                    const didSaveResult = yield CommonHelper_1.default.addDidNumber(providerDidEntries, requestedData, resolvedUser);
                    createdDidRecords = Array.isArray(didSaveResult === null || didSaveResult === void 0 ? void 0 : didSaveResult.created_dids)
                        ? didSaveResult.created_dids
                        : [];
                    if ((didSaveResult === null || didSaveResult === void 0 ? void 0 : didSaveResult.success) !== true) {
                        throw new Error(String((_m = didSaveResult === null || didSaveResult === void 0 ? void 0 : didSaveResult.message) !== null && _m !== void 0 ? _m : "Unable to save DID purchase."));
                    }
                }
                const createdDidUuids = createdDidRecords
                    .map((did) => { var _a; return String((_a = did === null || did === void 0 ? void 0 : did.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                    .filter(Boolean);
                const metadataPatch = Object.assign({ did_manual_capture_status: "provisioned" }, (0, stripeHelper_1.buildMetadataListPatch)("dispute_did_uuids", createdDidUuids));
                const metadataUpdate = yield (0, stripeHelper_1.updatePaymentIntentMetadata)(paymentIntent.id, metadataPatch, companyUuid);
                if (!metadataUpdate.success) {
                    console.error(`Failed to save DID dispute metadata for payment intent ${paymentIntent.id}:`, metadataUpdate.message);
                }
                const capturedIntent = yield (0, stripeHelper_1.capturePaymentIntent)(paymentIntent.id, companyUuid);
                if (capturedIntent.status !== "succeeded") {
                    throw new Error(`Payment capture failed with status ${capturedIntent.status}.`);
                }
                const capturedStateUpdate = yield (0, stripeHelper_1.updatePaymentIntentMetadata)(paymentIntent.id, { did_manual_capture_status: "captured" }, companyUuid);
                if (!capturedStateUpdate.success) {
                    console.error(`Failed to mark payment intent ${paymentIntent.id} as captured:`, capturedStateUpdate.message);
                }
                try {
                    yield this.sendDidPurchaseEmailNotification({
                        company: resolvedCompany,
                        user: resolvedUser,
                        requestedData,
                        createdDidRecords,
                        providerDidEntries,
                        fallbackDidNumbers: didIds,
                        totalAmount: Number((_p = (_o = metadata === null || metadata === void 0 ? void 0 : metadata.cost) !== null && _o !== void 0 ? _o : requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount) !== null && _p !== void 0 ? _p : 0),
                    });
                }
                catch (notificationError) {
                    console.error(`Failed to send DID purchase email for payment intent ${paymentIntent.id}:`, notificationError === null || notificationError === void 0 ? void 0 : notificationError.message);
                }
            }
            catch (error) {
                console.error(`Manual-capture DID provisioning failed for payment_intent ${paymentIntent.id}:`, error === null || error === void 0 ? void 0 : error.message);
                try {
                    yield this.rollbackManualCaptureDidPurchase({
                        providerDidEntries,
                        createdDidRecords,
                        userData: resolvedUser,
                    });
                }
                catch (rollbackError) {
                    console.error(`Failed rollback for payment_intent ${paymentIntent.id}:`, rollbackError === null || rollbackError === void 0 ? void 0 : rollbackError.message);
                }
                try {
                    const latestPaymentIntent = yield (0, stripeHelper_1.retrievePaymentIntent)(paymentIntent.id, companyUuid);
                    if (latestPaymentIntent.status === "requires_capture") {
                        yield (0, stripeHelper_1.cancelPaymentIntent)(paymentIntent.id, companyUuid, "requested_by_customer");
                    }
                }
                catch (cancelError) {
                    console.error(`Failed to cancel payment intent ${paymentIntent.id} after DID error:`, cancelError === null || cancelError === void 0 ? void 0 : cancelError.message);
                }
                const failureMessage = String((_q = error === null || error === void 0 ? void 0 : error.message) !== null && _q !== void 0 ? _q : "DID provisioning failed after payment authorization.").slice(0, 450);
                const failureUpdate = yield (0, stripeHelper_1.updatePaymentIntentMetadata)(paymentIntent.id, {
                    did_manual_capture_status: "failed",
                    did_manual_capture_error: failureMessage,
                }, companyUuid);
                if (!failureUpdate.success) {
                    console.error(`Failed to save DID failure metadata for payment intent ${paymentIntent.id}:`, failureUpdate.message);
                }
                try {
                    yield this.sendDidPurchaseFailureSocketNotification({
                        company: resolvedCompany,
                        user: resolvedUser,
                        didNumbers: didIds,
                        failureMessage,
                    });
                }
                catch (notificationError) {
                    console.error(`Failed to send DID purchase failure socket for payment_intent ${paymentIntent.id}:`, notificationError === null || notificationError === void 0 ? void 0 : notificationError.message);
                }
                throw error;
            }
        });
    }
    getBillingPurchaseDetail(billing) {
        var _a;
        if (!billing)
            return null;
        return this.parseJsonMetadata(billing === null || billing === void 0 ? void 0 : billing.purchase_detail, (_a = billing === null || billing === void 0 ? void 0 : billing.purchase_detail) !== null && _a !== void 0 ? _a : null);
    }
    extractReferenceListFromPurchaseDetail(purchaseDetail, keys) {
        const normalizedKeys = keys
            .map((key) => String(key !== null && key !== void 0 ? key : "").trim())
            .filter(Boolean);
        if (!purchaseDetail || normalizedKeys.length === 0) {
            return [];
        }
        if (Array.isArray(purchaseDetail)) {
            return Array.from(new Set(purchaseDetail.flatMap((item) => this.extractReferenceListFromPurchaseDetail(item, normalizedKeys))));
        }
        if (typeof purchaseDetail !== "object") {
            return [];
        }
        const references = normalizedKeys.flatMap((key) => this.normalizeStringList(purchaseDetail === null || purchaseDetail === void 0 ? void 0 : purchaseDetail[key]));
        return Array.from(new Set(references));
    }
    fetchStripePaymentIntentMetadata(paymentIntentId, companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const resolvedPaymentIntentId = this.extractStripeReferenceId(paymentIntentId);
            const resolvedCompanyUuid = String(companyUuid !== null && companyUuid !== void 0 ? companyUuid : "").trim();
            if (!resolvedPaymentIntentId || !resolvedCompanyUuid) {
                return {};
            }
            try {
                const paymentIntent = yield (0, stripeHelper_1.retrievePaymentIntent)(resolvedPaymentIntentId, resolvedCompanyUuid);
                return ((_a = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) !== null && _a !== void 0 ? _a : {});
            }
            catch (error) {
                console.error(`Failed to retrieve payment intent metadata for ${resolvedPaymentIntentId}:`, error === null || error === void 0 ? void 0 : error.message);
                return {};
            }
        });
    }
    resolveDisputeReferenceList(params) {
        return __awaiter(this, void 0, void 0, function* () {
            const { billing = null, companyUuid, paymentIntentId = "", purchaseDetailKeys, metadataKey = "", } = params;
            const purchaseDetailReferences = this.extractReferenceListFromPurchaseDetail(this.getBillingPurchaseDetail(billing), purchaseDetailKeys);
            if (purchaseDetailReferences.length > 0) {
                return purchaseDetailReferences;
            }
            if (!metadataKey) {
                return [];
            }
            const paymentIntentMetadata = yield this.fetchStripePaymentIntentMetadata(paymentIntentId, companyUuid);
            return (0, stripeHelper_1.parseMetadataList)(paymentIntentMetadata, metadataKey);
        });
    }
    upsertStripeDisputeRecord(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3;
            const { event, dispute, company = null, user = null, billing = null } = params;
            const disputeId = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.id) !== null && _a !== void 0 ? _a : "").trim();
            if (!disputeId) {
                throw new Error("Stripe dispute id is missing.");
            }
            const existingDispute = yield PaymentDispute_1.default.findOne({
                where: {
                    provider: "stripe",
                    dispute_id: disputeId,
                },
            });
            const disputeStatus = String((_b = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _b !== void 0 ? _b : "").trim() || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.status) || "unknown";
            const normalizedPreviousStatus = String((_c = existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.status) !== null && _c !== void 0 ? _c : "").trim().toLowerCase() || null;
            const normalizedCurrentStatus = String(disputeStatus !== null && disputeStatus !== void 0 ? disputeStatus : "").trim().toLowerCase() || "unknown";
            const dueBy = (_f = (_e = this.buildStripeDateFromTimestamp((_d = dispute === null || dispute === void 0 ? void 0 : dispute.evidence_details) === null || _d === void 0 ? void 0 : _d.due_by)) !== null && _e !== void 0 ? _e : existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.due_by) !== null && _f !== void 0 ? _f : null;
            const eventCreatedAt = (_g = this.buildStripeDateFromTimestamp(event === null || event === void 0 ? void 0 : event.created)) !== null && _g !== void 0 ? _g : new Date();
            const paymentIntentId = this.extractStripeReferenceId(dispute === null || dispute === void 0 ? void 0 : dispute.payment_intent) || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.payment_intent_id) || null;
            const chargeId = this.extractStripeReferenceId(dispute === null || dispute === void 0 ? void 0 : dispute.charge) || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.charge_id) || null;
            const customerId = this.extractStripeReferenceId(dispute === null || dispute === void 0 ? void 0 : dispute.customer) || (company === null || company === void 0 ? void 0 : company.stripe_token) || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.customer_id) || null;
            const reason = String((_h = dispute === null || dispute === void 0 ? void 0 : dispute.reason) !== null && _h !== void 0 ? _h : "").trim() || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.reason) || null;
            const caseType = String((_l = (_k = (_j = dispute === null || dispute === void 0 ? void 0 : dispute.payment_method_details) === null || _j === void 0 ? void 0 : _j.card) === null || _k === void 0 ? void 0 : _k.case_type) !== null && _l !== void 0 ? _l : "").trim() || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.case_type) || null;
            const amount = Number(((_m = dispute === null || dispute === void 0 ? void 0 : dispute.amount) !== null && _m !== void 0 ? _m : 0) / 100) || Number((_o = existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.amount) !== null && _o !== void 0 ? _o : 0);
            const currency = String((_p = dispute === null || dispute === void 0 ? void 0 : dispute.currency) !== null && _p !== void 0 ? _p : "").trim() || (existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.currency) || null;
            const rawResponse = this.stringifyWebhookPayload(dispute);
            const payload = {
                provider: "stripe",
                dispute_id: disputeId,
                company_uuid: (_s = (_r = (_q = company === null || company === void 0 ? void 0 : company.uuid) !== null && _q !== void 0 ? _q : billing === null || billing === void 0 ? void 0 : billing.company_uuid) !== null && _r !== void 0 ? _r : existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.company_uuid) !== null && _s !== void 0 ? _s : null,
                user_uuid: (_v = (_u = (_t = user === null || user === void 0 ? void 0 : user.uuid) !== null && _t !== void 0 ? _t : billing === null || billing === void 0 ? void 0 : billing.user_uuid) !== null && _u !== void 0 ? _u : existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.user_uuid) !== null && _v !== void 0 ? _v : null,
                billing_uuid: (_x = (_w = billing === null || billing === void 0 ? void 0 : billing.uuid) !== null && _w !== void 0 ? _w : existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.billing_uuid) !== null && _x !== void 0 ? _x : null,
                payment_intent_id: paymentIntentId,
                charge_id: chargeId,
                customer_id: customerId,
                event_id: String((_y = event === null || event === void 0 ? void 0 : event.id) !== null && _y !== void 0 ? _y : "").trim(),
                event_type: String((_z = event === null || event === void 0 ? void 0 : event.type) !== null && _z !== void 0 ? _z : "").trim(),
                status: disputeStatus,
                reason,
                case_type: caseType,
                amount,
                currency,
                due_by: dueBy,
                closed_at: (event === null || event === void 0 ? void 0 : event.type) === "charge.dispute.closed"
                    ? eventCreatedAt
                    : (_0 = existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.closed_at) !== null && _0 !== void 0 ? _0 : (["won", "lost", "warning_closed", "prevented"].includes(disputeStatus)
                        ? eventCreatedAt
                        : null),
                funds_withdrawn_at: (event === null || event === void 0 ? void 0 : event.type) === "charge.dispute.funds_withdrawn"
                    ? eventCreatedAt
                    : (_1 = existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.funds_withdrawn_at) !== null && _1 !== void 0 ? _1 : null,
                funds_reinstated_at: (event === null || event === void 0 ? void 0 : event.type) === "charge.dispute.funds_reinstated"
                    ? eventCreatedAt
                    : (_2 = existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.funds_reinstated_at) !== null && _2 !== void 0 ? _2 : null,
                raw_response: (_3 = rawResponse !== null && rawResponse !== void 0 ? rawResponse : existingDispute === null || existingDispute === void 0 ? void 0 : existingDispute.raw_response) !== null && _3 !== void 0 ? _3 : null,
            };
            if (existingDispute) {
                yield existingDispute.update(payload);
                return {
                    previousStatus: normalizedPreviousStatus,
                    currentStatus: normalizedCurrentStatus,
                    transitionedToLost: normalizedCurrentStatus === "lost" && normalizedPreviousStatus !== "lost",
                };
            }
            yield PaymentDispute_1.default.create(payload);
            return {
                previousStatus: null,
                currentStatus: normalizedCurrentStatus,
                transitionedToLost: normalizedCurrentStatus === "lost",
            };
        });
    }
    suspendCompanyForLostPlanPaymentDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { dispute, company = null, billing = null, transitionedToLost = false } = params;
            if (!transitionedToLost) {
                return;
            }
            const disputeStatus = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
            if (disputeStatus !== "lost") {
                return;
            }
            const billingType = String((_b = billing === null || billing === void 0 ? void 0 : billing.type) !== null && _b !== void 0 ? _b : "").trim();
            if (billingType !== "Plan Payment") {
                return;
            }
            let resolvedCompany = company;
            if (!resolvedCompany && (billing === null || billing === void 0 ? void 0 : billing.company_uuid)) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: billing.company_uuid },
                });
            }
            if (!(resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.uuid)) {
                return;
            }
            yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                yield Company_1.default.update({
                    plan_status: "INACTIVE",
                    payment_status: 0,
                }, {
                    where: { uuid: resolvedCompany.uuid },
                    transaction,
                });
                yield User_1.default.update({
                    status: "INACTIVE",
                }, {
                    where: { company_uuid: resolvedCompany.uuid },
                    transaction,
                });
                yield DeviceSecurityModel_1.default.destroy({
                    where: { company_uuid: resolvedCompany.uuid },
                    transaction,
                });
            }));
        });
    }
    releaseDidServiceForLostDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const { dispute, company = null, billing = null, transitionedToLost = false } = params;
            if (!transitionedToLost) {
                return;
            }
            const disputeStatus = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
            if (disputeStatus !== "lost") {
                return;
            }
            const billingType = String((_b = billing === null || billing === void 0 ? void 0 : billing.type) !== null && _b !== void 0 ? _b : "").trim();
            const didBillingTypes = ["DID Renew", "DID Charges", "DID Monthly Charges", "DID Purchase"];
            if (!didBillingTypes.includes(billingType)) {
                return;
            }
            let resolvedCompany = company;
            if (!resolvedCompany && (billing === null || billing === void 0 ? void 0 : billing.company_uuid)) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: billing.company_uuid },
                    attributes: ["uuid", "db_name"],
                });
            }
            const companyDbName = String((_c = resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.db_name) !== null && _c !== void 0 ? _c : "").trim();
            if (!companyDbName) {
                return;
            }
            const paymentIntentId = this.extractStripeReferenceId((_d = billing === null || billing === void 0 ? void 0 : billing.charge_token) !== null && _d !== void 0 ? _d : dispute === null || dispute === void 0 ? void 0 : dispute.payment_intent);
            const disputeDidUuids = Array.from(new Set([
                ...this.normalizeStringList(billing === null || billing === void 0 ? void 0 : billing.did_uuid),
                ...yield this.resolveDisputeReferenceList({
                    billing,
                    companyUuid: resolvedCompany.uuid,
                    paymentIntentId,
                    purchaseDetailKeys: ["did_uuids", "did_uuid"],
                    metadataKey: "dispute_did_uuids",
                }),
            ]));
            if (disputeDidUuids.length === 0) {
                return;
            }
            const didModels = yield DIDNumber_1.default.findAll({
                where: {
                    uuid: { [sequelize_1.Op.in]: disputeDidUuids },
                    company_uuid: resolvedCompany.uuid,
                },
                paranoid: false,
            });
            for (const didModel of didModels) {
                const didNumber = String((_e = didModel === null || didModel === void 0 ? void 0 : didModel.did_number) !== null && _e !== void 0 ? _e : "").trim();
                if (!didNumber) {
                    continue;
                }
                try {
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The row the payment bought, by its id, on the company
                       that paid - not whichever row holds the number now. The
                       rows read above include released ones; found again by
                       its number alone, a number that had been released and
                       sold on would have been taken from whoever has it now.
                       A row that is already released is not found, and is
                       logged by the catch below. */
                    yield CommonHelper_1.default.releaseDidForwarding(companyDbName, didNumber, { uuid: didModel.uuid, company_uuid: resolvedCompany.uuid });
                }
                catch (error) {
                    console.error(`Failed to release DID service for lost dispute ${String((_f = dispute === null || dispute === void 0 ? void 0 : dispute.id) !== null && _f !== void 0 ? _f : "").trim()}:`, error === null || error === void 0 ? void 0 : error.message);
                }
            }
        });
    }
    reverseWalletForLostFundDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const { dispute, company = null, billing = null, transitionedToLost = false } = params;
            if (!transitionedToLost) {
                return;
            }
            const disputeStatus = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
            if (disputeStatus !== "lost") {
                return;
            }
            const billingType = String((_b = billing === null || billing === void 0 ? void 0 : billing.type) !== null && _b !== void 0 ? _b : "").trim();
            if (billingType !== "Account Refill") {
                return;
            }
            let resolvedCompany = company;
            if (!resolvedCompany && (billing === null || billing === void 0 ? void 0 : billing.company_uuid)) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: billing.company_uuid },
                    attributes: ["uuid", "amount", "db_name"],
                });
            }
            if (!(resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.uuid)) {
                return;
            }
            const reversalAmount = Number((_d = (_c = billing === null || billing === void 0 ? void 0 : billing.total_amount) !== null && _c !== void 0 ? _c : billing === null || billing === void 0 ? void 0 : billing.amount) !== null && _d !== void 0 ? _d : Number(((_e = dispute === null || dispute === void 0 ? void 0 : dispute.amount) !== null && _e !== void 0 ? _e : 0) / 100));
            if (!Number.isFinite(reversalAmount) || reversalAmount <= 0) {
                return;
            }
            yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                yield Company_1.default.decrement({ amount: reversalAmount }, {
                    where: { uuid: resolvedCompany.uuid },
                    transaction,
                });
            }));
            try {
                const refreshedCompany = yield Company_1.default.findOne({
                    where: { uuid: resolvedCompany.uuid },
                    attributes: ["amount", "db_name"],
                });
                const companyDomain = (refreshedCompany === null || refreshedCompany === void 0 ? void 0 : refreshedCompany.db_name)
                    ? refreshedCompany.db_name.replace("mcm_", "").concat((_f = process.env.DOMAIN_SUFFIX) !== null && _f !== void 0 ? _f : "").replace("@", ".")
                    : "";
                if (companyDomain) {
                    const payload = {
                        socketId: companyDomain,
                        emitter: "wallet-updated",
                        data: {
                            amount: refreshedCompany === null || refreshedCompany === void 0 ? void 0 : refreshedCompany.amount,
                        },
                    };
                    void SocketApiService_1.SocketApiService.callSocketApi("user/wallet-updated", "POST", payload).catch((error) => {
                        console.error("Failed to send wallet-updated socket event:", error === null || error === void 0 ? void 0 : error.message);
                    });
                }
            }
            catch (error) {
                console.error("Failed to send wallet-updated after lost fund dispute:", error === null || error === void 0 ? void 0 : error.message);
            }
        });
    }
    reverseCompanyLicensesForLostDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            const { companyUuid, licenseUuids } = params;
            const normalizedLicenseUuids = Array.from(new Set(licenseUuids
                .map((licenseUuid) => String(licenseUuid !== null && licenseUuid !== void 0 ? licenseUuid : "").trim())
                .filter(Boolean)));
            if (!companyUuid || normalizedLicenseUuids.length === 0) {
                return;
            }
            const disputeLicenses = yield CompanyLicense_1.default.findAll({
                where: {
                    company_uuid: companyUuid,
                    uuid: { [sequelize_1.Op.in]: normalizedLicenseUuids },
                },
            });
            if (disputeLicenses.length === 0) {
                return;
            }
            const resolvedLicenseUuids = disputeLicenses
                .map((license) => { var _a; return String((_a = license === null || license === void 0 ? void 0 : license.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                .filter(Boolean);
            const userUuids = Array.from(new Set(disputeLicenses
                .map((license) => { var _a; return String((_a = license === null || license === void 0 ? void 0 : license.user_uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                .filter(Boolean)));
            yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                var _a;
                if (userUuids.length > 0) {
                    yield User_1.default.update({
                        status: "INACTIVE",
                        deleted_at: new Date(),
                    }, {
                        where: {
                            uuid: { [sequelize_1.Op.in]: userUuids },
                        },
                        transaction,
                    });
                    yield DeviceSecurityModel_1.default.destroy({
                        where: {
                            user_uuid: { [sequelize_1.Op.in]: userUuids },
                        },
                        transaction,
                    });
                    yield DIDNumber_1.default.update({
                        user_uuid: null,
                        type: "P",
                        forward_call_actions: null,
                        settings: null,
                    }, {
                        where: {
                            user_uuid: { [sequelize_1.Op.in]: userUuids },
                        },
                        transaction,
                    });
                }
                yield CompanyLicense_1.default.destroy({
                    where: {
                        company_uuid: companyUuid,
                        uuid: { [sequelize_1.Op.in]: resolvedLicenseUuids },
                    },
                    force: true,
                    transaction,
                });
                const lockedCompany = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["licenses"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                const currentLicenses = Number((_a = lockedCompany === null || lockedCompany === void 0 ? void 0 : lockedCompany.licenses) !== null && _a !== void 0 ? _a : 0);
                const nextLicenseCount = Math.max(currentLicenses - resolvedLicenseUuids.length, 0);
                yield Company_1.default.update({ licenses: nextLicenseCount }, {
                    where: { uuid: companyUuid },
                    transaction,
                });
            }));
        });
    }
    reverseStorageForLostDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const { dispute, company = null, billing = null, transitionedToLost = false } = params;
            if (!transitionedToLost) {
                return;
            }
            const disputeStatus = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
            if (disputeStatus !== "lost") {
                return;
            }
            const billingType = String((_b = billing === null || billing === void 0 ? void 0 : billing.type) !== null && _b !== void 0 ? _b : "").trim();
            if (billingType !== "Storage Payment") {
                return;
            }
            let resolvedCompany = company;
            if (!resolvedCompany && (billing === null || billing === void 0 ? void 0 : billing.company_uuid)) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: billing.company_uuid },
                    attributes: ["uuid", "extra_storage_space", "extra_storage_renew_at"],
                });
            }
            if (!(resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.uuid)) {
                return;
            }
            const purchaseDetail = this.getBillingPurchaseDetail(billing);
            const currentExtraStorageSpace = Number(purchaseDetail === null || purchaseDetail === void 0 ? void 0 : purchaseDetail.current_extra_storage_space_gb);
            const requestedExtraStorageSpace = Number(purchaseDetail === null || purchaseDetail === void 0 ? void 0 : purchaseDetail.requested_extra_storage_space_gb);
            if (Number.isFinite(requestedExtraStorageSpace) &&
                requestedExtraStorageSpace > 0 &&
                Number.isFinite(currentExtraStorageSpace)) {
                const revertedRenewAt = currentExtraStorageSpace > 0
                    ? String((_d = (_c = purchaseDetail === null || purchaseDetail === void 0 ? void 0 : purchaseDetail.extra_storage_renew_at) !== null && _c !== void 0 ? _c : resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.extra_storage_renew_at) !== null && _d !== void 0 ? _d : "").trim() || null
                    : null;
                yield Company_1.default.update({
                    extra_storage_space: currentExtraStorageSpace,
                    extra_storage_renew_at: revertedRenewAt,
                }, { where: { uuid: resolvedCompany.uuid } });
                return;
            }
            if (purchaseDetail &&
                (Object.prototype.hasOwnProperty.call(purchaseDetail, "current_extra_storage_renew_at") ||
                    Object.prototype.hasOwnProperty.call(purchaseDetail, "next_extra_storage_renew_at"))) {
                const revertedRenewAt = String((_e = purchaseDetail === null || purchaseDetail === void 0 ? void 0 : purchaseDetail.current_extra_storage_renew_at) !== null && _e !== void 0 ? _e : "").trim() || null;
                yield Company_1.default.update({
                    extra_storage_renew_at: revertedRenewAt,
                }, { where: { uuid: resolvedCompany.uuid } });
            }
        });
    }
    reverseLicensePurchaseForLostDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { dispute, company = null, billing = null, transitionedToLost = false } = params;
            if (!transitionedToLost) {
                return;
            }
            const disputeStatus = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
            if (disputeStatus !== "lost") {
                return;
            }
            const billingType = String((_b = billing === null || billing === void 0 ? void 0 : billing.type) !== null && _b !== void 0 ? _b : "").trim();
            if (billingType !== "License Purchase") {
                return;
            }
            let resolvedCompany = company;
            if (!resolvedCompany && (billing === null || billing === void 0 ? void 0 : billing.company_uuid)) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: billing.company_uuid },
                    attributes: ["uuid"],
                });
            }
            if (!(resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.uuid)) {
                return;
            }
            const paymentIntentId = this.extractStripeReferenceId((_c = billing === null || billing === void 0 ? void 0 : billing.charge_token) !== null && _c !== void 0 ? _c : dispute === null || dispute === void 0 ? void 0 : dispute.payment_intent);
            let disputeLicenseUuids = yield this.resolveDisputeReferenceList({
                billing,
                companyUuid: resolvedCompany.uuid,
                paymentIntentId,
                purchaseDetailKeys: ["license_uuids", "company_license_uuids"],
                metadataKey: "dispute_company_license_uuids",
            });
            if (disputeLicenseUuids.length === 0) {
                const fallbackCount = Number((_d = billing === null || billing === void 0 ? void 0 : billing.total_license) !== null && _d !== void 0 ? _d : 0);
                if (fallbackCount > 0) {
                    const fallbackLicenses = yield CompanyLicense_1.default.findAll({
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
                        .map((license) => { var _a; return String((_a = license === null || license === void 0 ? void 0 : license.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                        .filter(Boolean);
                }
            }
            if (disputeLicenseUuids.length === 0) {
                return;
            }
            yield this.reverseCompanyLicensesForLostDispute({
                companyUuid: resolvedCompany.uuid,
                licenseUuids: disputeLicenseUuids,
            });
        });
    }
    reverseAddMemberForLostDispute(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { dispute, company = null, billing = null, transitionedToLost = false } = params;
            if (!transitionedToLost) {
                return;
            }
            const disputeStatus = String((_a = dispute === null || dispute === void 0 ? void 0 : dispute.status) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
            if (disputeStatus !== "lost") {
                return;
            }
            const billingType = String((_b = billing === null || billing === void 0 ? void 0 : billing.type) !== null && _b !== void 0 ? _b : "").trim();
            if (billingType !== "Add Member") {
                return;
            }
            let resolvedCompany = company;
            if (!resolvedCompany && (billing === null || billing === void 0 ? void 0 : billing.company_uuid)) {
                resolvedCompany = yield Company_1.default.findOne({
                    where: { uuid: billing.company_uuid },
                    attributes: ["uuid"],
                });
            }
            if (!(resolvedCompany === null || resolvedCompany === void 0 ? void 0 : resolvedCompany.uuid)) {
                return;
            }
            const paymentIntentId = this.extractStripeReferenceId((_c = billing === null || billing === void 0 ? void 0 : billing.charge_token) !== null && _c !== void 0 ? _c : dispute === null || dispute === void 0 ? void 0 : dispute.payment_intent);
            const disputeLicenseUuids = yield this.resolveDisputeReferenceList({
                billing,
                companyUuid: resolvedCompany.uuid,
                paymentIntentId,
                purchaseDetailKeys: ["company_license_uuids", "license_uuids"],
                metadataKey: "dispute_company_license_uuids",
            });
            if (disputeLicenseUuids.length === 0) {
                return;
            }
            yield this.reverseCompanyLicensesForLostDispute({
                companyUuid: resolvedCompany.uuid,
                licenseUuids: disputeLicenseUuids,
            });
        });
    }
    charge(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { uuid: user_uuid } = req.auth;
            const { amount, currency, payment_method_id, customer_email, company_uuid, plan_uuid, plan_duration, licenses, tax_calculation_id, } = req.body;
            const plan = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
            if (!plan)
                return _super.sendError.call(this, res, "Invalid Plan");
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
            if (!company)
                return _super.sendError.call(this, res, "Invalid Company");
            // Calculate prorated cost
            const plan_cost_obj = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, plan_duration, 'PLAN_UPGRADE');
            let actual_cost = yield CommonHelper_1.default.getPlanCost(plan_cost_obj);
            // Calculate and add tax
            let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(tax_calculation_id, actual_cost, licenses, company_uuid);
            const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company_uuid);
            const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
            let customerIsNew = false;
            try {
                // Step 1: Use existing customer or create a new one
                let customerId = company.stripe_token;
                if (!customerId) {
                    const customer = yield stripe.customers.create({ email: customer_email });
                    customerId = customer.id;
                    yield company.update({ stripe_token: customerId });
                    customerIsNew = true;
                }
                // Step 2: Retrieve payment method
                let paymentMethod = yield stripe.paymentMethods.retrieve(payment_method_id);
                // Step 3: Check and attach if needed
                const isAlreadyAttached = paymentMethod.customer !== null;
                if (isAlreadyAttached) {
                    if (paymentMethod.customer !== customerId) {
                        return _super.sendError.call(this, res, "This payment method is already attached to a different customer.");
                    }
                    // already attached to correct customer, proceed
                }
                else {
                    // Not attached, attach to this customer
                    paymentMethod = yield stripe.paymentMethods.attach(payment_method_id, {
                        customer: customerId,
                    });
                }
                // Step 4: Set default payment method for customer
                if (customerIsNew) {
                    yield stripe.customers.update(customerId, {
                        invoice_settings: {
                            default_payment_method: paymentMethod.id,
                        },
                    });
                }
                // Step 5: Create PaymentIntent
                const paymentIntent = yield stripe.paymentIntents.create({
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
                        tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                        tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                        tax_detail: JSON.stringify(taxResponse),
                        notification_message: `Your plan has been changed successfully.`,
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown'
                    },
                });
                // Step 6: Handle PaymentIntent status
                if (paymentIntent.status === "succeeded") {
                    return _super.sendSuccess.call(this, res, "Payment successful", paymentIntent);
                }
                else if (paymentIntent.status === "requires_action" ||
                    paymentIntent.status === "requires_payment_method") {
                    // Handle 3D Secure required
                    return _super.sendSuccess.call(this, res, "Payment requires additional action", { client_secret: paymentIntent.client_secret, status: paymentIntent.status });
                }
                else {
                    this.ingestPaymentFailureAlert({
                        paymentIntent,
                        user: { uuid: user_uuid },
                        company,
                        amount: total_cost,
                        paymentMethodId: paymentMethod.id,
                        message: ((_a = paymentIntent.last_payment_error) === null || _a === void 0 ? void 0 : _a.message) || "Payment failed",
                        paymentType: "plan_upgrade",
                    });
                    return _super.sendError.call(this, res, ((_b = paymentIntent.last_payment_error) === null || _b === void 0 ? void 0 : _b.message) || "Payment failed");
                }
            }
            catch (error) {
                this.ingestPaymentFailureAlert({
                    user: { uuid: user_uuid },
                    company,
                    amount: total_cost,
                    paymentMethodId: payment_method_id,
                    message: error.message || "Payment processing error-B",
                    paymentType: "plan_upgrade",
                });
                return _super.sendError.call(this, res, error.message || "Payment processing error-B");
            }
        });
    }
    addFundV2(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
            try {
                const request = req.body;
                const userData = req.auth;
                const { uuid, company_uuid, email, first_name, last_name } = req.auth;
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company_uuid);
                const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                const { type, charge_amount, payment_method_id, card_id, save = false } = request;
                let payment_method;
                let customer_id;
                const getCompanyDetail = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
                if (!getCompanyDetail) {
                    return _super.sendError.call(this, res, "Invalid company uuid!");
                }
                const cardExist = yield Card_1.default.findOne({ where: { user_uuid: uuid } });
                if (type == 'saved-card') {
                    /*MCM_NUMBERS_ROUND3_V1*/ /* a saved card is the caller's company's, or it is not there */ const cardDetail = yield Card_1.default.findOne({ where: { uuid: require("../../helpers/exposureStore").plainId(card_id), company_uuid: require("../../helpers/exposureStore").callerCompany(req) } });
                    if (!cardDetail) {
                        return _super.sendError.call(this, res, "Invalid card!");
                    }
                    payment_method = cardDetail.payment_method_id;
                }
                else {
                    payment_method = payment_method_id;
                }
                // Add card process start
                let saveCard = yield CommonHelper_1.default.saveCard(userData, payment_method, save);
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
                const paymentIntentPayload = {
                    amount: charge_amount * 100, // amount in cents
                    currency: 'usd',
                    customer: saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id,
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
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown'
                    },
                };
                const paymentIntent = yield stripe.paymentIntents.create(paymentIntentPayload);
                let responseObj = {};
                let stripeMessage = ((_a = paymentIntent.last_payment_error) === null || _a === void 0 ? void 0 : _a.message) || ((_e = (_d = (_c = (_b = paymentIntent.charges) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.outcome) === null || _e === void 0 ? void 0 : _e.seller_message) ||
                    ((_j = (_h = (_g = (_f = paymentIntent.charges) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g[0]) === null || _h === void 0 ? void 0 : _h.outcome) === null || _j === void 0 ? void 0 : _j.reason) ||
                    `Payment attempt did not succeed. Status: ${paymentIntent.status}`;
                if (paymentIntent.status === 'succeeded') {
                    responseObj = {
                        success: true,
                        requires_action: false,
                        payment_intent_id: paymentIntent.client_secret,
                    };
                    return _super.sendSuccess.call(this, res, "Payment succeeded", responseObj);
                }
                else if (paymentIntent.status === 'requires_action') {
                    responseObj = {
                        success: true,
                        requires_action: true,
                        payment_intent_id: paymentIntent.client_secret,
                    };
                    return _super.sendSuccess.call(this, res, "Payment initiated", responseObj);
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
                    return _super.sendError.call(this, res, (stripeMessage || `Unexpected payment intent status: ${paymentIntent.status}`));
                }
            }
            catch (error) {
                this.ingestPaymentFailureAlert({
                    user: req.auth,
                    amount: (_k = req.body) === null || _k === void 0 ? void 0 : _k.charge_amount,
                    paymentMethodId: (_m = (_l = req.body) === null || _l === void 0 ? void 0 : _l.payment_method_id) !== null && _m !== void 0 ? _m : (_o = req.body) === null || _o === void 0 ? void 0 : _o.card_id,
                    message: error.message || "Payment processing error-D",
                    paymentType: "add_fund",
                    extraPayload: {
                        payment_type: (_q = (_p = req.body) === null || _p === void 0 ? void 0 : _p.type) !== null && _q !== void 0 ? _q : null,
                    },
                });
                return _super.sendError.call(this, res, error.message || "Payment processing error-D");
            }
        });
    }
    addFundTEST(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const request = req.body;
                const userData = req.auth;
                yield CommonHelper_1.default.sendAddFundNotification(userData, request, 0, 0);
                return false;
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Payment processing error-D");
            }
        });
    }
    upgradeTrialPlan(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { uuid } = req.auth;
            let { currency, card_id, payment_method_id, customer_email, company_uuid, licenses, tax_calculation_id, } = req.body;
            const user = yield User_1.default.findOne({ where: { uuid: uuid } });
            if (!user)
                return _super.sendError.call(this, res, "Invalid user");
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
            if (!company)
                return _super.sendError.call(this, res, "Invalid Company");
            const plan = yield Plan_1.default.findOne({ where: { uuid: company === null || company === void 0 ? void 0 : company.plan_uuid } });
            if (!plan)
                return _super.sendError.call(this, res, "Invalid Plan");
            // Calculate prorated cost
            const plan_cost_obj = yield CommonHelper_1.default.planPricing(company === null || company === void 0 ? void 0 : company.plan_uuid, licenses, company === null || company === void 0 ? void 0 : company.plan_duration, 'TRIAL_PLAN_UPGRADE');
            let actual_cost = yield CommonHelper_1.default.getPlanCost(plan_cost_obj);
            // Calculate and add tax
            let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(tax_calculation_id, actual_cost, licenses, company_uuid);
            const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company_uuid);
            const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
            let customerIsNew = false;
            try {
                // Step 1: Use existing customer or create a new one
                let customerId = company.stripe_token;
                if (!customerId) {
                    const customer = yield stripe.customers.create({ email: customer_email });
                    customerId = customer.id;
                    yield company.update({ stripe_token: customerId });
                    customerIsNew = true;
                }
                if (card_id) {
                    /*MCM_NUMBERS_ROUND3_V1*/ /* a saved card is the caller's company's, or it is not there */ const cardDetail = yield Card_1.default.findOne({ where: { uuid: require("../../helpers/exposureStore").plainId(card_id), company_uuid: require("../../helpers/exposureStore").callerCompany(req) } });
                    if (!cardDetail) {
                        return _super.sendError.call(this, res, "Invalid card!");
                    }
                    payment_method_id = cardDetail.payment_method_id;
                }
                else {
                    payment_method_id = payment_method_id;
                }
                // Step 2: Retrieve payment method
                let paymentMethod = yield stripe.paymentMethods.retrieve(payment_method_id);
                // Step 3: Check and attach if needed
                const isAlreadyAttached = paymentMethod.customer !== null;
                if (isAlreadyAttached) {
                    if (paymentMethod.customer !== customerId) {
                        return _super.sendError.call(this, res, "This payment method is already attached to a different customer.");
                    }
                    // already attached to correct customer, proceed
                }
                else {
                    // Not attached, attach to this customer
                    paymentMethod = yield stripe.paymentMethods.attach(payment_method_id, {
                        customer: customerId,
                    });
                }
                // Step 4: Set default payment method for customer
                if (customerIsNew) {
                    yield stripe.customers.update(customerId, {
                        invoice_settings: {
                            default_payment_method: paymentMethod.id,
                        },
                    });
                }
                // Step 5: Create PaymentIntent
                const paymentIntent = yield stripe.paymentIntents.create({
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
                        plan_uuid: company === null || company === void 0 ? void 0 : company.plan_uuid,
                        plan_duration: company === null || company === void 0 ? void 0 : company.plan_duration,
                        licenses: licenses,
                        user_uuid: uuid,
                        plan_cost_obj: JSON.stringify(plan_cost_obj),
                        notification_message: `Trial plan upgraded.`,
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown',
                        tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                        tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                        tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                        tax_detail: JSON.stringify(taxResponse),
                    },
                });
                // Step 6: Handle PaymentIntent status
                if (paymentIntent.status === "succeeded") {
                    return _super.sendSuccess.call(this, res, "Trial plan upgraded successfully", paymentIntent);
                }
                else if (paymentIntent.status === "requires_action" ||
                    paymentIntent.status === "requires_payment_method") {
                    // Handle 3D Secure required
                    return _super.sendSuccess.call(this, res, "Payment requires additional action", { client_secret: paymentIntent.client_secret, status: paymentIntent.status });
                }
                else {
                    this.ingestPaymentFailureAlert({
                        paymentIntent,
                        user,
                        company,
                        amount: total_cost,
                        paymentMethodId: paymentMethod.id,
                        message: ((_a = paymentIntent.last_payment_error) === null || _a === void 0 ? void 0 : _a.message) || "Payment failed",
                        paymentType: "trial_plan_upgrade",
                    });
                    return _super.sendError.call(this, res, ((_b = paymentIntent.last_payment_error) === null || _b === void 0 ? void 0 : _b.message) || "Payment failed");
                }
            }
            catch (error) {
                this.ingestPaymentFailureAlert({
                    user,
                    company,
                    amount: total_cost,
                    paymentMethodId: payment_method_id !== null && payment_method_id !== void 0 ? payment_method_id : card_id,
                    message: error.message || "Payment processing error-E",
                    paymentType: "trial_plan_upgrade",
                });
                return _super.sendError.call(this, res, error.message || "Payment processing error-E");
            }
        });
    }
    handleBuyExtraStorageWebhookSuccess(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            const { paymentIntent, company, user, paymentMethodId, paymentStatus, today, last4, brand, amount, } = params;
            const requestedExtraStorageSpace = Number((_b = (_a = paymentIntent.metadata) === null || _a === void 0 ? void 0 : _a.requested_extra_storage_space_gb) !== null && _b !== void 0 ? _b : 0);
            const currentExtraStorageSpace = Number((_e = (_d = (_c = paymentIntent.metadata) === null || _c === void 0 ? void 0 : _c.current_extra_storage_space_gb) !== null && _d !== void 0 ? _d : company === null || company === void 0 ? void 0 : company.extra_storage_space) !== null && _e !== void 0 ? _e : 0);
            const totalExtraStorageSpace = Number((_g = (_f = paymentIntent.metadata) === null || _f === void 0 ? void 0 : _f.total_extra_storage_space_gb) !== null && _g !== void 0 ? _g : currentExtraStorageSpace + requestedExtraStorageSpace);
            const perGbPrice = Number((_j = (_h = paymentIntent.metadata) === null || _h === void 0 ? void 0 : _h.per_gb_price) !== null && _j !== void 0 ? _j : 0);
            const unitAmount = Number((_l = (_k = paymentIntent.metadata) === null || _k === void 0 ? void 0 : _k.amount) !== null && _l !== void 0 ? _l : perGbPrice);
            const totalAmount = Number((_o = (_m = paymentIntent.metadata) === null || _m === void 0 ? void 0 : _m.totalAmount) !== null && _o !== void 0 ? _o : amount);
            const existingRenewAt = String((_p = company === null || company === void 0 ? void 0 : company.extra_storage_renew_at) !== null && _p !== void 0 ? _p : "").trim();
            const nextExtraStorageRenewAt = existingRenewAt && (0, moment_1.default)(existingRenewAt, "YYYY-MM-DD", true).isValid()
                ? existingRenewAt
                : (0, moment_1.default)().add(1, "months").startOf("month").format("YYYY-MM-DD");
            if (!Number.isFinite(requestedExtraStorageSpace) || requestedExtraStorageSpace <= 0) {
                throw new Error("Invalid requested_extra_storage_space_gb in payment metadata");
            }
            yield Company_1.default.update({
                extra_storage_space: totalExtraStorageSpace,
                extra_storage_renew_at: nextExtraStorageRenewAt,
            }, { where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
            return {
                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                user_uuid: (_q = user === null || user === void 0 ? void 0 : user.uuid) !== null && _q !== void 0 ? _q : null,
                company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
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
                ip_address: (_r = paymentIntent.metadata) === null || _r === void 0 ? void 0 : _r.ip_address,
                user_agent: (_s = paymentIntent.metadata) === null || _s === void 0 ? void 0 : _s.user_agent,
            };
        });
    }
    handleExtraStorageRenewWebhookSuccess(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            const { paymentIntent, company, user, paymentMethodId, paymentStatus, today, last4, brand, amount, } = params;
            const storageSpaceGb = Number((_c = (_b = (_a = paymentIntent.metadata) === null || _a === void 0 ? void 0 : _a.extra_storage_space_gb) !== null && _b !== void 0 ? _b : company === null || company === void 0 ? void 0 : company.extra_storage_space) !== null && _c !== void 0 ? _c : 0);
            const perGbPrice = Number((_e = (_d = paymentIntent.metadata) === null || _d === void 0 ? void 0 : _d.per_gb_price) !== null && _e !== void 0 ? _e : 0);
            const unitAmount = Number((_g = (_f = paymentIntent.metadata) === null || _f === void 0 ? void 0 : _f.amount) !== null && _g !== void 0 ? _g : perGbPrice);
            const totalAmount = Number((_j = (_h = paymentIntent.metadata) === null || _h === void 0 ? void 0 : _h.totalAmount) !== null && _j !== void 0 ? _j : amount);
            const currentRenewAt = String((_m = (_l = (_k = paymentIntent.metadata) === null || _k === void 0 ? void 0 : _k.current_extra_storage_renew_at) !== null && _l !== void 0 ? _l : company === null || company === void 0 ? void 0 : company.extra_storage_renew_at) !== null && _m !== void 0 ? _m : "").trim();
            const nextRenewAtFromMetadata = String((_p = (_o = paymentIntent.metadata) === null || _o === void 0 ? void 0 : _o.next_extra_storage_renew_at) !== null && _p !== void 0 ? _p : "").trim();
            const nextExtraStorageRenewAt = nextRenewAtFromMetadata && (0, moment_1.default)(nextRenewAtFromMetadata, "YYYY-MM-DD", true).isValid()
                ? nextRenewAtFromMetadata
                : (currentRenewAt && (0, moment_1.default)(currentRenewAt, "YYYY-MM-DD", true).isValid()
                    ? (0, moment_1.default)(currentRenewAt).add(1, "months").startOf("month").format("YYYY-MM-DD")
                    : (0, moment_1.default)().add(1, "months").startOf("month").format("YYYY-MM-DD"));
            yield Company_1.default.update({ extra_storage_renew_at: nextExtraStorageRenewAt }, { where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
            return {
                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                user_uuid: (_q = user === null || user === void 0 ? void 0 : user.uuid) !== null && _q !== void 0 ? _q : null,
                company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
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
                ip_address: (_r = paymentIntent.metadata) === null || _r === void 0 ? void 0 : _r.ip_address,
                user_agent: (_s = paymentIntent.metadata) === null || _s === void 0 ? void 0 : _s.user_agent,
            };
        });
    }
    paymentStatusWebhook(request, res) {
        const _super = Object.create(null, {
            calculateExpirationDate: { get: () => super.calculateExpirationDate }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7, _8, _9, _10, _11, _12, _13, _14, _15, _16, _17, _18, _19, _20, _21, _22, _23, _24, _25, _26, _27, _28, _29, _30, _31, _32, _33, _34, _35, _36, _37, _38, _39, _40, _41, _42, _43, _44, _45, _46, _47, _48, _49, _50, _51, _52, _53, _54, _55, _56, _57, _58, _59, _60, _61, _62, _63, _64, _65, _66, _67, _68, _69, _70, _71, _72, _73, _74, _75, _76, _77, _78, _79, _80, _81, _82, _83, _84, _85, _86, _87, _88, _89, _90, _91, _92, _93, _94, _95, _96, _97, _98, _99, _100, _101, _102, _103, _104, _105, _106, _107, _108, _109, _110, _111, _112, _113, _114, _115, _116, _117, _118, _119, _120, _121, _122, _123, _124, _125, _126, _127, _128, _129, _130, _131, _132, _133, _134, _135, _136, _137, _138, _139, _140, _141, _142, _143, _144, _145, _146, _147, _148, _149, _150, _151, _152, _153, _154, _155, _156, _157, _158, _159, _160, _161, _162, _163, _164, _165, _166, _167, _168, _169, _170, _171, _172, _173, _174, _175, _176, _177, _178, _179, _180, _181, _182, _183, _184, _185, _186, _187, _188, _189, _190, _191, _192, _193, _194, _195, _196, _197, _198, _199, _200, _201, _202, _203, _204, _205, _206, _207, _208, _209, _210, _211, _212, _213, _214, _215, _216, _217, _218, _219, _220, _221, _222, _223, _224, _225, _226, _227, _228, _229, _230, _231, _232, _233, _234, _235, _236, _237, _238, _239, _240, _241, _242, _243, _244, _245, _246, _247, _248, _249, _250, _251, _252, _253, _254, _255, _256, _257, _258, _259, _260, _261, _262, _263, _264, _265, _266, _267, _268, _269, _270, _271, _272, _273, _274, _275, _276, _277, _278, _279, _280, _281, _282, _283, _284, _285, _286, _287, _288, _289, _290, _291, _292, _293, _294, _295, _296, _297, _298, _299, _300, _301, _302, _303, _304, _305, _306, _307, _308, _309, _310, _311, _312, _313, _314, _315, _316;
            try {
                // Webhook route receives raw body (Buffer). Parse it first so metadata/customer can be read.
                const rawPayload = (_a = request === null || request === void 0 ? void 0 : request.rawBody) !== null && _a !== void 0 ? _a : request === null || request === void 0 ? void 0 : request.body;
                let parsedPayload = {};
                if (Buffer.isBuffer(rawPayload)) {
                    try {
                        parsedPayload = JSON.parse(rawPayload.toString("utf8"));
                    }
                    catch (_317) {
                        parsedPayload = {};
                    }
                }
                else if (typeof rawPayload === "string") {
                    try {
                        parsedPayload = JSON.parse(rawPayload);
                    }
                    catch (_318) {
                        parsedPayload = {};
                    }
                }
                else if (rawPayload && typeof rawPayload === "object") {
                    parsedPayload = rawPayload;
                }
                const requestObject = (_f = (_c = (_b = parsedPayload === null || parsedPayload === void 0 ? void 0 : parsedPayload.data) === null || _b === void 0 ? void 0 : _b.object) !== null && _c !== void 0 ? _c : (_e = (_d = request === null || request === void 0 ? void 0 : request.body) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.object) !== null && _f !== void 0 ? _f : {};
                const preWebhookContext = yield this.resolveStripeWebhookContextFromObject(requestObject);
                let webhookCompanyUuid = String((_g = preWebhookContext === null || preWebhookContext === void 0 ? void 0 : preWebhookContext.companyUuid) !== null && _g !== void 0 ? _g : "").trim();
                if (!webhookCompanyUuid) {
                    return res.status(422).send("Webhook Error: company_uuid is required for Stripe config.");
                }
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(webhookCompanyUuid);
                const stripeSecretKey = String((_h = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _h !== void 0 ? _h : "").trim();
                if (!stripeSecretKey) {
                    console.error("Stripe webhook configuration missing:", {
                        event_id: parsedPayload === null || parsedPayload === void 0 ? void 0 : parsedPayload.id,
                        event_type: parsedPayload === null || parsedPayload === void 0 ? void 0 : parsedPayload.type,
                        company_uuid: webhookCompanyUuid,
                        website_uuid: (_k = (_j = preWebhookContext === null || preWebhookContext === void 0 ? void 0 : preWebhookContext.company) === null || _j === void 0 ? void 0 : _j.website_uuid) !== null && _k !== void 0 ? _k : null,
                        customer_id: this.extractStripeReferenceId(requestObject === null || requestObject === void 0 ? void 0 : requestObject.customer),
                        payment_intent_id: this.extractStripeReferenceId(requestObject === null || requestObject === void 0 ? void 0 : requestObject.payment_intent),
                    });
                    return res.status(500).send(`Webhook Error: stripe_secret_key is not configured for company ${webhookCompanyUuid}.`);
                }
                const stripe = new stripe_1.default(stripeSecretKey);
                const sig = request.headers['stripe-signature'];
                const webhookSecret = String((_l = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_webhook_secret) !== null && _l !== void 0 ? _l : "").trim();
                if (!webhookSecret) {
                    return res.status(422).send("Webhook Error: stripe_webhook_secret is not configured.");
                }
                const today = new Date((0, moment_1.default)().format("YYYY-MM-DD"));
                let event;
                let company;
                let user;
                let notification_message;
                let customerId;
                try {
                    // Properly construct the event with raw body
                    event = stripe.webhooks.constructEvent((_m = request === null || request === void 0 ? void 0 : request.rawBody) !== null && _m !== void 0 ? _m : request === null || request === void 0 ? void 0 : request.body, sig, webhookSecret);
                    const hasWebhookLock = yield this.acquireStripeWebhookLock(event);
                    if (!hasWebhookLock) {
                        return res.status(200).send({ received: true, duplicate: true });
                    }
                    const eventObject = (_o = event.data.object) !== null && _o !== void 0 ? _o : {};
                    const metadata = (_p = eventObject === null || eventObject === void 0 ? void 0 : eventObject.metadata) !== null && _p !== void 0 ? _p : {};
                    customerId = this.extractStripeReferenceId(eventObject === null || eventObject === void 0 ? void 0 : eventObject.customer);
                    notification_message = typeof (metadata === null || metadata === void 0 ? void 0 : metadata.notification_message) === "string" && metadata.notification_message.trim()
                        ? metadata.notification_message.trim()
                        : null;
                    const verifiedWebhookContext = yield this.resolveStripeWebhookContextFromObject(eventObject);
                    company = (_q = verifiedWebhookContext.company) !== null && _q !== void 0 ? _q : preWebhookContext.company;
                    user = (_r = verifiedWebhookContext.user) !== null && _r !== void 0 ? _r : preWebhookContext.user;
                }
                catch (err) {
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
                if (company || allowCompanyOptionalEvents.includes(String((_s = event === null || event === void 0 ? void 0 : event.type) !== null && _s !== void 0 ? _s : ""))) {
                    // Handle different event types
                    switch (event.type) {
                        case 'checkout.session.completed':
                        case 'checkout.session.async_payment_succeeded': {
                            const session = event.data.object;
                            const metadata = (_t = session === null || session === void 0 ? void 0 : session.metadata) !== null && _t !== void 0 ? _t : {};
                            const isAdminPlanPurchase = (metadata === null || metadata === void 0 ? void 0 : metadata.purpose) === "admin_plan_purchase" || (metadata === null || metadata === void 0 ? void 0 : metadata.triggered_by) === "admin_signup";
                            if (!isAdminPlanPurchase) {
                                break;
                            }
                            let checkoutCompany = company;
                            const companyUuid = String((_v = (_u = metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _u !== void 0 ? _u : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _v !== void 0 ? _v : "").trim();
                            if (!checkoutCompany && companyUuid) {
                                checkoutCompany = yield Company_1.default.findOne({ where: { uuid: companyUuid } });
                            }
                            const userUuid = String((_x = (_w = metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _w !== void 0 ? _w : metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _x !== void 0 ? _x : "").trim();
                            let checkoutUser = user;
                            if (!checkoutUser && userUuid) {
                                checkoutUser = yield User_1.default.findOne({ where: { uuid: userUuid } });
                            }
                            user = checkoutUser !== null && checkoutUser !== void 0 ? checkoutUser : user;
                            if (!checkoutCompany && (checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.company_uuid)) {
                                checkoutCompany = yield Company_1.default.findOne({ where: { uuid: checkoutUser.company_uuid } });
                            }
                            if (!checkoutCompany) {
                                break;
                            }
                            company = checkoutCompany;
                            let paymentMethodId = null;
                            let amount = Number((_y = session === null || session === void 0 ? void 0 : session.amount_total) !== null && _y !== void 0 ? _y : 0) / 100;
                            let chargeToken = String((_0 = (_z = session === null || session === void 0 ? void 0 : session.payment_intent) !== null && _z !== void 0 ? _z : session === null || session === void 0 ? void 0 : session.id) !== null && _0 !== void 0 ? _0 : "").trim();
                            let last4 = null;
                            let brand = null;
                            const sessionPaymentIntentId = typeof (session === null || session === void 0 ? void 0 : session.payment_intent) === "string"
                                ? session === null || session === void 0 ? void 0 : session.payment_intent
                                : (_1 = session === null || session === void 0 ? void 0 : session.payment_intent) === null || _1 === void 0 ? void 0 : _1.id;
                            if (sessionPaymentIntentId) {
                                const checkoutPaymentIntent = yield stripe.paymentIntents.retrieve(sessionPaymentIntentId);
                                paymentMethodId = checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.payment_method;
                                chargeToken = String((_2 = checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.id) !== null && _2 !== void 0 ? _2 : chargeToken).trim();
                                amount = Number((_3 = checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.amount) !== null && _3 !== void 0 ? _3 : amount * 100) / 100;
                                customerId = customerId || (checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.customer);
                            }
                            const existingBilling = yield Billing_1.default.findOne({
                                where: {
                                    charge_token: chargeToken,
                                    status: 'Completed',
                                }
                            });
                            if (existingBilling) {
                                const duplicateLicenses = Number((_5 = (_4 = metadata === null || metadata === void 0 ? void 0 : metadata.licenses) !== null && _4 !== void 0 ? _4 : checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.licenses) !== null && _5 !== void 0 ? _5 : 0);
                                yield Company_1.default.update({
                                    plan_status: "ACTIVE",
                                    payment_status: 1,
                                    payment_verified: true,
                                    licenses: duplicateLicenses || (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.licenses),
                                    stripe_token: customerId || (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.stripe_token),
                                }, { where: { uuid: checkoutCompany.uuid } });
                                yield User_1.default.update({ status: "ACTIVE" }, {
                                    where: (checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid)
                                        ? { uuid: checkoutUser.uuid }
                                        : { company_uuid: checkoutCompany.uuid },
                                });
                                notification_message = null;
                                break;
                            }
                            if (paymentMethodId) {
                                const paymentMethodDetail = yield stripe.paymentMethods.retrieve(String(paymentMethodId));
                                last4 = (_7 = (_6 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _6 === void 0 ? void 0 : _6.last4) !== null && _7 !== void 0 ? _7 : null;
                                brand = (_9 = (_8 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _8 === void 0 ? void 0 : _8.brand) !== null && _9 !== void 0 ? _9 : null;
                                const savedPaymentMethodCustomerId = this.extractStripeReferenceId(paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.customer);
                                const isSavedForFutureUse = savedPaymentMethodCustomerId === String(customerId !== null && customerId !== void 0 ? customerId : "").trim() &&
                                    (paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.allow_redisplay) === "always";
                                if (isSavedForFutureUse && (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.uuid)) {
                                    const cardId = yield CommonHelper_1.default.encrypt(paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.id);
                                    const expMonth = yield CommonHelper_1.default.encrypt((_10 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _10 === void 0 ? void 0 : _10.exp_month);
                                    const expYear = yield CommonHelper_1.default.encrypt((_11 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _11 === void 0 ? void 0 : _11.exp_year);
                                    let existingCard = yield Card_1.default.findOne({
                                        where: {
                                            card_id: cardId,
                                            company_uuid: checkoutCompany.uuid,
                                        },
                                    });
                                    if (!existingCard) {
                                        existingCard = yield Card_1.default.create({
                                            card_id: cardId,
                                            user_uuid: checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid,
                                            company_uuid: checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.uuid,
                                            last4: last4,
                                            exp_month: expMonth,
                                            exp_year: expYear,
                                            brand: brand,
                                            is_primary: 0,
                                            payment_method_id: paymentMethodId,
                                        });
                                    }
                                    else {
                                        yield existingCard.update({
                                            user_uuid: existingCard.user_uuid || (checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid),
                                            last4: last4,
                                            exp_month: expMonth,
                                            exp_year: expYear,
                                            brand: brand,
                                            payment_method_id: paymentMethodId,
                                        });
                                    }
                                    if (customerId) {
                                        yield stripe.customers.update(String(customerId), {
                                            invoice_settings: {
                                                default_payment_method: String(paymentMethodId),
                                            },
                                        });
                                    }
                                    yield Card_1.default.update({
                                        is_primary: 0,
                                    }, {
                                        where: {
                                            company_uuid: checkoutCompany.uuid,
                                        },
                                    });
                                    yield Card_1.default.update({
                                        is_primary: 1,
                                    }, {
                                        where: {
                                            card_id: cardId,
                                            company_uuid: checkoutCompany.uuid,
                                        },
                                    });
                                }
                            }
                            const licenses = Number((_12 = metadata === null || metadata === void 0 ? void 0 : metadata.licenses) !== null && _12 !== void 0 ? _12 : 0);
                            const planDuration = Number((_14 = (_13 = metadata === null || metadata === void 0 ? void 0 : metadata.plan_duration) !== null && _13 !== void 0 ? _13 : checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.plan_duration) !== null && _14 !== void 0 ? _14 : 1);
                            const planStartDate = (0, utils_1.formatDate)();
                            const planExpirationDate = (0, utils_1.addDays)(planStartDate, planDuration === 12 ? 360 : planDuration * 30);
                            yield Company_1.default.update({
                                plan_start_date: planStartDate,
                                plan_expiration_date: planExpirationDate,
                                plan_status: 'ACTIVE',
                                payment_status: 1,
                                payment_verified: true,
                                licenses: licenses || (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.licenses),
                                stripe_token: customerId || (checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.stripe_token),
                            }, { where: { uuid: checkoutCompany.uuid } });
                            yield User_1.default.update({ status: 'ACTIVE' }, {
                                where: (checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid)
                                    ? { uuid: checkoutUser.uuid }
                                    : { company_uuid: checkoutCompany.uuid },
                            });
                            if (licenses > 0) {
                                yield CompanyLicense_1.default.create({
                                    user_uuid: checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid,
                                    company_uuid: checkoutCompany.uuid,
                                });
                                const remainingLicenses = licenses - 1;
                                if (remainingLicenses > 0) {
                                    const licenseRecords = Array.from({ length: remainingLicenses }).map(() => ({
                                        company_uuid: checkoutCompany.uuid,
                                    }));
                                    yield CompanyLicense_1.default.bulkCreate(licenseRecords);
                                }
                            }
                            const getPlan = yield Plan_1.default.findOne({
                                where: {
                                    uuid: String((_16 = (_15 = metadata === null || metadata === void 0 ? void 0 : metadata.plan_uuid) !== null && _15 !== void 0 ? _15 : checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.plan_uuid) !== null && _16 !== void 0 ? _16 : "").trim(),
                                }
                            });
                            yield Billing_1.default.create({
                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                user_uuid: (_17 = checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid) !== null && _17 !== void 0 ? _17 : null,
                                company_uuid: checkoutCompany.uuid,
                                plan_uuid: (_19 = (_18 = getPlan === null || getPlan === void 0 ? void 0 : getPlan.uuid) !== null && _18 !== void 0 ? _18 : metadata === null || metadata === void 0 ? void 0 : metadata.plan_uuid) !== null && _19 !== void 0 ? _19 : checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.plan_uuid,
                                type: 'Plan Payment',
                                mode: 'Credit Card',
                                desc: `Plan purchased`,
                                amount: Number((_21 = (_20 = metadata === null || metadata === void 0 ? void 0 : metadata.plan_original_price) !== null && _20 !== void 0 ? _20 : metadata === null || metadata === void 0 ? void 0 : metadata.actual_cost) !== null && _21 !== void 0 ? _21 : amount),
                                total_amount: Number((_22 = metadata === null || metadata === void 0 ? void 0 : metadata.totalAmount) !== null && _22 !== void 0 ? _22 : amount),
                                payment_method_id: paymentMethodId,
                                paid_date: today,
                                last_four_digit: last4,
                                brand: brand,
                                status: 'Completed',
                                total_license: licenses,
                                purchase_detail: this.parseJsonMetadata(metadata === null || metadata === void 0 ? void 0 : metadata.plan_cost_obj, {}),
                                ip_address: (_23 = metadata === null || metadata === void 0 ? void 0 : metadata.ip_address) !== null && _23 !== void 0 ? _23 : "0",
                                user_agent: (_24 = metadata === null || metadata === void 0 ? void 0 : metadata.user_agent) !== null && _24 !== void 0 ? _24 : "Unknown",
                                tax_calculation_id: (_25 = metadata === null || metadata === void 0 ? void 0 : metadata.tax_calculation_id) !== null && _25 !== void 0 ? _25 : null,
                                tax_amount: Number((_26 = metadata === null || metadata === void 0 ? void 0 : metadata.tax_amount) !== null && _26 !== void 0 ? _26 : 0),
                                tax_percentage: Number((_27 = metadata === null || metadata === void 0 ? void 0 : metadata.tax_percentage) !== null && _27 !== void 0 ? _27 : 0),
                                tax_detail: this.parseJsonMetadata(metadata === null || metadata === void 0 ? void 0 : metadata.tax_detail, null),
                                charge_token: chargeToken,
                                response_text: "Success",
                            });
                            break;
                        }
                        case 'checkout.session.async_payment_failed': {
                            const session = event.data.object;
                            const metadata = (_28 = session === null || session === void 0 ? void 0 : session.metadata) !== null && _28 !== void 0 ? _28 : {};
                            const isAdminPlanPurchase = (metadata === null || metadata === void 0 ? void 0 : metadata.purpose) === "admin_plan_purchase" || (metadata === null || metadata === void 0 ? void 0 : metadata.triggered_by) === "admin_signup";
                            if (!isAdminPlanPurchase) {
                                break;
                            }
                            let checkoutCompany = company;
                            const companyUuid = String((_30 = (_29 = metadata === null || metadata === void 0 ? void 0 : metadata.company_uuid) !== null && _29 !== void 0 ? _29 : metadata === null || metadata === void 0 ? void 0 : metadata.company_id) !== null && _30 !== void 0 ? _30 : "").trim();
                            if (!checkoutCompany && companyUuid) {
                                checkoutCompany = yield Company_1.default.findOne({ where: { uuid: companyUuid } });
                            }
                            const userUuid = String((_32 = (_31 = metadata === null || metadata === void 0 ? void 0 : metadata.user_id) !== null && _31 !== void 0 ? _31 : metadata === null || metadata === void 0 ? void 0 : metadata.user_uuid) !== null && _32 !== void 0 ? _32 : "").trim();
                            let checkoutUser = user;
                            if (!checkoutUser && userUuid) {
                                checkoutUser = yield User_1.default.findOne({ where: { uuid: userUuid } });
                            }
                            user = checkoutUser !== null && checkoutUser !== void 0 ? checkoutUser : user;
                            if (!checkoutCompany && (checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.company_uuid)) {
                                checkoutCompany = yield Company_1.default.findOne({ where: { uuid: checkoutUser.company_uuid } });
                            }
                            if (!checkoutCompany) {
                                break;
                            }
                            notification_message = null;
                            let paymentMethodId = null;
                            let amount = Number((_33 = session === null || session === void 0 ? void 0 : session.amount_total) !== null && _33 !== void 0 ? _33 : 0) / 100;
                            let chargeToken = String((_35 = (_34 = session === null || session === void 0 ? void 0 : session.payment_intent) !== null && _34 !== void 0 ? _34 : session === null || session === void 0 ? void 0 : session.id) !== null && _35 !== void 0 ? _35 : "").trim();
                            let last4 = null;
                            let brand = null;
                            const sessionPaymentIntentId = typeof (session === null || session === void 0 ? void 0 : session.payment_intent) === "string"
                                ? session === null || session === void 0 ? void 0 : session.payment_intent
                                : (_36 = session === null || session === void 0 ? void 0 : session.payment_intent) === null || _36 === void 0 ? void 0 : _36.id;
                            if (sessionPaymentIntentId) {
                                const checkoutPaymentIntent = yield stripe.paymentIntents.retrieve(sessionPaymentIntentId);
                                paymentMethodId = checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.payment_method;
                                chargeToken = String((_37 = checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.id) !== null && _37 !== void 0 ? _37 : chargeToken).trim();
                                amount = Number((_38 = checkoutPaymentIntent === null || checkoutPaymentIntent === void 0 ? void 0 : checkoutPaymentIntent.amount) !== null && _38 !== void 0 ? _38 : amount * 100) / 100;
                            }
                            const existingFailureBilling = yield Billing_1.default.findOne({
                                where: {
                                    charge_token: chargeToken,
                                    status: 'Failed',
                                }
                            });
                            if (existingFailureBilling) {
                                break;
                            }
                            if (paymentMethodId) {
                                const paymentMethodDetail = yield stripe.paymentMethods.retrieve(String(paymentMethodId));
                                last4 = (_40 = (_39 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _39 === void 0 ? void 0 : _39.last4) !== null && _40 !== void 0 ? _40 : null;
                                brand = (_42 = (_41 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _41 === void 0 ? void 0 : _41.brand) !== null && _42 !== void 0 ? _42 : null;
                            }
                            yield Billing_1.default.create({
                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                user_uuid: (_43 = checkoutUser === null || checkoutUser === void 0 ? void 0 : checkoutUser.uuid) !== null && _43 !== void 0 ? _43 : null,
                                company_uuid: checkoutCompany.uuid,
                                plan_uuid: (_44 = metadata === null || metadata === void 0 ? void 0 : metadata.plan_uuid) !== null && _44 !== void 0 ? _44 : checkoutCompany === null || checkoutCompany === void 0 ? void 0 : checkoutCompany.plan_uuid,
                                type: 'Plan Payment',
                                mode: 'Credit Card',
                                desc: `Plan purchase failed`,
                                amount: Number((_46 = (_45 = metadata === null || metadata === void 0 ? void 0 : metadata.plan_original_price) !== null && _45 !== void 0 ? _45 : metadata === null || metadata === void 0 ? void 0 : metadata.actual_cost) !== null && _46 !== void 0 ? _46 : amount),
                                total_amount: Number((_47 = metadata === null || metadata === void 0 ? void 0 : metadata.totalAmount) !== null && _47 !== void 0 ? _47 : amount),
                                payment_method_id: paymentMethodId,
                                paid_date: today,
                                last_four_digit: last4,
                                brand: brand,
                                status: 'Failed',
                                total_license: Number((_48 = metadata === null || metadata === void 0 ? void 0 : metadata.licenses) !== null && _48 !== void 0 ? _48 : 0),
                                purchase_detail: this.parseJsonMetadata(metadata === null || metadata === void 0 ? void 0 : metadata.plan_cost_obj, {}),
                                ip_address: (_49 = metadata === null || metadata === void 0 ? void 0 : metadata.ip_address) !== null && _49 !== void 0 ? _49 : "0",
                                user_agent: (_50 = metadata === null || metadata === void 0 ? void 0 : metadata.user_agent) !== null && _50 !== void 0 ? _50 : "Unknown",
                                tax_calculation_id: (_51 = metadata === null || metadata === void 0 ? void 0 : metadata.tax_calculation_id) !== null && _51 !== void 0 ? _51 : null,
                                tax_amount: Number((_52 = metadata === null || metadata === void 0 ? void 0 : metadata.tax_amount) !== null && _52 !== void 0 ? _52 : 0),
                                tax_percentage: Number((_53 = metadata === null || metadata === void 0 ? void 0 : metadata.tax_percentage) !== null && _53 !== void 0 ? _53 : 0),
                                tax_detail: this.parseJsonMetadata(metadata === null || metadata === void 0 ? void 0 : metadata.tax_detail, null),
                                charge_token: chargeToken,
                                response_text: String((_54 = session === null || session === void 0 ? void 0 : session.payment_status) !== null && _54 !== void 0 ? _54 : "failed"),
                            });
                            break;
                        }
                        case 'payment_intent.amount_capturable_updated': {
                            const paymentIntent = event.data.object;
                            if (((_55 = paymentIntent.metadata) === null || _55 === void 0 ? void 0 : _55.triggered_by) !== 'did_purchase') {
                                break;
                            }
                            notification_message = null;
                            try {
                                yield this.processManualCaptureDidPurchase(paymentIntent, company, user);
                            }
                            catch (error) {
                                console.error(`payment_intent.amount_capturable_updated failed for ${paymentIntent.id}:`, error === null || error === void 0 ? void 0 : error.message);
                                notification_message = null;
                            }
                            break;
                        }
                        case 'payment_intent.payment_failed': {
                            const paymentIntent = event.data.object;
                            const customerId = paymentIntent.customer;
                            const paymentMethodId = this.extractStripeReferenceId(paymentIntent.payment_method) || this.extractStripeReferenceId((_56 = paymentIntent.last_payment_error) === null || _56 === void 0 ? void 0 : _56.payment_method);
                            const amount = paymentIntent.amount / 100;
                            const user_uuid = (((_57 = paymentIntent.metadata) === null || _57 === void 0 ? void 0 : _57.user_id) || ((_58 = paymentIntent.metadata) === null || _58 === void 0 ? void 0 : _58.user_uuid));
                            const paymentStatus = 'Failed';
                            let last4 = null;
                            let brand = null;
                            if (paymentMethodId) {
                                try {
                                    const paymentMethodDetail = yield stripe.paymentMethods.retrieve(paymentMethodId);
                                    last4 = (_60 = (_59 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _59 === void 0 ? void 0 : _59.last4) !== null && _60 !== void 0 ? _60 : null;
                                    brand = (_62 = (_61 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _61 === void 0 ? void 0 : _61.brand) !== null && _62 !== void 0 ? _62 : null;
                                }
                                catch (error) {
                                    console.error(`Unable to retrieve payment method for failed payment_intent ${String((_63 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.id) !== null && _63 !== void 0 ? _63 : "").trim()}:`, error === null || error === void 0 ? void 0 : error.message);
                                }
                            }
                            const company = /*MCM_STRIPE_MODES_V2*/ yield require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, customerId);
                            const user = yield User_1.default.findOne({
                                where: { uuid: user_uuid }
                            });
                            const failureMessage = ((_64 = paymentIntent.last_payment_error) === null || _64 === void 0 ? void 0 : _64.message) ||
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
                            if (((_65 = paymentIntent.metadata) === null || _65 === void 0 ? void 0 : _65.purpose) === "auto_recharge") {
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
                            if (validTriggers.includes((_66 = paymentIntent.metadata) === null || _66 === void 0 ? void 0 : _66.triggered_by) || validPurposes.includes((_67 = paymentIntent.metadata) === null || _67 === void 0 ? void 0 : _67.purpose)) {
                                let billingPayload = {};
                                if (['signup', 'admin_signup'].includes((_68 = paymentIntent.metadata) === null || _68 === void 0 ? void 0 : _68.triggered_by)) {
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                        company_uuid: company.uuid,
                                        type: 'Plan Payment',
                                        mode: 'Credit Card',
                                        desc: `Plan purchase`,
                                        amount: (_69 = paymentIntent.metadata) === null || _69 === void 0 ? void 0 : _69.actual_cost,
                                        total_amount: amount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_70 = paymentIntent.metadata) === null || _70 === void 0 ? void 0 : _70.licenses,
                                        ip_address: (_71 = paymentIntent.metadata) === null || _71 === void 0 ? void 0 : _71.ip_address,
                                        user_agent: (_72 = paymentIntent.metadata) === null || _72 === void 0 ? void 0 : _72.user_agent,
                                        tax_calculation_id: (_73 = paymentIntent.metadata) === null || _73 === void 0 ? void 0 : _73.tax_calculation_id,
                                        tax_amount: (_74 = paymentIntent.metadata) === null || _74 === void 0 ? void 0 : _74.tax_amount,
                                        tax_percentage: (_75 = paymentIntent.metadata) === null || _75 === void 0 ? void 0 : _75.tax_percentage,
                                        tax_detail: JSON.parse((_76 = paymentIntent.metadata) === null || _76 === void 0 ? void 0 : _76.tax_detail)
                                    };
                                }
                                else if (((_77 = paymentIntent.metadata) === null || _77 === void 0 ? void 0 : _77.triggered_by) === 'add_fund') {
                                    notification_message = null;
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_78 = paymentIntent.metadata) === null || _78 === void 0 ? void 0 : _78.ip_address,
                                        user_agent: (_79 = paymentIntent.metadata) === null || _79 === void 0 ? void 0 : _79.user_agent
                                    };
                                    // notification_message = paymentIntent.metadata?.notification_message;
                                }
                                else if (((_80 = paymentIntent.metadata) === null || _80 === void 0 ? void 0 : _80.purpose) === 'auto_recharge') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_81 = paymentIntent.metadata) === null || _81 === void 0 ? void 0 : _81.ip_address,
                                        user_agent: (_82 = paymentIntent.metadata) === null || _82 === void 0 ? void 0 : _82.user_agent
                                    };
                                }
                                else if (((_83 = paymentIntent.metadata) === null || _83 === void 0 ? void 0 : _83.purpose) === 'buy_extra_storage') {
                                    const requestedExtraStorageSpace = Number((_85 = (_84 = paymentIntent.metadata) === null || _84 === void 0 ? void 0 : _84.requested_extra_storage_space_gb) !== null && _85 !== void 0 ? _85 : 0);
                                    const currentExtraStorageSpace = Number((_88 = (_87 = (_86 = paymentIntent.metadata) === null || _86 === void 0 ? void 0 : _86.current_extra_storage_space_gb) !== null && _87 !== void 0 ? _87 : company === null || company === void 0 ? void 0 : company.extra_storage_space) !== null && _88 !== void 0 ? _88 : 0);
                                    const totalExtraStorageSpace = Number((_90 = (_89 = paymentIntent.metadata) === null || _89 === void 0 ? void 0 : _89.total_extra_storage_space_gb) !== null && _90 !== void 0 ? _90 : currentExtraStorageSpace + requestedExtraStorageSpace);
                                    const perGbPrice = Number((_92 = (_91 = paymentIntent.metadata) === null || _91 === void 0 ? void 0 : _91.per_gb_price) !== null && _92 !== void 0 ? _92 : 0);
                                    const unitAmount = Number((_94 = (_93 = paymentIntent.metadata) === null || _93 === void 0 ? void 0 : _93.amount) !== null && _94 !== void 0 ? _94 : perGbPrice);
                                    const totalAmount = Number((_96 = (_95 = paymentIntent.metadata) === null || _95 === void 0 ? void 0 : _95.totalAmount) !== null && _96 !== void 0 ? _96 : amount);
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: (_97 = user === null || user === void 0 ? void 0 : user.uuid) !== null && _97 !== void 0 ? _97 : null,
                                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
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
                                        ip_address: (_98 = paymentIntent.metadata) === null || _98 === void 0 ? void 0 : _98.ip_address,
                                        user_agent: (_99 = paymentIntent.metadata) === null || _99 === void 0 ? void 0 : _99.user_agent,
                                    };
                                }
                                else if (((_100 = paymentIntent.metadata) === null || _100 === void 0 ? void 0 : _100.purpose) === 'renew_extra_storage') {
                                    const storageSpaceGb = Number((_103 = (_102 = (_101 = paymentIntent.metadata) === null || _101 === void 0 ? void 0 : _101.extra_storage_space_gb) !== null && _102 !== void 0 ? _102 : company === null || company === void 0 ? void 0 : company.extra_storage_space) !== null && _103 !== void 0 ? _103 : 0);
                                    const perGbPrice = Number((_105 = (_104 = paymentIntent.metadata) === null || _104 === void 0 ? void 0 : _104.per_gb_price) !== null && _105 !== void 0 ? _105 : 0);
                                    const unitAmount = Number((_107 = (_106 = paymentIntent.metadata) === null || _106 === void 0 ? void 0 : _106.amount) !== null && _107 !== void 0 ? _107 : perGbPrice);
                                    const totalAmount = Number((_109 = (_108 = paymentIntent.metadata) === null || _108 === void 0 ? void 0 : _108.totalAmount) !== null && _109 !== void 0 ? _109 : amount);
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: (_110 = user === null || user === void 0 ? void 0 : user.uuid) !== null && _110 !== void 0 ? _110 : null,
                                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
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
                                            current_extra_storage_renew_at: (_112 = (_111 = paymentIntent.metadata) === null || _111 === void 0 ? void 0 : _111.current_extra_storage_renew_at) !== null && _112 !== void 0 ? _112 : null,
                                            next_extra_storage_renew_at: (_114 = (_113 = paymentIntent.metadata) === null || _113 === void 0 ? void 0 : _113.next_extra_storage_renew_at) !== null && _114 !== void 0 ? _114 : null,
                                        },
                                        ip_address: (_115 = paymentIntent.metadata) === null || _115 === void 0 ? void 0 : _115.ip_address,
                                        user_agent: (_116 = paymentIntent.metadata) === null || _116 === void 0 ? void 0 : _116.user_agent,
                                    };
                                }
                                else if (((_117 = paymentIntent.metadata) === null || _117 === void 0 ? void 0 : _117.triggered_by) === 'plan_upgrade') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                        company_uuid: (_118 = paymentIntent.metadata) === null || _118 === void 0 ? void 0 : _118.company_uuid,
                                        type: 'Plan Payment',
                                        mode: 'Credit Card',
                                        desc: `Upgrade plan`,
                                        amount: (_119 = paymentIntent.metadata) === null || _119 === void 0 ? void 0 : _119.actual_cost,
                                        total_amount: amount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_120 = paymentIntent.metadata) === null || _120 === void 0 ? void 0 : _120.licenses,
                                        ip_address: (_121 = paymentIntent.metadata) === null || _121 === void 0 ? void 0 : _121.ip_address,
                                        user_agent: (_122 = paymentIntent.metadata) === null || _122 === void 0 ? void 0 : _122.user_agent,
                                        purchase_detail: JSON.parse((_123 = paymentIntent.metadata) === null || _123 === void 0 ? void 0 : _123.plan_cost_obj),
                                        tax_calculation_id: (_124 = paymentIntent.metadata) === null || _124 === void 0 ? void 0 : _124.tax_calculation_id,
                                        tax_amount: (_125 = paymentIntent.metadata) === null || _125 === void 0 ? void 0 : _125.tax_amount,
                                        tax_percentage: (_126 = paymentIntent.metadata) === null || _126 === void 0 ? void 0 : _126.tax_percentage,
                                        tax_detail: JSON.parse((_127 = paymentIntent.metadata) === null || _127 === void 0 ? void 0 : _127.tax_detail)
                                    };
                                }
                                else if (((_128 = paymentIntent.metadata) === null || _128 === void 0 ? void 0 : _128.triggered_by) === 'add_member') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                        company_uuid: (_129 = paymentIntent.metadata) === null || _129 === void 0 ? void 0 : _129.company_uuid,
                                        type: 'Add Member',
                                        mode: 'Credit Card',
                                        desc: `Added Member`,
                                        amount: (_130 = paymentIntent.metadata) === null || _130 === void 0 ? void 0 : _130.actual_amount,
                                        total_amount: amount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_131 = paymentIntent.metadata) === null || _131 === void 0 ? void 0 : _131.total_license,
                                        purchase_plan_detail: JSON.parse((_132 = paymentIntent.metadata) === null || _132 === void 0 ? void 0 : _132.plan_cost_obj),
                                        ip_address: (_133 = paymentIntent.metadata) === null || _133 === void 0 ? void 0 : _133.ip_address,
                                        user_agent: (_134 = paymentIntent.metadata) === null || _134 === void 0 ? void 0 : _134.user_agent,
                                        tax_calculation_id: (_135 = paymentIntent.metadata) === null || _135 === void 0 ? void 0 : _135.tax_calculation_id,
                                        tax_amount: (_136 = paymentIntent.metadata) === null || _136 === void 0 ? void 0 : _136.tax_amount,
                                        tax_percentage: (_137 = paymentIntent.metadata) === null || _137 === void 0 ? void 0 : _137.tax_percentage,
                                        tax_detail: JSON.parse((_138 = paymentIntent.metadata) === null || _138 === void 0 ? void 0 : _138.tax_detail)
                                    };
                                }
                                else if (((_139 = paymentIntent.metadata) === null || _139 === void 0 ? void 0 : _139.triggered_by) === 'trial_plan_upgrade') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_140 = paymentIntent.metadata) === null || _140 === void 0 ? void 0 : _140.ip_address,
                                        user_agent: (_141 = paymentIntent.metadata) === null || _141 === void 0 ? void 0 : _141.user_agent,
                                        purchase_plan_detail: JSON.parse((_142 = paymentIntent.metadata) === null || _142 === void 0 ? void 0 : _142.plan_cost_obj),
                                        tax_calculation_id: (_143 = paymentIntent.metadata) === null || _143 === void 0 ? void 0 : _143.tax_calculation_id,
                                        tax_amount: (_144 = paymentIntent.metadata) === null || _144 === void 0 ? void 0 : _144.tax_amount,
                                        tax_percentage: (_145 = paymentIntent.metadata) === null || _145 === void 0 ? void 0 : _145.tax_percentage,
                                        tax_detail: JSON.parse((_146 = paymentIntent.metadata) === null || _146 === void 0 ? void 0 : _146.tax_detail)
                                    };
                                }
                                else if (((_147 = paymentIntent.metadata) === null || _147 === void 0 ? void 0 : _147.triggered_by) === 'did_purchase') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_148 = paymentIntent.metadata) === null || _148 === void 0 ? void 0 : _148.ip_address,
                                        user_agent: (_149 = paymentIntent.metadata) === null || _149 === void 0 ? void 0 : _149.user_agent
                                    };
                                }
                                else if (((_150 = paymentIntent.metadata) === null || _150 === void 0 ? void 0 : _150.triggered_by) === 'plan_renew') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user_uuid, //user?.uuid,
                                        company_uuid: (_151 = paymentIntent.metadata) === null || _151 === void 0 ? void 0 : _151.company_uuid,
                                        type: 'Plan Payment',
                                        mode: 'Credit Card',
                                        desc: `Plan renewal`,
                                        amount: (_152 = paymentIntent.metadata) === null || _152 === void 0 ? void 0 : _152.planActualAmount,
                                        total_amount: (_153 = paymentIntent.metadata) === null || _153 === void 0 ? void 0 : _153.totalAmount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_154 = paymentIntent.metadata) === null || _154 === void 0 ? void 0 : _154.licenses,
                                        purchase_detail: JSON.parse((_155 = paymentIntent.metadata) === null || _155 === void 0 ? void 0 : _155.plan_cost_obj),
                                        ip_address: (_156 = paymentIntent.metadata) === null || _156 === void 0 ? void 0 : _156.ip_address,
                                        user_agent: (_157 = paymentIntent.metadata) === null || _157 === void 0 ? void 0 : _157.user_agent,
                                        tax_calculation_id: (_158 = paymentIntent.metadata) === null || _158 === void 0 ? void 0 : _158.tax_calculation_id,
                                        tax_amount: (_159 = paymentIntent.metadata) === null || _159 === void 0 ? void 0 : _159.tax_amount,
                                        tax_percentage: (_160 = paymentIntent.metadata) === null || _160 === void 0 ? void 0 : _160.tax_percentage,
                                        tax_detail: JSON.parse((_161 = paymentIntent.metadata) === null || _161 === void 0 ? void 0 : _161.tax_detail)
                                    };
                                }
                                else if (((_162 = paymentIntent.metadata) === null || _162 === void 0 ? void 0 : _162.triggered_by) === 'did_renew') {
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user_uuid, //user?.uuid,
                                        did_uuid: (_163 = paymentIntent.metadata) === null || _163 === void 0 ? void 0 : _163.did_uuid,
                                        company_uuid: (_164 = paymentIntent.metadata) === null || _164 === void 0 ? void 0 : _164.company_uuid,
                                        type: 'DID Renew',
                                        mode: 'Credit Card',
                                        desc: `DID renewal`,
                                        amount: (_165 = paymentIntent.metadata) === null || _165 === void 0 ? void 0 : _165.planActualAmount,
                                        total_amount: (_166 = paymentIntent.metadata) === null || _166 === void 0 ? void 0 : _166.totalAmount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: 'Failed',
                                        total_license: (_167 = paymentIntent.metadata) === null || _167 === void 0 ? void 0 : _167.licenses,
                                        purchase_detail: JSON.parse((_168 = paymentIntent.metadata) === null || _168 === void 0 ? void 0 : _168.plan_cost_obj),
                                        ip_address: (_169 = paymentIntent.metadata) === null || _169 === void 0 ? void 0 : _169.ip_address,
                                        user_agent: (_170 = paymentIntent.metadata) === null || _170 === void 0 ? void 0 : _170.user_agent
                                    };
                                }
                                yield Billing_1.default.create(billingPayload);
                            }
                            break;
                        }
                        case 'payment_intent.succeeded': {
                            const paymentIntent = event.data.object;
                            if (((_171 = paymentIntent.metadata) === null || _171 === void 0 ? void 0 : _171.triggered_by) === 'did_purchase') {
                                notification_message = null;
                            }
                            const customerId = paymentIntent.customer;
                            const paymentMethodId = paymentIntent.payment_method;
                            const amount = paymentIntent.amount / 100;
                            const user_uuid = (((_172 = paymentIntent.metadata) === null || _172 === void 0 ? void 0 : _172.user_id) || ((_173 = paymentIntent.metadata) === null || _173 === void 0 ? void 0 : _173.user_uuid));
                            const paymentStatus = 'Completed';
                            const existingBilling = yield Billing_1.default.findOne({
                                where: {
                                    charge_token: paymentIntent.id,
                                    status: paymentStatus,
                                }
                            });
                            if (existingBilling) {
                                notification_message = null;
                                break;
                            }
                            const paymentMethodDetail = yield stripe.paymentMethods.retrieve(paymentMethodId);
                            const last4 = paymentMethodDetail.card.last4;
                            const brand = paymentMethodDetail.card.brand;
                            const company = /*MCM_STRIPE_MODES_V2*/ yield require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, customerId);
                            let user;
                            if (user_uuid) {
                                user = yield User_1.default.findOne({
                                    where: { uuid: user_uuid }
                                });
                            }
                            const validTriggers = ['signup', 'admin_signup', 'add_fund', 'plan_upgrade', 'add_member', 'trial_plan_upgrade', 'did_purchase', 'buy_license', 'plan_renew', 'did_renew', 'buy_addon', 'addon_renew'];
                            const validPurposes = ['auto_recharge', 'buy_extra_storage', 'renew_extra_storage'];
                            if (validTriggers.includes((_174 = paymentIntent.metadata) === null || _174 === void 0 ? void 0 : _174.triggered_by) || validPurposes.includes((_175 = paymentIntent.metadata) === null || _175 === void 0 ? void 0 : _175.purpose)) {
                                let billingPayload = {};
                                let skipDefaultBillingCreate = false;
                                let addFundNotificationContext = null;
                                if (['signup', 'admin_signup'].includes((_176 = paymentIntent.metadata) === null || _176 === void 0 ? void 0 : _176.triggered_by)) {
                                    let plan_start_date = (0, utils_1.formatDate)();
                                    let plan_expiration_date = (0, utils_1.addDays)(plan_start_date, (company === null || company === void 0 ? void 0 : company.plan_duration) === 12 ? 360 : (company === null || company === void 0 ? void 0 : company.plan_duration) * 30);
                                    yield Company_1.default.update({
                                        plan_start_date,
                                        plan_expiration_date,
                                        plan_status: 'ACTIVE',
                                        payment_status: 1,
                                        payment_verified: true,
                                        licenses: Number((_177 = paymentIntent.metadata) === null || _177 === void 0 ? void 0 : _177.licenses)
                                    }, { where: { uuid: company.uuid } });
                                    yield CompanyLicense_1.default.create({
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                        company_uuid: company.uuid,
                                    });
                                    let remaining_licenses = Number(Number((_178 = paymentIntent.metadata) === null || _178 === void 0 ? void 0 : _178.licenses) - 1);
                                    if (remaining_licenses > 0) {
                                        const licenseRecords = Array.from({ length: remaining_licenses }).map(() => ({
                                            company_uuid: company.uuid,
                                        }));
                                        yield CompanyLicense_1.default.bulkCreate(licenseRecords);
                                    }
                                    const savedPaymentMethodCustomerId = this.extractStripeReferenceId(paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.customer);
                                    const isSavedForFutureUse = savedPaymentMethodCustomerId === String(customerId !== null && customerId !== void 0 ? customerId : "").trim() &&
                                        (paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.allow_redisplay) === "always";
                                    const getPlan = yield Plan_1.default.findOne({ where: { uuid: (_179 = paymentIntent.metadata) === null || _179 === void 0 ? void 0 : _179.plan_uuid } });
                                    if (isSavedForFutureUse && (company === null || company === void 0 ? void 0 : company.uuid)) {
                                        const cardId = yield CommonHelper_1.default.encrypt(paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.id);
                                        const expMonth = yield CommonHelper_1.default.encrypt((_180 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _180 === void 0 ? void 0 : _180.exp_month);
                                        const expYear = yield CommonHelper_1.default.encrypt((_181 = paymentMethodDetail === null || paymentMethodDetail === void 0 ? void 0 : paymentMethodDetail.card) === null || _181 === void 0 ? void 0 : _181.exp_year);
                                        let card = yield Card_1.default.findOne({
                                            where: {
                                                card_id: cardId,
                                                company_uuid: company.uuid,
                                            },
                                        });
                                        if (!card) {
                                            card = yield Card_1.default.create({
                                                card_id: cardId,
                                                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                                company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                                                last4: last4,
                                                exp_month: expMonth,
                                                exp_year: expYear,
                                                brand: brand,
                                                is_primary: 0,
                                                payment_method_id: paymentMethodId,
                                            });
                                        }
                                        else {
                                            yield card.update({
                                                user_uuid: card.user_uuid || (user === null || user === void 0 ? void 0 : user.uuid),
                                                last4: last4,
                                                exp_month: expMonth,
                                                exp_year: expYear,
                                                brand: brand,
                                                payment_method_id: paymentMethodId,
                                            });
                                        }
                                        yield stripe.customers.update(String(customerId), {
                                            invoice_settings: {
                                                default_payment_method: String(paymentMethodId),
                                            },
                                        });
                                        yield Card_1.default.update({
                                            is_primary: 0,
                                        }, {
                                            where: {
                                                company_uuid: company.uuid,
                                            },
                                        });
                                        yield Card_1.default.update({
                                            is_primary: 1,
                                        }, {
                                            where: {
                                                card_id: cardId,
                                                company_uuid: company.uuid,
                                            },
                                        });
                                    }
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                        company_uuid: company.uuid,
                                        plan_uuid: getPlan === null || getPlan === void 0 ? void 0 : getPlan.uuid,
                                        type: 'Plan Payment',
                                        mode: 'Credit Card',
                                        desc: `Plan purchased`,
                                        amount: (_182 = paymentIntent.metadata) === null || _182 === void 0 ? void 0 : _182.plan_original_price,
                                        total_amount: (_183 = paymentIntent.metadata) === null || _183 === void 0 ? void 0 : _183.totalAmount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_184 = paymentIntent.metadata) === null || _184 === void 0 ? void 0 : _184.licenses,
                                        purchase_detail: JSON.parse((_185 = paymentIntent.metadata) === null || _185 === void 0 ? void 0 : _185.plan_cost_obj),
                                        ip_address: (_186 = paymentIntent.metadata) === null || _186 === void 0 ? void 0 : _186.ip_address,
                                        user_agent: (_187 = paymentIntent.metadata) === null || _187 === void 0 ? void 0 : _187.user_agent,
                                        tax_calculation_id: (_188 = paymentIntent.metadata) === null || _188 === void 0 ? void 0 : _188.tax_calculation_id,
                                        tax_amount: (_189 = paymentIntent.metadata) === null || _189 === void 0 ? void 0 : _189.tax_amount,
                                        tax_percentage: (_190 = paymentIntent.metadata) === null || _190 === void 0 ? void 0 : _190.tax_percentage,
                                        tax_detail: JSON.parse((_191 = paymentIntent.metadata) === null || _191 === void 0 ? void 0 : _191.tax_detail),
                                        response_text: "Success",
                                    };
                                }
                                else if (((_192 = paymentIntent.metadata) === null || _192 === void 0 ? void 0 : _192.triggered_by) === 'add_fund') {
                                    notification_message = `$${amount} has been added to your wallet successfully.`;
                                    const updatedWalletAmount = Number((_193 = paymentIntent.metadata) === null || _193 === void 0 ? void 0 : _193.amount) || 0;
                                    const previousWalletAmount = updatedWalletAmount - Number(amount);
                                    const billingMode = 'Credit Card';
                                    /*MCM_WALLET_ATOMIC_V1 add the top-up to the balance as it is NOW; setting the
                                      balance computed at intent time erased anything spent since. */
                                    yield company.increment({ amount: Number(amount) || 0 });
                                    yield company.reload();
                                    yield this.resetLowBalanceEmailFlag(user === null || user === void 0 ? void 0 : user.uuid);
                                    try {
                                        const companyDomain = (company === null || company === void 0 ? void 0 : company.db_name)
                                            ? company.db_name.replace("mcm_", "").concat((_194 = process.env.DOMAIN_SUFFIX) !== null && _194 !== void 0 ? _194 : "").replace("@", ".")
                                            : "";
                                        const payload = {
                                            socketId: companyDomain,
                                            emitter: "wallet-updated",
                                            data: {
                                                amount: company === null || company === void 0 ? void 0 : company.amount
                                            }
                                        };
                                        void SocketApiService_1.SocketApiService.callSocketApi("user/wallet-updated", "POST", payload).catch((error) => {
                                            console.error("Failed to send wallet-updated socket event:", error === null || error === void 0 ? void 0 : error.message);
                                        });
                                    }
                                    catch (error) {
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
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_195 = paymentIntent.metadata) === null || _195 === void 0 ? void 0 : _195.ip_address,
                                        user_agent: (_196 = paymentIntent.metadata) === null || _196 === void 0 ? void 0 : _196.user_agent
                                    };
                                }
                                else if (((_197 = paymentIntent.metadata) === null || _197 === void 0 ? void 0 : _197.purpose) === 'auto_recharge') {
                                    // Optionally update company's wallet amount
                                    /*MCM_WALLET_ATOMIC_V1 atomic add, not read-then-write. */
                                    yield company.increment({ amount: Number(amount) || 0 });
                                    yield company.reload();
                                    const totalAmount = Number(company.amount);
                                    yield this.resetLowBalanceEmailFlag(user === null || user === void 0 ? void 0 : user.uuid);
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_198 = paymentIntent.metadata) === null || _198 === void 0 ? void 0 : _198.ip_address,
                                        user_agent: (_199 = paymentIntent.metadata) === null || _199 === void 0 ? void 0 : _199.user_agent
                                    };
                                }
                                else if (((_200 = paymentIntent.metadata) === null || _200 === void 0 ? void 0 : _200.purpose) === 'buy_extra_storage') {
                                    billingPayload = yield this.handleBuyExtraStorageWebhookSuccess({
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
                                }
                                else if (((_201 = paymentIntent.metadata) === null || _201 === void 0 ? void 0 : _201.purpose) === 'renew_extra_storage') {
                                    billingPayload = yield this.handleExtraStorageRenewWebhookSuccess({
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
                                }
                                else if (((_202 = paymentIntent.metadata) === null || _202 === void 0 ? void 0 : _202.triggered_by) === 'plan_renew') {
                                    const plan_expiration_date = _super.calculateExpirationDate.call(this, Number((_203 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) === null || _203 === void 0 ? void 0 : _203.plan_duration));
                                    const getUpcomingPlan = yield Plan_1.default.findOne({ where: { uuid: (_204 = paymentIntent.metadata) === null || _204 === void 0 ? void 0 : _204.plan_uuid } });
                                    yield Company_1.default.update(Object.assign(Object.assign({ plan_uuid: (_205 = paymentIntent.metadata) === null || _205 === void 0 ? void 0 : _205.plan_uuid, plan_duration: Number((_206 = paymentIntent.metadata) === null || _206 === void 0 ? void 0 : _206.plan_duration), plan_start_date: new Date().toISOString().split("T")[0], plan_expiration_date, plan_status: "ACTIVE", licenses: Number((_207 = paymentIntent.metadata) === null || _207 === void 0 ? void 0 : _207.licenses), is_trial: "N", stripe_token: customerId, call_duration: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.free_calls }, CommonHelper_1.default.getPlanAiFreeMinutes(getUpcomingPlan, Number((_208 = paymentIntent.metadata) === null || _208 === void 0 ? void 0 : _208.plan_duration))), { allow_country: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.call_countries, allow_sms_countries: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.sms_countries, allow_fax_countries: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.fax_countries, allow_did_countries: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.did_countries, credits: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.credits, plan_features: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.features, purchase_plan_detail: JSON.parse((_209 = paymentIntent.metadata) === null || _209 === void 0 ? void 0 : _209.plan_cost_obj), payment_status: 1 }), {
                                        where: { uuid: (_210 = paymentIntent.metadata) === null || _210 === void 0 ? void 0 : _210.company_uuid }
                                    });
                                    yield User_1.default.update({
                                        status: 'ACTIVE',
                                    }, {
                                        where: {
                                            company_uuid: (_211 = paymentIntent.metadata) === null || _211 === void 0 ? void 0 : _211.company_uuid
                                        }
                                    });
                                    yield RequestPlan_1.default.destroy({ where: { company_uuid: (_212 = paymentIntent.metadata) === null || _212 === void 0 ? void 0 : _212.company_uuid } });
                                    /*MCM_NUMBERS_ROUND3_V1*/
                                    /* The company's feature tree has just been replaced with the
                                       plan's own. What the company holds on top of it - its add-ons
                                       - is put back: the switch stored on each held row
                                       (helpers/planWiringStore: keepHeldSwitches). It never throws;
                                       a failure is one line in the log, and the payment goes on. */
                                    yield require("../../helpers/planWiringStore").keepHeldSwitches(paymentIntent.metadata && paymentIntent.metadata.company_uuid, "a plan renewal");
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user_uuid, //user?.uuid,
                                        company_uuid: (_213 = paymentIntent.metadata) === null || _213 === void 0 ? void 0 : _213.company_uuid,
                                        type: 'Plan Payment',
                                        mode: 'Credit Card',
                                        desc: `Plan renewal`,
                                        amount: (_214 = paymentIntent.metadata) === null || _214 === void 0 ? void 0 : _214.planActualAmount,
                                        total_amount: (_215 = paymentIntent.metadata) === null || _215 === void 0 ? void 0 : _215.totalAmount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_216 = paymentIntent.metadata) === null || _216 === void 0 ? void 0 : _216.licenses,
                                        purchase_detail: JSON.parse((_217 = paymentIntent.metadata) === null || _217 === void 0 ? void 0 : _217.plan_cost_obj),
                                        ip_address: (_218 = paymentIntent.metadata) === null || _218 === void 0 ? void 0 : _218.ip_address,
                                        user_agent: (_219 = paymentIntent.metadata) === null || _219 === void 0 ? void 0 : _219.user_agent,
                                        tax_calculation_id: (_220 = paymentIntent.metadata) === null || _220 === void 0 ? void 0 : _220.tax_calculation_id,
                                        tax_amount: (_221 = paymentIntent.metadata) === null || _221 === void 0 ? void 0 : _221.tax_amount,
                                        tax_percentage: (_222 = paymentIntent.metadata) === null || _222 === void 0 ? void 0 : _222.tax_percentage,
                                        tax_detail: JSON.parse((_223 = paymentIntent.metadata) === null || _223 === void 0 ? void 0 : _223.tax_detail)
                                    };
                                }
                                else if (((_224 = paymentIntent.metadata) === null || _224 === void 0 ? void 0 : _224.triggered_by) === 'plan_upgrade') {
                                    const plan_expiration_date = _super.calculateExpirationDate.call(this, Number((_225 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) === null || _225 === void 0 ? void 0 : _225.plan_duration));
                                    const getUpcomingPlan = yield Plan_1.default.findOne({ where: { uuid: (_226 = paymentIntent.metadata) === null || _226 === void 0 ? void 0 : _226.plan_uuid } });
                                    yield Company_1.default.update({
                                        plan_uuid: (_227 = paymentIntent.metadata) === null || _227 === void 0 ? void 0 : _227.plan_uuid,
                                        plan_duration: Number((_228 = paymentIntent.metadata) === null || _228 === void 0 ? void 0 : _228.plan_duration),
                                        plan_start_date: new Date().toISOString().split("T")[0],
                                        plan_expiration_date,
                                        plan_status: "ACTIVE",
                                        licenses: Number((_229 = paymentIntent.metadata) === null || _229 === void 0 ? void 0 : _229.licenses),
                                        is_trial: "N",
                                        stripe_token: customerId,
                                        call_duration: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.free_calls,
                                        allow_country: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.call_countries,
                                        allow_sms_countries: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.sms_countries,
                                        allow_fax_countries: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.fax_countries,
                                        allow_did_countries: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.did_countries,
                                        credits: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.credits,
                                        plan_features: getUpcomingPlan === null || getUpcomingPlan === void 0 ? void 0 : getUpcomingPlan.features,
                                        purchase_plan_detail: JSON.parse((_230 = paymentIntent.metadata) === null || _230 === void 0 ? void 0 : _230.plan_cost_obj),
                                        payment_status: 1,
                                    }, {
                                        where: { uuid: (_231 = paymentIntent.metadata) === null || _231 === void 0 ? void 0 : _231.company_uuid }
                                    });
                                    yield User_1.default.update({
                                        status: 'ACTIVE',
                                        custom_role_uuid: null
                                    }, {
                                        where: {
                                            company_uuid: (_232 = paymentIntent.metadata) === null || _232 === void 0 ? void 0 : _232.company_uuid
                                        }
                                    });
                                    /*MCM_NUMBERS_ROUND3_V1*/
                                    /* The company's feature tree has just been replaced with the
                                       plan's own. What the company holds on top of it - its add-ons
                                       - is put back: the switch stored on each held row
                                       (helpers/planWiringStore: keepHeldSwitches). It never throws;
                                       a failure is one line in the log, and the payment goes on. */
                                    yield require("../../helpers/planWiringStore").keepHeldSwitches(paymentIntent.metadata && paymentIntent.metadata.company_uuid, "a plan upgrade");
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: null,
                                        company_uuid: (_233 = paymentIntent.metadata) === null || _233 === void 0 ? void 0 : _233.company_uuid,
                                        type: 'Plan Payment',
                                        mode: 'Credit Card',
                                        desc: `Plan Upgrade`,
                                        amount: (_234 = paymentIntent.metadata) === null || _234 === void 0 ? void 0 : _234.actual_cost,
                                        total_amount: amount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        total_license: (_235 = paymentIntent.metadata) === null || _235 === void 0 ? void 0 : _235.licenses,
                                        purchase_detail: JSON.parse((_236 = paymentIntent.metadata) === null || _236 === void 0 ? void 0 : _236.plan_cost_obj),
                                        ip_address: (_237 = paymentIntent.metadata) === null || _237 === void 0 ? void 0 : _237.ip_address,
                                        user_agent: (_238 = paymentIntent.metadata) === null || _238 === void 0 ? void 0 : _238.user_agent,
                                        tax_calculation_id: (_239 = paymentIntent.metadata) === null || _239 === void 0 ? void 0 : _239.tax_calculation_id,
                                        tax_amount: (_240 = paymentIntent.metadata) === null || _240 === void 0 ? void 0 : _240.tax_amount,
                                        tax_percentage: (_241 = paymentIntent.metadata) === null || _241 === void 0 ? void 0 : _241.tax_percentage,
                                        tax_detail: JSON.parse((_242 = paymentIntent.metadata) === null || _242 === void 0 ? void 0 : _242.tax_detail)
                                    };
                                    // Removed revoked licenses
                                    yield CompanyLicense_1.default.destroy({
                                        where: {
                                            company_uuid: (_243 = paymentIntent.metadata) === null || _243 === void 0 ? void 0 : _243.company_uuid,
                                            is_license_revoked: 1
                                        }
                                    });
                                }
                                else if (((_244 = paymentIntent.metadata) === null || _244 === void 0 ? void 0 : _244.triggered_by) === 'add_member') {
                                    notification_message = null;
                                    const addMemberPurchaseDetail = this.parseJsonMetadata((_245 = paymentIntent.metadata) === null || _245 === void 0 ? void 0 : _245.plan_cost_obj, {});
                                    const addMemberLicenseUuids = (0, stripeHelper_1.parseMetadataList)((_246 = paymentIntent.metadata) !== null && _246 !== void 0 ? _246 : {}, "dispute_company_license_uuids");
                                    const normalizedAddMemberPurchaseDetail = addMemberPurchaseDetail &&
                                        typeof addMemberPurchaseDetail === "object" &&
                                        !Array.isArray(addMemberPurchaseDetail)
                                        ? Object.assign({}, addMemberPurchaseDetail) : { plan_cost_obj: addMemberPurchaseDetail };
                                    if (addMemberLicenseUuids.length > 0) {
                                        normalizedAddMemberPurchaseDetail.company_license_uuids = addMemberLicenseUuids;
                                    }
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                        company_uuid: (_247 = paymentIntent.metadata) === null || _247 === void 0 ? void 0 : _247.company_uuid,
                                        type: 'Add Member',
                                        mode: 'Credit Card',
                                        desc: `Added Member`,
                                        amount: (_248 = paymentIntent.metadata) === null || _248 === void 0 ? void 0 : _248.actual_amount,
                                        total_amount: amount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        ip_address: (_249 = paymentIntent.metadata) === null || _249 === void 0 ? void 0 : _249.ip_address,
                                        user_agent: (_250 = paymentIntent.metadata) === null || _250 === void 0 ? void 0 : _250.user_agent,
                                        total_license: (_251 = paymentIntent.metadata) === null || _251 === void 0 ? void 0 : _251.total_license,
                                        purchase_detail: normalizedAddMemberPurchaseDetail,
                                        tax_calculation_id: (_252 = paymentIntent.metadata) === null || _252 === void 0 ? void 0 : _252.tax_calculation_id,
                                        tax_amount: (_253 = paymentIntent.metadata) === null || _253 === void 0 ? void 0 : _253.tax_amount,
                                        tax_percentage: (_254 = paymentIntent.metadata) === null || _254 === void 0 ? void 0 : _254.tax_percentage,
                                        tax_detail: JSON.parse((_255 = paymentIntent.metadata) === null || _255 === void 0 ? void 0 : _255.tax_detail)
                                    };
                                }
                                else if (((_256 = paymentIntent.metadata) === null || _256 === void 0 ? void 0 : _256.triggered_by) === 'trial_plan_upgrade') {
                                    const plan_expiration_date = _super.calculateExpirationDate.call(this, Number((_257 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) === null || _257 === void 0 ? void 0 : _257.plan_duration));
                                    const getPlan = yield Plan_1.default.findOne({ where: { uuid: (_258 = paymentIntent.metadata) === null || _258 === void 0 ? void 0 : _258.plan_uuid } });
                                    yield Company_1.default.update({
                                        plan_uuid: (_259 = paymentIntent.metadata) === null || _259 === void 0 ? void 0 : _259.plan_uuid,
                                        plan_duration: Number((_260 = paymentIntent.metadata) === null || _260 === void 0 ? void 0 : _260.plan_duration),
                                        plan_start_date: new Date().toISOString().split("T")[0],
                                        plan_expiration_date,
                                        plan_status: "ACTIVE",
                                        licenses: Number((_261 = paymentIntent.metadata) === null || _261 === void 0 ? void 0 : _261.licenses),
                                        is_trial: "N",
                                        stripe_token: customerId,
                                        call_duration: getPlan === null || getPlan === void 0 ? void 0 : getPlan.free_calls,
                                        allow_country: getPlan === null || getPlan === void 0 ? void 0 : getPlan.call_countries,
                                        allow_sms_countries: getPlan === null || getPlan === void 0 ? void 0 : getPlan.sms_countries,
                                        allow_fax_countries: getPlan === null || getPlan === void 0 ? void 0 : getPlan.fax_countries,
                                        allow_did_countries: getPlan === null || getPlan === void 0 ? void 0 : getPlan.did_countries,
                                        credits: getPlan === null || getPlan === void 0 ? void 0 : getPlan.credits,
                                        plan_features: getPlan === null || getPlan === void 0 ? void 0 : getPlan.features,
                                        payment_status: 1,
                                        purchase_plan_detail: JSON.parse((_262 = paymentIntent.metadata) === null || _262 === void 0 ? void 0 : _262.plan_cost_obj),
                                    }, {
                                        where: { uuid: company === null || company === void 0 ? void 0 : company.uuid }
                                    });
                                    yield User_1.default.update({
                                        status: 'ACTIVE',
                                        custom_role_uuid: null
                                    }, {
                                        where: {
                                            uuid: user_uuid
                                        }
                                    });
                                    /*MCM_NUMBERS_ROUND3_V1*/
                                    /* The company's feature tree has just been replaced with the
                                       plan's own. What the company holds on top of it - its add-ons
                                       - is put back: the switch stored on each held row
                                       (helpers/planWiringStore: keepHeldSwitches). It never throws;
                                       a failure is one line in the log, and the payment goes on. */
                                    yield require("../../helpers/planWiringStore").keepHeldSwitches(company && company.uuid, "a trial's upgrade");
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        purchase_detail: JSON.parse((_263 = paymentIntent.metadata) === null || _263 === void 0 ? void 0 : _263.plan_cost_obj),
                                        ip_address: (_264 = paymentIntent.metadata) === null || _264 === void 0 ? void 0 : _264.ip_address,
                                        user_agent: (_265 = paymentIntent.metadata) === null || _265 === void 0 ? void 0 : _265.user_agent,
                                        tax_calculation_id: (_266 = paymentIntent.metadata) === null || _266 === void 0 ? void 0 : _266.tax_calculation_id,
                                        tax_amount: (_267 = paymentIntent.metadata) === null || _267 === void 0 ? void 0 : _267.tax_amount,
                                        tax_percentage: (_268 = paymentIntent.metadata) === null || _268 === void 0 ? void 0 : _268.tax_percentage,
                                        tax_detail: JSON.parse((_269 = paymentIntent.metadata) === null || _269 === void 0 ? void 0 : _269.tax_detail)
                                    };
                                }
                                else if (((_270 = paymentIntent.metadata) === null || _270 === void 0 ? void 0 : _270.triggered_by) === 'did_purchase') {
                                    let didObj = [];
                                    const disputeDidUuids = (0, stripeHelper_1.parseMetadataList)((_271 = paymentIntent.metadata) !== null && _271 !== void 0 ? _271 : {}, "dispute_did_uuids");
                                    // let findValue = await findDID(paymentIntent.metadata?.did_ids);
                                    const didPurchaseDetail = {
                                        // did_number: findValue?.number,
                                        cost: (_272 = paymentIntent.metadata) === null || _272 === void 0 ? void 0 : _272.cost,
                                        remaining_days: (_273 = paymentIntent.metadata) === null || _273 === void 0 ? void 0 : _273.remaining_days,
                                        original_price: (_274 = paymentIntent.metadata) === null || _274 === void 0 ? void 0 : _274.original_price,
                                    };
                                    if (((_275 = paymentIntent.metadata) === null || _275 === void 0 ? void 0 : _275.is_fax_enabled) === "true") {
                                        didPurchaseDetail.did_number = (_276 = paymentIntent.metadata) === null || _276 === void 0 ? void 0 : _276.did_ids;
                                        didPurchaseDetail.provider = (_277 = paymentIntent.metadata) === null || _277 === void 0 ? void 0 : _277.did_provider;
                                        didPurchaseDetail.package_uuid = (_278 = paymentIntent.metadata) === null || _278 === void 0 ? void 0 : _278.did_package_uuid;
                                        didPurchaseDetail.monthly_cost = (_279 = paymentIntent.metadata) === null || _279 === void 0 ? void 0 : _279.did_monthly_cost;
                                        didPurchaseDetail.setup_cost = (_280 = paymentIntent.metadata) === null || _280 === void 0 ? void 0 : _280.did_setup_cost;
                                        didPurchaseDetail.is_fax_enabled = true;
                                    }
                                    if (disputeDidUuids.length > 0) {
                                        didPurchaseDetail.did_uuids = disputeDidUuids;
                                    }
                                    didObj.push(didPurchaseDetail);
                                    // Billing payload  
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                        ip_address: (_281 = paymentIntent.metadata) === null || _281 === void 0 ? void 0 : _281.ip_address,
                                        user_agent: (_282 = paymentIntent.metadata) === null || _282 === void 0 ? void 0 : _282.user_agent,
                                        // purchase_detail: JSON.stringify(didObj)
                                    };
                                }
                                else if (((_283 = paymentIntent.metadata) === null || _283 === void 0 ? void 0 : _283.triggered_by) === 'buy_license') {
                                    const tx = yield database_1.sequelize.transaction();
                                    try {
                                        yield Company_1.default.findOne({
                                            where: { uuid: company.uuid },
                                            transaction: tx,
                                            lock: tx.LOCK.UPDATE,
                                        });
                                        const billingAlreadyProcessed = yield Billing_1.default.findOne({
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
                                            yield tx.rollback();
                                        }
                                        else {
                                            let licenses = Number((_284 = paymentIntent.metadata) === null || _284 === void 0 ? void 0 : _284.licenses) || 0;
                                            let createdLicenseUuids = [];
                                            if (licenses > 0) {
                                                const licenseRecords = Array.from({ length: licenses }).map(() => ({
                                                    company_uuid: company.uuid,
                                                }));
                                                const createdLicenseRecords = yield CompanyLicense_1.default.bulkCreate(licenseRecords, { transaction: tx });
                                                createdLicenseUuids = createdLicenseRecords
                                                    .map((license) => { var _a; return String((_a = license === null || license === void 0 ? void 0 : license.uuid) !== null && _a !== void 0 ? _a : "").trim(); })
                                                    .filter(Boolean);
                                                yield Company_1.default.update({ licenses: sequelize_1.Sequelize.literal(`licenses + ${licenses}`) }, { where: { uuid: company.uuid }, transaction: tx });
                                            }
                                            const buyLicensePurchaseDetail = this.parseJsonMetadata((_285 = paymentIntent.metadata) === null || _285 === void 0 ? void 0 : _285.plan_cost_obj, {});
                                            const normalizedBuyLicensePurchaseDetail = buyLicensePurchaseDetail &&
                                                typeof buyLicensePurchaseDetail === "object" &&
                                                !Array.isArray(buyLicensePurchaseDetail)
                                                ? Object.assign({}, buyLicensePurchaseDetail) : { plan_cost_obj: buyLicensePurchaseDetail };
                                            if (createdLicenseUuids.length > 0) {
                                                normalizedBuyLicensePurchaseDetail.license_uuids = createdLicenseUuids;
                                            }
                                            // Billing payload
                                            billingPayload = {
                                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                                company_uuid: company.uuid,
                                                type: 'License Purchase',
                                                mode: 'Credit Card',
                                                desc: `license purchase`,
                                                amount: (_286 = paymentIntent.metadata) === null || _286 === void 0 ? void 0 : _286.actual_cost,
                                                total_amount: amount,
                                                payment_method_id: paymentMethodId,
                                                paid_date: today,
                                                last_four_digit: last4,
                                                brand: brand,
                                                status: paymentStatus,
                                                total_license: licenses,
                                                purchase_detail: normalizedBuyLicensePurchaseDetail,
                                                ip_address: (_287 = paymentIntent.metadata) === null || _287 === void 0 ? void 0 : _287.ip_address,
                                                user_agent: (_288 = paymentIntent.metadata) === null || _288 === void 0 ? void 0 : _288.user_agent,
                                                tax_calculation_id: (_289 = paymentIntent.metadata) === null || _289 === void 0 ? void 0 : _289.tax_calculation_id,
                                                tax_amount: (_290 = paymentIntent.metadata) === null || _290 === void 0 ? void 0 : _290.tax_amount,
                                                tax_percentage: (_291 = paymentIntent.metadata) === null || _291 === void 0 ? void 0 : _291.tax_percentage,
                                                tax_detail: JSON.parse((_292 = paymentIntent.metadata) === null || _292 === void 0 ? void 0 : _292.tax_detail),
                                                charge_token: paymentIntent.id,
                                            };
                                            yield Billing_1.default.create(billingPayload, { transaction: tx });
                                            skipDefaultBillingCreate = true;
                                            yield tx.commit();
                                        }
                                    }
                                    catch (error) {
                                        yield tx.rollback().catch(() => null);
                                        throw error;
                                    }
                                }
                                else if (((_293 = paymentIntent.metadata) === null || _293 === void 0 ? void 0 : _293.triggered_by) === 'addon_renew') {
                                    /* Add-on renewal (helpers/AddonRenewal, from the plan renewal
                                       cron). One ledger row, and the entitlement switches put back -
                                       the plan renewal has just reset companies.plan_features. */
                                    const tx = yield database_1.sequelize.transaction();
                                    try {
                                        const lockedCompany = yield Company_1.default.findOne({ where: { uuid: company.uuid }, transaction: tx, lock: tx.LOCK.UPDATE });
                                        const billingAlreadyProcessed = yield Billing_1.default.findOne({
                                            where: { charge_token: paymentIntent.id, status: paymentStatus },
                                            transaction: tx,
                                            lock: tx.LOCK.UPDATE,
                                        });
                                        if (billingAlreadyProcessed) {
                                            notification_message = null;
                                            skipDefaultBillingCreate = true;
                                            yield tx.rollback();
                                        }
                                        else {
                                            const renewMeta = (_294 = paymentIntent.metadata) !== null && _294 !== void 0 ? _294 : {};
                                            let renewUuids = [];
                                            let renewLines = [];
                                            try {
                                                renewUuids = JSON.parse(renewMeta.addon_uuids || '[]');
                                            }
                                            catch (_319) {
                                                renewUuids = [];
                                            }
                                            try {
                                                renewLines = JSON.parse(renewMeta.addon_lines || '[]');
                                            }
                                            catch (_320) {
                                                renewLines = [];
                                            }
                                            if (renewUuids.length) {
                                                const heldRows = yield CompanyAddon_1.default.findAll({ where: { uuid: renewUuids }, transaction: tx });
                                                let tree = lockedCompany === null || lockedCompany === void 0 ? void 0 : lockedCompany.plan_features;
                                                let changed = false;
                                                for (const held of heldRows) {
                                                    const def = (0, AddonCatalogue_1.findAddon)(held.addon_id);
                                                    if (def === null || def === void 0 ? void 0 : def.entitlement_key) {
                                                        tree = (0, AddonCatalogue_1.setDeep)(tree, def.entitlement_key, true);
                                                        changed = true;
                                                    }
                                                }
                                                if (changed) {
                                                    yield Company_1.default.update({ plan_features: tree }, { where: { uuid: company.uuid }, transaction: tx });
                                                }
                                            }
                                            let renewTaxDetail = {};
                                            try {
                                                renewTaxDetail = JSON.parse(renewMeta.tax_detail || '{}');
                                            }
                                            catch (_321) {
                                                renewTaxDetail = {};
                                            }
                                            billingPayload = {
                                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                            yield Billing_1.default.create(billingPayload, { transaction: tx });
                                            skipDefaultBillingCreate = true;
                                            yield tx.commit();
                                        }
                                    }
                                    catch (error) {
                                        yield tx.rollback().catch(() => null);
                                        throw error;
                                    }
                                }
                                else if (((_295 = paymentIntent.metadata) === null || _295 === void 0 ? void 0 : _295.triggered_by) === 'buy_addon') {
                                    /* Add-on purchase (CompanyAddonController). Same shape as
                                       buy_license above: row-locked, idempotent on the intent id,
                                       the add-on recorded, the plan-features switch flipped where
                                       the add-on has one, one ledger row. */
                                    const tx = yield database_1.sequelize.transaction();
                                    try {
                                        const lockedCompany = yield Company_1.default.findOne({
                                            where: { uuid: company.uuid },
                                            transaction: tx,
                                            lock: tx.LOCK.UPDATE,
                                        });
                                        const billingAlreadyProcessed = yield Billing_1.default.findOne({
                                            where: { charge_token: paymentIntent.id, status: paymentStatus },
                                            transaction: tx,
                                            lock: tx.LOCK.UPDATE,
                                        });
                                        if (billingAlreadyProcessed) {
                                            notification_message = null;
                                            skipDefaultBillingCreate = true;
                                            yield tx.rollback();
                                        }
                                        else {
                                            const addonMeta = (_296 = paymentIntent.metadata) !== null && _296 !== void 0 ? _296 : {};
                                            /*MCM_NUMBERS_ROUND3_V1*/
                                            /* The add-on's own row, READ NOW, as the quote and the purchase
                                               read it. This looked it up in the copy of the catalogue that
                                               helpers/AddonCatalogue refreshes once a minute: an add-on the
                                               back office had created, or switched back on, inside that
                                               minute was quoted and charged from its row and then not found
                                               here - the ledger row was written and the add-on was not. For
                                               a payment that needed authentication this webhook is the only
                                               thing that records it. What is written is field for field
                                               what it was (faxLicence.recordFor is recordShape with the
                                               add-on handed in). */
                                            const addonDef = yield require("../../helpers/faxLicenceStore").addonDefNow(addonMeta.addon_id);
                                            const addonRow = require("../../helpers/faxLicence").recordFor(addonMeta, addonDef, company.uuid, user === null || user === void 0 ? void 0 : user.uuid, paymentIntent.id, today);
                                            let addonUuid = null;
                                            if (addonRow) {
                                                const createdAddon = yield CompanyAddon_1.default.create(addonRow, { transaction: tx });
                                                addonUuid = (_297 = createdAddon === null || createdAddon === void 0 ? void 0 : createdAddon.uuid) !== null && _297 !== void 0 ? _297 : null;
                                                const patchedFeatures = (0, AddonCatalogue_1.entitlementPatch)(lockedCompany === null || lockedCompany === void 0 ? void 0 : lockedCompany.plan_features, addonDef);
                                                if (patchedFeatures) {
                                                    yield Company_1.default.update({ plan_features: patchedFeatures }, { where: { uuid: company.uuid }, transaction: tx });
                                                }
                                            }
                                            let addonTaxDetail = {};
                                            try {
                                                addonTaxDetail = JSON.parse(addonMeta.tax_detail || '{}');
                                            }
                                            catch (_322) {
                                                addonTaxDetail = {};
                                            }
                                            billingPayload = {
                                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                                            yield Billing_1.default.create(billingPayload, { transaction: tx });
                                            skipDefaultBillingCreate = true;
                                            yield tx.commit();
                                        }
                                    }
                                    catch (error) {
                                        yield tx.rollback().catch(() => null);
                                        throw error;
                                    }
                                }
                                else if (((_298 = paymentIntent.metadata) === null || _298 === void 0 ? void 0 : _298.triggered_by) === 'did_renew') {
                                    const did_renewal_date = _super.calculateExpirationDate.call(this, Number((_299 = paymentIntent === null || paymentIntent === void 0 ? void 0 : paymentIntent.metadata) === null || _299 === void 0 ? void 0 : _299.did_duration));
                                    // const getUpcomingPlan = await Plan.findOne({ where: { uuid: paymentIntent.metadata?.plan_uuid } });
                                    yield DIDNumber_1.default.update({
                                        renewal_date: did_renewal_date
                                    }, { where: { uuid: (_300 = paymentIntent.metadata) === null || _300 === void 0 ? void 0 : _300.did_uuid } });
                                    // Billing payload
                                    billingPayload = {
                                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                        user_uuid: user_uuid, //user?.uuid,
                                        did_uuid: (_301 = paymentIntent.metadata) === null || _301 === void 0 ? void 0 : _301.did_uuid,
                                        company_uuid: (_302 = paymentIntent.metadata) === null || _302 === void 0 ? void 0 : _302.company_uuid,
                                        type: 'DID Renew',
                                        mode: 'Credit Card',
                                        desc: `DID renewal`,
                                        amount: (_303 = paymentIntent.metadata) === null || _303 === void 0 ? void 0 : _303.planActualAmount,
                                        total_amount: (_304 = paymentIntent.metadata) === null || _304 === void 0 ? void 0 : _304.totalAmount,
                                        payment_method_id: paymentMethodId,
                                        paid_date: today,
                                        last_four_digit: last4,
                                        brand: brand,
                                        status: paymentStatus,
                                        // total_license: paymentIntent.metadata?.licenses,
                                        // purchase_detail: JSON.parse(paymentIntent.metadata?.plan_cost_obj),
                                        ip_address: (_305 = paymentIntent.metadata) === null || _305 === void 0 ? void 0 : _305.ip_address,
                                        user_agent: (_306 = paymentIntent.metadata) === null || _306 === void 0 ? void 0 : _306.user_agent
                                    };
                                }
                                if (!skipDefaultBillingCreate) {
                                    billingPayload.charge_token = paymentIntent.id;
                                    const createdBilling = yield Billing_1.default.create(billingPayload);
                                    if (((_307 = paymentIntent.metadata) === null || _307 === void 0 ? void 0 : _307.triggered_by) === "add_fund" ||
                                        ((_308 = paymentIntent.metadata) === null || _308 === void 0 ? void 0 : _308.purpose) === "auto_recharge") {
                                        void this.ingestPaymentSuccessVelocityAlert({
                                            paymentIntent,
                                            user,
                                            company,
                                            amount,
                                            billing: createdBilling,
                                        });
                                    }
                                    if (((_309 = addFundNotificationContext === null || addFundNotificationContext === void 0 ? void 0 : addFundNotificationContext.user) === null || _309 === void 0 ? void 0 : _309.email) && (createdBilling === null || createdBilling === void 0 ? void 0 : createdBilling.bill_no)) {
                                        try {
                                            yield CommonHelper_1.default.sendAddFundNotification(addFundNotificationContext.user, {
                                                charge_amount: addFundNotificationContext.charge_amount,
                                                mode: addFundNotificationContext.mode,
                                                reference_id: createdBilling.bill_no,
                                            }, addFundNotificationContext.totalAmount, addFundNotificationContext.previousAmount);
                                        }
                                        catch (error) {
                                            console.error("🚀 ~ PaymentController ~ paymentStatusWebhook ~ sendAddFundNotification:", error);
                                        }
                                    }
                                }
                            }
                            break;
                        }
                        case 'charge.refunded': {
                            const charge = event.data.object;
                            const amountRefunded = charge.amount_refunded / 100;
                            const paymentMethodId = charge.payment_method;
                            const customerId = charge.customer;
                            const description = `Refunded ${amountRefunded}`;
                            const paymentMethodDetail = yield stripe.paymentMethods.retrieve(paymentMethodId);
                            const last4 = paymentMethodDetail.card.last4;
                            const brand = paymentMethodDetail.card.brand;
                            const company = /*MCM_STRIPE_MODES_V2*/ yield require("../../helpers/stripeModeStore").findCompanyByCustomer(Company_1.default, customerId);
                            const user = yield User_1.default.findOne({ where: { company_uuid: company.uuid } });
                            yield Billing_1.default.create({
                                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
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
                            const dispute = event.data.object;
                            const disputePaymentIntentId = this.extractStripeReferenceId(dispute === null || dispute === void 0 ? void 0 : dispute.payment_intent);
                            const paymentContext = yield this.resolveStripePaymentContext(disputePaymentIntentId);
                            const resolvedCompany = (_310 = company !== null && company !== void 0 ? company : paymentContext.company) !== null && _310 !== void 0 ? _310 : null;
                            const resolvedUser = (_311 = user !== null && user !== void 0 ? user : paymentContext.user) !== null && _311 !== void 0 ? _311 : null;
                            const resolvedBilling = (_312 = paymentContext.billing) !== null && _312 !== void 0 ? _312 : null;
                            const disputeUpdateResult = yield this.upsertStripeDisputeRecord({
                                event,
                                dispute,
                                company: resolvedCompany,
                                user: resolvedUser,
                                billing: resolvedBilling,
                            });
                            yield this.suspendCompanyForLostPlanPaymentDispute({
                                dispute,
                                company: resolvedCompany,
                                billing: resolvedBilling,
                                transitionedToLost: disputeUpdateResult.transitionedToLost,
                            });
                            yield this.releaseDidServiceForLostDispute({
                                dispute,
                                company: resolvedCompany,
                                billing: resolvedBilling,
                                transitionedToLost: disputeUpdateResult.transitionedToLost,
                            });
                            yield this.reverseWalletForLostFundDispute({
                                dispute,
                                company: resolvedCompany,
                                billing: resolvedBilling,
                                transitionedToLost: disputeUpdateResult.transitionedToLost,
                            });
                            yield this.reverseStorageForLostDispute({
                                dispute,
                                company: resolvedCompany,
                                billing: resolvedBilling,
                                transitionedToLost: disputeUpdateResult.transitionedToLost,
                            });
                            yield this.reverseLicensePurchaseForLostDispute({
                                dispute,
                                company: resolvedCompany,
                                billing: resolvedBilling,
                                transitionedToLost: disputeUpdateResult.transitionedToLost,
                            });
                            yield this.reverseAddMemberForLostDispute({
                                dispute,
                                company: resolvedCompany,
                                billing: resolvedBilling,
                                transitionedToLost: disputeUpdateResult.transitionedToLost,
                            });
                            company = resolvedCompany !== null && resolvedCompany !== void 0 ? resolvedCompany : company;
                            user = resolvedUser !== null && resolvedUser !== void 0 ? resolvedUser : user;
                            notification_message = null;
                            break;
                        }
                        default:
                    }
                    if (notification_message && (company === null || company === void 0 ? void 0 : company.db_name)) {
                        const domain = company.db_name.replace("mcm_", "").concat((_313 = process.env.DOMAIN_SUFFIX) !== null && _313 !== void 0 ? _313 : "").replace("@", ".");
                        let notificationPayloadData = {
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
                                    extension: user === null || user === void 0 ? void 0 : user.extension,
                                    type: 'payment_event_socket',
                                    from: 'INTERNAL',
                                    didNumber: ((_314 = user === null || user === void 0 ? void 0 : user.caller_id) !== null && _314 !== void 0 ? _314 : user === null || user === void 0 ? void 0 : user.phone),
                                    time: new Date(),
                                    description: notification_message
                                }
                            },
                            sms_notification: {
                                data: {
                                    body: notification_message
                                }
                            }
                        };
                        try {
                            yield SmsController_1.SmsController.sendNotification(notificationPayloadData, user === null || user === void 0 ? void 0 : user.email, null, request, (_316 = (_315 = company === null || company === void 0 ? void 0 : company.uuid) !== null && _315 !== void 0 ? _315 : user === null || user === void 0 ? void 0 : user.company_uuid) !== null && _316 !== void 0 ? _316 : null);
                        }
                        catch (notificationError) {
                            console.error("PaymentController ~ paymentStatusWebhook ~ sendNotification:", notificationError === null || notificationError === void 0 ? void 0 : notificationError.message);
                        }
                    }
                }
                else {
                }
                return res.status(200).send({ received: true });
            }
            catch (error) {
                console.error('Payment processing error-F:', error.message);
                return res.status(500).send(`Payment processing error-F: ${error.message}`);
            }
        });
    }
    static initialPlanPaymentProcessing(data_1, amount_1, req_1) {
        return __awaiter(this, arguments, void 0, function* (data, amount, req, taxResponse = null) {
            var _a;
            let responsePayload = { success: false, message: null };
            try {
                const getCompanyDetail = yield Company_1.default.findOne({ where: { uuid: data === null || data === void 0 ? void 0 : data.company_uuid } });
                let planInfo = yield Plan_1.default.findOne({ where: { uuid: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_uuid } });
                let customer_id;
                if (getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token) {
                    customer_id = getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token;
                }
                else {
                    let stripeUser = yield (0, stripeHelper_1.createCustomer)(data === null || data === void 0 ? void 0 : data.email, `${data === null || data === void 0 ? void 0 : data.first_name} ${data === null || data === void 0 ? void 0 : data.last_name}`, {}, data === null || data === void 0 ? void 0 : data.company_uuid);
                    if (!stripeUser.success) {
                        responsePayload.message = "Unable to create customer";
                    }
                    let customer = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.data;
                    customer_id = customer === null || customer === void 0 ? void 0 : customer.id;
                    yield Company_1.default.update({ stripe_token: customer_id }, { where: { uuid: data === null || data === void 0 ? void 0 : data.company_uuid } });
                }
                let userCard = yield (0, stripeHelper_1.saveCard)(customer_id, (_a = data === null || data === void 0 ? void 0 : data.payment) === null || _a === void 0 ? void 0 : _a.payment_method_id, true, data === null || data === void 0 ? void 0 : data.company_uuid);
                if (!userCard.success) {
                    responsePayload.message = "Unable to attach payment method";
                }
                let savedCard = userCard === null || userCard === void 0 ? void 0 : userCard.data;
                let purchased_plan = typeof (getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail) === 'string'
                    ? JSON.parse(getCompanyDetail.purchase_plan_detail)
                    : getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail;
                let paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(amount * 100, "usd", customer_id, savedCard.id, {
                    purpose: 'plan_purchase',
                    user_id: data === null || data === void 0 ? void 0 : data.uuid,
                    company_id: data === null || data === void 0 ? void 0 : data.company_uuid,
                    licenses: data === null || data === void 0 ? void 0 : data.licenses,
                    triggered_by: 'signup',
                    plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                    plan_duration: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_duration,
                    plan_cost_obj: JSON.stringify(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.purchase_plan_detail),
                    plan_original_price: purchased_plan === null || purchased_plan === void 0 ? void 0 : purchased_plan.original_price,
                    totalAmount: amount,
                    tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                    tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                    tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                    tax_detail: JSON.stringify(taxResponse),
                    ip_address: yield CommonHelper_1.default.getClientIp(req),
                    user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown',
                    notification_message: `Hi ${data === null || data === void 0 ? void 0 : data.first_name}, welcome to UCAAS! Your signup was successful.`
                }, data === null || data === void 0 ? void 0 : data.company_uuid);
                if (!paymentRequest.success) {
                    responsePayload.message = ((paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) || "Unable to attach payment intent");
                }
                let paymentResponse = paymentRequest.data;
                if (paymentResponse.status === "succeeded" || paymentResponse.status === 'requires_action') {
                    responsePayload.success = true;
                    responsePayload.message = "Payment Intent created successfully";
                    responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false;
                    responsePayload.payment_intent = paymentResponse.client_secret;
                }
                return responsePayload;
            }
            catch (error) {
                console.error('Payment processing error-G:', error.message);
                responsePayload.message = `Payment processing error-G: ${error.message}`;
                return responsePayload;
            }
        });
    }
    initialPlanPayment(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                let { payment, uuid, email, first_name, last_name, company_uuid, licenses, is_trial, tax_calculation_id } = req.body;
                let paymentObj = { payment, uuid, email, first_name, last_name, company_uuid, licenses };
                const getCompanyDetail = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
                const getUserDetail = yield User_1.default.findOne({ where: { uuid: uuid } });
                let planInfo = yield Plan_1.default.findOne({ where: { uuid: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_uuid } });
                const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company_uuid);
                const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                if (is_trial == 'Y') {
                    let customer_id;
                    if (getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token) {
                        customer_id = getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.stripe_token;
                    }
                    else {
                        let stripeUser = yield (0, stripeHelper_1.createCustomer)(email, `${first_name} ${last_name}`, {}, company_uuid);
                        if (!stripeUser.success) {
                            return _super.sendError.call(this, res, (_a = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.message) !== null && _a !== void 0 ? _a : "Unable to create Stripe customer. Please try again later.");
                        }
                        let customer = stripeUser === null || stripeUser === void 0 ? void 0 : stripeUser.data;
                        customer_id = customer === null || customer === void 0 ? void 0 : customer.id;
                    }
                    let userCard = yield (0, stripeHelper_1.saveCard)(customer_id, payment.payment_method_id, true, company_uuid);
                    if (!userCard.success) {
                        return _super.sendError.call(this, res, (_b = userCard === null || userCard === void 0 ? void 0 : userCard.message) !== null && _b !== void 0 ? _b : "Unable to save card");
                    }
                    // Get the payment method details
                    let cardDetail = yield stripe.paymentMethods.retrieve(payment.payment_method_id);
                    const cardId = yield CommonHelper_1.default.encrypt(cardDetail.id);
                    const expMonth = yield CommonHelper_1.default.encrypt((_c = cardDetail.card) === null || _c === void 0 ? void 0 : _c.exp_month);
                    const expYear = yield CommonHelper_1.default.encrypt((_d = cardDetail.card) === null || _d === void 0 ? void 0 : _d.exp_year);
                    let card = yield Card_1.default.findOne({ where: { card_id: cardId } });
                    if (!card) {
                        card = yield Card_1.default.create({
                            card_id: cardId,
                            user_uuid: getUserDetail === null || getUserDetail === void 0 ? void 0 : getUserDetail.uuid,
                            company_uuid: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.uuid,
                            last4: (_e = cardDetail.card) === null || _e === void 0 ? void 0 : _e.last4,
                            exp_month: expMonth,
                            exp_year: expYear,
                            brand: (_f = cardDetail.card) === null || _f === void 0 ? void 0 : _f.brand,
                            is_primary: 1,
                            payment_method_id: payment.payment_method_id
                        });
                    }
                    yield Company_1.default.update({ payment_verified: true, stripe_token: customer_id }, { where: { uuid: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.uuid } });
                    yield Billing_1.default.create({
                        bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                        user_uuid: getUserDetail === null || getUserDetail === void 0 ? void 0 : getUserDetail.uuid,
                        company_uuid: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.uuid,
                        plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                        type: 'Trial Plan',
                        mode: 'Credit Card',
                        desc: 'Trial plan purchased',
                        amount: 0.00,
                        total_amount: 0.00,
                        payment_method_id: payment.payment_method_id,
                        paid_date: new Date((0, moment_1.default)().format("YYYY-MM-DD")),
                        last_four_digit: (_g = cardDetail.card) === null || _g === void 0 ? void 0 : _g.last4,
                        brand: (_h = cardDetail.card) === null || _h === void 0 ? void 0 : _h.brand,
                        status: 'Completed',
                        total_license: 1,
                        purchase_detail: {
                            plan_uuid: planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid,
                            plan_name: planInfo === null || planInfo === void 0 ? void 0 : planInfo.plan_name
                        },
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown'
                    });
                    return _super.sendSuccess.call(this, res, "Card added successfully");
                }
                else {
                    let plan_start_date = (0, utils_1.formatDate)();
                    // Calculate prorated cost
                    const plan_cost_obj = yield CommonHelper_1.default.planPricing(planInfo === null || planInfo === void 0 ? void 0 : planInfo.uuid, licenses, getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_duration, 'SIGNUP');
                    let actual_cost = yield CommonHelper_1.default.getPlanCost(plan_cost_obj);
                    // Calculate and add tax
                    tax_calculation_id = String(tax_calculation_id);
                    let { total_cost, taxResponse } = yield CommonHelper_1.default.getCalculatedTaxDetail(tax_calculation_id, actual_cost, licenses, company_uuid);
                    let paymentProcessResponse = yield PaymentController.initialPlanPaymentProcessing(paymentObj, total_cost, req, taxResponse);
                    if (paymentProcessResponse.success) {
                        return _super.sendSuccess.call(this, res, "Payment succeeded", { requires_action: paymentProcessResponse === null || paymentProcessResponse === void 0 ? void 0 : paymentProcessResponse.requires_action, payment_intent: paymentProcessResponse === null || paymentProcessResponse === void 0 ? void 0 : paymentProcessResponse.payment_intent });
                    }
                    else {
                        return _super.sendError.call(this, res, paymentProcessResponse.message);
                    }
                }
            }
            catch (error) {
                console.error('Payment processing error-H:', error.message);
                return _super.sendError.call(this, res, error.message || "Payment processing error-H");
            }
        });
    }
    renewPlanPayment(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { uuid: user_uuid, email, token: currentToken, access_scope, company_uuid: authCompanyUuid } = req.auth;
            const { type, card_id, currency, payment_method_id, company_uuid, plan_uuid } = req.body;
            if (!card_id && !payment_method_id)
                return _super.sendError.call(this, res, "Either Payment Method Id or Card Id is required.");
            if (authCompanyUuid !== company_uuid)
                return _super.sendError.call(this, res, "You are not authorized to renew this company plan.");
            const plan = yield Plan_1.default.findOne({ where: { uuid: plan_uuid } });
            if (!plan)
                return _super.sendError.call(this, res, "Invalid Plan");
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid, plan_uuid: plan_uuid } });
            if (!company)
                return _super.sendError.call(this, res, "The company is invalid or the selected plan is not available.");
            let payment_method;
            let customer_id;
            if (type == 'saved-card') {
                /*MCM_NUMBERS_ROUND3_V1*/ /* a saved card is the caller's company's, or it is not there */ const cardDetail = yield Card_1.default.findOne({ where: { uuid: require("../../helpers/exposureStore").plainId(card_id), company_uuid: require("../../helpers/exposureStore").callerCompany(req) } });
                if (!cardDetail) {
                    return _super.sendError.call(this, res, "Invalid card!");
                }
                payment_method = cardDetail.payment_method_id;
            }
            else {
                payment_method = payment_method_id;
            }
            const invokeLicensesRequestCount = yield CompanyLicense_1.default.count({ where: { company_uuid: company_uuid, is_license_revoked: 1 } });
            if (invokeLicensesRequestCount > 0) {
                const [affectedRows] = yield Company_1.default.update({ licenses: sequelize_1.Sequelize.literal(`licenses - ${invokeLicensesRequestCount}`) }, { where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
                if (affectedRows > 0) {
                    yield database_1.sequelize.transaction((t) => __awaiter(this, void 0, void 0, function* () {
                        var _a;
                        //Check only user license and only delete user license
                        // Start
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
                            // const deletedCount = await User.destroy(
                            //     {
                            //         where: {
                            //             uuid: { [Op.in]: userUuids }
                            //         },
                            //         transaction: t
                            //     }
                            // );
                            const [updatedUsers] = yield User_1.default.update({ status: 'INACTIVE', deleted_at: new Date() }, {
                                where: {
                                    uuid: { [sequelize_1.Op.in]: userUuids },
                                },
                                transaction: t,
                            });
                            if (updatedUsers > 0) {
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
                        //END 
                        //Check only license and only delete license
                        // Start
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
                            const lincesUuIds = revokedOnlyLicenses[0].uuids.split(',')
                                .filter((u) => u && u.trim() !== '');
                            yield CompanyLicense_1.default.destroy({
                                where: {
                                    company_uuid: company_uuid,
                                    uuid: { [sequelize_1.Op.in]: lincesUuIds },
                                    is_license_revoked: 1
                                },
                                force: true,
                                transaction: t
                            });
                        }
                        //END
                    }));
                }
            }
            let cost;
            const getLatestCompanyDetail = yield Company_1.default.findOne({ where: { uuid: company === null || company === void 0 ? void 0 : company.uuid } });
            let licenses = getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.licenses;
            let plan_duration = getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.plan_duration;
            if ((getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.is_trial) === 'Y') {
                cost = typeof (getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.purchase_plan_detail) === 'string'
                    ? JSON.parse(getLatestCompanyDetail.purchase_plan_detail)
                    : getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.purchase_plan_detail;
            }
            else {
                cost = yield CommonHelper_1.default.planPricing(plan_uuid, licenses, getLatestCompanyDetail === null || getLatestCompanyDetail === void 0 ? void 0 : getLatestCompanyDetail.plan_duration);
            }
            let taxResponse = yield CommonHelper_1.default.calculatePlanTax(plan_uuid, getLatestCompanyDetail.uuid, licenses, getLatestCompanyDetail.plan_duration, getLatestCompanyDetail.address, getLatestCompanyDetail.country, getLatestCompanyDetail.city, getLatestCompanyDetail.state, getLatestCompanyDetail.postal_code, cost, 'RENEWAL');
            let total_cost = taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.total_cost;
            const totalPlanChargeAmount = Number((total_cost).toFixed(2));
            const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company === null || company === void 0 ? void 0 : company.uuid);
            const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
            let customerIsNew = false;
            try {
                // Step 1: Use existing customer or create a new one
                let customerId = company.stripe_token;
                if (!customerId) {
                    const customer = yield stripe.customers.create({ email: email });
                    customerId = customer.id;
                    yield company.update({ stripe_token: customerId });
                    customerIsNew = true;
                }
                // Step 2: Retrieve payment method
                let paymentMethod = yield stripe.paymentMethods.retrieve(payment_method);
                // Step 3: Check and attach if needed
                const isAlreadyAttached = paymentMethod.customer !== null;
                if (isAlreadyAttached) {
                    if (paymentMethod.customer !== customerId) {
                        return _super.sendError.call(this, res, "This payment method is already attached to a different customer.");
                    }
                    // already attached to correct customer, proceed
                }
                else {
                    // Not attached, attach to this customer
                    paymentMethod = yield stripe.paymentMethods.attach(payment_method, {
                        customer: customerId,
                    });
                }
                // Step 4: Set default payment method for customer
                if (customerIsNew) {
                    yield stripe.customers.update(customerId, {
                        invoice_settings: {
                            default_payment_method: paymentMethod.id,
                        },
                    });
                }
                // Step 5: Create PaymentIntent
                const paymentIntent = yield stripe.paymentIntents.create({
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
                        company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
                        plan_duration: plan_duration,
                        licenses: licenses,
                        plan_cost_obj: JSON.stringify(cost),
                        planActualAmount: cost === null || cost === void 0 ? void 0 : cost.original_price,
                        totalAmount: totalPlanChargeAmount,
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown',
                        tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                        tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                        tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                        tax_detail: JSON.stringify(taxResponse),
                        notification_message: `Your plan has been successfully renewed and is now active.`
                    },
                });
                // Step 6: Handle PaymentIntent status
                if (paymentIntent.status === "succeeded") {
                    if (access_scope === "PLAN_RENEW") {
                        const fullAccessToken = (0, authHelper_1.generateToken)({ uuid: user_uuid });
                        const encryptedCurrentToken = yield CommonHelper_1.default.encrypt(currentToken);
                        const encryptedFullAccessToken = yield CommonHelper_1.default.encrypt(fullAccessToken);
                        const [updatedRows] = yield DeviceSecurityModel_1.default.update({ token: encryptedFullAccessToken }, {
                            where: {
                                token: {
                                    [sequelize_1.Op.in]: [encryptedCurrentToken, currentToken],
                                },
                            },
                        });
                        if (!updatedRows) {
                            return _super.sendError.call(this, res, "Unable to upgrade session token. Please login again.");
                        }
                        return _super.sendSuccess.call(this, res, "Payment successful", {
                            token_upgraded: true,
                            token: fullAccessToken,
                        });
                    }
                    return _super.sendSuccess.call(this, res, "Payment successful");
                }
                else if (paymentIntent.status === "requires_action" ||
                    paymentIntent.status === "requires_payment_method") {
                    // Handle 3D Secure required
                    return _super.sendSuccess.call(this, res, "Payment requires additional action", { client_secret: paymentIntent.client_secret, status: paymentIntent.status });
                }
                else {
                    this.ingestPaymentFailureAlert({
                        paymentIntent,
                        user: { uuid: user_uuid },
                        company,
                        amount: totalPlanChargeAmount,
                        paymentMethodId: payment_method,
                        message: ((_a = paymentIntent.last_payment_error) === null || _a === void 0 ? void 0 : _a.message) || "Payment failed",
                        paymentType: "plan_renew",
                    });
                    return _super.sendError.call(this, res, ((_b = paymentIntent.last_payment_error) === null || _b === void 0 ? void 0 : _b.message) || "Payment failed");
                }
            }
            catch (error) {
                this.ingestPaymentFailureAlert({
                    user: { uuid: user_uuid },
                    company,
                    amount: totalPlanChargeAmount,
                    paymentMethodId: payment_method,
                    message: error.message || "Payment processing error-B",
                    paymentType: "plan_renew",
                });
                return _super.sendError.call(this, res, error.message || "Payment processing error-B");
            }
        });
    }
}
exports.default = PaymentController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
/*MCM_STRIPE_MODES_CUT 10525fd4a43f*/
