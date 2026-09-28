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
var format_exports = {};
__export(format_exports, {
  compact: () => compact,
  count: () => count,
  duration: () => duration,
  money: () => money,
  moneyCompact: () => moneyCompact,
  percent: () => percent
});
module.exports = __toCommonJS(format_exports);
const NBSP = "\xA0";
const money = (value, currency = "USD") => {
  const n = Number.isFinite(value) ? value : 0;
  const rounded = Math.round(n * 100) / 100;
  const decimals = Math.abs(rounded) >= 1e3 ? 0 : 2;
  try {
    return new Intl.NumberFormat(void 0, {
      style: "currency",
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(rounded);
  } catch {
    return `${currency} ${rounded.toFixed(decimals)}`;
  }
};
const moneyCompact = (value, currency = "USD") => {
  const n = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(void 0, {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1
    }).format(n);
  } catch {
    return `${currency} ${compact(n)}`;
  }
};
const count = (value) => {
  const n = Number.isFinite(value) ? Math.round(value) : 0;
  try {
    return new Intl.NumberFormat().format(n);
  } catch {
    return String(n);
  }
};
const compact = (value) => {
  const n = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(void 0, {
      notation: "compact",
      maximumFractionDigits: 1
    }).format(n);
  } catch {
    return String(Math.round(n));
  }
};
const percent = (value) => {
  if (value === null || !Number.isFinite(value)) return "--";
  const rounded = Math.round(value * 10) / 10;
  const body = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${body}%`;
};
const duration = (seconds) => {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const rest = total % 60;
  if (hours) return `${hours}h${NBSP}${String(minutes).padStart(2, "0")}m`;
  if (minutes) return `${minutes}m${NBSP}${String(rest).padStart(2, "0")}s`;
  return `${rest}s`;
};
