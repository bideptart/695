"use strict";
/*
 * MCM_CALL_CONTROL_GUARD_V1 (20 Oct 2026) - who may hang up or monitor a live call.
 *
 * Installed as socket-api dist/src/mcm-call-control-guard.js and called from two marked
 * places in dist/src/index.js (module ./src/controllers/SocketController.ts):
 *   call-monitor   before the request is handed to the call manager (callcenter.monitor)
 *   call-hangup    before the hang-up is handed to the call manager (callfsevents)
 * Nothing reaches esl-manager unless gate() says allow. esl-manager is not changed.
 *
 * WHAT WAS WRONG. call-hangup forwarded any call id from any signed-in browser, and
 * esl-manager kills whatever uuid it is given (and its b-leg) - any company's call.
 * call-monitor was tenant-checked by esl-manager, but who may listen / whisper / barge /
 * intercept was decided only by which buttons the browser drew.
 *
 * THE RULE, asked in this order (the first "no" answers):
 *  1. The person: the verified socket token (socket.user, from default-api socket-verify)
 *     names the user and company; their CURRENT row is read (users, read-only) so a role
 *     change or a suspension counts within 30 s. Not active -> refused.
 *  2. The call: looked up by every id the request names in live_calls (Mongo, the live
 *     board campaign-api keeps from esl-manager's callcenter.* events). Every id named
 *     must belong to that one call - a hang-up also kills the b-leg it names. The call's
 *     tenant is its domain (else its company uuid); another tenant -> refused.
 *  3. Own call: a hang-up of your own call is always allowed (any role, no permission
 *     needed); monitoring your own call is refused.
 *  4. Permission, read as the website reads it (hooks/rbac.tsx, analytics/access.ts):
 *     the company's plan must include plan_features.monitoring_features.action.<x>, and
 *     the person's tree must grant monitoring.action.view and
 *     monitoring_features.action.<x> (x = listen | whisper | barge | intercept | hangup;
 *     whisper also answers to the old "wishper"). ADMIN's tree is the company plan, as on
 *     the website; anyone else's is their role tree (custom role -> plan role features ->
 *     the system role row -> users.permission -> default plan; default-api
 *     PermissionTreeService order). A missing key is not permission.
 *  5. Reach, the gateway's rule (default-api services/ai/AiAccessScope computeReach, from
 *     the RESOLVED system role, RoleResolverService order):
 *       ADMIN       any call in the company
 *       MANAGER     stored company / location scope, else their own site; none -> own
 *       SUB-ADMIN   stored group scope, else the ring groups they manage; none -> own
 *       SUPERVISOR  the ring groups they are a member of; none -> own
 *       AGENT, other or unresolved   own calls only
 *     A call is in reach when one of its parties (agent, caller, called, forwarded-to
 *     extension) is a person in reach, or (groups) it was routed to one of the groups, or
 *     (locations) it came in on / went out from one of the sites' numbers. A monitor
 *     request naming agent_extension needs that agent in reach too.
 *     The call-log permission is NOT applied here (it governs reading call reports, not
 *     monitoring); see the kit header.
 *  6. A call not on the live board: a hang-up is refused (its tenant cannot be proven);
 *     a monitor request is allowed only for company-wide reach (ADMIN; esl-manager then
 *     proves the tenant on the switch, as today) or when it names an agent_extension in
 *     reach (esl-manager acts only on that agent's leg in the caller's own domain).
 *
 * RESCUE (call-hangup with rescue:true, the campaign board's "End call"): the browser
 * offers it to people holding monitoring_features.action.intercept. With
 * MCM_CALL_GUARD_RESCUE=guard (default) the server asks the same: tenant (2) and that
 * permission (company plan + tree); reach is not asked, so everyone the board offers the
 * button to keeps it. MCM_CALL_GUARD_RESCUE=legacy lets rescue through unasked, exactly
 * as before this kit (then rescue:true is a way around this guard - see the kit header).
 *
 * MODES. MCM_CALL_GUARD_MODE=enforce (default) refuses; =report logs "would refuse" and
 * lets everything through as before.
 *
 * REFUSAL. call-monitor: its acknowledgement callback gets
 *   { status, ok:false, event:"call-monitor", error, target_uuid, reason, marker }
 * (the website shows `error`). call-hangup has no acknowledgement: the requesting socket
 * gets "call-control-refused" and "call-hangup-refused" with the same body
 * (src/lib/call-control-refusal.ts, which shows the pair once). Every decision is one
 * JSON log line {kind:"call-control-guard", ...}.
 *
 * FAILURE. The guard never throws into the handler. If the person or the call cannot be
 * read in 3 s the action is refused with status 503 ("try again"), except a hang-up of
 * the person's own call found on the board.
 *
 * DATA. Read-only: MySQL connections are opened with SET SESSION TRANSACTION READ ONLY;
 * Mongo is only queried. MySQL credentials are read from default-api's env file
 * (MCM_CALL_GUARD_SQL_ENV, default /var/www/prod/default-api/.env) - the same server and
 * user default-api uses; nothing is copied into socket-api's .env. The mysql2 driver is
 * default-api's (MCM_CALL_GUARD_MYSQL2). Person contexts are cached 30 s.
 */

const MARK = "MCM_CALL_CONTROL_GUARD_V1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CALL_ID = /^[A-Za-z0-9._@:+-]{1,128}$/;
const EXT = /^[0-9A-Za-z*#+_.-]{1,32}$/;
const DBNAME = /^[A-Za-z0-9_]{1,64}$/;
const SYSTEM_ROLE_KEYS = ["ADMIN", "SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
const MAX_SCOPE_PEOPLE = 2000;

const env = (k, d) => { const v = process.env[k]; return v === undefined || v === "" ? d : v; };
const CACHE_MS = () => Math.max(0, Number(env("MCM_CALL_GUARD_CACHE_MS", 30000)) || 0);
const TIMEOUT_MS = () => Math.max(200, Number(env("MCM_CALL_GUARD_TIMEOUT_MS", 3000)) || 3000);
const mode = () => (String(env("MCM_CALL_GUARD_MODE", "enforce")).toLowerCase() === "report" ? "report" : "enforce");
const rescueMode = () => (String(env("MCM_CALL_GUARD_RESCUE", "guard")).toLowerCase() === "legacy" ? "legacy" : "guard");

const str = (v) => (v === null || v === undefined ? "" : String(v));
const trim = (v) => str(v).trim();
const lower = (v) => trim(v).toLowerCase();
const digits = (v) => str(v).replace(/\D/g, "");
const cleanExt = (v) => { const s = trim(v).replace(/^sip:/i, "").split("@")[0].replace(/_(web|mobile|pstn|hw|p\d{1,3})$/i, ""); return EXT.test(s) ? s : ""; };
const asObject = (value) => {
  if (typeof value === "string") { try { return asObject(JSON.parse(value)); } catch (_e) { return null; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
};
const asArray = (value) => {
  if (typeof value === "string") { try { return asArray(JSON.parse(value)); } catch (_e) { return []; } }
  return Array.isArray(value) ? value : [];
};
const cleanUuids = (list) => Array.from(new Set(asArray(list).map(trim).filter((v) => UUID.test(v))));
const normaliseSystemRole = (v) => { const k = trim(v).toUpperCase().replace(/_/g, "-"); return SYSTEM_ROLE_KEYS.includes(k) ? k : null; };

/* ── permission trees (default-api helpers/permissionTree.js, the same reading) ───────── */
const peel = (source) => { let c = asObject(source) || {}; for (let i = 0; i < 3 && "plan_features" in c; i += 1) c = asObject(c.plan_features) || {}; return c; };
const unwrap = (source) => {
  const c = peel(source);
  const mon = asObject(c.monitoring_features) || {};
  const act = asObject(mon.action) || {};
  if (!("whisper" in act) && "wishper" in act) return Object.assign({}, c, { monitoring_features: Object.assign({}, mon, { action: Object.assign({}, act, { whisper: act.wishper }) }) });
  return c;
};
const nonEmpty = (v) => Object.keys(asObject(v) || {}).length > 0;
const selectTree = (candidates) => { for (const c of candidates) if (nonEmpty(c.tree)) return { source: c.source, tree: unwrap(c.tree) }; return { source: "none", tree: null }; };
function readPermission(tree, key) {
  const parts = str(key).split(".").map((p) => p.trim()).filter(Boolean);
  if (!tree || !parts.length) return undefined;
  let node = tree;
  for (const p of parts) { if (!node || typeof node !== "object" || !(p in node)) return undefined; node = node[p]; }
  if (typeof node === "boolean") return node;
  if (node === 1 || node === "1" || node === "true") return true;
  if (node === 0 || node === "0" || node === "false") return false;
  return undefined;
}

/* ── reach (default-api AiAccessScope / tenant-api reportScope, the pure rule) ──────── */
const scopeFromSettings = (settings) => {
  const s = asObject(settings); const stored = s ? asObject(s.admin_scope) : null;
  if (!stored || !stored.granted_by || !stored.granted_at) return null;
  const level = lower(stored.level);
  if (!["company", "location", "group"].includes(level)) return null;
  return { level, location_uuids: level === "location" ? cleanUuids(stored.location_uuids) : [], group_uuids: level === "group" ? cleanUuids(stored.group_uuids) : [] };
};
function computeReach(input) {
  const role = trim(input.role).toUpperCase(); const stored = input.stored || null;
  if (role === "ADMIN") return { role, level: "company" };
  if (role === "MANAGER") {
    if (stored && stored.level === "company") return { role, level: "company" };
    const sites = stored && stored.level === "location" && stored.location_uuids.length ? stored.location_uuids : input.site_uuid && UUID.test(str(input.site_uuid)) ? [str(input.site_uuid)] : [];
    return sites.length ? { role, level: "location", site_uuids: sites } : { role, level: "own" };
  }
  if (role === "SUB-ADMIN") {
    const groups = stored && stored.level === "group" && stored.group_uuids.length ? stored.group_uuids : input.managed_group_uuids || [];
    return groups.length ? { role, level: "group", group_uuids: groups } : { role, level: "own" };
  }
  if (role === "SUPERVISOR") { const groups = input.member_group_uuids || []; return groups.length ? { role, level: "group", group_uuids: groups } : { role, level: "own" }; }
  return { role: role || "AGENT", level: "own" };
}

/* ── the call ─────────────────────────────────────────────────────────────────────── */
const ACTIONS = { "*87": "listen", "*86": "whisper", "*88": "barge", "*89": "intercept" };
const ALIASES = { listen: "listen", monitor: "listen", spy: "listen", eavesdrop: "listen", whisper: "whisper", coach: "whisper", barge: "barge", join: "barge", conference: "barge", takeover: "intercept", intercept: "intercept", steal: "intercept" };
/** esl-manager mcm-monitor.cjs resolveMonitorMode, named the way the permission keys are. */
function monitorAction(data) {
  const raw = lower(data.mode || data.code || data.action);
  if (!raw) return null;
  if (ACTIONS[raw]) return ACTIONS[raw];
  if (raw.charAt(0) === "*" && ACTIONS[raw.slice(0, 3)]) return ACTIONS[raw.slice(0, 3)];
  return ALIASES[raw] || null;
}
const VERB = { listen: "listen in on", whisper: "whisper on", barge: "barge into", intercept: "take over", hangup: "end" };

/**
 * The ids a request names, read exactly as the call manager reads them:
 *   acted   the ids it would act on - every one must belong to the one call found
 *   all     every id used to find the call (acted + the rescue's sipCallId)
 * call-monitor: target_uuid || call_uuid || uuid (esl-manager mcm-monitor.cjs).
 * call-hangup:  uuid || call_uuid || callUuid || uniqueId, and it ALSO kills
 *               b_leg_uuid || bLegUuid (esl-manager CallController.hangupUuid).
 */
function requestIds(event, data) {
  const first = (keys) => { for (const k of keys) { const v = trim(data[k]); if (v) return v; } return ""; };
  if (event === "call-monitor") {
    const p = first(["target_uuid", "call_uuid", "uuid"]);
    return { primary: p, acted: p ? [p] : [], all: p ? [p] : [] };
  }
  const main = first(["uuid", "call_uuid", "callUuid", "uniqueId"]);
  const leg = first(["b_leg_uuid", "bLegUuid"]);
  const acted = Array.from(new Set([main, leg].filter(Boolean)));
  const sip = data.rescue ? first(["sipCallId", "sip_call_id"]) : "";
  return { primary: main || leg, acted, all: Array.from(new Set(acted.concat(sip ? [sip] : []))) };
}
const rowIds = (row) => [row.call_uuid, row.b_leg_uuid, row.sip_call_id].map(lower).filter(Boolean);
const rowParties = (row) => [row.agent_extension, row.caller_number, row.called_number, row.forward_value].map(cleanExt).filter(Boolean);
function rowTenant(row) {
  const d = lower(row.domain);
  if (d) return { kind: "domain", value: d };
  const c = trim(row.company_uuid);
  if (UUID.test(c)) return { kind: "company", value: c.toLowerCase() };
  return null;
}
function rowInReach(row, reach) {
  if (!reach) return false;
  if (reach.level === "company") return true;
  const exts = new Set(reach.extensions || []);
  if (rowParties(row).some((e) => exts.has(e))) return true;
  if (reach.level === "group" && ["GROUP", "DEPARTMENT"].includes(trim(row.forward_type).toUpperCase()) && (reach.group_uuids || []).includes(trim(row.forward_value))) return true;
  if (reach.level === "location") {
    const dids = new Set(reach.dids || []);
    const nums = [row.did_number, row.called_number].concat(lower(row.direction) === "outbound" ? [row.caller_number] : []).map(digits).filter((d) => d.length >= 5);
    if (nums.some((n) => dids.has(n))) return true;
  }
  return false;
}
const extInReach = (ext, reach) => !!reach && (reach.level === "company" || (reach.extensions || []).includes(ext));

/**
 * The decision, pure (no database): exported so the kit's tests and smoke prove it alone.
 * facts = { event, data, person, rows, liveError }
 *   person = { ok, error?, uuid, company_uuid, domain, extension, status, systemRole, tree, plan, reach }
 *   rows   = live_calls rows found for the ids (null when not looked up)
 */
function decide(facts) {
  const { event, data } = facts;
  const person = facts.person || { ok: false, error: "no person" };
  const rescue = event === "call-hangup" && !!data.rescue;
  const action = event === "call-monitor" ? monitorAction(data) : "hangup";
  const ids = requestIds(event, data);
  const agentExt = event === "call-monitor" ? cleanExt(data.agent_extension || data.target_extension) : "";
  const base = { event, action: rescue ? "rescue" : action, target_uuid: ids.primary };
  const no = (status, reason, error) => Object.assign({ allow: false, status, reason, error }, base);
  const yes = (reason) => Object.assign({ allow: true, status: 200, reason }, base);

  if (event === "call-hangup" && rescue && rescueMode() === "legacy") return yes("rescue_legacy");
  if (!action) return no(422, "bad_mode", "Choose listen, whisper, barge or intercept.");
  if (ids.all.some((id) => !CALL_ID.test(id))) return no(422, "bad_id", "That call id is not valid.");
  if (event === "call-monitor" && trim(data.agent_extension || data.target_extension) && !agentExt) return no(422, "bad_agent", "That agent extension is not valid.");
  if (!ids.all.length && !(event === "call-monitor" && agentExt)) return no(422, "no_call", "No call was named.");
  if (!person.ok) {
    return person.signedOut ? no(401, "signed_out", "Your session could not be verified. Sign in again.")
      : person.inactive ? no(403, "inactive", "Your account is not active, so call controls are not available.")
        : no(503, "person_unreadable", "Call controls are unavailable for a moment. Try again.");
  }

  /* the call */
  let row = null;
  if (ids.all.length) {
    if (facts.liveError) {
      return no(503, "board_unreadable", "Call controls are unavailable for a moment. Try again.");
    }
    const rows = facts.rows || [];
    if (rows.length > 1) return no(403, "ambiguous", "Those ids name more than one call, so nothing was done.");
    row = rows[0] || null;
    if (row) {
      const mine = rowIds(row);
      if (!ids.acted.every((id) => mine.includes(id.toLowerCase()))) return no(403, "ids_mismatch", "Those ids do not belong to one call, so nothing was done.");
      const t = rowTenant(row);
      const sameTenant = t && (t.kind === "domain" ? t.value === lower(person.domain) : t.value === lower(person.company_uuid));
      if (!t) row = null; // a row that names no tenant proves nothing
      else if (!sameTenant) return no(403, "other_company", "That call is not in your company.");
    }
  }
  const own = !!row && !!person.extension && rowParties(row).includes(person.extension);

  if (event === "call-hangup" && !rescue && own) return yes("own_call");
  if (event === "call-monitor" && (own || (agentExt && agentExt === person.extension))) return no(403, "own_call", "You cannot monitor your own call.");

  /* permission: the company plan and the person's tree */
  const permAction = rescue ? "intercept" : action;
  const plan = readPermission(person.plan, `monitoring_features.action.${permAction}`) === true;
  const what = permAction === "hangup" ? "end other people's calls" : `${VERB[permAction]} calls`;
  if (!plan) return no(403, "plan", `Your company's plan does not include the right to ${what}.`);
  const tree = person.tree;
  const view = rescue || readPermission(tree, "monitoring.action.view") === true;
  const may = readPermission(tree, `monitoring_features.action.${permAction}`) === true;
  if (!view || !may) return no(403, "role", rescue ? "Your role does not allow you to end other people's calls." : `Your role does not allow you to ${what}.`);

  /* where the call is */
  if (!row) {
    if (event === "call-hangup") return no(404, "not_on_board", "That call is not on your company's live board, so it was not ended.");
    if (person.reach && person.reach.level === "company") return yes("company_reach_switch_proves_tenant");
    if (agentExt && extInReach(agentExt, person.reach)) return yes("named_agent_in_reach");
    return no(404, "not_on_board", "That call is not on your company's live board, so it was not opened.");
  }
  if (rescue) return yes("rescue_permitted");
  if (!rowInReach(row, person.reach)) return no(403, "out_of_reach", "That call is not one you look after.");
  if (agentExt && !extInReach(agentExt, person.reach)) return no(403, "out_of_reach", "That agent is not one you look after.");
  return yes(person.reach && person.reach.level === "company" ? "company_reach" : "in_reach");
}

/* ── data access (read-only) ──────────────────────────────────────────────────────── */
let sqlPool = null;
let sqlPoolError = null;
function pool() {
  if (sqlPool) return sqlPool;
  const fs = require("fs");
  const dotenv = require("dotenv");
  const file = env("MCM_CALL_GUARD_SQL_ENV", "/var/www/prod/default-api/.env");
  const cfg = dotenv.parse(fs.readFileSync(file));
  const mysql = require(env("MCM_CALL_GUARD_MYSQL2", "/var/www/prod/default-api/node_modules/mysql2/promise"));
  if (!cfg.DB_NAME || !DBNAME.test(cfg.DB_NAME)) throw new Error("no main database name in " + file);
  sqlPool = mysql.createPool({
    host: cfg.DB_HOST || "127.0.0.1", port: Number(cfg.DB_PORT) || 3306, user: cfg.DB_USER, password: cfg.DB_PASSWORD, database: cfg.DB_NAME,
    connectionLimit: 3, maxIdle: 2, idleTimeout: 60000, enableKeepAlive: true, connectTimeout: 2000, supportBigNumbers: true, dateStrings: true,
  });
  sqlPool.pool.on("connection", (conn) => { conn.query("SET SESSION TRANSACTION READ ONLY", () => undefined); });
  sqlPool.mainDb = cfg.DB_NAME;
  return sqlPool;
}
async function q(sql, params) { const [rows] = await pool().query({ sql, timeout: 2500 }, params || []); return rows || []; }

let mongoClient = null;
let mongoConnecting = null;
async function liveCollection() {
  if (!mongoClient) {
    if (!mongoConnecting) {
      const { MongoClient } = require("mongodb");
      const url = env("MCM_CALL_GUARD_LIVE_MONGO_URL", process.env.DB_CONNECTION_STR);
      if (!url) throw new Error("no Mongo connection string");
      mongoConnecting = MongoClient.connect(url, { serverSelectionTimeoutMS: 2000, maxPoolSize: 3 }).then((c) => { mongoClient = c; return c; }).finally(() => { mongoConnecting = null; });
    }
    await mongoConnecting;
  }
  return mongoClient.db(env("MCM_CALL_GUARD_LIVE_DB", process.env.DB_NAME)).collection(env("MCM_CALL_GUARD_LIVE_COLLECTION", "live_calls"));
}
async function findLiveRows(ids) {
  const list = Array.from(new Set(ids.flatMap((id) => [id, id.toLowerCase()])));
  const col = await liveCollection();
  return col.find({ $or: [{ call_uuid: { $in: list } }, { b_leg_uuid: { $in: list } }, { sip_call_id: { $in: list } }] },
    { projection: { _id: 1, call_uuid: 1, b_leg_uuid: 1, sip_call_id: 1, domain: 1, company_uuid: 1, agent_extension: 1, caller_number: 1, called_number: 1, forward_type: 1, forward_value: 1, did_number: 1, direction: 1, status: 1 }, limit: 3, maxTimeMS: 1500 }).toArray();
}

/* caches */
const cache = new Map();
async function cached(key, ms, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 5000) for (const k of Array.from(cache.keys()).slice(0, 1000)) cache.delete(k);
  return value;
}
const systemRoles = () => cached("roles:predefined", 60000, async () => {
  const rows = await q("SELECT uuid, name FROM roles WHERE company_uuid = 'PREDEFINED'");
  const byUuid = new Map(); const byKey = new Map();
  for (const r of rows) { const key = normaliseSystemRole(r.name); if (!key) continue; byUuid.set(str(r.uuid), key); if (!byKey.has(key)) byKey.set(key, str(r.uuid)); }
  return { byUuid, byKey };
});
async function systemRoleFromRoleUuid(id) {
  id = trim(id); if (!id) return null;
  const { byUuid } = await systemRoles();
  if (byUuid.has(id)) return byUuid.get(id);
  const rows = await q("SELECT name, company_uuid FROM roles WHERE uuid = ? LIMIT 1", [id]);
  return rows[0] && str(rows[0].company_uuid) === "PREDEFINED" ? normaliseSystemRole(rows[0].name) : null;
}
async function customRole(id, company) {
  id = trim(id); if (!id) return null;
  const rows = await q("SELECT uuid, name, role_uuid, permission FROM custom_roles WHERE uuid = ? AND company_uuid = ? LIMIT 1", [id, company]);
  if (!rows[0]) return null;
  return { uuid: str(rows[0].uuid), parentRoleUuid: str(rows[0].role_uuid), systemRole: await systemRoleFromRoleUuid(rows[0].role_uuid), permission: rows[0].permission };
}
/** default-api RoleResolverService.resolveIdentity, the same order. */
async function resolveIdentity(u, company) {
  const id = { systemRole: null, roleUuid: u.role_uuid || null, customRoleUuid: u.custom_role_uuid || null, custom: null };
  let untrusted = false;
  if (u.custom_role_uuid) {
    const c = await customRole(u.custom_role_uuid, company);
    if (c && c.systemRole) return Object.assign(id, { systemRole: c.systemRole, custom: c });
    untrusted = true;
  }
  if (u.role_uuid) { const k = await systemRoleFromRoleUuid(u.role_uuid); if (k) return Object.assign(id, { systemRole: k }); }
  if (untrusted) return id;
  const text = trim(u.role);
  if (UUID.test(text)) {
    const k = await systemRoleFromRoleUuid(text);
    if (k) return Object.assign(id, { systemRole: k, roleUuid: text });
    const c = await customRole(text, company);
    if (c && c.systemRole) return Object.assign(id, { systemRole: c.systemRole, roleUuid: c.parentRoleUuid, customRoleUuid: c.uuid, custom: c });
  }
  id.systemRole = normaliseSystemRole(u.role);
  return id;
}
async function roleTree(u, company, identity) {
  const { byKey } = await systemRoles();
  const roleUuid = (identity.systemRole && byKey.get(identity.systemRole)) || identity.roleUuid || null;
  const candidates = [];
  if (identity.custom) candidates.push({ source: "custom_role", tree: identity.custom.permission });
  if (roleUuid) {
    if (trim(company.plan_uuid)) {
      const pf = await cached(`rf:${company.plan_uuid}:${roleUuid}`, CACHE_MS(), async () => (await q("SELECT permission FROM role_features WHERE plan_uuid = ? AND role_uuid = ? LIMIT 1", [company.plan_uuid, roleUuid]))[0]);
      candidates.push({ source: "plan_role_feature", tree: pf ? pf.permission : null });
    }
    const rr = await cached(`rr:${roleUuid}`, CACHE_MS(), async () => (await q("SELECT permission FROM roles WHERE uuid = ? LIMIT 1", [roleUuid]))[0]);
    candidates.push({ source: "system_role", tree: rr ? rr.permission : null });
  }
  candidates.push({ source: "user", tree: u.permission });
  if (roleUuid) {
    const dp = await cached(`dp:${roleUuid}`, CACHE_MS(), async () => {
      const plan = (await q("SELECT uuid FROM plans WHERE is_default = 1 AND status = 'A' ORDER BY created_at DESC LIMIT 1"))[0];
      return plan ? (await q("SELECT permission FROM role_features WHERE plan_uuid = ? AND role_uuid = ? LIMIT 1", [plan.uuid, roleUuid]))[0] : null;
    });
    candidates.push({ source: "default_plan", tree: dp ? dp.permission : null });
  }
  return selectTree(candidates);
}
async function loadReach(u, company, role) {
  const ownExt = cleanExt(u.extension);
  const own = (note) => ({ level: "own", extensions: ownExt ? [ownExt] : [], note });
  if (role === "ADMIN") return { level: "company" };
  const stored = scopeFromSettings(u.settings);
  const managed = []; const member = []; let groupRows = [];
  const db = trim(company.db_name);
  if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
    if (!DBNAME.test(db)) return own("no company database");
    groupRows = await q(`SELECT uuid, manager, members FROM \`${db}\`.ring_groups`);
    for (const g of groupRows) {
      const id = str(g.uuid); if (!UUID.test(id)) continue;
      const m = asObject(g.manager); if (m && str(m.user_uuid) === str(u.uuid)) managed.push(id);
      if (asArray(g.members).some((x) => str(x && (x.user_uuid !== undefined && x.user_uuid !== null ? x.user_uuid : x.uuid)) === str(u.uuid))) member.push(id);
    }
  }
  const reach = computeReach({ role, stored, site_uuid: u.site_uuid, managed_group_uuids: managed, member_group_uuids: member });
  if (reach.level === "own") return own();
  if (reach.level === "company") return { level: "company" };
  if (reach.level === "location") {
    const people = await q("SELECT uuid, extension FROM users WHERE company_uuid = ? AND site_uuid IN (?) AND deleted_at IS NULL", [u.company_uuid, reach.site_uuids]);
    const nums = await q("SELECT did_number FROM did_numbers WHERE company_uuid = ? AND site_uuid IN (?)", [u.company_uuid, reach.site_uuids]);
    if (people.length > MAX_SCOPE_PEOPLE) return own("too many people in scope");
    return { level: "location", site_uuids: reach.site_uuids, extensions: Array.from(new Set([ownExt].concat(people.map((p) => cleanExt(p.extension))).filter(Boolean))), dids: Array.from(new Set(nums.map((n) => digits(n.did_number)).filter((d) => d.length >= 5))) };
  }
  const wanted = new Set(reach.group_uuids);
  const rows = groupRows.length ? groupRows.filter((g) => wanted.has(str(g.uuid))) : DBNAME.test(db) ? await q(`SELECT uuid, members FROM \`${db}\`.ring_groups WHERE uuid IN (?)`, [reach.group_uuids]) : [];
  const uuids = new Set(); const exts = new Set();
  for (const g of rows) for (const m of asArray(g.members)) {
    const id = trim(m && m.user_uuid);
    if (UUID.test(id)) uuids.add(id); else { const e = cleanExt(m && m.value); if (e) exts.add(e); }
  }
  if (uuids.size) (await q("SELECT extension FROM users WHERE company_uuid = ? AND uuid IN (?)", [u.company_uuid, Array.from(uuids)])).forEach((p) => { const e = cleanExt(p.extension); if (e) exts.add(e); });
  if (ownExt) exts.add(ownExt);
  if (exts.size > MAX_SCOPE_PEOPLE) return own("too many people in scope");
  return { level: "group", group_uuids: reach.group_uuids, extensions: Array.from(exts) };
}
/** Who is asking, now: { ok, uuid, company_uuid, domain, extension, systemRole, tree, plan, reach }. */
async function loadPerson(socketUser) {
  const su = socketUser || {};
  const uuid = trim(su.uuid || su.user_uuid || su.userUuid);
  const company = trim(su.company_uuid || su.companyUuid);
  if (!UUID.test(uuid) || !UUID.test(company) || ["transcribe", "aiBot", "guest"].includes(su.type)) return { ok: false, signedOut: true };
  return cached(`person:${uuid}:${company}`, CACHE_MS(), async () => {
    const u = (await q("SELECT uuid, company_uuid, role, role_uuid, custom_role_uuid, extension, site_uuid, settings, status, permission FROM users WHERE uuid = ? AND company_uuid = ? AND deleted_at IS NULL LIMIT 1", [uuid, company]))[0];
    if (!u) return { ok: false, signedOut: true };
    if (str(u.status) !== "ACTIVE") return { ok: false, inactive: true };
    const c = (await q("SELECT uuid, db_name, plan_uuid, plan_status, plan_features FROM companies WHERE uuid = ? LIMIT 1", [company]))[0];
    if (!c || str(c.plan_status) !== "ACTIVE") return { ok: false, inactive: true };
    const identity = await resolveIdentity(u, company);
    const role = identity.systemRole || "AGENT";
    const plan = unwrap(c.plan_features);
    const chosen = role === "ADMIN" ? { source: "company_plan", tree: plan } : await roleTree(u, c, identity);
    let reach;
    try { reach = await loadReach(u, c, role); } catch (e) { reach = { level: "own", extensions: cleanExt(u.extension) ? [cleanExt(u.extension)] : [], note: "scope unreadable: " + ((e && e.message) || e) }; }
    const domain = lower(su.domain) || (str(c.db_name).replace(/^mcm_/, "") + ".mycountrymobile.com").toLowerCase();
    return { ok: true, uuid, company_uuid: company, domain, extension: cleanExt(u.extension), systemRole: role, treeSource: chosen.source, tree: chosen.tree, plan, reach };
  });
}

const withTimeout = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("timed out after " + ms + " ms")), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

function logDecision(d, person, socketUser, ms, extra) {
  try {
    const su = socketUser || {};
    console.log(JSON.stringify(Object.assign({
      kind: "call-control-guard", marker: MARK, mode: mode(), decision: d.allow ? (d.wouldRefuse ? "would-refuse" : "allow") : "refuse",
      event: d.event, action: d.action, status: d.status, reason: d.reason,
      actor_uuid: trim(su.uuid || su.user_uuid || su.userUuid), actor_extension: trim(su.extension), domain: lower(su.domain), company_uuid: trim(su.company_uuid),
      role: person && person.ok ? person.systemRole : null, reach: person && person.ok && person.reach ? person.reach.level : null,
      target_uuid: d.target_uuid || "", ms, at: new Date().toISOString(),
    }, extra || {})));
  } catch (_e) { /* logging never stops a call */ }
}

/**
 * The gate. Never throws; resolves { allow, status, reason, error, event, action, target_uuid }.
 * `data` is the payload as the handler will forward it; a non-rescue hang-up loses any
 * fsServer / server the browser named (the website never sends them).
 */
async function gate(event, socket, data) {
  const t0 = Date.now();
  const su = (socket && socket.user) || {};
  const payload = data && typeof data === "object" ? data : {};
  let person = null; let d;
  try {
    d = await withTimeout((async () => {
      if (event === "call-hangup" && payload.rescue && rescueMode() === "legacy") return decide({ event, data: payload, person: { ok: true } });
      const ids = requestIds(event, payload).all.filter((id) => CALL_ID.test(id));
      const [p, live] = await Promise.all([
        loadPerson(su).catch((e) => ({ ok: false, error: (e && e.message) || String(e) })),
        ids.length ? findLiveRows(ids).then((rows) => ({ rows }), (e) => ({ error: (e && e.message) || String(e) })) : Promise.resolve({ rows: [] }),
      ]);
      person = p;
      const facts = { event, data: payload, person: p, rows: live.rows || null, liveError: live.error || null };
      let out = decide(facts);
      /* the person's own call stays endable when only the person could not be read */
      if (!out.allow && out.reason === "person_unreadable" && event === "call-hangup" && !payload.rescue && live.rows && live.rows.length === 1) {
        const r = live.rows[0]; const t = rowTenant(r); const ext = cleanExt(su.extension);
        if (t && ext && (t.kind === "domain" ? t.value === lower(su.domain) : t.value === lower(su.company_uuid)) && rowParties(r).includes(ext)
          && requestIds(event, payload).acted.every((id) => rowIds(r).includes(id.toLowerCase()))) out = Object.assign({}, out, { allow: true, status: 200, reason: "own_call_person_unreadable" });
      }
      if (person && !person.ok && person.error) out.detail = person.error;
      if (live.error) out.detail = (out.detail ? out.detail + "; " : "") + "live board: " + live.error;
      return out;
    })(), TIMEOUT_MS());
  } catch (e) {
    d = { allow: false, status: 503, reason: "timeout", error: "Call controls are unavailable for a moment. Try again.", event, action: event === "call-monitor" ? monitorAction(payload) : "hangup", target_uuid: requestIds(event, payload).primary, detail: (e && e.message) || String(e) };
  }
  if (!d.allow && mode() === "report") d = Object.assign({}, d, { allow: true, wouldRefuse: true });
  if (d.allow && event === "call-hangup" && !payload.rescue) { delete payload.fsServer; delete payload.server; }
  logDecision(d, person, su, Date.now() - t0, d.detail ? { detail: String(d.detail).slice(0, 200) } : null);
  return d;
}

/** Tell the requesting browser, in the shape the website already reads. */
function refuse(socket, event, d, callback) {
  const body = { status: d.status || 403, ok: false, event, error: d.error || "You can't do that on this call.", target_uuid: d.target_uuid || "", reason: d.reason || "", marker: MARK };
  try {
    if (typeof callback === "function") { callback(body); return; }
    if (socket && typeof socket.emit === "function") {
      socket.emit("call-control-refused", body);
      if (event === "call-hangup") socket.emit("call-hangup-refused", body);
    }
  } catch (_e) { /* a gone socket cannot be told */ }
}

/** For the kit's load check: the dependencies answer (read-only). */
async function selfTest() {
  const out = {};
  out.roles = (await systemRoles()).byKey.size;
  out.mainDb = pool().mainDb;
  const ro = await q("SELECT @@session.transaction_read_only AS ro");
  out.readOnly = Number(ro[0] && ro[0].ro) === 1;
  out.liveRowsForFakeId = (await findLiveRows(["00000000-0000-4000-8000-00000000c0de"])).length;
  return out;
}
async function close() {
  try { if (sqlPool) await sqlPool.end(); } catch (_e) { /* */ }
  try { if (mongoClient) await mongoClient.close(); } catch (_e) { /* */ }
  sqlPool = null; mongoClient = null; cache.clear();
}

if (!process.env.MCM_CALL_GUARD_NO_ANNOUNCE) {
  console.log(`[${MARK}] loaded: mode=${mode()} rescue=${rescueMode()} - call-hangup and call-monitor are asked on the server before the call manager`);
}

module.exports = { MARK, gate, refuse, decide, computeReach, rowInReach, monitorAction, requestIds, unwrap, readPermission, loadPerson, findLiveRows, selfTest, close, _cache: cache };
