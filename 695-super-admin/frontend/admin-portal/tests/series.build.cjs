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
var series_exports = {};
__export(series_exports, {
  activeRange: () => activeRange,
  activeSeries: () => activeSeries,
  column: () => column,
  deltaPercent: () => deltaPercent,
  hasData: () => hasData,
  isEmpty: () => isEmpty,
  movement: () => movement,
  prefersReducedMotion: () => prefersReducedMotion,
  spark: () => spark,
  total: () => total,
  trimLeadingEmpty: () => trimLeadingEmpty
});
module.exports = __toCommonJS(series_exports);
const value = (row, key) => {
  const raw = row?.[key];
  const parsed = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};
const column = (rows, key) => (rows || []).map((row) => value(row, key));
const total = (rows, key) => column(rows, key).reduce((sum, n) => sum + n, 0);
const hasData = (rows, key) => column(rows, key).some((n) => n !== 0);
const activeSeries = (rows, specs) => (specs || []).filter((spec) => hasData(rows, spec.key));
const activeRange = (rows, keys) => {
  let first = -1;
  let last = -1;
  (rows || []).forEach((row, index) => {
    const live = (keys || []).some((key) => value(row, key) !== 0);
    if (!live) return;
    if (first === -1) first = index;
    last = index;
  });
  return first === -1 ? null : { first, last };
};
const trimLeadingEmpty = (rows, keys, minPoints = 3) => {
  const range = activeRange(rows, keys);
  if (!range) return rows || [];
  const room = Math.max(0, (rows || []).length - minPoints);
  return (rows || []).slice(Math.min(range.first, room));
};
const deltaPercent = (current, previous) => {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return null;
  return (current - previous) / Math.abs(previous) * 100;
};
const movement = (rows, key) => {
  const values = column(rows, key);
  const current = values.length ? values[values.length - 1] : 0;
  const previous = values.length > 1 ? values[values.length - 2] : 0;
  const percent = deltaPercent(current, previous);
  return {
    current,
    previous,
    percent,
    direction: current > previous ? "up" : current < previous ? "down" : "flat"
  };
};
const spark = (rows, key) => column(rows, key).map((v, i) => ({ i, v }));
const isEmpty = (rows, keys) => !(rows || []).length || !(keys || []).some((key) => hasData(rows, key));
const prefersReducedMotion = () => {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};
