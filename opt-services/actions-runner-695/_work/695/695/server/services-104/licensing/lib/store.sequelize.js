"use strict";
/* Licensing store on default-api's MySQL (the store interface of
   store.memory.js). Installed as dist/helpers/licensing/store.sequelize.js.

   Raw SQL with replacements only - no string-built values. Every query is
   scoped by company_uuid. A write action runs inside withOrgLock: one
   transaction that first locks the org's licensing_subscriptions row (or the
   companies row before a subscription exists), so two requests for the same
   organization run one after the other, across processes.

   What it reads and writes (docs/LICENSING-CONTRACT.md §3):
     existing, read     companies, users, plans, addon_catalogue, addon_plan_overrides, cards,
                        sites, tenant ring_groups (through AdminScopeService.groups)
     existing, written  company_licenses (new columns only + new rows), company_addons (new rows,
                        status ENDED), companies.amount (the wallet, atomic +/-), sites (new rows,
                        is_active / admin_user_uuid / name / address / state / timezone),
                        billings (one mirror row per paid licensing payment),
                        company_audit_logs (entity_type 'licensing')
     new                licensing_subscriptions, licensing_settings, license_plan_changes,
                        wallet_entries, licensing_orders, licensing_payments, licensing_invoices,
                        licensing_sales_requests, licensing_addon_assignments */

const crypto = require("crypto");
const { AsyncLocalStorage } = require("async_hooks");

const als = new AsyncLocalStorage();
/* default-api's own connection; a test passes its own with { sequelize }. */
let injected = null;
const sequelize = () => injected || require("../../config/database").sequelize;
const uuid = () => crypto.randomUUID();
const toCents = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 100));
const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const iso = (v) => (v ? (v instanceof Date ? v.toISOString() : new Date(v).toISOString()) : null);
const json = (v, d) => {
  if (v === null || v === undefined) return d;
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch (e) { return d; }
};
const dbTime = (isoStr) => (isoStr ? new Date(isoStr) : new Date());

/* users.role is free text. Resolve the way RoleResolverService.resolveIdentity
   does: custom_role_uuid -> its parent predefined role; else role_uuid ->
   roles.name; else (only when no custom role was set) the text if it already
   IS a system key. A custom role that no longer resolves never falls back to
   the text (a deleted custom role named "ADMIN" must not make an owner). */
const SYSTEM_KEYS = ["ADMIN", "SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
const normaliseSystemRole = (v) => {
  const k = String(v === null || v === undefined ? "" : v).trim().toUpperCase().replace(/_/g, "-");
  return SYSTEM_KEYS.includes(k) ? k : null;
};
function resolveSystemRole(row) {
  if (row.custom_role_uuid) {
    const k = normaliseSystemRole(row.custom_parent_name);
    if (k) return k;
    return null;
  }
  if (row.role_uuid) {
    const k = normaliseSystemRole(row.role_uuid_name);
    if (k) return k;
  }
  if (row.role_text_role_name) { const k = normaliseSystemRole(row.role_text_role_name); if (k) return k; }
  if (row.role_text_custom_parent_name) { const k = normaliseSystemRole(row.role_text_custom_parent_name); if (k) return k; }
  return normaliseSystemRole(row.role);
}
const PEOPLE_SQL = `
  SELECT u.uuid, u.first_name, u.last_name, u.email, u.role, u.role_uuid, u.custom_role_uuid, u.site_uuid, u.status, u.created_at,
         cp.name AS custom_parent_name, ru.name AS role_uuid_name, rt.name AS role_text_role_name, ctp.name AS role_text_custom_parent_name
  FROM users u
  LEFT JOIN custom_roles c   ON c.uuid = u.custom_role_uuid AND c.company_uuid = u.company_uuid
  LEFT JOIN roles cp         ON cp.uuid = c.role_uuid
  LEFT JOIN roles ru         ON ru.uuid = u.role_uuid
  LEFT JOIN roles rt         ON rt.uuid = u.role
  LEFT JOIN custom_roles ct  ON ct.uuid = u.role AND ct.company_uuid = u.company_uuid
  LEFT JOIN roles ctp        ON ctp.uuid = ct.role_uuid
  WHERE u.company_uuid = :orgId AND u.deleted_at IS NULL
  ORDER BY u.created_at ASC, u.id ASC`;

async function q(sql, replacements = {}, type = "SELECT") {
  const s = sequelize();
  const ctx = als.getStore();
  const opts = { replacements, transaction: ctx ? ctx.tx : undefined };
  if (type === "SELECT") return s.query(sql, Object.assign({ type: s.QueryTypes.SELECT }, opts));
  const [result, meta] = await s.query(sql, opts);
  return { result, meta, affectedRows: (result && result.affectedRows) || (meta && meta.affectedRows) || (typeof meta === "number" ? meta : 0) };
}

function createSequelizeStore(options = {}) {
  if (options.sequelize) injected = options.sequelize;
  const groupsFor = options.groupsFor || (async (orgId, auth) => {
    if (!auth || !auth.db_name) return [];
    const svc = require("../../services/AdminScopeService").default;
    const rows = await svc.groups(auth);
    return rows.map((g) => ({ id: g.uuid, name: g.name, locationId: "", memberIds: g.member_uuids || [] }));
  });

  const store = {
    async withOrgLock(orgId, fn) {
      if (als.getStore()) return fn();
      return sequelize().transaction(async (tx) => als.run({ tx }, async () => {
        const sub = await q("SELECT company_uuid FROM licensing_subscriptions WHERE company_uuid = :orgId FOR UPDATE", { orgId });
        if (!sub.length) await q("SELECT uuid FROM companies WHERE uuid = :orgId FOR UPDATE", { orgId });
        return fn();
      }));
    },

    async listOrgIds() {
      const rows = await q("SELECT company_uuid FROM licensing_subscriptions ORDER BY company_uuid");
      return rows.map((r) => r.company_uuid);
    },

    async getOrg(orgId) {
      const [c] = await q("SELECT uuid, name, db_name, country, created_at FROM companies WHERE uuid = :orgId AND deleted_at IS NULL", { orgId });
      if (!c) return null;
      /* The owner = the earliest person whose RESOLVED role is ADMIN. */
      const owner = (await q(PEOPLE_SQL, { orgId })).find((u) => resolveSystemRole(u) === "ADMIN");
      return { id: c.uuid, code: String(c.db_name || c.uuid).replace(/^mcm_/, "").toUpperCase(), name: c.name, country: c.country || null, ownerPersonId: owner ? owner.uuid : null, createdAt: day(c.created_at) };
    },

    async getSubscription(orgId) {
      const [r] = await q("SELECT * FROM licensing_subscriptions WHERE company_uuid = :orgId", { orgId });
      if (!r) return null;
      return {
        id: `SUB-${String(orgId).slice(0, 8).toUpperCase()}`, cycle: r.cycle, renewal: day(r.renewal_date), cancelAtRenewal: !!r.cancel_at_renewal,
        trialStart: day(r.trial_start), trialEnd: day(r.trial_end), state: r.state, mainPlanUuid: r.main_plan_uuid,
        pendingCycle: r.pending_cycle || null, renewalAttempts: Number(r.renewal_attempts) || 0, lastRenewedOn: day(r.last_renewed_on),
      };
    },
    /* A company created by the existing sign-up after the backfill ran has no
       subscription yet: write the backfill's decision for it (lib/ensureSubscription.js).
       Its own transaction and lock; never called inside withOrgLock. */
    async ensureSubscription(orgId) {
      return require("./ensureSubscription").ensureSubscription(orgId, { sequelize: sequelize() });
    },
    async saveSubscription(orgId, s) {
      await q(`INSERT INTO licensing_subscriptions (company_uuid, cycle, renewal_date, state, main_plan_uuid, trial_start, trial_end, cancel_at_renewal, pending_cycle, renewal_attempts, last_renewed_on, created_at, updated_at)
               VALUES (:orgId, :cycle, :renewal, :state, :main, :ts, :te, :cancel, :pending, :attempts, :last, NOW(), NOW())
               ON DUPLICATE KEY UPDATE cycle = VALUES(cycle), renewal_date = VALUES(renewal_date), state = VALUES(state), main_plan_uuid = VALUES(main_plan_uuid),
               trial_start = VALUES(trial_start), trial_end = VALUES(trial_end), cancel_at_renewal = VALUES(cancel_at_renewal), pending_cycle = VALUES(pending_cycle),
               renewal_attempts = VALUES(renewal_attempts), last_renewed_on = VALUES(last_renewed_on), updated_at = NOW()`,
        { orgId, cycle: s.cycle, renewal: s.renewal, state: s.state, main: s.mainPlanUuid, ts: s.trialStart || null, te: s.trialEnd || null, cancel: s.cancelAtRenewal ? 1 : 0, pending: s.pendingCycle || null, attempts: s.renewalAttempts || 0, last: s.lastRenewedOn || null }, "RAW");
    },

    /* companies plan columns, kept in step with the subscription in the SAME
       transaction (licensingService.deriveCompany). INACTIVE (switched off by a
       super admin) is never overwritten. licenses = non-revoked licence rows. */
    async syncCompany(orgId, f) {
      await q(`UPDATE companies SET plan_expiration_date = :exp,
                 plan_status = IF(plan_status = 'INACTIVE', 'INACTIVE', :status),
                 plan_uuid = :plan, plan_duration = :dur, is_trial = :trial,
                 licenses = (SELECT COUNT(*) FROM company_licenses l WHERE l.company_uuid = :orgId AND l.is_license_revoked = 0),
                 updated_at = NOW()
               WHERE uuid = :orgId`,
        { orgId, exp: f.plan_expiration_date, status: f.plan_status, plan: f.plan_uuid, dur: f.plan_duration, trial: f.is_trial }, "RAW");
    },
    async getSettings(orgId) {
      const [r] = await q("SELECT * FROM licensing_settings WHERE company_uuid = :orgId", { orgId });
      if (!r) return null;
      return {
        upgradeCharge: r.upgrade_charge, pay: { renewal: r.pay_renewal, seat: r.pay_seat, plan_change: r.pay_plan_change, addon: r.pay_addon },
        trialDays: Number(r.trial_days), taxRate: Number(r.tax_rate) || 0, holdGraceDays: r.hold_grace_days === undefined || r.hold_grace_days === null ? undefined : Number(r.hold_grace_days),
        suspendDay: r.suspend_day === undefined ? undefined : Number(r.suspend_day), closeDay: r.close_day === undefined ? undefined : Number(r.close_day),
        releaseDay: r.release_day === undefined ? undefined : Number(r.release_day), finalNoticeDays: r.final_notice_days === undefined ? undefined : Number(r.final_notice_days),
        trialNumbersDay: r.trial_numbers_day === undefined ? undefined : Number(r.trial_numbers_day), trialDataDay: r.trial_data_day === undefined ? undefined : Number(r.trial_data_day),
        noticeDays: json(r.notice_days, undefined), pastDueNoticeDays: json(r.past_due_notice_days, undefined),
        autoTopUp: { on: !!r.auto_topup_on, belowCents: Number(r.auto_topup_below_cents) || 0, addCents: Number(r.auto_topup_add_cents) || 0 },
        topUpSteps: json(r.topup_steps, undefined),
      };
    },
    async saveSettings(orgId, s) {
      const steps = Array.isArray(s.topUpSteps) ? JSON.stringify(s.topUpSteps) : null;
      await q(`INSERT INTO licensing_settings (company_uuid, upgrade_charge, pay_renewal, pay_seat, pay_plan_change, pay_addon, trial_days, tax_rate, hold_grace_days, auto_topup_on, auto_topup_below_cents, auto_topup_add_cents, topup_steps, created_at, updated_at)
               VALUES (:orgId, :uc, :pr, :ps, :ppc, :pa, :td, :tax, :grace, :on, :below, :add, :steps, NOW(), NOW())
               ON DUPLICATE KEY UPDATE upgrade_charge = VALUES(upgrade_charge), pay_renewal = VALUES(pay_renewal), pay_seat = VALUES(pay_seat), pay_plan_change = VALUES(pay_plan_change),
               pay_addon = VALUES(pay_addon), trial_days = VALUES(trial_days), tax_rate = VALUES(tax_rate), hold_grace_days = VALUES(hold_grace_days), auto_topup_on = VALUES(auto_topup_on),
               auto_topup_below_cents = VALUES(auto_topup_below_cents), auto_topup_add_cents = VALUES(auto_topup_add_cents), topup_steps = VALUES(topup_steps), updated_at = NOW()`,
        { orgId, uc: s.upgradeCharge, pr: s.pay.renewal, ps: s.pay.seat, ppc: s.pay.plan_change, pa: s.pay.addon, td: s.trialDays, tax: s.taxRate || 0, grace: s.holdGraceDays || 0, on: s.autoTopUp.on ? 1 : 0, below: s.autoTopUp.belowCents || 0, add: s.autoTopUp.addCents || 0, steps }, "RAW");
    },

    /* Plans: the same rows /api/plan/list serves. Prices stay in plans.cost. */
    async listPlans() {
      /* The capability columns too (pricing_bullets, allowances, countries,
         number types): the screens build "What's included" from them
         (pricing-cards bullets). Without them every role saw one generic line. */
      const rows = await q(`SELECT uuid, plan_name, description, is_trial, trial_period, trial_requires_card, cost, licenses, sales_led, billing_model, product_line, tier, tier_rank, min_seats,
                                   show_on_pricing, sort_order, status, features, pricing_bullets, pool_size, is_popular,
                                   free_calls, free_sms, free_outbound_mms, free_outbound_fax, free_storage, did_count, tollfree_did_count, did_number_type,
                                   call_countries, sms_countries, did_countries, number_of_agents, ai_call_free_minutes, ai_message_free_reply,
                                   credits, per_gb_price, ai_call_rate, ai_message_rate
                            FROM plans WHERE status = 'A' AND deleted_at IS NULL`);
      return rows.map((p) => Object.assign({}, p, {
        cost: json(p.cost, []), features: json(p.features, null), pricing_bullets: json(p.pricing_bullets, null),
        did_number_type: json(p.did_number_type, []), call_countries: json(p.call_countries, []), sms_countries: json(p.sms_countries, []), did_countries: json(p.did_countries, []),
      }));
    },
    async listCatalogue() {
      const rows = await q("SELECT uuid, addon_key, name, price, setup_fee, per, max_qty, purchasable, reason, status FROM addon_catalogue WHERE status = 'A' ORDER BY sort_order, name");
      /* ASSUMPTION (owner to confirm): addon_catalogue.price is NOT NULL, so a
         Contact Sales row is stored as price 0 and purchasable 1. A price of 0
         is read as "no price" here (contact_sales), never as free. */
      return rows.map((r) => ({ uuid: r.uuid, key: r.addon_key, name: r.name, description: "", per: r.per, priceCents: Number(r.price) > 0 ? toCents(r.price) : null, setupFeeCents: toCents(r.setup_fee) || 0, purchasable: Number(r.purchasable) === 1, reason: r.reason, maxQty: Number(r.max_qty) || 0, status: r.status }));
    },
    async listOverrides() {
      const rows = await q("SELECT addon_uuid, plan_uuid, state, override_price FROM addon_plan_overrides");
      return rows.map((r) => ({ addonUuid: r.addon_uuid, planUuid: r.plan_uuid, state: r.state, overridePriceCents: r.override_price === null ? null : toCents(r.override_price) }));
    },

    async listPeople(orgId) {
      const rows = await q(PEOPLE_SQL, { orgId });
      /* role = the RESOLVED system role (null when it cannot be resolved). */
      return rows.map((u) => ({ id: u.uuid, name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || u.email, email: u.email, role: resolveSystemRole(u), locationId: u.site_uuid || "", status: u.status }));
    },
    async listLocations(orgId) {
      const rows = await q("SELECT uuid, name, address, city, state, country, postal_code, timezone, is_active, admin_user_uuid FROM sites WHERE company_uuid = :orgId AND deleted_at IS NULL ORDER BY name", { orgId });
      return rows.map((s) => ({ id: s.uuid, name: s.name, address: [s.address, s.city].filter(Boolean).join(", "), region: s.state || "", timezone: s.timezone || "", adminPersonId: s.admin_user_uuid || null, active: Number(s.is_active) !== 0 }));
    },
    async listGroups(orgId, auth) {
      try { return await groupsFor(orgId, auth); } catch (e) { console.error("[licensing] groups:", e && e.message); return []; }
    },
    async insertLocation(orgId, l) {
      const id = uuid();
      /* address, city, state, country, postal_code are NOT NULL on sites. */
      await q(`INSERT INTO sites (uuid, company_uuid, name, address, city, state, country, postal_code, timezone, is_active, admin_user_uuid, created_at, updated_at)
               VALUES (:id, :orgId, :name, :address, :city, :region, :country, :postal, :tz, 1, :admin, NOW(), NOW())`,
        { id, orgId, name: l.name, address: (l.address || "").slice(0, 100), city: (l.city || "Unknown").slice(0, 50), region: (l.region || "").slice(0, 50), country: (l.country || "Unknown").slice(0, 50), postal: (l.postalCode || "").slice(0, 10), tz: l.timezone || null, admin: l.adminPersonId || null }, "RAW");
      return Object.assign({ id, active: true }, l);
    },
    async updateLocation(orgId, id, p) {
      const cols = { name: "name", address: "address", region: "state", timezone: "timezone", city: "city", country: "country", postalCode: "postal_code", adminPersonId: "admin_user_uuid" };
      const sets = [];
      const repl = { orgId, id };
      Object.keys(cols).forEach((k) => { if (p[k] !== undefined) { sets.push(`${cols[k]} = :${k}`); repl[k] = p[k]; } });
      if (p.active !== undefined) { sets.push("is_active = :active"); repl.active = p.active ? 1 : 0; }
      if (!sets.length) return null;
      await q(`UPDATE sites SET ${sets.join(", ")}, updated_at = NOW() WHERE uuid = :id AND company_uuid = :orgId`, repl, "RAW");
      return true;
    },

    /* Seats: company_licenses. A row with no seat_status (written by the
       existing code) is read as revoked / assigned / unassigned from
       is_license_revoked and user_uuid. */
    async listSeats(orgId) {
      const rows = await q("SELECT * FROM company_licenses WHERE company_uuid = :orgId ORDER BY id", { orgId });
      return rows.map((r) => ({
        id: r.uuid, personId: r.user_uuid || null, planUuid: r.plan_uuid || null,
        status: r.seat_status || (Number(r.is_license_revoked) ? "revoked" : r.user_uuid ? "assigned" : "unassigned"),
        boughtAt: day(r.bought_on || r.created_at), assignedAt: iso(r.assigned_at), invitedEmail: r.invited_email || null, invitedName: r.invited_name || null,
        invitedRole: r.invited_role || null, invitedLocationId: r.invited_location_uuid || null, invitedGroupId: r.invited_group_uuid || null, orderId: r.order_uuid || null,
        history: json(r.history, []),
      }));
    },
    async insertSeats(orgId, seats) {
      const out = [];
      for (const s of seats) {
        const id = uuid();
        await q(`INSERT INTO company_licenses (uuid, company_uuid, user_uuid, is_license_revoked, plan_uuid, seat_status, bought_on, order_uuid, history, created_at, updated_at)
                 VALUES (:id, :orgId, NULL, 0, :plan, :status, :bought, :order, :history, NOW(), NOW())`,
          { id, orgId, plan: s.planUuid, status: s.status || "unassigned", bought: s.boughtAt, order: s.orderId || null, history: JSON.stringify(s.history || []) }, "RAW");
        out.push(Object.assign({ id, personId: null, history: s.history || [] }, s));
      }
      return out;
    },
    async updateSeat(orgId, id, p) {
      const cols = { personId: "user_uuid", planUuid: "plan_uuid", status: "seat_status", invitedEmail: "invited_email", invitedName: "invited_name", invitedRole: "invited_role", invitedLocationId: "invited_location_uuid", invitedGroupId: "invited_group_uuid" };
      const sets = [];
      const repl = { orgId, id };
      Object.keys(cols).forEach((k) => { if (p[k] !== undefined) { sets.push(`${cols[k]} = :${k}`); repl[k] = p[k]; } });
      if (p.assignedAt !== undefined) { sets.push("assigned_at = :assignedAt"); repl.assignedAt = p.assignedAt ? dbTime(p.assignedAt) : null; }
      if (p.invitedAt !== undefined) { sets.push("invited_at = :invitedAt"); repl.invitedAt = dbTime(p.invitedAt); }
      if (p.status !== undefined) { sets.push("is_license_revoked = :revoked"); repl.revoked = p.status === "revoked" ? 1 : 0; }
      if (p.historyAppend) { sets.push("history = JSON_ARRAY_APPEND(COALESCE(history, JSON_ARRAY()), '$', CAST(:h AS JSON))"); repl.h = JSON.stringify(p.historyAppend); }
      if (!sets.length) return null;
      await q(`UPDATE company_licenses SET ${sets.join(", ")}, updated_at = NOW() WHERE uuid = :id AND company_uuid = :orgId`, repl, "RAW");
      return true;
    },

    async listScheduled(orgId) {
      const rows = await q("SELECT * FROM license_plan_changes WHERE company_uuid = :orgId AND status = 'scheduled' ORDER BY effective_date", { orgId });
      return rows.map((r) => ({ id: r.uuid, seatId: r.license_uuid, fromPlanUuid: r.from_plan_uuid, toPlanUuid: r.to_plan_uuid, effective: day(r.effective_date), requestedBy: r.requested_by, requestedAt: iso(r.requested_at), kind: r.kind, status: r.status }));
    },
    async upsertScheduled(orgId, c) {
      await q("UPDATE license_plan_changes SET status = 'replaced', updated_at = NOW() WHERE company_uuid = :orgId AND license_uuid = :seat AND status = 'scheduled'", { orgId, seat: c.seatId }, "RAW");
      const id = uuid();
      await q(`INSERT INTO license_plan_changes (uuid, company_uuid, license_uuid, from_plan_uuid, to_plan_uuid, effective_date, status, kind, requested_by, requested_at, created_at, updated_at)
               VALUES (:id, :orgId, :seat, :from, :to, :eff, 'scheduled', :kind, :by, :at, NOW(), NOW())`,
        { id, orgId, seat: c.seatId, from: c.fromPlanUuid, to: c.toPlanUuid, eff: c.effective, kind: c.kind || "person", by: c.requestedBy || null, at: dbTime(c.requestedAt) }, "RAW");
      return Object.assign({ id, status: "scheduled" }, c);
    },
    async cancelScheduled(orgId, seatId, status = "cancelled") {
      const r = await q(`UPDATE license_plan_changes SET status = :status, applied_at = IF(:status = 'applied', NOW(), applied_at), updated_at = NOW()
                         WHERE company_uuid = :orgId AND license_uuid = :seatId AND status = 'scheduled'`, { orgId, seatId, status }, "RAW");
      return r.affectedRows;
    },

    /* Add-ons held: the existing company_addons table (prices in dollars). */
    async listHeldAddons(orgId) {
      const rows = await q("SELECT uuid, addon_id, name, qty, unit_price, starts_at, status FROM company_addons WHERE company_uuid = :orgId AND status = 'ACTIVE'", { orgId });
      return rows.map((r) => ({ id: r.uuid, addonKey: r.addon_id, name: r.name, qty: Number(r.qty) || 0, unitCents: toCents(r.unit_price), startsAt: day(r.starts_at), status: r.status }));
    },
    async insertHeldAddon(orgId, a) {
      const id = uuid();
      await q(`INSERT INTO company_addons (uuid, company_uuid, user_uuid, addon_id, name, qty, unit_price, setup_fee, per, status, starts_at, ends_at, charge_token, created_at, updated_at)
               VALUES (:id, :orgId, NULL, :key, :name, :qty, :unit, :setup, :per, 'ACTIVE', :starts, :ends, :token, NOW(), NOW())`,
        { id, orgId, key: a.addonKey, name: a.name, qty: a.qty, unit: a.unitCents / 100, setup: (a.setupFeeCents || 0) / 100, per: a.per || "seat", starts: a.startsAt, ends: a.endsAt || null, token: String(a.chargeToken || "").slice(0, 80) }, "RAW");
      return Object.assign({ id, status: "ACTIVE" }, a);
    },
    async endHeldAddon(orgId, id) {
      await q("UPDATE company_addons SET status = 'ENDED', ends_at = CURDATE(), updated_at = NOW() WHERE uuid = :id AND company_uuid = :orgId", { orgId, id }, "RAW");
    },
    async setHeldAddonQty(orgId, id, qty) {
      await q("UPDATE company_addons SET qty = :qty, updated_at = NOW() WHERE uuid = :id AND company_uuid = :orgId AND status = 'ACTIVE'", { orgId, id, qty }, "RAW");
    },
    /* RoleResolverService reads custom_role_uuid, then role_uuid, then role:
       so the predefined role's uuid is written to role_uuid and any custom
       role is cleared, or the old role would keep winning. Caches cleared. */
    async setPersonRole(orgId, personId, systemRole) {
      let roleUuid = null;
      try {
        const rr = require("../../services/RoleResolverService").default;
        const { byKey } = await rr.systemRoles();
        roleUuid = byKey.get(systemRole) ? byKey.get(systemRole).uuid : null;
      } catch (e) { roleUuid = null; }
      if (!roleUuid) {
        const [r] = await q("SELECT uuid FROM roles WHERE UPPER(REPLACE(name, '_', '-')) = :n AND company_uuid = 'PREDEFINED' LIMIT 1", { n: systemRole });
        roleUuid = r ? r.uuid : null;
      }
      await q("UPDATE users SET role = :role, role_uuid = :ru, custom_role_uuid = NULL, updated_at = NOW() WHERE uuid = :personId AND company_uuid = :orgId", { orgId, personId, role: systemRole, ru: roleUuid }, "RAW");
      for (const p of ["../../services/RoleResolverService", "../../services/AdminScopeService"]) {
        try { const m = require(p).default; if (m && typeof m.clearCache === "function") m.clearCache(orgId); } catch (e) { /* not loaded in tests */ }
      }
    },
    async listAddonAssignments(orgId) {
      const rows = await q("SELECT addon_key, user_uuid FROM licensing_addon_assignments WHERE company_uuid = :orgId", { orgId });
      return rows.map((r) => ({ addonKey: r.addon_key, personId: r.user_uuid }));
    },
    async setAddonAssignments(orgId, addonKey, personIds) {
      await q("DELETE FROM licensing_addon_assignments WHERE company_uuid = :orgId AND addon_key = :addonKey", { orgId, addonKey }, "RAW");
      for (const p of personIds) {
        await q("INSERT INTO licensing_addon_assignments (company_uuid, addon_key, user_uuid, created_at) VALUES (:orgId, :addonKey, :p, NOW())", { orgId, addonKey, p }, "RAW");
      }
    },

    /* The wallet is companies.amount (dollars, DECIMAL(15,3)) - the same
       balance usage billing draws on and add_fund tops up. Every movement is
       atomic in SQL and recorded in wallet_entries under a unique key, so a
       repeated key moves nothing. */
    async walletBalance(orgId) {
      const [r] = await q("SELECT amount FROM companies WHERE uuid = :orgId", { orgId });
      return r ? Math.floor(Number(r.amount) * 100 + 1e-6) : 0;
    },
    async creditWallet(orgId, cents, e) { return move(orgId, cents, e); },
    async debitWallet(orgId, cents, e) { return move(orgId, -cents, e); },
    async listWalletEntries(orgId) {
      const rows = await q("SELECT * FROM wallet_entries WHERE company_uuid = :orgId ORDER BY id DESC LIMIT 500", { orgId });
      return rows.map((r) => ({ id: r.uuid, at: iso(r.created_at), kind: r.kind, amountCents: Number(r.amount_cents), balanceAfterCents: Number(r.balance_after_cents), note: r.note }));
    },
    async listCards(orgId) {
      /* Only rows with a Stripe payment method (cards.card_id is encrypted, not
         a payment method). last4 is SMALLINT: "0123" reads back as 123. */
      const rows = await q("SELECT payment_method_id, last4, brand, exp_month, exp_year, is_primary FROM cards WHERE company_uuid = :orgId AND payment_method_id IS NOT NULL AND payment_method_id <> '' ORDER BY is_primary DESC, id DESC", { orgId });
      return rows.map((c) => ({ id: c.payment_method_id, brand: c.brand, last4: c.last4 === null || c.last4 === undefined ? "" : String(c.last4).padStart(4, "0"), expires: /^(0?[1-9]|1[0-2])$/.test(String(c.exp_month || "")) && /^\d{2,4}$/.test(String(c.exp_year || "")) ? `${String(c.exp_month).padStart(2, "0")}/${String(c.exp_year).slice(-2)}` : "", primary: Number(c.is_primary) === 1 }));
    },

    async findOrderByKey(orgId, key) {
      const [r] = await q("SELECT uuid FROM licensing_orders WHERE company_uuid = :orgId AND idempotency_key = :key", { orgId, key });
      return r ? { id: r.uuid } : null;
    },
    async insertOrder(orgId, o) {
      const id = uuid();
      await q(`INSERT INTO licensing_orders (uuid, company_uuid, idempotency_key, kind, summary, amount_cents, status, created_by, created_at)
               VALUES (:id, :orgId, :key, :kind, :summary, :amount, :status, :by, :at)`,
        { id, orgId, key: o.key, kind: o.kind, summary: String(o.summary || "").slice(0, 255), amount: o.amountCents === undefined ? null : o.amountCents, status: o.status, by: o.by || null, at: dbTime(o.at) }, "RAW");
      return Object.assign({ id }, o);
    },
    async listOrders(orgId) {
      const rows = await q("SELECT * FROM licensing_orders WHERE company_uuid = :orgId ORDER BY id DESC LIMIT 500", { orgId });
      return rows.map((r) => ({ id: r.uuid, at: iso(r.created_at), kind: r.kind, summary: r.summary, amountCents: r.amount_cents === null ? null : Number(r.amount_cents), status: r.status }));
    },
    async findPaymentByKey(orgId, key) {
      const [r] = await q("SELECT * FROM licensing_payments WHERE company_uuid = :orgId AND idempotency_key = :key", { orgId, key });
      return r ? payment(r) : null;
    },
    async insertPayment(orgId, p) {
      const id = uuid();
      await q(`INSERT INTO licensing_payments (uuid, company_uuid, idempotency_key, kind, method, card_last4, amount_cents, credits_cents, card_cents, status, fail_code, order_uuid, invoice_uuid, gateway, gateway_ref, note, created_at)
               VALUES (:id, :orgId, :key, :kind, :method, :last4, :amount, :credits, :card, :status, :fail, :order, :invoice, :gw, :ref, :note, :at)`,
        { id, orgId, key: p.key, kind: p.kind, method: p.method, last4: p.cardLast4 || null, amount: p.amountCents, credits: p.creditsCents || 0, card: p.cardCents || 0, status: p.status, fail: p.failCode || null, order: p.orderId || null, invoice: p.invoiceId || null, gw: p.gateway || null, ref: p.gatewayRef || null, note: String(p.note || "").slice(0, 255), at: dbTime(p.at) }, "RAW");
      return Object.assign({ id }, p);
    },
    async updatePayment(orgId, id, p) {
      const sets = [];
      const repl = { orgId, id };
      if (p.orderId !== undefined) { sets.push("order_uuid = :orderId"); repl.orderId = p.orderId; }
      if (p.invoiceId !== undefined) { sets.push("invoice_uuid = :invoiceId"); repl.invoiceId = p.invoiceId; }
      if (sets.length) await q(`UPDATE licensing_payments SET ${sets.join(", ")} WHERE uuid = :id AND company_uuid = :orgId`, repl, "RAW");
      if (p.invoiceId !== undefined || p.orderId !== undefined) {
        /* keep the billings mirror pointing at the same records */
        await q("UPDATE billings SET reason = :reason WHERE charge_token = :id AND company_uuid = :orgId", { reason: `licensing ${p.orderId || ""} ${p.invoiceId || ""}`.trim().slice(0, 255), id, orgId }, "RAW");
      }
    },
    async listPayments(orgId) {
      const rows = await q("SELECT * FROM licensing_payments WHERE company_uuid = :orgId ORDER BY id DESC LIMIT 500", { orgId });
      return rows.map(payment);
    },
    async insertInvoice(orgId, i) {
      const id = uuid();
      const number = `LI-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      await q(`INSERT INTO licensing_invoices (uuid, number, company_uuid, period, \`lines\`, subtotal_cents, tax_cents, total_cents, status, created_at)
               VALUES (:id, :number, :orgId, :period, :lines, :sub, :tax, :total, :status, :at)`,
        { id, number, orgId, period: i.period, lines: JSON.stringify(i.lines || []), sub: i.subtotalCents, tax: i.taxCents, total: i.totalCents, status: i.status, at: dbTime(i.at) }, "RAW");
      return Object.assign({ id, number }, i);
    },
    async updateInvoice(orgId, id, p) {
      if (p.status) await q("UPDATE licensing_invoices SET status = :status WHERE uuid = :id AND company_uuid = :orgId", { orgId, id, status: p.status }, "RAW");
    },
    async listInvoices(orgId) {
      const rows = await q("SELECT * FROM licensing_invoices WHERE company_uuid = :orgId ORDER BY id DESC LIMIT 500", { orgId });
      return rows.map((r) => ({ id: r.uuid, number: r.number, at: iso(r.created_at), period: r.period, lines: json(r.lines, []), subtotalCents: Number(r.subtotal_cents), taxCents: Number(r.tax_cents), totalCents: Number(r.total_cents), status: r.status }));
    },

    /* Activity: the existing company_audit_logs, entity_type 'licensing'. */
    async insertActivity(orgId, a) {
      await q(`INSERT INTO company_audit_logs (uuid, company_uuid, actor_uuid, actor_role, action, entity_type, entity_uuid, summary, changes, outcome, created_at)
               VALUES (:id, :orgId, :actor, :role, :action, 'licensing', :loc, :summary, :changes, :outcome, :at)`,
        { id: uuid(), orgId, actor: a.actorId || null, role: String(a.actorRole || "").slice(0, 20), action: `licensing.${String(a.action).slice(0, 49)}`, loc: a.locationId || null, summary: String(a.detail || "").slice(0, 255), changes: JSON.stringify({ actorName: a.actorName, detail: a.detail }), outcome: a.result === "done" ? "succeeded" : a.result, at: dbTime(a.at) }, "RAW");
    },
    async listActivity(orgId) {
      const rows = await q("SELECT * FROM company_audit_logs WHERE company_uuid = :orgId AND entity_type = 'licensing' ORDER BY id DESC LIMIT 500", { orgId });
      return rows.map((r) => {
        const c = json(r.changes, {});
        return { id: r.uuid, at: iso(r.created_at), actorId: r.actor_uuid, actorName: c.actorName || r.actor_role, action: String(r.action).replace(/^licensing\./, ""), detail: c.detail || r.summary, result: r.outcome === "succeeded" ? "done" : r.outcome, locationId: r.entity_uuid };
      });
    },
    async insertSalesRequest(orgId, s) {
      const id = uuid();
      await q("INSERT INTO licensing_sales_requests (uuid, company_uuid, plan_uuid, note, status, requested_by, created_at) VALUES (:id, :orgId, :plan, :note, 'requested', :by, :at)",
        { id, orgId, plan: s.planUuid, note: s.note || "", by: s.by || null, at: dbTime(s.at) }, "RAW");
      return Object.assign({ id, status: "requested" }, s);
    },
    async listSalesRequests(orgId) {
      const rows = await q("SELECT * FROM licensing_sales_requests WHERE company_uuid = :orgId ORDER BY id DESC", { orgId });
      return rows.map((r) => ({ id: r.uuid, at: iso(r.created_at), planUuid: r.plan_uuid, note: r.note, status: r.status, by: r.requested_by }));
    },

    /* One billings row per paid licensing payment, so the existing Billing
       history and the back office see it. charge_token = licensing_payments.uuid. */
    /* --- plan-expiry lifecycle (licensing_lifecycle*, licensing_notices) --- */
    async getLifecycle(orgId) {
      const [r] = await q("SELECT exempt, grace_extension_days FROM licensing_lifecycle WHERE company_uuid = :orgId", { orgId });
      return r ? { exempt: Number(r.exempt) === 1, graceExtensionDays: Number(r.grace_extension_days) || 0 } : null;
    },
    async saveLifecycle(orgId, lc) {
      await q(`INSERT INTO licensing_lifecycle (company_uuid, exempt, grace_extension_days, updated_by, updated_at) VALUES (:orgId, :ex, :g, :by, NOW())
               ON DUPLICATE KEY UPDATE exempt = VALUES(exempt), grace_extension_days = VALUES(grace_extension_days), updated_by = VALUES(updated_by), updated_at = NOW()`,
        { orgId, ex: lc.exempt ? 1 : 0, g: Number(lc.graceExtensionDays) || 0, by: lc.updatedBy || null }, "RAW");
    },
    async insertMove(orgId, m) {
      const id = uuid();
      await q("INSERT INTO licensing_lifecycle_moves (uuid, company_uuid, from_state, to_state, reason, actor, created_at) VALUES (:id, :orgId, :from, :to, :reason, :actor, :at)",
        { id, orgId, from: m.from, to: m.to, reason: String(m.reason || "").slice(0, 255), actor: String(m.actor || "").slice(0, 120), at: dbTime(m.at) }, "RAW");
      return Object.assign({ id, undoneAt: null }, m);
    },
    async listMoves(orgId) {
      const rows = await q("SELECT * FROM licensing_lifecycle_moves WHERE company_uuid = :orgId ORDER BY id DESC LIMIT 200", { orgId });
      return rows.map((r) => ({ id: r.uuid, at: iso(r.created_at), from: r.from_state, to: r.to_state, reason: r.reason, actor: r.actor, undoneAt: iso(r.undone_at) }));
    },
    async markMoveUndone(orgId, id, at) { await q("UPDATE licensing_lifecycle_moves SET undone_at = :at WHERE uuid = :id AND company_uuid = :orgId", { orgId, id, at: dbTime(at) }, "RAW"); },
    async insertTouch(orgId, t) {
      const id = uuid();
      await q(`INSERT INTO licensing_lifecycle_touches (uuid, company_uuid, kind, ref_uuid, action, prev_value, reason, restorable, created_at)
               VALUES (:id, :orgId, :kind, :ref, :action, :prev, :reason, :rest, :at)`,
        { id, orgId, kind: t.kind, ref: t.ref, action: t.action, prev: t.prev || null, reason: String(t.reason || "").slice(0, 255), rest: t.restorable ? 1 : 0, at: dbTime(t.at) }, "RAW");
      return Object.assign({ id, restoredAt: null }, t);
    },
    async listTouches(orgId) {
      const rows = await q("SELECT * FROM licensing_lifecycle_touches WHERE company_uuid = :orgId ORDER BY id", { orgId });
      return rows.map((r) => ({ id: r.uuid, kind: r.kind, ref: r.ref_uuid, action: r.action, prev: r.prev_value, reason: r.reason, restorable: Number(r.restorable) === 1, at: iso(r.created_at), restoredAt: iso(r.restored_at) }));
    },
    async markTouchRestored(orgId, id, at) { await q("UPDATE licensing_lifecycle_touches SET restored_at = :at WHERE uuid = :id AND company_uuid = :orgId", { orgId, id, at: dbTime(at) }, "RAW"); },
    async recordNotice(orgId, n) {
      await q("INSERT IGNORE INTO licensing_notices (company_uuid, kind, for_date, created_at) VALUES (:orgId, :kind, :d, NOW())", { orgId, kind: n.kind, d: n.forDate }, "RAW");
    },
    async listUnsentNotices(orgId, maxAttempts = 10) {
      const rows = await q("SELECT kind, DATE_FORMAT(for_date, '%Y-%m-%d') d, attempts FROM licensing_notices WHERE company_uuid = :orgId AND sent_at IS NULL AND attempts < :m ORDER BY id", { orgId, m: maxAttempts });
      return rows.map((r) => ({ kind: r.kind, forDate: r.d, attempts: Number(r.attempts) || 0 }));
    },
    async markNotice(orgId, n, r) {
      if (r.sentAt) await q("UPDATE licensing_notices SET sent_at = NOW(), last_error = :e WHERE company_uuid = :orgId AND kind = :k AND for_date = :d", { orgId, k: n.kind, d: n.forDate, e: r.error ? String(r.error).slice(0, 120) : null }, "RAW");
      else await q("UPDATE licensing_notices SET attempts = attempts + 1, last_error = :e WHERE company_uuid = :orgId AND kind = :k AND for_date = :d", { orgId, k: n.kind, d: n.forDate, e: String(r.error || "").slice(0, 120) }, "RAW");
    },
    async listNotices(orgId) {
      const rows = await q("SELECT kind, DATE_FORMAT(for_date, '%Y-%m-%d') d FROM licensing_notices WHERE company_uuid = :orgId ORDER BY id", { orgId });
      return rows.map((r) => ({ kind: r.kind, forDate: r.d }));
    },
    async listCompanyNumbers(orgId) {
      const rows = await q("SELECT uuid, did_number FROM did_numbers WHERE company_uuid = :orgId AND deleted_at IS NULL", { orgId });
      return rows.map((r) => ({ id: r.uuid, number: r.did_number }));
    },
    /* Day-90 release: the same call the old releaseInactiveDID makes (soft
       delete + routing cleared; the nightly purge gives it back to the carrier
       under the numbers rules - never resold). Only reached when
       LICENSING_RELEASE_NUMBERS=on. */
    async releaseNumber(orgId, d) {
      const [c] = await q("SELECT db_name FROM companies WHERE uuid = :orgId", { orgId });
      const CommonHelper = require("../CommonHelper").default;
      await CommonHelper.releaseDidForwarding(c && c.db_name, d.number, { uuid: d.id, company_uuid: orgId });
    },
    async setUserStatus(orgId, personId, status) {
      await q("UPDATE users SET status = :status, updated_at = NOW() WHERE uuid = :personId AND company_uuid = :orgId", { orgId, personId, status }, "RAW");
    },
    /* The payment RECORD of a renewal (not a state flag): a paid licensing
       payment under that renewal's own idempotency key. */
    async renewalPaid(orgId, due) {
      const [r] = await q(`SELECT uuid, created_at FROM licensing_payments WHERE company_uuid = :orgId AND status = 'paid'
                           AND idempotency_key LIKE :k ORDER BY id DESC LIMIT 1`, { orgId, k: `renewal:${orgId}:${due}:%` });
      return r ? { id: r.uuid, forDate: due, at: iso(r.created_at) } : null;
    },
    async paymentPending(orgId) {
      const [r] = await q("SELECT COUNT(*) n FROM licensing_payments WHERE company_uuid = :orgId AND status = 'pending'", { orgId });
      return Number(r.n) > 0;
    },
    /* 695 keeps no port-out record. Until one exists this answers false and
       the release stays behind LICENSING_RELEASE_NUMBERS (off). */
    async portOutInProgress() { return false; },

    /* The company's existing billings rows (its real history before and beside
       licensing), newest first, WITHOUT the rows mirrorBilling wrote for
       licensing payments (charge_token = licensing_payments.uuid). Read only;
       lib/billingHistory.js maps them for the snapshot. */
    async listBillingRows(orgId) {
      return q(`SELECT b.id, b.uuid, b.bill_no, b.plan_uuid, b.type, b.mode, b.\`desc\`, b.amount, b.total_amount, b.tax_amount, b.total_license,
                       DATE_FORMAT(b.start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(b.renewal_date, '%Y-%m-%d') AS renewal_date,
                       DATE_FORMAT(b.paid_date, '%Y-%m-%d') AS paid_date, b.refund_amount, b.last_four_digit, b.charge_token, b.status, b.created_at
                FROM billings b
                LEFT JOIN licensing_payments lp ON lp.uuid = b.charge_token AND lp.company_uuid = b.company_uuid
                WHERE b.company_uuid = :orgId AND lp.uuid IS NULL
                ORDER BY b.created_at DESC, b.id DESC LIMIT 500`, { orgId });
    },
    async mirrorBilling(orgId, p) {
      const type = { seat: "License Purchase", plan_change: "Plan Payment", renewal: "Plan Renew", addon: "Add-on Purchase", topup: "Account Refill" }[p.kind] || "Plan Payment";
      const mode = p.method === "card" ? "Credit Card" : "Wallet";
      await q(`INSERT INTO billings (uuid, bill_no, company_uuid, plan_uuid, type, mode, \`desc\`, amount, total_amount, total_license, paid_date, last_four_digit, charge_token, status, ip_address, created_at, updated_at)
               VALUES (:id, :bill, :orgId, '0', :type, :mode, :desc, :amount, :amount, 0, CURDATE(), :last4, :token, 'Completed', '0', NOW(), NOW())`,
        { id: uuid(), bill: `${Math.floor(Math.random() * 90) + 10}${Math.floor(Date.now() / 1000)}`.slice(0, 16), orgId, type, mode, desc: `Licensing: ${p.note || p.kind}`.slice(0, 2000), amount: p.amountCents / 100, last4: p.cardLast4 || null, token: p.id }, "RAW");
    },
  };

  /* Atomic: one guarded UPDATE (a debit only when amount >= x, checked by
     affected rows) and the ledger row, in one transaction - the org lock's,
     or its own when called outside one. */
  async function move(orgId, cents, e) {
    if (!als.getStore()) return sequelize().transaction((tx) => als.run({ tx }, () => move(orgId, cents, e)));
    const key = e.key;
    const seen = await q("SELECT balance_after_cents FROM wallet_entries WHERE company_uuid = :orgId AND idempotency_key = :key", { orgId, key });
    if (seen.length) return Number(seen[0].balance_after_cents);
    const r = cents >= 0
      ? await q("UPDATE companies SET amount = amount + :d WHERE uuid = :orgId", { orgId, d: cents / 100 }, "RAW")
      : await q("UPDATE companies SET amount = amount - :d WHERE uuid = :orgId AND amount >= :d", { orgId, d: -cents / 100 }, "RAW");
    if (!r.affectedRows) return null;
    const after = await store.walletBalance(orgId);
    await q(`INSERT INTO wallet_entries (uuid, company_uuid, kind, amount_cents, balance_after_cents, note, idempotency_key, created_at)
             VALUES (:id, :orgId, :kind, :amount, :after, :note, :key, :at)`,
      { id: uuid(), orgId, kind: e.kind, amount: cents, after, note: String(e.note || "").slice(0, 255), key, at: dbTime(e.at) }, "RAW");
    return after;
  }

  function payment(r) {
    return { id: r.uuid, key: r.idempotency_key, at: iso(r.created_at), kind: r.kind, method: r.method, cardLast4: r.card_last4, amountCents: Number(r.amount_cents), creditsCents: Number(r.credits_cents), cardCents: Number(r.card_cents), status: r.status, failCode: r.fail_code, orderId: r.order_uuid, invoiceId: r.invoice_uuid, note: r.note };
  }

  return store;
}

module.exports = { createSequelizeStore, resolveSystemRole, PEOPLE_SQL };
