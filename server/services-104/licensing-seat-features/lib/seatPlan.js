"use strict";
/*MCM_LICENSING_SEAT_FEATURES_V1
 * "The plan for this person": a person's features follow the plan on their
 * licensing seat (company_licenses.plan_uuid), falling back to the company's
 * plan (companies.plan_uuid). Design: docs/LICENSING-SEAT-FEATURES.md.
 *
 * Installed as dist/helpers/licensing/seatPlan.js by
 * server/services-104/licensing-seat-features/patch_dist.py.
 *
 * SWITCH  LICENSING_SEAT_FEATURES = off | report | on   (default off; anything else = off)
 *   off     nothing here is called by the patched files (each call site checks
 *           mode() first), so behaviour is today's.
 *   report  the seat plan is worked out for every licensing company and a JSON line
 *           "seatFeatures: would differ" is logged where it would change a decision.
 *           The company plan is still used everywhere.
 *   on      the seat plan is used, but only for a company with
 *           licensing_settings.seat_features = 1 AND a licensing subscription.
 *
 * NEVER
 *   * overwrites req.auth.plan_uuid (rate cards, numbers, storage, billing and
 *     concurrency read it and stay on the company plan). It adds
 *     req.auth.seat_plan_uuid (on) or req.auth.seat_plan_report_uuid (report).
 *   * throws. Any error, missing table/column, missing row, revoked or unassigned
 *     seat, or a seat plan that is deleted / not status 'A' -> the company plan.
 *   * gives the owner (resolved system role ADMIN, never users.role text) a seat plan.
 */

const TTL_MS = 60 * 1000;
const ERROR_TTL_MS = 10 * 1000;
const LOG_DEDUPE_MS = 10 * 60 * 1000;
const DEAD_SEAT = new Set(["revoked", "unassigned"]);

/* ------------------------------------------------------------------ switch */
function mode() {
  const v = String(process.env.LICENSING_SEAT_FEATURES || "off").trim().toLowerCase();
  return v === "on" || v === "report" ? v : "off";
}

/* ------------------------------------------------------------------ deps
   Everything that touches the database or other dist modules is behind deps, so
   the tests run on in-memory fakes. The defaults are required lazily: in mode
   off nothing here is ever loaded. */
const deps = {
  store: null,
  roles: null,
  trees: null,
  now: () => Date.now(),
  log: (line) => console.warn(line),
};

function defaultStore() {
  const db = () => require("../../config/database").sequelize;
  const q = (sql, replacements) => db().query(sql, { replacements, type: "SELECT" });
  return {
    async companyFacts(company_uuid) {
      const rows = await q(
        "SELECT ls.seat_features AS seat_features, (SELECT COUNT(*) FROM licensing_subscriptions s WHERE s.company_uuid = :c) AS subs " +
          "FROM licensing_settings ls WHERE ls.company_uuid = :c LIMIT 1",
        { c: company_uuid });
      if (!rows.length) {
        const subs = await q("SELECT COUNT(*) AS subs FROM licensing_subscriptions WHERE company_uuid = :c", { c: company_uuid });
        return { seat_features: 0, has_subscription: Number(subs[0] && subs[0].subs) > 0 };
      }
      return { seat_features: Number(rows[0].seat_features) || 0, has_subscription: Number(rows[0].subs) > 0 };
    },
    async seatRows(company_uuid, user_uuid) {
      return q(
        "SELECT id, plan_uuid, seat_status, is_license_revoked FROM company_licenses " +
          "WHERE company_uuid = :c AND user_uuid = :u AND plan_uuid IS NOT NULL " +
          "AND is_license_revoked = 0 AND COALESCE(seat_status, 'assigned') NOT IN ('revoked', 'unassigned') " +
          "ORDER BY id DESC LIMIT 5",
        { c: company_uuid, u: user_uuid });
    },
    async planRow(plan_uuid) {
      const rows = await q("SELECT uuid, plan_name, status, deleted_at, features, product_line FROM plans WHERE uuid = :p LIMIT 1", { p: plan_uuid });
      return rows[0] || null;
    },
    async addonKeys(company_uuid, user_uuid) {
      const person = await q(
        "SELECT ac.entitlement_key AS k FROM licensing_addon_assignments a JOIN addon_catalogue ac ON ac.addon_key COLLATE utf8mb4_unicode_ci = a.addon_key COLLATE utf8mb4_unicode_ci " +
          "WHERE a.company_uuid = :c AND a.user_uuid = :u AND ac.entitlement_key IS NOT NULL AND ac.entitlement_key <> ''",
        { c: company_uuid, u: user_uuid });
      const account = await q(
        "SELECT DISTINCT entitlement_key AS k FROM company_addons WHERE company_uuid = :c AND status = 'ACTIVE' AND per = 'account' " +
          "AND entitlement_key IS NOT NULL AND entitlement_key <> ''",
        { c: company_uuid });
      return [...person, ...account].map((r) => String(r.k));
    },
  };
}
const store = () => deps.store || (deps.store = defaultStore());
const roles = () => deps.roles || (deps.roles = require("../../services/RoleResolverService").default);
const trees = () => deps.trees || (deps.trees = require("../../services/PermissionTreeService").default);

function configure(over) {
  Object.assign(deps, over || {});
  clearCache();
}

/* ------------------------------------------------------------------ cache */
const cache = new Map(); // key -> { at, ttl, value }
async function cached(key, load) {
  const now = deps.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.value;
  try {
    const value = await load();
    cache.set(key, { at: now, ttl: TTL_MS, value });
    return value;
  } catch (e) {
    cache.set(key, { at: now, ttl: ERROR_TTL_MS, value: { error: String((e && e.message) || e) } });
    throw e;
  }
}
/** Forget one company's entries (seat assigned / revoked / plan changed), or everything. */
function clearCache(company_uuid) {
  if (!company_uuid) { cache.clear(); return; }
  const c = String(company_uuid);
  for (const k of [...cache.keys()]) if (k.split("|")[1] === c) cache.delete(k);
}

/* ------------------------------------------------------------------ trees */
const asObj = (v) => {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { return {}; } }
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
};
const unwrap = (v) => {
  let cur = asObj(v);
  for (let i = 0; i < 3 && cur.plan_features !== undefined; i++) cur = asObj(cur.plan_features);
  return cur;
};
const clone = (v) => JSON.parse(JSON.stringify(v || {}));
function setDeep(tree, path, value) {
  const parts = String(path || "").split(".").filter(Boolean);
  if (!parts.length) return tree;
  let node = tree;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!node[parts[i]] || typeof node[parts[i]] !== "object") node[parts[i]] = {};
    node = node[parts[i]];
  }
  node[parts[parts.length - 1]] = value;
  return tree;
}
/** The plan tree with this person's add-on switches (and every account add-on) on. */
function overlay(tree, keys) {
  const out = clone(tree);
  for (const k of keys || []) setDeep(out, k, true);
  return out;
}
function flatten(tree, prefix, out) {
  out = out || {};
  for (const [k, v] of Object.entries(asObj(tree))) {
    const p = prefix ? prefix + "." + k : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, p, out);
    else out[p] = v;
  }
  return out;
}
/** Leaves that differ: on/off for switches, the value for limits (e.g. max_participants). */
function diffTrees(a, b) {
  const fa = flatten(unwrap(a)), fb = flatten(unwrap(b));
  const keys = new Set([...Object.keys(fa), ...Object.keys(fb)]);
  const out = [];
  const same = (x, y) => (typeof x === "boolean" || typeof y === "boolean" || x === undefined || y === undefined)
    ? (x === true) === (y === true)
    : JSON.stringify(x) === JSON.stringify(y);
  for (const k of [...keys].sort()) if (!same(fa[k], fb[k])) out.push({ key: k, company_value: fa[k] === undefined ? null : fa[k], seat_value: fb[k] === undefined ? null : fb[k] });
  return out;
}
/* Same walk as helpers/permissionTree.clampTreeToPlan: a true leaf the ceiling
   does not have true becomes false. Kept here so it works without dist. */
function clamp(requested, ceiling) {
  const walk = (node, cap) => {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const c = cap && typeof cap === "object" ? cap[k] : undefined;
      if (v && typeof v === "object" && !Array.isArray(v)) out[k] = walk(v, c);
      else if (v === true && c !== true) out[k] = false;
      else out[k] = v;
    }
    return out;
  };
  return walk(unwrap(requested), unwrap(ceiling));
}

/* ------------------------------------------------------------------ logging */
const logged = new Map();
function wouldDiffer(point, auth, seatPlanUuid, diffs, extra) {
  for (const d of diffs) {
    const k = [point, auth.company_uuid, auth.uuid, d.key].join("|");
    const now = deps.now();
    const last = logged.get(k);
    if (last && now - last < LOG_DEDUPE_MS) continue;
    logged.set(k, now);
    if (logged.size > 20000) logged.clear();
    deps.log("seatFeatures: would differ " + JSON.stringify(Object.assign({
      point, company: auth.company_uuid || null, user: auth.uuid || null,
      company_plan: auth.plan_uuid || null, seat_plan: seatPlanUuid,
      key: d.key, company_value: d.company_value, seat_value: d.seat_value,
    }, extra || {})));
  }
}
let warned = false;
function warnOnce(where, e) {
  if (warned) return;
  warned = true;
  try { console.error("seatFeatures: " + where + " failed, using the company plan:", (e && e.message) || e); } catch (_) { /* never */ }
}

/* ------------------------------------------------------------------ resolver */
async function companyFacts(company_uuid) {
  return cached("facts|" + company_uuid, () => store().companyFacts(company_uuid));
}
async function planRow(plan_uuid) {
  return cached("plan|*|" + plan_uuid, () => store().planRow(plan_uuid));
}
async function addonKeys(company_uuid, user_uuid) {
  try {
    const keys = await cached("addons|" + company_uuid + "|" + user_uuid, () => store().addonKeys(company_uuid, user_uuid));
    return Array.isArray(keys) ? keys : [];
  }
  catch (e) { warnOnce("add-on keys", e); return []; }
}
const usablePlan = (p) => !!p && !p.error && String(p.status || "") === "A" && !p.deleted_at;

/**
 * { plan_uuid, source: 'seat' | 'company', seat_status }
 * opts.requireOptIn: true in mode on (licensing_settings.seat_features = 1 needed).
 */
async function seatPlanFor(company_uuid, user_uuid, company_plan_uuid, opts) {
  const fallback = (seat_status) => ({ plan_uuid: company_plan_uuid || null, source: "company", seat_status: seat_status || null });
  try {
    if (!company_uuid || !user_uuid) return fallback();
    const facts = await companyFacts(String(company_uuid));
    if (!facts || facts.error || !facts.has_subscription) return fallback();
    if (opts && opts.requireOptIn && Number(facts.seat_features) !== 1) return fallback();
    const rows = await cached("seat|" + company_uuid + "|" + user_uuid, () => store().seatRows(String(company_uuid), String(user_uuid)));
    if (!Array.isArray(rows)) return fallback();
    const row = rows
      .filter((r) => r && r.plan_uuid && !Number(r.is_license_revoked) && !DEAD_SEAT.has(String(r.seat_status || "assigned").toLowerCase()))
      .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0];
    if (!row) return fallback(rows[0] && rows[0].seat_status);
    const plan = await planRow(String(row.plan_uuid));
    if (!usablePlan(plan)) return fallback(row.seat_status);
    return { plan_uuid: String(row.plan_uuid), source: "seat", seat_status: row.seat_status || "assigned" };
  } catch (e) {
    warnOnce("seat lookup", e);
    return fallback();
  }
}

async function isOwner(auth) {
  const identity = await roles().resolveCaller(auth);
  return { owner: !!identity && identity.systemRole === "ADMIN", identity };
}

/** Point A (AuthMiddleware): add the person's seat plan to req.auth. Never throws. */
async function attachSeatPlan(auth) {
  const m = mode();
  if (m === "off") return;
  try {
    if (!auth || !auth.company_uuid || !auth.uuid) return;
    const type = String(auth.type || "");
    if (type === "guest" || type === "aiBot") return;
    const { owner } = await isOwner(auth);
    if (owner) return; // the owner = the company plan = the main plan
    const r = await seatPlanFor(auth.company_uuid, auth.uuid, auth.plan_uuid, { requireOptIn: m === "on" });
    if (r.source !== "seat" || r.plan_uuid === String(auth.plan_uuid || "")) return;
    if (m === "on") auth.seat_plan_uuid = r.plan_uuid;
    else auth.seat_plan_report_uuid = r.plan_uuid;
  } catch (e) {
    warnOnce("attach", e);
  }
}

async function adminRoleUuid() {
  const { byKey } = await roles().systemRoles();
  const row = byKey && byKey.get("ADMIN");
  return row && row.uuid ? String(row.uuid) : null;
}
/** role_features(seat plan, ADMIN) = the ceiling for a custom role on that seat. */
async function seatCeiling(svc, seatPlanUuid, company_uuid) {
  const admin = await adminRoleUuid();
  if (!admin) return null;
  const t = await svc.planRoleTree(seatPlanUuid, admin, company_uuid);
  return t && Object.keys(unwrap(t)).length ? t : null;
}

/**
 * Point C (PermissionTreeService.contextForCaller), after the tree is chosen.
 * on:     a custom role is clamped to the seat plan's ceiling (no ceiling found ->
 *         unchanged, i.e. today's).
 * report: works out the seat tree and logs the differences; returns chosen unchanged.
 */
async function adjustChosen(svc, auth, ctx) {
  const m = mode();
  const chosen = ctx && ctx.chosen;
  try {
    if (m === "off" || !chosen || !chosen.tree || ctx.systemRole === "ADMIN") return chosen;
    if (m === "on" && auth.seat_plan_uuid) {
      if (chosen.source !== "custom_role") return chosen;
      const ceiling = await seatCeiling(svc, auth.seat_plan_uuid, ctx.company_uuid);
      return ceiling ? { source: chosen.source, tree: clamp(chosen.tree, ceiling) } : chosen;
    }
    if (m === "report" && auth.seat_plan_report_uuid) {
      const seat = auth.seat_plan_report_uuid;
      let seatTree = null;
      if (chosen.source === "custom_role") {
        const ceiling = await seatCeiling(svc, seat, ctx.company_uuid);
        seatTree = ceiling ? clamp(chosen.tree, ceiling) : null;
      } else if (chosen.source === "plan_role_feature" && ctx.roleUuid) {
        const t = await svc.planRoleTree(seat, ctx.roleUuid, ctx.company_uuid);
        seatTree = t && Object.keys(unwrap(t)).length ? t : null;
      }
      if (seatTree) wouldDiffer("permission_tree", auth, seat, diffTrees(chosen.tree, seatTree), { tree_source: chosen.source });
    }
  } catch (e) {
    warnOnce("permission tree", e);
  }
  return chosen;
}

/** The seat plan's feature tree with this person's add-ons, or null. */
async function seatFeatureTree(auth, seatPlanUuid, loadTree) {
  const t = loadTree ? await loadTree(seatPlanUuid) : unwrap((await planRow(seatPlanUuid) || {}).features);
  if (!t || !Object.keys(unwrap(t)).length) return null;
  return overlay(unwrap(t), await addonKeys(auth.company_uuid, auth.uuid));
}

/**
 * Point B (PlanEntitlementGuard). Returns { source, tree } to use instead of the
 * company tree (on), or null (= keep today's). Report: logs when the verdict for
 * this route's key would differ.
 */
async function guardTree(auth, companyTree, loadTree, key, decide, route) {
  const m = mode();
  try {
    if (m === "off" || !auth) return null;
    if (m === "on" && auth.seat_plan_uuid) {
      const t = await seatFeatureTree(auth, auth.seat_plan_uuid, loadTree);
      return t ? { source: "seat_plan", tree: t } : null;
    }
    if (m === "report" && auth.seat_plan_report_uuid) {
      const t = await seatFeatureTree(auth, auth.seat_plan_report_uuid, loadTree);
      if (!t) return null;
      const a = decide(companyTree, key), b = decide(t, key);
      if (a.ok !== b.ok) wouldDiffer("plan_guard", auth, auth.seat_plan_report_uuid, [{ key, company_value: a.ok, seat_value: b.ok }], { route });
    }
  } catch (e) {
    warnOnce("plan guard", e);
  }
  return null;
}

/**
 * Point E (DialTierGuard). input = { features, line } as today; loadPlan(uuid) =
 * the guard's own cached plan row. verdict(features, line) = decideDialMode(...).
 */
async function dialTierInputs(auth, input, loadPlan, verdict) {
  const m = mode();
  try {
    if (m === "off" || !auth) return input;
    const seat = m === "on" ? auth.seat_plan_uuid : auth.seat_plan_report_uuid;
    if (!seat) return input;
    const plan = await loadPlan(seat);
    if (!plan || !Object.keys(unwrap(plan.features)).length) return input;
    const next = { features: overlay(unwrap(plan.features), await addonKeys(auth.company_uuid, auth.uuid)), line: plan.product_line };
    if (m === "on") return next;
    const a = verdict(input.features, input.line), b = verdict(next.features, next.line);
    if (a.ok !== b.ok) wouldDiffer("dial_tier", auth, seat, [{ key: "campaign.dial_mode", company_value: a.reason, seat_value: b.reason }]);
  } catch (e) {
    warnOnce("dial tier", e);
  }
  return input;
}

async function roleUuidFor(auth, identity) {
  let roleUuid = identity && identity.roleUuid ? String(identity.roleUuid) : null;
  if (identity && identity.systemRole) {
    const { byKey } = await roles().systemRoles();
    const r = byKey && byKey.get(identity.systemRole);
    if (r && r.uuid) roleUuid = String(r.uuid);
  }
  return roleUuid;
}

/**
 * Point F (UserController.info): what the portal is told.
 * on:     role_data.permission = role_features(seat plan, role) when that tree exists;
 *         custom_role_data.permission clamped to the seat plan's ceiling;
 *         user_info.seat_plan = { uuid, plan_name, source } and
 *         user_info.seat_plan_features = the seat plan's tree + this person's add-ons.
 *         A person with no seat: seat_plan = { source: 'company' } and no seat_plan_features.
 * report: logs the role-tree differences; user_data unchanged.
 * company_info (the company plan) is never touched.
 */
async function userInfoOverlay(auth, user_data) {
  const m = mode();
  try {
    if (m === "off" || !auth || !user_data) return;
    const seat = m === "on" ? auth.seat_plan_uuid : auth.seat_plan_report_uuid;
    if (!seat) {
      if (m === "on") user_data.seat_plan = { uuid: auth.plan_uuid || null, plan_name: null, source: "company" };
      return;
    }
    const { identity } = await isOwner(auth);
    if (identity && identity.systemRole === "ADMIN") return;
    const svc = trees();
    const roleUuid = await roleUuidFor(auth, identity);
    const seatRoleTree = roleUuid ? await svc.planRoleTree(seat, roleUuid, auth.company_uuid) : null;
    const ceiling = await seatCeiling(svc, seat, auth.company_uuid);
    const role = user_data.role_data, custom = user_data.custom_role_data;
    if (m === "report") {
      if (role && role.permission && seatRoleTree) wouldDiffer("user_info.role", auth, seat, diffTrees(role.permission, seatRoleTree));
      if (custom && custom.permission && ceiling) wouldDiffer("user_info.custom_role", auth, seat, diffTrees(custom.permission, clamp(custom.permission, ceiling)));
      return;
    }
    if (role && seatRoleTree && Object.keys(unwrap(seatRoleTree)).length) role.permission = seatRoleTree;
    if (custom && custom.permission && ceiling) {
      const wrapped = asObj(custom.permission).plan_features !== undefined;
      const c = clamp(custom.permission, ceiling);
      custom.permission = wrapped ? { plan_features: c } : c;
    }
    const plan = await planRow(seat);
    user_data.seat_plan = { uuid: seat, plan_name: plan && plan.plan_name ? plan.plan_name : null, source: "seat" };
    const t = await seatFeatureTree(auth, seat);
    if (t) user_data.seat_plan_features = { plan_features: t };
  } catch (e) {
    warnOnce("user info", e);
  }
}

/**
 * Point G (VideoController.validateMeeting): the meeting's video features. person is
 * the signed-in caller (req.auth, or the userDetail decoded from the join token); it
 * counts only when they belong to the meeting's company. Returns `current` unless on.
 */
async function videoFeatures(person, meetingCompany, current) {
  const m = mode();
  try {
    if (m === "off" || !person || !person.uuid || !person.company_uuid) return current;
    if (String(person.company_uuid) !== String(meetingCompany || "")) return current;
    const { owner } = await isOwner(person);
    if (owner) return current;
    const r = await seatPlanFor(person.company_uuid, person.uuid, person.plan_uuid, { requireOptIn: m === "on" });
    if (r.source !== "seat") return current;
    const t = await seatFeatureTree(person, r.plan_uuid);
    if (!t || !t.video) return current;
    if (m === "on") return t.video;
    wouldDiffer("video", person, r.plan_uuid, diffTrees({ video: current || {} }, { video: t.video }));
  } catch (e) {
    warnOnce("video", e);
  }
  return current;
}

module.exports = {
  MARKER: "MCM_LICENSING_SEAT_FEATURES_V1",
  TTL_MS,
  mode, configure, clearCache,
  seatPlanFor, attachSeatPlan, adjustChosen, guardTree, dialTierInputs, userInfoOverlay, videoFeatures,
  _internals: { overlay, diffTrees, clamp, unwrap, defaultStore },
};
