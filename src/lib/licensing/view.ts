/* Licensing: pure helpers for the My Plans and Subscription tabs and their
   dialogs. No React, no network, no price typed here: every figure comes from
   `rules.ts` and the plan records in the snapshot. */

import { adminBullets, bullets, plansForProduct, priceView, productOf, visibleProducts, PRODUCT_NAME, type ProductLine } from '../pricing-cards';
import {
  buildBill,
  classifyChange,
  formatCents,
  quotePlanChange,
  isSalesLed,
  resolvePayment,
  seatPrice,
  topUpNeeded,
  type AddonLine,
  type Bill,
  type ChargeKind,
  type PaymentPlan,
  type ChangeQuote,
  type ChangeWhen,
  type Cycle,
  type LicensingPolicy,
  type PricingPlan,
  type SeatLine,
} from './rules';
import type { ActionResult, LicensingSnapshot, Person, Seat } from './types';

/* ------------------------------------------------------------------ dates */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* "2026-11-14" -> "14 Nov 2026". Anything else is returned untouched. */
export const fmtDay = (iso: string | null | undefined): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return iso || '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
};

/* "14 Nov", for a short label. */
export const fmtDayShort = (iso: string): string => fmtDay(iso).replace(/ \d{4}$/, '');

export const fmtMoment = (iso: string): string => fmtDay(iso);

/* ------------------------------------------------------------- the policy */

export const policyOf = (s: LicensingSnapshot): LicensingPolicy => ({
  upgradeCharge: s.settings.upgradeCharge,
  pay: s.settings.pay,
  taxRate: s.org.taxRate,
  trialDays: s.settings.trialDays,
});

export const cycleOf = (s: LicensingSnapshot): Cycle => s.subscription?.cycle ?? 'MONTHLY';
export const periodWord = (cycle: Cycle): string => (cycle === 'YEARLY' ? 'year' : 'month');
export const priceUnit = (cycle: Cycle): string => (cycle === 'YEARLY' ? 'per seat / year' : 'per seat / month');

/* --------------------------------------------------------------- lookups */

export const planOf = (s: LicensingSnapshot, uuid: string | null | undefined): PricingPlan | null =>
  (uuid && s.plans.find((p) => p.uuid === uuid)) || null;

export const planName = (s: LicensingSnapshot, uuid: string | null | undefined): string => planOf(s, uuid)?.plan_name ?? 'Unknown plan';

export const personOf = (s: LicensingSnapshot, id: string | null | undefined): Person | null =>
  (id && s.people.find((p) => p.id === id)) || null;

export const liveSeats = (s: LicensingSnapshot): Seat[] => s.seats.filter((x) => x.status !== 'revoked');

export const ownerSeat = (s: LicensingSnapshot): Seat | null => liveSeats(s).find((x) => x.personId === s.org.ownerPersonId) ?? null;

export const mainPlan = (s: LicensingSnapshot): PricingPlan | null => planOf(s, s.subscription?.mainPlanUuid);

export const ROLE_LABEL: Record<string, string> = {
  owner: 'Account Owner',
  location_admin: 'Location Admin',
  group_admin: 'Group Admin',
  agent: 'Agent',
};

export const canBuy = (s: LicensingSnapshot): boolean => s.me.role === 'owner';

/* ------------------------------------------------------------------ seats */

export interface SeatSummary {
  yours: number;
  others: number;
  total: number;
  assigned: number;
  pending: number;
  available: number;
  used: number;
  pct: number;
}

export const seatSummary = (s: LicensingSnapshot): SeatSummary => {
  const live = liveSeats(s);
  const total = live.length;
  const assigned = live.filter((x) => x.status === 'assigned' || x.status === 'suspended').length;
  const pending = live.filter((x) => x.status === 'invited').length;
  const available = live.filter((x) => x.status === 'unassigned').length;
  const used = assigned + pending;
  const yours = ownerSeat(s) ? 1 : 0;
  return { yours, others: Math.max(0, total - yours), total, assigned, pending, available, used, pct: total ? Math.round((used / total) * 100) : 0 };
};

/* Free seats of one plan: bought, held by nobody. */
export const freeSeatsOf = (s: LicensingSnapshot, planUuid: string): number =>
  liveSeats(s).filter((x) => x.planUuid === planUuid && x.status === 'unassigned').length;

export interface PlanInUse {
  plan: PricingPlan;
  seats: Seat[];
  assigned: number;
  invited: number;
  free: number;
}

/* One entry per plan that has at least one seat, in the order of the plan list. */
export const plansInUse = (s: LicensingSnapshot): PlanInUse[] => {
  const byPlan = new Map<string, Seat[]>();
  for (const x of liveSeats(s)) byPlan.set(x.planUuid, [...(byPlan.get(x.planUuid) ?? []), x]);
  const out: PlanInUse[] = [];
  byPlan.forEach((seats, uuid) => {
    const plan = planOf(s, uuid);
    if (!plan) return;
    out.push({
      plan,
      seats,
      assigned: seats.filter((x) => x.status === 'assigned' || x.status === 'suspended').length,
      invited: seats.filter((x) => x.status === 'invited').length,
      free: seats.filter((x) => x.status === 'unassigned').length,
    });
  });
  const order = (p: PricingPlan): number => s.plans.findIndex((x) => x.uuid === p.uuid);
  return out.sort((a, b) => order(a.plan) - order(b.plan));
};

/* ------------------------------------------------------------------- bill */

export const addonLines = (s: LicensingSnapshot): AddonLine[] => {
  const out: AddonLine[] = [];
  for (const h of s.heldAddons) {
    const row = s.addonCatalogue.find((a) => a.id === h.addonId);
    if (!row || row.priceCents === null || h.qty <= 0) continue;
    out.push({ addonId: row.id, name: row.name, qty: h.qty, unitCents: row.priceCents });
  }
  return out;
};

export const seatLines = (s: LicensingSnapshot, swap?: { seatId: string; planUuid: string }): SeatLine[] => {
  const out: SeatLine[] = [];
  for (const x of liveSeats(s)) {
    const plan = planOf(s, swap && swap.seatId === x.id ? swap.planUuid : x.planUuid);
    if (plan) out.push({ seatId: x.id, plan });
  }
  return out;
};

export const billOf = (s: LicensingSnapshot, swap?: { seatId: string; planUuid: string }, extra: SeatLine[] = []): Bill =>
  buildBill([...seatLines(s, swap), ...extra], addonLines(s), cycleOf(s), s.org.taxRate);

/* ----------------------------------------------------------------- plans */

/* The category tabs: the lines that have a plan, in the pricing page's order. */
export const categoriesOf = (plans: PricingPlan[]): ProductLine[] => visibleProducts(plans);
export const categoryName = (line: ProductLine): string => PRODUCT_NAME[line];
export const categoryOf = (plan: PricingPlan | null): ProductLine | null => (plan ? productOf(plan) : null);
export const plansIn = (plans: PricingPlan[], line: ProductLine): PricingPlan[] => plansForProduct(plans, line);

/* What the plan includes, as short lines - the SAME lines for every role.

   The server sends a role without showPrices its plans with `cost: []` and
   no `credits` (scope: no money leaves the server), plus `price_free` (true
   when the plan has no monthly fee). bullets() reads the price only to tell a
   free plan from a paid one, and adds a "$X calling credit" line from
   `credits`; read straight it gave a non-owner other lines than the owner. So
   the capability list is built from the record with the price reduced to
   free / not free and the credit line (money, not a capability) left out.
   The admin's own card lines (pricing_bullets) win, as on the pricing page. */
const FREE_COST = [{ type: 'MONTHLY', original_price: 0 }];
const PAID_COST = [{ type: 'MONTHLY', original_price: 1 }];
export const isFreePlan = (plan: PricingPlan): boolean => {
  const hidden = !Array.isArray(plan.cost) || plan.cost.length === 0;
  if (hidden) return (plan as PricingPlan & { price_free?: boolean | null }).price_free === true;
  return priceView(plan, 'MONTHLY').kind === 'free';
};
export const featuresOf = (plan: PricingPlan): string[] => {
  const own = adminBullets(plan);
  if (own.length) return own;
  return bullets({ ...plan, credits: null, cost: isFreePlan(plan) ? FREE_COST : PAID_COST });
};

/* The plan whose capabilities a person sees on My Plans: the plan of their own
   seat (Group Admin, Agent - and anyone else who holds a seat), else the main
   plan. The owner and a Location Admin see the main plan, as their screen says. */
export const myPlanOf = (s: LicensingSnapshot): PricingPlan | null => {
  const role = s.me.role;
  if (role === 'owner' || role === 'location_admin') return mainPlan(s);
  const mine = liveSeats(s).find((x) => x.personId === s.me.personId);
  return planOf(s, mine?.planUuid) ?? mainPlan(s);
};

export interface FeatureDiff {
  gains: string[];
  losses: string[];
}

/* Compare two plans' feature lines. Lines are matched by their text, so a
   changed allowance (different number) shows as one lost and one gained. */
export const featureDiff = (from: PricingPlan, to: PricingPlan): FeatureDiff => {
  const a = featuresOf(from);
  const b = featuresOf(to);
  return { gains: b.filter((x) => !a.includes(x)), losses: a.filter((x) => !b.includes(x)) };
};

export type OwnCta = { kind: 'current' | 'upgrade' | 'downgrade' | 'switch' | 'sales' | 'none'; label: string };

/* The button on a Change plan card. `viewCycle` is the Monthly/Annual switch;
   `currentCycle` is how the subscription is billed today. */
export const ownPlanCta = (main: PricingPlan | null, plan: PricingPlan, viewCycle: Cycle, currentCycle: Cycle): OwnCta => {
  if (isSalesLed(plan)) return { kind: 'sales', label: 'Talk to sales' };
  if (!main) return { kind: 'none', label: 'Not available' };
  if (main.uuid === plan.uuid) {
    if (viewCycle === currentCycle) return { kind: 'current', label: 'Current plan' };
    return { kind: 'switch', label: viewCycle === 'YEARLY' ? 'Switch to annual billing' : 'Switch to monthly billing' };
  }
  const k = classifyChange(main, plan, viewCycle);
  if (k === 'upgrade') return { kind: 'upgrade', label: 'Upgrade' };
  if (k === 'downgrade') return { kind: 'downgrade', label: 'Downgrade' };
  if (k === 'sales') return { kind: 'sales', label: 'Talk to sales' };
  /* The current plan has no list price (a quote plan such as Ultimate, the top of the ladder): every move away from it is a downgrade, made at the next billing. */
  if (k === 'from_unpriced') return { kind: 'downgrade', label: 'Downgrade' };
  return { kind: 'none', label: 'Not available' };
};

/* Monthly difference between two plans on one cycle, in cents (new - old). */
export const monthlyDelta = (from: PricingPlan, to: PricingPlan, cycle: Cycle): number | null => {
  const a = seatPrice(from, cycle);
  const b = seatPrice(to, cycle);
  return a && b ? b.perMonthCents - a.perMonthCents : null;
};

export const deltaLabel = (cents: number): string => `${cents >= 0 ? '+' : '−'}${formatCents(Math.abs(cents))} a month`;

/* ----------------------------------------------------------------- people */

/* Parse the Invite box: one person per line, "Name <email>", "Name, email" or
   just an email. Returns the people and the lines that were not understood. */
export const parseInvitees = (text: string): { people: { name: string; email: string }[]; bad: string[] } => {
  const people: { name: string; email: string }[] = [];
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /([^\s<>,"']+@[^\s<>,"']+\.[^\s<>,"']+)/.exec(line);
    if (!m) {
      bad.push(line);
      continue;
    }
    const email = m[1].toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    const name = line.replace(m[1], '').replace(/[<>,"']/g, ' ').replace(/\s+/g, ' ').trim();
    people.push({ name: name || nameFromEmail(email), email });
  }
  return { people, bad };
};

export const nameFromEmail = (email: string): string => {
  const n = email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
  return n || email;
};

/* --------------------------------------------------------------- messages */

/* The plain-words message for a refused action (guide, chapter 9). */
export const errorText = (r: Extract<ActionResult, { ok: false }>): string => {
  const base = (r.message || '').trim();
  switch (r.code) {
    case 'short_credits':
      return /add credits/i.test(base) ? base : `${base || 'The wallet does not hold enough for this.'} Add credits under Billing › Credit & payment, then try again.`;
    case 'declined':
      return `${base || 'The card was declined.'} Nothing was charged. Try another card, or top up the wallet.`;
    case 'conflict':
      return `${base || 'Something changed while you were working.'} Close this and open it again to see the latest.`;
    case 'error':
      return `${base || 'Something went wrong.'} Nothing was charged. Try again in a moment.`;
    default:
      return base || 'This could not be done.';
  }
};

export const newKey = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/* ---------------------------------------------------------------- payment */

export interface PayState {
  pay: PaymentPlan;
  /* True when the charge cannot go through now: credits are short and Auto
     top-up is off. The screen then offers a top-up. */
  blocked: boolean;
  /* With Auto top-up on and credits short: what the wallet refills first. */
  autoRefillCents: number;
  /* One top-up that would cover the charge. */
  topUpCents: number;
  /* The wallet balance after this charge (null while blocked). */
  balanceAfterCents: number | null;
}

export const payState = (s: LicensingSnapshot, kind: ChargeKind, totalCents: number, payWith?: 'credits' | 'card'): PayState => {
  const bal = s.wallet.balanceCents;
  const step = s.wallet.topUpSteps[0] ?? 0;
  const pay = resolvePayment(totalCents, payWith ?? s.settings.pay[kind], bal);
  const topUpCents = pay.ok ? 0 : topUpNeeded(totalCents, bal, step || pay.shortByCents);
  if (pay.ok) return { pay, blocked: false, autoRefillCents: 0, topUpCents: 0, balanceAfterCents: bal - pay.creditsCents };
  if (s.wallet.autoTopUp.on) {
    const refill = Math.max(s.wallet.autoTopUp.addCents, topUpCents);
    return { pay, blocked: false, autoRefillCents: refill, topUpCents, balanceAfterCents: bal + refill - totalCents };
  }
  return { pay, blocked: true, autoRefillCents: 0, topUpCents, balanceAfterCents: null };
};

export const payWords = (p: PaymentPlan): string =>
  p.source === 'card' ? 'Paid by card' : p.source === 'credits_and_card' ? 'Credits first, the rest on the card' : p.source === 'credits' ? 'Paid from the wallet' : 'Nothing to pay';

/* ----------------------------------------------------------------- trial */

export const trialLine = (s: LicensingSnapshot): string | null => {
  const t = s.subscription?.trial;
  if (!t) return null;
  return `Free trial until ${fmtDay(t.end)}. Nothing is charged before then; the first bill is taken on ${fmtDay(t.firstBill)}.`;
};

/* ---------------------------------------------------------------- history */

export interface HistoryRow {
  id: string;
  at: string;
  who: string;
  what: string;
  detail: string;
}

const PLAN_WORDS = /plan|seat|renew|subscri|invit|cancel|trial/i;

/* Plan and seat events, newest first: the audit entries that touch plans and
   seats, each seat's own history, and the plan-change orders. */
export const historyRows = (s: LicensingSnapshot): HistoryRow[] => {
  const rows: HistoryRow[] = [];
  for (const a of s.activity) {
    if (PLAN_WORDS.test(a.action)) rows.push({ id: `a-${a.id}`, at: a.at, who: a.actor, what: a.action, detail: a.result === 'done' ? a.detail : `${a.detail} (${a.result})` });
  }
  for (const seat of s.seats) {
    const who = personOf(s, seat.personId)?.name ?? seat.invitedEmail ?? 'Unassigned seat';
    seat.history.forEach((h, i) => rows.push({ id: `s-${seat.id}-${i}`, at: h.at, who, what: h.event, detail: planName(s, seat.planUuid) }));
  }
  for (const o of s.orders) {
    if (o.kind === 'plan_change') rows.push({ id: `o-${o.id}`, at: o.at, who: 'Order', what: o.summary, detail: o.status });
  }
  return rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
};

/* ------------------------------------------------- My Plans sub-tabs by role */

export interface PlansSubTab {
  id: 'overview' | 'change-plan' | 'includes' | 'my-addons' | 'status' | 'history';
  label: string;
}

/* The sub-tabs of My Plans for one role, as the guide shows them. The owner
   changes the plan; a Location Admin sees what the plan includes (and the
   history); a Group Admin the same without history; an Agent sees only their own
   plan, add-ons and status. */
export const plansSubTabsFor = (role: string): PlansSubTab[] => {
  const T: Record<PlansSubTab['id'], PlansSubTab> = {
    overview: { id: 'overview', label: 'Overview' },
    'change-plan': { id: 'change-plan', label: 'Change plan' },
    includes: { id: 'includes', label: 'What\u2019s included' },
    'my-addons': { id: 'my-addons', label: 'My add-ons' },
    status: { id: 'status', label: 'Status and mode' },
    history: { id: 'history', label: 'History' },
  };
  if (role === 'location_admin') return [T.overview, T.includes, T.status, T.history];
  if (role === 'group_admin') return [T.overview, T.includes, T.status];
  if (role === 'agent') return [T.overview, T.includes, T['my-addons'], T.status];
  return [T.overview, T['change-plan'], T.status, T.history];
};

/* The next plan up in the same product line (by list order), or null. Used for "Not in your plan". */
export const nextStepUp = (s: LicensingSnapshot, plan: PricingPlan | null): PricingPlan | null => {
  if (!plan) return null;
  const line = productOf(plan);
  const ladder = plansForProduct(s.plans, line).filter((p) => !isSalesLed(p));
  const i = ladder.findIndex((p) => p.uuid === plan.uuid);
  return i >= 0 && i < ladder.length - 1 ? ladder[i + 1] : null;
};

/* -------------------------------------------------- My Plans: subscription history */

export interface SubHistoryRow {
  id: string;
  previous: string;
  next: string;
  type: string;
  by: string;
  requested: string;
  effective: string;
  impactCents: number | null;
  status: 'Applied' | 'Scheduled' | 'Requested' | 'Cancelled';
}

const ORDER_STATUS: Record<string, SubHistoryRow['status']> = { completed: 'Applied', scheduled: 'Scheduled', requested: 'Requested', cancelled: 'Cancelled' };
const TYPE_OF: Record<string, string> = { seats: 'Licences', plan_change: 'Person plan', addon: 'Add-on', subscription: 'Plan selected' };

/* Subscription changes as the guide's History shows them: what it was, what it became,
   who asked, when it took effect and what it cost. Built from the orders; renewals and
   wallet top-ups are billing, not changes, so they are left out. Newest first. */
export const subscriptionHistory = (s: LicensingSnapshot): SubHistoryRow[] => {
  const owner = personOf(s, s.org.ownerPersonId)?.name ?? 'Account Owner';
  return s.orders
    .filter((o) => o.kind in TYPE_OF)
    .map((o): SubHistoryRow => {
      let previous = '—';
      let next = o.summary;
      let type = TYPE_OF[o.kind];
      let effective = o.at;
      if (o.kind === 'plan_change') {
        const m = /^(.*?): (.*?) to (.*?)(?:, billed \w+)?(?: on (\d{4}-\d{2}-\d{2}))?$/.exec(o.summary);
        if (m) {
          previous = `${m[1]} on ${m[2]}`;
          next = `${m[1]} on ${m[3]}`;
          if (m[4]) effective = `${m[4]}T00:00:00Z`;
          if (m[1] === 'Your plan') type = 'Main plan';
        }
      }
      return { id: o.id, previous, next, type, by: owner, requested: o.at, effective, impactCents: o.amountCents, status: ORDER_STATUS[o.status] ?? 'Applied' };
    })
    .sort((a, b) => (a.requested < b.requested ? 1 : a.requested > b.requested ? -1 : 0));
};

/* ------------------------------------------------------------ plan change */

/* Why a plan change cannot be made from this screen right now, in the words
   the server would use, or null when nothing stands in the way. The account
   states mirror the server's act() blocks (hold, restricted, suspended,
   closed refuse plan changes). */
export const planChangeBlocked = (s: LicensingSnapshot): string | null => {
  if (s.me.role !== 'owner') return 'Only the Account Owner changes plans.';
  if (!s.subscription) return 'There is no subscription yet.';
  switch (s.org.state) {
    case 'hold':
      return 'The renewal is past due. Pay it (Renew now) first; plan changes open again once it is paid.';
    case 'restricted':
      return 'The account is restricted until the renewal is paid: plan changes are blocked. Renew now restores everything.';
    case 'suspended':
      return 'The account is suspended. Pay the renewal (Renew now) to restore everything.';
    case 'closed':
      return 'The account is closed. Contact support to reopen it.';
    default:
      return null;
  }
};

export interface PlanChangeState {
  /* The plan the seat moves from. A plan that is no longer listed is shown as
     "its current plan" with no price (the move then waits for the renewal). */
  from: PricingPlan | null;
  to: PricingPlan | null;
  quote: ChangeQuote | null;
  usable: boolean;
  /* Why the confirm button is off, in words; null when it is on (or no plan is chosen yet). */
  reason: string | null;
}

/* Everything the Change plan dialogs need, from the snapshot alone. */
export const planChangeState = (s: LicensingSnapshot, seat: Seat | null, toUuid: string | null, when: ChangeWhen, cycle: Cycle = cycleOf(s)): PlanChangeState => {
  const listed = seat ? planOf(s, seat.planUuid ?? s.subscription?.mainPlanUuid) : null;
  const fromId = seat?.planUuid ?? s.subscription?.mainPlanUuid ?? null;
  const from: PricingPlan | null = listed ?? (fromId ? { uuid: fromId, plan_name: 'its current plan', cost: [] } : null);
  const to = planOf(s, toUuid);
  const sub = s.subscription;
  if (!seat || !from || !sub) return { from, to, quote: null, usable: false, reason: seat ? 'This seat has no plan yet.' : 'This seat could not be found. It may have been removed.' };
  const blocked = planChangeBlocked(s);
  if (!to) return { from, to, quote: null, usable: false, reason: blocked };
  const quote = quotePlanChange({ from, to, cycle, when, today: s.today, renewal: sub.renewal, policy: policyOf(s) });
  const kind = quote?.kind ?? classifyChange(from, to, cycle);
  const cyc = cycle === 'YEARLY' ? 'annual' : 'monthly';
  let reason: string | null = blocked;
  if (!reason && kind === 'same') reason = `This seat is already on ${to.plan_name}.`;
  if (!reason && kind === 'sales') reason = `${to.plan_name} is sold through sales. Use Talk to sales on its card.`;
  if (!reason && (kind === 'unpriced' || !quote)) reason = `${to.plan_name} has no price on the ${cyc} billing cycle, so it cannot be chosen here. Choose another plan or talk to sales.`;
  return { from, to, quote, usable: !reason && !!quote, reason };
};

/* Where credits are added (the existing Credit & payment page). */
export const ADD_CREDITS_PATH = '/admin-settings/billing/purchase';
