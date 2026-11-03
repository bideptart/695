"use strict";
/* The service against an in-memory DB. Every guide example (7.1-7.7) and every
   owner decision the brief names is proven here. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeWorld, key, RENEWAL } = require("./world.cjs");

const seat = (w, id) => w.org().seats.find((s) => s.id === id);
const sched = (w) => w.org().scheduled.filter((c) => c.status === "scheduled");
const cardCharges = (w) => w.gateway.calls.filter((c) => c.op === "charge");

test("7.1 the monthly bill is the sum of the seats; moving one to AI chat makes $85", async () => {
  const w = makeWorld();
  let q = await w.svc.quote(w.owner, { kind: "bill" });
  assert.equal(q.quote.totalCents, 8000);
  // Rita's seat moves to AI chat agent from next month: the renewal bill uses it.
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "ai-chat", when: "renewal", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  w.setToday(RENEWAL);
  const run = await w.svc.runRenewals(RENEWAL);
  assert.equal(run[0].bill.totalCents, 3 * 2000 + 2500);
});

test("7.2 immediate upgrade: the full $32 from the wallet, not the $12 difference", async () => {
  const w = makeWorld();
  const before = w.org().walletCents;
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(seat(w, "s-rita").planUuid, "bp-pro");
  assert.equal(before - w.org().walletCents, 3200);
  assert.equal(cardCharges(w).length, 0, "plan_change defaults to credits");
  assert.equal(w.org().payments[0].amountCents, 3200);
  assert.equal(w.org().invoices[0].totalCents, 3200);
});

test("7.2 with upgrade_charge = prorated_difference the days left are charged", async () => {
  const w = makeWorld({ today: "2026-10-30" });
  w.org().settings = { upgradeCharge: "prorated_difference" };
  const before = w.org().walletCents;
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(before - w.org().walletCents, Math.round((1200 * 15) / 31));
});

test("7.3 the same change from next month: nothing today, Pro from the renewal at $32", async () => {
  const w = makeWorld();
  const before = w.org().walletCents;
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "renewal", idempotencyKey: key() });
  assert.equal(r.ok, true);
  assert.equal(w.org().walletCents, before);
  assert.equal(seat(w, "s-rita").planUuid, "bp-std");
  const snapSeat = r.snapshot.seats.find((s) => s.id === "s-rita");
  assert.deepEqual(snapSeat.scheduled && [snapSeat.scheduled.toPlanUuid, snapSeat.scheduled.effective], ["bp-pro", RENEWAL]);
});

test("7.4 + owner decision: a downgrade is ALWAYS scheduled for the next billing, nothing charged", async () => {
  const w = makeWorld();
  w.org().seats.find((s) => s.id === "s-rita").planUuid = "bp-pro";
  for (const when of ["now", "renewal"]) {
    const before = w.org().walletCents;
    const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-std", when, idempotencyKey: key() });
    assert.equal(r.ok, true, r.message);
    assert.equal(seat(w, "s-rita").planUuid, "bp-pro", `asked '${when}': plan must not change today`);
    assert.equal(w.org().walletCents, before);
    assert.equal(sched(w).length, 1, "a new choice replaces the old");
    assert.equal(sched(w)[0].effective, RENEWAL);
  }
  // own plan too
  w.org().seats.find((s) => s.id === "s-maya").planUuid = "bp-pro";
  w.org().subscription.mainPlanUuid = "bp-pro";
  const own = await w.svc.changeOwnPlan(w.owner, { toPlanUuid: "bp-std", when: "now", cycle: "MONTHLY", idempotencyKey: key() });
  assert.equal(own.ok, true, own.message);
  assert.equal(seat(w, "s-maya").planUuid, "bp-pro");
  assert.equal(cardCharges(w).length, 0);
  const again = await w.svc.changeOwnPlan(w.owner, { toPlanUuid: "ai-chat", when: "now", cycle: "MONTHLY", idempotencyKey: key() });
  assert.equal(again.code, "conflict", "own plan: a change is already pending");
});

test("7.5 annual: an immediate upgrade charges the whole year of the new plan", async () => {
  const w = makeWorld();
  Object.assign(w.org().subscription, { cycle: "YEARLY", renewal: "2027-03-26" });
  w.org().settings = { pay: { plan_change: "card" } };
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(cardCharges(w)[0].amountCents, 32600);
});

test("7.6 trial: nothing charged at sign-up; first bill on day 14, then Active", async () => {
  const w = makeWorld();
  const o = w.org();
  o.subscription = null;
  o.seats = [];
  const r = await w.svc.signUp(w.owner, { name: "Maya", email: "maya@acme.test", company: "Acme", country: "US", size: "1-10", planUuid: "sell-ess", cycle: "MONTHLY", seats: 2, trial: true, promoCode: "", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  assert.equal(cardCharges(w).length, 0);
  assert.deepEqual(r.snapshot.subscription.trial, { start: "2026-10-14", end: "2026-10-28", firstBill: "2026-10-28" });
  assert.equal(r.snapshot.org.state, "trial");
  assert.equal(r.snapshot.seats.filter((s) => s.personId === "maya").length, 1, "the owner holds a seat");
  const early = await w.svc.runRenewals("2026-10-27");
  assert.equal(early.length, 0);
  const due = await w.svc.runRenewals("2026-10-28");
  assert.equal(due[0].bill.totalCents, 2 * 4500);
  assert.equal(cardCharges(w)[0].amountCents, 9000, "renewal is paid by card by default");
  assert.equal(o.subscription.state, "active");
  assert.equal(o.subscription.renewal, "2026-11-28");
  const noTrial = await w.svc.signUp(w.owner, { planUuid: "ai-chat", cycle: "MONTHLY", seats: 1, trial: true, idempotencyKey: key() });
  assert.equal(noTrial.ok, false);
});

test("7.7 inviting when no seat is free buys one seat, prorated, from the wallet; auto top-up refills first", async () => {
  const w = makeWorld({ today: "2026-10-30" });
  w.org().walletCents = 1000;
  w.org().settings = { autoTopUp: { on: true, belowCents: 0, addCents: 10000 } };
  const r = await w.svc.invite(w.owner, { people: [{ name: "Ann", email: "ann@acme.test" }], role: "agent", locationId: "ny", groupId: null, planUuid: "sell-ess", idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  const price = Math.round((4500 * 15) / 31);
  assert.equal(cardCharges(w)[0].amountCents, 10000, "auto top-up of one step");
  assert.equal(w.org().walletCents, 1000 + 10000 - price);
  const s = w.org().seats.find((x) => x.invitedEmail === "ann@acme.test");
  assert.deepEqual([s.status, s.planUuid], ["invited", "sell-ess"]);
  // a free seat of that plan is used before buying
  await w.svc.revokeInvite(w.owner, s.id);
  const again = await w.svc.invite(w.owner, { people: [{ name: "Bo", email: "bo@acme.test" }], role: "agent", locationId: "ny", groupId: null, planUuid: "sell-ess", idempotencyKey: key() });
  assert.equal(again.ok, true);
  assert.equal(w.org().seats.filter((x) => x.planUuid === "sell-ess").length, 1);
});

test("short credits: refused with how much the wallet has and needs, nothing changes", async () => {
  const w = makeWorld();
  w.org().walletCents = 2000;
  const r = await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() });
  assert.equal(r.ok, false);
  assert.equal(r.code, "short_credits");
  assert.match(r.message, /\$20\.00.*\$32\.00/);
  assert.equal(seat(w, "s-rita").planUuid, "bp-std");
  assert.equal(w.org().walletCents, 2000);
});

test("payer resolution: credits_then_card splits; card-only charges the card; location admin cannot buy", async () => {
  const w = makeWorld();
  w.org().walletCents = 1000;
  w.org().settings = { pay: { seat: "credits_then_card" } };
  const r = await w.svc.buySeats(w.owner, { planUuid: "sell-ess", qty: 1, idempotencyKey: key() });
  assert.equal(r.ok, true, r.message);
  const p = w.org().payments[0];
  assert.deepEqual([p.method, p.creditsCents, p.cardCents], ["credits_and_card", 1000, 3500]);
  assert.equal(w.org().walletCents, 0);
  w.org().settings = { pay: { addon: "card" } };
  const a = await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 2, idempotencyKey: key() });
  assert.equal(a.ok, true, a.message);
  assert.equal(cardCharges(w).slice(-1)[0].amountCents, 3000);
  const la = await w.svc.buySeats(w.locAdmin, { planUuid: "sell-ess", qty: 1, idempotencyKey: key() });
  assert.equal(la.code, "blocked");
});

test("a declined card on credits_then_card gives the credits back", async () => {
  const w = makeWorld();
  w.org().walletCents = 1000;
  w.org().settings = { pay: { seat: "credits_then_card" } };
  w.gateway.declineOrg("org-acme");
  const r = await w.svc.buySeats(w.owner, { planUuid: "sell-ess", qty: 1, idempotencyKey: key() });
  assert.equal(r.code, "declined");
  assert.equal(w.org().walletCents, 1000);
  assert.equal(w.org().seats.length, 4);
});

test("idempotency: the same key never charges or acts twice", async () => {
  const w = makeWorld();
  const k = key("buy");
  const one = await w.svc.buySeats(w.owner, { planUuid: "sell-ess", qty: 2, idempotencyKey: k });
  const wallet = w.org().walletCents;
  const two = await w.svc.buySeats(w.owner, { planUuid: "sell-ess", qty: 2, idempotencyKey: k });
  assert.equal(one.ok && two.ok, true);
  assert.match(two.message, /Already done/);
  assert.equal(w.org().walletCents, wallet);
  assert.equal(w.org().seats.length, 6);
  assert.equal(w.org().payments.length, 1);
  // two concurrent calls with one key
  const k2 = key("topup");
  const [a, b] = await Promise.all([w.svc.topUp(w.owner, { amountCents: 5000, idempotencyKey: k2 }), w.svc.topUp(w.owner, { amountCents: 5000, idempotencyKey: k2 })]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(cardCharges(w).length, 1);
  assert.equal(w.org().walletCents, wallet + 5000);
  // a missing key is refused before anything happens
  assert.equal((await w.svc.buySeats(w.owner, { planUuid: "sell-ess", qty: 1 })).code, "invalid");
  // the gateway itself never charges a key twice
  const g1 = await w.gateway.charge({ orgId: "x", amountCents: 100, cardId: "pm", idempotencyKey: "same-key-1" });
  const g2 = await w.gateway.charge({ orgId: "x", amountCents: 100, cardId: "pm", idempotencyKey: "same-key-1" });
  assert.equal(g1.id, g2.id);
  assert.equal(g2.duplicate, true);
});

test("co-termed: every seat and add-on bought mid-cycle is prorated to the ONE renewal date", async () => {
  const w = makeWorld({ today: "2026-10-24" });
  const left = 21; // 24 Oct -> 14 Nov
  await w.svc.buySeats(w.owner, { planUuid: "bp-pro", qty: 3, idempotencyKey: key() });
  assert.equal(w.org().payments[0].amountCents, Math.round((3 * 3200 * left) / 31));
  await w.svc.buyAddon(w.owner, { addonId: "intl_pool", qty: 2, idempotencyKey: key() });
  assert.equal(w.org().payments[0].amountCents, Math.round((2 * 800 * left) / 31));
  assert.equal(w.org().subscription.renewal, RENEWAL, "buying never moves the renewal date");
  w.setToday(RENEWAL);
  const run = await w.svc.runRenewals(RENEWAL);
  assert.equal(run[0].bill.totalCents, 4 * 2000 + 3 * 3200 + 2 * 800, "next bill: full period for everything");
  assert.equal(w.org().subscription.renewal, "2026-12-14");
});

test("renewal: due scheduled changes are applied BEFORE the bill; repeat run bills nothing", async () => {
  const w = makeWorld();
  await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-pro", when: "renewal", idempotencyKey: key() });
  w.org().seats.find((s) => s.id === "s-noah").planUuid = "bp-pro";
  await w.svc.changePersonPlan(w.owner, { seatId: "s-noah", toPlanUuid: "bp-std", when: "now", idempotencyKey: key() }); // downgrade -> scheduled
  w.setToday(RENEWAL);
  const run = await w.svc.runRenewals(RENEWAL);
  assert.equal(run[0].appliedChanges, 2);
  assert.equal(seat(w, "s-rita").planUuid, "bp-pro");
  assert.equal(seat(w, "s-noah").planUuid, "bp-std");
  assert.equal(run[0].bill.totalCents, 3 * 2000 + 3200);
  assert.equal(cardCharges(w)[0].amountCents, 9200);
  assert.equal(sched(w).length, 0);
  assert.equal((await w.svc.runRenewals(RENEWAL)).length, 0, "nothing is due twice");
  assert.equal(cardCharges(w).length, 1);
});

test("renewal: a failed card puts the account on hold; buying is blocked; a retry uses a new attempt", async () => {
  const w = makeWorld();
  w.gateway.declineOrg("org-acme");
  w.setToday(RENEWAL);
  const run = await w.svc.runRenewals(RENEWAL);
  assert.equal(run[0].held, true);
  assert.equal(w.org().subscription.state, "hold");
  assert.equal(w.org().invoices[0].status, "failed");
  const buy = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key() });
  assert.equal(buy.code, "blocked");
  w.gateway.declineOrg("org-acme", false);
  const retry = await w.svc.simulateRenewal(w.owner);
  assert.equal(retry.ok, true, retry.message);
  assert.equal(w.org().subscription.state, "active");
  assert.equal(w.org().subscription.renewal, "2026-12-14");
});

test("cancel at renewal ends the subscription on that day and bills nothing", async () => {
  const w = makeWorld();
  await w.svc.cancelSubscription(w.owner, true);
  w.setToday(RENEWAL);
  await w.svc.runRenewals(RENEWAL);
  assert.equal(w.org().subscription.state, "cancelled");
  assert.equal(w.org().company.plan_status, "EXPIRED");
  assert.equal(cardCharges(w).length, 0);
});

test("sales-led plans: buying is refused and Talk to sales records a request", async () => {
  const w = makeWorld();
  assert.equal((await w.svc.buySeats(w.owner, { planUuid: "sell-adv", qty: 1, idempotencyKey: key() })).code, "blocked");
  assert.equal((await w.svc.changePersonPlan(w.owner, { seatId: "s-rita", toPlanUuid: "bp-ent", when: "now", idempotencyKey: key() })).code, "blocked");
  const r = await w.svc.talkToSales(w.owner, "sell-adv", "10 seats please");
  assert.equal(r.ok, true);
  assert.equal(r.snapshot.salesRequests[0].planUuid, "sell-adv");
});

test("add-ons: a row the plan does not offer, or missing from the catalogue, is not sold", async () => {
  const w = makeWorld();
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "wfm", qty: 1, idempotencyKey: key() })).code, "blocked");
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "no_such", qty: 1, idempotencyKey: key() })).code, "invalid");
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "bots", qty: 1, idempotencyKey: key() })).code, "blocked");
  const ok = await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 1, idempotencyKey: key() });
  assert.equal(ok.ok, true);
  assert.equal((await w.svc.assignAddon(w.owner, { addonId: "ai_copilot", personIds: ["rita", "daniel"] })).ok, false, "only 1 bought");
  assert.equal((await w.svc.assignAddon(w.owner, { addonId: "ai_copilot", personIds: ["rita"] })).ok, true);
});

test("role scoping: non-owners get showPrices=false and NO money fields", async () => {
  const w = makeWorld();
  await w.svc.buySeats(w.owner, { planUuid: "bp-pro", qty: 1, idempotencyKey: key() });
  const owner = (await w.svc.load(w.owner)).snapshot;
  assert.equal(owner.showPrices, true);
  assert.ok(owner.payments.length > 0 && owner.wallet.balanceCents > 0);
  for (const ctx of [w.locAdmin, w.groupAdmin, w.agent]) {
    const s = (await w.svc.load(ctx)).snapshot;
    assert.equal(s.showPrices, false, ctx.role);
    assert.ok(s.plans.every((p) => Array.isArray(p.cost) && p.cost.length === 0), `${ctx.role}: plan prices`);
    assert.equal(s.wallet.balanceCents, 0);
    assert.deepEqual([s.payments.length, s.invoices.length, s.walletEntries.length, s.cards.length], [0, 0, 0, 0]);
    assert.ok(s.orders.every((o) => o.amountCents === null));
    assert.ok(s.addonCatalogue.every((a) => a.priceCents === null));
    const json = JSON.stringify(s);
    assert.ok(!/original_price|discount_price|"balanceCents":2/.test(json), `${ctx.role}: no price text`);
  }
  const loc = (await w.svc.load(w.locAdmin)).snapshot;
  assert.deepEqual(loc.locations.map((l) => l.id), ["ny"]);
  assert.ok(loc.people.every((p) => p.locationId === "ny"));
  const grp = (await w.svc.load(w.groupAdmin)).snapshot;
  assert.deepEqual(grp.people.map((p) => p.id).sort(), ["noah", "zoe"]);
  const ag = (await w.svc.load(w.agent)).snapshot;
  assert.deepEqual(ag.people.map((p) => p.id), ["rita"]);
  assert.deepEqual(ag.seats.map((s) => s.id), ["s-rita"]);
  assert.deepEqual(ag.plans.map((p) => p.uuid), ["bp-std"]);
  assert.equal((await w.svc.load(w.agent, "other-org")).code, "blocked");
});

test("role permissions: location admin invites into own location only; group admin only agents to own group; agent nothing", async () => {
  const w = makeWorld();
  await w.svc.revokeSeat(w.owner, "s-rita"); // one free bp-std seat
  assert.equal((await w.svc.invite(w.locAdmin, { people: [{ name: "X", email: "x@acme.test" }], role: "agent", locationId: "aus", groupId: null, planUuid: "bp-std", idempotencyKey: key() })).code, "blocked");
  assert.equal((await w.svc.invite(w.locAdmin, { people: [{ name: "X", email: "x@acme.test" }], role: "agent", locationId: "ny", groupId: null, planUuid: "bp-std", idempotencyKey: key() })).ok, true);
  const full = await w.svc.invite(w.locAdmin, { people: [{ name: "Y", email: "y@acme.test" }], role: "agent", locationId: "ny", groupId: null, planUuid: "bp-std", idempotencyKey: key() });
  assert.match(full.message, /Every seat is in use/);
  assert.equal((await w.svc.invite(w.groupAdmin, { people: [{ name: "Z", email: "z@acme.test" }], role: "location_admin", locationId: "aus", groupId: "g-t1", planUuid: "bp-std", idempotencyKey: key() })).code, "blocked");
  assert.equal((await w.svc.topUp(w.agent, { amountCents: 5000, idempotencyKey: key() })).code, "blocked");
  assert.equal((await w.svc.changePersonPlan(w.locAdmin, { seatId: "s-daniel", toPlanUuid: "bp-pro", when: "now", idempotencyKey: key() })).code, "blocked");
});

test("Super Admin is view only and reads every organization", async () => {
  const w = makeWorld();
  const list = await w.svc.organizations(w.superAdmin);
  assert.equal(list.ok, true);
  assert.equal(list.organizations[0].org.id, "org-acme");
  assert.equal(list.organizations[0].showPrices, true);
  const sa = Object.assign({}, w.superAdmin, { orgId: "org-acme" });
  for (const r of [
    await w.svc.buySeats(sa, { planUuid: "bp-std", qty: 1, idempotencyKey: key() }),
    await w.svc.topUp(sa, { amountCents: 5000, idempotencyKey: key() }),
    await w.svc.assignSeat(sa, "s-rita", "zoe"),
    await w.svc.simulateRenewal(sa),
  ]) assert.match(r.message, /view only/);
  assert.equal((await w.svc.organizations(w.owner)).code, "blocked");
});

test("simulateRenewal is refused on a real gateway", async () => {
  const w = makeWorld();
  w.gateway.simulated = false;
  assert.equal((await w.svc.simulateRenewal(w.owner)).code, "blocked");
});

test("setSeatStatus: suspend keeps the seat and its cost; same state invalid; owner's seat refused; scope", async () => {
  const w = makeWorld();
  const r = await w.svc.setSeatStatus(w.owner, "s-rita", "suspended");
  assert.equal(r.ok, true, r.message);
  assert.equal(seat(w, "s-rita").status, "suspended");
  assert.equal(seat(w, "s-rita").personId, "rita");
  assert.equal((await w.svc.quote(w.owner, { kind: "bill" })).quote.totalCents, 8000, "still billed");
  assert.equal((await w.svc.setSeatStatus(w.owner, "s-rita", "suspended")).code, "invalid");
  assert.equal((await w.svc.setSeatStatus(w.owner, "s-maya", "suspended")).code, "blocked");
  assert.equal((await w.svc.setSeatStatus(w.locAdmin, "s-noah", "suspended")).code, "blocked", "Austin is outside NY");
  assert.equal((await w.svc.setSeatStatus(w.locAdmin, "s-rita", "assigned")).ok, true);
  assert.equal((await w.svc.setSeatStatus(w.agent, "s-rita", "suspended")).code, "blocked");
  assert.match((await w.svc.setSeatStatus(Object.assign({}, w.superAdmin, { orgId: "org-acme" }), "s-rita", "suspended")).message, /view only/);
  assert.ok(w.org().activity.some((a) => a.action === "Licence suspended"));
  w.org().subscription.state = "suspended";
  assert.equal((await w.svc.setSeatStatus(w.owner, "s-rita", "suspended")).code, "blocked", "account-state block");
});

test("setPersonRole: owner grants location_admin; location admin cannot; owner's and own role refused; scope", async () => {
  const w = makeWorld();
  const r = await w.svc.setPersonRole(w.owner, "rita", "location_admin");
  assert.equal(r.ok, true, r.message);
  assert.equal(r.snapshot.people.find((p) => p.id === "rita").role, "location_admin");
  assert.equal((await w.svc.setPersonRole(w.owner, "rita", "location_admin")).code, "invalid", "same role");
  assert.equal((await w.svc.setPersonRole(w.owner, "maya", "agent")).code, "blocked");
  assert.equal((await w.svc.setPersonRole(w.locAdmin, "daniel", "agent")).code, "blocked", "own role");
  assert.equal((await w.svc.setPersonRole(w.owner, "rita", "owner")).code, "invalid");
  w.org().people.find((p) => p.id === "rita").role = "AGENT";
  assert.equal((await w.svc.setPersonRole(w.locAdmin, "rita", "location_admin")).code, "blocked");
  assert.equal((await w.svc.setPersonRole(w.locAdmin, "rita", "group_admin")).ok, true);
  assert.equal((await w.svc.setPersonRole(w.locAdmin, "zoe", "group_admin")).code, "blocked", "outside location");
  assert.equal((await w.svc.setPersonRole(w.groupAdmin, "zoe", "agent")).code, "blocked");
  assert.ok(w.org().activity.some((a) => a.action === "Role changed"));
});

test("buyAddon qty is the NEW TOTAL: only the delta is charged (setup fee per added unit); lowering charges nothing, not below assigned", async () => {
  const w = makeWorld({ today: "2026-10-30" });
  w.store._db.catalogue.find((c) => c.key === "ai_copilot").setupFeeCents = 500;
  const before = w.org().walletCents;
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 2, idempotencyKey: key() })).ok, true);
  const first = before - w.org().walletCents;
  assert.equal(first, Math.round((2 * 1500 * 15) / 31) + 2 * 500);
  const mid = w.org().walletCents;
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 3, idempotencyKey: key() })).ok, true);
  assert.equal(mid - w.org().walletCents, Math.round((1500 * 15) / 31) + 500, "one added unit only");
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 3, idempotencyKey: key() })).code, "invalid", "same total");
  await w.svc.assignAddon(w.owner, { addonId: "ai_copilot", personIds: ["rita", "daniel"] });
  assert.equal((await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 1, idempotencyKey: key() })).code, "invalid", "below assigned");
  const wallet = w.org().walletCents;
  const down = await w.svc.buyAddon(w.owner, { addonId: "ai_copilot", qty: 2, idempotencyKey: key() });
  assert.equal(down.ok, true, down.message);
  assert.equal(w.org().walletCents, wallet, "nothing charged or refunded");
  assert.equal(down.snapshot.heldAddons.find((h) => h.addonId === "ai_copilot").qty, 2);
  w.setToday(RENEWAL);
  const run = await w.svc.runRenewals(RENEWAL);
  assert.equal(run[0].bill.totalCents, 4 * 2000 + 2 * 1500, "the renewal bills the lower total");
});

test("invite: a free seat on a plan with no price on a screen can be given to a person; buying one still cannot", async () => {
  const w = makeWorld();
  const base = w.org().seats.find((x) => x.status === "unassigned") || w.org().seats[0];
  w.org().seats.push({ ...base, id: "s-free-ent", planUuid: "bp-ent", status: "unassigned", personId: null, invitedEmail: null, scheduled: null });
  const ok = await w.svc.invite(w.owner, { people: [{ name: "Ann", email: "ann.ent@acme.test" }], role: "agent", locationId: "ny", groupId: null, planUuid: "bp-ent", idempotencyKey: key() });
  assert.equal(ok.ok, true, ok.message);
  assert.equal(seat(w, "s-free-ent").status, "invited");
  const buy = await w.svc.invite(w.owner, { people: [{ name: "Bo", email: "bo.ent@acme.test" }], role: "agent", locationId: "ny", groupId: null, planUuid: "bp-ent", idempotencyKey: key() });
  assert.equal(buy.ok, false);
});

test("payWith: card pays by card whatever the saved setting says; credits is refused when the wallet is short", async () => {
  const w = makeWorld();
  const before = w.org().walletCents;
  const r = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key(), payWith: "card" });
  assert.equal(r.ok, true, r.message);
  assert.equal(w.org().walletCents, before, "the wallet is untouched");
  assert.equal(cardCharges(w).length, 1);
  w.org().walletCents = 0;
  const short = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key(), payWith: "credits" });
  assert.equal(short.ok, false);
  assert.equal(short.code, "short_credits");
});

test("payCardId: a chosen saved card is charged, not the default; a card that is not the company's is refused", async () => {
  const w = makeWorld();
  w.org().cards.push({ id: "pm_card_mc", brand: "mastercard", last4: "4444", expires: "01/30", primary: false });
  const ok = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key(), payWith: "card", payCardId: "pm_card_mc" });
  assert.equal(ok.ok, true, ok.message);
  const charge = cardCharges(w)[0];
  assert.equal(charge.cardId, "pm_card_mc");
  const bad = await w.svc.buySeats(w.owner, { planUuid: "bp-std", qty: 1, idempotencyKey: key(), payWith: "card", payCardId: "pm_not_mine" });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "invalid");
});
