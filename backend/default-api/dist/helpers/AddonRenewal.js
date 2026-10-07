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
exports.chargeHeldAddons = void 0;
/* Renew the add-ons a company holds, right after its plan has renewed.
 *
 * Called once per company from the renewal cron (CronController.renewPlanCron,
 * inside the "renewed successfully" branch). A separate payment intent from
 * the plan's own, so the plan charge - its price lock, its idempotency key -
 * is untouched, and the ledger gets one add-on row nested under the licence.
 * Auto-debit on the same card the plan was just charged to, idempotent per
 * company per day. The webhook (triggered_by 'addon_renew') writes the ledger
 * row and re-applies the entitlement switches, because the plan renewal has
 * just reset companies.plan_features to the plan's own tree.
 *
 * Nothing in here can break the renewal loop: every failure is caught, logged
 * and recorded as a Failed ledger row.
 *
 * Compiled twin: backend-patches/plans-billing/addons/AddonRenewal.js.
 */
const stripe_1 = __importDefault(require("stripe"));
const sequelize_1 = require("sequelize");
const CompanyAddon_1 = __importDefault(require("../models/CompanyAddon"));
const Billing_1 = __importDefault(require("../models/Billing"));
const CommonHelper_1 = __importDefault(require("./CommonHelper"));
const stripeHelper_1 = require("./stripeHelper");
const AddonCatalogue_1 = require("./AddonCatalogue");
/*MCM_FAX_LICENCE_V1*/
const faxLicence = require("./faxLicence");
const faxLicenceStore = require("./faxLicenceStore");
const taxFor = (company, subTotal) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const stripeDetails = yield CommonHelper_1.default.getStripeDetails(company.uuid, null);
    const key = String((_a = stripeDetails === null || stripeDetails === void 0 ? void 0 : stripeDetails.stripe_secret_key) !== null && _a !== void 0 ? _a : "").trim();
    if (!key)
        throw new Error("Stripe is not configured for this company.");
    const stripe = new stripe_1.default(key);
    const calc = yield stripe.tax.calculations.create({
        currency: "usd",
        customer_details: {
            address: { line1: company.address, city: company.city, state: company.state, postal_code: company.postal_code, country: company.country },
            address_source: "billing",
        },
        line_items: [{ amount: Math.round(Number(subTotal) * 100), reference: "addon_renewal" }],
    });
    const net = (calc.amount_total - calc.tax_amount_exclusive) / 100;
    return {
        tax_calculation_id: calc.id,
        sub_total: Number(net.toFixed(2)),
        tax_amount: Number((calc.tax_amount_exclusive / 100).toFixed(2)),
        tax_percentage: net > 0 ? Number(((calc.tax_amount_exclusive / 100 / net) * 100).toFixed(2)) : 0,
        total_amount: Number((calc.amount_total / 100).toFixed(2)),
        currency: calc.currency,
        tax_location: { country: company.country || "", state: company.state || "", postal_code: company.postal_code || "", city: company.city || "", line1: company.address || "" },
    };
});
const chargeHeldAddons = (args) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const company = args.company;
    const today = String(args.today || "").slice(0, 10);
    const months = Math.max(1, Number(args.plan_duration) || 1);
    try {
        const rows = yield CompanyAddon_1.default.findAll({ where: { company_uuid: company.uuid, status: { [sequelize_1.Op.in]: ["ACTIVE", "CANCELLED"] } } });
        const plain = rows.map((r) => (typeof r.get === "function" ? r.get({ plain: true }) : r));
        /* Cancelled and out of time: mark ended, first, so they never renew. */
        const ended = (0, AddonCatalogue_1.expiredAt)(plain, today);
        if (ended.length) {
            yield CompanyAddon_1.default.update({ status: "ENDED" }, { where: { uuid: { [sequelize_1.Op.in]: ended } } });
        }
        /*MCM_FAX_LICENCE_V1*/
        /* An add-on the company's plan INCLUDES is not charged for at
           renewal. Every other row renews at the price it was bought at, as
           before. The plan renewal has just reset companies.plan_features,
           and the payment webhook puts back only the switches of the add-ons
           that were charged for - so the switches of the included ones are
           put back here. If that fails it is logged; the charge for the
           others still goes ahead. */
        /*MCM_NUMBERS_ROUND3_V1*/
        /* The plan being renewed ONTO, when the caller says which (the
           renewal job does): "included" is asked of the plan the company is
           on from now, not the one it is leaving. A caller that says nothing
           is as before. */
        const pricedForPlan = yield faxLicenceStore.rowsForRenewal(plain, args.plan_uuid || company.plan_uuid);
        const includedSwitches = faxLicence.includedSwitches(pricedForPlan);
        if (includedSwitches.length) {
            try {
                yield faxLicenceStore.switchOn(company.uuid, includedSwitches);
            }
            catch (switchError) {
                console.error(`CRON:- addon renewal for ${company.uuid}: the switches of the add-ons its plan includes could not be put back (${includedSwitches.join(", ")}):`, (switchError && switchError.message) || switchError);
            }
        }
        const due = (0, AddonCatalogue_1.renewalLines)(pricedForPlan, months);
        if (!due.lines.length || !(due.sub_total > 0))
            return { charged: false, reason: "nothing held" };
        let tax = { tax_calculation_id: null, sub_total: due.sub_total, tax_amount: 0, tax_percentage: 0, total_amount: due.sub_total };
        try {
            tax = yield taxFor(company, due.sub_total);
        }
        catch (error) {
            console.log(`CRON:- addon renewal for ${company.uuid}: tax not priced (${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}); charging untaxed.`);
        }
        const cents = Math.round(Number(tax.total_amount) * 100);
        if (!(cents > 0))
            return { charged: false, reason: "zero" };
        const paymentRequest = yield (0, stripeHelper_1.createPaymentIntent)(cents, "USD", args.customerId, args.paymentMethod.id, {
            purpose: "addon_renew",
            triggered_by: "addon_renew",
            user_id: args.userUuid || null,
            company_uuid: company.uuid,
            company_id: company.uuid,
            plan_uuid: company.plan_uuid || "",
            months,
            addon_uuids: JSON.stringify(due.uuids),
            addon_lines: JSON.stringify(due.lines),
            addon_summary: due.summary.slice(0, 480),
            qty_total: due.qty_total,
            actual_cost: due.sub_total,
            totalAmount: tax.total_amount,
            tax_calculation_id: tax.tax_calculation_id || "",
            tax_amount: tax.tax_amount,
            tax_percentage: tax.tax_percentage,
            tax_detail: JSON.stringify(tax),
            ip_address: null,
            user_agent: null,
            notification_message: `Your add-ons (${due.summary}) have been renewed with your plan. $${tax.total_amount} was taken from your card ending ${(_c = (_b = args.paymentMethod.card) === null || _b === void 0 ? void 0 : _b.last4) !== null && _c !== void 0 ? _c : "****"}.`,
        }, company.uuid, true, { idempotencyKey: `addon-renew-${company.uuid}-${today}` });
        if (!(paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.success)) {
            yield Billing_1.default.create({
                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                user_uuid: args.userUuid || null,
                company_uuid: company.uuid,
                type: "Add-on Purchase",
                mode: "Credit Card",
                desc: `Add-on renewal failed: ${due.summary}`.slice(0, 250),
                amount: due.sub_total,
                total_amount: tax.total_amount,
                paid_date: new Date(today),
                status: "Failed",
                total_license: due.qty_total,
                purchase_detail: { addon_uuids: due.uuids, months, lines: due.lines, error: String((_d = paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) !== null && _d !== void 0 ? _d : "payment not created") },
                tax_calculation_id: tax.tax_calculation_id || null,
                tax_amount: tax.tax_amount,
                tax_percentage: tax.tax_percentage,
                tax_detail: tax,
            });
            console.log(`CRON:- addon renewal for ${company.uuid} FAILED: ${(_e = paymentRequest === null || paymentRequest === void 0 ? void 0 : paymentRequest.message) !== null && _e !== void 0 ? _e : "no intent"}`);
            return { charged: false, reason: "failed" };
        }
        console.log(`CRON:- addon renewal for ${company.uuid}: ${due.summary} -> $${tax.total_amount} (${(_f = paymentRequest.data) === null || _f === void 0 ? void 0 : _f.status})`);
        return { charged: true, total: tax.total_amount, intent: (_g = paymentRequest.data) === null || _g === void 0 ? void 0 : _g.id };
    }
    catch (error) {
        console.error(`CRON:- addon renewal for ${company === null || company === void 0 ? void 0 : company.uuid} threw:`, (_h = error === null || error === void 0 ? void 0 : error.message) !== null && _h !== void 0 ? _h : error);
        return { charged: false, reason: "threw" };
    }
});
exports.chargeHeldAddons = chargeHeldAddons;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
