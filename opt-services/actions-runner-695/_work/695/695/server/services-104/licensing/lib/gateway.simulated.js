"use strict";
/* The simulated ("fake Stripe") card gateway.

   THE GATEWAY INTERFACE (every driver implements exactly this):

     name: string                      'simulated' | 'stripe' | ...
     simulated: boolean                true only for a driver that moves no money
     charge({ orgId, amountCents, currency, cardId, idempotencyKey, description, metadata })
        -> Promise<{ ok: true,  id, status: 'succeeded', amountCents, last4, brand, duplicate }
                  | { ok: false, id, status: 'declined', code, message, duplicate }>
     refund({ chargeId, amountCents, idempotencyKey })
        -> Promise<{ ok: boolean, id, status, duplicate }>

   Rules every driver keeps:
     - idempotencyKey is REQUIRED. The same key returns the first answer and
       never charges again (Stripe's own Idempotency-Key semantics: a declined
       key stays declined; the caller retries with a new key).
     - amountCents is an integer >= 1.

   A real Stripe driver (gateway.stripe.js, not part of this kit) passes the key
   as Stripe's Idempotency-Key header and the org's customer/payment method from
   cards.payment_method_id, honouring the org's live/test mode
   (helpers/stripeModeStore). Until it exists, LICENSING_GATEWAY must stay
   'simulated'.

   This driver takes no money. A card whose id or last4 contains "decline", or
   an org put in `declineOrgs`, is declined, so tests and the prototype can show
   the hold path. */

const crypto = require("crypto");

function createSimulatedGateway(options = {}) {
  const byKey = new Map();
  const declineOrgs = new Set(options.declineOrgs || []);
  let seq = 0;
  const calls = [];

  const newId = (prefix) => `${prefix}_sim_${(++seq).toString(36)}_${crypto.randomBytes(3).toString("hex")}`;

  return {
    name: "simulated",
    simulated: true,
    calls,
    declineOrg(orgId, on = true) { if (on) declineOrgs.add(orgId); else declineOrgs.delete(orgId); },
    async charge(req) {
      if (!req || !req.idempotencyKey) throw new Error("gateway.charge needs an idempotencyKey");
      if (!Number.isInteger(req.amountCents) || req.amountCents < 1) throw new Error("gateway.charge needs a whole number of cents >= 1");
      const seen = byKey.get(req.idempotencyKey);
      if (seen) return Object.assign({}, seen, { duplicate: true });
      calls.push({ op: "charge", amountCents: req.amountCents, key: req.idempotencyKey, orgId: req.orgId, cardId: req.cardId || null });
      const card = String(req.cardId || "");
      const decline = declineOrgs.has(req.orgId) || /decline/i.test(card) || !card;
      const answer = decline
        ? { ok: false, id: newId("ch"), status: "declined", code: card ? "card_declined" : "no_card", message: card ? "The card was declined." : "No card on file.", duplicate: false }
        : { ok: true, id: newId("ch"), status: "succeeded", amountCents: req.amountCents, last4: req.last4 || "4242", brand: req.brand || "visa", duplicate: false };
      byKey.set(req.idempotencyKey, answer);
      return answer;
    },
    async refund(req) {
      if (!req || !req.idempotencyKey) throw new Error("gateway.refund needs an idempotencyKey");
      const seen = byKey.get(req.idempotencyKey);
      if (seen) return Object.assign({}, seen, { duplicate: true });
      calls.push({ op: "refund", amountCents: req.amountCents, key: req.idempotencyKey });
      const answer = { ok: true, id: newId("re"), status: "refunded", duplicate: false };
      byKey.set(req.idempotencyKey, answer);
      return answer;
    },
  };
}

module.exports = { createSimulatedGateway };
