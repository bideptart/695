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
var pricing_cards_exports = {};
__export(pricing_cards_exports, {
  TALK_TO_SALES_PATH: () => TALK_TO_SALES_PATH,
  UNLIMITED_THRESHOLD: () => UNLIMITED_THRESHOLD,
  bullets: () => bullets,
  costFor: () => costFor,
  ctasFor: () => ctasFor,
  maxSavingPct: () => maxSavingPct,
  money: () => money,
  orderPlans: () => orderPlans,
  popularUuid: () => popularUuid,
  priceView: () => priceView,
  seatLine: () => seatLine,
  signupBase: () => signupBase,
  signupHref: () => signupHref,
  trialDays: () => trialDays
});
module.exports = __toCommonJS(pricing_cards_exports);
const UNLIMITED_THRESHOLD = 999999;
const num = (v) => {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const round2 = (n) => Math.round(n * 100) / 100;
const costFor = (plan, cycle) => (plan.cost || []).find((c) => c && c.type === cycle) || null;
const priceView = (plan, cycle) => {
  const monthlyCost = costFor(plan, "MONTHLY");
  const yearlyCost = costFor(plan, "YEARLY");
  const monthly = num(monthlyCost?.original_price);
  if (monthly === null) return { kind: "quote", reason: "no monthly price on the record" };
  if (monthly < 0) return { kind: "quote", reason: "negative monthly price" };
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
  return { kind: "priced", cycle: "MONTHLY", perMonth: monthly, perYear: null, listPerMonth: null, savePct: null };
};
const maxSavingPct = (plans) => {
  let best = 0;
  for (const p of plans) {
    const v = priceView(p, "YEARLY");
    if (v.kind === "priced" && v.savePct && v.savePct > best) best = v.savePct;
  }
  return best;
};
const money = (n) => Number.isInteger(n) ? `$${n.toLocaleString("en-US")}` : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const seatLine = (plan) => {
  const seats = num(plan.licenses);
  if (seats === null || seats <= 0 || seats >= UNLIMITED_THRESHOLD) return "Unlimited users";
  return `Up to ${seats.toLocaleString("en-US")} user${seats === 1 ? "" : "s"}`;
};
const countryList = (plan) => {
  const names = (plan.call_countries || []).map((c) => c.country_name || c.country_code_iso2 || "").filter(Boolean);
  if (!names.length) return "your country";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} countries`;
};
const bullets = (plan) => {
  const out = [];
  const view = priceView(plan, "MONTHLY");
  const minutes = num(plan.free_calls) ?? 0;
  const texts = num(plan.free_sms) ?? 0;
  const numbers = num(plan.did_count) ?? 0;
  const storage = num(plan.free_storage) ?? 0;
  const credit = num(plan.credits) ?? 0;
  const where = countryList(plan);
  if (view.kind === "free") {
    out.push("No monthly fee, no seat charge");
    out.push(`Pay per number and per minute in ${where}`);
  } else if (minutes >= UNLIMITED_THRESHOLD) {
    out.push(`Unlimited calling in ${where}, per user`);
  } else if (minutes > 0) {
    out.push(`${minutes.toLocaleString("en-US")} calling minutes a month in ${where}, per user`);
  }
  if (texts >= UNLIMITED_THRESHOLD) out.push("Unlimited texts");
  else if (texts > 0) out.push(`${texts.toLocaleString("en-US")} texts a month, per user`);
  if (numbers > 0) out.push(`${numbers} phone number${numbers === 1 ? "" : "s"} included`);
  const types = (plan.did_number_type || []).map((t) => String(t).toLowerCase());
  if (types.length) out.push(`${types.map((t) => t === "toll free" ? "toll-free" : t).join(", ")} numbers`.replace(/^./, (c) => c.toUpperCase()));
  if (storage > 0) out.push(`${storage.toLocaleString("en-US")} GB recording storage`);
  if (credit > 0) out.push(`${money(credit)} calling credit to start`);
  if (view.kind !== "free") out.push("Auto attendant, call routing, voicemail and texting");
  return out;
};
const orderPlans = (plans) => {
  const key = (p) => {
    const v = priceView(p, "MONTHLY");
    if (v.kind === "free") return 0;
    if (v.kind === "priced") return v.perMonth;
    return Number.POSITIVE_INFINITY;
  };
  return [...plans].sort((a, b) => key(a) - key(b));
};
const popularUuid = (plans) => {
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
const trialDays = (plan) => Math.max(0, Math.floor(num(plan.trial_period) ?? 0));
const signupBase = (stored, newFlowByDefault) => {
  if (stored === "on") return "/get-started";
  if (stored === "off") return "/sign-up";
  return newFlowByDefault ? "/get-started" : "/sign-up";
};
const signupHref = (base, planUuid, isTrial) => `${base}?planId=${encodeURIComponent(planUuid)}&isTrial=${isTrial ? "true" : "false"}`;
const TALK_TO_SALES_PATH = "/sign-up?planId=custom&isTrial=false";
const ctasFor = (plan, cycle, base) => {
  const view = priceView(plan, cycle);
  if (view.kind === "quote") return { primary: { label: "Talk to sales", href: TALK_TO_SALES_PATH }, trial: null, note: "Volume pricing, invoicing and a dedicated onboarding team." };
  const days = trialDays(plan);
  const trial = days > 0 ? { label: `Try free for ${days} days`, href: signupHref(base, plan.uuid, true) } : null;
  if (view.kind === "free") return { primary: { label: "Get started", href: signupHref(base, plan.uuid, false) }, trial, note: null };
  return { primary: { label: "Buy now", href: signupHref(base, plan.uuid, false) }, trial, note: trial ? null : "No free trial on this plan." };
};
