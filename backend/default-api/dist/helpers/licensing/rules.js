"use strict";
/* Licensing: the money and date rules, server side.

   A plain-JS PORT of src/lib/licensing/rules.ts (and the parts of
   src/lib/pricing-cards.ts it uses: billingModelOf, costFor, priceView). The
   screens and the server must give the same answer for the same input, so this
   file follows the TypeScript line by line; test/rules-parity.test.cjs runs the
   same cases as rules.test.ts against it. Change one, change the other.

   NO PRICE LIVES HERE. Every figure comes from a plan record (plans.cost) or an
   add-on catalogue row passed in. All money is INTEGER CENTS; all dates are UTC
   calendar days, YYYY-MM-DD. */

/* ------------------------------------------------------- pricing-cards port */

const billingModelOf = (plan) => {
  const raw = String((plan && plan.billing_model) || "").trim().toUpperCase();
  return raw === "POOL" || raw === "QUOTE" ? raw : "PER_SEAT";
};

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const round2 = (n) => Math.round(n * 100) / 100;

const costRows = (plan) => {
  let c = plan && plan.cost;
  if (typeof c === "string") {
    try { c = JSON.parse(c); } catch (e) { c = null; }
  }
  return Array.isArray(c) ? c : [];
};

const costFor = (plan, cycle) => costRows(plan).find((c) => c && c.type === cycle) || null;

/* The same discount rule as pricing-cards priceView and CommonHelper.getPlanCost:
   discount_enabled === true ? discount_price : original_price, per row. */
const priceView = (plan, cycle) => {
  if (billingModelOf(plan) === "QUOTE") return { kind: "quote", reason: "priced on a quote" };
  const monthlyCost = costFor(plan, "MONTHLY");
  const yearlyCost = costFor(plan, "YEARLY");
  const monthlyList = num(monthlyCost && monthlyCost.original_price);
  const monthlyDiscounted = monthlyCost && monthlyCost.discount_enabled ? num(monthlyCost.discount_price) : null;
  const monthly = monthlyDiscounted !== null && monthlyDiscounted > 0 ? monthlyDiscounted : monthlyList;
  if (monthly === null) return { kind: "quote", reason: "no monthly price on the record" };
  if (monthly < 0) return { kind: "quote", reason: "negative monthly price" };
  if (monthlyList !== null && monthlyDiscounted !== null && monthlyDiscounted > monthlyList)
    return { kind: "quote", reason: "discounted month above the list month" };

  const yearList = num(yearlyCost && yearlyCost.original_price);
  const yearDiscounted = yearlyCost && yearlyCost.discount_enabled ? num(yearlyCost.discount_price) : null;
  const yearTotal = yearDiscounted !== null && yearDiscounted > 0 ? yearDiscounted : yearList;

  if (monthly === 0 && (yearTotal === null || yearTotal === 0)) return { kind: "free" };
  if (monthly === 0) return { kind: "quote", reason: "free month with a paid year" };
  if (yearList !== null && yearList > 0) {
    if (yearDiscounted !== null && yearDiscounted > yearList) return { kind: "quote", reason: "discounted year above the list year" };
    if (yearList < monthly) return { kind: "quote", reason: "a year cheaper than a month" };
  }
  if (yearTotal !== null && yearTotal > 0 && yearTotal < monthly)
    return { kind: "quote", reason: "the year charged is cheaper than a month" };

  if (cycle === "YEARLY" && yearTotal !== null && yearTotal > 0) {
    const perMonth = round2(yearTotal / 12);
    const savePct = perMonth < monthly ? Math.round((1 - perMonth / monthly) * 100) : 0;
    return { kind: "priced", cycle: "YEARLY", perMonth, perYear: yearTotal, listPerMonth: savePct > 0 ? monthly : null, savePct: savePct > 0 ? savePct : null };
  }
  const monthSavePct = monthlyList !== null && monthlyList > 0 && monthly < monthlyList ? Math.round((1 - monthly / monthlyList) * 100) : 0;
  return { kind: "priced", cycle: "MONTHLY", perMonth: monthly, perYear: null, listPerMonth: monthSavePct > 0 ? monthlyList : null, savePct: monthSavePct > 0 ? monthSavePct : null };
};

/* ----------------------------------------------------------------- policy */

const DEFAULT_PAY_POLICY = Object.freeze({ renewal: "card", seat: "credits", plan_change: "credits", addon: "credits" });
const DEFAULT_POLICY = Object.freeze({ upgradeCharge: "full_price", pay: DEFAULT_PAY_POLICY, taxRate: 0, trialDays: 14 });
const PAY_SOURCES = ["card", "credits", "credits_then_card"];
const CHARGE_KINDS = ["renewal", "seat", "plan_change", "addon"];
const UPGRADE_MODES = ["full_price", "prorated_difference"];
const MIN_CARD_CENTS = 51;

/* ------------------------------------------------------------------ dates */

const DAY_MS = 86400000;

const parseDay = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) throw new Error(`Not a date: ${iso}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};
const formatDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (fromIso, toIso) => Math.round((parseDay(toIso) - parseDay(fromIso)) / DAY_MS);
const addMonths = (iso, months) => {
  const d = new Date(parseDay(iso));
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return formatDay(target.getTime());
};
const cycleMonths = (cycle) => (cycle === "YEARLY" ? 12 : 1);
const cycleBounds = (renewal, cycle) => {
  const start = addMonths(renewal, -cycleMonths(cycle));
  return { start, end: renewal, days: daysBetween(start, renewal) };
};
const nextRenewal = (renewal, cycle) => addMonths(renewal, cycleMonths(cycle));
const daysLeft = (today, renewal) => Math.max(0, daysBetween(today, renewal));

/* ------------------------------------------------------------------ money */

const toCents = (dollars) => Math.round(Number(dollars) * 100);
const formatCents = (cents) => {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const seatPrice = (plan, cycle) => {
  if (!plan || billingModelOf(plan) === "QUOTE") return null;
  const v = priceView(plan, cycle);
  if (v.kind !== "priced") return null;
  if (cycle === "YEARLY") {
    if (v.perYear === null) return null;
    return { periodCents: toCents(v.perYear), perMonthCents: toCents(v.perYear / 12), cycle };
  }
  return { periodCents: toCents(v.perMonth), perMonthCents: toCents(v.perMonth), cycle };
};

const isSalesLed = (plan) => plan.sales_led === true || Number(plan.sales_led) === 1 || billingModelOf(plan) === "QUOTE";
const isSelfServe = (plan, cycle) => !isSalesLed(plan) && seatPrice(plan, cycle) !== null;

const prorateCents = (periodCents, periodDays, left) => {
  if (periodDays <= 0 || left <= 0 || periodCents <= 0) return 0;
  return Math.round((periodCents * Math.min(left, periodDays)) / periodDays);
};
const taxOf = (cents, rate) => Math.round(cents * Math.max(0, Number(rate) || 0));
const withTax = (subtotalCents, rate) => {
  const taxCents = taxOf(subtotalCents, rate);
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
};

/* ------------------------------------------------------------------- bill */

const buildBill = (seats, addons, cycle, taxRate) => {
  const byPlan = new Map();
  const unpriced = [];
  for (const s of seats) {
    if (!seatPrice(s.plan, cycle)) { unpriced.push(s.seatId); continue; }
    const cur = byPlan.get(s.plan.uuid);
    if (cur) cur.qty += 1;
    else byPlan.set(s.plan.uuid, { plan: s.plan, qty: 1 });
  }
  const lines = [];
  byPlan.forEach(({ plan, qty }) => {
    const unit = seatPrice(plan, cycle).periodCents;
    lines.push({ kind: "plan", label: plan.plan_name, qty, unitCents: unit, amountCents: unit * qty });
  });
  for (const a of addons) {
    if (a.qty > 0) lines.push({ kind: "addon", label: a.name, qty: a.qty, unitCents: a.unitCents, amountCents: a.unitCents * a.qty });
  }
  const subtotalCents = lines.reduce((n, l) => n + l.amountCents, 0);
  const c = withTax(subtotalCents, taxRate);
  return { lines, subtotalCents, taxCents: c.taxCents, totalCents: c.totalCents, unpriced };
};

/* -------------------------------------------------------------- plan change */

const classifyChange = (from, to, cycle) => {
  if (from.uuid === to.uuid) return "same";
  if (isSalesLed(to)) return "sales";
  /* "unpriced": the NEW plan has no usable price on this cycle (refused).
     "from_unpriced": the CURRENT plan has none (live Ultimate: a year cheaper
     than a month; or a plan no longer listed) - up or down cannot be told, so
     it is handled like a downgrade: next billing, nothing charged today. */
  const b = seatPrice(to, cycle);
  if (!b) return "unpriced";
  const a = seatPrice(from, cycle);
  if (!a) return "from_unpriced";
  return b.periodCents > a.periodCents ? "upgrade" : "downgrade";
};

const quotePlanChange = (i) => {
  const kind = classifyChange(i.from, i.to, i.cycle);
  const oldP = seatPrice(i.from, i.cycle);
  const newP = seatPrice(i.to, i.cycle);
  const zero = withTax(0, i.policy.taxRate);
  if (kind === "from_unpriced" && newP) {
    return {
      kind, newPeriodCents: newP.periodCents, oldPeriodCents: null, effective: i.renewal, scheduled: true, whenOptions: [], charge: zero,
      note: "The current plan has no list price on this billing cycle, so the change is made at the next billing. Nothing is charged today.",
    };
  }
  if (!oldP || !newP) return null;
  const base = { kind, newPeriodCents: newP.periodCents, oldPeriodCents: oldP.periodCents };
  if (kind === "same" || kind === "sales" || kind === "unpriced") {
    return Object.assign({}, base, { effective: i.today, scheduled: false, whenOptions: [], charge: zero, note: "No change can be made." });
  }
  if (kind === "downgrade") {
    return Object.assign({}, base, {
      effective: i.renewal, scheduled: true, whenOptions: [], charge: zero,
      note: "Downgrades take effect at the next billing. Nothing is charged today and the current plan stays until then.",
    });
  }
  if (i.when === "renewal") {
    return Object.assign({}, base, {
      effective: i.renewal, scheduled: true, whenOptions: ["now", "renewal"], charge: zero,
      note: "Nothing is charged today. The new plan starts at the renewal and the renewal bill uses the new price.",
    });
  }
  const { days } = cycleBounds(i.renewal, i.cycle);
  const left = daysLeft(i.today, i.renewal);
  const subtotal = i.policy.upgradeCharge === "prorated_difference" ? prorateCents(newP.periodCents - oldP.periodCents, days, left) : newP.periodCents;
  return Object.assign({}, base, {
    effective: i.today, scheduled: false, whenOptions: ["now", "renewal"], charge: withTax(subtotal, i.policy.taxRate),
    note: i.policy.upgradeCharge === "prorated_difference"
      ? `The price difference for the ${left} days left in this cycle.`
      : `The full ${i.cycle === "YEARLY" ? "yearly" : "monthly"} price of the new plan, with no adjustment for the old one.`,
  });
};

/* ------------------------------------------------------------ seat purchase */

const quoteSeats = (plan, qty, cycle, today, renewal, policy) => {
  const p = seatPrice(plan, cycle);
  if (!p || !Number.isInteger(qty) || qty < 1) return null;
  const { days } = cycleBounds(renewal, cycle);
  const left = daysLeft(today, renewal);
  const perPeriodCents = p.periodCents * qty;
  const subtotal = prorateCents(perPeriodCents, days, left);
  return { qty, perPeriodCents, daysCovered: left, nextBill: renewal, charge: withTax(subtotal, policy.taxRate) };
};

/* ------------------------------------------------------------------- trial */

const startTrial = (today, days) => {
  const end = formatDay(parseDay(today) + days * DAY_MS);
  return { start: today, end, firstBill: end };
};
const trialDaysLeft = (trial, today) => Math.max(0, daysBetween(today, trial.end));

/* ---------------------------------------------------------------- payment */

const resolvePayment = (amountCents, source, creditsCents) => {
  const none = { creditsCents: 0, cardCents: 0, shortByCents: 0 };
  if (amountCents <= 0) return Object.assign({ ok: true, source: "none" }, none, { reason: "Nothing to pay." });
  if (source === "card") {
    return { ok: true, source: "card", creditsCents: 0, cardCents: Math.max(amountCents, MIN_CARD_CENTS), shortByCents: 0, reason: "Paid by card." };
  }
  if (source === "credits") {
    if (creditsCents >= amountCents) return { ok: true, source: "credits", creditsCents: amountCents, cardCents: 0, shortByCents: 0, reason: "Paid from credits." };
    return Object.assign({ ok: false, source: "none" }, none, { shortByCents: amountCents - Math.max(0, creditsCents), reason: "Not enough credits." });
  }
  const fromCredits = Math.min(Math.max(0, creditsCents), amountCents);
  const rest = amountCents - fromCredits;
  if (rest === 0) return { ok: true, source: "credits", creditsCents: fromCredits, cardCents: 0, shortByCents: 0, reason: "Paid from credits." };
  const card = Math.max(rest, MIN_CARD_CENTS);
  const credits = fromCredits - (card - rest);
  return {
    ok: true, source: credits > 0 ? "credits_and_card" : "card", creditsCents: Math.max(0, credits), cardCents: card, shortByCents: 0,
    reason: credits > 0 ? "Credits first, the rest on the card." : "Paid by card.",
  };
};

const topUpNeeded = (amountCents, creditsCents, stepCents) => {
  if (stepCents <= 0 || creditsCents >= amountCents) return 0;
  return Math.ceil((amountCents - creditsCents) / stepCents) * stepCents;
};

/* --------------------------------------------------------- scheduled change */

const dueChanges = (changes, renewalDay) => changes.filter((c) => parseDay(c.effective) <= parseDay(renewalDay));
const replaceScheduled = (changes, next) => changes.filter((c) => c.seatId !== next.seatId).concat([next]);
const cancelScheduled = (changes, seatId) => changes.filter((c) => c.seatId !== seatId);

/* ---------------------------------------------------------------- add-ons */

const addonAvailability = (row, override) => {
  if (!row.purchasable) return "not_on_sale";
  if (override && override.state === "NOT_AVAILABLE") return "not_offered";
  if (override && override.state === "INCLUDED") return "included";
  /* An ADD_ON override of 0 (or none) is not "free": it falls back to the
     catalogue price. Free is only ever state INCLUDED. */
  const price = override && Number(override.overridePriceCents) > 0 ? override.overridePriceCents : row.priceCents;
  return price === null || price === undefined ? "contact_sales" : "ok";
};
const addonsLostOnMove = (held, offeredOnNewPlan) => held.filter((id) => offeredOnNewPlan(id) !== "ok");

module.exports = {
  billingModelOf, costFor, priceView,
  DEFAULT_PAY_POLICY, DEFAULT_POLICY, PAY_SOURCES, CHARGE_KINDS, UPGRADE_MODES, MIN_CARD_CENTS,
  parseDay, formatDay, daysBetween, addMonths, cycleMonths, cycleBounds, nextRenewal, daysLeft,
  toCents, formatCents, seatPrice, isSalesLed, isSelfServe, prorateCents, taxOf, withTax,
  buildBill, classifyChange, quotePlanChange, quoteSeats, startTrial, trialDaysLeft,
  resolvePayment, topUpNeeded, dueChanges, replaceScheduled, cancelScheduled, addonAvailability, addonsLostOnMove,
};
