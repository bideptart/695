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

// src/lib/campaign-dial-tiers.ts
var campaign_dial_tiers_exports = {};
__export(campaign_dial_tiers_exports, {
  dialModeAccess: () => dialModeAccess,
  planLineOf: () => planLineOf
});
module.exports = __toCommonJS(campaign_dial_tiers_exports);
var FLAG_FOR_MODE = {
  PROGRESSIVE: "PROGRESSIVE_DIALER",
  PREDICTIVE: "PREDICTIVE_DIALER"
};
var TIER_FLAGS = ["POWER_DIALER", "PROGRESSIVE_DIALER", "PREDICTIVE_DIALER"];
var NEEDS = {
  PROGRESSIVE: "On Sell Advanced and Premium",
  PREDICTIVE: "On Sell Premium"
};
var asObj = (v) => v && typeof v === "object" ? v : {};
var dialModeAccess = (input) => {
  const access = asObj(asObj(input.campaignFeature).access);
  const tiered = String(input.planLine || "").toUpperCase() === "SELL" && TIER_FLAGS.some((f) => access[f] === true);
  const allowed = (mode) => {
    const flag = FLAG_FOR_MODE[String(mode || "").toUpperCase()];
    return !tiered || !flag || access[flag] === true;
  };
  return {
    tiered,
    allowed,
    lockedReason: (mode) => allowed(mode) ? null : NEEDS[String(mode).toUpperCase()] || null
  };
};
var planLineOf = (plans, planUuid) => {
  if (!planUuid || !Array.isArray(plans)) return null;
  const hit = plans.find((p) => asObj(p).uuid === planUuid);
  return hit ? String(asObj(hit).product_line || "") || null : null;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  dialModeAccess,
  planLineOf
});
