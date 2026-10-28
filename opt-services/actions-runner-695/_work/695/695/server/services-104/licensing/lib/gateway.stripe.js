"use strict";
/* The REAL card gateway: the company's own Stripe, exactly as the existing
   flows charge it. Installed as dist/helpers/licensing/gateway.stripe.js and
   used ONLY when LICENSING_GATEWAY=stripe.

   Reuses, never re-creates:
     dist/helpers/stripeHelper.createPaymentIntent - the same Stripe client
         (getStripeClient -> CommonHelper.getStripeDetails -> stripeModeStore:
         the company's live/test mode keys), the same off-session auto-debit
         payload today's plan renewal uses (confirm + off_session);
     dist/helpers/stripeHelper.cancelPaymentIntent / refundPayment;
     companies.stripe_token = the Stripe customer (as PaymentController/renewal);
     the card id passed in = cards.payment_method_id of the PRIMARY card
         (store.sequelize listCards; the service never falls back to another card).
   No key is read, held or logged here.

   Interface: see gateway.simulated.js.
     charge({ orgId, amountCents, cardId, idempotencyKey, description, metadata })
       idempotencyKey -> Stripe Idempotency-Key (requestOptions.idempotencyKey)
       succeeded                 -> { ok: true, id: pi_..., status: 'succeeded', amountCents, last4, brand }
       declined / error          -> { ok: false, status: 'declined', code, message }
       needs the cardholder (3DS) -> the intent is cancelled; { ok: false, status: 'declined', code: 'requires_action' }
     createPaymentIntent hides Stripe's error type, so a failure is asked ONCE
     more with the SAME idempotency key: Stripe answers a key it has already
     seen with the same intent, so a charge that went through behind a network
     error is found, and one that did not is not made twice.

   The payment-status webhook acts only on its own triggered_by / purpose
   values; licensing intents carry purpose 'licensing' and are recorded by
   Licensing itself (licensing_payments + billings mirror). */

const SAFE_MESSAGE = (m) => String(m || "The card was declined.").replace(/sk_(live|test)_[A-Za-z0-9]+/g, "[key]").replace(/^Failed to list payments:\s*/, "").slice(0, 200);

function createStripeGateway(deps = {}) {
  const helper = deps.stripeHelper || require("../stripeHelper");
  const customerOf = deps.customerOf || (async (orgId) => {
    const s = require("../../config/database").sequelize;
    const [row] = await s.query("SELECT stripe_token FROM companies WHERE uuid = :c", { replacements: { c: orgId }, type: s.QueryTypes.SELECT });
    return row && row.stripe_token ? String(row.stripe_token) : null;
  });

  async function create(req, customer) {
    return helper.createPaymentIntent(
      req.amountCents, "usd", customer, req.cardId,
      Object.assign({ purpose: "licensing", triggered_by: "licensing", company_uuid: req.orgId, company_id: req.orgId, description: String(req.description || "").slice(0, 200) }, req.metadata || {}),
      req.orgId, true, { idempotencyKey: req.idempotencyKey },
    );
  }

  return {
    name: "stripe",
    simulated: false,
    async charge(req) {
      if (!req || !req.idempotencyKey) throw new Error("gateway.charge needs an idempotencyKey");
      if (!Number.isInteger(req.amountCents) || req.amountCents < 1) throw new Error("gateway.charge needs a whole number of cents >= 1");
      if (!req.cardId) return { ok: false, id: null, status: "declined", code: "no_card", message: "No card on file.", duplicate: false };
      const customer = await customerOf(req.orgId);
      if (!customer) return { ok: false, id: null, status: "declined", code: "no_customer", message: "This company has no Stripe customer yet. Add the card again under Billing.", duplicate: false };
      let r = await create(req, customer);
      if (!r || !r.success) r = await create(req, customer); // same key: never a second charge
      if (!r || !r.success) return { ok: false, id: null, status: "declined", code: "card_declined", message: SAFE_MESSAGE(r && r.message), duplicate: false };
      const pi = r.data || {};
      if (pi.status === "succeeded") {
        return { ok: true, id: pi.id, status: "succeeded", amountCents: Number(pi.amount) || req.amountCents, last4: req.last4 || null, brand: req.brand || null, duplicate: false };
      }
      if (pi.id && ["requires_action", "requires_payment_method", "requires_confirmation"].includes(pi.status)) {
        try { await helper.cancelPaymentIntent(pi.id, req.orgId, "abandoned"); } catch (e) { /* left to expire at Stripe */ }
      }
      return { ok: false, id: pi.id || null, status: "declined", code: pi.status || "unknown", message: pi.status === "requires_action" ? "The bank asked the cardholder to confirm this payment, which cannot be done here. Pay from credits, or pay by card under Billing." : `The payment did not complete (${pi.status || "unknown"}).`, duplicate: false };
    },
    /* Not used by the service today. refundPayment takes no idempotency key,
       so a key is remembered in this process to avoid a second refund. */
    async refund(req) {
      if (!req || !req.idempotencyKey) throw new Error("gateway.refund needs an idempotencyKey");
      this._refunded = this._refunded || new Map();
      if (this._refunded.has(req.idempotencyKey)) return Object.assign({}, this._refunded.get(req.idempotencyKey), { duplicate: true });
      const r = await helper.refundPayment(req.chargeId, req.orgId, req.amountCents);
      const out = { ok: !!(r && r.id), id: r && r.id, status: r && r.status, duplicate: false };
      this._refunded.set(req.idempotencyKey, out);
      return out;
    },
  };
}

module.exports = { createStripeGateway };
