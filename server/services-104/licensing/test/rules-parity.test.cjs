"use strict";
/* The same cases as src/lib/licensing/rules.test.ts, against the JS port. If
   one of these fails, the server and the screens disagree about money. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { LIB } = require("./world.cjs");
const R = require(path.join(LIB, "rules.js"));

const plan = (uuid, name, month, year, extra = {}) => Object.assign({ uuid, plan_name: name, cost: [{ type: "MONTHLY", original_price: month }].concat(year === null ? [] : [{ type: "YEARLY", original_price: year }]) }, extra);
const standard = plan("bp-std", "Business phone Standard", 20, 204);
const pro = plan("bp-pro", "Business phone Pro", 32, 326);
const sell = plan("sell-ess", "Sell Essentials", 45, 420, { product_line: "SELL" });
const chat = plan("ai-chat", "AI chat agent", 25, 255, { product_line: "AI" });
const sellAdv = plan("sell-adv", "Sell Advanced", 99, 1020, { product_line: "SELL", sales_led: 1 });
const enterprise = plan("bp-ent", "Business phone Enterprise", 0, null, { billing_model: "QUOTE" });
const policy = (over = {}) => Object.assign({}, R.DEFAULT_POLICY, over);
const TODAY = "2026-10-14";
const RENEWAL = "2026-11-14";

test("7.1 the monthly bill is the sum of seats at their own plan price", () => {
  const four = ["a", "b", "c", "d"].map((seatId) => ({ seatId, plan: standard }));
  assert.equal(R.buildBill(four, [], "MONTHLY", 0).totalCents, 8000);
  const mixed = four.slice(0, 3).concat([{ seatId: "d", plan: chat }]);
  assert.equal(R.buildBill(mixed, [], "MONTHLY", 0).totalCents, 3 * 2000 + 2500);
});

test("bill adds add-ons and tax, and never bills an unpriced seat as zero", () => {
  const bill = R.buildBill([{ seatId: "a", plan: standard }, { seatId: "x", plan: enterprise }], [{ addonId: "intl", name: "Intl", qty: 2, unitCents: 800 }], "MONTHLY", 0.0825);
  assert.deepEqual(bill.unpriced, ["x"]);
  assert.equal(bill.subtotalCents, 3600);
  assert.equal(bill.taxCents, Math.round(3600 * 0.0825));
});

test("annual price is the yearly total, shown per month as a twelfth", () => {
  const p = R.seatPrice(pro, "YEARLY");
  assert.equal(p.periodCents, 32600);
  assert.equal(p.perMonthCents, 2717);
  assert.equal(R.seatPrice(enterprise, "MONTHLY"), null);
});

test("the discount rule matches pricing-cards priceView (discount_enabled -> discount_price)", () => {
  const disc = { uuid: "d", plan_name: "D", cost: [{ type: "MONTHLY", original_price: 20, discount_enabled: true, discount_price: 15 }] };
  assert.equal(R.seatPrice(disc, "MONTHLY").periodCents, 1500);
  const off = { uuid: "d", plan_name: "D", cost: [{ type: "MONTHLY", original_price: 20, discount_enabled: false, discount_price: 15 }] };
  assert.equal(R.seatPrice(off, "MONTHLY").periodCents, 2000);
  const asText = { uuid: "t", plan_name: "T", cost: JSON.stringify([{ type: "MONTHLY", original_price: "20" }]) };
  assert.equal(R.seatPrice(asText, "MONTHLY").periodCents, 2000, "plans.cost is a TEXT column holding JSON");
});

test("7.2 an immediate upgrade charges the full new price, not the difference", () => {
  const q = R.quotePlanChange({ from: standard, to: pro, cycle: "MONTHLY", when: "now", today: TODAY, renewal: RENEWAL, policy: policy() });
  assert.equal(q.kind, "upgrade");
  assert.equal(q.charge.totalCents, 3200);
  assert.equal(q.scheduled, false);
});

test("7.2 under prorated_difference only the days left are charged", () => {
  assert.equal(R.cycleBounds(RENEWAL, "MONTHLY").days, 31);
  const mid = R.quotePlanChange({ from: standard, to: pro, cycle: "MONTHLY", when: "now", today: "2026-10-30", renewal: RENEWAL, policy: policy({ upgradeCharge: "prorated_difference" }) });
  assert.equal(mid.charge.totalCents, Math.round((1200 * 15) / 31));
});

test("7.3 an upgrade from next month charges nothing today", () => {
  const q = R.quotePlanChange({ from: standard, to: pro, cycle: "MONTHLY", when: "renewal", today: TODAY, renewal: RENEWAL, policy: policy() });
  assert.deepEqual([q.charge.totalCents, q.scheduled, q.effective], [0, true, RENEWAL]);
});

test("7.4 a downgrade is ALWAYS at the next billing with nothing charged", () => {
  for (const when of ["now", "renewal"]) {
    const q = R.quotePlanChange({ from: pro, to: standard, cycle: "MONTHLY", when, today: TODAY, renewal: RENEWAL, policy: policy() });
    assert.deepEqual([q.kind, q.scheduled, q.effective, q.charge.totalCents, q.whenOptions.length], ["downgrade", true, RENEWAL, 0, 0]);
  }
  assert.equal(R.classifyChange(pro, plan("o", "O", 32, 326), "MONTHLY"), "downgrade");
});

test("7.5 an immediate upgrade on an annual subscription charges the whole year", () => {
  assert.equal(R.quotePlanChange({ from: standard, to: pro, cycle: "YEARLY", when: "now", today: TODAY, renewal: "2027-03-26", policy: policy() }).charge.totalCents, 32600);
});

test("sales-led and quote plans cannot be moved to; same plan refused", () => {
  assert.equal(R.classifyChange(sell, sellAdv, "MONTHLY"), "sales");
  assert.equal(R.classifyChange(standard, enterprise, "MONTHLY"), "sales");
  assert.equal(R.classifyChange(pro, pro, "MONTHLY"), "same");
});

test("tax is added at the company rate", () => {
  const q = R.quotePlanChange({ from: standard, to: pro, cycle: "MONTHLY", when: "now", today: TODAY, renewal: RENEWAL, policy: policy({ taxRate: 0.0825 }) });
  assert.equal(q.charge.totalCents, 3200 + Math.round(3200 * 0.0825));
});

test("7.7 a seat bought part-way through is prorated to the shared renewal date", () => {
  assert.equal(R.quoteSeats(sell, 1, "MONTHLY", "2026-10-14", RENEWAL, policy()).charge.subtotalCents, 4500);
  const half = R.quoteSeats(sell, 1, "MONTHLY", "2026-10-30", RENEWAL, policy());
  assert.equal(half.charge.subtotalCents, Math.round((4500 * 15) / 31));
  assert.equal(half.nextBill, RENEWAL);
  assert.equal(R.quoteSeats(enterprise, 1, "MONTHLY", TODAY, RENEWAL, policy()), null);
  assert.equal(R.quoteSeats(sell, 0, "MONTHLY", TODAY, RENEWAL, policy()), null);
});

test("7.6 a free trial ends after the trial days and the first bill is that day", () => {
  assert.deepEqual(R.startTrial("2026-10-14", 14), { start: "2026-10-14", end: "2026-10-28", firstBill: "2026-10-28" });
});

test("month arithmetic clamps to the end of a short month", () => {
  assert.equal(R.addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(R.addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(R.addMonths("2026-11-14", -1), "2026-10-14");
});

test("payment resolution: credits, card, split, card minimum", () => {
  const short = R.resolvePayment(4500, "credits", 2000);
  assert.deepEqual([short.ok, short.shortByCents], [false, 2500]);
  assert.equal(R.resolvePayment(4500, "card", 99999).cardCents, 4500);
  const split = R.resolvePayment(4500, "credits_then_card", 3000);
  assert.deepEqual([split.creditsCents, split.cardCents, split.source], [3000, 1500, "credits_and_card"]);
  const p = R.resolvePayment(4500, "credits_then_card", 4480);
  assert.equal(p.creditsCents + p.cardCents, 4500);
  assert.ok(p.cardCents >= 51);
  assert.equal(R.resolvePayment(0, "credits", 0).source, "none");
});

test("auto top-up buys whole steps", () => {
  assert.equal(R.topUpNeeded(4500, 2000, 10000), 10000);
  assert.equal(R.topUpNeeded(25000, 0, 10000), 30000);
  assert.equal(R.topUpNeeded(4500, 9000, 10000), 0);
});

test("scheduled changes and add-on availability", () => {
  let list = R.replaceScheduled([], { seatId: "s1", toPlanUuid: "bp-pro", effective: RENEWAL });
  list = R.replaceScheduled(list, { seatId: "s1", toPlanUuid: "bp-std", effective: RENEWAL });
  assert.equal(list.length, 1);
  assert.equal(R.dueChanges(list, "2026-11-13").length, 0);
  assert.equal(R.addonAvailability({ purchasable: true, priceCents: 1500 }, { state: "NOT_AVAILABLE" }), "not_offered");
  assert.equal(R.addonAvailability({ purchasable: true, priceCents: null }, null), "contact_sales");
  assert.equal(R.addonAvailability({ purchasable: false, priceCents: 1500 }, null), "not_on_sale");
  assert.equal(R.addonAvailability({ purchasable: true, priceCents: null }, { state: "ADD_ON", overridePriceCents: 0 }), "contact_sales", "override 0 is not free");
  assert.equal(R.addonAvailability({ purchasable: true, priceCents: 1500 }, { state: "ADD_ON", overridePriceCents: 0 }), "ok");
});
