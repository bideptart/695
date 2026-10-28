"use strict";
/* Sales tax for licensing charges on a REAL gateway: the same Stripe Tax
   calculation today's add-on renewal uses (dist/helpers/AddonRenewal.js taxFor):
   the company's own Stripe key (CommonHelper.getStripeDetails, honouring its
   live/test mode) and the company address from companies. Installed as
   dist/helpers/licensing/tax.stripe.js; used only when LICENSING_GATEWAY is
   not 'simulated'. A failure throws - the charge is then refused, never taxed
   at 0. */

async function stripeTaxFor(orgId, subtotalCents, reference) {
  const s = require("../../config/database").sequelize;
  const [company] = await s.query("SELECT uuid, address, city, state, postal_code, country FROM companies WHERE uuid = :c", { replacements: { c: orgId }, type: s.QueryTypes.SELECT });
  if (!company) throw Object.assign(new Error("Company not found for tax."), { licensingCode: "error" });
  const CommonHelper = require("../CommonHelper").default;
  const details = await CommonHelper.getStripeDetails(company.uuid, null);
  const key = String((details && details.stripe_secret_key) || "").trim();
  if (!key) throw Object.assign(new Error("Stripe is not configured for this company, so tax cannot be calculated."), { licensingCode: "error" });
  const Stripe = require("stripe");
  const stripe = new (Stripe.default || Stripe)(key);
  try {
    const calc = await stripe.tax.calculations.create({
      currency: "usd",
      customer_details: { address: { line1: company.address, city: company.city, state: company.state, postal_code: company.postal_code, country: company.country }, address_source: "billing" },
      line_items: [{ amount: subtotalCents, reference: `licensing_${reference || "charge"}` }],
    });
    return { taxCents: Number(calc.tax_amount_exclusive) || 0, calculationId: calc.id };
  } catch (e) {
    throw Object.assign(new Error(`Tax could not be calculated (${e && e.message}).`), { licensingCode: "error" });
  }
}

module.exports = { stripeTaxFor };
