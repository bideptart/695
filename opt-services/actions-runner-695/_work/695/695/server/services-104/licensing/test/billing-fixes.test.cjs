"use strict";
/* 30 Oct 2026 - three faults the owner found on the real site, with the REAL
   695 plan records (test/fixtures/plans-695.json, from the public
   /api/plan/list: 14 rows, MONTHLY / QUARTERLY / SIX_MONTH / YEARLY costs):

   5  Billing & Orders "Orders" / "Billing history" empty for backfilled
      companies: the history lives in `billings`, which the snapshot never read.
   6  Change plan did nothing: the live Ultimate record has no usable price (a
      year cheaper than a month), so every move FROM it was refused ("<to> has
      no price") and the dialog's button stayed off without a word.
   7  Non-owners saw one generic "What's included" line: the store did not
      select the capability columns and the scope removed nothing useful. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { makeWorld, key, LIB } = require("./world.cjs");
const BH = require(path.join(LIB, "billingHistory.js"));
const R = require(path.join(LIB, "rules.js"));
const { createDisabledGateway } = require(path.join(LIB, "gateway.js"));

const REAL = require("./fixtures/plans-695.json");
const P = (name) => REAL.find((p) => p.plan_name === name);
const ULT = P("Ultimate").uuid;
const STD = P("Business phone Standard").uuid;
const PRO = P("Business phone Pro").uuid;
const SELL = P("Sell Essentials").uuid;
const SUP_ADV = P("Support Advanced").uuid; // sales-led

/* A backfilled company as the real site has it: seats carry plan_uuid, the
   owner's seat on the main plan, credits pay plan changes, no card path. */
function realWorld({ main = ULT, ritaPlan = main, walletCents = 23500, billingRows = [], state = "active", gateway } = {}) {
  return makeWorld({
    plans: REAL,
    gateway: gateway || createDisabledGateway(),
    org: {
      subscription: { cycle: "MONTHLY", renewal: "2026-11-14", cancelAtRenewal: false, trialStart: null, trialEnd: null, state, mainPlanUuid: main, pendingCycle: null, renewalAttempts: 0 },
      settings: { pay: { plan_change: "credits" } },
      seats: [
        { id: "s-maya", personId: "maya", planUuid: main, status: "assigned", boughtAt: "2026-09-14" },
        { id: "s-daniel", personId: "daniel", planUuid: main, status: "assigned", boughtAt: "2026-09-14" },
        { id: "s-rita", personId: "rita", planUuid: ritaPlan, status: "assigned", boughtAt: "2026-09-14" },
        { id: "s-noah", personId: "noah", planUuid: SELL, status: "assigned", boughtAt: "2026-09-14" },
      ],
      walletCents,
      cards: [],
      billingRows,
    },
  });
}

/* --------------------------------------------------------------- item 6 */

test("6: the real Ultimate record has no usable price; moves FROM it are 'from_unpriced', TO it 'unpriced'", () => {
  assert.equal(R.seatPrice(P("Ultimate"), "MONTHLY"), null);
  assert.equal(R.classifyChange(P("Ultimate"), P("Business phone Pro"), "MONTHLY"), "from_unpriced");
  assert.equal(R.classifyChange(P("Business phone Pro"), P("Ultimate"), "MONTHLY"), "unpriced");
  assert.equal(R.classifyChange(P("Business phone Standard"), P("Business phone Pro"), "MONTHLY"), "upgrade");
  assert.equal(R.classifyChange(P("Business phone Pro"), P("Business phone Standard"), "YEARLY"), "downgrade");
  assert.equal(R.classifyChange(P("Business phone Pro"), P("Support Advanced"), "MONTHLY"), "sales");
  const q = R.quotePlanChange({ from: P("Ultimate"), to: P("Business phone Pro"), cycle: "MONTHLY", when: "now", today: "2026-10-14", renewal: "2026-11-14", policy: { upgradeCharge: "full_price", taxRate: 0 } });
  assert.deepEqual([q.kind, q.scheduled, q.effective, q.charge.totalCents, q.oldPeriodCents, q.newPeriodCents, q.whenOptions.length], ["from_unpriced", true, "2026-11-14", 0, null, 3200, 0]);
});

test("6: owner moves a seat off Ultimate: scheduled for the renewal, nothing charged (was refused)", async () => {
  const w = realWorld();
  for (const when of ["now", "renewal"]) {
    const before = w.org().walletCents;
    const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: PRO, when, idempotencyKey: key() });
    assert.equal(r.ok, true, r.message);
    assert.match(r.message, /moves to Business phone Pro on 2026-11-14\. Nothing is charged today/);
    assert.equal(w.org().walletCents, before);
    const s = r.snapshot.seats.find((x) => x.id === "s-rita");
    assert.equal(s.planUuid, ULT, "keeps Ultimate until the renewal");
    assert.deepEqual([s.scheduled.toPlanUuid, s.scheduled.effective], [PRO, "2026-11-14"]);
    assert.ok(Array.isArray(r.snapshot.orders) && typeof r.message === "string", "the {ok,message,snapshot} shape the client reads");
  }
});

test("6: refusals say why - moving TO Ultimate, to a sales-led plan, on hold, by a non-owner", async () => {
  const w = realWorld({ main: STD });
  let r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: ULT, when: "now", idempotencyKey: key() });
  assert.deepEqual([r.ok, r.code], [false, "invalid"]);
  assert.match(r.message, /Ultimate has no price on the monthly billing cycle/);
  r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: SUP_ADV, when: "now", idempotencyKey: key() });
  assert.deepEqual([r.ok, r.code], [false, "blocked"]);
  assert.match(r.message, /sold through sales/);
  r = await w.svc.changePersonPlan(w.locAdmin, { seatId: "s-rita", toPlanUuid: PRO, when: "now", idempotencyKey: key() });
  assert.deepEqual([r.ok, r.code], [false, "blocked"]);
  const h = realWorld({ main: STD, state: "hold" });
  r = await h.svc.changePersonPlan(h.owner, { seatId: "s-rita", toPlanUuid: PRO, when: "now", idempotencyKey: key() });
  assert.deepEqual([r.ok, r.code], [false, "blocked"]);
  assert.match(r.message, /past due/);
});

test("6: immediate upgrade is charged in full from credits; a short wallet is refused with 'Add credits', the card never used", async () => {
  const short = realWorld({ main: STD, walletCents: 1000 });
  let r = await short.svc.changePersonPlan(short.owner, { seatId: "s-rita", toPlanUuid: PRO, when: "now", idempotencyKey: key() });
  assert.deepEqual([r.ok, r.code], [false, "short_credits"]);
  assert.match(r.message, /The wallet has \$10\.00; this change needs \$32\.00\. Add credits under Billing › Credit & payment/);
  assert.equal(short.org().walletCents, 1000);
  assert.equal(short.org().seats.find((s) => s.id === "s-rita").planUuid, STD);

  const w = realWorld({ main: STD });
  r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: PRO, when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(23500 - w.org().walletCents, 3200, "full price of Pro, from credits, card payments off");
  assert.equal(w.org().seats.find((s) => s.id === "s-rita").planUuid, PRO);
  /* the downgrade back: only at the next billing, nothing charged, whatever `when` says */
  const before = w.org().walletCents;
  r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: STD, when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().walletCents, before);
  assert.equal(w.org().seats.find((s) => s.id === "s-rita").planUuid, PRO);
});

test("6: a seat whose plan is no longer listed still moves (at the renewal, nothing charged)", async () => {
  const w = realWorld({ main: STD, ritaPlan: "plan-retired-0001" });
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: PRO, when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().walletCents, 23500);
  const q = await w.svc.quote(w.owner, { kind: "plan_change", seatId: "s-rita", toPlanUuid: PRO, when: "now" });
  assert.equal(q.ok, true);
  assert.equal(q.quote.kind, "from_unpriced");
});

test("6: the owner changes their own plan off Ultimate", async () => {
  const w = realWorld();
  const r = await w.svc.changeOwnPlan(w.owner, { toPlanUuid: PRO, when: "now", cycle: "MONTHLY", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().walletCents, 23500);
});

/* --------------------------------------------------------------- item 7 */

test("7: every role's snapshot keeps the capability columns of its plans, and no money", async () => {
  const w = realWorld({ main: STD, ritaPlan: SELL });
  const owner = (await w.svc.load(w.owner)).snapshot;
  for (const ctx of [w.locAdmin, w.groupAdmin, w.agent]) {
    const s = (await w.svc.load(ctx)).snapshot;
    assert.equal(s.showPrices, false);
    for (const p of s.plans) {
      const full = owner.plans.find((x) => x.uuid === p.uuid);
      assert.deepEqual(p.cost, [], `${ctx.role}: ${p.plan_name} cost removed`);
      for (const k of ["credits", "per_gb_price", "tollfree_rates", "ai_call_rate", "ai_message_rate"]) assert.equal(k in p, false, `${ctx.role}: ${k} removed`);
      for (const k of ["pricing_bullets", "free_calls", "free_sms", "did_count", "free_storage", "call_countries", "did_number_type", "description", "features", "product_line", "billing_model"]) {
        assert.deepEqual(p[k], full[k], `${ctx.role}: ${p.plan_name}.${k} kept`);
      }
      assert.equal(p.price_free, false, "no real plan is free");
    }
    if (ctx.role === "agent") {
      assert.deepEqual(s.plans.map((p) => p.uuid).sort(), [SELL, STD].sort(), "agent: own plan + main plan");
    }
  }
  assert.ok(Array.isArray(owner.plans.find((p) => p.uuid === STD).pricing_bullets));
  assert.equal(owner.plans.find((p) => p.uuid === ULT).credits, "20.0000", "the owner keeps the money columns");
});

/* --------------------------------------------------------------- item 5 */

const C = "org-acme";
const row = (o) => Object.assign({ company_uuid: C, plan_uuid: "0", mode: "Credit Card", desc: null, amount: 0, total_amount: 0, total_license: 1, status: "Completed", charge_token: null, refund_amount: 0, tax_amount: 0 }, o);
const BILLINGS = [
  row({ id: 1, uuid: "b-0001-aaaa", bill_no: "171000000001", plan_uuid: STD, type: "Plan Payment", desc: "Plan purchased", amount: 20, total_amount: 20, total_license: 3, paid_date: "2026-07-14", created_at: "2026-07-14T09:00:00.000Z", last_four_digit: "4242" }),
  row({ id: 2, uuid: "b-0002-bbbb", bill_no: "171000000002", plan_uuid: STD, type: "Plan Renew", desc: "Plan renewed", amount: 60, total_amount: 64.8, tax_amount: 4.8, start_date: "2026-08-14", renewal_date: "2026-09-14", paid_date: "2026-08-14", created_at: "2026-08-14T00:15:00.000Z" }),
  row({ id: 3, uuid: "b-0003-cccc", bill_no: "171000000003", type: "Account Refill", desc: "Fund top-up", amount: 50, total_amount: 50, paid_date: "2026-08-20", created_at: "2026-08-20T10:00:00.000Z" }),
  row({ id: 4, uuid: "b-0004-dddd", bill_no: "171000000004", type: "DID Purchase", mode: "Wallet", desc: "DID +1 512 555 0100", amount: 2.5, total_amount: 2.5, paid_date: "2026-08-21", created_at: "2026-08-21T10:00:00.000Z" }),
  row({ id: 5, uuid: "b-0005-eeee", bill_no: "171000000005", type: "Plan Payment", amount: 0, total_amount: 0, status: "Failed", paid_date: "2026-09-14", created_at: "2026-09-14T00:02:00.000Z" }),
  row({ id: 6, uuid: "b-0006-ffff", bill_no: "171000000006", type: "Balance Deduct", amount: 0.4, total_amount: 0.4, created_at: "2026-09-15T10:00:00.000Z" }),
  row({ id: 7, uuid: "b-0007-gggg", bill_no: "171000000007", type: "Add-on Purchase", desc: "AI Copilot", amount: 15, total_amount: 15, status: "Refunded", refund_amount: 15, paid_date: "2026-09-16", created_at: "2026-09-16T10:00:00.000Z" }),
  row({ id: 8, uuid: "b-0008-hhhh", bill_no: "171000000008", type: "License Purchase", desc: "Licensing: 1 × seat", amount: 20, total_amount: 20, charge_token: "lic-pay-1", created_at: "2026-09-17T10:00:00.000Z" }),
];

test("5: billings rows -> orders, invoices, payments: newest first, cents, statuses, linked, nothing invented", () => {
  const h = BH.mapBillings(BILLINGS, { planNames: new Map([[STD, "Business phone Standard"]]), licensingPaymentIds: new Set(["lic-pay-1"]) });
  assert.deepEqual(h.orders.map((o) => o.id), ["ORD-171000000007", "ORD-171000000005", "ORD-171000000004", "ORD-171000000002", "ORD-171000000001"]);
  assert.deepEqual(h.payments.map((p) => p.id), ["PAY-171000000007", "PAY-171000000005", "PAY-171000000004", "PAY-171000000003", "PAY-171000000002", "PAY-171000000001"], "top-up = payment only; deduction and the mirror left out");
  const renew = h.invoices.find((i) => i.id === "INV-171000000002");
  assert.deepEqual([renew.subtotalCents, renew.taxCents, renew.totalCents, renew.status, renew.paidAt, renew.period, renew.at], [6000, 480, 6480, "paid", "2026-08-14", "2026-08-14 to 2026-09-14", "2026-08-14T00:15:00.000Z"]);
  assert.equal(renew.lines[0].label, "Plan renewal · Business phone Standard");
  const ro = h.orders.find((o) => o.id === "ORD-171000000002");
  assert.deepEqual([ro.kind, ro.status, ro.amountCents, ro.typeLabel, ro.source], ["renewal", "completed", 6480, "Plan renewal", "billings"]);
  assert.match(h.orders.find((o) => o.id === "ORD-171000000001").summary, /Plan purchase · Business phone Standard — Plan purchased \(3 licences\)/);
  const did = h.orders.find((o) => o.id === "ORD-171000000004");
  assert.deepEqual([did.kind, did.typeLabel], ["addon", "Phone number"]);
  assert.equal(h.payments.find((p) => p.id === "PAY-171000000004").method, "credits");
  const failed = h.invoices.find((i) => i.id === "INV-171000000005");
  assert.deepEqual([failed.status, failed.paidAt, failed.totalCents], ["failed", null, 0]);
  assert.equal(h.orders.find((o) => o.id === "ORD-171000000005").status, "cancelled");
  const ref = h.payments.find((p) => p.id === "PAY-171000000007");
  assert.deepEqual([ref.status, ref.refundedCents], ["refunded", 1500]);
  assert.equal(h.invoices.find((i) => i.id === "INV-171000000007").status, "void");
  const pay1 = h.payments.find((p) => p.id === "PAY-171000000001");
  assert.deepEqual([pay1.orderId, pay1.invoiceId, pay1.method, pay1.cardLast4, pay1.amountCents], ["ORD-171000000001", "INV-171000000001", "card", "4242", 2000]);
  /* a desc starting "Licensing:" with a charge token is a mirror even when the payment id is unknown */
  assert.equal(BH.isMirror(BILLINGS[7], new Set()), true);
});

test("5: the owner's snapshot shows the real history; licensing purchases are not listed twice", async () => {
  const w = realWorld({ main: STD, billingRows: BILLINGS.slice(0, 7) });
  let s = (await w.svc.load(w.owner)).snapshot;
  assert.equal(s.orders.length, 5);
  assert.equal(s.invoices.length, 5);
  assert.equal(s.payments.length, 6);
  assert.ok(s.orders.every((o, i, a) => i === 0 || a[i - 1].at >= o.at), "newest first");
  /* a licensing purchase now: its own rows once, its billings mirror skipped */
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: PRO, when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().billingRows.length, 8, "mirror written to billings");
  s = r.snapshot;
  assert.equal(s.orders.length, 6);
  assert.equal(s.payments.length, 7);
  assert.equal(s.invoices.length, 6);
  assert.equal(s.orders[0].source, "licensing");
  assert.equal(s.payments.filter((p) => p.amountCents === 3200).length, 1);
  /* Location Admin: orders without amounts; Group Admin and Agent: none; no payments/invoices for any of them */
  const la = (await w.svc.load(w.locAdmin)).snapshot;
  assert.equal(la.orders.length, 6);
  assert.ok(la.orders.every((o) => o.amountCents === null));
  assert.deepEqual([la.payments.length, la.invoices.length], [0, 0]);
  for (const ctx of [w.groupAdmin, w.agent]) {
    const x = (await w.svc.load(ctx)).snapshot;
    assert.deepEqual([x.orders.length, x.payments.length, x.invoices.length], [0, 0, 0]);
  }
});

test("5: a company with no billings and no licensing rows still answers empty lists", async () => {
  const w = realWorld({ main: STD });
  const s = (await w.svc.load(w.owner)).snapshot;
  assert.deepEqual([s.orders, s.invoices, s.payments], [[], [], []]);
});
