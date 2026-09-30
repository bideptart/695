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

// src/lib/plan-parity.ts
var plan_parity_exports = {};
__export(plan_parity_exports, {
  AI_PARITY_SECTIONS: () => AI_PARITY_SECTIONS,
  PARITY_SECTIONS: () => PARITY_SECTIONS,
  SUPPORT_PARITY_SECTIONS: () => SUPPORT_PARITY_SECTIONS,
  buildParity: () => buildParity,
  parityCell: () => parityCell,
  sectionsForProduct: () => sectionsForProduct
});
module.exports = __toCommonJS(plan_parity_exports);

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

// src/lib/plan-compare.ts
var CHECK = { kind: "check" };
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
var flagOn = (value) => {
  if (value === true) return true;
  if (value && typeof value === "object") return Object.values(value).some(flagOn);
  return false;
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

// src/lib/plan-parity.ts
var PARITY_SECTIONS = [
  {
    key: "business_phone_system",
    title: "Business phone system",
    rows: [
      { label: "Unlimited calling", module: "advance_call_management" },
      { label: "Internet fax", module: "messages", access: "FAX", addon: "fax" },
      { label: "HD voice", module: "advance_call_management" },
      { label: "Business phone numbers (per user)", module: "virtual_numbers" },
      { label: "Additional numbers", module: "virtual_numbers", addon: "extra_number" },
      { label: "Multi-level auto attendant (IVR)", module: "phone_system_action", access: "IVR" },
      { label: "Visual voicemail", module: "advance_call_management" },
      { label: "Extensions", gap: true },
      { label: "Toll-free number support", module: "virtual_numbers", addon: "toll_free" },
      { label: "Departments / ring groups", module: "phone_system_action", access: "DEPARTMENT" },
      { label: "Hold queues", module: "phone_system_action", access: "QUEUE" },
      { label: "Custom call routing", module: "phone_system_action" },
      { label: "Call forwarding to other devices", module: "advance_call_management" },
      { label: "Three-way calling", module: "advance_call_management", access: "CONFERENCE" },
      { label: "Exec-assistant pairings", gap: true },
      { label: "Call recording", module: "advance_call_management", access: "RECORDING" },
      { label: "Automatic spam call detection", addon: "spam_watch" },
      { label: "Number porting", module: "virtual_numbers", addon: "porting" },
      { label: "Number forwarding", module: "advance_call_management" },
      { label: "Switch calls between devices", gap: true },
      { label: "Contact syncing", module: "contact" },
      { label: "Personal working hours", module: "settings" },
      { label: "Seat minimums", field: "min_seats" },
      { label: "Sites / offices", gap: true }
    ]
  },
  {
    key: "messaging",
    title: "Messaging",
    rows: [
      { label: "SMS, MMS and team messaging", module: "messages", access: "SMS" },
      { label: "Internal and external SMS", module: "messages", access: "SMS" },
      { label: "Audio chat rooms", gap: true },
      { label: "Topic-based team messaging", module: "chat", access: "TEAM_MESSAGE" },
      { label: "Message threading", module: "chat", access: "TEAM_MESSAGE" },
      { label: "File sharing", module: "chat", access: "UPLOAD_FILES" },
      { label: "Search files and messages", module: "chat" },
      { label: "Message retention policy", module: "settings" },
      { label: "Message data export", module: "reports" }
    ]
  },
  {
    key: "meetings",
    title: "Meetings",
    rows: [
      { label: "Unlimited meetings", module: "video", access: "CONFERENCING" },
      { label: "Number of participants", module: "video" },
      { label: "Maximum meeting length", module: "video" },
      { label: "HD video and audio", module: "video" },
      { label: "Desktop and mobile screen sharing", module: "video", access: "SCREEN_SHARING" },
      { label: "Personal meeting ID", module: "video" },
      { label: "Join from the browser, no download", module: "video" },
      { label: "Meeting dial-in (PSTN)", gap: true },
      { label: "Telephone dial-in", gap: true },
      { label: "Desktop and mobile apps", module: "video" },
      { label: "Audio recordings", module: "video", access: "RECORDING" },
      { label: "Screen and video recordings", module: "video", access: "RECORDING" },
      { label: "Large meetings", addon: "large_meeting" },
      { label: "In-meeting chat", module: "video", access: "CHAT" },
      { label: "Waiting room", gap: true },
      { label: "Whiteboarding", gap: true },
      { label: "Schedule from your calendar", gap: true },
      { label: "Virtual backgrounds", gap: true },
      { label: "Meeting room devices", addon: "room_device" }
    ]
  },
  {
    key: "built_in_ai_analytics",
    title: "Built-in AI and analytics",
    rows: [
      { label: "Real-time call transcription", module: "advance_call_management", access: "TRANSCRIPTION", addon: "ai" },
      { label: "Meeting transcription", module: "video", access: "TRANSCRIPTION", addon: "ai" },
      { label: "Voicemail transcription", gap: true },
      { label: "Real-time analytics and reporting", module: "reports" },
      { label: "Call quality reports", module: "monitoring" }
    ]
  },
  {
    key: "integrated_apps_and_apis",
    title: "Integrated apps and APIs",
    rows: [
      { label: "Google Workspace", gap: true },
      { label: "Salesforce", gap: true },
      { label: "Open APIs and webhooks", gap: true },
      { label: "Identity-provider connectors", gap: true },
      { label: "Microsoft Teams", gap: true },
      { label: "HubSpot", module: "integration", access: "HUBSPOT" },
      { label: "ServiceNow", gap: true },
      { label: "Zapier", gap: true },
      { label: "Zendesk", gap: true },
      { label: "Slack", gap: true },
      { label: "Zoho", module: "integration", access: "ZOHO" }
    ]
  },
  {
    key: "security",
    title: "Security",
    rows: [
      { label: "User management", module: "account_setting" },
      { label: "Admin portal", module: "account_setting" },
      { label: "Single sign-on (SAML)", always: true },
      { label: "HIPAA / BAA compliance", gap: true },
      { label: "Locked meeting rooms", gap: true }
    ]
  }
];
var SUPPORT_PARITY_SECTIONS = [
  {
    key: "contact_centre",
    title: "The contact centre",
    rows: [
      { label: "Inbound voice with call routing", module: "phone_system_action" },
      { label: "Automatic call distribution", module: "phone_system_action", access: "QUEUE" },
      { label: "IVR menus", module: "phone_system_action", access: "IVR" },
      { label: "Skills-based routing", module: "phone_system_action", access: "QUEUE" },
      { label: "Departments", module: "phone_system_action", access: "DEPARTMENT" },
      { label: "Inbound and outbound on one seat", module: "advance_call_management" },
      { label: "Call transfer and merge", module: "advance_call_management", access: "TRANSFER" },
      { label: "Call recording", module: "advance_call_management", access: "RECORDING" },
      { label: "Video calls", module: "video", access: "CONFERENCING" },
      { label: "Seat minimum", field: "min_seats" }
    ]
  },
  {
    key: "supervising",
    title: "Supervising and quality",
    rows: [
      { label: "Live interaction monitoring", module: "monitoring" },
      { label: "Listen in on a call", module: "monitoring_features", access: "LISTEN" },
      { label: "Whisper to the agent", module: "monitoring_features", access: "WHISPER" },
      { label: "Barge into a call", module: "monitoring_features", access: "BARGE" },
      { label: "Take the call over", module: "monitoring_features", access: "INTERCEPT" },
      { label: "Live and historical reports", module: "reports" },
      { label: "Manual QA scorecards", gap: true },
      { label: "AI scorecards, scored automatically", gap: true }
    ]
  },
  {
    key: "centre_ai",
    title: "AI",
    rows: [
      { label: "AI call summaries", module: "advance_call_management", access: "REALTIME" },
      { label: "Call transcription", module: "advance_call_management", access: "TRANSCRIPTION", addon: "ai" },
      { label: "Moments - keyword and phrase tracking", module: "monitoring" },
      { label: "Custom moments", gap: true },
      { label: "AI chat agent", module: "ai", access: "CHAT" },
      { label: "AI voice agent", module: "ai", access: "VOICE" },
      { label: "Real-time sentiment", module: "ai" },
      { label: "Workflow automation", module: "ai" },
      { label: "AI live assist for agents", gap: true },
      { label: "AI speech coaching", gap: true },
      { label: "AI-scored customer satisfaction", gap: true },
      { label: "Predictive analytics", gap: true }
    ]
  },
  {
    key: "centre_channels",
    title: "Channels",
    rows: [
      { label: "Voice", module: "advance_call_management" },
      { label: "SMS and MMS", module: "messages", access: "SMS" },
      { label: "Team messaging", module: "chat", access: "TEAM_MESSAGE" },
      { label: "Web chat", module: "ai", access: "CHAT" },
      { label: "WhatsApp", module: "omni_channel", access: "WHATSAPP" },
      { label: "Facebook Messenger", module: "omni_channel", access: "FACEBOOK" },
      { label: "Instagram", module: "omni_channel", access: "INSTAGRAM" },
      { label: "Telegram", module: "omni_channel", access: "TELEGRAM" }
    ]
  },
  {
    key: "centre_admin",
    title: "Integrations, security and admin",
    rows: [
      { label: "HubSpot", module: "integration", access: "HUBSPOT" },
      { label: "Zoho", module: "integration", access: "ZOHO" },
      { label: "Zapier", module: "integration", access: "ZAPIER" },
      { label: "User management and admin portal", module: "account_setting" },
      { label: "Sites", module: "account_setting", access: "SITE" },
      { label: "Single sign-on (SAML)", always: true },
      { label: "Calling rates and billing", module: "billing" }
    ]
  }
];
var AI_PARITY_SECTIONS = [
  {
    key: "ai_agent",
    title: "What the agent does",
    rows: [
      { label: "Answers web chat on its own", module: "ai", access: "CHAT" },
      { label: "Answers phone calls on its own", module: "ai", access: "VOICE" },
      { label: "Hands the conversation over to a person", module: "ai" },
      { label: "Guardrails for what it may say and do", module: "ai" },
      { label: "Scripted scenarios it follows", module: "ai" },
      { label: "Try it in a playground before you launch it", module: "ai" },
      { label: "Charged only when the AI takes a real action", gap: true },
      { label: "A prepaid credit pool shared across every channel", gap: true }
    ]
  },
  {
    key: "ai_knowledge",
    title: "What it knows, and what it can do",
    rows: [
      { label: "Answers from documents you upload", module: "ai" },
      { label: "Answers from FAQs you write", module: "ai" },
      { label: "Answers from your website, crawled for you", module: "ai" },
      { label: "Connect your own business apps, each with your account", module: "ai" },
      { label: "Custom actions you define yourself", module: "ai" }
    ]
  },
  {
    key: "ai_channels",
    title: "Where it answers",
    rows: [
      { label: "A chat widget on your own website", module: "ai", access: "CHAT" },
      { label: "One of your own phone numbers", module: "virtual_numbers" },
      { label: "WhatsApp, answered by the AI", gap: true },
      { label: "Facebook and Instagram, answered by the AI", gap: true },
      { label: "Telegram, answered by the AI", gap: true },
      { label: "SMS, answered by the AI", gap: true },
      { label: "Email, answered by the AI", gap: true }
    ]
  },
  {
    key: "ai_charges",
    title: "What you are charged for",
    rows: [
      /* Each allowance names the flag it is an allowance FOR. Without that, a
         quoted plan with no voice on it still prints "As agreed" against AI
         voice minutes - an offer to negotiate minutes on a runtime that has
         not carried a call since August. Naming the flag makes the row a dash
         until somebody switches voice on in the record, and the same one
         sentence covers the day it comes back. */
      { label: "AI voice minutes included", count: "ai_call_free_minutes", module: "ai", access: "VOICE" },
      { label: "Each further voice minute", rate: "ai_call_rate", unit: "a minute", module: "ai", access: "VOICE" },
      { label: "AI replies included", count: "ai_message_free_reply", module: "ai", access: "CHAT" },
      { label: "Each further reply", rate: "ai_message_rate", unit: "a reply", module: "ai", access: "CHAT" },
      { label: "Spending stops when your balance runs out", module: "billing" }
    ]
  },
  {
    key: "ai_reporting",
    title: "Seeing what it did",
    rows: [
      { label: "Every conversation kept and searchable", module: "ai" },
      { label: "Conversation analytics", module: "ai" },
      { label: "The AI scores each conversation for satisfaction", gap: true }
    ]
  }
];
var sectionsForProduct = (product) => product === "SUPPORT" || product === "CX" ? SUPPORT_PARITY_SECTIONS : product === "AI" ? AI_PARITY_SECTIONS : PARITY_SECTIONS;
var blobOf = (v) => v && typeof v === "object" ? v : {};
var moduleBlob = (plan, key) => blobOf(blobOf(plan.features?.plan_features)[key]);
var seatCell = (plan, field) => {
  const raw = plan[field];
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return { kind: "text", text: String(n) };
  return { kind: "text", text: billingModelOf(plan) === "QUOTE" ? "As agreed" : "1" };
};
var NONE = { kind: "none" };
var column = (plan, field) => {
  const raw = plan[field];
  if (raw === null || raw === void 0 || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};
var countText = (plan, field) => {
  const n = column(plan, field);
  if (n === null || n <= 0) return NONE;
  return { kind: "text", text: n >= 999999 ? "Unlimited" : n.toLocaleString("en-US") };
};
var rateText = (plan, field, unit) => {
  const n = column(plan, field);
  if (n === null || n <= 0) return NONE;
  const amount = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return { kind: "text", text: `$${amount}${unit ? ` ${unit}` : ""}` };
};
var negotiable = (plan, cell) => cell.kind === "none" && billingModelOf(plan) === "QUOTE" ? { kind: "text", text: "As agreed" } : cell;
var allowance = (row, plan, cell) => {
  if (row.module && !includedIn(row, plan)) return NONE;
  return negotiable(plan, cell);
};
var includedIn = (row, plan) => {
  if (row.gap || !row.module) return false;
  const mod = moduleBlob(plan, row.module);
  if (!Object.keys(mod).length || mod.IS_SHOW === false) return false;
  return row.access ? flagOn(blobOf(mod.access)[row.access]) : true;
};
var ownCell = (row, plan) => {
  if (row.always) return { kind: "check" };
  if (row.field) return seatCell(plan, row.field);
  if (row.count) return allowance(row, plan, countText(plan, row.count));
  if (row.rate) return allowance(row, plan, rateText(plan, row.rate, row.unit));
  return includedIn(row, plan) ? { kind: "check" } : { kind: "none" };
};
var withAddon = (row, cell) => cell.kind === "none" && row.addon ? { kind: "text", text: "Add-on" } : cell;
var parityCell = (row, plan) => withAddon(row, ownCell(row, plan));
var buildParity = (plans, cycle, popular, product) => {
  const columns = compareColumns(plans, cycle, popular);
  const from = inheritSources(plans);
  const sections = sectionsForProduct(product).map((section) => {
    const rows = section.rows.map((row, i) => ({
      key: `${section.key}-${i}`,
      label: row.label,
      cells: withInheritedTicks(plans.map((plan) => ownCell(row, plan)), from).map(
        (cell) => withAddon(row, cell)
      )
    }));
    const have = rows.filter((r) => r.cells.some((c) => c.kind !== "none")).length;
    return { key: section.key, title: section.title, rows, have, total: rows.length };
  });
  return { columns, sections };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AI_PARITY_SECTIONS,
  PARITY_SECTIONS,
  SUPPORT_PARITY_SECTIONS,
  buildParity,
  parityCell,
  sectionsForProduct
});
