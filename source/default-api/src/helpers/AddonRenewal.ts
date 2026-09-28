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
import Stripe from "stripe";
import { Op } from "sequelize";
import CompanyAddon from "../models/CompanyAddon";
import Billing from "../models/Billing";
import CommonHelper from "./CommonHelper";
import { createPaymentIntent } from "./stripeHelper";
import { expiredAt, renewalLines } from "./AddonCatalogue";

const taxFor = async (company: any, subTotal: number) => {
    const stripeDetails = await CommonHelper.getStripeDetails(company.uuid, null);
    const key = String(stripeDetails?.stripe_secret_key ?? "").trim();
    if (!key) throw new Error("Stripe is not configured for this company.");
    const stripe = new Stripe(key);
    const calc = await stripe.tax.calculations.create({
        currency: "usd",
        customer_details: {
            address: { line1: company.address, city: company.city, state: company.state, postal_code: company.postal_code, country: company.country },
            address_source: "billing",
        },
        line_items: [{ amount: Math.round(Number(subTotal) * 100), reference: "addon_renewal" }],
    });
    const net = (calc.amount_total - calc.tax_amount_exclusive) / 100;
    return {
        tax_calculation_id: calc.id as string | null,
        sub_total: Number(net.toFixed(2)),
        tax_amount: Number((calc.tax_amount_exclusive / 100).toFixed(2)),
        tax_percentage: net > 0 ? Number(((calc.tax_amount_exclusive / 100 / net) * 100).toFixed(2)) : 0,
        total_amount: Number((calc.amount_total / 100).toFixed(2)),
        currency: calc.currency,
        tax_location: { country: company.country || "", state: company.state || "", postal_code: company.postal_code || "", city: company.city || "", line1: company.address || "" },
    };
};

export interface ChargeHeldAddonsArgs {
    company: any;
    paymentMethod: Stripe.PaymentMethod;
    customerId: string;
    today: string;
    plan_duration: number;
    userUuid?: string | null;
}

export const chargeHeldAddons = async (args: ChargeHeldAddonsArgs) => {
    const company = args.company;
    const today = String(args.today || "").slice(0, 10);
    const months = Math.max(1, Number(args.plan_duration) || 1);
    try {
        const rows = await CompanyAddon.findAll({ where: { company_uuid: company.uuid, status: { [Op.in]: ["ACTIVE", "CANCELLED"] } } });
        const plain = rows.map((r: any) => (typeof r.get === "function" ? r.get({ plain: true }) : r));
        /* Cancelled and out of time: mark ended, first, so they never renew. */
        const ended = expiredAt(plain, today);
        if (ended.length) {
            await CompanyAddon.update({ status: "ENDED" }, { where: { uuid: { [Op.in]: ended } } });
        }
        const due = renewalLines(plain, months);
        if (!due.lines.length || !(due.sub_total > 0)) return { charged: false, reason: "nothing held" };

        let tax: any = { tax_calculation_id: null, sub_total: due.sub_total, tax_amount: 0, tax_percentage: 0, total_amount: due.sub_total };
        try {
            tax = await taxFor(company, due.sub_total);
        } catch (error: any) {
            console.log(`CRON:- addon renewal for ${company.uuid}: tax not priced (${error?.message ?? error}); charging untaxed.`);
        }
        const cents = Math.round(Number(tax.total_amount) * 100);
        if (!(cents > 0)) return { charged: false, reason: "zero" };

        const paymentRequest = await createPaymentIntent(cents, "USD", args.customerId, args.paymentMethod.id, {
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
            notification_message: `Your add-ons (${due.summary}) have been renewed with your plan. $${tax.total_amount} was taken from your card ending ${args.paymentMethod.card?.last4 ?? "****"}.`,
        }, company.uuid, true, { idempotencyKey: `addon-renew-${company.uuid}-${today}` });

        if (!paymentRequest?.success) {
            await Billing.create({
                bill_no: await CommonHelper.generateUniqueTimeString(),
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
                purchase_detail: { addon_uuids: due.uuids, months, lines: due.lines, error: String(paymentRequest?.message ?? "payment not created") },
                tax_calculation_id: tax.tax_calculation_id || null,
                tax_amount: tax.tax_amount,
                tax_percentage: tax.tax_percentage,
                tax_detail: tax,
            });
            console.log(`CRON:- addon renewal for ${company.uuid} FAILED: ${paymentRequest?.message ?? "no intent"}`);
            return { charged: false, reason: "failed" };
        }
        console.log(`CRON:- addon renewal for ${company.uuid}: ${due.summary} -> $${tax.total_amount} (${paymentRequest.data?.status})`);
        return { charged: true, total: tax.total_amount, intent: paymentRequest.data?.id };
    } catch (error: any) {
        console.error(`CRON:- addon renewal for ${company?.uuid} threw:`, error?.message ?? error);
        return { charged: false, reason: "threw" };
    }
};
