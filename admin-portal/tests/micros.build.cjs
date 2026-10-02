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

// src/utils/micros.ts
var micros_exports = {};
__export(micros_exports, {
  MICROS_IN_UNIT: () => MICROS_IN_UNIT,
  decimalToMicros: () => decimalToMicros,
  formatCoverage: () => formatCoverage,
  formatMicros: () => formatMicros,
  formatMicrosFixed: () => formatMicrosFixed,
  microsToDecimal: () => microsToDecimal,
  percentOf: () => percentOf,
  sumMicros: () => sumMicros
});
module.exports = __toCommonJS(micros_exports);
var MICROS_IN_UNIT = 1e6;
var MICRO_DIGITS = 6;
var asBigInt = (value) => {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    return BigInt(trimmed);
  }
  return null;
};
var microsToDecimal = (value) => {
  const micros = asBigInt(value);
  if (micros === null) return null;
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  const unit = abs / BigInt(MICROS_IN_UNIT);
  const rest = abs % BigInt(MICROS_IN_UNIT);
  const fraction = rest.toString().padStart(MICRO_DIGITS, "0").replace(/0+$/, "");
  const body = fraction ? `${unit}.${fraction}` : `${unit}`;
  return negative && (unit !== 0n || fraction) ? `-${body}` : body;
};
var formatMicros = (value, currency = "USD") => {
  const decimal = microsToDecimal(value);
  if (decimal === null) return null;
  return `${currency} ${decimal}`;
};
var formatMicrosFixed = (value, currency = "USD", places = 2) => {
  const micros = asBigInt(value);
  if (micros === null) return null;
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  const scale = BigInt(10) ** BigInt(MICRO_DIGITS - places);
  const half = scale / 2n;
  const rounded = (abs + half) / scale;
  const unit = rounded / BigInt(10) ** BigInt(places);
  const rest = rounded % BigInt(10) ** BigInt(places);
  const fraction = places > 0 ? `.${rest.toString().padStart(places, "0")}` : "";
  return `${negative && rounded !== 0n ? "-" : ""}${currency} ${unit}${fraction}`;
};
var sumMicros = (values) => {
  let total = 0n;
  for (const value of values || []) {
    const parsed = asBigInt(value);
    if (parsed === null) return null;
    total += parsed;
  }
  return total;
};
var percentOf = (part, whole, places = 2) => {
  const a = asBigInt(part);
  const b = asBigInt(whole);
  if (a === null || b === null || b === 0n) return null;
  const scale = BigInt(10) ** BigInt(places);
  const scaled = a * 100n * scale / b;
  const unit = scaled / scale;
  const rest = scaled % scale;
  const negative = scaled < 0n;
  const restText = (rest < 0n ? -rest : rest).toString().padStart(places, "0");
  return `${negative && unit === 0n ? "-" : ""}${unit}.${restText}`;
};
var formatCoverage = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  return `${Math.round(parsed * 100) / 100}%`;
};
var decimalToMicros = (text) => {
  if (typeof text !== "string" && typeof text !== "number") return null;
  const trimmed = String(text).trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const negative = trimmed.startsWith("-");
  const [unitPart, fractionPart = ""] = trimmed.replace("-", "").split(".");
  if (fractionPart.length > MICRO_DIGITS) return null;
  const fraction = fractionPart.padEnd(MICRO_DIGITS, "0");
  const micros = BigInt(unitPart) * BigInt(MICROS_IN_UNIT) + BigInt(fraction);
  return negative ? -micros : micros;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MICROS_IN_UNIT,
  decimalToMicros,
  formatCoverage,
  formatMicros,
  formatMicrosFixed,
  microsToDecimal,
  percentOf,
  sumMicros
});
