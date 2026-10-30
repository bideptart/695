"use strict";
/* In-memory licensing store. Used by the tests and as the reference for the
   STORE INTERFACE that store.sequelize.js implements against MySQL. Every method
   is async and every one takes the organization id first, so the database
   driver can scope every query by company_uuid.

   Store interface (shapes are documented in docs/LICENSING-CONTRACT.md §4):

     withOrgLock(orgId, fn)                 run fn alone for this org (DB: transaction + row lock)
     listOrgIds()
     getOrg(orgId)                          {id, code, name, ownerPersonId, createdAt}
     getSubscription(orgId) / saveSubscription(orgId, sub)
     syncCompany(orgId, fields)             companies plan columns (licensingService.deriveCompany); INACTIVE kept
     getSettings(orgId) / saveSettings(orgId, settings)
     listPlans()                            live plan records (status 'A', not deleted)
     listCatalogue() / listOverrides()      addon_catalogue rows / addon_plan_overrides rows
     listPeople(orgId) / listLocations(orgId) / listGroups(orgId, auth)
     insertLocation(orgId, loc) / updateLocation(orgId, id, patch)
     listSeats(orgId) / insertSeats(orgId, seats) / updateSeat(orgId, id, patch)
     listScheduled(orgId) / upsertScheduled(orgId, change) / cancelScheduled(orgId, seatId, status)
     listHeldAddons(orgId) / insertHeldAddon(orgId, row) / endHeldAddon(orgId, id) / setHeldAddonQty(orgId, id, qty)
     setPersonRole(orgId, personId, systemRole)  users.role (+ role_uuid of that system role; custom role cleared)
     listAddonAssignments(orgId) / setAddonAssignments(orgId, addonKey, personIds)
     walletBalance(orgId) / creditWallet(orgId, cents, entry) / debitWallet(orgId, cents, entry) -> balance | null
     listWalletEntries(orgId) / listCards(orgId)
     findOrderByKey(orgId, key) / insertOrder / listOrders
     findPaymentByKey(orgId, key) / insertPayment / listPayments
     insertInvoice / updateInvoice / listInvoices
     insertActivity / listActivity
     insertSalesRequest / listSalesRequests
     mirrorBilling(orgId, payment)          copy of a paid payment into the existing billings table
     listBillingRows(orgId)                 the company's existing billings rows (raw columns), NOT the
                                            licensing mirrors; lib/billingHistory.js maps them
*/

const crypto = require("crypto");

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const uuid = () => crypto.randomUUID();

function createMemoryStore(seed = {}) {
  const db = {
    orgs: new Map(),
    plans: clone(seed.plans || []),
    catalogue: clone(seed.catalogue || []),
    overrides: clone(seed.overrides || []),
  };
  const org = (orgId) => {
    const o = db.orgs.get(orgId);
    if (!o) throw new Error(`no such organization ${orgId}`);
    return o;
  };
  const locks = new Map();

  function addOrg(o) {
    db.orgs.set(o.id, {
      org: { id: o.id, code: o.code || o.id, name: o.name || o.id, ownerPersonId: o.ownerPersonId, createdAt: o.createdAt || "2026-01-01", country: o.country || "US" },
      /* The companies row's plan columns, as live code reads them. */
      company: Object.assign({ plan_status: "ACTIVE", plan_expiration_date: o.subscription ? o.subscription.renewal : null, plan_uuid: null, plan_duration: 1, licenses: 0, is_trial: "N" }, clone(o.company || {})),
      subscription: clone(o.subscription || null),
      settings: clone(o.settings || null),
      people: clone(o.people || []),
      locations: clone(o.locations || []),
      groups: clone(o.groups || []),
      seats: clone(o.seats || []).map((s) => Object.assign({ history: [], invitedEmail: null, assignedAt: null }, s)),
      scheduled: clone(o.scheduled || []),
      heldAddons: clone(o.heldAddons || []),
      assignments: clone(o.assignments || []),
      walletCents: o.walletCents || 0,
      walletEntries: [],
      cards: clone(o.cards || []),
      orders: [], payments: [], invoices: [], activity: [], salesRequests: [], billings: [],
      /* billings rows as the table holds them (seed: org.billingRows); mirrors are added by mirrorBilling */
      billingRows: clone(o.billingRows || []),
      lifecycle: clone(o.lifecycle || null), moves: [], touches: [], notices: [],
      numbers: clone(o.numbers || []), releasedNumbers: [], portOut: !!o.portOut,
    });
  }
  (seed.orgs || []).forEach(addOrg);

  const store = {
    _db: db,
    addOrg,
    async withOrgLock(orgId, fn) {
      const prev = locks.get(orgId) || Promise.resolve();
      let release;
      const mine = new Promise((r) => (release = r));
      locks.set(orgId, prev.then(() => mine));
      await prev;
      try { return await fn(); } finally { release(); }
    },
    async listOrgIds() { return Array.from(db.orgs.keys()); },
    async getOrg(orgId) { return clone(org(orgId).org); },
    async getSubscription(orgId) { return clone(org(orgId).subscription); },
    /* lib/ensureSubscription.js on the in-memory rows: the backfill's decision
       for one company, applied only when it creates a subscription. */
    async ensureSubscription(orgId) {
      const o = org(orgId);
      if (o.subscription) return { created: false, report: [] };
      const live = o.seats.filter((x) => x.status !== "revoked");
      const row = Object.assign({ uuid: orgId }, o.company, {
        licences_without_plan: o.seats.filter((x) => !x.planUuid).length,
        licence_rows: live.length,
        owner_has_licence: live.some((x) => x.personId && x.personId === o.org.ownerPersonId) ? 1 : 0,
      });
      const ES = require("./ensureSubscription");
      const p = ES.decide(row, false);
      if (!ES.writesSubscription(p)) return { created: false, report: p.report };
      const today = new Date().toISOString().slice(0, 10);
      for (const w of p.writes) {
        if (w.what === "license_plan") o.seats.forEach((x) => { if (!x.planUuid) x.planUuid = w.plan; });
        else if (w.what === "subscription") o.subscription = { cycle: w.cycle, renewal: w.renewal, cancelAtRenewal: false, trialStart: null, trialEnd: w.trialEnd, state: w.state, mainPlanUuid: w.mainPlan, pendingCycle: null, renewalAttempts: 0 };
        else if (w.what === "add_seats") for (let n = 0; n < w.count; n++) o.seats.push({ id: uuid(), personId: null, planUuid: w.plan, status: "unassigned", boughtAt: today, history: [{ at: today, event: ES.SEAT_EVENT }], invitedEmail: null, assignedAt: null });
        else if (w.what === "licenses") o.company.licenses = w.to;
        /* "settings": an empty row reads as the defaults, which a missing one already does here. */
      }
      return { created: true, report: p.report, writes: clone(p.writes) };
    },
    async saveSubscription(orgId, sub) { org(orgId).subscription = clone(sub); },
    async syncCompany(orgId, f) {
      const c = org(orgId).company;
      const status = c.plan_status === "INACTIVE" ? "INACTIVE" : f.plan_status;
      Object.assign(c, clone(f), { plan_status: status });
    },
    async getSettings(orgId) { return clone(org(orgId).settings); },
    async saveSettings(orgId, s) { org(orgId).settings = clone(s); },
    async listPlans() { return clone(db.plans); },
    async listCatalogue() { return clone(db.catalogue); },
    async listOverrides() { return clone(db.overrides); },
    async listPeople(orgId) { return clone(org(orgId).people); },
    async listLocations(orgId) { return clone(org(orgId).locations); },
    async listGroups(orgId) { return clone(org(orgId).groups); },
    async insertLocation(orgId, loc) { const row = Object.assign({ id: uuid(), active: true }, clone(loc)); org(orgId).locations.push(row); return clone(row); },
    async updateLocation(orgId, id, patch) {
      const l = org(orgId).locations.find((x) => x.id === id);
      if (!l) return null;
      Object.assign(l, clone(patch));
      return clone(l);
    },
    async listSeats(orgId) { return clone(org(orgId).seats); },
    async insertSeats(orgId, seats) {
      const rows = seats.map((s) => Object.assign({ id: uuid(), history: [], invitedEmail: null, assignedAt: null, personId: null }, clone(s)));
      org(orgId).seats.push(...rows);
      return clone(rows);
    },
    async updateSeat(orgId, id, patch) {
      const s = org(orgId).seats.find((x) => x.id === id);
      if (!s) return null;
      const h = patch.historyAppend;
      const p = Object.assign({}, patch);
      delete p.historyAppend;
      Object.assign(s, clone(p));
      if (h) s.history.push(clone(h));
      return clone(s);
    },
    async listScheduled(orgId) { return clone(org(orgId).scheduled.filter((c) => c.status === "scheduled")); },
    async upsertScheduled(orgId, change) {
      const o = org(orgId);
      o.scheduled.forEach((c) => { if (c.seatId === change.seatId && c.status === "scheduled") c.status = "replaced"; });
      const row = Object.assign({ id: uuid(), status: "scheduled" }, clone(change));
      o.scheduled.push(row);
      return clone(row);
    },
    async cancelScheduled(orgId, seatId, status = "cancelled") {
      let n = 0;
      org(orgId).scheduled.forEach((c) => { if (c.seatId === seatId && c.status === "scheduled") { c.status = status; n++; } });
      return n;
    },
    async listHeldAddons(orgId) { return clone(org(orgId).heldAddons.filter((a) => a.status === "ACTIVE")); },
    async insertHeldAddon(orgId, row) { const r = Object.assign({ id: uuid(), status: "ACTIVE" }, clone(row)); org(orgId).heldAddons.push(r); return clone(r); },
    async setHeldAddonQty(orgId, id, qty) { const r = org(orgId).heldAddons.find((a) => a.id === id); if (r) r.qty = qty; },
    async setPersonRole(orgId, personId, systemRole) { const p = org(orgId).people.find((x) => x.id === personId); if (p) p.role = systemRole; },
    async endHeldAddon(orgId, id) { const r = org(orgId).heldAddons.find((a) => a.id === id); if (r) r.status = "ENDED"; },
    async listAddonAssignments(orgId) { return clone(org(orgId).assignments); },
    async setAddonAssignments(orgId, addonKey, personIds) {
      const o = org(orgId);
      o.assignments = o.assignments.filter((a) => a.addonKey !== addonKey).concat(personIds.map((personId) => ({ addonKey, personId })));
    },
    async walletBalance(orgId) { return org(orgId).walletCents; },
    async creditWallet(orgId, cents, entry) {
      const o = org(orgId);
      if (entry.key && o.walletEntries.some((e) => e.key === entry.key)) return o.walletCents;
      o.walletCents += cents;
      o.walletEntries.unshift(Object.assign({ id: uuid() }, clone(entry), { amountCents: cents, balanceAfterCents: o.walletCents }));
      return o.walletCents;
    },
    async debitWallet(orgId, cents, entry) {
      const o = org(orgId);
      if (entry.key && o.walletEntries.some((e) => e.key === entry.key)) return o.walletCents;
      if (o.walletCents < cents) return null;
      o.walletCents -= cents;
      o.walletEntries.unshift(Object.assign({ id: uuid() }, clone(entry), { amountCents: -cents, balanceAfterCents: o.walletCents }));
      return o.walletCents;
    },
    async listWalletEntries(orgId) { return clone(org(orgId).walletEntries); },
    async listCards(orgId) { return clone(org(orgId).cards); },
    async findOrderByKey(orgId, key) { return clone(org(orgId).orders.find((x) => x.key === key) || null); },
    async insertOrder(orgId, row) { const r = Object.assign({ id: uuid() }, clone(row)); org(orgId).orders.unshift(r); return clone(r); },
    async listOrders(orgId) { return clone(org(orgId).orders); },
    async findPaymentByKey(orgId, key) { return clone(org(orgId).payments.find((x) => x.key === key) || null); },
    async insertPayment(orgId, row) {
      const o = org(orgId);
      if (row.key && o.payments.some((x) => x.key === row.key)) throw Object.assign(new Error("duplicate idempotency key"), { code: "ER_DUP_ENTRY" });
      const r = Object.assign({ id: uuid() }, clone(row));
      o.payments.unshift(r);
      return clone(r);
    },
    async updatePayment(orgId, id, patch) { const p = org(orgId).payments.find((x) => x.id === id); if (p) Object.assign(p, clone(patch)); },
    async listPayments(orgId) { return clone(org(orgId).payments); },
    async insertInvoice(orgId, row) { const o = org(orgId); const r = Object.assign({ id: uuid(), number: `INV-${1000 + o.invoices.length + 1}` }, clone(row)); o.invoices.unshift(r); return clone(r); },
    async updateInvoice(orgId, id, patch) { const i = org(orgId).invoices.find((x) => x.id === id); if (i) Object.assign(i, clone(patch)); },
    async listInvoices(orgId) { return clone(org(orgId).invoices); },
    async insertActivity(orgId, row) { org(orgId).activity.unshift(Object.assign({ id: uuid() }, clone(row))); },
    async listActivity(orgId) { return clone(org(orgId).activity); },
    async insertSalesRequest(orgId, row) { const r = Object.assign({ id: uuid(), status: "requested" }, clone(row)); org(orgId).salesRequests.unshift(r); return clone(r); },
    async listSalesRequests(orgId) { return clone(org(orgId).salesRequests); },
    async mirrorBilling(orgId, payment) {
      org(orgId).billings.push(clone(payment));
      org(orgId).billingRows.push({ uuid: uuid(), bill_no: null, company_uuid: orgId, plan_uuid: "0", type: { seat: "License Purchase", plan_change: "Plan Payment", renewal: "Plan Renew", addon: "Add-on Purchase", topup: "Account Refill" }[payment.kind] || "Plan Payment", mode: payment.method === "card" ? "Credit Card" : "Wallet", desc: `Licensing: ${payment.note || payment.kind}`, amount: payment.amountCents / 100, total_amount: payment.amountCents / 100, status: "Completed", paid_date: String(payment.at || "").slice(0, 10), charge_token: payment.id, created_at: payment.at });
    },
    /* Mirrors (charge_token = a licensing payment) are left out, as the SQL store does. */
    async listBillingRows(orgId) {
      const ids = new Set(org(orgId).payments.map((p) => p.id));
      return clone(org(orgId).billingRows.filter((r) => !ids.has(r.charge_token)));
    },

    /* --- plan-expiry lifecycle --- */
    async getLifecycle(orgId) { return clone(org(orgId).lifecycle); },
    async saveLifecycle(orgId, lc) { org(orgId).lifecycle = clone(lc); },
    async insertMove(orgId, m) { const r = Object.assign({ id: uuid(), undoneAt: null }, clone(m)); org(orgId).moves.unshift(r); return clone(r); },
    async listMoves(orgId) { return clone(org(orgId).moves); },
    async markMoveUndone(orgId, id, at) { const m = org(orgId).moves.find((x) => x.id === id); if (m) m.undoneAt = at; },
    async insertTouch(orgId, t) { const r = Object.assign({ id: uuid(), restoredAt: null }, clone(t)); org(orgId).touches.push(r); return clone(r); },
    async listTouches(orgId) { return clone(org(orgId).touches); },
    async markTouchRestored(orgId, id, at) { const t = org(orgId).touches.find((x) => x.id === id); if (t) t.restoredAt = at; },
    async recordNotice(orgId, n) { org(orgId).notices.push(clone(n)); },
    async listNotices(orgId) { return clone(org(orgId).notices); },
    async listUnsentNotices(orgId, maxAttempts = 10) { return clone(org(orgId).notices.filter((n) => !n.sentAt && (n.attempts || 0) < maxAttempts)); },
    async markNotice(orgId, n, r) {
      const row = org(orgId).notices.find((x) => x.kind === n.kind && x.forDate === n.forDate);
      if (!row) return;
      if (r.sentAt) row.sentAt = r.sentAt;
      else row.attempts = (row.attempts || 0) + 1;
      row.lastError = r.error || null;
    },
    async listCompanyNumbers(orgId) { return clone(org(orgId).numbers.filter((n) => !n.released)); },
    async releaseNumber(orgId, d) { const n = org(orgId).numbers.find((x) => x.id === d.id); if (n) n.released = true; org(orgId).releasedNumbers.push(d.id); },
    async setUserStatus(orgId, personId, status) { const p = org(orgId).people.find((x) => x.id === personId); if (p) p.status = status; },
    /** The payment record of a renewal: a PAID payment under the renewal's own key. */
    async renewalPaid(orgId, due) {
      const p = org(orgId).payments.find((x) => x.status === "paid" && String(x.key || "").startsWith(`renewal:${orgId}:${due}:`));
      return p ? { id: p.id, forDate: due, at: p.at } : null;
    },
    async paymentPending(orgId) { return org(orgId).payments.some((x) => x.status === "pending"); },
    async portOutInProgress(orgId) { return !!org(orgId).portOut; },
  };
  return store;
}

module.exports = { createMemoryStore };
