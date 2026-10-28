"use strict";
/* Card gateway: fail closed by default (no LICENSING_GATEWAY = no card
   payments), the simulated one only when named, and the real Stripe driver
   against a fake stripeHelper (no network). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { makeWorld, key, RENEWAL, LIB } = require("./world.cjs");
const { getGateway, createDisabledGateway, CARD_PAYMENTS_OFF } = require(path.join(LIB, "gateway.js"));
const { createStripeGateway } = require(path.join(LIB, "gateway.stripe.js"));

const MSG = "Card payments are not switched on yet. Add funds under Billing > Credit & payment, then pay from credits.";
const noTax = async () => ({ taxCents: 0 });
const disabledWorld = (opts = {}) => makeWorld(Object.assign({ gateway: createDisabledGateway(), taxProvider: noTax }, opts));

test("getGateway: unset / disabled / off / unknown = NO gateway; simulated only when named", () => {
  const was = process.env.LICENSING_GATEWAY;
  try {
    delete process.env.LICENSING_GATEWAY;
    assert.equal(getGateway().disabled, true, "unset = disabled");
    for (const n of ["disabled", "off", "OFF", "nope"]) assert.equal(getGateway(n).disabled, true, n);
    assert.equal(getGateway("simulated").simulated, true);
    process.env.LICENSING_GATEWAY = "simulated";
    assert.equal(getGateway().simulated, true, "simulated only when explicitly set");
  } finally {
    if (was === undefined) delete process.env.LICENSING_GATEWAY; else process.env.LICENSING_GATEWAY = was;
  }
  assert.equal(CARD_PAYMENTS_OFF, MSG);
});

test("no gateway: a card top-up is refused - no payment row, no wallet entry, no balance change", async () => {
  const w = disabledWorld();
  const before = w.org().walletCents;
  const r = await w.svc.topUp(w.owner, { amountCents: 5000, idempotencyKey: key() });
  assert.deepEqual([r.ok, r.code, r.message], [false, "blocked", MSG]);
  assert.equal(w.org().walletCents, before);
  assert.equal(w.org().walletEntries.length, 0);
  assert.equal(w.org().payments.length, 0);
  assert.equal(w.org().billings.length, 0);
});

test("no gateway: a credits-paid seat purchase works (real wallet debit)", async () => {
  const w = disabledWorld();
  const before = w.org().walletCents;
  const r = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(before - w.org().walletCents, 2000);
  assert.equal(w.org().payments[0].method, "credits");
  assert.equal(w.org().walletEntries[0].amountCents, -2000);
});

test("no gateway: auto top-up is refused cleanly with a clear message; nothing moves", async () => {
  const w = disabledWorld();
  w.org().walletCents = 1000;
  w.org().settings = { autoTopUp: { on: true, belowCents: 0, addCents: 10000 } };
  const r = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(r.code, "blocked");
  assert.match(r.message, /Auto top-up charges the card, and card payments are not switched on yet/);
  assert.equal(w.org().walletCents, 1000);
  assert.deepEqual([w.org().payments.length, w.org().walletEntries.length, w.org().seats.length], [0, 0, 4]);
});

test("no gateway: card or credits-then-card charges are refused before any credit is taken", async () => {
  const w = disabledWorld();
  w.org().walletCents = 500;
  w.org().settings = { pay: { seat: "credits_then_card" } };
  const r = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.deepEqual([r.code, r.message], ["blocked", MSG]);
  assert.equal(w.org().walletCents, 500, "no partial debit");
  assert.equal(w.org().walletEntries.length, 0);
  w.org().settings = { pay: { plan_change: "card" } };
  assert.equal((await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() })).code, "blocked");
  assert.equal(w.org().seats.find((s) => s.id === "s-rita").planUuid, "bp-std");
});

test("no gateway: a card renewal is NOT a decline - no invoice, no state change, Renew now says why", async () => {
  const w = disabledWorld();
  w.setToday(RENEWAL);
  await w.svc.runRenewals(RENEWAL);
  assert.deepEqual([w.org().subscription.state, w.org().invoices.length, w.org().payments.length], ["active", 0, 0]);
  const r = await w.svc.simulateRenewal(w.owner);
  assert.deepEqual([r.code, r.message], ["blocked", MSG]);
  /* paid from credits it works */
  w.org().settings = { pay: { renewal: "credits" } };
  w.org().walletCents = 100000;
  await w.svc.runRenewals(RENEWAL);
  assert.equal(w.org().subscription.renewal, "2026-12-14");
});

/* ------------------------------------------------------- Stripe driver */

function fakeStripe(script) {
  const calls = [];
  const helper = {
    async createPaymentIntent(amount, currency, customer, pm, metadata, companyUuid, autoDebit, requestOptions) {
      calls.push({ op: "create", amount, currency, customer, pm, metadata, companyUuid, autoDebit, requestOptions });
      const next = script.shift();
      return typeof next === "function" ? next() : next;
    },
    async cancelPaymentIntent(id, companyUuid) { calls.push({ op: "cancel", id, companyUuid }); return { id, status: "canceled" }; },
    async refundPayment(id, companyUuid, amount) { calls.push({ op: "refund", id, companyUuid, amount }); return { id: "re_1", status: "succeeded" }; },
  };
  return { helper, calls };
}
const req = (over = {}) => Object.assign({ orgId: "org-1", amountCents: 3200, cardId: "pm_123", last4: "4242", brand: "visa", idempotencyKey: "lic-key-1:card", description: "seat" }, over);

test("stripe: off-session charge on the company's customer and primary card, with the Idempotency-Key", async () => {
  const f = fakeStripe([{ success: true, data: { id: "pi_1", status: "succeeded", amount: 3200 } }]);
  const g = createStripeGateway({ stripeHelper: f.helper, customerOf: async () => "cus_9" });
  assert.deepEqual([g.name, g.simulated], ["stripe", false]);
  const r = await g.charge(req());
  assert.deepEqual([r.ok, r.id, r.status, r.amountCents, r.last4], [true, "pi_1", "succeeded", 3200, "4242"]);
  const c = f.calls[0];
  assert.deepEqual([c.amount, c.currency, c.customer, c.pm, c.companyUuid, c.autoDebit], [3200, "usd", "cus_9", "pm_123", "org-1", true]);
  assert.deepEqual(c.requestOptions, { idempotencyKey: "lic-key-1:card" });
  assert.equal(c.metadata.purpose, "licensing", "the payment webhook leaves it to Licensing");
});

test("stripe: a decline is {ok:false, status:'declined'}; asked again with the SAME key, never a new one", async () => {
  const f = fakeStripe([{ success: false, message: "Failed to list payments: Your card was declined." }, { success: false, message: "Failed to list payments: Your card was declined." }]);
  const g = createStripeGateway({ stripeHelper: f.helper, customerOf: async () => "cus_9" });
  const r = await g.charge(req());
  assert.deepEqual([r.ok, r.status, r.code, r.message], [false, "declined", "card_declined", "Your card was declined."]);
  assert.deepEqual(f.calls.map((c) => c.requestOptions.idempotencyKey), ["lic-key-1:card", "lic-key-1:card"]);
});

test("stripe: a transient failure behind which the charge succeeded is found with the same key", async () => {
  const f = fakeStripe([{ success: false, message: "Failed to list payments: socket hang up" }, { success: true, data: { id: "pi_2", status: "succeeded", amount: 3200 } }]);
  const g = createStripeGateway({ stripeHelper: f.helper, customerOf: async () => "cus_9" });
  const r = await g.charge(req());
  assert.deepEqual([r.ok, r.id], [true, "pi_2"]);
});

test("stripe: 3-D Secure needed -> intent cancelled, declined; no customer / no card -> declined without calling Stripe; keys never echoed", async () => {
  const f = fakeStripe([{ success: true, data: { id: "pi_3", status: "requires_action" } }]);
  const g = createStripeGateway({ stripeHelper: f.helper, customerOf: async () => "cus_9" });
  const r = await g.charge(req());
  assert.deepEqual([r.ok, r.status, r.code], [false, "declined", "requires_action"]);
  assert.ok(f.calls.some((c) => c.op === "cancel" && c.id === "pi_3"));
  const f2 = fakeStripe([]);
  const g2 = createStripeGateway({ stripeHelper: f2.helper, customerOf: async () => null });
  assert.equal((await g2.charge(req())).code, "no_customer");
  assert.equal((await g2.charge(req({ cardId: null }))).code, "no_card");
  assert.equal(f2.calls.length, 0);
  const f3 = fakeStripe([{ success: false, message: "Invalid API Key provided: sk_live_abcDEF123" }, { success: false, message: "Invalid API Key provided: sk_live_abcDEF123" }]);
  const r3 = await createStripeGateway({ stripeHelper: f3.helper, customerOf: async () => "cus_9" }).charge(req());
  assert.ok(!/sk_live_/.test(r3.message), r3.message);
  await assert.rejects(() => g.charge(req({ idempotencyKey: "" })), /idempotencyKey/);
});

test("stripe through the service: a top-up by card credits the wallet once, with the gateway's charge id", async () => {
  const f = fakeStripe([{ success: true, data: { id: "pi_top", status: "succeeded", amount: 5000 } }]);
  const g = createStripeGateway({ stripeHelper: f.helper, customerOf: async () => "cus_9" });
  const w = makeWorld({ gateway: g, taxProvider: noTax });
  const before = w.org().walletCents;
  const k = key();
  assert.equal((await w.svc.topUp(w.owner, { amountCents: 5000, idempotencyKey: k })).ok, true);
  assert.equal((await w.svc.topUp(w.owner, { amountCents: 5000, idempotencyKey: k })).ok, true);
  assert.equal(w.org().walletCents - before, 5000);
  assert.equal(f.calls.filter((c) => c.op === "create").length, 1);
  assert.equal(w.org().payments[0].gatewayRef, "pi_top");
});
