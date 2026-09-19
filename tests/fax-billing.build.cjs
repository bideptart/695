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

// src/lib/fax-billing.ts
var fax_billing_exports = {};
__export(fax_billing_exports, {
  ALLOWANCE_WARN_AT: () => ALLOWANCE_WARN_AT,
  allowanceState: () => allowanceState,
  isBillable: () => isBillable,
  meteringAxisFor: () => meteringAxisFor,
  quoteFaxAddOn: () => quoteFaxAddOn,
  usageCharge: () => usageCharge
});
module.exports = __toCommonJS(fax_billing_exports);

// src/lib/fax-pricing.ts
var proratedFaxCost = (monthly, planDays, remainingDays) => {
  if (monthly === null || !Number.isFinite(planDays) || planDays <= 0) return null;
  if (!Number.isFinite(remainingDays) || remainingDays < 0) return null;
  const amount = monthly / planDays * remainingDays;
  const prorated = Math.round(amount * 100) / 100;
  return prorated > 0 && prorated < 0.51 ? 0.51 : prorated;
};

// src/lib/fax-billing.ts
var meteringAxisFor = (numberType) => String(numberType || "").trim().toLowerCase() === "local" ? "page" : "minute";
var ALLOWANCE_WARN_AT = 0.8;
var allowanceState = (used, includedPages) => {
  const spent = Math.max(0, Number(used) || 0);
  const included = Math.max(0, Number(includedPages) || 0);
  const remaining = Math.max(0, included - spent);
  const exceededBy = Math.max(0, spent - included);
  return {
    used: spent,
    included,
    remaining,
    fraction: included > 0 ? spent / included : null,
    shouldWarn: included > 0 && spent / included >= ALLOWANCE_WARN_AT,
    exceededBy
  };
};
var round2 = (value) => Math.round(value * 100) / 100;
var usageCharge = ({
  axis,
  pages = 0,
  minutes = 0,
  allowance,
  ratePerMinute
}) => {
  if (axis === "page") {
    if (!allowance) return null;
    const { exceededBy } = allowanceState(pages, allowance.includedPages);
    if (exceededBy === 0) return 0;
    if (allowance.overagePerPage === null || !Number.isFinite(allowance.overagePerPage)) {
      return null;
    }
    return round2(exceededBy * allowance.overagePerPage);
  }
  if (ratePerMinute === null || ratePerMinute === void 0 || !Number.isFinite(ratePerMinute)) {
    return null;
  }
  return round2(Math.max(0, Number(minutes) || 0) * ratePerMinute);
};
var quoteFaxAddOn = ({
  monthlyPrice,
  setupFee = 0,
  planDays,
  remainingDays
}) => {
  const prorated = proratedFaxCost(monthlyPrice, planDays, remainingDays);
  const fee = Math.max(0, Number(setupFee) || 0);
  return {
    monthlyPrice: monthlyPrice === null ? null : round2(monthlyPrice),
    dueToday: prorated === null ? null : round2(prorated + fee),
    setupFee: fee
  };
};
var isBillable = (state) => state === "active";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ALLOWANCE_WARN_AT,
  allowanceState,
  isBillable,
  meteringAxisFor,
  quoteFaxAddOn,
  usageCharge
});
