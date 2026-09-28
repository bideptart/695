/* Add-ons a company can buy on top of its plan: the catalogue, a quote, the
 * purchase, what it holds, and a cancel.
 *
 * Same rails as buying a seat (UserController.buyCompanyLicense): the server
 * prices it from its own catalogue, prorates to the end of the paid period,
 * asks Stripe Tax for the tax on the billing address, takes the money through
 * a payment intent, and the webhook (PaymentController, triggered_by
 * 'buy_addon') records the add-on and writes the ledger row once the charge
 * has actually succeeded. Nothing is granted here; this file only asks for the
 * money.
 *
 * Methods are called unbound by catchErrors, so they use the module-level
 * sendSuccess/sendError rather than `super`.
 */
import { Response } from "express";
import Stripe from "stripe";
import { sendError, sendSuccess } from "../helpers/responseHelper";
import BaseController from "./BaseController";
import { IRequest, IAuth } from "../interfaces/IRequest";
import Company from "../models/Company";
import Card from "../models/Card";
import CompanyAddon from "../models/CompanyAddon";
import CommonHelper from "../helpers/CommonHelper";
import { createPaymentIntent } from "../helpers/stripeHelper";
import { ADDON_CATALOGUE, findAddon, quoteFor } from "../helpers/AddonCatalogue";

const periodOf = async (company: any) => {
    const { remainingDays, planDays } = await CommonHelper.calculateRemainingAndPlanDays(
        company?.plan_expiration_date,
        Number(company?.plan_duration || 1),
    );
    return { remainingDays, planDays };
};

/* Ask Stripe Tax what tax applies to this untaxed total at the company's
   billing address - the same call CommonHelper.calculatePlanTax makes for a
   seat, with its own line reference so the two are told apart in Stripe. */
const taxCalculationFor = async (company: any, subTotal: number) => {
    const stripeDetails = await CommonHelper.getStripeDetails(company.uuid, null);
    const key = String(stripeDetails?.stripe_secret_key ?? "").trim();
    if (!key) throw new Error("Stripe is not configured for this company.");
    const stripe = new Stripe(key);
    const calc = await stripe.tax.calculations.create({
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
};

const refusal = (company: any, remainingDays: number): string | null => {
    if (!company) return "Invalid company uuid!";
    if (String(company.is_trial || "").toUpperCase() === "Y") return "Add-ons can be bought once the trial has been upgraded to a paid plan.";
    if (!(remainingDays > 0)) return "Your plan period has ended. Renew the plan first, then add to it.";
    return null;
};

export default class CompanyAddonController extends BaseController {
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

    public async catalogue(req: IRequest, res: Response): Promise<object> {
        return sendSuccess(res, "Success", { addons: ADDON_CATALOGUE });
    }

    public async list(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const rows = await CompanyAddon.findAll({ where: { company_uuid }, order: [["created_at", "DESC"]] });
        const held: Record<string, number> = {};
        for (const r of rows) {
            if (r.status !== "ACTIVE" && r.status !== "CANCELLED") continue;
            held[r.addon_id] = (held[r.addon_id] || 0) + Number(r.qty || 0);
        }
        return sendSuccess(res, "Success", { addons: rows, held });
    }

    /* What it would cost today: prorated to the end of the paid period, tax
       from Stripe on the billing address. When Stripe Tax cannot price it (no
       billing address yet, key missing) the quote says so and carries no tax
       id; buy then charges the untaxed figure, exactly as the seat purchase
       does without a tax id. */
    public async quote(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const { addon_id, qty } = (req.body ?? {}) as { addon_id?: string; qty?: number };
        const company: any = await Company.findOne({ where: { uuid: company_uuid } });
        if (!company) return sendError(res, "Invalid company uuid!");
        const { remainingDays, planDays } = await periodOf(company);
        const why = refusal(company, remainingDays);
        if (why) return sendError(res, why);
        const addon = findAddon(addon_id);
        if (!addon) return sendError(res, "Unknown add-on.");
        const q = quoteFor(addon, qty, planDays, remainingDays);
        if (!q.ok) return sendError(res, q.error);
        let tax: any = { tax_calculation_id: null, sub_total: q.sub_total, tax_amount: 0, tax_percentage: 0, total_amount: q.sub_total, tax_note: null };
        try {
            tax = { tax_note: null, ...(await taxCalculationFor(company, q.sub_total)) };
        } catch (error: any) {
            tax.tax_note = "Tax could not be calculated: " + String(error?.message ?? error);
        }
        return sendSuccess(res, "Success", { ...q, ...tax, period_end: company.plan_expiration_date });
    }

    public async buy(req: IRequest, res: Response): Promise<object> {
        const { uuid, company_uuid, first_name, plan_uuid } = req.auth as IAuth;
        const { addon_id, qty, payment } = (req.body ?? {}) as { addon_id?: string; qty?: number; payment?: any };
        const company: any = await Company.findOne({ where: { uuid: company_uuid } });
        if (!company) return sendError(res, "Invalid company uuid!");
        const { remainingDays, planDays } = await periodOf(company);
        const why = refusal(company, remainingDays);
        if (why) return sendError(res, why);
        const addon = findAddon(addon_id);
        if (!addon) return sendError(res, "Unknown add-on.");
        const q = quoteFor(addon, qty, planDays, remainingDays);
        if (!q.ok) return sendError(res, q.error);

        /* Account-wide add-ons can be held once. */
        if (addon.max_qty === 1) {
            const already = await CompanyAddon.count({ where: { company_uuid, addon_id: addon.id, status: "ACTIVE" } });
            if (already > 0) return sendError(res, "This add-on is already on your account.");
        }

        let payment_method: string;
        const customer_id = company.stripe_token;
        if (payment?.type == "saved-card") {
            /* The card must belong to THIS company; the seat flow looks a card
               up by uuid alone, which is one uuid away from charging somebody
               else's card. */
            const cardDetail = await Card.findOne({ where: { uuid: payment?.card_id, company_uuid } });
            if (!cardDetail) return sendError(res, "Invalid card!");
            payment_method = cardDetail.payment_method_id;
        } else {
            payment_method = payment?.payment_method_id;
            if (!payment_method) return sendError(res, "A payment method is required.");
            await CommonHelper.saveCard({ company_uuid, uuid }, payment_method, true);
        }

        /* Tax on the figure THIS server worked out. getCalculatedTaxDetail
           multiplies actual_cost by the count and refuses if the Stripe
           calculation was made for a different total - so a stale or forged
           tax id cannot change the price. It returns {} without an id. */
        let total_cost: any;
        let taxResponse: any = {};
        try {
            const taxed = await CommonHelper.getCalculatedTaxDetail(payment?.tax_calculation_id, q.actual_cost, q.qty, company_uuid);
            total_cost = taxed?.total_cost;
            taxResponse = taxed?.taxResponse ?? {};
        } catch {
            return sendError(res, "The quoted tax no longer matches this purchase. Please reopen the quote.");
        }
        const serverCost = Number.isFinite(Number(total_cost)) ? Number(total_cost) : q.sub_total;
        if (!Number.isFinite(serverCost) || serverCost <= 0) return sendError(res, "Unable to calculate the amount due for this purchase!");
        const cents = Math.round(serverCost * 100);

        const paymentRequest = await createPaymentIntent(cents, "usd", customer_id, payment_method, {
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
            tax_amount: taxResponse?.tax_amount,
            tax_calculation_id: taxResponse?.tax_calculation_id,
            tax_percentage: taxResponse?.tax_percentage,
            tax_detail: JSON.stringify(taxResponse ?? {}),
            licenses: q.qty,
            notification_message: `Hi ${first_name}, ${addon.name} (× ${q.qty}) has been added to your plan.`,
        }, company_uuid);

        if (!paymentRequest.success) return sendError(res, String(paymentRequest?.message));
        const intent = paymentRequest.data as Stripe.PaymentIntent;
        const responsePayload = { requires_action: false, payment_intent: intent.client_secret, payment_verified: false };
        let message = "Payment initiated.";
        if (intent.status === "requires_action") {
            responsePayload.requires_action = true;
            message = "Payment initiated. Please complete authentication to proceed.";
        } else if (intent.status === "succeeded") {
            responsePayload.payment_verified = true;
            message = "Payment completed successfully";
        }
        return sendSuccess(res, message, responsePayload);
    }

    /* Stop the add-on at the end of what has been paid for. The row stays in
       effect until ends_at (the plan period end); nothing is refunded and
       nothing is switched off today. */
    public async cancel(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const { uuid } = (req.body ?? {}) as { uuid?: string };
        const row = await CompanyAddon.findOne({ where: { uuid, company_uuid, status: "ACTIVE" } });
        if (!row) return sendError(res, "Add-on not found.");
        const company: any = await Company.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "plan_expiration_date"] });
        await row.update({ status: "CANCELLED", ends_at: company?.plan_expiration_date || null });
        return sendSuccess(res, "The add-on will end with the current plan period.", { addon: row });
    }
}
