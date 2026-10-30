"use strict";
/* Picks the card gateway driver. FAILS CLOSED (28 Oct 2026):

     LICENSING_GATEWAY unset / '' / 'disabled' / 'off'  -> NO card gateway. Every
          card charge is refused with CARD_PAYMENTS_OFF; nothing is charged,
          nothing is credited. Credit-paid actions (a guarded debit of
          companies.amount) keep working.
     LICENSING_GATEWAY=simulated  -> the fake gateway (takes NO money). Dev and
          tests ONLY - never on a server with real wallets.
     LICENSING_GATEWAY=stripe     -> gateway.stripe.js: the company's own Stripe
          (the same client, customer and primary card the existing flows use).
     any other name               -> no gateway (disabled), with a log line.

   The interface every driver implements is documented in gateway.simulated.js.
   Before 28 Oct 2026 an unset LICENSING_GATEWAY meant 'simulated': a card
   top-up then credited the real wallet without taking money. */

const CARD_PAYMENTS_OFF = "Card payments are not switched on yet. Add funds under Billing > Credit & payment, then pay from credits.";

function createDisabledGateway(reason = "LICENSING_GATEWAY is not set") {
  return {
    name: "disabled",
    simulated: false,
    disabled: true,
    reason,
    async charge() {
      return { ok: false, id: null, status: "disabled", code: "card_payments_off", message: CARD_PAYMENTS_OFF, duplicate: false };
    },
    async refund() {
      return { ok: false, id: null, status: "disabled", code: "card_payments_off", message: CARD_PAYMENTS_OFF, duplicate: false };
    },
  };
}

let shared = null;
let sharedName = null;

function getGateway(name = process.env.LICENSING_GATEWAY) {
  const n = String(name === undefined || name === null ? "" : name).trim().toLowerCase();
  if (shared && sharedName === n) return shared;
  sharedName = n;
  if (!n || n === "disabled" || n === "off") {
    shared = createDisabledGateway(n ? `LICENSING_GATEWAY=${n}` : "LICENSING_GATEWAY is not set");
    return shared;
  }
  if (n === "simulated") {
    shared = require("./gateway.simulated").createSimulatedGateway();
    return shared;
  }
  if (n === "stripe") {
    shared = require("./gateway.stripe").createStripeGateway();
    return shared;
  }
  console.error(`[licensing] LICENSING_GATEWAY='${n}' is not a known gateway: card payments are OFF.`);
  shared = createDisabledGateway(`unknown LICENSING_GATEWAY '${n}'`);
  return shared;
}

module.exports = { getGateway, createDisabledGateway, CARD_PAYMENTS_OFF };
