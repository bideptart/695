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

// src/utils/honestFigures.ts
var honestFigures_exports = {};
__export(honestFigures_exports, {
  COST_NOT_RECORDED_TOOLTIP: () => COST_NOT_RECORDED_TOOLTIP,
  COST_SOURCE_FIELDS: () => COST_SOURCE_FIELDS,
  DID_COST_PLACEHOLDER_BANNER: () => DID_COST_PLACEHOLDER_BANNER,
  MARGIN_NOT_RECORDED_TOOLTIP: () => MARGIN_NOT_RECORDED_TOOLTIP,
  MONEY_NOT_RECORDED_TOOLTIP: () => MONEY_NOT_RECORDED_TOOLTIP,
  NOT_YET_AVAILABLE: () => NOT_YET_AVAILABLE,
  TOKENS_NOT_RECORDED_TOOLTIP: () => TOKENS_NOT_RECORDED_TOOLTIP,
  chargeFigure: () => chargeFigure,
  costFigure: () => costFigure,
  countFigure: () => countFigure,
  hasCostSource: () => hasCostSource,
  moneyFigure: () => moneyFigure,
  profitFigure: () => profitFigure
});
module.exports = __toCommonJS(honestFigures_exports);
var NOT_YET_AVAILABLE = "Not yet available";
var COST_NOT_RECORDED_TOOLTIP = "Cost recording is not switched on. The platform does not hold buy-side rates or per-call cost, so there is no figure to show - this is not a cost of zero.";
var MARGIN_NOT_RECORDED_TOOLTIP = "Margin needs a cost to subtract from, and cost recording is not switched on yet. This is not a margin of zero.";
var TOKENS_NOT_RECORDED_TOOLTIP = "This agent has no token count against it. Tokens are recorded per session, so an agent that has not run yet shows nothing rather than zero.";
var DID_COST_PLACEHOLDER_BANNER = "The figures on this page are placeholders, not carrier costs. They save, but there is no buy-side rate card behind them and no charge on the platform is worked out from them. Treat them as a note to yourself until cost recording is switched on.";
var finite = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
var COST_SOURCE_FIELDS = [
  "cost_source",
  "cost_micros",
  "usage_cost",
  "usage_cost_id",
  "vendor_cost",
  "carrier_uuid"
];
var hasCostSource = (row) => {
  if (!row || typeof row !== "object") return false;
  return COST_SOURCE_FIELDS.some((field) => {
    const marker = row[field];
    return marker !== null && marker !== void 0 && marker !== "";
  });
};
var asFixed = (value, decimals) => value.toFixed(decimals);
var costFigure = (value, row, decimals = 3) => {
  const parsed = finite(value);
  if (!hasCostSource(row) || parsed === null) {
    return { available: false, text: NOT_YET_AVAILABLE, tooltip: COST_NOT_RECORDED_TOOLTIP };
  }
  return { available: true, text: asFixed(parsed, decimals), tooltip: null };
};
var profitFigure = (value, row, decimals = 3) => {
  const parsed = finite(value);
  if (!hasCostSource(row) || parsed === null) {
    return { available: false, text: NOT_YET_AVAILABLE, tooltip: MARGIN_NOT_RECORDED_TOOLTIP };
  }
  return { available: true, text: asFixed(parsed, decimals), tooltip: null };
};
var chargeFigure = (value, decimals = 3) => {
  const parsed = finite(value);
  if (parsed === null) {
    return {
      available: false,
      text: NOT_YET_AVAILABLE,
      tooltip: "This call has not been rated, so there is no charge against it yet. Rating runs every sixty seconds."
    };
  }
  return { available: true, text: asFixed(parsed, decimals), tooltip: null };
};
var MONEY_NOT_RECORDED_TOOLTIP = "The platform did not send a figure for this. An absent amount is not an amount of zero - nothing has been measured here yet.";
var moneyFigure = (value, symbol = "$", decimals = 2, tooltip = MONEY_NOT_RECORDED_TOOLTIP) => {
  if (typeof value !== "number" && typeof value !== "string") {
    return { available: false, text: NOT_YET_AVAILABLE, tooltip };
  }
  const parsed = finite(value);
  if (parsed === null) {
    return { available: false, text: NOT_YET_AVAILABLE, tooltip };
  }
  return { available: true, text: `${symbol}${parsed.toFixed(decimals)}`, tooltip: null };
};
var countFigure = (value, tooltip = TOKENS_NOT_RECORDED_TOOLTIP) => {
  if (typeof value !== "number" && typeof value !== "string") {
    return { available: false, text: NOT_YET_AVAILABLE, tooltip };
  }
  const parsed = finite(value);
  if (parsed === null) {
    return { available: false, text: NOT_YET_AVAILABLE, tooltip };
  }
  try {
    return { available: true, text: new Intl.NumberFormat().format(parsed), tooltip: null };
  } catch {
    return { available: true, text: String(parsed), tooltip: null };
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  COST_NOT_RECORDED_TOOLTIP,
  COST_SOURCE_FIELDS,
  DID_COST_PLACEHOLDER_BANNER,
  MARGIN_NOT_RECORDED_TOOLTIP,
  MONEY_NOT_RECORDED_TOOLTIP,
  NOT_YET_AVAILABLE,
  TOKENS_NOT_RECORDED_TOOLTIP,
  chargeFigure,
  costFigure,
  countFigure,
  hasCostSource,
  moneyFigure,
  profitFigure
});
