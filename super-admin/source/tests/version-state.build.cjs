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

// src/components/platform/pricing/versionState.ts
var versionState_exports = {};
__export(versionState_exports, {
  PUBLISH_EFFECT: () => PUBLISH_EFFECT,
  RETIRE_EFFECT: () => RETIRE_EFFECT,
  VERSION_TONE: () => VERSION_TONE,
  buildDiff: () => buildDiff,
  describeDiff: () => describeDiff,
  describeRounding: () => describeRounding,
  isEditable: () => isEditable,
  versionActions: () => versionActions
});
module.exports = __toCommonJS(versionState_exports);
var VERSION_TONE = {
  draft: "warn",
  published: "good",
  retired: "neutral"
};
var versionActions = (version) => {
  const status = String(version?.status ?? "");
  if (status === "draft") {
    return [
      { action: "edit", label: "Edit" },
      { action: "publish", label: "Publish", twoPerson: true },
      { action: "discard", label: "Discard" }
    ];
  }
  if (status === "published") return [{ action: "retire", label: "Retire" }];
  return [];
};
var isEditable = (version) => String(version?.status ?? "") === "draft";
var RETIRE_EFFECT = "Stops anybody new being put on this version. Everybody already on it stays on it.";
var PUBLISH_EFFECT = "Freezes this version so it can never be edited. It needs a second platform admin, so it will wait for approval.";
var describeRounding = (rounding) => {
  if (!rounding) return "Not set. The platform's default is 60 / 60, rounded up.";
  const text = String(rounding);
  const match = text.match(/(\d+)\s*\/\s*(\d+)/);
  if (!match) return text;
  const [, first, then] = match;
  const up = /up/i.test(text);
  return `First ${first} seconds, then every ${then}, rounded ${up ? "up" : "to nearest"}.${first === "60" && then === "60" && up ? " A call of 62 seconds is billed as two minutes." : ""}`;
};
var asBig = (value) => {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return null;
};
var percentChange = (from, to) => {
  const a = asBig(from);
  const b = asBig(to);
  if (a === null || b === null || a === 0n) return null;
  const scaled = (b - a) * 10000n / a;
  const whole = scaled / 100n;
  const rest = scaled % 100n;
  const sign = scaled > 0n ? "+" : "";
  const restText = (rest < 0n ? -rest : rest).toString().padStart(2, "0");
  return `${sign}${whole}.${restText}`;
};
var buildDiff = (before, after, topN = 5) => {
  const beforeMap = new Map((before || []).map((row) => [row.key, row]));
  const afterMap = new Map((after || []).map((row) => [row.key, row]));
  const added = [];
  const removed = [];
  const changed = [];
  let unchanged = 0;
  afterMap.forEach((row, key) => {
    const old = beforeMap.get(key);
    if (!old) {
      added.push({ key, label: row.label ?? null, from: null, to: row.price ?? null, kind: "added", percent: null });
      return;
    }
    const same = asBig(old.price) !== null && asBig(row.price) !== null ? asBig(old.price) === asBig(row.price) : String(old.price) === String(row.price);
    if (same) {
      unchanged += 1;
      return;
    }
    changed.push({
      key,
      label: row.label ?? old.label ?? null,
      from: old.price ?? null,
      to: row.price ?? null,
      kind: "changed",
      percent: percentChange(old.price, row.price)
    });
  });
  beforeMap.forEach((row, key) => {
    if (!afterMap.has(key)) {
      removed.push({ key, label: row.label ?? null, from: row.price ?? null, to: null, kind: "removed", percent: null });
    }
  });
  const withPercent = changed.filter((row) => row.percent !== null);
  const byPercent = [...withPercent].sort(
    (a, b) => Number(b.percent) - Number(a.percent)
  );
  return {
    added,
    removed,
    changed,
    unchanged,
    largestRises: byPercent.filter((row) => Number(row.percent) > 0).slice(0, topN),
    largestFalls: byPercent.filter((row) => Number(row.percent) < 0).reverse().slice(0, topN)
  };
};
var describeDiff = (summary) => {
  const parts = [];
  if (summary.added.length) parts.push(`${summary.added.length} added`);
  if (summary.removed.length) parts.push(`${summary.removed.length} removed`);
  if (summary.changed.length) parts.push(`${summary.changed.length} changed`);
  if (!parts.length) return `Nothing would change. ${summary.unchanged} rows are the same.`;
  return `${parts.join(", ")}. ${summary.unchanged} unchanged.`;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PUBLISH_EFFECT,
  RETIRE_EFFECT,
  VERSION_TONE,
  buildDiff,
  describeDiff,
  describeRounding,
  isEditable,
  versionActions
});
