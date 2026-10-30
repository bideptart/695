/* Licensing: the money and date rules, kept away from the screens so each one
   can be tested without a browser or a server.

   The model (licensing guide, 27 Oct 2026): an organization has ONE subscription.
   Every person uses one seat and every seat has its own plan. All seats renew
   on the same day (co-termed). The bill is the sum of the seats at their plan's
   price, plus add-ons, plus tax.

   Owner decisions applied here:
     - one renewal date for the whole organization; a seat bought part-way
       through the cycle is prorated to that date;
     - a DOWNGRADE (own plan or anyone's) only ever happens at the next
       billing, and charges nothing;
     - an immediate UPGRADE is charged by `UpgradeChargeMode`: 'full_price'
       (the full price of the new plan, no credit for the old - the shipped
       default) or 'prorated_difference' (the usual industry rule, switched on
       in policy without a code change);
     - who pays a charge (credits, card, or credits first) is the admin's
       setting, resolved by `resolvePayment`.

   NO PRICE LIVES HERE. Every figure is read from the plan record the server
   sent (`/api/plan/list`) through `priceView`, so a price changed in the back
   office is the price used here. A plan with no usable price is "quote" and
   cannot be charged for on a screen.

   All money in this file is INTEGER CENTS. All dates are UTC calendar days,
   written YYYY-MM-DD. */

import { billingModelOf, priceView, type Cycle, type PricingPlan } from '../pricing-cards';

export type { Cycle, PricingPlan };

/* ----------------------------------------------------------------- policy */

export type UpgradeChargeMode = 'full_price' | 'prorated_difference';
export type PaySource = 'card' | 'credits' | 'credits_then_card';
export type ChargeKind = 'renewal' | 'seat' | 'plan_change' | 'addon';

export type PayPolicy = Record<ChargeKind, PaySource>;

/* The shipped defaults mirror the prototype: renewals are paid by card, charges
   made while somebody works are taken from credits. The admin changes any of
   them; nothing here is a constant of the business. */
export const DEFAULT_PAY_POLICY: PayPolicy = {
  renewal: 'card',
  seat: 'credits',
  plan_change: 'credits',
  addon: 'credits',
};

export interface LicensingPolicy {
  upgradeCharge: UpgradeChargeMode;
  pay: PayPolicy;
  /* Sales tax rate as a fraction (0.0825), from the tax service. 0 when the
     company is not taxed. */
  taxRate: number;
  trialDays: number;
}

export const DEFAULT_POLICY: LicensingPolicy = {
  upgradeCharge: 'full_price',
  pay: DEFAULT_PAY_POLICY,
  taxRate: 0,
  trialDays: 14,
};

/* A card processor refuses a charge below this. Credits have no such floor. */
export const MIN_CARD_CENTS = 51;

/* ------------------------------------------------------------------ dates */

const DAY_MS = 86_400_000;

export const parseDay = (iso: string): number => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) throw new Error(`Not a date: ${iso}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

export const formatDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const daysBetween = (fromIso: string, toIso: string): number =>
  Math.round((parseDay(toIso) - parseDay(fromIso)) / DAY_MS);

/* Calendar-month arithmetic that clamps to the end of a short month: one month
   after 31 Jan is 28/29 Feb, not 3 Mar. */
export const addMonths = (iso: string, months: number): string => {
  const d = new Date(parseDay(iso));
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return formatDay(target.getTime());
};

export const cycleMonths = (cycle: Cycle): number => (cycle === 'YEARLY' ? 12 : 1);

/* The cycle that ends on `renewal`: from one cycle earlier up to the renewal. */
export const cycleBounds = (renewal: string, cycle: Cycle): { start: string; end: string; days: number } => {
  const start = addMonths(renewal, -cycleMonths(cycle));
  return { start, end: renewal, days: daysBetween(start, renewal) };
};

export const nextRenewal = (renewal: string, cycle: Cycle): string => addMonths(renewal, cycleMonths(cycle));

/* Days of the current cycle still ahead of `today`, today counted. 0 once the
   renewal has arrived. */
export const daysLeft = (today: string, renewal: string): number => Math.max(0, daysBetween(today, renewal));

/* ------------------------------------------------------------------ money */

export const toCents = (dollars: number): number => Math.round(dollars * 100);

export const formatCents = (cents: number): string => {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export interface SeatPrice {
  /* What one seat costs for ONE billing period of the chosen cycle: a month on
     monthly, a year on annual. This is the amount charged at renewal. */
  periodCents: number;
  /* The same seat as a monthly figure, for display (annual / 12). */
  perMonthCents: number;
  cycle: Cycle;
}

/* The price of one seat of this plan, or null when the plan cannot be priced on
   a screen (a quote plan, a record with no usable price, a sales-led plan). */
export const seatPrice = (plan: PricingPlan, cycle: Cycle): SeatPrice | null => {
  if (billingModelOf(plan) === 'QUOTE') return null;
  const v = priceView(plan, cycle);
  if (v.kind !== 'priced') return null;
  if (cycle === 'YEARLY') {
    if (v.perYear === null) return null;
    return { periodCents: toCents(v.perYear), perMonthCents: toCents(v.perYear / 12), cycle };
  }
  return { periodCents: toCents(v.perMonth), perMonthCents: toCents(v.perMonth), cycle };
};

export const isSalesLed = (plan: PricingPlan): boolean =>
  plan.sales_led === true || Number(plan.sales_led) === 1 || billingModelOf(plan) === 'QUOTE';

/* Bought on a screen: priced, and not sold through sales. */
export const isSelfServe = (plan: PricingPlan, cycle: Cycle): boolean => !isSalesLed(plan) && seatPrice(plan, cycle) !== null;

/* Part of a period's cost, for the days left, rounded to the cent. */
export const prorateCents = (periodCents: number, periodDays: number, left: number): number => {
  if (periodDays <= 0 || left <= 0 || periodCents <= 0) return 0;
  return Math.round((periodCents * Math.min(left, periodDays)) / periodDays);
};

export const taxOf = (cents: number, rate: number): number => Math.round(cents * Math.max(0, rate));

export interface Charge {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

export const withTax = (subtotalCents: number, rate: number): Charge => {
  const taxCents = taxOf(subtotalCents, rate);
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
};

/* ------------------------------------------------------------------- bill */

export interface SeatLine {
  seatId: string;
  plan: PricingPlan;
}

export interface AddonLine {
  addonId: string;
  name: string;
  qty: number;
  /* Price per unit for one period, from the add-on catalogue row. */
  unitCents: number;
}

export interface BillLine {
  kind: 'plan' | 'addon';
  label: string;
  qty: number;
  unitCents: number;
  amountCents: number;
}

export interface Bill {
  lines: BillLine[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  /* Seats the bill could not price (a plan with no usable price). Never silently
     billed as zero. */
  unpriced: string[];
}

/* The bill of one cycle: seats grouped by plan, then add-ons, then tax. */
export const buildBill = (seats: SeatLine[], addons: AddonLine[], cycle: Cycle, taxRate: number): Bill => {
  const byPlan = new Map<string, { plan: PricingPlan; qty: number }>();
  const unpriced: string[] = [];
  for (const s of seats) {
    if (!seatPrice(s.plan, cycle)) {
      unpriced.push(s.seatId);
      continue;
    }
    const cur = byPlan.get(s.plan.uuid);
    if (cur) cur.qty += 1;
    else byPlan.set(s.plan.uuid, { plan: s.plan, qty: 1 });
  }
  const lines: BillLine[] = [];
  byPlan.forEach(({ plan, qty }) => {
    const unit = seatPrice(plan, cycle)!.periodCents;
    lines.push({ kind: 'plan', label: plan.plan_name, qty, unitCents: unit, amountCents: unit * qty });
  });
  for (const a of addons) {
    if (a.qty > 0) lines.push({ kind: 'addon', label: a.name, qty: a.qty, unitCents: a.unitCents, amountCents: a.unitCents * a.qty });
  }
  const subtotalCents = lines.reduce((n, l) => n + l.amountCents, 0);
  const c = withTax(subtotalCents, taxRate);
  return { lines, subtotalCents, taxCents: c.taxCents, totalCents: c.totalCents, unpriced };
};

/* -------------------------------------------------------------- plan change */

/* 'unpriced'      the NEW plan has no usable price on this cycle: refused.
   'from_unpriced' the CURRENT plan has no usable price on this cycle (the live
                   Ultimate record - a year cheaper than a month - or a plan
                   that is no longer listed), the new one has. Up or down
                   cannot be told, so it is treated like a downgrade: at the
                   next billing, nothing charged today (30 Oct 2026). */
export type ChangeKind = 'same' | 'upgrade' | 'downgrade' | 'sales' | 'unpriced' | 'from_unpriced';

/* Downgrade means "costs the same or less" (guide, glossary): moving to an equal
   price is NOT an upgrade, so it never takes effect today. A plan sold through
   sales cannot be moved to on a screen. */
export const classifyChange = (from: PricingPlan, to: PricingPlan, cycle: Cycle): ChangeKind => {
  if (from.uuid === to.uuid) return 'same';
  if (isSalesLed(to)) return 'sales';
  const b = seatPrice(to, cycle);
  if (!b) return 'unpriced';
  const a = seatPrice(from, cycle);
  if (!a) return 'from_unpriced';
  return b.periodCents > a.periodCents ? 'upgrade' : 'downgrade';
};

export type ChangeWhen = 'now' | 'renewal';

export interface ChangeQuote {
  kind: ChangeKind;
  /* When the new plan starts. A downgrade is always the renewal date. */
  effective: string;
  /* True when nothing changes today and the change waits for the renewal. */
  scheduled: boolean;
  /* The "When" choice the screen should offer: an upgrade offers both, a
     downgrade offers none (the renewal is fixed). */
  whenOptions: ChangeWhen[];
  charge: Charge;
  /* The new monthly figure for the seat, for the "what changes" table. */
  newPeriodCents: number;
  /* null when the current plan has no usable price (kind 'from_unpriced'). */
  oldPeriodCents: number | null;
  note: string;
}

export interface ChangeInput {
  from: PricingPlan;
  to: PricingPlan;
  cycle: Cycle;
  when: ChangeWhen;
  today: string;
  renewal: string;
  policy: LicensingPolicy;
}

export const quotePlanChange = (i: ChangeInput): ChangeQuote | null => {
  const kind = classifyChange(i.from, i.to, i.cycle);
  const oldP = seatPrice(i.from, i.cycle);
  const newP = seatPrice(i.to, i.cycle);
  const zero = withTax(0, i.policy.taxRate);
  if (kind === 'from_unpriced' && newP) {
    return {
      kind,
      newPeriodCents: newP.periodCents,
      oldPeriodCents: null,
      effective: i.renewal,
      scheduled: true,
      whenOptions: [],
      charge: zero,
      note: 'The current plan has no list price on this billing cycle, so the change is made at the next billing. Nothing is charged today.',
    };
  }
  if (!oldP || !newP) return null;
  const base = { kind, newPeriodCents: newP.periodCents, oldPeriodCents: oldP.periodCents };

  if (kind === 'same' || kind === 'sales' || kind === 'unpriced') {
    return { ...base, effective: i.today, scheduled: false, whenOptions: [], charge: zero, note: 'No change can be made.' };
  }
  if (kind === 'downgrade') {
    return {
      ...base,
      effective: i.renewal,
      scheduled: true,
      whenOptions: [],
      charge: zero,
      note: 'Downgrades take effect at the next billing. Nothing is charged today and the current plan stays until then.',
    };
  }
  /* Upgrade. */
  if (i.when === 'renewal') {
    return {
      ...base,
      effective: i.renewal,
      scheduled: true,
      whenOptions: ['now', 'renewal'],
      charge: zero,
      note: 'Nothing is charged today. The new plan starts at the renewal and the renewal bill uses the new price.',
    };
  }
  const { days } = cycleBounds(i.renewal, i.cycle);
  const left = daysLeft(i.today, i.renewal);
  const subtotal =
    i.policy.upgradeCharge === 'prorated_difference'
      ? prorateCents(newP.periodCents - oldP.periodCents, days, left)
      : newP.periodCents;
  return {
    ...base,
    effective: i.today,
    scheduled: false,
    whenOptions: ['now', 'renewal'],
    charge: withTax(subtotal, i.policy.taxRate),
    note:
      i.policy.upgradeCharge === 'prorated_difference'
        ? `The price difference for the ${left} days left in this cycle.`
        : `The full ${i.cycle === 'YEARLY' ? 'yearly' : 'monthly'} price of the new plan, with no adjustment for the old one.`,
  };
};

/* ------------------------------------------------------------ seat purchase */

export interface SeatQuote {
  qty: number;
  /* What the seats add to every bill from the next one. */
  perPeriodCents: number;
  daysCovered: number;
  nextBill: string;
  charge: Charge;
}

/* Seats bought part-way through a cycle are prorated to the shared renewal date.
   Null when the plan cannot be priced here. */
export const quoteSeats = (plan: PricingPlan, qty: number, cycle: Cycle, today: string, renewal: string, policy: LicensingPolicy): SeatQuote | null => {
  const p = seatPrice(plan, cycle);
  if (!p || !Number.isInteger(qty) || qty < 1) return null;
  const { days } = cycleBounds(renewal, cycle);
  const left = daysLeft(today, renewal);
  const perPeriodCents = p.periodCents * qty;
  const subtotal = prorateCents(perPeriodCents, days, left);
  return { qty, perPeriodCents, daysCovered: left, nextBill: renewal, charge: withTax(subtotal, policy.taxRate) };
};

/* ------------------------------------------------------------------- trial */

export interface Trial {
  start: string;
  /* The last free day. */
  end: string;
  /* The day the first bill is taken. */
  firstBill: string;
}

export const startTrial = (today: string, days: number): Trial => {
  const end = formatDay(parseDay(today) + days * DAY_MS);
  return { start: today, end, firstBill: end };
};

export const trialDaysLeft = (trial: Trial, today: string): number => Math.max(0, daysBetween(today, trial.end));

/* ---------------------------------------------------------------- payment */

export interface PaymentPlan {
  ok: boolean;
  source: 'credits' | 'card' | 'credits_and_card' | 'none';
  creditsCents: number;
  cardCents: number;
  /* Set when ok is false: how much more credit is needed. */
  shortByCents: number;
  reason: string;
}

/* Who pays this charge, from the admin's setting and the credits on hand.
   - 'credits': all from credits, or refused when short (the screen offers a
     top-up or auto top-up);
   - 'card': all from the card;
   - 'credits_then_card': credits first, the rest on the card.
   A zero charge needs no payment. A card part below the processor's minimum is
   lifted to it. */
export const resolvePayment = (amountCents: number, source: PaySource, creditsCents: number): PaymentPlan => {
  const none = { creditsCents: 0, cardCents: 0, shortByCents: 0 };
  if (amountCents <= 0) return { ok: true, source: 'none', ...none, reason: 'Nothing to pay.' };
  if (source === 'card') {
    return { ok: true, source: 'card', creditsCents: 0, cardCents: Math.max(amountCents, MIN_CARD_CENTS), shortByCents: 0, reason: 'Paid by card.' };
  }
  if (source === 'credits') {
    if (creditsCents >= amountCents) return { ok: true, source: 'credits', creditsCents: amountCents, cardCents: 0, shortByCents: 0, reason: 'Paid from credits.' };
    return { ok: false, source: 'none', ...none, shortByCents: amountCents - Math.max(0, creditsCents), reason: 'Not enough credits.' };
  }
  const fromCredits = Math.min(Math.max(0, creditsCents), amountCents);
  const rest = amountCents - fromCredits;
  if (rest === 0) return { ok: true, source: 'credits', creditsCents: fromCredits, cardCents: 0, shortByCents: 0, reason: 'Paid from credits.' };
  const card = Math.max(rest, MIN_CARD_CENTS);
  /* Taking less credit when the card remainder would fall under the floor keeps
     the card charge valid without charging the customer more than was due. */
  const credits = fromCredits - (card - rest);
  return {
    ok: true,
    source: credits > 0 ? 'credits_and_card' : 'card',
    creditsCents: Math.max(0, credits),
    cardCents: card,
    shortByCents: 0,
    reason: credits > 0 ? 'Credits first, the rest on the card.' : 'Paid by card.',
  };
};

/* Auto top-up: how many top-up steps are needed so the credits cover a charge. */
export const topUpNeeded = (amountCents: number, creditsCents: number, stepCents: number): number => {
  if (stepCents <= 0 || creditsCents >= amountCents) return 0;
  return Math.ceil((amountCents - creditsCents) / stepCents) * stepCents;
};

/* --------------------------------------------------------- scheduled change */

export interface ScheduledChange {
  seatId: string;
  toPlanUuid: string;
  effective: string;
  requestedBy: string;
}

/* Changes that fall due on or before `renewalDay`, applied BEFORE the renewal is
   billed so the renewal bill uses the new price. */
export const dueChanges = (changes: ScheduledChange[], renewalDay: string): ScheduledChange[] =>
  changes.filter((c) => parseDay(c.effective) <= parseDay(renewalDay));

/* A seat can have one scheduled change; a new choice replaces it. */
export const replaceScheduled = (changes: ScheduledChange[], next: ScheduledChange): ScheduledChange[] => [
  ...changes.filter((c) => c.seatId !== next.seatId),
  next,
];

export const cancelScheduled = (changes: ScheduledChange[], seatId: string): ScheduledChange[] => changes.filter((c) => c.seatId !== seatId);

/* ---------------------------------------------------------------- add-ons */

export type AddonAvailability = 'ok' | 'not_offered' | 'included' | 'contact_sales' | 'not_on_sale';

export interface AddonOverride {
  state: 'ADD_ON' | 'INCLUDED' | 'NOT_AVAILABLE';
  overridePriceCents?: number | null;
}

/* Whether an add-on can be bought on a plan, from the catalogue row and the
   plan's override. Price-less (Contact Sales) rows are never bought on screen. */
export const addonAvailability = (
  row: { purchasable: boolean; priceCents: number | null; priceHidden?: boolean },
  override: AddonOverride | null | undefined,
): AddonAvailability => {
  if (!row.purchasable) return 'not_on_sale';
  if (override?.state === 'NOT_AVAILABLE') return 'not_offered';
  if (override?.state === 'INCLUDED') return 'included';
  /* An ADD_ON override of 0 (or none) is not "free": it falls back to the
     catalogue price. Free is only ever state INCLUDED. */
  const price = override && Number(override.overridePriceCents) > 0 ? override.overridePriceCents : row.priceCents;
  return (price === null || price === undefined) && !row.priceHidden ? 'contact_sales' : 'ok';
};

/* Add-ons a person loses when moving to a plan that does not offer them. */
export const addonsLostOnMove = (held: string[], offeredOnNewPlan: (addonId: string) => AddonAvailability): string[] =>
  held.filter((id) => offeredOnNewPlan(id) !== 'ok');
