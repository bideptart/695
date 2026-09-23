var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/lib/integration-health.ts
var integration_health_exports = {};
__export(integration_health_exports, {
  EXPIRY_WARNING_DAYS: () => EXPIRY_WARNING_DAYS,
  findIntegrationRow: () => findIntegrationRow,
  integrationHealth: () => integrationHealth,
  integrationsNeedingAttention: () => integrationsNeedingAttention,
  titleCase: () => titleCase
});
module.exports = __toCommonJS(integration_health_exports);
var EXPIRY_WARNING_DAYS = 7;
var MS_PER_DAY = 24 * 60 * 60 * 1e3;
var asDate = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};
var asBool = (value) => value === true;
var plainDate = (date) => `${date.getUTCDate()} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][date.getUTCMonth()]} ${date.getUTCFullYear()}`;
var findIntegrationRow = (rows, crmId) => {
  const needle = String(crmId ?? "").toLowerCase();
  if (!needle) return null;
  const found = (rows ?? []).find((row) => {
    const type = String(row?.type ?? "").toLowerCase();
    return type.length > 0 && needle.includes(type);
  });
  return found ?? null;
};
var integrationHealth = (row, now = /* @__PURE__ */ new Date()) => {
  const type = String(row?.type ?? "").toUpperCase();
  const connected = asBool(row?.is_connected);
  const expiresAt = asDate(row?.expires_at);
  const lastSyncedAt = asDate(row?.last_synced_at);
  const base = { type, connected, expiresAt, lastSyncedAt };
  if (!row || !connected && !asBool(row?.is_integrated)) {
    return {
      ...base,
      state: "not-connected",
      daysUntilExpiry: null,
      needsReconnect: false,
      label: "Not connected",
      detail: ""
    };
  }
  const serverSaysExpired = row?.token_expired === true;
  if (!expiresAt && !serverSaysExpired) {
    return {
      ...base,
      state: "unknown",
      daysUntilExpiry: null,
      needsReconnect: false,
      label: "Connected",
      detail: "This server does not report when the link expires, so we cannot say whether it still works."
    };
  }
  const daysUntilExpiry = expiresAt ? Math.floor((expiresAt.getTime() - now.getTime()) / MS_PER_DAY) : null;
  const expired = serverSaysExpired || expiresAt !== null && expiresAt.getTime() <= now.getTime();
  if (expired) {
    return {
      ...base,
      state: "expired",
      daysUntilExpiry,
      needsReconnect: true,
      label: "Reconnect needed",
      detail: expiresAt ? `The link to ${titleCase(type)} expired on ${plainDate(expiresAt)}. Nothing is syncing until someone connects it again.` : `The link to ${titleCase(type)} has expired. Nothing is syncing until someone connects it again.`
    };
  }
  if (daysUntilExpiry !== null && daysUntilExpiry <= EXPIRY_WARNING_DAYS) {
    return {
      ...base,
      state: "expiring",
      daysUntilExpiry,
      needsReconnect: false,
      label: "Expires soon",
      detail: daysUntilExpiry <= 0 ? `The link to ${titleCase(type)} expires today.` : `The link to ${titleCase(type)} expires in ${daysUntilExpiry} ${daysUntilExpiry === 1 ? "day" : "days"}.`
    };
  }
  return {
    ...base,
    state: "healthy",
    daysUntilExpiry,
    needsReconnect: false,
    label: "Connected",
    detail: ""
  };
};
var titleCase = (value) => String(value ?? "").toLowerCase().split(/[\s_]+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
var integrationsNeedingAttention = (rows, now = /* @__PURE__ */ new Date()) => {
  const order = {
    expired: 0,
    expiring: 1,
    unknown: 2,
    healthy: 3,
    "not-connected": 4
  };
  return (rows ?? []).map((row) => integrationHealth(row, now)).filter((health) => health.state === "expired" || health.state === "expiring").sort((a, b) => order[a.state] - order[b.state] || a.type.localeCompare(b.type));
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EXPIRY_WARNING_DAYS,
  findIntegrationRow,
  integrationHealth,
  integrationsNeedingAttention,
  titleCase
});
