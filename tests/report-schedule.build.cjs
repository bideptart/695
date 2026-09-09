"use strict";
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
var reportSchedule_exports = {};
__export(reportSchedule_exports, {
  computeNextRun: () => computeNextRun,
  periodFor: () => periodFor,
  toCsv: () => toCsv
});
module.exports = __toCommonJS(reportSchedule_exports);
const tzOffsetMinutes = (timezone, at) => {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    }).formatToParts(at);
    const get = (type) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second")
    );
    return Math.round((asUtc - at.getTime()) / 6e4);
  } catch {
    return 0;
  }
};
const wallClockToUtc = (localWall, timezone) => {
  let instant = new Date(localWall.getTime() - tzOffsetMinutes(timezone, localWall) * 6e4);
  for (let pass = 0; pass < 2; pass += 1) {
    const corrected = new Date(
      localWall.getTime() - tzOffsetMinutes(timezone, instant) * 6e4
    );
    if (corrected.getTime() === instant.getTime()) break;
    instant = corrected;
  }
  return instant;
};
const computeNextRun = (schedule, from = /* @__PURE__ */ new Date()) => {
  const timezone = schedule.timezone || "UTC";
  const local = new Date(from.getTime() + tzOffsetMinutes(timezone, from) * 6e4);
  const next = new Date(local);
  next.setUTCHours(schedule.send_hour ?? 7, 0, 0, 0);
  if (next <= local) next.setUTCDate(next.getUTCDate() + 1);
  if (schedule.frequency === "weekly") {
    const target = Math.min(Math.max(Number(schedule.send_day ?? 1), 1), 7) % 7;
    while (next.getUTCDay() !== target) next.setUTCDate(next.getUTCDate() + 1);
  } else if (schedule.frequency === "monthly") {
    const target = Math.min(Math.max(Number(schedule.send_day ?? 1), 1), 28);
    while (next.getUTCDate() !== target) next.setUTCDate(next.getUTCDate() + 1);
  }
  return wallClockToUtc(next, timezone);
};
const periodFor = (frequency, now = /* @__PURE__ */ new Date()) => {
  const end = new Date(now);
  const start = new Date(now);
  if (frequency === "weekly") start.setUTCDate(start.getUTCDate() - 7);
  else if (frequency === "monthly") start.setUTCMonth(start.getUTCMonth() - 1);
  else start.setUTCDate(start.getUTCDate() - 1);
  const iso = (d) => d.toISOString().slice(0, 19).replace("T", " ");
  return { from: iso(start), to: iso(end) };
};
const toCsv = (rows) => {
  if (!rows?.length) return "";
  const columns = Array.from(
    rows.reduce((set, row) => {
      Object.keys(row || {}).forEach((k) => set.add(k));
      return set;
    }, /* @__PURE__ */ new Set())
  );
  const cell = (value) => {
    if (value === null || value === void 0) return "";
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    columns.join(","),
    ...rows.map((row) => columns.map((c) => cell(row?.[c])).join(","))
  ].join("\n");
};
