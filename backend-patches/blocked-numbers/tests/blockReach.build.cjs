"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../../mycountrymobile-web/backend-patches/blocked-numbers/tests/stubs/DIDNumber.cjs
var require_DIDNumber = __commonJS({
  "../../../mycountrymobile-web/backend-patches/blocked-numbers/tests/stubs/DIDNumber.cjs"(exports2, module2) {
    module2.exports = { default: {}, __esModule: true };
  }
});

// ../../../mycountrymobile-web/backend-patches/blocked-numbers/tests/stubs/User.cjs
var require_User = __commonJS({
  "../../../mycountrymobile-web/backend-patches/blocked-numbers/tests/stubs/User.cjs"(exports2, module2) {
    module2.exports = { default: {}, __esModule: true };
  }
});

// ../../../mycountrymobile-web/backend-patches/blocked-numbers/tests/stubs/TenantApiService.cjs
var require_TenantApiService = __commonJS({
  "../../../mycountrymobile-web/backend-patches/blocked-numbers/tests/stubs/TenantApiService.cjs"(exports2, module2) {
    module2.exports = { TenantApiService: {}, __esModule: true };
  }
});

// src/lib/blockReach.ts
var blockReach_exports = {};
__export(blockReach_exports, {
  blockReachFor: () => blockReachFor,
  computeReach: () => computeReach,
  lineFromDid: () => lineFromDid,
  reachAllows: () => reachAllows
});
module.exports = __toCommonJS(blockReach_exports);
var import_DIDNumber = __toESM(require_DIDNumber());
var import_User = __toESM(require_User());
var import_TenantApiService = __toESM(require_TenantApiService());
var digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
var GROUP_ROUTE_TYPES = /* @__PURE__ */ new Set(["GROUP", "DEPARTMENT", "RING_GROUP", "RINGGROUP", "RING GROUP"]);
var parseJson = (value) => {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value ?? null;
};
var lineFromDid = (row) => {
  const actions = parseJson(row?.forward_call_actions) || {};
  const bh = actions?.call_handling?.business_hours || {};
  return {
    number: String(row?.did_number || ""),
    label: String(row?.label || row?.did_name || bh?.label || "").trim(),
    site_uuid: row?.site_uuid ? String(row.site_uuid) : null,
    user_uuid: row?.user_uuid ? String(row.user_uuid) : null,
    route: String(bh?.type || "").toUpperCase(),
    route_value: String(bh?.value ?? "")
  };
};
var computeReach = (input) => {
  const role = String(input.role || "").toUpperCase();
  const stored = input.stored_scope || null;
  const dids = input.dids || [];
  if (role === "ADMIN") {
    return { role, level: "company", lines: dids, message: "You can block a caller for the whole company, or for any of its numbers." };
  }
  if (role === "MANAGER") {
    if (stored?.level === "company") {
      return { role, level: "company", lines: dids, message: "You can block a caller for the whole company, or for any of its numbers." };
    }
    const sites = stored?.level === "location" && Array.isArray(stored.location_uuids) && stored.location_uuids.length ? stored.location_uuids.map(String) : input.site_uuid ? [String(input.site_uuid)] : [];
    const lines = dids.filter((line) => line.site_uuid && sites.includes(line.site_uuid));
    return { role, level: "lines", lines, message: lines.length ? "You can block a caller for the numbers at your location, or for your own numbers." : "You can block a caller for your own numbers. Your location has no numbers to block on." };
  }
  if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
    const groups = role === "SUB-ADMIN" ? stored?.level === "group" && Array.isArray(stored.group_uuids) && stored.group_uuids.length ? stored.group_uuids.map(String) : input.managed_group_uuids || [] : input.member_group_uuids || [];
    const lines = dids.filter((line) => GROUP_ROUTE_TYPES.has(line.route) && groups.includes(line.route_value));
    const who = role === "SUB-ADMIN" ? "the departments you run" : "your departments";
    return { role, level: "lines", lines, message: lines.length ? `You can block a caller for the lines of ${who}, or for your own numbers.` : `You can block a caller for your own numbers. No number rings ${who} yet.` };
  }
  const own = dids.filter((line) => line.user_uuid && line.user_uuid === input.own_uuid);
  return { role: role || "AGENT", level: "own", lines: own, message: "You can block a caller for your own numbers. Ask an admin to block one for the company." };
};
var blockReachFor = async (auth) => {
  const company_uuid = String(auth?.company_uuid || "");
  const own_uuid = String(auth?.uuid || "");
  const role = String(auth?.role || "").toUpperCase();
  let stored_scope = null;
  let site_uuid = auth?.site_uuid ? String(auth.site_uuid) : null;
  let dids = [];
  let managed = [];
  let members = [];
  try {
    const row = await import_User.default.findOne({ where: { uuid: own_uuid, company_uuid }, attributes: ["site_uuid", "settings"], paranoid: false, raw: true });
    const settings = parseJson(row?.settings);
    stored_scope = settings?.admin_scope && typeof settings.admin_scope === "object" ? settings.admin_scope : null;
    if (row?.site_uuid) site_uuid = String(row.site_uuid);
  } catch (error) {
    console.warn("[BLOCK_REACH] person row unreadable:", error?.message || error);
  }
  try {
    const rows = await import_DIDNumber.default.findAll({ where: { company_uuid, status: "A" }, attributes: ["did_number", "user_uuid", "site_uuid", "forward_call_actions"], raw: true });
    dids = rows.map(lineFromDid).filter((line) => line.number);
  } catch (error) {
    console.warn("[BLOCK_REACH] numbers unreadable:", error?.message || error);
  }
  if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
    try {
      const response = await import_TenantApiService.TenantApiService.callTenantApi(String(auth?.db_name || ""), "department/listing", "POST", { page: 1, limit: 200 }, auth);
      const rows = response?.data?.data?.result?.rows || [];
      for (const group of rows) {
        const uuid = String(group?.uuid || "");
        if (!uuid) continue;
        const manager = parseJson(group?.manager);
        if (String(manager?.user_uuid || "") === own_uuid) managed.push(uuid);
        const list = parseJson(group?.members);
        if (Array.isArray(list) && list.some((m) => String(m?.user_uuid ?? m?.uuid ?? "") === own_uuid)) members.push(uuid);
      }
    } catch (error) {
      console.warn("[BLOCK_REACH] departments unreadable:", error?.message || error);
    }
  }
  return computeReach({ role, own_uuid, stored_scope, site_uuid, managed_group_uuids: managed, member_group_uuids: members, dids });
};
var reachAllows = (reach, line, dids) => {
  if (line === "company") {
    if (reach.level === "company") return { ok: true };
    return { ok: false, message: `Only the account owner can block a caller for the whole company. ${reach.message}` };
  }
  if (line === "shared") {
    const wanted = (Array.isArray(dids) ? dids : []).map(digitsOf).filter(Boolean);
    if (!wanted.length) return { ok: false, message: "Choose at least one line to block this number on." };
    const allowed = new Set(reach.lines.map((l) => digitsOf(l.number)));
    const outside = wanted.filter((d) => !allowed.has(d));
    if (outside.length) return { ok: false, message: `You cannot block for +${outside.join(", +")}. ${reach.message}` };
    return { ok: true };
  }
  return { ok: true };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  blockReachFor,
  computeReach,
  lineFromDid,
  reachAllows
});
