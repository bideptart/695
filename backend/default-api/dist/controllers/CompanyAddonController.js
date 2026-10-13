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
const stripe_1 = __importDefault(require("stripe"));
const responseHelper_1 = require("../helpers/responseHelper");
const BaseController_1 = __importDefault(require("./BaseController"));
const Company_1 = __importDefault(require("../models/Company"));
const Card_1 = __importDefault(require("../models/Card"));
const CompanyAddon_1 = __importDefault(require("../models/CompanyAddon"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const stripeHelper_1 = require("../helpers/stripeHelper");
const AddonCatalogue_1 = require("../helpers/AddonCatalogue");
/*MCM_FAX_LICENCE_V1*/
const faxLicenceStore = require("../helpers/faxLicenceStore");
const periodOf = (company) => __awaiter(void 0, void 0, void 0, function* () {
    const { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(company === null || company === void 0 ? void 0 : company.plan_expiration_date, Number((company === null || company === void 0 ? void 0 : company.plan_duration) || 1));
    return { remainingDays, planDays };
});
/* Ask Stripe Tax what tax applies to this untaxed total at the company's
   billing address - the same call CommonHelper.calculatePlanTax makes for a
   seat, with its own line reference so the two are told apart in Stripe. */
const taxCalculationFor = (company, subTotal) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company.uuid, null);
    const key = String((_a = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _a !== void 0 ? _a : "").trim();
    if (!key)
        throw new Error("Stripe is not configured for this company.");
    const stripe = new stripe_1.default(key);
    const calc = yield stripe.tax.calculations.create({
        currency: "usd",
        customer_details: {
            address: {
                line1: company.address,
                city: company.city,
                state: company.state,
                postal_code: company.postal_code,
                country: company.country,
            },
            address_source: "billing",
        },
        line_items: [{ amount: Math.round(Number(subTotal) * 100), reference: "addon_purchase" }],
    });
    const net = (calc.amount_total - calc.tax_amount_exclusive) / 100;
    return {
        tax_calculation_id: calc.id,
        sub_total: Number(net.toFixed(2)),
        tax_amount: Number((calc.tax_amount_exclusive / 100).toFixed(2)),
        tax_percentage: net > 0 ? Number(((calc.tax_amount_exclusive / 100 / net) * 100).toFixed(2)) : 0,
        total_amount: Number((calc.amount_total / 100).toFixed(2)),
        currency: calc.currency,
        tax_location: {
            country: company.country || "",
            state: company.state || "",
            postal_code: company.postal_code || "",
            city: company.city || "",
            line1: company.address || "",
        },
    };
});
const refusal = (company, remainingDays) => {
    if (!company)
        return "Invalid company uuid!";
    if (String(company.is_trial || "").toUpperCase() === "Y")
        return "Add-ons can be bought once the trial has been upgraded to a paid plan.";
    if (!(remainingDays > 0))
        return "Your plan period has ended. Renew the plan first, then add to it.";
    return null;
};
class CompanyAddonController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    catalogue(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            /*MCM_FAX_LICENCE_V1*/
            /* Each add-on as THIS company would be sold it: the price after
               its plan's override, "Not available on your plan." where the
               plan does not sell it, price 0 and `included` where the plan
               includes it - so a card says what the quote will charge. Every
               field that was here is still here; `included` is new. If the
               overrides cannot be read the list as it was is answered, and
               one line says so: the quote is still what decides a price. */
            let addons;
            try {
                addons = yield faxLicenceStore.catalogueForCompany(req.auth && req.auth.company_uuid);
            }
            catch (catalogueError) {
                console.error("ADDON_CATALOGUE_PLAN_UNREAD the add-on list was answered without the plan's overrides:", (catalogueError && catalogueError.message) || catalogueError);
                addons = AddonCatalogue_1.ADDON_CATALOGUE.map((addon) => Object.assign({}, addon, { included: false }));
            }
            return (0, responseHelper_1.sendSuccess)(res, "Success", { addons });
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const rows = yield CompanyAddon_1.default.findAll({ where: { company_uuid }, order: [["created_at", "DESC"]] });
            const held = {};
            for (const r of rows) {
                if (r.status !== "ACTIVE" && r.status !== "CANCELLED")
                    continue;
                held[r.addon_id] = (held[r.addon_id] || 0) + Number(r.qty || 0);
            }
            return (0, responseHelper_1.sendSuccess)(res, "Success", { addons: rows, held });
        });
    }
    /* What it would cost today: prorated to the end of the paid period, tax
       from Stripe on the billing address. When Stripe Tax cannot price it (no
       billing address yet, key missing) the quote says so and carries no tax
       id; buy then charges the untaxed figure, exactly as the seat purchase
       does without a tax id. */
    quote(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const { addon_id, qty } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
            if (!company)
                return (0, responseHelper_1.sendError)(res, "Invalid company uuid!");
            const { remainingDays, planDays } = yield periodOf(company);
            const why = refusal(company, remainingDays);
            if (why)
                return (0, responseHelper_1.sendError)(res, why);
            /*MCM_FAX_LICENCE_V1*/
            /* The add-on as this company's PLAN sees it, read now from
               addon_catalogue and addon_plan_overrides: not sold on the plan,
               sold at the plan's own price, or included in it. The price of
               the rest of the period is worked out so that it agrees with what
               a renewal charges (helpers/faxLicence: prorate), and for fax the
               licences held may not pass the most a company may hold. */
            const priced = yield faxLicenceStore.quoteForCompany(company, addon_id, qty, { planDays, remainingDays });
            if (!priced.ok)
                return (0, responseHelper_1.sendError)(res, priced.error);
            const addon = priced.addon;
            const q = priced.quote;
            /* Included in the plan: nothing is due, so there is no tax to ask
               about. */
            if (q.free) {
                return (0, responseHelper_1.sendSuccess)(res, "Success", Object.assign(Object.assign({}, q), { tax_calculation_id: null, tax_amount: 0, tax_percentage: 0, total_amount: 0, tax_note: null, period_end: company.plan_expiration_date }));
            }
            let tax = { tax_calculation_id: null, sub_total: q.sub_total, tax_amount: 0, tax_percentage: 0, total_amount: q.sub_total, tax_note: null };
            try {
                tax = Object.assign({ tax_note: null }, (yield taxCalculationFor(company, q.sub_total)));
            }
            catch (error) {
                tax.tax_note = "Tax could not be calculated: " + String((_b = error === null || error === void 0 ? void 0 : error.message) !== null && _b !== void 0 ? _b : error);
            }
            return (0, responseHelper_1.sendSuccess)(res, "Success", Object.assign(Object.assign(Object.assign({}, q), tax), { period_end: company.plan_expiration_date }));
        });
    }
    buy(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { uuid, company_uuid, first_name, plan_uuid } = req.auth;
            const { addon_id, qty, payment } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
            if (!company)
                return (0, responseHelper_1.sendError)(res, "Invalid company uuid!");
            const { remainingDays, planDays } = yield periodOf(company);
            const why = refusal(company, remainingDays);
            if (why)
                return (0, responseHelper_1.sendError)(res, why);
            /*MCM_FAX_LICENCE_V1*/
            /* The add-on as this company's PLAN sees it, read now from
               addon_catalogue and addon_plan_overrides: not sold on the plan,
               sold at the plan's own price, or included in it. The price of
               the rest of the period is worked out so that it agrees with what
               a renewal charges (helpers/faxLicence: prorate), and for fax the
               licences held may not pass the most a company may hold. */
            const priced = yield faxLicenceStore.quoteForCompany(company, addon_id, qty, { planDays, remainingDays });
            if (!priced.ok)
                return (0, responseHelper_1.sendError)(res, priced.error);
            const addon = priced.addon;
            const q = priced.quote;
            /* Account-wide add-ons can be held once. */
            if (addon.max_qty === 1) {
                const already = yield CompanyAddon_1.default.count({ where: { company_uuid, addon_id: addon.id, status: "ACTIVE" } });
                if (already > 0)
                    return (0, responseHelper_1.sendError)(res, "This add-on is already on your account.");
            }
            /*MCM_FAX_LICENCE_V1*/
            /* Included in the plan: there is nothing to pay, so there is no
               payment and no payment webhook to record the add-on. It is
               recorded here instead, with a ledger row for no charge
               (faxLicenceStore.grantIncluded). No card is asked for. */
            if (q.free) {
                const granted = yield faxLicenceStore.grantIncluded({ company, userUuid: uuid, addon, quote: q, request: req });
                return (0, responseHelper_1.sendSuccess)(res, "This add-on is included in your plan. It has been added at no charge.", { requires_action: false, payment_intent: null, payment_verified: true, free: true, addon: granted });
            }
            let payment_method;
            /*MCM_PAYMENT_CUSTOMER_V1*/ /* let: replaced below by the customer saveCard returns */
            let customer_id = company.stripe_token;
            if ((payment === null || payment === void 0 ? void 0 : payment.type) == "saved-card") {
                /* The card must belong to THIS company; the seat flow looks a card
                   up by uuid alone, which is one uuid away from charging somebody
                   else's card. */
                const cardDetail = yield Card_1.default.findOne({ where: { uuid: payment === null || payment === void 0 ? void 0 : payment.card_id, company_uuid } });
                if (!cardDetail)
                    return (0, responseHelper_1.sendError)(res, "Invalid card!");
                payment_method = cardDetail.payment_method_id;
            }
            else {
                payment_method = payment === null || payment === void 0 ? void 0 : payment.payment_method_id;
                if (!payment_method)
                    return (0, responseHelper_1.sendError)(res, "A payment method is required.");
                /*MCM_PAYMENT_CUSTOMER_V1*/
                /* saveCard creates the company's Stripe customer when there is
                   none and returns it; charging the value read before it was
                   made sends customer "" and Stripe refuses the payment. */
                const savedCard = yield CommonHelper_1.default.saveCard({ company_uuid, uuid }, payment_method, true);
                if (!(savedCard === null || savedCard === void 0 ? void 0 : savedCard.success))
                    return (0, responseHelper_1.sendError)(res, (savedCard === null || savedCard === void 0 ? void 0 : savedCard.message) || "The card could not be saved.");
                customer_id = savedCard.customer_id || customer_id;
            }
            /* Tax on the figure THIS server worked out. getCalculatedTaxDetail
               multiplies actual_cost by the count and refuses if the Stripe
               calculation was made for a different total - so a stale or forged
               tax id cannot change the price. It returns {} without an id. */
            let total_cost;
            let taxResponse = {};
            try {
                const taxed = yield CommonHelper_1.default.getCalculatedTaxDetail(payment === null || payment === void 0 ? void 0 : payment.tax_calculation_id, q.actual_cost, q.qty, company_uuid);
                total_cost = taxed === null || taxed === void 0 ? void 0 : taxed.total_cost;
                taxResponse = (_b = taxed === null || taxed === void 0 ? void 0 : taxed.taxResponse) !== null && _b !== void 0 ? _b : {};
            }
            catch (_c) {
                return (0, responseHelper_1.sendError)(res, "The quoted tax no longer matches this purchase. Please reopen the quote.");
            }
            const serverCost = Number.isFinite(Number(total_cost)) ? Number(total_cost) : q.sub_total;
            if (!Number.isFinite(serverCost) || serverCost <= 0)
                return (0, responseHelper_1.sendError)(res, "Unable to calculate the amount due for this purchase!");
            const cents = Math.round(serverCost * 100);
            const paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(cents, "usd", customer_id, payment_method, {
                user_id: uuid,
                company_id: company_uuid,
                plan_uuid: plan_uuid || company.plan_uuid || "",
                purpose: "buy_addon",
                triggered_by: "buy_addon",
                addon_id: addon.id,
                addon_name: addon.name,
                qty: q.qty,
                unit_price: addon.price,
                monthly_price: q.monthly_total,
                setup_fee: q.setup_fee,
                entitlement_key: addon.entitlement_key || "",
                actual_cost: q.actual_cost,
                totalAmount: serverCost,
                tax_amount: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_amount,
                tax_calculation_id: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_calculation_id,
                tax_percentage: taxResponse === null || taxResponse === void 0 ? void 0 : taxResponse.tax_percentage,
                tax_detail: JSON.stringify(taxResponse !== null && taxResponse !== void 0 ? taxResponse : {}),
                licenses: q.qty,
                notification_message: `Hi ${first_name}, ${addon.name} (× ${q.qty}) has been added to your plan.`,
            }, company_uuid);
            if (!paymentRequest.success)
                return (0, responseHelper_1.sendError)(res, String(paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message));
            const intent = paymentRequest.data;
            const responsePayload = { requires_action: false, payment_intent: intent.client_secret, payment_verified: false };
            let message = "Payment initiated.";
            if (intent.status === "requires_action") {
                responsePayload.requires_action = true;
                message = "Payment initiated. Please complete authentication to proceed.";
            }
            else if (intent.status === "succeeded") {
                responsePayload.payment_verified = true;
                message = "Payment completed successfully";
                /*MCM_FAX_LICENCE_V1*/
                /* The payment has succeeded, so the add-on is recorded now,
                   in this request, rather than left to a payment webhook that
                   may be late or may never arrive. It writes what the webhook
                   writes and is idempotent on the same ledger row
                   (faxLicenceStore.fulfilPaidAddon), so whichever of the two
                   runs second does nothing. Any other status - a card that
                   needs authentication, a payment still processing - is left
                   to the webhook exactly as before.

                   If it cannot be recorded here the card has still been
                   charged: the answer is still a success for the payment - it
                   must not invite a second purchase - it says the add-on will
                   appear shortly, and one line is logged. */
                try {
                    yield faxLicenceStore.fulfilPaidAddon({ intent, company, userUuid: uuid });
                    responsePayload.fulfilled = true;
                }
                catch (fulfilError) {
                    console.error(require("../helpers/faxLicence").fulfilDeferredLine({ intent, companyUuid: company_uuid, error: fulfilError }));
                    responsePayload.fulfilled = false;
                    message = "Payment completed successfully. The add-on will appear on your account shortly.";
                }
            }
            return (0, responseHelper_1.sendSuccess)(res, message, responsePayload);
        });
    }
    /* Stop the add-on at the end of what has been paid for. The row stays in
       effect until ends_at (the plan period end); nothing is refunded and
       nothing is switched off today. */
    cancel(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const { uuid } = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const row = yield CompanyAddon_1.default.findOne({ where: { uuid, company_uuid, status: "ACTIVE" } });
            if (!row)
                return (0, responseHelper_1.sendError)(res, "Add-on not found.");
            /*MCM_FAX_LICENCE_V1*/
            /* A fax licence that a line is using cannot be removed: release a
               line first. Every other add-on is cancelled as before. */
            const cancelRule = yield faxLicenceStore.cancelRuleFor(row, company_uuid);
            if (!cancelRule.ok)
                return (0, responseHelper_1.sendError)(res, cancelRule.message, null, 422);
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "plan_expiration_date"] });
            yield row.update({ status: "CANCELLED", ends_at: (company === null || company === void 0 ? void 0 : company.plan_expiration_date) || null });
            return (0, responseHelper_1.sendSuccess)(res, "The add-on will end with the current plan period.", { addon: row });
        });
    }
}
exports.default = CompanyAddonController;
