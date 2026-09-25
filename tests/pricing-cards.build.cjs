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

// src/lib/pricing-cards.ts
var pricing_cards_exports = {};
__export(pricing_cards_exports, {
  PRICING_TABS: () => PRICING_TABS,
  PRODUCT_BLURB: () => PRODUCT_BLURB,
  PRODUCT_NAME: () => PRODUCT_NAME,
  PRODUCT_NOTE: () => PRODUCT_NOTE,
  PRODUCT_ORDER: () => PRODUCT_ORDER,
  PRODUCT_SLUG: () => PRODUCT_SLUG,
  QUOTE_BULLETS: () => QUOTE_BULLETS,
  TALK_TO_SALES_PATH: () => TALK_TO_SALES_PATH,
  UNLIMITED_THRESHOLD: () => UNLIMITED_THRESHOLD,
  adminBullets: () => adminBullets,
  billingModelOf: () => billingModelOf,
  bullets: () => bullets,
  cardColumns: () => cardColumns,
  cardTitle: () => cardTitle,
  costFor: () => costFor,
  ctasFor: () => ctasFor,
  describeRungCollision: () => describeRungCollision,
  enterpriseCard: () => enterpriseCard,
  initialProduct: () => initialProduct,
  maxSavingPct: () => maxSavingPct,
  minSeats: () => minSeats,
  minSeatsLine: () => minSeatsLine,
  money: () => money,
  orderPlans: () => orderPlans,
  planIsActive: () => planIsActive,
  plansForProduct: () => plansForProduct,
  poolLine: () => poolLine,
  poolSize: () => poolSize,
  popularUuid: () => popularUuid,
  priceCadence: () => priceCadence,
  priceView: () => priceView,
  pricingTabsFor: () => pricingTabsFor,
  productFromSlug: () => productFromSlug,
  productOf: () => productOf,
  publicTabName: () => publicTabName,
  publicTabSlug: () => publicTabSlug,
  rungCollisions: () => rungCollisions,
  seatLine: () => seatLine,
  shownOnPricing: () => shownOnPricing,
  showsBillingSwitch: () => showsBillingSwitch,
  showsPriceList: () => showsPriceList,
  signupBase: () => signupBase,
  signupHref: () => signupHref,
  tierBadge: () => tierBadge,
  tierLabel: () => tierLabel,
  trialDays: () => trialDays,
  visibleProducts: () => visibleProducts,
  withEnterprise: () => withEnterprise
});
module.exports = __toCommonJS(pricing_cards_exports);
var PRODUCT_ORDER = ["BUSINESS", "SELL", "CX", "SUPPORT", "AI"];
var PRICING_TABS = ["BUSINESS", "SELL", "CX", "AI"];
var PRODUCT_NAME = {
  BUSINESS: "Business phone",
  CX: "Support",
  SUPPORT: "Contact centre",
  SELL: "Sell",
  AI: "AI agents"
};
var PRODUCT_BLURB = {
  BUSINESS: "Calls, texts and meetings for the whole company, on any device.",
  CX: "A contact centre for a team whose job is answering customers, with an AI chat agent from Advanced up.",
  SUPPORT: "Queues, routing and live coaching for a team that answers customers.",
  SELL: "Work an outbound list, keep the talking time, and log every outcome.",
  /* Chat only, on purpose. The voice half of this product has not carried a
     call since 26 August and the switch it needs has no credentials on the
     host, so "answers calls" is a sentence we cannot stand behind today. The
     moment the voice runtime is provably back, the missing clause goes back
     in here and the `ai.VOICE` row in the comparison is flipped on in the
     record - one word here, one flag there, no new mechanism. */
  AI: "An agent that answers your web chat on its own, from your own documents, and hands over to a person when it should."
};
var PRODUCT_NOTE = {
  AI: "Priced on a quote. We agree the minutes and replies included up front, and past them the meter charges the rate in your contract."
};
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
var productFromSlug = (slug) => (slug ? SLUG_TO_PRODUCT[String(slug).trim().toLowerCase()] : null) || null;
var productOf = (plan) => {
  const raw = String(plan.product_line || "").trim().toUpperCase();
  return PRODUCT_ORDER.includes(raw) ? raw : "BUSINESS";
};
var billingModelOf = (plan) => {
  const raw = String(plan.billing_model || "").trim().toUpperCase();
  return raw === "POOL" || raw === "QUOTE" ? raw : "PER_SEAT";
};
var shownOnPricing = (plan) => plan.show_on_pricing === void 0 || plan.show_on_pricing === null || Number(plan.show_on_pricing) === 1 || plan.show_on_pricing === true;
var adminBullets = (plan) => Array.isArray(plan.pricing_bullets) ? plan.pricing_bullets.map((b) => String(b || "").trim()).filter(Boolean).slice(0, 8) : [];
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
var maxSavingPct = (plans) => {
  let best = 0;
  for (const p of plans) {
    const v = priceView(p, "YEARLY");
    if (v.kind === "priced" && v.savePct && v.savePct > best) best = v.savePct;
  }
  return best;
};
var showsBillingSwitch = (plans) => plans.some((p) => priceView(p, "MONTHLY").kind === "priced");
var money = (n) => Number.isInteger(n) ? `$${n.toLocaleString("en-US")}` : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
var seatLine = (plan) => {
  if (billingModelOf(plan) === "POOL") return poolLine(plan) || "A shared monthly allowance";
  if (billingModelOf(plan) === "QUOTE") return "Sized with you";
  const seats = num(plan.licenses);
  if (seats === null || seats <= 0 || seats >= UNLIMITED_THRESHOLD) return "Unlimited users";
  return `Up to ${seats.toLocaleString("en-US")} user${seats === 1 ? "" : "s"}`;
};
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
var minSeats = (plan) => {
  if (billingModelOf(plan) !== "PER_SEAT") return 1;
  const n = num(plan.min_seats);
  return n !== null && n > 1 ? Math.floor(n) : 1;
};
var minSeatsLine = (plan) => {
  const n = minSeats(plan);
  return n > 1 ? `From ${n.toLocaleString("en-US")} users` : null;
};
var priceCadence = (plan, view) => {
  if (view.kind === "quote") return "Priced for your team, on a quote";
  const per = billingModelOf(plan) === "PER_SEAT" ? "per user / month" : "a month";
  if (view.kind === "free") return `${per}, pay as you go`;
  return view.cycle === "YEARLY" ? `${per}, billed annually (${money(view.perYear ?? 0)} a year)` : `${per}, billed monthly`;
};
var countryList = (plan) => {
  const names = (plan.call_countries || []).map((c) => c.country_name || c.country_code_iso2 || "").filter(Boolean);
  if (!names.length) return "your country";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} countries`;
};
var QUOTE_BULLETS = {
  BUSINESS: [
    "Everything in the plans beside it, without the seat ceiling",
    "Volume pricing, invoicing and a signed agreement",
    "A named contact for onboarding and support"
  ],
  /* The AI lines, and what each one is standing on:
       documents/FAQs/website - src/pages/admin-settings/captain/documents.tsx
         and faqs.tsx, both against the live captain-api, plus the site crawl
         at /api/ai/chat-agent/site-crawl;
       your own apps - the connector catalogue, answered live and unauthenticated
         at /captain-api/api/captain/composio/categories, wired in actions.tsx,
         tool-wizard.tsx and toolkit-detail.tsx. "each with your own account"
         rather than "works with hundreds of apps", because every one of them
         still needs its own connection before it does anything;
       minutes and replies - ai_call_free_minutes / ai_call_rate and
         ai_message_free_reply / ai_message_rate, which the server draws down
         and then charges against the wallet, refusing with 402 when it cannot.
     Deliberately absent: answering calls, Telegram, recording and transcripts,
     and the word "credits". Each of those is either a runtime we cannot prove
     is up or a meter we do not have. */
  AI: [
    "An agent set up on your own documents, FAQs and website",
    "Connected to your own business apps, each with your own account",
    "Included minutes and replies agreed up front, then metered at your contract rate",
    "Volume pricing, invoicing and a named contact for setup"
  ]
};
var bullets = (plan) => {
  const own = adminBullets(plan);
  if (own.length) return own;
  const model = billingModelOf(plan);
  if (model === "QUOTE") return QUOTE_BULLETS[productOf(plan)] || QUOTE_BULLETS.BUSINESS;
  const out = [];
  const view = priceView(plan, "MONTHLY");
  const pool = poolLine(plan);
  if (pool) out.push(`${pool.charAt(0).toUpperCase()}${pool.slice(1)}, shared across the company`);
  const minutes = num(plan.free_calls) ?? 0;
  const texts = num(plan.free_sms) ?? 0;
  const numbers = num(plan.did_count) ?? 0;
  const storage = num(plan.free_storage) ?? 0;
  const credit = num(plan.credits) ?? 0;
  const where = countryList(plan);
  const perUser = model === "PER_SEAT" ? ", per user" : "";
  if (view.kind === "free") {
    out.push("No monthly fee, no seat charge");
    out.push(`Pay per number and per minute in ${where}`);
  } else if (minutes >= UNLIMITED_THRESHOLD) {
    out.push(`Unlimited calling in ${where}${perUser}`);
  } else if (minutes > 0) {
    out.push(`${minutes.toLocaleString("en-US")} calling minutes a month in ${where}${perUser}`);
  }
  if (texts >= UNLIMITED_THRESHOLD) out.push("Unlimited texts");
  else if (texts > 0) out.push(`${texts.toLocaleString("en-US")} texts a month${perUser}`);
  if (numbers > 0) out.push(`${numbers} phone number${numbers === 1 ? "" : "s"} included`);
  const types = (plan.did_number_type || []).map((t) => String(t).toLowerCase());
  if (types.length) out.push(`${types.map((t) => t === "toll free" ? "toll-free" : t).join(", ")} numbers`.replace(/^./, (c) => c.toUpperCase()));
  if (storage > 0) out.push(`${storage.toLocaleString("en-US")} GB recording storage`);
  if (credit > 0) out.push(`${money(credit)} calling credit to start`);
  if (view.kind !== "free") out.push("Auto attendant, call routing, voicemail and texting");
  return out;
};
var orderPlans = (plans) => {
  const pos = (p) => {
    const n = Number(p.sort_order);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const rung = (p) => {
    const n = Number(p.tier_rank);
    return Number.isFinite(n) ? n : 0;
  };
  const key = (p) => {
    const v = priceView(p, "MONTHLY");
    if (v.kind === "free") return 0;
    if (v.kind === "priced") return v.perMonth;
    return Number.POSITIVE_INFINITY;
  };
  return plans.filter(shownOnPricing).sort((a, b) => {
    const la = PRODUCT_ORDER.indexOf(productOf(a));
    const lb = PRODUCT_ORDER.indexOf(productOf(b));
    if (la !== lb) return la - lb;
    const ra = rung(a);
    const rb = rung(b);
    if (ra !== rb) return ra - rb;
    const pa = pos(a);
    const pb = pos(b);
    if (pa !== pb) {
      if (pa === 0) return 1;
      if (pb === 0) return -1;
      return pa - pb;
    }
    return key(a) - key(b);
  });
};
var plansForProduct = (plans, product) => orderPlans(plans).filter((p) => productOf(p) === product);
var enterpriseCard = (product) => ({
  uuid: `enterprise-${product.toLowerCase()}`,
  plan_name: "Enterprise",
  description: "For larger teams that buy on a contract rather than a card.",
  billing_model: "QUOTE",
  product_line: product,
  licenses: null,
  cost: null
});
var withEnterprise = (shown, product) => !shown.length || shown.some((p) => billingModelOf(p) === "QUOTE") ? shown : [...shown, enterpriseCard(product)];
var cardColumns = (count, max = 4) => {
  const n = Math.max(1, Math.floor(count || 0));
  const cap = Math.max(1, Math.floor(max));
  if (n <= cap) return n;
  let best = cap;
  let waste = (cap - n % cap) % cap;
  for (let c = cap - 1; c >= 2; c--) {
    const w = (c - n % c) % c;
    if (w < waste) {
      waste = w;
      best = c;
    }
  }
  return best;
};
var NO_PRICE_LIST = ["AI"];
var showsPriceList = (product) => !NO_PRICE_LIST.includes(product);
var pricingTabsFor = (_plans = []) => [...PRICING_TABS];
var visibleProducts = (plans) => {
  const shown = (plans || []).filter(shownOnPricing);
  return pricingTabsFor(plans).filter((p) => shown.some((plan) => productOf(plan) === p));
};
var publicTabName = (line) => line === "CX" || line === "SUPPORT" ? "Support" : PRODUCT_NAME[line];
var publicTabSlug = (line) => line === "SUPPORT" ? "support" : PRODUCT_SLUG[line];
var cardTitle = (plan) => plan.tier ? `${publicTabName(productOf(plan))} ${plan.tier}` : plan.plan_name;
var initialProduct = (productParam, planIdParam, plans) => {
  const available = visibleProducts(plans);
  let asked = productFromSlug(productParam);
  if (asked === "SUPPORT" && !available.includes("SUPPORT") && available.includes("CX")) asked = "CX";
  if (asked && (!available.length || available.includes(asked))) return asked;
  if (planIdParam) {
    const plan = plans.filter(shownOnPricing).find((p) => p.uuid === planIdParam);
    if (plan) {
      const via = productOf(plan);
      if (available.includes(via)) return via;
      if (via === "SUPPORT" && available.includes("CX")) return "CX";
    }
  }
  if (!available.length || available.includes("BUSINESS")) return "BUSINESS";
  return available[0];
};
var popularUuid = (plans) => {
  const flagged = plans.find((p) => Number(p.is_popular) === 1 || p.is_popular === true);
  if (flagged) return flagged.uuid;
  const priced = plans.filter((p) => priceView(p, "MONTHLY").kind === "priced");
  if (!priced.length) return null;
  const withTrial = priced.filter((p) => (num(p.trial_period) ?? 0) > 0);
  const pool = withTrial.length ? withTrial : priced;
  return pool.reduce((best, p) => {
    const t = num(p.trial_period) ?? 0;
    const bt = num(best.trial_period) ?? 0;
    if (t !== bt) return t > bt ? p : best;
    const pv = priceView(p, "MONTHLY");
    const bv = priceView(best, "MONTHLY");
    return pv.kind === "priced" && bv.kind === "priced" && pv.perMonth > bv.perMonth ? p : best;
  }).uuid;
};
var trialDays = (plan) => Math.max(0, Math.floor(num(plan.trial_period) ?? 0));
var signupBase = (stored, newFlowByDefault) => {
  if (stored === "on") return "/get-started";
  if (stored === "off") return "/sign-up";
  return newFlowByDefault ? "/get-started" : "/sign-up";
};
var planIsActive = (plan) => String(plan.status ?? "A").trim().toUpperCase() === "A";
var rungCollisions = (plans) => {
  const buckets = /* @__PURE__ */ new Map();
  for (const plan of plans || []) {
    if (!plan || !plan.uuid) continue;
    if (!planIsActive(plan) || !shownOnPricing(plan)) continue;
    const product = productOf(plan);
    const n = Number(plan.tier_rank);
    const rank = Number.isFinite(n) ? Math.floor(n) : 0;
    const key = `${product}#${rank}`;
    const bucket = buckets.get(key) || { product, rank, plans: [] };
    bucket.plans.push({ uuid: plan.uuid, name: String(plan.plan_name || "").trim() });
    buckets.set(key, bucket);
  }
  return [...buckets.values()].filter((b) => b.plans.length > 1).sort(
    (a, b) => PRODUCT_ORDER.indexOf(a.product) - PRODUCT_ORDER.indexOf(b.product) || a.rank - b.rank
  );
};
var describeRungCollision = (clash) => `${clash.plans.map((p) => `"${p.name}"`).join(" and ")} are both at position ${clash.rank} in the ${PRODUCT_NAME[clash.product]} line. Give one of them a different tier rank.`;
var signupHref = (base, planUuid, isTrial) => `${base}?planId=${encodeURIComponent(planUuid)}&isTrial=${isTrial ? "true" : "false"}`;
var TALK_TO_SALES_PATH = "/sign-up?planId=custom&isTrial=false";
var salesLed = (v) => v === true || v === 1 || v === "1" || String(v).toLowerCase() === "true";
var ctasFor = (plan, cycle, base) => {
  const view = priceView(plan, cycle);
  if (view.kind === "quote") return { primary: { label: "Talk to sales", href: TALK_TO_SALES_PATH }, trial: null, note: null };
  if (plan.catalogue_only || salesLed(plan.sales_led)) return { primary: { label: "Talk to sales", href: TALK_TO_SALES_PATH }, trial: null, note: null };
  const days = trialDays(plan);
  const trial = days > 0 ? { label: `Try free for ${days} days`, href: signupHref(base, plan.uuid, true) } : null;
  if (view.kind === "free") return { primary: { label: "Get started", href: signupHref(base, plan.uuid, false) }, trial, note: null };
  return { primary: { label: "Buy now", href: signupHref(base, plan.uuid, false) }, trial, note: trial ? null : "No free trial on this plan." };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PRICING_TABS,
  PRODUCT_BLURB,
  PRODUCT_NAME,
  PRODUCT_NOTE,
  PRODUCT_ORDER,
  PRODUCT_SLUG,
  QUOTE_BULLETS,
  TALK_TO_SALES_PATH,
  UNLIMITED_THRESHOLD,
  adminBullets,
  billingModelOf,
  bullets,
  cardColumns,
  cardTitle,
  costFor,
  ctasFor,
  describeRungCollision,
  enterpriseCard,
  initialProduct,
  maxSavingPct,
  minSeats,
  minSeatsLine,
  money,
  orderPlans,
  planIsActive,
  plansForProduct,
  poolLine,
  poolSize,
  popularUuid,
  priceCadence,
  priceView,
  pricingTabsFor,
  productFromSlug,
  productOf,
  publicTabName,
  publicTabSlug,
  rungCollisions,
  seatLine,
  shownOnPricing,
  showsBillingSwitch,
  showsPriceList,
  signupBase,
  signupHref,
  tierBadge,
  tierLabel,
  trialDays,
  visibleProducts,
  withEnterprise
});
