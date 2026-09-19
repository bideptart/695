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

// src/lib/fax-pricing.ts
var fax_pricing_exports = {};
__export(fax_pricing_exports, {
  buildFaxBillingDetails: () => buildFaxBillingDetails,
  proratedFaxCost: () => proratedFaxCost,
  readFaxPackageCost: () => readFaxPackageCost,
  remainingPlanDays: () => remainingPlanDays
});
module.exports = __toCommonJS(fax_pricing_exports);
var parseMaybeJson = (value) => {
  if (!value) return null;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
var toNumberOrNull = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
var readFaxPackageCost = (location, numberTypeValue) => {
  const costs = location?.fax_costs || {};
  const bucket = parseMaybeJson(
    String(numberTypeValue) === "toll_free" ? costs?.toll_free : costs?.local
  );
  return {
    monthly: toNumberOrNull(bucket?.cost),
    setupFee: Math.max(toNumberOrNull(bucket?.setupFee) ?? 0, 0),
    isAvailable: Boolean(bucket?.isAvailable)
  };
};
var proratedFaxCost = (monthly, planDays, remainingDays) => {
  if (monthly === null || !Number.isFinite(planDays) || planDays <= 0) return null;
  if (!Number.isFinite(remainingDays) || remainingDays < 0) return null;
  const amount = monthly / planDays * remainingDays;
  const prorated = Math.round(amount * 100) / 100;
  return prorated > 0 && prorated < 0.51 ? 0.51 : prorated;
};
var remainingPlanDays = (planExpirationDate) => {
  if (!planExpirationDate) return null;
  const end = /* @__PURE__ */ new Date(`${String(planExpirationDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return null;
  const now = /* @__PURE__ */ new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  if (end.getTime() <= start.getTime()) return 0;
  let fullMonths = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  const monthAdjusted = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + fullMonths, start.getUTCDate())
  );
  if (monthAdjusted.getTime() > end.getTime()) {
    fullMonths -= 1;
  }
  const rebased = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + fullMonths, start.getUTCDate())
  );
  const calendarDays = Math.round((end.getTime() - rebased.getTime()) / 864e5);
  const remaining = fullMonths * 30 + calendarDays;
  return remaining > 0 ? remaining : 1;
};
var buildFaxBillingDetails = ({
  location,
  numberTypeValue,
  planDuration,
  planExpirationDate,
  remainingDays
}) => {
  const { monthly, setupFee } = readFaxPackageCost(location, numberTypeValue);
  const planDays = (toNumberOrNull(planDuration) ?? 0) * 30;
  const days = toNumberOrNull(remainingDays) ?? remainingPlanDays(planExpirationDate);
  const prorated = days === null ? null : proratedFaxCost(monthly, planDays, days);
  return {
    original_price: monthly,
    prorated_cost: prorated,
    setup_cost: setupFee,
    remaining_days: days,
    plan_expiration_date: planExpirationDate
  };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildFaxBillingDetails,
  proratedFaxCost,
  readFaxPackageCost,
  remainingPlanDays
});
