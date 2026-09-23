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

// src/lib/plan-compare.ts
var plan_compare_exports = {};
__export(plan_compare_exports, {
  buildCompare: () => buildCompare,
  columnPriceLine: () => columnPriceLine,
  compareColumns: () => compareColumns,
  compareRowCount: () => compareRowCount,
  flagLabel: () => flagLabel,
  flagOn: () => flagOn,
  inheritSources: () => inheritSources,
  moduleKeys: () => moduleKeys,
  moduleLabel: () => moduleLabel,
  onlyDifferences: () => onlyDifferences,
  tidyKey: () => tidyKey,
  withInheritedTicks: () => withInheritedTicks
});
module.exports = __toCommonJS(plan_compare_exports);

// src/lib/pricing-cards.ts
var PRODUCT_ORDER = ["BUSINESS", "SELL", "CX", "SUPPORT", "AI"];
var PRODUCT_SLUG = {
  BUSINESS: "business-phone",
  CX: "support",
  SUPPORT: "contact-centre",
  SELL: "sell",
  AI: "ai-agent"
};
var SLUG_TO_PRODUCT = (() => {
  const out = {};
  for (const p of PRODUCT_ORDER) {
    out[PRODUCT_SLUG[p]] = p;
    out[p.toLowerCase()] = p;
  }
  out["contact-center"] = "SUPPORT";
  out["sales-dialer"] = "SELL";
  out["support"] = "CX";
  out["business_phone"] = "BUSINESS";
  out["sales_dialer"] = "SELL";
  out["ai_agent"] = "AI";
  return out;
})();
var billingModelOf = (plan) => {
  const raw = String(plan.billing_model || "").trim().toUpperCase();
  return raw === "POOL" || raw === "QUOTE" ? raw : "PER_SEAT";
};
var UNLIMITED_THRESHOLD = 999999;
var num = (v) => {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
var round2 = (n) => Math.round(n * 100) / 100;
var costFor = (plan, cycle) => (plan.cost || []).find((c) => c && c.type === cycle) || null;
var priceView = (plan, cycle) => {
  if (billingModelOf(plan) === "QUOTE") return { kind: "quote", reason: "priced on a quote" };
  const monthlyCost = costFor(plan, "MONTHLY");
  const yearlyCost = costFor(plan, "YEARLY");
  const monthlyList = num(monthlyCost?.original_price);
  const monthlyDiscounted = monthlyCost?.discount_enabled ? num(monthlyCost?.discount_price) : null;
  const monthly = monthlyDiscounted !== null && monthlyDiscounted > 0 ? monthlyDiscounted : monthlyList;
  if (monthly === null) return { kind: "quote", reason: "no monthly price on the record" };
  if (monthly < 0) return { kind: "quote", reason: "negative monthly price" };
  if (monthlyList !== null && monthlyDiscounted !== null && monthlyDiscounted > monthlyList)
    return { kind: "quote", reason: "discounted month above the list month" };
  const yearList = num(yearlyCost?.original_price);
  const yearDiscounted = yearlyCost?.discount_enabled ? num(yearlyCost?.discount_price) : null;
  const yearTotal = yearDiscounted !== null && yearDiscounted > 0 ? yearDiscounted : yearList;
  if (monthly === 0 && (yearTotal === null || yearTotal === 0)) return { kind: "free" };
  if (monthly === 0) return { kind: "quote", reason: "free month with a paid year" };
  if (yearList !== null && yearList > 0) {
    if (yearDiscounted !== null && yearDiscounted > yearList)
      return { kind: "quote", reason: "discounted year above the list year" };
    if (yearList < monthly) return { kind: "quote", reason: "a year cheaper than a month" };
  }
  if (yearTotal !== null && yearTotal > 0 && yearTotal < monthly)
    return { kind: "quote", reason: "the year charged is cheaper than a month" };
  if (cycle === "YEARLY" && yearTotal !== null && yearTotal > 0) {
    const perMonth = round2(yearTotal / 12);
    const savePct = perMonth < monthly ? Math.round((1 - perMonth / monthly) * 100) : 0;
    return {
      kind: "priced",
      cycle: "YEARLY",
      perMonth,
      perYear: yearTotal,
      listPerMonth: savePct > 0 ? monthly : null,
      savePct: savePct > 0 ? savePct : null
    };
  }
  const monthSavePct = monthlyList !== null && monthlyList > 0 && monthly < monthlyList ? Math.round((1 - monthly / monthlyList) * 100) : 0;
  return {
    kind: "priced",
    cycle: "MONTHLY",
    perMonth: monthly,
    perYear: null,
    listPerMonth: monthSavePct > 0 ? monthlyList : null,
    savePct: monthSavePct > 0 ? monthSavePct : null
  };
};
var money = (n) => Number.isInteger(n) ? `$${n.toLocaleString("en-US")}` : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
var tierLabel = (plan) => {
  const t = String(plan.tier || "").trim();
  return t || null;
};
var tierBadge = (plan) => {
  const t = tierLabel(plan);
  if (!t) return null;
  const name = String(plan.plan_name || "").trim().toLowerCase();
  const rung = t.toLowerCase();
  return name === rung || name.endsWith(` ${rung}`) ? null : t;
};
var poolSize = (plan) => {
  if (billingModelOf(plan) !== "POOL") return null;
  const n = num(plan.pool_size);
  return n !== null && n > 0 ? n : null;
};
var poolLine = (plan) => {
  const n = poolSize(plan);
  return n === null ? null : `${n.toLocaleString("en-US")} conversation${n === 1 ? "" : "s"} a month`;
};

// src/lib/plan-compare.ts
var CHECK = { kind: "check" };
var NONE = { kind: "none" };
var text = (t) => ({ kind: "text", text: t });
var num2 = (v) => {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
var columnPriceLine = (plan, cycle) => {
  const view = priceView(plan, cycle);
  if (view.kind === "quote") return "Priced on a quote";
  const per = billingModelOf(plan) === "PER_SEAT" ? " per user, per month" : " a month";
  if (view.kind === "free") return "No monthly fee";
  const price = `${money(view.perMonth)}${per}`;
  return view.cycle === "YEARLY" ? `${price}, billed annually` : price;
};
var compareColumns = (plans, cycle, popularUuid) => plans.map((plan) => ({
  uuid: plan.uuid,
  name: plan.plan_name,
  tier: tierBadge(plan),
  priceLine: columnPriceLine(plan, cycle),
  popular: plan.uuid === popularUuid,
  quoted: billingModelOf(plan) === "QUOTE"
}));
var seatsCell = (plan) => {
  if (billingModelOf(plan) === "QUOTE") return text("As agreed");
  if (billingModelOf(plan) === "POOL") return text("Everyone");
  const seats = num2(plan.licenses);
  if (seats === null || seats <= 0 || seats >= UNLIMITED_THRESHOLD) return text("Unlimited");
  const min = num2(plan.min_seats);
  const from = min !== null && min > 1 ? `From ${min.toLocaleString("en-US")}, ` : "";
  return text(`${from}up to ${seats.toLocaleString("en-US")}`);
};
var countCell = (v, unlimitedWord = "Unlimited") => {
  const n = num2(v);
  if (n === null || n <= 0) return NONE;
  return n >= UNLIMITED_THRESHOLD ? text(unlimitedWord) : text(n.toLocaleString("en-US"));
};
var SPEC_ROWS = [
  { key: "seats", label: "Users on the plan", cell: seatsCell },
  {
    key: "pool",
    label: "Conversations included",
    negotiable: true,
    cell: (p) => {
      const line = poolLine(p);
      return line ? text(line.replace(" a month", "")) : NONE;
    }
  },
  { key: "minutes", label: "Calling minutes a month", negotiable: true, cell: (p) => countCell(p.free_calls) },
  { key: "texts", label: "Texts a month", negotiable: true, cell: (p) => countCell(p.free_sms) },
  { key: "numbers", label: "Phone numbers included", negotiable: true, cell: (p) => countCell(p.did_count) },
  {
    key: "number-types",
    label: "Number types you can buy",
    cell: (p) => {
      const types = (p.did_number_type || []).map((t) => String(t).trim()).filter(Boolean);
      if (!types.length) return NONE;
      const words = types.map((t) => t.toLowerCase() === "toll free" ? "toll-free" : t.toLowerCase());
      return text(`${words.join(", ")}`.replace(/^./, (c) => c.toUpperCase()));
    }
  },
  {
    key: "storage",
    label: "Recording storage",
    negotiable: true,
    cell: (p) => {
      const gb = num2(p.free_storage);
      return gb === null || gb <= 0 ? NONE : text(`${gb.toLocaleString("en-US")} GB`);
    }
  },
  {
    key: "credit",
    label: "Calling credit to start",
    negotiable: true,
    cell: (p) => {
      const c = num2(p.credits);
      return c === null || c <= 0 ? NONE : text(money(c));
    }
  },
  { key: "ai-replies", label: "AI replies included", negotiable: true, cell: (p) => countCell(p.ai_message_free_reply) },
  { key: "ai-minutes", label: "AI voice minutes included", negotiable: true, cell: (p) => countCell(p.ai_call_free_minutes) },
  {
    key: "trial",
    label: "Free trial",
    cell: (p) => {
      const d = num2(p.trial_period);
      return d === null || d <= 0 ? NONE : text(`${Math.floor(d)} days`);
    }
  },
  {
    key: "trial-card",
    label: "Card needed to start the trial",
    cell: (p) => {
      const d = num2(p.trial_period);
      if (d === null || d <= 0) return NONE;
      return p.trial_requires_card === "N" ? text("No card") : text("Card needed");
    }
  }
];
var MODULE_LABELS = {
  phone_system_action: "Phone system",
  advance_call_management: "Call handling",
  virtual_numbers: "Phone numbers",
  monitoring_features: "Live coaching",
  monitoring: "Live dashboards",
  campaign: "Outbound dialer",
  messages: "Messaging",
  omni_channel: "Social channels",
  chat: "Team chat",
  video: "Video meetings",
  ai: "AI agent",
  integration: "Integrations",
  contact: "Contacts",
  reports: "Reporting",
  calling_rates: "Calling rates"
};
var MODULE_ORDER = Object.keys(MODULE_LABELS);
var HIDDEN_MODULES = /* @__PURE__ */ new Set(["account_setting", "billing", "settings"]);
var MODULE_ONLY_ROW = {
  contact: "Shared contact book",
  reports: "Call and message reports",
  monitoring: "Live wallboard",
  virtual_numbers: "Buy and manage numbers",
  calling_rates: "See the calling rates"
};
var FLAG_LABELS = {
  /* phone_system_action */
  IVR: "Auto attendant (IVR)",
  QUEUE: "Call queues",
  DEPARTMENT: "Departments",
  ANNOUNCEMENT: "Announcements",
  /* advance_call_management */
  MERGE: "Merge calls",
  REALTIME: "Live call view",
  TRANSFER: "Call transfer",
  RECORDING: "Call recording",
  CONFERENCE: "Conference calls",
  TRANSCRIPTION: "Call transcription",
  /* monitoring_features */
  LISTEN: "Listen in on a call",
  WHISPER: "Whisper to the agent",
  BARGE: "Join the call",
  INTERCEPT: "Take the call over",
  HANGUP: "End a call",
  /* campaign */
  POWER_DIALER: "Power dialer",
  PREDICTIVE_DIALER: "Predictive dialer",
  PROGRESSIVE_DIALER: "Progressive dialer",
  /* messages */
  SMS: "Text messages (SMS)",
  MMS: "Picture messages (MMS)",
  FAX: "Fax",
  /* omni_channel */
  WHATSAPP: "WhatsApp",
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  TELEGRAM: "Telegram",
  VIBER: "Viber",
  upload_files: "File attachments",
  /* chat */
  DIRECT_MESSAGE: "Direct messages",
  TEAM_MESSAGE: "Team channels",
  UPLOAD_FILES: "File sharing",
  CHAT_VIDEO: "Start a video from chat",
  /* video */
  CONFERENCING: "Video meetings",
  SCREEN_SHARING: "Screen sharing",
  GRID_VIEW: "Grid view",
  RAISE_HAND: "Raise hand",
  SHARED_VIDEO: "Share a video",
  TEAM_INVITE: "Invite a whole team",
  /* integration */
  ZAPIER: "Zapier",
  HUBSPOT: "HubSpot",
  ZOHO: "Zoho"
};
var FLAG_LABELS_BY_MODULE = {
  ai: { CHAT: "Answers chats", VOICE: "Answers calls" },
  video: { CHAT: "Chat during a meeting", RECORDING: "Meeting recording", TRANSCRIPTION: "Meeting transcription" }
};
var ACRONYMS = { sms: "SMS", mms: "MMS", ivr: "IVR", ai: "AI", hd: "HD", api: "API", crm: "CRM" };
var tidyKey = (key) => {
  const words = String(key).replace(/[_-]+/g, " ").trim().toLowerCase().split(/\s+/).filter(Boolean).map((w) => ACRONYMS[w] || w);
  if (!words.length) return String(key);
  const first = words[0];
  return [ACRONYMS[first.toLowerCase()] ? first : first.charAt(0).toUpperCase() + first.slice(1), ...words.slice(1)].join(" ");
};
var moduleLabel = (key) => MODULE_LABELS[key] || tidyKey(key);
var flagLabel = (moduleKey, flagKey) => FLAG_LABELS_BY_MODULE[moduleKey]?.[flagKey] || FLAG_LABELS[flagKey] || tidyKey(flagKey);
var planFeatures = (plan) => {
  const pf = plan.features?.plan_features;
  return pf && typeof pf === "object" ? pf : {};
};
var flagOn = (value) => {
  if (value === true) return true;
  if (value && typeof value === "object") return Object.values(value).some(flagOn);
  return false;
};
var moduleOf = (plan, key) => {
  const m = planFeatures(plan)[key];
  return m && typeof m === "object" ? m : null;
};
var moduleShown = (plan, key) => {
  const m = moduleOf(plan, key);
  return !!m && m.IS_SHOW !== false;
};
var accessOf = (plan, key) => {
  const a = moduleOf(plan, key)?.access;
  return a && typeof a === "object" ? a : {};
};
var moduleKeys = (plans) => {
  const seen = /* @__PURE__ */ new Set();
  for (const p of plans) for (const k of Object.keys(planFeatures(p))) if (!HIDDEN_MODULES.has(k)) seen.add(k);
  const known = MODULE_ORDER.filter((k) => seen.has(k));
  const rest = [...seen].filter((k) => !MODULE_ORDER.includes(k)).sort();
  return [...known, ...rest];
};
var inheritSources = (plans) => {
  const out = [];
  const pricedSoFar = [];
  plans.forEach((plan, i) => {
    const quoted = billingModelOf(plan) === "QUOTE";
    out.push(quoted ? [...pricedSoFar] : []);
    if (!quoted) pricedSoFar.push(i);
  });
  return out;
};
var withInheritedTicks = (cells, from) => cells.map(
  (cell, i) => cell.kind === "none" && from[i].some((src) => cells[src].kind === "check") ? CHECK : cell
);
var featureGroups = (plans) => {
  const groups = [];
  const from = inheritSources(plans);
  for (const key of moduleKeys(plans)) {
    const flags = [];
    for (const p of plans) for (const f of Object.keys(accessOf(p, key))) if (!flags.includes(f)) flags.push(f);
    const rows = [];
    if (flags.length) {
      for (const flag of flags) {
        const cells = withInheritedTicks(
          plans.map((p) => moduleShown(p, key) && flagOn(accessOf(p, key)[flag]) ? CHECK : NONE),
          from
        );
        if (cells.some((c) => c.kind === "check"))
          rows.push({ key: `${key}.${flag}`, label: flagLabel(key, flag), cells });
      }
    } else {
      const cells = withInheritedTicks(plans.map((p) => moduleShown(p, key) ? CHECK : NONE), from);
      if (cells.some((c) => c.kind === "check"))
        rows.push({ key: `${key}.included`, label: MODULE_ONLY_ROW[key] || moduleLabel(key), cells });
    }
    if (rows.length) groups.push({ key, label: moduleLabel(key), rows });
  }
  return groups;
};
var specGroup = (plans) => {
  const rows = [];
  for (const spec of SPEC_ROWS) {
    const raw = plans.map(spec.cell);
    if (!raw.some((c) => c.kind !== "none")) continue;
    const cells = spec.negotiable ? raw.map((c, i) => c.kind === "none" && billingModelOf(plans[i]) === "QUOTE" ? text("As agreed") : c) : raw;
    rows.push({ key: spec.key, label: spec.label, cells });
  }
  return rows.length ? { key: "plan", label: "What's included", rows } : null;
};
var buildCompare = (plans, cycle, popularUuid) => {
  const columns = compareColumns(plans, cycle, popularUuid);
  const spec = specGroup(plans);
  return { columns, groups: [...spec ? [spec] : [], ...featureGroups(plans)] };
};
var sameCell = (a, b) => a.kind === b.kind && (a.kind !== "text" || a.text === b.text);
var onlyDifferences = (table) => {
  if (table.columns.length < 2) return table;
  const groups = table.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.cells.some((c) => !sameCell(c, r.cells[0]))) })).filter((g) => g.rows.length);
  return { ...table, groups };
};
var compareRowCount = (table) => table.groups.reduce((n, g) => n + g.rows.length, 0);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildCompare,
  columnPriceLine,
  compareColumns,
  compareRowCount,
  flagLabel,
  flagOn,
  inheritSources,
  moduleKeys,
  moduleLabel,
  onlyDifferences,
  tidyKey,
  withInheritedTicks
});
