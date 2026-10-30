"use strict";
/* A small world for the tests: plans shaped like the server's plans rows
   (prices are the guide's, used ONLY as test inputs), an add-on catalogue, and
   one organization (Acme Clinic, after sign-up: 4 × Business phone Standard).
   Today 14 Oct 2026, renewal 14 Nov 2026 (guide, Conventions). */

const path = require("path");
/* LICENSING_LIB points the tests at an INSTALLED copy (dist/helpers/licensing on
   a patched scratch tree); the in-memory store only exists in this kit. */
const KIT_LIB = path.join(__dirname, "..", "lib");
const LIB = process.env.LICENSING_LIB || KIT_LIB;
const { createMemoryStore } = require(path.join(KIT_LIB, "store.memory.js"));
const { createSimulatedGateway } = require(path.join(LIB, "gateway.simulated.js"));
const { createLicensingService } = require(path.join(LIB, "licensingService.js"));

const plan = (uuid, name, month, year, extra = {}) =>
  Object.assign({ uuid, plan_name: name, status: "A", is_trial: 0, cost: [{ type: "MONTHLY", original_price: month }].concat(year === null ? [] : [{ type: "YEARLY", original_price: year }]) }, extra);

const PLANS = [
  plan("bp-std", "Business phone Standard", 20, 204, { trial_period: 14 }),
  plan("bp-pro", "Business phone Pro", 32, 326, { trial_period: 14 }),
  plan("bp-ent", "Business phone Enterprise", 0, null, { billing_model: "QUOTE" }),
  plan("sell-ess", "Sell Essentials", 45, 420, { product_line: "SELL", trial_period: 14 }),
  plan("sell-adv", "Sell Advanced", 99, 1020, { product_line: "SELL", sales_led: 1 }),
  plan("ai-chat", "AI chat agent", 25, 255, { product_line: "AI" }),
];

const CATALOGUE = [
  { uuid: "a-copilot", key: "ai_copilot", name: "AI Copilot", per: "seat", priceCents: 1500, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 0 },
  { uuid: "a-intl", key: "intl_pool", name: "International calling pool", per: "seat", priceCents: 800, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 0 },
  { uuid: "a-wfm", key: "wfm", name: "Workforce Management", per: "seat", priceCents: 4000, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 0 },
  { uuid: "a-bots", key: "bots", name: "Advanced bots", per: "seat", priceCents: null, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 0 },
];
const OVERRIDES = [
  { addonUuid: "a-wfm", planUuid: "bp-std", state: "NOT_AVAILABLE", overridePriceCents: null },
  { addonUuid: "a-wfm", planUuid: "bp-pro", state: "NOT_AVAILABLE", overridePriceCents: null },
];

const TODAY = "2026-10-14";
const RENEWAL = "2026-11-14";

function acme(over = {}) {
  return Object.assign({
    id: "org-acme", code: "ORG-1002", name: "Acme Clinic", ownerPersonId: "maya",
    subscription: { cycle: "MONTHLY", renewal: RENEWAL, cancelAtRenewal: false, trialStart: null, trialEnd: null, state: "active", mainPlanUuid: "bp-std", pendingCycle: null, renewalAttempts: 0 },
    settings: null,
    people: [
      { id: "maya", name: "Maya Patel", email: "maya@acme.test", role: "ADMIN", locationId: "ny" },
      { id: "daniel", name: "Daniel Brooks", email: "daniel@acme.test", role: "MANAGER", locationId: "ny" },
      { id: "rita", name: "Rita Gomez", email: "rita@acme.test", role: "AGENT", locationId: "ny" },
      { id: "noah", name: "Noah Silva", email: "noah@acme.test", role: "SUB-ADMIN", locationId: "aus" },
      { id: "zoe", name: "Zoe Kim", email: "zoe@acme.test", role: "AGENT", locationId: "aus" },
    ],
    locations: [
      { id: "ny", name: "New York", address: "", region: "NY", timezone: "America/New_York", adminPersonId: "daniel", active: true },
      { id: "aus", name: "Austin", address: "", region: "TX", timezone: "America/Chicago", adminPersonId: null, active: true },
    ],
    groups: [{ id: "g-t1", locationId: "aus", name: "Tier 1 Support", memberIds: ["noah", "zoe"] }],
    seats: [
      { id: "s-maya", personId: "maya", planUuid: "bp-std", status: "assigned", boughtAt: "2026-09-14" },
      { id: "s-daniel", personId: "daniel", planUuid: "bp-std", status: "assigned", boughtAt: "2026-09-14" },
      { id: "s-rita", personId: "rita", planUuid: "bp-std", status: "assigned", boughtAt: "2026-09-14" },
      { id: "s-noah", personId: "noah", planUuid: "bp-std", status: "assigned", boughtAt: "2026-09-14" },
    ],
    walletCents: 23500,
    cards: [{ id: "pm_card_visa", brand: "visa", last4: "4242", expires: "12/28", primary: true }],
  }, over);
}

function makeWorld(opts = {}) {
  let today = opts.today || TODAY;
  const store = createMemoryStore({ plans: opts.plans || PLANS, catalogue: CATALOGUE, overrides: opts.overrides || OVERRIDES, orgs: [acme(opts.org || {})] });
  const gateway = opts.gateway || createSimulatedGateway();
  const svc = createLicensingService({ store, gateway, taxProvider: opts.taxProvider, mailer: opts.mailer, clock: () => today, now: () => `${today}T12:00:00.000Z` });
  const as = (role, personId, extra = {}) => Object.assign({ orgId: "org-acme", personId, role, actorName: personId }, extra);
  return {
    store, gateway, svc,
    setToday: (d) => { today = d; },
    owner: as("owner", "maya"),
    locAdmin: as("location_admin", "daniel", { locationIds: ["ny"] }),
    groupAdmin: as("group_admin", "noah", { groupIds: ["g-t1"] }),
    agent: as("agent", "rita"),
    superAdmin: { orgId: null, personId: "sa", role: "super_admin", actorName: "Super Admin" },
    org: () => store._db.orgs.get("org-acme"),
  };
}

let keyN = 0;
const key = (p = "test") => `${p}-key-${++keyN}-${Date.now()}`;

/* CronController.checkPlanExpiry, ported: a company is set EXPIRED when
   plan_status = 'ACTIVE' and plan_expiration_date < today. */
const cronWouldExpire = (company, today) => company.plan_status === "ACTIVE" && !!company.plan_expiration_date && company.plan_expiration_date < today;
/* AuthMiddleware: anything but ACTIVE signs everyone out. */
const authLogsOut = (company) => company.plan_status !== "ACTIVE";

module.exports = { makeWorld, key, PLANS, CATALOGUE, OVERRIDES, TODAY, RENEWAL, LIB, KIT_LIB, cronWouldExpire, authLogsOut };
