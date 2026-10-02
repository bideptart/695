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

// src/lib/addons.ts
var addons_exports = {};
__export(addons_exports, {
  GROUP_LABEL: () => GROUP_LABEL,
  GROUP_ORDER: () => GROUP_ORDER,
  INCLUDED_WITH_PLAN: () => INCLUDED_WITH_PLAN,
  PRICE_NOT_SET: () => PRICE_NOT_SET,
  STATE_LABEL: () => STATE_LABEL,
  addOnCards: () => addOnCards,
  addOnState: () => addOnState,
  addOnsInGroup: () => addOnsInGroup,
  cardFromCatalogue: () => cardFromCatalogue,
  countByState: () => countByState,
  estimateMonthlyCost: () => estimateMonthlyCost,
  findAgentPlan: () => findAgentPlan,
  grantLines: () => grantLines,
  includedLines: () => includedLines,
  priceLine: () => priceLine,
  quantityCeiling: () => quantityCeiling,
  readCatalogue: () => readCatalogue,
  userLicenceView: () => userLicenceView
});
module.exports = __toCommonJS(addons_exports);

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
var productOf = (plan) => {
  const raw = String(plan.product_line || "").trim().toUpperCase();
  return PRODUCT_ORDER.includes(raw) ? raw : "BUSINESS";
};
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

// src/lib/plan-catalogue.ts
var UNLIMITED_STORED_THRESHOLD = 999999999;
var storedAllowanceIsUnlimited = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= UNLIMITED_STORED_THRESHOLD;
};
var describeStoredAllowance = (value, unit) => {
  if (value === null || value === void 0 || value === "") return "Not available yet";
  if (storedAllowanceIsUnlimited(value)) return `Unlimited ${unit}`;
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toLocaleString()} ${unit}` : "Not available yet";
};

// src/lib/billing-money.ts
var knownNumber = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};
var roundMoney = (amount) => Math.round((amount + Number.EPSILON) * 100) / 100;

// src/lib/addons.ts
var GROUP_LABEL = {
  seat: { title: "Per user licence", blurb: "Bought for each seat, and billed under that seat." },
  number: { title: "Per number", blurb: "Bought for each number or line, and billed with the plan." },
  account: { title: "For the whole account", blurb: "Not tied to a seat or a number." }
};
var GROUP_ORDER = ["seat", "number", "account"];
var estimateMonthlyCost = (addOn, used) => {
  if (addOn.monthlyPrice === void 0) return null;
  const base = addOn.monthlyPrice;
  const allowance = addOn.included ?? 0;
  const rate = addOn.overageRate ?? 0;
  const consumed = Number.isFinite(used) ? Math.max(0, used) : 0;
  const overUnits = Math.max(0, consumed - allowance);
  const overage = Math.round(overUnits * rate * 100) / 100;
  return { total: Math.round((base + overage) * 100) / 100, base, overage, overUnits };
};
var words = (value) => String(value ?? "").trim();
var parseGrants = (value) => {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
};
var readCatalogue = (response) => {
  const r = response;
  const list = r?.data?.data?.result?.addons ?? r?.data?.result?.addons ?? r?.result?.addons ?? r?.addons;
  if (!Array.isArray(list)) return null;
  const seen = /* @__PURE__ */ new Set();
  const rows = [];
  for (const raw of list) {
    const id = words(raw?.id ?? raw?.addon_key).toLowerCase();
    if (!id || !words(raw?.name) || seen.has(id)) continue;
    seen.add(id);
    const max = knownNumber(raw?.max_qty);
    rows.push({
      id,
      name: words(raw.name),
      price: knownNumber(raw?.price),
      setupFee: knownNumber(raw?.setup_fee),
      per: words(raw?.per),
      maxQty: max !== null && max > 0 ? Math.floor(max) : null,
      purchasable: raw?.purchasable === true || raw?.purchasable === 1,
      reason: words(raw?.reason) || null,
      grants: parseGrants(raw?.grants),
      includedWithPlan: raw?.included === true
    });
  }
  return rows;
};
var grantLines = (grants) => {
  const lines = [];
  const minutes = knownNumber(grants?.intl_pool_minutes);
  if (minutes !== null && minutes > 0) {
    lines.push({
      label: "What each one adds",
      text: `${minutes.toLocaleString("en-US")} international landline minutes a month, added to the pool the account shares.`
    });
  }
  return lines;
};
var PROSE = {
  international: {
    summary: "More international landline minutes, on top of what your plan includes.",
    replaces: "Replaces per-minute charges for landline calls to the countries your plan already covers.",
    featureKey: "calling_rates",
    detail: [
      "Adds to the pooled international minutes your plan includes; the pool is shared across the account.",
      "Past the pool, calls carry on at the per-country rate on the destinations page rather than being blocked.",
      "Unused minutes do not carry over to the following month."
    ]
  },
  "ai-copilot": {
    summary: "Transcripts, summaries and sentiment on your own calls.",
    replaces: "Replaces writing up calls by hand.",
    featureKey: "ai"
  },
  "screen-capture": {
    summary: "Record the agent's screen alongside the call.",
    replaces: "Replaces asking an agent what was on their screen when a call went wrong."
    /* No featureKey: the platform reports no flag of its own for screen capture,
       so the card says it cannot tell rather than borrowing the monitoring flag. */
  },
  "toll-free": {
    summary: "A number that costs your callers nothing to ring.",
    replaces: "Replaces callers paying to reach you."
  },
  "extra-number": {
    summary: "Another number on the same account.",
    replaces: "Replaces sharing one number across a whole team.",
    featureKey: "virtual_numbers"
  },
  "spam-watch": {
    summary: "Watch whether your numbers get flagged, and get them cleared.",
    replaces: "Replaces finding out your number is flagged when nobody answers it any more."
  },
  fax: {
    summary: "Send and receive fax from the portal, on a number of its own.",
    replaces: "Replaces a physical fax line.",
    group: "number",
    detail: [
      "A fax line is its own number, for fax only, and belongs to one person. Their faxes arrive in their Inbox.",
      "A licence is used when a line is added and is spare again when that line is released. It is billed whether or not it is in use; once stopped it ends with the period.",
      "Each line has its own pages each month. They are not shared between lines, and pages beyond them are charged per page."
    ]
  },
  storage: {
    summary: "More room for recordings beyond what the plan includes.",
    replaces: "Replaces deleting old recordings to make room.",
    group: "account"
  },
  compliance: {
    summary: "Brand and campaign registration so your texts get delivered.",
    replaces: "Replaces texts that never arrive because the carrier filtered them.",
    group: "account"
  },
  "room-device": {
    summary: "A licence for a phone in a meeting room.",
    replaces: "Replaces a personal seat sitting in a meeting room.",
    group: "account"
  },
  "large-meeting": {
    summary: "Meetings larger than your plan allows.",
    replaces: "Replaces a separate webinar subscription.",
    group: "account"
  }
};
var groupOf = (per) => {
  const unit = per.trim().toLowerCase();
  if (unit === "seat" || unit === "user") return "seat";
  if (unit === "number" || unit === "line") return "number";
  return "account";
};
var billingOf = (row) => {
  if (row.includedWithPlan) return "Included with your plan.";
  return row.per ? `Charged per ${row.per}, each month.` : "Charged each month.";
};
var cardFromCatalogue = (row) => {
  const prose = PROSE[row.id];
  return {
    id: row.id,
    name: row.name,
    summary: prose?.summary ?? "",
    replaces: prose?.replaces ?? "",
    billing: billingOf(row),
    group: prose?.group ?? groupOf(row.per),
    source: { kind: "catalogue", id: row.id },
    featureKey: prose?.featureKey,
    detail: prose?.detail,
    /* 0 is what an unset price looks like in a catalogue (see `priceLine`), so
       it is carried as "no price" and never as a figure. */
    monthlyPrice: row.price !== null && row.price > 0 ? row.price : void 0,
    per: row.per || void 0,
    setupFee: row.setupFee !== null && row.setupFee > 0 ? row.setupFee : void 0,
    purchasable: row.purchasable,
    reason: row.reason,
    maxQty: row.maxQty,
    includedWithPlan: row.includedWithPlan || void 0,
    grants: row.id === "fax" ? [] : grantLines(row.grants)
  };
};
var AGENT_CARDS = [
  {
    id: "ai_voice",
    tier: "AI voice agent",
    summary: "An AI voice that answers and speaks to callers, sold as a licence of its own.",
    replaces: "Replaces somebody having to pick up simply to find out what a caller wants.",
    allowance: { includedField: "ai_call_free_minutes", rateField: "ai_call_rate", unit: "minutes" },
    /* No featureKey on purpose. This is bought separately from AI copilot and
       the platform reports no flag of its own for it. */
    detail: [
      "Past the included minutes it keeps working, and each further minute is charged at the rate shown.",
      "Every minute costs real money to run - speech recognition, the model and the voice - so the rate covers that rather than being set to look cheap."
    ]
  },
  {
    id: "ai_chat",
    tier: "AI chat agent",
    summary: "An AI that answers web chat and messaging on its own, sold as a licence of its own.",
    replaces: "Replaces somebody answering the same twenty questions all day.",
    allowance: { includedField: "ai_message_free_reply", rateField: "ai_message_rate", unit: "replies" },
    detail: ["Past the included replies it keeps answering, and each further reply is charged at the rate shown."]
  }
];
var findAgentPlan = (planRows, tier) => {
  const rows = Array.isArray(planRows) ? planRows : [];
  const wanted = tier.trim().toLowerCase();
  return rows.find((row) => productOf(row) === "AI" && String(row?.tier ?? "").trim().toLowerCase() === wanted) ?? rows.find((row) => productOf(row) === "AI" && String(row?.plan_name ?? "").trim().toLowerCase() === wanted) ?? null;
};
var cardFromPlan = (agent, plan) => {
  const view = priceView(plan, "MONTHLY");
  const included = knownNumber(plan?.[agent.allowance.includedField]);
  const rate = knownNumber(plan?.[agent.allowance.rateField]);
  return {
    id: agent.id,
    name: String(plan?.plan_name ?? "").trim() || agent.tier,
    summary: agent.summary,
    replaces: agent.replaces,
    billing: "Bought per seat, monthly, as a licence of its own.",
    group: "seat",
    source: { kind: "plan", tier: agent.tier, allowance: agent.allowance },
    detail: agent.detail,
    monthlyPrice: view.kind === "priced" ? view.perMonth : void 0,
    per: "seat",
    /* A plan is bought on the Plan screen, not through the add-on purchase. */
    purchasable: false,
    reason: null,
    maxQty: null,
    included: included ?? void 0,
    includedUnit: agent.allowance.unit,
    overageRate: rate ?? void 0
  };
};
var addOnCards = (catalogue, planRows) => {
  const fromCatalogue = (catalogue ?? []).map(cardFromCatalogue);
  const taken = new Set(fromCatalogue.map((card) => card.id));
  const agents = AGENT_CARDS.map((agent) => ({ agent, plan: findAgentPlan(planRows, agent.tier) })).filter(({ agent, plan }) => plan && !taken.has(agent.id)).map(({ agent, plan }) => cardFromPlan(agent, plan));
  return [...fromCatalogue, ...agents];
};
var addOnsInGroup = (addOns, group) => addOns.filter((addOn) => addOn.group === group);
var addOnState = (features, addOn, held = null) => {
  if (addOn.includedWithPlan) return "included";
  if (held !== null && held > 0) return "included";
  if (!addOn.featureKey) {
    return held === 0 && addOn.purchasable && addOn.source.kind === "catalogue" ? "not-included" : "unknown";
  }
  if (!features || typeof features !== "object") return "unknown";
  const node = features[addOn.featureKey];
  if (node === void 0 || node === null) return "not-included";
  if (typeof node === "boolean") return node ? "included" : "not-included";
  if (typeof node === "object") {
    const shown = node.IS_SHOW;
    if (shown === void 0) return "included";
    return shown ? "included" : "not-included";
  }
  return "unknown";
};
var STATE_LABEL = {
  included: "On your plan",
  "not-included": "Not on your plan",
  /* Never "no" when the truth is "we do not know". */
  unknown: "Cannot tell from your plan"
};
var countByState = (features, addOns, heldOf = () => null) => {
  const counts = { included: 0, notIncluded: 0, unknown: 0 };
  addOns.forEach((addOn) => {
    const state = addOnState(features, addOn, heldOf(addOn.id));
    if (state === "included") counts.included += 1;
    else if (state === "not-included") counts.notIncluded += 1;
    else counts.unknown += 1;
  });
  return counts;
};
var PRICE_NOT_SET = "Price not set";
var INCLUDED_WITH_PLAN = "Included with your plan";
var priceLine = (addOn, pricePending = false) => {
  if (addOn.includedWithPlan) return { kind: "words", text: INCLUDED_WITH_PLAN };
  const amount = Number(addOn.monthlyPrice);
  if (addOn.monthlyPrice === void 0 || addOn.monthlyPrice === null || !Number.isFinite(amount) || amount <= 0) {
    return {
      kind: "words",
      text: pricePending && addOn.source.kind === "plan" ? "Loading price\u2026" : PRICE_NOT_SET
    };
  }
  return { kind: "money", amount, per: addOn.per ? `${addOn.per} a month` : "month" };
};
var quantityCeiling = (maxQty) => {
  const max = knownNumber(maxQty);
  return max !== null && max > 0 ? Math.floor(max) : null;
};
var INCLUDED_FIELDS = [
  { field: "free_calls", label: "Domestic calling", unit: "minutes", perSeat: true },
  { field: "free_sms", label: "Text messages", unit: "texts", perSeat: true },
  { field: "intl_pool_minutes", label: "International landline minutes, pooled", unit: "minutes", perSeat: true },
  { field: "ai_message_free_reply", label: "AI replies", unit: "replies", perSeat: true },
  { field: "ai_call_free_minutes", label: "AI voice minutes", unit: "minutes", perSeat: true },
  { field: "free_storage", label: "Recording storage", unit: "GB", perSeat: false }
];
var present = (value) => value !== null && value !== void 0 && value !== "";
var includedLines = (planRecord) => INCLUDED_FIELDS.filter((entry) => present(planRecord?.[entry.field])).map((entry) => ({
  label: entry.label,
  detail: `${describeStoredAllowance(planRecord[entry.field], entry.unit)} ${entry.perSeat ? "with each seat" : "on the account"}, each month.`,
  nested: true,
  amount: null
}));
var userLicenceView = (input) => {
  const record = input.planRecord ?? null;
  const detail = input.planDetail ?? {};
  const planName = String(record?.plan_name ?? detail?.plan_name ?? "").trim() || "Current plan";
  const seats = knownNumber(input.seats);
  let rate = null;
  let rateNote = null;
  if (!record) {
    rateNote = "Your plan could not be matched to a plan on the list, so the seat price is not shown.";
  } else {
    const view = priceView(record, "MONTHLY");
    if (view.kind === "priced") rate = view.perMonth;
    else if (view.kind === "free") rate = 0;
    else rateNote = "This plan is priced on a quote, so there is no list price per seat.";
  }
  const monthly = seats !== null && rate !== null ? roundMoney(seats * rate) : null;
  const billedYearly = knownNumber(detail?.plan_duration) === 12;
  const lines = [
    {
      label: seats !== null ? `${planName} \u2014 ${seats} ${seats === 1 ? "seat" : "seats"}` : planName,
      detail: rate !== null && seats !== null ? `${seats} \xD7 $${rate.toFixed(2)} a seat, a month${billedYearly ? " at list price; this account is billed yearly" : ""}.` : void 0,
      qty: seats,
      rate,
      amount: monthly
    },
    ...includedLines(record)
  ];
  return { planName, seats, rate, rateNote, monthly, billedYearly, lines };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GROUP_LABEL,
  GROUP_ORDER,
  INCLUDED_WITH_PLAN,
  PRICE_NOT_SET,
  STATE_LABEL,
  addOnCards,
  addOnState,
  addOnsInGroup,
  cardFromCatalogue,
  countByState,
  estimateMonthlyCost,
  findAgentPlan,
  grantLines,
  includedLines,
  priceLine,
  quantityCeiling,
  readCatalogue,
  userLicenceView
});
