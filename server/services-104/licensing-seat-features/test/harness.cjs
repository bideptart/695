"use strict";
/* Test harness: no database, no network, nothing under /var/www or /opt written.
 *
 * Dist trees:
 *   SEAT_ORIG_DIST / SEAT_PATCHED_DIST (set by apply-seat-features.sh) - used as given.
 *   Otherwise: SEAT_SOURCE_DIST (default /var/www/prod/default-api/dist, READ ONLY) is
 *   copied twice into a temp dir; the licensing kit's patch_dist.py is run on both
 *   copies when the source does not carry it yet (the install order the kit demands),
 *   and this kit's patch_dist.py on the second. Temp dirs are removed on exit.
 *
 * Every model, the RoleResolverService and the seat store are in-memory fakes
 * (Module._load hook scoped to the two temp trees).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const { execFileSync } = require("child_process");

const KIT = path.resolve(__dirname, "..");
const LIC_KIT = path.resolve(KIT, "..", "licensing");
const SOURCE = process.env.SEAT_SOURCE_DIST || "/var/www/prod/default-api/dist";

let built = null;
function dists() {
  if (built) return built;
  if (process.env.SEAT_ORIG_DIST && process.env.SEAT_PATCHED_DIST) {
    built = { orig: path.resolve(process.env.SEAT_ORIG_DIST), patched: path.resolve(process.env.SEAT_PATCHED_DIST), tmp: null };
    return built;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seat-features-test-"));
  process.on("exit", () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* */ } });
  const orig = path.join(tmp, "orig"), patched = path.join(tmp, "patched");
  fs.cpSync(SOURCE, orig, { recursive: true });
  if (!fs.existsSync(path.join(orig, "helpers/licensing"))) {
    execFileSync("python3", [path.join(LIC_KIT, "patch_dist.py"), orig], { stdio: "pipe", env: { ...process.env, PATCH_STAMP: "TEST" } });
  }
  fs.cpSync(orig, patched, { recursive: true });
  execFileSync("python3", [path.join(KIT, "patch_dist.py"), patched], { stdio: "pipe", env: { ...process.env, PATCH_STAMP: "TEST" } });
  built = { orig, patched, tmp };
  return built;
}

/* ------------------------------------------------------------- the world */
const wrap = (t) => ({ plan_features: t });
const BASIC_F = { video: { IS_SHOW: false, max_participants: 10 }, campaign: { IS_SHOW: true, access: { POWER_DIALER: true, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false } }, omni_channel: { IS_SHOW: false }, integration: { IS_SHOW: false } };
const PRO_F = { video: { IS_SHOW: true, max_participants: 100 }, campaign: { IS_SHOW: true, access: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: true } }, omni_channel: { IS_SHOW: false }, integration: { IS_SHOW: false } };

function world() {
  const w = {
    calls: { store: 0, models: [] },
    failStore: null, // "all" | method name -> throws
    plans: {
      BASIC: { uuid: "BASIC", plan_name: "Basic", status: "A", deleted_at: null, product_line: "SELL", features: wrap(BASIC_F), is_default: 1 },
      PRO: { uuid: "PRO", plan_name: "Pro", status: "A", deleted_at: null, product_line: "SELL", features: wrap(PRO_F), is_default: 0 },
      DEL: { uuid: "DEL", plan_name: "Deleted", status: "A", deleted_at: new Date("2026-10-01"), product_line: "SELL", features: wrap(PRO_F) },
      OFF: { uuid: "OFF", plan_name: "Off", status: "D", deleted_at: null, product_line: "SELL", features: wrap(PRO_F) },
    },
    roleFeatures: {
      "BASIC|r-agent": wrap({ video: { IS_SHOW: false }, calls: { MAKE: true } }),
      "PRO|r-agent": wrap({ video: { IS_SHOW: true }, calls: { MAKE: true } }),
      "BASIC|r-admin": wrap({ video: { IS_SHOW: false }, calls: { MAKE: true }, campaign: { IS_SHOW: true } }),
      "PRO|r-admin": wrap({ video: { IS_SHOW: true }, calls: { MAKE: true }, campaign: { IS_SHOW: true } }),
    },
    customRoles: { "CR1|C3": wrap({ video: { IS_SHOW: true }, calls: { MAKE: true }, campaign: { IS_SHOW: true } }) },
    companies: {
      C1: { plan_uuid: "BASIC", seat_features: 1, has_subscription: true },
      C2: { plan_uuid: "BASIC", seat_features: 0, has_subscription: true },
      C3: { plan_uuid: "PRO", seat_features: 1, has_subscription: true },
      C4: { plan_uuid: "BASIC", seat_features: 1, has_subscription: false },
    },
    seats: [
      { id: 1, company_uuid: "C1", user_uuid: "O1", plan_uuid: "PRO", seat_status: "assigned", is_license_revoked: 0 },
      { id: 2, company_uuid: "C1", user_uuid: "A1", plan_uuid: "PRO", seat_status: "assigned", is_license_revoked: 0 },
      { id: 3, company_uuid: "C1", user_uuid: "A3", plan_uuid: "PRO", seat_status: "assigned", is_license_revoked: 1 },
      { id: 4, company_uuid: "C1", user_uuid: "A4", plan_uuid: "PRO", seat_status: "unassigned", is_license_revoked: 0 },
      { id: 5, company_uuid: "C1", user_uuid: "A5", plan_uuid: "DEL", seat_status: "assigned", is_license_revoked: 0 },
      { id: 6, company_uuid: "C1", user_uuid: "A6", plan_uuid: "OFF", seat_status: "assigned", is_license_revoked: 0 },
      { id: 7, company_uuid: "C1", user_uuid: "A7", plan_uuid: "PRO", seat_status: "revoked", is_license_revoked: 0 },
      { id: 8, company_uuid: "C2", user_uuid: "B1", plan_uuid: "PRO", seat_status: "assigned", is_license_revoked: 0 },
      { id: 9, company_uuid: "C3", user_uuid: "X1", plan_uuid: "BASIC", seat_status: "assigned", is_license_revoked: 0 },
      { id: 10, company_uuid: "C4", user_uuid: "D1", plan_uuid: "PRO", seat_status: "assigned", is_license_revoked: 0 },
      { id: 11, company_uuid: "C1", user_uuid: "A8", plan_uuid: "PRO", seat_status: null, is_license_revoked: 0 },
    ],
    addonAssignments: [{ company_uuid: "C1", user_uuid: "A1", entitlement_key: "omni_channel.IS_SHOW" }],
    accountAddons: [{ company_uuid: "C1", entitlement_key: "integration.IS_SHOW" }],
    users: {
      O1: { company: "C1", systemRole: "ADMIN" },
      X1: { company: "C3", systemRole: "AGENT", custom: "CR1" },
    },
  };
  return w;
}

function auth(w, uuid, extra) {
  const u = w.users[uuid] || {};
  const company = u.company || ({ A: "C1", B: "C2", X: "C3", D: "C4" })[uuid[0]] || "C1";
  const plan = w.plans[w.companies[company].plan_uuid];
  return Object.assign({
    uuid, company_uuid: company, plan_uuid: plan.uuid, plan_features: JSON.parse(JSON.stringify(plan.features)),
    plan_status: "ACTIVE", amount: 10, role: u.systemRole || "AGENT",
    role_uuid: u.systemRole === "ADMIN" ? "r-admin" : "r-agent",
    custom_role_uuid: u.custom || null, permission: null, type: "user",
  }, extra || {});
}

/* ------------------------------------------------------------- fakes */
function fakeStore(w) {
  const gate = (name) => {
    w.calls.store += 1;
    if (w.failStore === "all" || w.failStore === name) throw new Error("ER_BAD_FIELD_ERROR: Unknown column 'seat_features' (fake)");
  };
  return {
    async companyFacts(c) { gate("companyFacts"); const co = w.companies[c]; return co ? { seat_features: co.seat_features, has_subscription: co.has_subscription } : { seat_features: 0, has_subscription: false }; },
    async seatRows(c, u) { gate("seatRows"); return w.seats.filter((s) => s.company_uuid === c && s.user_uuid === u).map((s) => ({ ...s })); },
    async planRow(p) { gate("planRow"); return w.plans[p] ? { ...w.plans[p] } : null; },
    async addonKeys(c, u) {
      gate("addonKeys");
      return [...w.addonAssignments.filter((a) => a.company_uuid === c && a.user_uuid === u), ...w.accountAddons.filter((a) => a.company_uuid === c)].map((a) => a.entitlement_key);
    },
  };
}
function fakeRoles(w) {
  const byKey = new Map([["ADMIN", { uuid: "r-admin" }], ["AGENT", { uuid: "r-agent" }]]);
  return {
    async resolveCaller(a) {
      const u = w.users[a.uuid] || {};
      return { systemRole: u.systemRole || "AGENT", roleUuid: a.role_uuid, customRoleUuid: a.custom_role_uuid || null };
    },
    async systemRoles() { return { byKey, byUuid: new Map() }; },
    clearCache() {}, clearCustomRoleCache() {},
  };
}
function fakeModels(w) {
  const rec = (m, where) => w.calls.models.push(m + ":" + JSON.stringify(where));
  const model = (name, find) => ({ default: { findOne: async (o) => { rec(name, o && o.where); return find((o && o.where) || {}, o || {}); } }, __esModule: true });
  return {
    RoleFeature: model("RoleFeature", (wh) => { const p = w.roleFeatures[wh.plan_uuid + "|" + wh.role_uuid]; return p ? { uuid: "rf", permission: JSON.parse(JSON.stringify(p)) } : null; }),
    CustomRole: model("CustomRole", (wh) => { const p = w.customRoles[wh.uuid + "|" + wh.company_uuid]; return p ? { uuid: wh.uuid, permission: JSON.parse(JSON.stringify(p)) } : null; }),
    Role: model("Role", () => null),
    Plan: model("Plan", (wh) => {
      if (wh.is_default) return { uuid: "BASIC" };
      const p = w.plans[wh.uuid];
      return p ? JSON.parse(JSON.stringify(p)) : null;
    }),
  };
}

/* Load a dist module with every model / RoleResolverService replaced by fakes. */
let current = null;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (current && parent && parent.filename && current.roots.some((r) => parent.filename.startsWith(r + path.sep))) {
    const m = request.match(/(?:^|\/)models\/(?:.*\/)?([A-Za-z]+)$/);
    if (m) return current.models[m[1]] || { default: { findOne: async () => null, findAll: async () => [] }, __esModule: true };
    if (/RoleResolverService$/.test(request)) return { default: current.roles, __esModule: true };
    if (/config\/database$/.test(request)) throw new Error("test tried to reach the database");
  }
  return origLoad.apply(this, arguments);
};

function setup(w) {
  const d = dists();
  for (const k of Object.keys(require.cache)) if (k.startsWith(d.orig + path.sep) || k.startsWith(d.patched + path.sep)) delete require.cache[k];
  current = { roots: [d.orig, d.patched], models: fakeModels(w), roles: fakeRoles(w) };
  const seat = require(path.join(d.patched, "helpers/licensing/seatPlan.js"));
  let now = 1_800_000_000_000;
  const logs = [];
  seat.configure({ store: fakeStore(w), roles: current.roles, now: () => now, log: (l) => logs.push(l) });
  const load = (which, rel) => require(path.join(d[which], rel));
  return { d, seat, logs, load, tick: (ms) => { now += ms; } };
}

/* Run fn with console captured. */
async function quiet(fn) {
  const out = [];
  const keep = { warn: console.warn, error: console.error, log: console.log };
  console.warn = (...a) => out.push("warn " + a.join(" "));
  console.error = (...a) => out.push("error " + a.join(" "));
  console.log = (...a) => out.push("log " + a.join(" "));
  try { return { value: await fn(), out }; } finally { Object.assign(console, keep); }
}

function withEnv(vars, fn) {
  const before = {};
  for (const k of Object.keys(vars)) { before[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  const restore = () => { for (const k of Object.keys(before)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } };
  return Promise.resolve().then(fn).finally(restore);
}

const res = () => ({ status(code) { return { json: (body) => ({ code, body }) }; } });

module.exports = { KIT, LIC_KIT, SOURCE, dists, world, auth, setup, quiet, withEnv, res, BASIC_F, PRO_F };
