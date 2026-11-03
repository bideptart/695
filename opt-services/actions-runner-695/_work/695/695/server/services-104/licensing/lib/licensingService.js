"use strict";
/* Licensing service: every method of the LicensingApi interface
   (src/lib/licensing/types.ts), the Super Admin read, and the renewal.

   It decides; it does not know about HTTP or SQL. It is given
     store    the data layer (store.memory.js in tests, store.sequelize.js live)
     gateway  the card gateway (gateway.simulated.js until a real driver exists)
     clock    () => 'YYYY-MM-DD' (UTC day), now: () => ISO timestamp
   and every money and date answer comes from ./rules (the port of rules.ts).

   ctx (who is asking) = { orgId, personId, role, actorName,
                           locationIds: string[] | null,   null = every location
                           groupIds:    string[] | null }
   role is one of owner | location_admin | group_admin | agent | super_admin.

   Owner decisions built in (docs/LICENSING-CONTRACT.md §1):
     - one renewal day per organization; seats and add-ons bought mid-cycle are
       prorated to it;
     - a downgrade (own plan or anyone's) is ALWAYS scheduled for the next
       billing and charges nothing;
     - an immediate upgrade is charged per settings.upgradeCharge;
     - who pays each kind of charge is settings.pay[kind];
     - every charge carries an idempotency key; repeating a key never charges
       again and never repeats the action;
     - Super Admin is view only. */

const R = require("./rules");
const CARD_PAYMENTS_OFF = "Card payments are not switched on yet. Add funds under Billing > Credit & payment, then pay from credits.";
const LC = require("./lifecycle");
const BH = require("./billingHistory");

const ROLES = ["owner", "location_admin", "group_admin", "agent", "super_admin"];
const PERSON_ROLES = ["owner", "location_admin", "group_admin", "agent"];
const KEY_RE = /^[A-Za-z0-9._:-]{8,100}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SEATS_PER_ORDER = 1000;

const DEFAULT_SETTINGS = Object.freeze({
  upgradeCharge: "full_price",
  pay: R.DEFAULT_PAY_POLICY,
  trialDays: 14,
  taxRate: 0,
  autoTopUp: { on: false, belowCents: 0, addCents: 10000 },
  topUpSteps: [5000, 10000, 25000],
  /* Plan-expiry lifecycle (owner decision 28 Oct 2026, lib/lifecycle.js):
     hold_grace_days is the PAST-DUE grace = the day the company is restricted
     (default 7); suspend 30, close 60, release 90; trial numbers 14, trial
     data 30; notices -7/-3/-1 and past-due days 0/3/7. All per company. */
  ...LC.DEFAULT_LIFECYCLE,
});

/** What companies must say for a subscription: lib/lifecycle.js companyFields
    (written in the same transaction as every change; INACTIVE kept by the store). */
function deriveCompany(sub, seats, settings) {
  return LC.companyFields(sub, seats, settings);
}

/** users.role (system role, see helpers/roleGuard) -> licensing role. */
function roleFromSystem(systemRole) {
  switch (String(systemRole || "").toUpperCase()) {
    case "ADMIN": return "owner";
    case "MANAGER": return "location_admin";
    case "SUB-ADMIN": return "group_admin";
    case "SUPERVISOR":
    case "AGENT": return "agent";
    default: return null;
  }
}
/** licensing role -> users.role, for an invitation. */
function systemFromRole(role) {
  return { owner: "ADMIN", location_admin: "MANAGER", group_admin: "SUB-ADMIN", agent: "AGENT" }[role] || null;
}

const fail = (code, message) => ({ ok: false, code, message });
const fmt = R.formatCents;

function createLicensingService(deps) {
  const store = deps.store;
  const gateway = deps.gateway;
  const clock = deps.clock || (() => new Date().toISOString().slice(0, 10));
  const now = deps.now || (() => new Date().toISOString());
  const notifier = Object.assign({ inviteSent: async () => {}, lifecycleNotice: async () => {} }, deps.notifier || {});
  /* Tax. On the simulated gateway: settings.taxRate. On a real gateway: the
     same Stripe Tax calculation today's renewals use (lib/tax.stripe.js,
     company address); settings.taxRate is then ignored. A tax that cannot be
     calculated stops the charge - it is never silently 0. */
  const taxProvider = deps.taxProvider || null;
  const NOTICES = require("./notices");
  const mailer = deps.mailer || null;

  /* ------------------------------------------------------------ state */

  async function loadState(orgId, auth) {
    const [org, sub, rawSettings, plans, catalogue, overrides, people, locations, groups, seats, scheduled, held, assignments, wallet, cards] = await Promise.all([
      store.getOrg(orgId), store.getSubscription(orgId), store.getSettings(orgId), store.listPlans(), store.listCatalogue(), store.listOverrides(),
      store.listPeople(orgId), store.listLocations(orgId), store.listGroups(orgId, auth), store.listSeats(orgId), store.listScheduled(orgId),
      store.listHeldAddons(orgId), store.listAddonAssignments(orgId), store.walletBalance(orgId), store.listCards(orgId),
    ]);
    if (!org) return null;
    const settings = Object.assign({}, DEFAULT_SETTINGS, rawSettings || {});
    settings.pay = Object.assign({}, R.DEFAULT_PAY_POLICY, (rawSettings && rawSettings.pay) || {});
    settings.autoTopUp = Object.assign({}, DEFAULT_SETTINGS.autoTopUp, (rawSettings && rawSettings.autoTopUp) || {});
    if (!Array.isArray(settings.topUpSteps)) settings.topUpSteps = DEFAULT_SETTINGS.topUpSteps.slice();
    ["upgradeCharge", "trialDays", "taxRate", "holdGraceDays", "suspendDay", "closeDay", "releaseDay", "finalNoticeDays", "trialNumbersDay", "trialDataDay", "noticeDays", "pastDueNoticeDays"].forEach((k) => { if (settings[k] === undefined || settings[k] === null) settings[k] = DEFAULT_SETTINGS[k]; });
    const planBy = new Map(plans.map((p) => [p.uuid, p]));
    const lifecycle = (await store.getLifecycle(orgId)) || { exempt: false, graceExtensionDays: 0 };
    return { lifecycle, org, sub, settings, plans, planBy, catalogue, overrides, people, locations, groups, seats, scheduled, held, assignments, wallet, cards };
  }

  const policyOf = (st) => ({ upgradeCharge: st.settings.upgradeCharge, pay: st.settings.pay, taxRate: Number(st.settings.taxRate) || 0, trialDays: st.settings.trialDays });
  const seatPlanUuid = (st, seat) => seat.planUuid || (st.sub && st.sub.mainPlanUuid) || null;
  const seatPlan = (st, seat) => st.planBy.get(seatPlanUuid(st, seat)) || null;
  /* The plan a seat moves FROM. A seat whose plan is no longer listed (deleted,
     inactive or a custom plan) still moves: it is read as an unpriced plan, so
     the change waits for the next billing and charges nothing (rules
     "from_unpriced"). Null only when the seat has no plan at all. */
  const seatFromPlan = (st, seat) => {
    const p = seatPlan(st, seat);
    if (p) return p;
    const id = seatPlanUuid(st, seat);
    return id ? { uuid: id, plan_name: "its current plan", cost: [] } : null;
  };
  const personBy = (st, id) => st.people.find((p) => p.id === id) || null;
  const seatOfPerson = (st, personId) => st.seats.find((s) => s.personId === personId && s.status !== "revoked") || null;
  const ownerSeat = (st) => seatOfPerson(st, st.org.ownerPersonId);
  const mainPlan = (st) => (st.sub && st.planBy.get(st.sub.mainPlanUuid)) || null;
  const cycleOf = (st) => (st.sub && st.sub.cycle) || "MONTHLY";
  /* Only the primary card is ever charged, as today's renewal does
     (CronController: Card.findOne({ is_primary: 1 })); no fallback. */
  const primaryCard = (st) => st.cards.find((c) => c.primary && c.id) || null;
  const nameOf = (p) => (p ? p.name || p.email : "someone");
  const planName = (p) => (p ? p.plan_name : "an unknown plan");
  const inTrial = (st) => !!(st.sub && st.sub.state === "trial");
  const groupOf = (st, personId) => st.groups.find((g) => (g.memberIds || []).includes(personId)) || null;

  const catalogueRow = (st, key) => st.catalogue.find((c) => c.key === key) || null;
  const overrideFor = (st, row, planUuid) => {
    const o = st.overrides.find((x) => x.addonUuid === row.uuid && x.planUuid === planUuid);
    return o ? { state: o.state, overridePriceCents: o.overridePriceCents } : null;
  };
  const addonState = (st, row, plan) => R.addonAvailability(row, plan ? overrideFor(st, row, plan.uuid) : null);
  /** Monthly unit price of an add-on on a plan, in cents, or null. */
  /* An ADD_ON override price of 0 or none falls back to the catalogue price:
     free only through state INCLUDED (rules.addonAvailability agrees). */
  const addonUnitCents = (st, row, plan) => {
    const o = plan ? overrideFor(st, row, plan.uuid) : null;
    if (o && o.state === "INCLUDED") return 0;
    if (o && Number(o.overridePriceCents) > 0) return o.overridePriceCents;
    return row.priceCents;
  };
  /* Tax is OFF unless LICENSING_TAX=stripe (owner decision 28 Oct 2026: no tax for
     now, amounts are worked out without it). Off = settings.taxRate, which is 0
     by default, on a real gateway too. */
  const realTax = () => !gateway.simulated && String(process.env.LICENSING_TAX || "").toLowerCase() === "stripe";
  /** Subtotal -> {subtotalCents, taxCents, totalCents}. */
  async function priced(st, subtotalCents, reference) {
    if (subtotalCents <= 0) return R.withTax(0, 0);
    if (!realTax()) return R.withTax(subtotalCents, Number(st.settings.taxRate) || 0);
    if (!taxProvider) throw Object.assign(new Error("No tax provider on a real gateway."), { licensingCode: "error" });
    const t = await taxProvider(st.org.id, subtotalCents, reference);
    const taxCents = Math.max(0, Math.round(Number(t && t.taxCents) || 0));
    return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents, taxCalculationId: t && t.calculationId };
  }

  /* ---------------------------------------------------------- snapshot */

  function fullSnapshot(st, ctx) {
    const sub = st.sub;
    const schedBySeat = new Map(st.scheduled.map((c) => [c.seatId, c]));
    const addonsOf = (personId) => st.assignments.filter((a) => a.personId === personId).map((a) => a.addonKey);
    const heldBy = new Map();
    for (const h of st.held) {
      const cur = heldBy.get(h.addonKey) || { addonId: h.addonKey, qty: 0, assignedPersonIds: [], startsAt: h.startsAt };
      cur.qty += h.qty;
      if (h.startsAt && h.startsAt < cur.startsAt) cur.startsAt = h.startsAt;
      heldBy.set(h.addonKey, cur);
    }
    for (const a of st.assignments) {
      const cur = heldBy.get(a.addonKey);
      if (cur) cur.assignedPersonIds.push(a.personId);
    }
    return {
      today: clock(),
      me: { personId: ctx.personId, role: ctx.role },
      org: {
        id: st.org.id, code: st.org.code, name: st.org.name, ownerPersonId: st.org.ownerPersonId,
        state: LC.accountStateOf(sub ? sub.state : "active"), subscribed: !!sub && !["suspended", "closed", "released", "cancelled"].includes(sub.state),
        taxRate: Number(st.settings.taxRate) || 0, createdAt: st.org.createdAt,
      },
      subscription: sub ? {
        id: sub.id || `SUB-${st.org.code}`, cycle: sub.cycle, renewal: sub.renewal, cancelAtRenewal: !!sub.cancelAtRenewal,
        trial: sub.trialEnd && sub.state === "trial" ? { start: sub.trialStart, end: sub.trialEnd, firstBill: sub.trialEnd } : null,
        mainPlanUuid: sub.mainPlanUuid, pendingCycle: sub.pendingCycle || null,
      } : null,
      settings: {
        upgradeCharge: st.settings.upgradeCharge, pay: Object.assign({}, st.settings.pay), trialDays: st.settings.trialDays,
        /* As live sign-up (AuthController): a plan offers a trial when trial_period > 0. */
        trialPlanUuids: st.plans.filter((p) => Number(p.trial_period) > 0).map((p) => p.uuid),
      },
      plans: st.plans,
      locations: st.locations.map((l) => ({ id: l.id, name: l.name, address: l.address || "", region: l.region || "", timezone: l.timezone || "", adminPersonId: l.adminPersonId || null, active: l.active !== false })),
      groups: st.groups.map((g) => ({ id: g.id, locationId: g.locationId || "", name: g.name })),
      people: st.people.map((p) => ({ id: p.id, name: p.name, email: p.email, role: p.id === st.org.ownerPersonId ? "owner" : roleFromSystem(p.role) || "agent", locationId: p.locationId || "", groupId: (groupOf(st, p.id) || {}).id || null })),
      seats: st.seats.filter((s) => s.status !== "revoked").map((s) => {
        const c = schedBySeat.get(s.id);
        return {
          id: s.id, personId: s.personId || null, planUuid: seatPlanUuid(st, s), status: s.status, boughtAt: s.boughtAt, assignedAt: s.assignedAt || null,
          invitedEmail: s.invitedEmail || null,
          scheduled: c ? { toPlanUuid: c.toPlanUuid, effective: c.effective, requestedBy: c.requestedBy, requestedAt: c.requestedAt } : null,
          addonIds: s.personId ? addonsOf(s.personId) : [], history: s.history || [],
          _invitedLocationId: s.invitedLocationId || null, _invitedGroupId: s.invitedGroupId || null,
        };
      }),
      addonCatalogue: st.catalogue.map((row) => {
        const overrides = {};
        st.overrides.filter((o) => o.addonUuid === row.uuid).forEach((o) => { overrides[o.planUuid] = { state: o.state, overridePriceCents: o.overridePriceCents === undefined ? null : o.overridePriceCents }; });
        return { id: row.key, name: row.name, description: row.description || "", per: row.per === "seat" ? "user" : row.per === "number" ? "number" : "account", priceCents: row.priceCents, setupFeeCents: row.setupFeeCents || 0, purchasable: !!row.purchasable, reason: row.reason || null, maxQty: row.maxQty || 0, overrides };
      }),
      heldAddons: Array.from(heldBy.values()),
      wallet: { balanceCents: st.wallet, autoTopUp: Object.assign({}, st.settings.autoTopUp), topUpSteps: st.settings.topUpSteps.slice() },
      cards: st.cards.map((c) => ({ id: c.id, brand: c.brand, last4: c.last4, expires: c.expires, primary: !!c.primary })),
      orders: [], payments: [], invoices: [], walletEntries: [], activity: [], salesRequests: [],
      lifecycle: lifecycleView(st),
      showPrices: true,
    };
  }

  /** The lifecycle as the screens and the super admin read it. */
  function lifecycleView(st) {
    const sub = st.sub;
    if (!sub) return null;
    const L = LC.lifecycleSettings(st.settings);
    const a = LC.anchorOf(sub, st.lifecycle.graceExtensionDays);
    const day = R.daysBetween(a.effectiveDue, clock());
    const steps = a.trial
      ? [["trial_ended", 0], ["trial_numbers_pool", L.trialNumbersDay], ["trial_data_marked", L.trialDataDay]]
      : [["hold", 0], ["restricted", L.holdGraceDays], ["suspended", L.suspendDay], ["closed", L.closeDay], ["released", L.releaseDay]];
    const next = LC.UNPAID.includes(sub.state) || sub.state === "trial_ended" || day >= 0 ? steps.find(([, d]) => d > day) : null;
    return {
      state: sub.state, dueDate: a.due, day: LC.UNPAID.includes(sub.state) || sub.state === "trial_ended" ? day : null,
      next: next ? { state: next[0], on: LC.plusDays(a.effectiveDue, next[1]) } : null,
      exempt: !!st.lifecycle.exempt, graceExtensionDays: Number(st.lifecycle.graceExtensionDays) || 0,
      exportOffered: ["closed", "released"].includes(sub.state),
      settings: { noticeDays: L.noticeDays, pastDueGraceDays: L.holdGraceDays, suspendDay: L.suspendDay, closeDay: L.closeDay, releaseDay: L.releaseDay, trialNumbersDay: L.trialNumbersDay, trialDataDay: L.trialDataDay },
    };
  }

  async function withRecords(snap, orgId) {
    const [orders, payments, invoices, walletEntries, activity, salesRequests, billingRows] = await Promise.all([
      store.listOrders(orgId), store.listPayments(orgId), store.listInvoices(orgId), store.listWalletEntries(orgId), store.listActivity(orgId), store.listSalesRequests(orgId),
      store.listBillingRows ? store.listBillingRows(orgId) : [],
    ]);
    const lic = {
      orders: orders.map((o) => ({ id: o.id, at: o.at, kind: o.kind, summary: o.summary, amountCents: o.amountCents === undefined ? null : o.amountCents, status: o.status })),
      payments: payments.map((p) => ({ id: p.id, at: p.at, method: p.method, cardLast4: p.cardLast4 || null, amountCents: p.amountCents, status: p.status, orderId: p.orderId || null, invoiceId: p.invoiceId || null, note: p.note || "" })),
      invoices: invoices.map((i) => ({ id: i.id, number: i.number, at: i.at, period: i.period, lines: i.lines, subtotalCents: i.subtotalCents, taxCents: i.taxCents, totalCents: i.totalCents, status: i.status })),
    };
    /* The company's real history from billings (backfilled companies have no
       licensing_* rows), minus the rows licensing mirrored there. */
    const legacy = BH.mapBillings(billingRows, { planNames: new Map((snap.plans || []).map((p) => [p.uuid, p.plan_name])), licensingPaymentIds: new Set(payments.map((p) => p.id)) });
    const merged = BH.mergeHistory(lic, legacy);
    snap.orders = merged.orders;
    snap.payments = merged.payments;
    snap.invoices = merged.invoices;
    snap.walletEntries = walletEntries.map((w) => ({ id: w.id, at: w.at, kind: w.kind, amountCents: w.amountCents, balanceAfterCents: w.balanceAfterCents, note: w.note || "" }));
    snap.activity = activity.map((a) => ({ id: a.id, at: a.at, actor: a.actorName || a.actorId || "", action: a.action, detail: a.detail, result: a.result, _locationId: a.locationId || null }));
    snap.salesRequests = salesRequests.map((s) => ({ id: s.id, at: s.at, planUuid: s.planUuid, note: s.note, status: s.status, _by: s.by || null }));
    return snap;
  }

  /** What the caller may see. Non-owners get showPrices=false and NO money:
      plan cost rows, add-on prices, wallet, cards, payments, invoices and
      order amounts are removed here, on the server, not hidden on a screen. */
  function scopeSnapshot(snap, ctx) {
    const strip = (o) => { const c = Object.assign({}, o); Object.keys(c).filter((k) => k.startsWith("_")).forEach((k) => delete c[k]); return c; };
    if (ctx.role === "owner" || ctx.role === "super_admin") {
      snap.seats = snap.seats.map(strip); snap.activity = snap.activity.map(strip); snap.salesRequests = snap.salesRequests.map(strip);
      return snap;
    }
    const me = snap.people.find((p) => p.id === ctx.personId) || null;
    const locs = ctx.role === "location_admin"
      ? (ctx.locationIds ? new Set(ctx.locationIds) : null)
      : new Set(me && me.locationId ? [me.locationId] : []);
    const grps = new Set(ctx.groupIds || []);
    let visible;
    if (ctx.role === "location_admin") visible = (p) => !locs || locs.has(p.locationId) || p.id === ctx.personId;
    else if (ctx.role === "group_admin") visible = (p) => grps.has(p.groupId) || p.id === ctx.personId;
    else visible = (p) => p.id === ctx.personId;
    const people = snap.people.filter(visible);
    const ids = new Set(people.map((p) => p.id));
    const seats = snap.seats.filter((s) => {
      if (s.personId) return ids.has(s.personId);
      if (ctx.role === "location_admin") return s.status === "unassigned" || (s.status === "invited" && (!locs || locs.has(s._invitedLocationId)));
      if (ctx.role === "group_admin") return s.status === "invited" && grps.has(s._invitedGroupId);
      return false;
    }).map(strip);
    /* An agent sees its own plan(s) and the main plan (My Plans falls back to
       it when the agent holds no seat). */
    const ownPlans = new Set(seats.map((s) => s.planUuid).concat(seats.map((s) => s.scheduled && s.scheduled.toPlanUuid), [snap.subscription && snap.subscription.mainPlanUuid]).filter(Boolean));
    /* No money, but every capability column stays (pricing_bullets, allowances,
       countries, number types), so "What's included" reads the same for every
       role. price_free says only whether the plan has a monthly fee at all, so
       a free plan is described as free without sending its price. */
    const noMoney = (p) => {
      const c = Object.assign({}, p, { cost: [], price_free: R.priceView(p, "MONTHLY").kind === "free" });
      delete c.per_gb_price; delete c.tollfree_rates; delete c.credits; delete c.ai_message_rate; delete c.ai_call_rate;
      return c;
    };
    const myAddons = new Set(ctx.role === "agent" ? snap.heldAddons.filter((h) => h.assignedPersonIds.includes(ctx.personId)).map((h) => h.addonId) : []);
    const out = Object.assign({}, snap, {
      org: Object.assign({}, snap.org, { taxRate: 0 }),
      plans: (ctx.role === "agent" ? snap.plans.filter((p) => ownPlans.has(p.uuid)) : snap.plans).map(noMoney),
      locations: snap.locations.filter((l) => (ctx.role === "agent" ? false : !locs || locs.has(l.id))),
      groups: snap.groups.filter((g) => (ctx.role === "group_admin" ? grps.has(g.id) : ctx.role === "agent" ? false : !locs || locs.has(g.locationId) || !g.locationId)),
      people,
      seats,
      addonCatalogue: snap.addonCatalogue
        .filter((a) => ctx.role !== "agent" || myAddons.has(a.id))
        .map((a) => {
          const overrides = {};
          Object.keys(a.overrides).forEach((k) => { overrides[k] = { state: a.overrides[k].state, overridePriceCents: null }; });
          return Object.assign({}, a, { priceCents: null, setupFeeCents: 0, overrides });
        }),
      heldAddons: snap.heldAddons
        .filter((h) => ctx.role !== "agent" || myAddons.has(h.addonId))
        .map((h) => Object.assign({}, h, { assignedPersonIds: h.assignedPersonIds.filter((id) => ids.has(id)) })),
      wallet: { balanceCents: 0, autoTopUp: { on: false, belowCents: 0, addCents: 0 }, topUpSteps: [] },
      cards: [], payments: [], invoices: [], walletEntries: [],
      orders: ctx.role === "location_admin" ? snap.orders.map((o) => Object.assign({}, o, { amountCents: null })) : [],
      activity: ctx.role === "location_admin" ? snap.activity.filter((a) => !locs || (a._locationId && locs.has(a._locationId))).map(strip) : [],
      salesRequests: ctx.role === "location_admin" ? snap.salesRequests.filter((s) => s._by === ctx.personId).map(strip) : [],
      lifecycle: snap.lifecycle ? { state: snap.lifecycle.state, dueDate: null, day: null, next: null, exempt: false, graceExtensionDays: 0, exportOffered: false, settings: null } : null,
      showPrices: false,
    });
    return out;
  }

  async function snapshotFor(ctx, orgId) {
    const st = await loadState(orgId, ctx.auth);
    if (!st) return null;
    const snap = await withRecords(fullSnapshot(st, ctx), orgId);
    return scopeSnapshot(snap, ctx);
  }

  /* ---------------------------------------------------------- records */

  const activity = (ctx, orgId, action, detail, result = "done", locationId = null) =>
    store.insertActivity(orgId, { at: now(), actorId: ctx.personId || null, actorName: ctx.actorName || ctx.role, actorRole: ctx.role, action, detail, result, locationId });

  async function invoiceFor(orgId, st, lines, charge, payment, period) {
    const inv = await store.insertInvoice(orgId, {
      at: now(), period, lines, subtotalCents: charge.subtotalCents, taxCents: charge.taxCents, totalCents: charge.totalCents, status: payment ? "paid" : "due",
    });
    if (payment) await store.updatePayment(orgId, payment.id, { invoiceId: inv.id });
    return inv;
  }

  /* ----------------------------------------------------------- payment */

  /* No card gateway (LICENSING_GATEWAY unset/disabled): any step that needs
     the card is refused BEFORE anything moves - no credits debited, no
     payment row, no wallet entry. Credit-only charges go on as normal. */
  const cardsOff = () => !!gateway.disabled;
  const cardOff = () => Object.assign(fail("blocked", CARD_PAYMENTS_OFF), { cardOff: true });

  async function cardCharge(orgId, card, amountCents, key, note) {
    return gateway.charge({ orgId, amountCents, currency: "usd", cardId: card ? card.id : null, last4: card && card.last4, brand: card && card.brand, idempotencyKey: key, description: note });
  }

  /** Takes `amountCents` for a charge of `kind`, by the org's payer setting.
      Same key -> the first answer, never a second charge. */
  /* `payWith` is the person's own choice on the screen ("credits" or "card"); anything else, or nothing,
     means the company's saved setting for this kind of charge. */
  async function collect(ctx, st, kind, amountCents, key, note, payWith, payCardId) {
    const orgId = st.org.id;
    if (amountCents <= 0) return { ok: true, payment: null };
    const prior = await store.findPaymentByKey(orgId, key);
    if (prior) return prior.status === "paid" ? { ok: true, payment: prior, duplicate: true } : fail(prior.failCode || "declined", prior.note);
    const source = payWith === "card" || payWith === "credits" ? payWith : st.settings.pay[kind] || R.DEFAULT_PAY_POLICY[kind];
    /* A card the person picked on the screen must be one of this company's own saved cards; none picked means the default one. */
    if (payCardId && !st.cards.some((c) => c.id === payCardId)) return fail("invalid", "That card is not saved for this company. Choose one of your cards, or add it first.");
    const card = payCardId ? st.cards.find((c) => c.id === payCardId) : primaryCard(st);
    let balance = await store.walletBalance(orgId);

    if (source === "credits" && balance < amountCents) {
      const auto = st.settings.autoTopUp;
      if (!auto.on) return fail("short_credits", `The wallet has ${fmt(balance)}; this change needs ${fmt(amountCents)}. Add credits under Billing › Credit & payment, then try again.`);
      if (cardsOff()) return Object.assign(fail("blocked", `The wallet has ${fmt(balance)}; this change needs ${fmt(amountCents)}. Auto top-up charges the card, and card payments are not switched on yet. Add funds under Billing > Credit & payment, then pay from credits.`), { cardOff: true });
      const step = Number(auto.addCents) > 0 ? Number(auto.addCents) : amountCents - balance;
      const top = Math.max(step, R.topUpNeeded(amountCents, balance, step));
      const t = await topUpCore(ctx, st, top, `${key}:autotopup`, "Auto top-up");
      if (!t.ok) return fail("declined", `The wallet has ${fmt(balance)} and the auto top-up of ${fmt(top)} was declined. Nothing changed.`);
      balance = await store.walletBalance(orgId);
    }
    const plan = R.resolvePayment(amountCents, source, balance);
    if (!plan.ok) return fail("short_credits", `The wallet has ${fmt(balance)}; this change needs ${fmt(amountCents)}. Add credits under Billing › Credit & payment, then try again.`);
    if (plan.cardCents > 0 && cardsOff()) return cardOff();
    if (plan.cardCents > 0 && !card) {
      await store.insertPayment(orgId, { key, at: now(), kind, method: "card", cardLast4: null, amountCents, creditsCents: 0, cardCents: 0, status: "failed", failCode: "declined", note: "No card on file." });
      return fail("declined", "There is no card on file. Add a card, then try again.");
    }
    if (plan.creditsCents > 0) {
      const after = await store.debitWallet(orgId, plan.creditsCents, { key: `${key}:wallet`, at: now(), kind: "charge", note });
      if (after === null) return fail("short_credits", `The wallet no longer covers ${fmt(plan.creditsCents)}. Nothing changed.`);
    }
    let g = null;
    if (plan.cardCents > 0) {
      g = await cardCharge(orgId, card, plan.cardCents, `${key}:card`, note);
      if (!g.ok) {
        if (plan.creditsCents > 0) await store.creditWallet(orgId, plan.creditsCents, { key: `${key}:wallet-back`, at: now(), kind: "refund", note: `Returned: ${note} (card declined)` });
        await store.insertPayment(orgId, { key, at: now(), kind, method: plan.creditsCents > 0 ? "credits_and_card" : "card", cardLast4: card.last4, amountCents, creditsCents: 0, cardCents: 0, status: "failed", failCode: "declined", note: `${g.message || "The card was declined."} ${note}` });
        return fail("declined", g.message || "The card was declined.");
      }
    }
    const method = plan.source === "credits" ? "credits" : plan.source === "card" ? "card" : "credits_and_card";
    const payment = await store.insertPayment(orgId, {
      key, at: now(), kind, method, cardLast4: plan.cardCents > 0 ? card.last4 : null, amountCents: plan.creditsCents + plan.cardCents,
      creditsCents: plan.creditsCents, cardCents: plan.cardCents, status: "paid", note, gatewayRef: g ? g.id : null, gateway: g ? gateway.name : null,
    });
    await store.mirrorBilling(orgId, payment);
    return { ok: true, payment };
  }

  async function topUpCore(ctx, st, amountCents, key, note) {
    const orgId = st.org.id;
    const prior = await store.findPaymentByKey(orgId, key);
    if (prior) return prior.status === "paid" ? { ok: true, payment: prior, duplicate: true } : fail("declined", prior.note);
    if (cardsOff()) return cardOff();
    const card = primaryCard(st);
    const g = await cardCharge(orgId, card, amountCents, `${key}:card`, note);
    if (!g.ok) {
      await store.insertPayment(orgId, { key, at: now(), kind: "topup", method: "card", cardLast4: card ? card.last4 : null, amountCents, creditsCents: 0, cardCents: 0, status: "failed", failCode: "declined", note: g.message || "Declined." });
      await activity(ctx, orgId, "Wallet top-up", `${note} of ${fmt(amountCents)} declined.`, "failed");
      return fail("declined", g.message || "The card was declined.");
    }
    await store.creditWallet(orgId, amountCents, { key: `${key}:wallet`, at: now(), kind: "topup", note });
    const payment = await store.insertPayment(orgId, { key, at: now(), kind: "topup", method: "card", cardLast4: card.last4, amountCents, creditsCents: 0, cardCents: amountCents, status: "paid", note, gatewayRef: g.id, gateway: gateway.name });
    await store.mirrorBilling(orgId, payment);
    await activity(ctx, orgId, "Wallet top-up", `${note}: ${fmt(amountCents)} by card.`);
    return { ok: true, payment };
  }

  /* ------------------------------------------------------ action frame */

  const HOLD_BLOCKED = new Set(["invite", "buySeats", "changePersonPlan", "changeOwnPlan", "buyAddon", "signUp"]);
  const SUSPEND_ALLOWED = new Set(["topUp", "setAutoTopUp", "setPaySettings", "cancelSubscription", "simulateRenewal"]);
  const RESTRICT_BLOCKED = new Set(["acceptInvite", "assignSeat", "reassignSeat", "setPersonRole", "createLocation"]);

  /** Runs one write: role check, state check, idempotency, org lock, records,
      then answers with the caller's fresh snapshot. */
  async function act(ctx, name, opts, fn) {
    const orgId = ctx.orgId;
    if (!ctx || !ROLES.includes(ctx.role)) return fail("blocked", "Your role could not be read.");
    if (ctx.role === "super_admin") return fail("blocked", "Super Admin is view only.");
    if (!opts.roles.includes(ctx.role)) {
      await activity(ctx, orgId, name, "Not allowed for this role.", "blocked");
      return fail("blocked", "Your role cannot do this. Ask the Account Owner.");
    }
    if ("key" in opts && (typeof opts.key !== "string" || !KEY_RE.test(opts.key)))
      return fail("invalid", "An idempotency key (8-100 letters, digits, . _ : -) is required.");
    let result;
    await store.withOrgLock(orgId, async () => {
      if (opts.key) {
        const done = await store.findOrderByKey(orgId, opts.key);
        const paid = done ? null : await store.findPaymentByKey(orgId, opts.key);
        if (done || (paid && opts.paymentIsTheOrder && paid.status === "paid")) { result = { ok: true, message: "Already done. Nothing was charged again." }; return; }
      }
      const st = await loadState(orgId, ctx.auth);
      if (!st) { result = fail("invalid", "No such organization."); return; }
      const state = st.sub ? st.sub.state : null;
      if ((state === "closed" || state === "released") && name !== "cancelSubscription") { result = fail("blocked", "The account is closed. Contact support to reopen it or to export your data."); return; }
      if ((state === "suspended" || state === "cancelled") && !SUSPEND_ALLOWED.has(name)) { result = fail("blocked", "The account is suspended. Pay the renewal (Renew now) to restore everything."); return; }
      if (state === "restricted" && (HOLD_BLOCKED.has(name) || RESTRICT_BLOCKED.has(name))) { result = fail("blocked", "The account is restricted until the renewal is paid: new users, purchases and plan changes are blocked. Renew now restores everything."); return; }
      if (state === "trial_ended" && HOLD_BLOCKED.has(name)) { result = fail("blocked", "The free trial has ended. Buy the plan (Renew now) to continue."); return; }
      if (state === "hold" && HOLD_BLOCKED.has(name)) { result = fail("blocked", "The renewal is past due. Pay it (Renew now) first; everything keeps working meanwhile."); return; }
      try {
        result = await fn(st);
      } catch (e) {
        if (!e || !e.licensingCode) throw e;
        result = fail(e.licensingCode, `${e.message} Nothing was charged.`);
      }
      if (result.ok) await syncCompany(orgId, ctx.auth);
      if (!result.ok && result.code !== "invalid") await activity(ctx, orgId, name, result.message, result.code === "blocked" ? "blocked" : "failed");
    });
    if (!result.ok) return result;
    return { ok: true, message: result.message, snapshot: await snapshotFor(ctx, orgId) };
  }

  /** Re-reads the subscription and seats and writes companies to match
      (deriveCompany). Inside the org lock = the same DB transaction. */
  async function syncCompany(orgId) {
    const [sub, seats, settings, lc] = await Promise.all([store.getSubscription(orgId), store.listSeats(orgId), store.getSettings(orgId), store.getLifecycle(orgId)]);
    if (sub) sub.graceExtensionDays = (lc && lc.graceExtensionDays) || 0;
    const merged = Object.assign({}, DEFAULT_SETTINGS);
    Object.keys(settings || {}).forEach((k) => { if (settings[k] !== undefined && settings[k] !== null) merged[k] = settings[k]; });
    const f = deriveCompany(sub, seats, merged);
    if (f) await store.syncCompany(orgId, f);
  }

  const inScopeLocation = (ctx, locationId) => ctx.role === "owner" || !ctx.locationIds || ctx.locationIds.includes(locationId);
  const canTouchPerson = (ctx, st, person) => {
    if (!person) return false;
    if (ctx.role === "owner") return true;
    if (ctx.role === "location_admin") return inScopeLocation(ctx, person.locationId);
    return false;
  };
  const canTouchSeat = (ctx, st, seat) => {
    if (ctx.role === "owner") return true;
    if (seat.personId) return canTouchPerson(ctx, st, personBy(st, seat.personId));
    if (seat.status === "invited") return inScopeLocation(ctx, seat.invitedLocationId);
    return ctx.role === "location_admin"; // a free seat is the org's pool
  };

  /* --------------------------------------------------------- invitations */

  async function doInvite(ctx, st, i, key) {
    const people = Array.isArray(i.people) ? i.people : [];
    if (!people.length) return fail("invalid", "Add at least one person.");
    for (const p of people) {
      if (!p || !EMAIL_RE.test(String(p.email || ""))) return fail("invalid", `"${p && p.email}" is not an e-mail address.`);
    }
    const emails = people.map((p) => String(p.email).trim().toLowerCase());
    if (new Set(emails).size !== emails.length) return fail("invalid", "The same e-mail is listed twice.");
    if (!PERSON_ROLES.includes(i.role) || i.role === "owner") return fail("invalid", "Choose a role other than Account Owner.");
    const loc = st.locations.find((l) => l.id === i.locationId);
    if (!loc || loc.active === false) return fail("invalid", "Choose an active location.");
    const group = i.groupId ? st.groups.find((g) => g.id === i.groupId) : null;
    if (i.groupId && !group) return fail("invalid", "That group does not exist.");
    if (ctx.role === "location_admin" && !inScopeLocation(ctx, i.locationId)) return fail("blocked", "You can only invite people into your own location.");
    if (ctx.role === "group_admin") {
      if (i.role !== "agent") return fail("blocked", "A Group Admin can only add agents.");
      if (!group || !(ctx.groupIds || []).includes(group.id)) return fail("blocked", "You can only add people to your own group.");
    }
    const plan = st.planBy.get(i.planUuid);
    if (!plan) return fail("invalid", "Choose a plan.");
    const cycle = cycleOf(st);
    for (const e of emails) {
      const taken = st.seats.find((s) => s.status === "invited" && String(s.invitedEmail || "").toLowerCase() === e);
      const person = st.people.find((p) => String(p.email || "").toLowerCase() === e);
      if (taken || (person && seatOfPerson(st, person.id))) return fail("conflict", `${e} already has a seat or an invitation.`);
    }
    const free = st.seats.filter((s) => s.status === "unassigned" && seatPlanUuid(st, s) === plan.uuid);
    const need = Math.max(0, people.length - free.length);
    /* A plan sold through sales, or with no price on a screen (the live Ultimate
       record), cannot be BOUGHT here, but a seat already paid for on it can still
       be given to a person. */
    if (need > 0 && R.isSalesLed(plan)) return fail("blocked", `${planName(plan)} is sold through sales. Talk to sales.`);
    if (need > 0 && !R.isSelfServe(plan, cycle)) return fail("invalid", `${planName(plan)} has no price on the ${cycle.toLowerCase()} cycle.`);
    let payment = null;
    let order = null;
    let bought = [];
    if (need > 0) {
      if (ctx.role !== "owner") return fail("blocked", "Every seat is in use. Ask the Account Owner, who can buy seats while inviting.");
      const q = R.quoteSeats(plan, need, cycle, clock(), st.sub.renewal, policyOf(st));
      if (!q) return fail("invalid", `${planName(plan)} cannot be bought here.`);
      const charge = inTrial(st) ? R.withTax(0, 0) : await priced(st, q.charge.subtotalCents, "seats");
      const note = `${need} × ${planName(plan)} seat${need === 1 ? "" : "s"}, prorated to ${st.sub.renewal}`;
      const pay = await collect(ctx, st, "seat", charge.totalCents, key, note, i.payWith, i.payCardId);
      if (!pay.ok) return pay;
      payment = pay.payment;
      order = await store.insertOrder(st.org.id, { key, at: now(), kind: "seats", summary: `${note} (for invitations)`, amountCents: charge.totalCents, status: "completed", by: ctx.personId });
      if (payment) {
        await store.updatePayment(st.org.id, payment.id, { orderId: order.id });
        await invoiceFor(st.org.id, st, [{ label: `${planName(plan)} seat, prorated to ${st.sub.renewal}`, qty: need, unitCents: Math.round(charge.subtotalCents / need), amountCents: charge.subtotalCents }], charge, payment, `${clock()} to ${st.sub.renewal}`);
      }
      bought = await store.insertSeats(st.org.id, Array.from({ length: need }, () => ({ planUuid: plan.uuid, status: "unassigned", boughtAt: clock(), orderId: order.id, history: [{ at: clock(), event: `Bought (${order.id})` }] })));
    } else {
      order = await store.insertOrder(st.org.id, { key, at: now(), kind: "seats", summary: `Invited ${people.length} ${people.length === 1 ? "person" : "people"} on ${planName(plan)} (free seats)`, amountCents: 0, status: "completed", by: ctx.personId });
    }
    const pool = free.concat(bought);
    for (let n = 0; n < people.length; n++) {
      const seat = pool[n];
      await store.updateSeat(st.org.id, seat.id, {
        status: "invited", personId: null, invitedEmail: emails[n], invitedName: String(people[n].name || "").trim() || emails[n], invitedRole: i.role,
        invitedLocationId: loc.id, invitedGroupId: group ? group.id : null, invitedAt: now(),
        historyAppend: { at: clock(), event: `Invitation to ${emails[n]}` },
      });
      await notifier.inviteSent(st.org, Object.assign({}, seat, { invitedEmail: emails[n] }));
    }
    await activity(ctx, st.org.id, "Invite people", `${emails.join(", ")} on ${planName(plan)} at ${loc.name}${need ? `; ${need} seat${need === 1 ? "" : "s"} bought${payment ? ` (${fmt(payment.amountCents)})` : ""}` : ""}.`, "done", loc.id);
    return { ok: true, message: `${people.length} invitation${people.length === 1 ? "" : "s"} sent.${need ? ` ${need} seat${need === 1 ? " was" : "s were"} bought.` : ""}` };
  }

  /* ------------------------------------------------------- plan change */

  async function doPlanChange(ctx, st, seat, toPlanUuid, when, key, own, payWith, payCardId) {
    const from = seatFromPlan(st, seat);
    const to = st.planBy.get(toPlanUuid);
    if (!to) return fail("invalid", "Choose the new plan.");
    if (!from) return fail("invalid", "This seat has no plan yet. Run the licensing backfill.");
    const person = seat.personId ? personBy(st, seat.personId) : null;
    const who = person ? nameOf(person) : seat.invitedEmail || "This seat";
    const cycle = cycleOf(st);
    const kind = R.classifyChange(from, to, cycle);
    if (kind === "same") return fail("invalid", `${who} is already on ${planName(to)}.`);
    if (kind === "sales") return fail("blocked", `${planName(to)} is sold through sales. Talk to sales.`);
    if (kind === "unpriced") return fail("invalid", `${planName(to)} has no price on the ${cycle === "YEARLY" ? "annual" : "monthly"} billing cycle, so it cannot be chosen here. Choose another plan or talk to sales.`);
    const q = R.quotePlanChange({ from, to, cycle, when: when === "now" ? "now" : "renewal", today: clock(), renewal: st.sub.renewal, policy: policyOf(st) });
    const locId = person ? person.locationId : seat.invitedLocationId || null;
    if (q.scheduled) {
      await store.upsertScheduled(st.org.id, { seatId: seat.id, fromPlanUuid: from.uuid, toPlanUuid: to.uuid, effective: q.effective, requestedBy: ctx.personId, requestedAt: now(), kind: own ? "own" : "person" });
      await store.insertOrder(st.org.id, { key, at: now(), kind: "plan_change", summary: `${who}: ${planName(from)} to ${planName(to)} on ${q.effective}`, amountCents: 0, status: "scheduled", by: ctx.personId });
      await store.updateSeat(st.org.id, seat.id, { historyAppend: { at: clock(), event: `Scheduled: ${planName(from)} to ${planName(to)} on ${q.effective}` } });
      await activity(ctx, st.org.id, "Plan change scheduled", `${who}: ${planName(from)} to ${planName(to)} from ${q.effective}. Nothing charged today.`, "done", locId);
      return { ok: true, message: `${who} moves to ${planName(to)} on ${q.effective}. Nothing is charged today.`, quote: q };
    }
    const charge = inTrial(st) ? R.withTax(0, 0) : await priced(st, q.charge.subtotalCents, "plan_change");
    const note = `${who}: ${planName(to)}, ${q.note}`;
    const pay = await collect(ctx, st, "plan_change", charge.totalCents, key, note, payWith, payCardId);
    if (!pay.ok) return pay;
    const order = await store.insertOrder(st.org.id, { key, at: now(), kind: "plan_change", summary: `${who}: ${planName(from)} to ${planName(to)}, today`, amountCents: charge.totalCents, status: "completed", by: ctx.personId });
    if (pay.payment) {
      await store.updatePayment(st.org.id, pay.payment.id, { orderId: order.id });
      await invoiceFor(st.org.id, st, [{ label: note, qty: 1, unitCents: charge.subtotalCents, amountCents: charge.subtotalCents }], charge, pay.payment, `${clock()} to ${st.sub.renewal}`);
    }
    await applySeatPlan(ctx, st, seat, from, to, "today");
    await store.cancelScheduled(st.org.id, seat.id, "replaced");
    await activity(ctx, st.org.id, "Plan changed", `${who}: ${planName(from)} to ${planName(to)} today${pay.payment ? `, ${fmt(pay.payment.amountCents)} (${pay.payment.method})` : ", nothing charged"}.`, "done", locId);
    return { ok: true, message: `${who} is now on ${planName(to)}.${pay.payment ? ` ${fmt(pay.payment.amountCents)} was charged.` : ""}`, quote: q };
  }

  /** Re-tiers one seat (the person never holds two) and ends the add-ons the
      new plan does not offer. */
  async function applySeatPlan(ctx, st, seat, from, to, when) {
    await store.updateSeat(st.org.id, seat.id, { planUuid: to.uuid, historyAppend: { at: clock(), event: `${planName(from)} to ${planName(to)} (${when})` } });
    seat.planUuid = to.uuid;
    if (seat.personId) {
      const held = st.assignments.filter((a) => a.personId === seat.personId).map((a) => a.addonKey);
      const lost = R.addonsLostOnMove(held, (k) => { const row = catalogueRow(st, k); return row ? (addonState(st, row, to) === "included" ? "ok" : addonState(st, row, to)) : "not_offered"; });
      for (const k of lost) {
        const keep = st.assignments.filter((a) => a.addonKey === k && a.personId !== seat.personId).map((a) => a.personId);
        await store.setAddonAssignments(st.org.id, k, keep);
        st.assignments = st.assignments.filter((a) => !(a.addonKey === k && a.personId === seat.personId));
      }
      if (seat.personId === st.org.ownerPersonId) {
        st.sub.mainPlanUuid = to.uuid;
        await store.saveSubscription(st.org.id, st.sub);
      }
    }
  }

  /* ----------------------------------------------------------- renewal */

  /** One organization's renewal on `asOf` (YYYY-MM-DD). Due scheduled changes
      are applied FIRST, then the bill is built at the new prices and paid by
      settings.pay.renewal. A failed payment puts the account on hold; the next
      run tries again with a new attempt key. Safe to run twice: once paid, the
      renewal date has moved and nothing is due. */
  async function renewOrg(ctx, st, asOf, manual = false) {
    const orgId = st.org.id;
    const sub = st.sub;
    if (!sub || sub.state === "cancelled") return { ok: true, skipped: "no live subscription", message: "Nothing to renew." };
    if (sub.state === "closed" || sub.state === "released") return { ok: true, skipped: "closed", message: "The account is closed. Contact support." };
    /* Automatic retries only while PAST DUE (hold) or at a trial end; from
       restricted on, only the owner's Renew now pays. Exempt (invoice-billed)
       companies are never charged by the job. */
    if (!manual && (st.lifecycle.exempt || ["restricted", "suspended", "trial_ended"].includes(sub.state))) return { ok: true, skipped: "manual only", message: "Waiting for Renew now." };
    const billDay = sub.renewal;
    if (R.parseDay(billDay) > R.parseDay(asOf)) return { ok: true, skipped: "not due", message: `Nothing is due before ${billDay}.` };
    if (sub.cancelAtRenewal) {
      sub.state = "cancelled";
      await store.saveSubscription(orgId, sub);
      await activity(ctx, orgId, "Subscription ended", `Cancelled at the renewal of ${billDay}, as requested.`);
      return { ok: true, message: `The subscription ended on ${billDay}.` };
    }
    // 1. scheduled changes first
    const due = R.dueChanges(st.scheduled.map((c) => Object.assign({}, c)), billDay);
    let applied = 0;
    for (const c of due) {
      const seat = st.seats.find((s) => s.id === c.seatId && s.status !== "revoked");
      const to = st.planBy.get(c.toPlanUuid);
      if (seat && to) {
        const from = seatPlan(st, seat);
        await applySeatPlan(ctx, st, seat, from, to, `scheduled, ${billDay}`);
        applied++;
        await activity(ctx, orgId, "Plan changed", `${seat.personId ? nameOf(personBy(st, seat.personId)) : "A seat"}: ${planName(from)} to ${planName(to)} on ${billDay}, as scheduled.`);
      }
      await store.cancelScheduled(orgId, c.seatId, seat && to ? "applied" : "cancelled");
    }
    st.scheduled = st.scheduled.filter((c) => !due.some((d) => d.id === c.id));
    if (sub.pendingCycle && sub.pendingCycle !== sub.cycle) {
      await activity(ctx, orgId, "Billing cycle changed", `${sub.cycle} to ${sub.pendingCycle} at the renewal of ${billDay}.`);
      sub.cycle = sub.pendingCycle;
    }
    sub.pendingCycle = null;
    // 2. the bill, at the prices as they are now
    const main = mainPlan(st);
    const seats = st.seats.filter((s) => s.status !== "revoked").map((s) => ({ seatId: s.id, plan: seatPlan(st, s) || { uuid: "none", plan_name: "No plan", billing_model: "QUOTE" } }));
    const addonLines = [];
    for (const h of st.held) {
      const row = catalogueRow(st, h.addonKey);
      const state = row ? addonState(st, row, main) : "not_offered";
      if (state === "not_offered" || state === "not_on_sale") { await store.endHeldAddon(orgId, h.id); continue; }
      const unit = row ? addonUnitCents(st, row, main) : null;
      if (state === "included" || unit === null || unit === undefined) continue;
      addonLines.push({ addonId: h.addonKey, name: row.name, qty: h.qty, unitCents: unit * R.cycleMonths(sub.cycle) });
    }
    const bill = R.buildBill(seats, addonLines, sub.cycle, 0);
    const taxed = await priced(st, bill.subtotalCents, "renewal");
    bill.taxCents = taxed.taxCents;
    bill.totalCents = taxed.totalCents;
    const next = R.nextRenewal(billDay, sub.cycle);
    const attempt = Number(sub.renewalAttempts || 0) + 1;
    const key = `renewal:${orgId}:${billDay}:${attempt}`;
    const note = `Renewal ${billDay} to ${next}${bill.unpriced.length ? ` (${bill.unpriced.length} seat(s) with no price not billed)` : ""}`;
    const pay = await collect(ctx, st, "renewal", bill.totalCents, key, note);
    /* Card payments switched off is not a decline: nothing is recorded, the
       state does not change, the company is not made past due. */
    if (!pay.ok && pay.cardOff) {
      await activity(ctx, orgId, "Renewal not taken", `${fmt(bill.totalCents)} for ${billDay}: ${pay.message}`, "blocked");
      return { ok: false, skipped: "card payments off", appliedChanges: applied, bill, message: pay.message };
    }
    const inv = await store.insertInvoice(orgId, { at: now(), period: `${billDay} to ${next}`, lines: bill.lines.map((l) => ({ label: l.label, qty: l.qty, unitCents: l.unitCents, amountCents: l.amountCents })), subtotalCents: bill.subtotalCents, taxCents: bill.taxCents, totalCents: bill.totalCents, status: pay.ok ? "paid" : "failed" });
    if (!pay.ok) {
      const from = sub.state;
      /* A trial that is not paid ends (calling stops, "buy a plan"); a paid
         subscription becomes PAST DUE. Later states stay where they are. */
      if (from === "trial") sub.state = "trial_ended";
      else if (from === "active") sub.state = "hold";
      sub.renewalAttempts = attempt;
      await store.saveSubscription(orgId, sub);
      if (from !== sub.state) await store.insertMove(orgId, { at: now(), from, to: sub.state, reason: `renewal of ${billDay} not paid: ${pay.message}`, actor: ctx.actorName || "job" });
      const L = LC.lifecycleSettings(st.settings);
      const until = LC.plusDays(billDay, L.holdGraceDays);
      const what = sub.state === "trial_ended" ? "The free trial has ended" : `The renewal is past due (everything keeps working until ${until})`;
      await activity(ctx, orgId, "Renewal failed", `${fmt(bill.totalCents)} for ${billDay}: ${pay.message} ${what}.`, "failed");
      return { ok: true, held: true, appliedChanges: applied, bill, message: `The renewal of ${fmt(bill.totalCents)} was not paid (${pay.message}). ${what}.` };
    }
    if (pay.payment) await store.updatePayment(orgId, pay.payment.id, { invoiceId: inv.id });
    await store.insertOrder(orgId, { key, at: now(), kind: "renewal", summary: note, amountCents: bill.totalCents, status: "completed", by: ctx.personId || null });
    const wasState = sub.state;
    sub.renewal = next;
    sub.state = "active";
    sub.trialEnd = null;
    sub.renewalAttempts = 0;
    sub.lastRenewedOn = billDay;
    await store.saveSubscription(orgId, sub);
    await activity(ctx, orgId, "Renewed", `${note}: ${fmt(bill.totalCents)}${pay.payment ? ` (${pay.payment.method})` : ""}. ${applied} scheduled change(s) applied first.`);
    if (wasState !== "active" && wasState !== "trial") await restoreAll(ctx, st, wasState, `renewal of ${billDay} paid`);
    return { ok: true, appliedChanges: applied, bill, message: `Renewed: ${fmt(bill.totalCents)} paid. ${applied} scheduled change${applied === 1 ? "" : "s"} applied first. Next renewal ${next}.` };
  }

  /** Paying before closed restores everything a lifecycle job did, in one
      step: every OPEN touch (users a job deactivated, numbers it quarantined)
      is put back to the value recorded before it, and only those. */
  async function restoreAll(ctx, st, from, reason) {
    const orgId = st.org.id;
    const touches = (await store.listTouches(orgId)).filter((t) => !t.restoredAt && t.restorable);
    let users = 0;
    let numbers = 0;
    for (const t of touches) {
      if (t.kind === "user") { await store.setUserStatus(orgId, t.ref, t.prev || "ACTIVE"); users++; }
      if (t.kind === "number") numbers++;
      await store.markTouchRestored(orgId, t.id, now());
    }
    await store.insertMove(orgId, { at: now(), from, to: "active", reason: `${reason}: restored ${users} user(s), ${numbers} number(s)`, actor: ctx.actorName || "job" });
    await activity(ctx, orgId, "Account restored", `${reason}. ${from} to active; ${users} user(s) reactivated, ${numbers} number(s) out of quarantine.`);
    return { users, numbers };
  }

  /** One company, one lifecycle step for `asOf`. Re-reads the payment record
      before any move. */
  async function stepLifecycle(ctx, st, asOf, opts) {
    const orgId = st.org.id;
    const sub = st.sub;
    if (!sub) return null;
    /* The payment record, not a flag: a paid renewal for the due date restores. */
    if ((LC.UNPAID.includes(sub.state) && sub.state !== "released") || sub.state === "trial_ended") {
      const paid = await store.renewalPaid(orgId, sub.state === "trial_ended" ? sub.trialEnd || sub.renewal : sub.renewal);
      if (paid && sub.state !== "closed") {
        const from = sub.state;
        sub.state = "active";
        sub.renewal = R.nextRenewal(sub.renewal, sub.cycle);
        sub.trialEnd = null;
        await store.saveSubscription(orgId, sub);
        await restoreAll(ctx, st, from, `payment ${paid.id} found for ${paid.forDate}`);
        return { orgId, from, to: "active", reason: "paid" };
      }
    }
    const notices = await store.listNotices(orgId);
    const finalNotice = notices.find((n) => n.kind === "final_release_notice");
    const input = {
      sub, settings: st.settings, today: asOf, exempt: !!st.lifecycle.exempt, graceExtensionDays: st.lifecycle.graceExtensionDays,
      finalNoticeOn: finalNotice ? finalNotice.forDate : null,
      paymentPending: await store.paymentPending(orgId), portOutInProgress: await store.portOutInProgress(orgId),
    };
    let t = LC.targetState(input);
    if (t.state === "released" && !opts.releaseNumbers) t = Object.assign({}, t, { state: "closed", blockers: (t.blockers || []).concat("number release is switched off (LICENSING_RELEASE_NUMBERS)") });
    const result = { orgId, from: sub.state, to: t.state, day: t.day, reason: t.reason, blockers: t.blockers || [], notices: [] };
    for (const n of LC.noticesDue(Object.assign({}, input, { state: t.state || sub.state }))) {
      if (notices.some((x) => x.kind === n.kind && x.forDate === n.forDate)) continue;
      await store.recordNotice(orgId, n);
      await notifier.lifecycleNotice(st.org, n, sub).catch(() => {});
      result.notices.push(n.kind);
    }
    /* trial marks: recorded only (numbers back to the pool and data deletion
       are NOT done here) */
    for (const m of t.marks || []) {
      const have = (await store.listTouches(orgId)).some((x) => x.action === m);
      if (have) continue;
      await store.insertTouch(orgId, { kind: "company", ref: orgId, action: m, prev: null, reason: `${m} on day ${t.day}`, at: now(), restorable: false });
      await activity(ctx, orgId, "Trial lifecycle", `${m} (marked only; nothing deleted or released)`);
    }
    if (!t.state || t.state === sub.state) return result.notices.length || (t.marks || []).length || result.blockers.length ? result : null;
    /* Re-check right before moving. */
    const paidNow = await store.renewalPaid(orgId, sub.renewal);
    if (paidNow && LC.UNPAID.includes(sub.state)) return null;
    const from = sub.state;
    if (t.state === "closed") {
      for (const d of await store.listCompanyNumbers(orgId)) {
        await store.insertTouch(orgId, { kind: "number", ref: d.id, action: "quarantined", prev: null, reason: `closed on day ${t.day}`, at: now(), restorable: true });
      }
    }
    if (t.state === "released") {
      for (const d of await store.listCompanyNumbers(orgId)) {
        await store.releaseNumber(orgId, d);
        await store.insertTouch(orgId, { kind: "number", ref: d.id, action: "released", prev: null, reason: `released on day ${t.day} (never resold)`, at: now(), restorable: false });
      }
    }
    sub.state = t.state;
    await store.saveSubscription(orgId, sub);
    await store.insertMove(orgId, { at: now(), from, to: t.state, reason: t.reason, actor: ctx.actorName || "Lifecycle job" });
    await activity(ctx, orgId, "Lifecycle", `${from} to ${t.state}: ${t.reason}.`, t.state === "active" ? "done" : "failed");
    return result;
  }

  const systemCtx = (orgId) => ({ orgId, personId: null, role: "owner", actorName: "Renewal job" });

  /* ------------------------------------------------------------- the API */

  const OWNER = ["owner"];
  const ADMINS = ["owner", "location_admin"];

  const api = {
    roleFromSystem,
    async load(ctx, orgId) {
      const target = ctx.role === "super_admin" && orgId ? orgId : ctx.orgId;
      if (orgId && orgId !== ctx.orgId && ctx.role !== "super_admin") return fail("blocked", "You can only see your own organization.");
      /* A company made by the existing sign-up after the go-live backfill has a
         plan but no subscription yet: give it the one the backfill would have
         (lib/ensureSubscription.js; idempotent, writes nothing when the backfill
         would only report). Not for the Super Admin, who is view only. A failure
         here never blocks the read: the snapshot then shows no subscription. */
      if (ctx.role !== "super_admin" && target && typeof store.ensureSubscription === "function") {
        try {
          if (!(await store.getSubscription(target))) {
            const r = await store.ensureSubscription(target);
            if (r && r.created) await activity(ctx, target, "Subscription set up", `From the sign-up: ${(r.writes || []).filter((w) => w.what === "subscription").map((w) => `${w.cycle.toLowerCase()}, renews ${w.renewal} (${w.state})`).join("") || "plan of the company"}.`);
          }
        } catch (e) {
          console.error("[licensing] ensureSubscription:", e && e.message);
        }
      }
      const snap = await snapshotFor(ctx, target);
      return snap ? { ok: true, snapshot: snap } : fail("invalid", "No such organization.");
    },

    invite: (ctx, i) => act(ctx, "invite", { roles: ["owner", "location_admin", "group_admin"], key: i && i.idempotencyKey }, (st) => doInvite(ctx, st, i, i.idempotencyKey)),

    resendInvite: (ctx, seatId) => act(ctx, "resendInvite", { roles: ADMINS }, async (st) => {
      const seat = st.seats.find((s) => s.id === seatId);
      if (!seat || seat.status !== "invited") return fail("invalid", "That invitation is not waiting.");
      if (!canTouchSeat(ctx, st, seat)) return fail("blocked", "That invitation is outside your location.");
      await store.updateSeat(st.org.id, seat.id, { historyAppend: { at: clock(), event: "Invitation re-sent" } });
      await notifier.inviteSent(st.org, seat);
      await activity(ctx, st.org.id, "Resend invite", seat.invitedEmail, "done", seat.invitedLocationId);
      return { ok: true, message: `Invitation re-sent to ${seat.invitedEmail}.` };
    }),

    revokeInvite: (ctx, seatId) => act(ctx, "revokeInvite", { roles: ADMINS }, async (st) => {
      const seat = st.seats.find((s) => s.id === seatId);
      if (!seat || seat.status !== "invited") return fail("invalid", "That invitation is not waiting.");
      if (!canTouchSeat(ctx, st, seat)) return fail("blocked", "That invitation is outside your location.");
      await store.updateSeat(st.org.id, seat.id, { status: "unassigned", invitedEmail: null, invitedName: null, invitedRole: null, invitedLocationId: null, invitedGroupId: null, historyAppend: { at: clock(), event: `Invitation to ${seat.invitedEmail} revoked; seat free` } });
      await activity(ctx, st.org.id, "Revoke invite", `${seat.invitedEmail}. The seat is free again.`, "done", seat.invitedLocationId);
      return { ok: true, message: "Invitation revoked. The seat is free." };
    }),

    acceptInvite: (ctx, seatId) => act(ctx, "acceptInvite", { roles: ADMINS }, async (st) => {
      const seat = st.seats.find((s) => s.id === seatId);
      if (!seat || seat.status !== "invited") return fail("invalid", "That invitation is not waiting.");
      if (!canTouchSeat(ctx, st, seat)) return fail("blocked", "That invitation is outside your location.");
      let person = st.people.find((p) => String(p.email || "").toLowerCase() === String(seat.invitedEmail).toLowerCase());
      if (!person && store.createPerson) person = await store.createPerson(st.org.id, { name: seat.invitedName, email: seat.invitedEmail, role: systemFromRole(seat.invitedRole), locationId: seat.invitedLocationId, groupId: seat.invitedGroupId });
      if (!person) return fail("invalid", `${seat.invitedEmail} has no account yet. They accept from the invitation e-mail.`);
      if (seatOfPerson(st, person.id)) return fail("conflict", `${nameOf(person)} already holds a seat.`);
      await store.updateSeat(st.org.id, seat.id, { status: "assigned", personId: person.id, assignedAt: now(), historyAppend: { at: clock(), event: `Accepted by ${person.email}` } });
      await activity(ctx, st.org.id, "Invitation accepted", person.email, "done", seat.invitedLocationId);
      return { ok: true, message: `${nameOf(person)} now holds the seat.` };
    }),

    buySeats: (ctx, i) => act(ctx, "buySeats", { roles: OWNER, key: i && i.idempotencyKey }, async (st) => {
      const plan = st.planBy.get(i.planUuid);
      if (!plan) return fail("invalid", "Choose a plan.");
      if (R.isSalesLed(plan)) return fail("blocked", `${planName(plan)} is sold through sales. Talk to sales.`);
      if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > MAX_SEATS_PER_ORDER) return fail("invalid", `Enter a number of seats from 1 to ${MAX_SEATS_PER_ORDER}.`);
      if (!st.sub) return fail("invalid", "Start a subscription first.");
      const q = R.quoteSeats(plan, i.qty, cycleOf(st), clock(), st.sub.renewal, policyOf(st));
      if (!q) return fail("invalid", `${planName(plan)} cannot be bought here.`);
      const charge = inTrial(st) ? R.withTax(0, 0) : await priced(st, q.charge.subtotalCents, "seats");
      const note = `${i.qty} × ${planName(plan)} seat${i.qty === 1 ? "" : "s"}, prorated to ${st.sub.renewal}`;
      const pay = await collect(ctx, st, "seat", charge.totalCents, i.idempotencyKey, note, i.payWith, i.payCardId);
      if (!pay.ok) return pay;
      const order = await store.insertOrder(st.org.id, { key: i.idempotencyKey, at: now(), kind: "seats", summary: note, amountCents: charge.totalCents, status: "completed", by: ctx.personId });
      if (pay.payment) {
        await store.updatePayment(st.org.id, pay.payment.id, { orderId: order.id });
        await invoiceFor(st.org.id, st, [{ label: `${planName(plan)} seat, prorated to ${st.sub.renewal}`, qty: i.qty, unitCents: Math.round(charge.subtotalCents / i.qty), amountCents: charge.subtotalCents }], charge, pay.payment, `${clock()} to ${st.sub.renewal}`);
      }
      await store.insertSeats(st.org.id, Array.from({ length: i.qty }, () => ({ planUuid: plan.uuid, status: "unassigned", boughtAt: clock(), orderId: order.id, history: [{ at: clock(), event: `Bought (${order.id})` }] })));
      await activity(ctx, st.org.id, "Seats bought", `${note}: ${fmt(charge.totalCents)}${pay.payment ? ` (${pay.payment.method})` : ""}. Adds ${fmt(q.perPeriodCents)} to every bill from ${st.sub.renewal}.`);
      return { ok: true, message: `${i.qty} seat${i.qty === 1 ? "" : "s"} of ${planName(plan)} bought for ${fmt(charge.totalCents)}.` };
    }),

    assignSeat: (ctx, seatId, personId) => act(ctx, "assignSeat", { roles: ADMINS }, async (st) => {
      const seat = st.seats.find((s) => s.id === seatId);
      const person = personBy(st, personId);
      if (!seat || seat.status !== "unassigned") return fail("invalid", "That seat is not free.");
      if (!person) return fail("invalid", "Choose a person.");
      if (!canTouchPerson(ctx, st, person)) return fail("blocked", "That person is outside your location.");
      if (seatOfPerson(st, person.id)) return fail("conflict", `${nameOf(person)} already holds a seat.`);
      await store.updateSeat(st.org.id, seat.id, { status: "assigned", personId: person.id, assignedAt: now(), historyAppend: { at: clock(), event: `Given to ${nameOf(person)}` } });
      await activity(ctx, st.org.id, "Licence assigned", `${planName(seatPlan(st, seat))} to ${nameOf(person)}.`, "done", person.locationId);
      return { ok: true, message: `${nameOf(person)} now holds a ${planName(seatPlan(st, seat))} seat.` };
    }),

    revokeSeat: (ctx, seatId) => act(ctx, "revokeSeat", { roles: ADMINS }, async (st) => {
      const seat = st.seats.find((s) => s.id === seatId);
      if (!seat || seat.status !== "assigned") return fail("invalid", "That seat is not held by anyone.");
      if (seat.personId === st.org.ownerPersonId) return fail("blocked", "The Account Owner's own seat cannot be taken back.");
      const person = personBy(st, seat.personId);
      if (!canTouchSeat(ctx, st, seat)) return fail("blocked", "That person is outside your location.");
      await store.updateSeat(st.org.id, seat.id, { status: "unassigned", personId: null, assignedAt: null, historyAppend: { at: clock(), event: `Taken back from ${nameOf(person)}` } });
      for (const k of new Set(st.assignments.filter((a) => a.personId === seat.personId).map((a) => a.addonKey))) {
        await store.setAddonAssignments(st.org.id, k, st.assignments.filter((a) => a.addonKey === k && a.personId !== seat.personId).map((a) => a.personId));
      }
      await activity(ctx, st.org.id, "Licence revoked", `${nameOf(person)}. The seat is free and still billed.`, "done", person && person.locationId);
      return { ok: true, message: `The seat is free. It stays on the bill until it is given to someone.` };
    }),

    reassignSeat: (ctx, seatId, toPersonId) => act(ctx, "reassignSeat", { roles: ADMINS }, async (st) => {
      const seat = st.seats.find((s) => s.id === seatId);
      const to = personBy(st, toPersonId);
      if (!seat || seat.status !== "assigned") return fail("invalid", "That seat is not held by anyone.");
      if (seat.personId === st.org.ownerPersonId) return fail("blocked", "The Account Owner's own seat cannot be moved.");
      if (!to) return fail("invalid", "Choose a person.");
      if (!canTouchSeat(ctx, st, seat) || !canTouchPerson(ctx, st, to)) return fail("blocked", "Both people must be in your location.");
      if (seatOfPerson(st, to.id)) return fail("conflict", `${nameOf(to)} already holds a seat.`);
      const fromP = personBy(st, seat.personId);
      await store.updateSeat(st.org.id, seat.id, { personId: to.id, assignedAt: now(), historyAppend: { at: clock(), event: `Moved from ${nameOf(fromP)} to ${nameOf(to)}` } });
      for (const k of new Set(st.assignments.filter((a) => a.personId === seat.personId).map((a) => a.addonKey))) {
        await store.setAddonAssignments(st.org.id, k, st.assignments.filter((a) => a.addonKey === k && a.personId !== seat.personId).map((a) => a.personId));
      }
      await activity(ctx, st.org.id, "Licence reassigned", `${nameOf(fromP)} to ${nameOf(to)}.`, "done", to.locationId);
      return { ok: true, message: `${nameOf(to)} now holds the seat.` };
    }),

    /* Suspend or restore a seat. The seat, its plan and its cost stay; a
       suspended seat gives no access. The owner's own seat cannot be suspended. */
    setSeatStatus: (ctx, seatId, status) => act(ctx, "setSeatStatus", { roles: ADMINS }, async (st) => {
      if (status !== "assigned" && status !== "suspended") return fail("invalid", "Status must be assigned or suspended.");
      const seat = st.seats.find((s) => s.id === seatId);
      if (!seat || !seat.personId || (seat.status !== "assigned" && seat.status !== "suspended")) return fail("invalid", "That seat is not held by anyone.");
      if (seat.personId === st.org.ownerPersonId) return fail("blocked", "The Account Owner's own seat cannot be suspended.");
      if (!canTouchSeat(ctx, st, seat)) return fail("blocked", "That person is outside your location.");
      if (seat.status === status) return fail("invalid", `That seat is already ${status === "suspended" ? "suspended" : "active"}.`);
      const person = personBy(st, seat.personId);
      await store.updateSeat(st.org.id, seat.id, { status, historyAppend: { at: clock(), event: status === "suspended" ? `Suspended (${nameOf(person)})` : `Restored (${nameOf(person)})` } });
      await activity(ctx, st.org.id, status === "suspended" ? "Licence suspended" : "Licence restored", `${nameOf(person)}. The seat and its cost stay.`, "done", person && person.locationId);
      return { ok: true, message: status === "suspended" ? `${nameOf(person)} is suspended. The seat stays on the bill.` : `${nameOf(person)} is active again.` };
    }),

    /* Change a person's role. Only the owner grants Location Admin; nobody
       changes the owner's role or their own. */
    setPersonRole: (ctx, personId, role) => act(ctx, "setPersonRole", { roles: ADMINS }, async (st) => {
      if (!["agent", "group_admin", "location_admin"].includes(role)) return fail("invalid", "Role must be agent, group_admin or location_admin.");
      const person = personBy(st, personId);
      if (!person) return fail("invalid", "No such person.");
      if (person.id === st.org.ownerPersonId) return fail("blocked", "The Account Owner's role cannot be changed here.");
      if (person.id === ctx.personId) return fail("blocked", "You cannot change your own role.");
      if (!canTouchPerson(ctx, st, person)) return fail("blocked", "That person is outside your location.");
      if (role === "location_admin" && ctx.role !== "owner") return fail("blocked", "Only the Account Owner can make someone a Location Admin.");
      if (ctx.role === "location_admin" && roleFromSystem(person.role) === "location_admin") return fail("blocked", "Only the Account Owner can change a Location Admin's role.");
      if (roleFromSystem(person.role) === role) return fail("invalid", `${nameOf(person)} is already ${role.replace("_", " ")}.`);
      const was = roleFromSystem(person.role) || "agent";
      await store.setPersonRole(st.org.id, person.id, systemFromRole(role));
      await activity(ctx, st.org.id, "Role changed", `${nameOf(person)}: ${was} to ${role}.`, "done", person.locationId);
      return { ok: true, message: `${nameOf(person)} is now ${role.replace("_", " ")}.` };
    }),

    changePersonPlan: (ctx, i) => act(ctx, "changePersonPlan", { roles: OWNER, key: i && i.idempotencyKey }, async (st) => {
      const seat = st.seats.find((s) => s.id === i.seatId && s.status !== "revoked");
      if (!seat) return fail("invalid", "No such seat.");
      return doPlanChange(ctx, st, seat, i.toPlanUuid, i.when, i.idempotencyKey, seat.personId === st.org.ownerPersonId, i.payWith, i.payCardId);
    }),

    cancelScheduledChange: (ctx, seatId) => act(ctx, "cancelScheduledChange", { roles: OWNER }, async (st) => {
      const n = await store.cancelScheduled(st.org.id, seatId, "cancelled");
      if (!n) return fail("invalid", "Nothing is scheduled for that seat.");
      await store.updateSeat(st.org.id, seatId, { historyAppend: { at: clock(), event: "Scheduled change cancelled" } });
      await activity(ctx, st.org.id, "Scheduled change cancelled", seatId);
      return { ok: true, message: "The scheduled change is cancelled. Nothing changes at the renewal." };
    }),

    changeOwnPlan: (ctx, i) => act(ctx, "changeOwnPlan", { roles: OWNER, key: i && i.idempotencyKey }, async (st) => {
      const seat = ownerSeat(st);
      if (!seat || !st.sub) return fail("invalid", "Start a subscription first.");
      if (st.scheduled.some((c) => c.seatId === seat.id)) return fail("conflict", "A change is already pending. Cancel it first on My Plans › Status and mode.");
      const cycleSwitch = i.cycle && i.cycle !== st.sub.cycle && (i.cycle === "MONTHLY" || i.cycle === "YEARLY");
      if (cycleSwitch) {
        st.sub.pendingCycle = i.cycle;
        await store.saveSubscription(st.org.id, st.sub);
      }
      if (i.toPlanUuid === seatPlanUuid(st, seat)) {
        if (!cycleSwitch) return fail("invalid", `You are already on ${planName(seatPlan(st, seat))}.`);
        await store.insertOrder(st.org.id, { key: i.idempotencyKey, at: now(), kind: "subscription", summary: `Billing cycle ${st.sub.cycle} to ${i.cycle} at ${st.sub.renewal}`, amountCents: 0, status: "scheduled", by: ctx.personId });
        await activity(ctx, st.org.id, "Billing cycle change scheduled", `${st.sub.cycle} to ${i.cycle} on ${st.sub.renewal}.`);
        return { ok: true, message: `Billing switches to ${i.cycle === "YEARLY" ? "annual" : "monthly"} at the renewal on ${st.sub.renewal}. Nothing is charged today.` };
      }
      return doPlanChange(ctx, st, seat, i.toPlanUuid, i.when, i.idempotencyKey, true, i.payWith, i.payCardId);
    }),

    talkToSales: (ctx, planUuid, note) => act(ctx, "talkToSales", { roles: ADMINS }, async (st) => {
      const plan = st.planBy.get(planUuid);
      if (!plan) return fail("invalid", "Choose a plan.");
      const text = String(note || "").trim().slice(0, 2000);
      await store.insertSalesRequest(st.org.id, { at: now(), planUuid, note: text, by: ctx.personId });
      await activity(ctx, st.org.id, "Talk to sales", `${planName(plan)}${text ? `: ${text.slice(0, 120)}` : ""}`);
      return { ok: true, message: "Sent. Nothing changes until sales replies." };
    }),

    /* qty is the NEW TOTAL the organization wants to hold (what the screen's
       quantity box shows), not "add N". delta = qty - held:
         delta > 0  only the added units are charged, prorated to the renewal,
                    plus the setup fee once per ADDED unit;
         delta < 0  allowed down to the number assigned; nothing is charged and
                    nothing is refunded; the lower number applies AT ONCE and
                    the next renewal bills it (removed units are not kept to
                    the renewal - this service has no pending add-on removal);
         delta = 0  refused as 'invalid'. */
    buyAddon: (ctx, i) => act(ctx, "buyAddon", { roles: OWNER, key: i && i.idempotencyKey }, async (st) => {
      const row = catalogueRow(st, i.addonId);
      if (!row || row.status === "D") return fail("invalid", "That add-on is not offered.");
      const main = mainPlan(st);
      if (!main) return fail("invalid", "Start a subscription first.");
      if (!Number.isInteger(i.qty) || i.qty < 0) return fail("invalid", "Enter how many you want in total.");
      const rows = st.held.filter((h) => h.addonKey === row.key);
      const heldQty = rows.reduce((n, h) => n + h.qty, 0);
      const delta = i.qty - heldQty;
      if (delta === 0) return fail("invalid", `You already hold ${heldQty} of ${row.name}.`);
      if (delta < 0) {
        const assigned = st.assignments.filter((a) => a.addonKey === row.key).length;
        if (i.qty < assigned) return fail("invalid", `${assigned} ${assigned === 1 ? "person has" : "people have"} ${row.name}. Take it from someone first.`);
        let remove = -delta;
        const newestFirst = rows.slice().sort((a, b) => String(b.startsAt).localeCompare(String(a.startsAt)));
        for (const h of newestFirst) {
          if (remove <= 0) break;
          const take = Math.min(remove, h.qty);
          if (take === h.qty) await store.endHeldAddon(st.org.id, h.id);
          else await store.setHeldAddonQty(st.org.id, h.id, h.qty - take);
          remove -= take;
        }
        await store.insertOrder(st.org.id, { key: i.idempotencyKey, at: now(), kind: "addon", summary: `${row.name}: ${heldQty} to ${i.qty}`, amountCents: 0, status: "completed", by: ctx.personId });
        await activity(ctx, st.org.id, "Add-on reduced", `${row.name}: ${heldQty} to ${i.qty}. Nothing charged or refunded; the next bill uses ${i.qty}.`);
        return { ok: true, message: `${row.name}: now ${i.qty}. Nothing is charged or refunded; the next bill uses the lower number.` };
      }
      const state = addonState(st, row, main);
      if (state === "not_offered") return fail("blocked", `Not offered with ${planName(main)}.`);
      if (state === "included") return fail("invalid", `${row.name} is included with ${planName(main)}.`);
      if (state === "contact_sales") return fail("blocked", `${row.name} is sold through sales. Talk to sales.`);
      if (state === "not_on_sale") return fail("blocked", row.reason || `${row.name} is not on sale.`);
      if (row.maxQty > 0 && i.qty > row.maxQty) return fail("invalid", `At most ${row.maxQty} of ${row.name}.`);
      const unit = addonUnitCents(st, row, main);
      const period = unit * R.cycleMonths(cycleOf(st));
      const { days } = R.cycleBounds(st.sub.renewal, cycleOf(st));
      const left = R.daysLeft(clock(), st.sub.renewal);
      const sub = R.prorateCents(period * delta, days, left) + (row.setupFeeCents || 0) * delta;
      const charge = inTrial(st) ? R.withTax(0, 0) : await priced(st, sub, "addon");
      const note = `${delta} more × ${row.name} (${heldQty} to ${i.qty}), prorated to ${st.sub.renewal}`;
      const pay = await collect(ctx, st, "addon", charge.totalCents, i.idempotencyKey, note, i.payWith, i.payCardId);
      if (!pay.ok) return pay;
      const order = await store.insertOrder(st.org.id, { key: i.idempotencyKey, at: now(), kind: "addon", summary: note, amountCents: charge.totalCents, status: "completed", by: ctx.personId });
      if (pay.payment) {
        await store.updatePayment(st.org.id, pay.payment.id, { orderId: order.id });
        await invoiceFor(st.org.id, st, [{ label: note, qty: delta, unitCents: Math.round(charge.subtotalCents / delta), amountCents: charge.subtotalCents }], charge, pay.payment, `${clock()} to ${st.sub.renewal}`);
      }
      await store.insertHeldAddon(st.org.id, { addonKey: row.key, name: row.name, qty: delta, unitCents: unit, setupFeeCents: row.setupFeeCents || 0, per: row.per, startsAt: clock(), endsAt: st.sub.renewal, chargeToken: pay.payment ? pay.payment.id : order.id });
      await activity(ctx, st.org.id, "Add-on bought", `${note}: ${fmt(charge.totalCents)}.`);
      return { ok: true, message: `${row.name}: now ${i.qty} (${delta} added for ${fmt(charge.totalCents)}).` };
    }),

    assignAddon: (ctx, i) => act(ctx, "assignAddon", { roles: ADMINS }, async (st) => {
      const row = catalogueRow(st, i.addonId);
      const qty = st.held.filter((h) => h.addonKey === (row && row.key)).reduce((n, h) => n + h.qty, 0);
      if (!row || !qty) return fail("invalid", "Buy the add-on first.");
      const asked = Array.from(new Set(Array.isArray(i.personIds) ? i.personIds : []));
      for (const id of asked) {
        const p = personBy(st, id);
        if (!p || !seatOfPerson(st, id)) return fail("invalid", "Everyone given an add-on must hold a seat.");
        const s = addonState(st, row, seatPlan(st, seatOfPerson(st, id)));
        if (s !== "ok" && s !== "included") return fail("blocked", `${row.name} is not offered with ${planName(seatPlan(st, seatOfPerson(st, id)))} (${nameOf(p)}).`);
      }
      const current = st.assignments.filter((a) => a.addonKey === row.key).map((a) => a.personId);
      let next = asked;
      if (ctx.role === "location_admin") {
        if (asked.some((id) => !canTouchPerson(ctx, st, personBy(st, id)))) return fail("blocked", "You can only give add-ons to people in your location.");
        next = current.filter((id) => !canTouchPerson(ctx, st, personBy(st, id))).concat(asked);
      }
      if (next.length > qty) return fail("invalid", `Only ${qty} of ${row.name} ${qty === 1 ? "is" : "are"} purchased.`);
      await store.setAddonAssignments(st.org.id, row.key, next);
      await activity(ctx, st.org.id, "Add-on assigned", `${row.name}: ${next.length} of ${qty} assigned.`);
      return { ok: true, message: `${row.name}: ${next.length} of ${qty} assigned.` };
    }),

    topUp: (ctx, i) => act(ctx, "topUp", { roles: OWNER, key: i && i.idempotencyKey, paymentIsTheOrder: true }, async (st) => {
      if (cardsOff()) return cardOff();
      if (!Number.isInteger(i.amountCents) || i.amountCents < R.MIN_CARD_CENTS) return fail("invalid", `Top up at least ${fmt(R.MIN_CARD_CENTS)}.`);
      if (!primaryCard(st)) return fail("declined", "There is no card on file. Add a card, then try again.");
      const r = await topUpCore(ctx, st, i.amountCents, i.idempotencyKey, "Top-up");
      return r.ok ? { ok: true, message: `${fmt(i.amountCents)} added to the wallet.` } : r;
    }),

    setAutoTopUp: (ctx, on, belowCents, addCents) => act(ctx, "setAutoTopUp", { roles: OWNER }, async (st) => {
      if (![belowCents, addCents].every((n) => Number.isInteger(n) && n >= 0)) return fail("invalid", "Amounts must be whole cents.");
      if (on && addCents < R.MIN_CARD_CENTS) return fail("invalid", `The refill must be at least ${fmt(R.MIN_CARD_CENTS)}.`);
      const s = Object.assign({}, st.settings, { autoTopUp: { on: !!on, belowCents, addCents } });
      await store.saveSettings(st.org.id, s);
      await activity(ctx, st.org.id, "Auto top-up", on ? `On: add ${fmt(addCents)} when a charge is not covered.` : "Off.");
      return { ok: true, message: on ? "Auto top-up is on." : "Auto top-up is off." };
    }),

    setPaySettings: (ctx, pay) => act(ctx, "setPaySettings", { roles: OWNER }, async (st) => {
      const next = Object.assign({}, st.settings.pay);
      for (const k of Object.keys(pay || {})) {
        if (!R.CHARGE_KINDS.includes(k) || !R.PAY_SOURCES.includes(pay[k])) return fail("invalid", `"${k}: ${pay[k]}" is not a payment setting.`);
        next[k] = pay[k];
      }
      await store.saveSettings(st.org.id, Object.assign({}, st.settings, { pay: next }));
      await activity(ctx, st.org.id, "Payment settings", R.CHARGE_KINDS.map((k) => `${k}=${next[k]}`).join(", "));
      return { ok: true, message: "Payment settings saved." };
    }),

    createLocation: (ctx, i) => act(ctx, "createLocation", { roles: OWNER }, async (st) => {
      const name = String((i && i.name) || "").trim();
      if (!name || name.length > 50) return fail("invalid", "Give the location a name (up to 50 characters).");
      if (st.locations.some((l) => l.name.toLowerCase() === name.toLowerCase())) return fail("conflict", `${name} already exists.`);
      if (i.adminPersonId && !personBy(st, i.adminPersonId)) return fail("invalid", "Choose the Location Admin from your people.");
      /* sites.city / country / postal_code are NOT NULL: city defaults to
         'Unknown', country to the company's country. */
      const loc = await store.insertLocation(st.org.id, {
        name, address: String(i.address || ""), region: String(i.region || ""), timezone: String(i.timezone || ""),
        city: String(i.city || "").trim() || "Unknown", country: String(i.country || "").trim() || st.org.country || "Unknown",
        postalCode: String(i.postalCode || "").trim().slice(0, 10), adminPersonId: i.adminPersonId || null, active: true,
      });
      st.locations.push(loc);
      let extra = "";
      if (i.newAdmin && i.newAdmin.email) {
        const main = mainPlan(st);
        if (!main) return fail("invalid", "Start a subscription first.");
        const r = await doInvite(ctx, st, { people: [i.newAdmin], role: "location_admin", locationId: loc.id, groupId: null, planUuid: main.uuid }, `location-admin:${loc.id}`);
        extra = r.ok ? ` ${r.message}` : ` The admin was not invited: ${r.message}`;
      }
      await activity(ctx, st.org.id, "Location created", name, "done", loc.id);
      return { ok: true, message: `${name} created.${extra}` };
    }),

    updateLocation: (ctx, id, i) => act(ctx, "updateLocation", { roles: OWNER }, async (st) => {
      const loc = st.locations.find((l) => l.id === id);
      if (!loc) return fail("invalid", "No such location.");
      const patch = {};
      ["name", "address", "region", "timezone", "city", "country", "postalCode"].forEach((k) => { if (i && i[k] !== undefined) patch[k] = String(i[k]).trim(); });
      if (patch.name === "") return fail("invalid", "The name cannot be empty.");
      if (patch.name && st.locations.some((l) => l.id !== id && l.name.toLowerCase() === patch.name.toLowerCase())) return fail("conflict", `${patch.name} already exists.`);
      if (i && i.adminPersonId !== undefined) {
        if (i.adminPersonId && !personBy(st, i.adminPersonId)) return fail("invalid", "Choose the Location Admin from your people.");
        patch.adminPersonId = i.adminPersonId || null;
      }
      await store.updateLocation(st.org.id, id, patch);
      await activity(ctx, st.org.id, "Location edited", patch.name || loc.name, "done", id);
      return { ok: true, message: "Location saved." };
    }),

    setLocationActive: (ctx, id, active) => act(ctx, "setLocationActive", { roles: OWNER }, async (st) => {
      const loc = st.locations.find((l) => l.id === id);
      if (!loc) return fail("invalid", "No such location.");
      if (!active) {
        const n = st.people.filter((p) => p.locationId === id).length;
        if (n) return fail("blocked", `Move the ${n} ${n === 1 ? "person" : "people"} at ${loc.name} first.`);
      }
      await store.updateLocation(st.org.id, id, { active: !!active });
      await activity(ctx, st.org.id, active ? "Location reactivated" : "Location deactivated", loc.name, "done", id);
      return { ok: true, message: `${loc.name} is ${active ? "active" : "deactivated"}.` };
    }),

    simulateRenewal: (ctx) => act(ctx, "simulateRenewal", { roles: OWNER }, async (st) => {
      if (!st.sub) return fail("invalid", "There is no subscription.");
      /* Simulated gateway: run the next renewal now (prototype "Simulate renewal").
         Real gateway: "Renew now" - pays a renewal that is DUE (today or earlier,
         e.g. retrying after a hold); never early. */
      if (!gateway.simulated && R.parseDay(st.sub.renewal) > R.parseDay(clock())) return fail("blocked", `Nothing is due before ${st.sub.renewal}. Real renewals are never taken early.`);
      const r = await renewOrg(ctx, st, gateway.simulated ? st.sub.renewal : clock(), true);
      if (r.skipped === "card payments off") return Object.assign(fail("blocked", r.message), { cardOff: true });
      return { ok: true, message: r.message };
    }),

    cancelSubscription: (ctx, cancel) => act(ctx, "cancelSubscription", { roles: OWNER }, async (st) => {
      if (!st.sub) return fail("invalid", "There is no subscription.");
      st.sub.cancelAtRenewal = !!cancel;
      await store.saveSubscription(st.org.id, st.sub);
      await activity(ctx, st.org.id, cancel ? "Cancellation scheduled" : "Cancellation undone", cancel ? `Ends on ${st.sub.renewal}.` : "The subscription continues.");
      return { ok: true, message: cancel ? `The subscription ends on ${st.sub.renewal}. You can undo this until then.` : "The subscription continues." };
    }),

    signUp: (ctx, i) => act(ctx, "signUp", { roles: OWNER, key: i && i.idempotencyKey }, async (st) => {
      if (st.sub && st.sub.state !== "cancelled") return fail("conflict", st.sub.state === "trial_ended" ? "The free trial has ended. Use Renew now to buy the plan." : "This organization already has a subscription.");
      const plan = st.planBy.get(i.planUuid);
      if (!plan) return fail("invalid", "Choose a plan.");
      if (R.isSalesLed(plan)) return fail("blocked", `${planName(plan)} is sold through sales. Talk to sales.`);
      const cycle = i.cycle === "YEARLY" ? "YEARLY" : "MONTHLY";
      const seats = Number(i.seats);
      if (!Number.isInteger(seats) || seats < 1 || seats > MAX_SEATS_PER_ORDER) return fail("invalid", "Enter how many people.");
      const price = R.seatPrice(plan, cycle);
      if (!price) return fail("invalid", `${planName(plan)} has no ${cycle.toLowerCase()} price.`);
      const today = clock();
      /* As live sign-up (AuthController): a trial only when plans.trial_period > 0,
         for that many days; a card is required unless trial_requires_card = 'N'. */
      const trialDays = Number(plan.trial_period) || 0;
      const trialOk = !!i.trial && trialDays > 0;
      if (i.trial && !trialOk) return fail("invalid", `${planName(plan)} does not offer a free trial.`);
      if (trialOk && plan.trial_requires_card !== "N" && !primaryCard(st)) return fail("invalid", "This trial needs a card on file. Nothing is charged until the trial ends.");
      let sub;
      let pay = { ok: true, payment: null };
      const charge = trialOk ? R.withTax(0, 0) : await priced(st, price.periodCents * seats, "signup");
      if (trialOk) {
        const t = R.startTrial(today, trialDays || Number(st.settings.trialDays) || 14);
        sub = { cycle, renewal: t.firstBill, cancelAtRenewal: false, trialStart: t.start, trialEnd: t.end, state: "trial", mainPlanUuid: plan.uuid, pendingCycle: null, renewalAttempts: 0 };
      } else {
        sub = { cycle, renewal: R.nextRenewal(today, cycle), cancelAtRenewal: false, trialStart: null, trialEnd: null, state: "active", mainPlanUuid: plan.uuid, pendingCycle: null, renewalAttempts: 0 };
        st.sub = sub;
        pay = await collect(ctx, st, "renewal", charge.totalCents, i.idempotencyKey, `Sign-up: ${seats} × ${planName(plan)}, ${today} to ${sub.renewal}`);
        if (!pay.ok) return pay;
      }
      await store.saveSubscription(st.org.id, sub);
      st.sub = sub;
      const order = await store.insertOrder(st.org.id, { key: i.idempotencyKey, at: now(), kind: "subscription", summary: `${seats} × ${planName(plan)}, ${cycle.toLowerCase()}${trialOk ? `, free trial until ${sub.trialEnd}` : ""}${i.promoCode ? ` (promo code "${String(i.promoCode).slice(0, 15)}" recorded, not applied)` : ""}`, amountCents: trialOk ? 0 : charge.totalCents, status: "completed", by: ctx.personId });
      if (pay.payment) {
        await store.updatePayment(st.org.id, pay.payment.id, { orderId: order.id });
        await invoiceFor(st.org.id, st, [{ label: planName(plan), qty: seats, unitCents: price.periodCents, amountCents: price.periodCents * seats }], charge, pay.payment, `${today} to ${sub.renewal}`);
      }
      const rows = await store.insertSeats(st.org.id, Array.from({ length: seats }, () => ({ planUuid: plan.uuid, status: "unassigned", boughtAt: today, orderId: order.id, history: [{ at: today, event: "Bought at sign-up" }] })));
      if (st.org.ownerPersonId && !seatOfPerson(st, st.org.ownerPersonId)) {
        await store.updateSeat(st.org.id, rows[0].id, { status: "assigned", personId: st.org.ownerPersonId, assignedAt: now() });
      }
      await activity(ctx, st.org.id, "Signed up", `${seats} × ${planName(plan)} ${cycle.toLowerCase()}${trialOk ? `, trial until ${sub.trialEnd}` : `, ${fmt(charge.totalCents)}`}.`);
      return { ok: true, message: trialOk ? `Free trial until ${sub.trialEnd}. Nothing is charged today.` : `Subscribed. ${fmt(charge.totalCents)} paid.` };
    }),

    /* ------------------------------------------------- quotes (read only) */

    async quote(ctx, q) {
      if (ctx.role !== "owner") return fail("blocked", "Only the Account Owner sees prices.");
      const st = await loadState(ctx.orgId, ctx.auth);
      if (!st || !st.sub) return fail("invalid", "There is no subscription.");
      const policy = policyOf(st);
      const cycle = cycleOf(st);
      if (q.kind === "seats") {
        const plan = st.planBy.get(q.planUuid);
        const r = plan ? R.quoteSeats(plan, Number(q.qty), cycle, clock(), st.sub.renewal, policy) : null;
        if (r) r.charge = await priced(st, r.charge.subtotalCents, "quote");
        return r ? { ok: true, quote: r } : fail("invalid", "That cannot be quoted.");
      }
      if (q.kind === "plan_change") {
        const seat = st.seats.find((s) => s.id === q.seatId);
        const to = st.planBy.get(q.toPlanUuid);
        const from = seat && seatFromPlan(st, seat);
        const r = from && to ? R.quotePlanChange({ from, to, cycle, when: q.when === "now" ? "now" : "renewal", today: clock(), renewal: st.sub.renewal, policy }) : null;
        if (r) r.charge = await priced(st, r.charge.subtotalCents, "quote");
        return r ? { ok: true, quote: r } : fail("invalid", "That cannot be quoted.");
      }
      if (q.kind === "bill") {
        const main = mainPlan(st);
        const seats = st.seats.filter((s) => s.status !== "revoked").map((s) => ({ seatId: s.id, plan: seatPlan(st, s) || { uuid: "none", plan_name: "No plan", billing_model: "QUOTE" } }));
        const addons = st.held.map((h) => { const row = catalogueRow(st, h.addonKey); const unit = row ? addonUnitCents(st, row, main) : null; return unit ? { addonId: h.addonKey, name: row.name, qty: h.qty, unitCents: unit * R.cycleMonths(cycle) } : null; }).filter(Boolean);
        const b = R.buildBill(seats, addons, cycle, 0);
        const t = await priced(st, b.subtotalCents, "quote");
        return { ok: true, quote: Object.assign(b, { taxCents: t.taxCents, totalCents: t.totalCents }) };
      }
      return fail("invalid", "Unknown quote.");
    },

    /* ------------------------------------------------ super admin + jobs */

    async organizations(ctx, opts = {}) {
      if (ctx.role !== "super_admin") return fail("blocked", "Super Admin only.");
      const ids = await store.listOrgIds();
      const offset = Math.max(0, Number(opts.offset) || 0);
      const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
      const page = ids.slice(offset, offset + limit);
      const out = [];
      for (const id of page) {
        const snap = await snapshotFor(Object.assign({}, ctx, { orgId: id }), id);
        if (snap) out.push(snap);
      }
      return { ok: true, total: ids.length, offset, limit, organizations: out };
    },

    /** The nightly job: every org whose renewal (or trial end) is on or before asOf. */
    async runRenewals(asOf = clock()) {
      const results = [];
      for (const orgId of await store.listOrgIds()) {
        try {
          await store.withOrgLock(orgId, async () => {
            const st = await loadState(orgId, null);
            if (!st || !st.sub) return;
            let r;
            try {
              r = await renewOrg(systemCtx(orgId), st, asOf);
            } catch (e) {
              if (!e || !e.licensingCode) throw e;
              r = { ok: false, message: `${e.message} Nothing was charged.` };
            }
            await syncCompany(orgId);
            if (!r.skipped) results.push(Object.assign({ orgId }, r));
          });
        } catch (e) {
          results.push({ orgId, ok: false, message: e && e.message });
        }
      }
      return results;
    },

    /** The daily lifecycle job: moves each licensing company between states,
        sends the notices, logs every move. Run AFTER runRenewals. */
    /** E-mails the unsent lifecycle notices (LICENSING_NOTICES_EMAIL=on, or
        opts.force). Separate from the moves: a mail failure never blocks one. */
    async sendNotices(opts = {}) {
      if (!opts.force && !NOTICES.on()) return { sent: 0, failed: 0, skipped: 0, off: true };
      const m = mailer || NOTICES.createPlatformMailer();
      return NOTICES.sendPending({
        store, mailer: m, orgIds: await store.listOrgIds(), log: opts.log || ((l) => console.log(l)),
        contextFor: async (orgId) => {
          const st = await loadState(orgId, null);
          const v = st ? lifecycleView(st) : null;
          return { orgName: st && st.org.name, dueDate: v && v.dueDate, nextOn: v && v.next && v.next.on, nextState: v && v.next && v.next.state };
        },
      });
    },

    async runLifecycle(asOf = clock(), opts = {}) {
      const releaseNumbers = opts.releaseNumbers !== undefined ? !!opts.releaseNumbers : String(process.env.LICENSING_RELEASE_NUMBERS || "").toLowerCase() === "on";
      const out = [];
      for (const orgId of await store.listOrgIds()) {
        try {
          await store.withOrgLock(orgId, async () => {
            const st = await loadState(orgId, null);
            if (!st || !st.sub) return;
            const r = await stepLifecycle(Object.assign(systemCtx(orgId), { actorName: "Lifecycle job" }), st, asOf, { releaseNumbers });
            await syncCompany(orgId);
            if (r) out.push(r);
          });
        } catch (e) {
          out.push({ orgId, ok: false, message: e && e.message });
        }
      }
      /* after every move is saved; failures are only logged and retried */
      try { await api.sendNotices({ force: opts.sendNotices, log: opts.log }); } catch (e) { console.error("[licensing notices]", e && e.message); }
      return out;
    },

    /** What runLifecycle would do today, changing nothing (expiry report). */
    async previewLifecycle(asOf = clock()) {
      const out = [];
      for (const orgId of await store.listOrgIds()) {
        const st = await loadState(orgId, null);
        if (!st || !st.sub) continue;
        const notices = await store.listNotices(orgId);
        const f = notices.find((n) => n.kind === "final_release_notice");
        const t = LC.targetState({ sub: st.sub, settings: st.settings, today: asOf, exempt: !!st.lifecycle.exempt, graceExtensionDays: st.lifecycle.graceExtensionDays, finalNoticeOn: f ? f.forDate : null, paymentPending: await store.paymentPending(orgId), portOutInProgress: await store.portOutInProgress(orgId) });
        const paid = await store.renewalPaid(orgId, st.sub.renewal);
        out.push({ orgId, from: st.sub.state, to: paid && LC.UNPAID.includes(st.sub.state) ? "active (paid)" : t.state, day: t.day, blockers: t.blockers || [], exempt: !!st.lifecycle.exempt });
      }
      return out;
    },

    /** Super admin (owner decision 28 Oct 2026 - the one write a super admin
        has): grace extension, exempt flag, undo of the last lifecycle move. */
    async lifecycleAdmin(ctx, orgId, i = {}) {
      if (ctx.role !== "super_admin") return fail("blocked", "Super Admin only.");
      let message = "";
      await store.withOrgLock(orgId, async () => {
        const st = await loadState(orgId, null);
        if (!st || !st.sub) { message = "No subscription."; return; }
        const lc = Object.assign({}, st.lifecycle);
        if (i.extendGraceDays !== undefined) {
          const n = Number(i.extendGraceDays);
          if (!Number.isInteger(n) || n < 0 || n > 365) { message = "invalid"; return; }
          lc.graceExtensionDays = n;
        }
        if (i.exempt !== undefined) lc.exempt = !!i.exempt;
        await store.saveLifecycle(orgId, Object.assign(lc, { updatedBy: ctx.personId }));
        const sa = Object.assign({}, ctx, { orgId, actorName: ctx.actorName || "Super Admin" });
        if (i.extendGraceDays !== undefined || i.exempt !== undefined) await activity(sa, orgId, "Lifecycle settings", `grace extension ${lc.graceExtensionDays} day(s); exempt ${lc.exempt ? "yes" : "no"}.`);
        if (i.undo) {
          const last = (await store.listMoves(orgId)).find((m) => !m.undoneAt);
          if (!last) { message = "Nothing to undo."; return; }
          const restorable = (await store.listTouches(orgId)).filter((t) => !t.restoredAt && t.restorable && t.at >= last.at);
          for (const t of restorable) {
            if (t.kind === "user") await store.setUserStatus(orgId, t.ref, t.prev || "ACTIVE");
            await store.markTouchRestored(orgId, t.id, now());
          }
          st.sub.state = last.from;
          await store.saveSubscription(orgId, st.sub);
          await store.markMoveUndone(orgId, last.id, now());
          await activity(sa, orgId, "Lifecycle move undone", `${last.to} back to ${last.from}.`);
        }
        await syncCompany(orgId);
        message = "Saved.";
      });
      if (message === "invalid") return fail("invalid", "Grace extension must be 0-365 days.");
      if (message !== "Saved.") return fail("invalid", message);
      return { ok: true, message, snapshot: await snapshotFor(ctx, orgId) };
    },
  };
  return api;
}

module.exports = { CARD_PAYMENTS_OFF, createLicensingService, roleFromSystem, systemFromRole, deriveCompany, DEFAULT_SETTINGS };
