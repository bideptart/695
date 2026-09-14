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

// src/lib/site-hours.ts
var site_hours_exports = {};
__export(site_hours_exports, {
  SITE_HOURS_KEY: () => SITE_HOURS_KEY,
  blockToDays: () => blockToDays,
  daysToBlock: () => daysToBlock,
  defaultSiteHours: () => defaultSiteHours,
  readSiteHours: () => readSiteHours,
  setSiteHours: () => setSiteHours,
  siteHoursFor: () => siteHoursFor
});
module.exports = __toCommonJS(site_hours_exports);

// src/lib/location-hours.ts
var DAY_KEYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday"
];
var buildDayEntry = (entry, periods) => {
  const { periods: _dropped, ...rest } = entry || {};
  void _dropped;
  const first = periods[0] || { start: "", end: "" };
  const next = { ...rest, open: true, start: first.start, end: first.end };
  if (periods.length > 1) next.periods = periods.map((p) => ({ start: p.start, end: p.end }));
  return next;
};

// src/lib/site-hours.ts
var SITE_HOURS_KEY = "site_hours";
var readSiteHours = (stored) => {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  const out = {};
  Object.entries(stored).forEach(([uuid, block]) => {
    const key = String(uuid || "").trim();
    if (!key || !block || typeof block !== "object" || Array.isArray(block)) return;
    const type = String(block.type || "").trim();
    if (type !== "24_hours" && type !== "weekly") return;
    out[key] = block;
  });
  return out;
};
var siteHoursFor = (map, siteUuid) => {
  const key = String(siteUuid || "").trim();
  return key && map[key] || null;
};
var setSiteHours = (map, siteUuid, block) => {
  const next = { ...map };
  const key = String(siteUuid || "").trim();
  if (!key) return next;
  if (block) next[key] = block;
  else delete next[key];
  return next;
};
var defaultSiteHours = (timezone) => {
  const value = {};
  DAY_KEYS.forEach((day) => {
    const weekday = !["saturday", "sunday"].includes(day);
    value[day] = weekday ? { open: true, start: "09:00", end: "17:00", is_checked: false } : { open: false, start: "", end: "", is_checked: false };
  });
  return {
    type: "weekly",
    value,
    ...timezone ? { regional: { timezone: { value: timezone, label: timezone } } } : {}
  };
};
var blockToDays = (block) => DAY_KEYS.map((day) => {
  const entry = block?.value?.[day];
  const open = Boolean(entry && entry.open !== false && (entry.start || Array.isArray(entry.periods) && entry.periods.length));
  const raw = Array.isArray(entry?.periods) && entry.periods.length ? entry.periods : [{ start: entry?.start, end: entry?.end }];
  const periods = open ? raw.map((p) => ({ start: `${p?.start ?? ""}`.trim(), end: `${p?.end ?? ""}`.trim() })).filter((p) => p.start || p.end) : [];
  return { day, open, periods };
});
var daysToBlock = (days, base, alwaysOpen, timezone) => {
  const regional = timezone ? { timezone: { value: timezone, label: timezone } } : base?.regional;
  if (alwaysOpen) {
    return { type: "24_hours", value: base?.value, ...regional ? { regional } : {} };
  }
  const value = {};
  days.forEach(({ day, open, periods }) => {
    const previous = base?.value?.[day] || {};
    value[day] = open && periods.length ? buildDayEntry({ ...previous, is_checked: false }, periods) : { ...previous, open: false, start: "", end: "", periods: void 0 };
  });
  return { type: "weekly", value, ...regional ? { regional } : {} };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SITE_HOURS_KEY,
  blockToDays,
  daysToBlock,
  defaultSiteHours,
  readSiteHours,
  setSiteHours,
  siteHoursFor
});
