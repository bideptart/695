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
var company_stats_exports = {};
__export(company_stats_exports, {
  attention: () => attention,
  countryMix: () => countryMix,
  monthlyCommitted: () => monthlyCommitted,
  planMix: () => planMix,
  revenueByPlan: () => revenueByPlan,
  totalLicences: () => totalLicences,
  upcomingRenewals: () => upcomingRenewals
});
module.exports = __toCommonJS(company_stats_exports);
const text = (value) => String(value ?? "").trim();
const num = (value) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const attention = (rows, now = /* @__PURE__ */ new Date()) => {
  const horizon = new Date(now.getTime() + 30 * 24 * 3600 * 1e3);
  const result = {
    active: 0,
    expired: 0,
    trial: 0,
    paymentIssues: 0,
    expiringSoon: 0,
    total: (rows || []).length
  };
  (rows || []).forEach((row) => {
    const status = text(row?.plan_status).toUpperCase();
    if (status === "ACTIVE") result.active += 1;
    if (status === "EXPIRED") result.expired += 1;
    if (text(row?.is_trial).toUpperCase() === "Y") result.trial += 1;
    if (text(row?.payment_status) === "0") result.paymentIssues += 1;
    const expiry = row?.plan_expiration_date ? new Date(row.plan_expiration_date) : null;
    if (expiry && !Number.isNaN(expiry.getTime()) && expiry >= now && expiry <= horizon) {
      result.expiringSoon += 1;
    }
  });
  return result;
};
const tally = (pairs, limit = 8) => {
  const totals = /* @__PURE__ */ new Map();
  pairs.forEach(({ key, amount }) => {
    totals.set(key, (totals.get(key) ?? 0) + amount);
  });
  const sorted = [...totals.entries()].map(([name, value]) => ({ name, value })).filter((slice) => slice.value > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  if (sorted.length <= limit) {
    return sorted.map((slice, index) => ({ ...slice, tone: index + 1 }));
  }
  const head = sorted.slice(0, limit - 1);
  const tail = sorted.slice(limit - 1).reduce((sum, slice) => sum + slice.value, 0);
  return [...head, { name: "Other", value: tail }].map((slice, index) => ({
    ...slice,
    tone: index + 1
  }));
};
const planMix = (rows) => tally(
  (rows || []).map((row) => ({
    key: text(row?.plan?.plan_name) || "No plan",
    amount: 1
  }))
);
const countryMix = (rows) => tally(
  (rows || []).map((row) => ({
    key: text(row?.country).toUpperCase() || "Unknown",
    amount: 1
  }))
);
const monthlyCommitted = (breakdown) => (breakdown || []).reduce(
  (sum, row) => sum + num(row?.company_count) * num(row?.plan?.cost),
  0
);
const revenueByPlan = (breakdown) => tally(
  (breakdown || []).map((row) => ({
    key: text(row?.plan?.plan_name) || "No plan",
    amount: num(row?.company_count) * num(row?.plan?.cost)
  }))
);
const totalLicences = (rows) => (rows || []).reduce((sum, row) => sum + num(row?.licenses), 0);
const upcomingRenewals = (rows, withinDays = 30, now = /* @__PURE__ */ new Date()) => (rows || []).map((row) => {
  const expiry = row?.plan_expiration_date ? new Date(row.plan_expiration_date) : null;
  if (!expiry || Number.isNaN(expiry.getTime())) return null;
  const daysLeft = Math.ceil((expiry.getTime() - now.getTime()) / (24 * 3600 * 1e3));
  if (daysLeft < 0 || daysLeft > withinDays) return null;
  return {
    name: text(row?.name) || "Unnamed company",
    uuid: text(row?.uuid),
    date: expiry.toISOString().slice(0, 10),
    daysLeft,
    plan: text(row?.plan?.plan_name) || "No plan"
  };
}).filter((row) => row !== null).sort((a, b) => a.daysLeft - b.daysLeft);
