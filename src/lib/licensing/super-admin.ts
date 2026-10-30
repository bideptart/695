/* Super Admin Licensing: pure aggregation over every organization's snapshot.

   Read only. No React, no network, and no price typed here: money is summed from
   the records the snapshots carry. Each function takes the list of snapshots
   `SuperAdminApi.organizations()` returns. */

import { productOf, PRODUCT_NAME, type ProductLine } from '../pricing-cards';
import { daysBetween, seatPrice, type PricingPlan } from './rules';
import { seatCounts, type SeatCounts } from './scope';
import type { ActivityEntry, Invoice, LicensingSnapshot, Order, Payment, Person, Seat } from './types';

export type Org = LicensingSnapshot;

/* A seat table is "Full" at 100% and "Near limit" from 90%. */
export const NEAR_LIMIT_PCT = 90;
export const FULL_PCT = 100;

const live = (x: Seat) => x.status !== 'revoked';

/* ------------------------------------------------------------------ dates */

export type Range = '7d' | '30d' | '90d' | 'all';
export const RANGES: { id: Range; label: string }[] = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
];

/* The latest "today" across the organizations: the day the figures are read at. */
export const todayOf = (orgs: Org[]): string => orgs.reduce((m, o) => (o.today > m ? o.today : m), '') || new Date().toISOString().slice(0, 10);

/* First day inside the range, or null for all time. */
export const rangeStart = (today: string, range: Range): string | null => {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
};

export const inRange = (iso: string, from: string | null): boolean => from === null || iso.slice(0, 10) >= from;

/* ---------------------------------------------------------------- statuses */

export type SubStatus = 'Active' | 'Trial' | 'On hold' | 'Restricted' | 'Suspended' | 'Closed' | 'Cancelling' | 'No subscription';
export const SUB_STATUSES: SubStatus[] = ['Active', 'Trial', 'On hold', 'Restricted', 'Suspended', 'Closed', 'Cancelling', 'No subscription'];

export const subStatus = (o: Org): SubStatus => {
  if (!o.org.subscribed || !o.subscription) return 'No subscription';
  if (o.org.state === 'closed') return 'Closed';
  if (o.org.state === 'suspended') return 'Suspended';
  if (o.org.state === 'restricted') return 'Restricted';
  if (o.org.state === 'hold') return 'On hold';
  if (o.org.state === 'trial' || o.subscription.trial) return 'Trial';
  if (o.subscription.cancelAtRenewal) return 'Cancelling';
  return 'Active';
};

export const countBy = <T>(items: T[], key: (t: T) => string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const i of items) out[key(i)] = (out[key(i)] ?? 0) + 1;
  return out;
};

/* -------------------------------------------------------------- plans/seats */

export const allPlans = (orgs: Org[]): PricingPlan[] => {
  const seen = new Map<string, PricingPlan>();
  for (const o of orgs) for (const p of o.plans) if (!seen.has(p.uuid)) seen.set(p.uuid, p);
  return Array.from(seen.values());
};

export const planNameIn = (plans: PricingPlan[], uuid: string): string => plans.find((p) => p.uuid === uuid)?.plan_name ?? 'Unknown plan';

export const orgSeats = (o: Org): SeatCounts => seatCounts(o.seats);

export const totalSeats = (orgs: Org[]): SeatCounts => seatCounts(orgs.flatMap((o) => o.seats));

export interface PlanRow extends SeatCounts {
  plan: PricingPlan;
  line: ProductLine;
  orgs: number;
}

/* One row per plan in the catalogue (also plans nobody holds), with the number
   of organizations and the seats held on it. */
export const planRows = (orgs: Org[]): PlanRow[] =>
  allPlans(orgs).map((plan) => {
    const seats = orgs.flatMap((o) => o.seats.filter((x) => x.planUuid === plan.uuid));
    const holding = orgs.filter((o) => o.seats.some((x) => x.planUuid === plan.uuid && live(x))).length;
    return { plan, line: productOf(plan), orgs: holding, ...seatCounts(seats) };
  });

export interface LineRow {
  line: ProductLine;
  name: string;
  plans: PlanRow[];
  orgs: number;
  purchased: number;
}

export const planRowsByLine = (orgs: Org[], order: ProductLine[]): LineRow[] => {
  const rows = planRows(orgs);
  return order
    .map((line) => {
      const plans = rows.filter((r) => r.line === line);
      const orgCount = orgs.filter((o) => plans.some((r) => o.seats.some((x) => x.planUuid === r.plan.uuid && live(x)))).length;
      return { line, name: PRODUCT_NAME[line] ?? line, plans, orgs: orgCount, purchased: plans.reduce((n, r) => n + r.purchased, 0) };
    })
    .filter((l) => l.plans.length > 0);
};

/* ----------------------------------------------------------- organizations */

export interface OrgRow {
  org: Org;
  id: string;
  name: string;
  code: string;
  status: SubStatus;
  owner: string;
  people: number;
  locations: number;
  seats: SeatCounts;
  renewal: string | null;
  cycle: string;
  mainPlan: string;
  planCount: number;
}

export const orgRows = (orgs: Org[]): OrgRow[] => {
  const plans = allPlans(orgs);
  return orgs.map((o) => ({
    org: o,
    id: o.org.id,
    name: o.org.name,
    code: o.org.code,
    status: subStatus(o),
    owner: o.people.find((p) => p.id === o.org.ownerPersonId)?.name ?? '—',
    people: o.people.length,
    locations: o.locations.length,
    seats: orgSeats(o),
    renewal: o.subscription?.renewal ?? null,
    cycle: o.subscription ? (o.subscription.cycle === 'YEARLY' ? 'Annual' : 'Monthly') : '—',
    mainPlan: o.subscription ? planNameIn(plans, o.subscription.mainPlanUuid) : '—',
    planCount: new Set(o.seats.filter(live).map((x) => x.planUuid)).size,
  }));
};

export interface OrgFilter {
  q: string;
  status: string;
  plan: string;
  org: string;
}
export const EMPTY_ORG_FILTER: OrgFilter = { q: '', status: 'all', plan: 'all', org: 'all' };

export const filterOrgRows = (rows: OrgRow[], f: Partial<OrgFilter>): OrgRow[] => {
  const q = (f.q ?? '').trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.owner.toLowerCase().includes(q)) &&
      (!f.status || f.status === 'all' || r.status === f.status) &&
      (!f.org || f.org === 'all' || r.id === f.org) &&
      (!f.plan || f.plan === 'all' || r.org.seats.some((x) => live(x) && x.planUuid === f.plan)),
  );
};

/* ---------------------------------------------------------------- dashboard */

export interface Dashboard {
  seats: SeatCounts;
  orgs: number;
  activeOrgs: number;
  byStatus: Record<string, number>;
  invitations: number;
  invitationsInRange: number;
  subscriptions: number;
  alerts: Alert[];
  planMix: { name: string; seats: number }[];
}

export const dashboard = (orgs: Org[], range: Range): Dashboard => {
  const today = todayOf(orgs);
  const from = rangeStart(today, range);
  const rows = orgRows(orgs);
  const invited = orgs.flatMap((o) => o.seats.filter((x) => x.status === 'invited'));
  const plans = allPlans(orgs);
  const mix = new Map<string, number>();
  for (const o of orgs) for (const x of o.seats) if (live(x)) mix.set(x.planUuid, (mix.get(x.planUuid) ?? 0) + 1);
  return {
    seats: totalSeats(orgs),
    orgs: orgs.length,
    activeOrgs: rows.filter((r) => r.status === 'Active' || r.status === 'Trial').length,
    byStatus: countBy(rows, (r) => r.status),
    invitations: invited.length,
    invitationsInRange: invited.filter((x) => inRange(x.boughtAt, from)).length,
    subscriptions: orgs.filter((o) => o.org.subscribed && o.subscription).length,
    alerts: billingAlerts(orgs, range),
    planMix: Array.from(mix, ([uuid, seats]) => ({ name: planNameIn(plans, uuid), seats })).sort((a, b) => b.seats - a.seats),
  };
};

/* ------------------------------------------------------------ billing alerts */

export type AlertKind = 'failed_payment' | 'due_invoice' | 'on_hold' | 'suspended' | 'renews_soon' | 'cancelling' | 'low_wallet';
export interface Alert {
  kind: AlertKind;
  orgId: string;
  orgName: string;
  text: string;
  severity: 'bad' | 'warn';
}

export const ALERT_LABEL: Record<AlertKind, string> = {
  failed_payment: 'Failed payment',
  due_invoice: 'Invoice due or failed',
  on_hold: 'Account on hold',
  suspended: 'Account suspended',
  renews_soon: 'Renews within 7 days',
  cancelling: 'Cancels at renewal',
  low_wallet: 'Wallet empty',
};

/* Payment and invoice alerts follow the date range; account state alerts are
   always current. */
export const billingAlerts = (orgs: Org[], range: Range = 'all'): Alert[] => {
  const out: Alert[] = [];
  const from = rangeStart(todayOf(orgs), range);
  for (const o of orgs) {
    const base = { orgId: o.org.id, orgName: o.org.name };
    const failed = o.payments.filter((p) => p.status === 'failed' && inRange(p.at, from)).length;
    if (failed) out.push({ ...base, kind: 'failed_payment', severity: 'bad', text: `${failed} failed payment${failed === 1 ? '' : 's'}` });
    const due = o.invoices.filter((i) => (i.status === 'due' || i.status === 'failed') && inRange(i.at, from)).length;
    if (due) out.push({ ...base, kind: 'due_invoice', severity: 'warn', text: `${due} invoice${due === 1 ? '' : 's'} unpaid` });
    if (o.org.state === 'suspended') out.push({ ...base, kind: 'suspended', severity: 'bad', text: 'Account suspended' });
    if (o.org.state === 'hold') out.push({ ...base, kind: 'on_hold', severity: 'warn', text: 'Account on hold' });
    const sub = o.subscription;
    if (sub && o.org.subscribed) {
      const left = daysBetween(o.today, sub.renewal);
      if (left >= 0 && left <= 7) out.push({ ...base, kind: 'renews_soon', severity: 'warn', text: `Renews in ${left} day${left === 1 ? '' : 's'}` });
      if (sub.cancelAtRenewal) out.push({ ...base, kind: 'cancelling', severity: 'warn', text: 'Set to cancel at renewal' });
    }
    if (o.org.subscribed && o.wallet.balanceCents <= 0 && o.wallet.autoTopUp.on === false) out.push({ ...base, kind: 'low_wallet', severity: 'warn', text: 'Wallet is empty and auto top-up is off' });
  }
  return out;
};

/* ------------------------------------------------------------ subscriptions */

export interface SubRow {
  org: Org;
  orgId: string;
  orgName: string;
  status: SubStatus;
  cycle: string;
  renewal: string | null;
  seats: number;
  plans: { uuid: string; name: string; seats: number }[];
}

export const subRows = (orgs: Org[]): SubRow[] => {
  const plans = allPlans(orgs);
  return orgs
    .filter((o) => o.org.subscribed && o.subscription)
    .map((o) => {
      const byPlan = new Map<string, number>();
      for (const x of o.seats) if (live(x)) byPlan.set(x.planUuid, (byPlan.get(x.planUuid) ?? 0) + 1);
      return {
        org: o,
        orgId: o.org.id,
        orgName: o.org.name,
        status: subStatus(o),
        cycle: o.subscription!.cycle === 'YEARLY' ? 'Annual' : 'Monthly',
        renewal: o.subscription!.renewal,
        seats: Array.from(byPlan.values()).reduce((a, b) => a + b, 0),
        plans: Array.from(byPlan, ([uuid, seats]) => ({ uuid, name: planNameIn(plans, uuid), seats })),
      };
    });
};

/* "By plan": for each plan, the organizations that hold seats on it. */
export const subsByPlan = (orgs: Org[]): { plan: PricingPlan; seats: number; orgs: { orgId: string; orgName: string; status: SubStatus; seats: number }[] }[] => {
  const rows = subRows(orgs);
  return allPlans(orgs)
    .map((plan) => {
      const held = rows
        .map((r) => ({ orgId: r.orgId, orgName: r.orgName, status: r.status, seats: r.plans.find((p) => p.uuid === plan.uuid)?.seats ?? 0 }))
        .filter((r) => r.seats > 0);
      return { plan, seats: held.reduce((n, r) => n + r.seats, 0), orgs: held };
    })
    .filter((p) => p.orgs.length > 0);
};

/* Organizations whose seats are on more than one plan (the per-seat model makes
   this normal; the page shows the count so it is never a surprise). */
export const onMorePlans = (orgs: Org[]): number => subRows(orgs).filter((r) => r.plans.length > 1).length;

/* --------------------------------------------------------------- locations */

export interface LocRow {
  orgId: string;
  orgName: string;
  id: string;
  name: string;
  region: string;
  address: string;
  active: boolean;
  admin: string;
  adminInvited: boolean;
  orgCode: string;
  subId: string | null;
  people: number;
  seats: number;
}

export const locationRowsAll = (orgs: Org[]): LocRow[] =>
  orgs.flatMap((o) =>
    o.locations.map((l) => {
      const ids = new Set(o.people.filter((p) => p.locationId === l.id).map((p) => p.id));
      const adminOf = o.people.find((p) => p.id === l.adminPersonId);
      return {
        orgId: o.org.id,
        orgName: o.org.name,
        id: l.id,
        name: l.name,
        region: l.region,
        address: l.address,
        active: l.active,
        admin: adminOf?.role === 'location_admin' ? adminOf.name : 'None',
        adminInvited: Boolean(adminOf && adminOf.role === 'location_admin' && o.seats.some((x) => x.personId === adminOf.id && x.status === 'invited')),
        orgCode: o.org.code,
        subId: o.subscription?.id ?? null,
        people: ids.size,
        seats: o.seats.filter((x) => live(x) && x.personId && ids.has(x.personId)).length,
      };
    }),
  );

export const filterLocRows = (rows: LocRow[], f: { q?: string; org?: string; status?: string }): LocRow[] => {
  const q = (f.q ?? '').trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!q || r.name.toLowerCase().includes(q) || r.address.toLowerCase().includes(q) || r.region.toLowerCase().includes(q)) &&
      (!f.org || f.org === 'all' || r.orgId === f.org) &&
      (!f.status || f.status === 'all' || (f.status === 'active') === r.active),
  );
};

/* ------------------------------------------------------------ licence rows */

export interface LicenceRow {
  key: string;
  orgId: string;
  orgName: string;
  seatId: string;
  person: Person | null;
  name: string;
  email: string;
  location: string;
  planUuid: string;
  planName: string;
  status: Seat['status'];
  scheduledTo: string | null;
}

export const licenceRows = (orgs: Org[]): LicenceRow[] => {
  const plans = allPlans(orgs);
  return orgs.flatMap((o) =>
    o.seats.filter(live).map((x) => {
      const person = o.people.find((p) => p.id === x.personId) ?? null;
      return {
        key: `${o.org.id}:${x.id}`,
        orgId: o.org.id,
        orgName: o.org.name,
        seatId: x.id,
        person,
        name: person?.name ?? (x.invitedEmail ? 'Invited' : 'Unassigned'),
        email: person?.email ?? x.invitedEmail ?? '',
        location: o.locations.find((l) => l.id === person?.locationId)?.name ?? '—',
        planUuid: x.planUuid,
        planName: planNameIn(plans, x.planUuid),
        status: x.status,
        scheduledTo: x.scheduled ? planNameIn(plans, x.scheduled.toPlanUuid) : null,
      };
    }),
  );
};

export interface LicenceFilter {
  q: string;
  org: string;
  plan: string;
  status: string;
}
export const EMPTY_LICENCE_FILTER: LicenceFilter = { q: '', org: 'all', plan: 'all', status: 'all' };

export const filterLicences = (rows: LicenceRow[], f: Partial<LicenceFilter>): LicenceRow[] => {
  const q = (f.q ?? '').trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.orgName.toLowerCase().includes(q)) &&
      (!f.org || f.org === 'all' || r.orgId === f.org) &&
      (!f.plan || f.plan === 'all' || r.planUuid === f.plan) &&
      (!f.status || f.status === 'all' || r.status === f.status),
  );
};

/* ------------------------------------------------------------------ add-ons */

export interface AddonOrgRow {
  orgId: string;
  orgName: string;
  addonId: string;
  addonName: string;
  qty: number;
  assigned: number;
  people: { id: string; name: string }[];
}

export const addonOrgRows = (orgs: Org[]): AddonOrgRow[] =>
  orgs.flatMap((o) =>
    o.heldAddons.map((h) => ({
      orgId: o.org.id,
      orgName: o.org.name,
      addonId: h.addonId,
      addonName: o.addonCatalogue.find((a) => a.id === h.addonId)?.name ?? h.addonId,
      qty: h.qty,
      assigned: h.assignedPersonIds.length,
      people: h.assignedPersonIds.map((id) => ({ id, name: o.people.find((p) => p.id === id)?.name ?? id })),
    })),
  );

export interface AddonRow {
  addonId: string;
  name: string;
  per: string;
  orgs: number;
  qty: number;
  assigned: number;
  people: { id: string; name: string; orgName: string }[];
}

export const addonRowsByAddon = (orgs: Org[]): AddonRow[] => {
  const names = new Map<string, { name: string; per: string }>();
  for (const o of orgs) for (const a of o.addonCatalogue) if (!names.has(a.id)) names.set(a.id, { name: a.name, per: a.per });
  const rows = addonOrgRows(orgs);
  return Array.from(names, ([addonId, meta]) => {
    const held = rows.filter((r) => r.addonId === addonId);
    return {
      addonId,
      name: meta.name,
      per: meta.per,
      orgs: new Set(held.map((r) => r.orgId)).size,
      qty: held.reduce((n, r) => n + r.qty, 0),
      assigned: held.reduce((n, r) => n + r.assigned, 0),
      people: held.flatMap((r) => r.people.map((p) => ({ ...p, orgName: r.orgName }))),
    };
  }).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
};

/* ------------------------------------------------------------------- usage */

export type LimitState = 'full' | 'near' | 'ok';
export const limitState = (pct: number): LimitState => (pct >= FULL_PCT ? 'full' : pct >= NEAR_LIMIT_PCT ? 'near' : 'ok');

export interface UsageRow {
  orgId: string;
  orgName: string;
  planUuid: string;
  planName: string;
  purchased: number;
  used: number;
  pct: number;
  state: LimitState;
}

/* Seats used against seats bought, per organization and plan. */
export const usageRows = (orgs: Org[]): UsageRow[] => {
  const plans = allPlans(orgs);
  const out: UsageRow[] = [];
  for (const o of orgs) {
    const uuids = Array.from(new Set(o.seats.filter(live).map((x) => x.planUuid)));
    for (const uuid of uuids) {
      const c = seatCounts(o.seats.filter((x) => x.planUuid === uuid));
      out.push({ orgId: o.org.id, orgName: o.org.name, planUuid: uuid, planName: planNameIn(plans, uuid), purchased: c.purchased, used: c.assigned + c.pending, pct: c.utilisation, state: limitState(c.utilisation) });
    }
  }
  return out.sort((a, b) => b.pct - a.pct || a.orgName.localeCompare(b.orgName));
};

/* -------------------------------------------------------- orders & invoices */

export interface OrderRow extends Order {
  orgId: string;
  orgName: string;
  payment: Payment | null;
}
export const orderRowsAll = (orgs: Org[]): OrderRow[] =>
  orgs
    .flatMap((o) => o.orders.map((x) => ({ ...x, orgId: o.org.id, orgName: o.org.name, payment: o.payments.find((p) => p.orderId === x.id) ?? null })))
    .sort((a, b) => b.at.localeCompare(a.at));

export interface InvoiceRow extends Invoice {
  orgId: string;
  orgName: string;
}
export const invoiceRowsAll = (orgs: Org[]): InvoiceRow[] =>
  orgs.flatMap((o) => o.invoices.map((x) => ({ ...x, orgId: o.org.id, orgName: o.org.name }))).sort((a, b) => b.at.localeCompare(a.at));

export interface PaymentRow extends Payment {
  orgId: string;
  orgName: string;
}
export const paymentRowsAll = (orgs: Org[]): PaymentRow[] =>
  orgs.flatMap((o) => o.payments.map((x) => ({ ...x, orgId: o.org.id, orgName: o.org.name }))).sort((a, b) => b.at.localeCompare(a.at));

/* Sum of the amounts in cents; a null amount counts as zero. */
export const sumCents = (xs: (number | null | undefined)[]): number => xs.reduce<number>((n, v) => n + (v ?? 0), 0);

/* -------------------------------------------------------------------- audit */

export interface AuditRow extends ActivityEntry {
  orgId: string;
  orgName: string;
}
export const auditRows = (orgs: Org[]): AuditRow[] =>
  orgs.flatMap((o) => o.activity.map((a) => ({ ...a, orgId: o.org.id, orgName: o.org.name }))).sort((a, b) => b.at.localeCompare(a.at));

export const filterAudit = (rows: AuditRow[], f: { q?: string; org?: string; result?: string; from?: string | null }): AuditRow[] => {
  const q = (f.q ?? '').trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!q || `${r.actor} ${r.action} ${r.detail}`.toLowerCase().includes(q)) &&
      (!f.org || f.org === 'all' || r.orgId === f.org) &&
      (!f.result || f.result === 'all' || r.result === f.result) &&
      inRange(r.at, f.from ?? null),
  );
};

/* ------------------------------------------------------------------ reports */

export interface UtilisationReportRow {
  orgId: string;
  orgName: string;
  purchased: number;
  assigned: number;
  pending: number;
  available: number;
  utilisation: number;
}
export const seatUtilisationReport = (orgs: Org[]): UtilisationReportRow[] =>
  orgs.map((o) => ({ orgId: o.org.id, orgName: o.org.name, ...orgSeats(o) })).sort((a, b) => b.utilisation - a.utilisation);

export const subscriptionStatusReport = (orgs: Org[]): { status: SubStatus; orgs: number; seats: number }[] => {
  const rows = orgRows(orgs);
  return SUB_STATUSES.map((status) => {
    const m = rows.filter((r) => r.status === status);
    return { status, orgs: m.length, seats: m.reduce((n, r) => n + r.seats.purchased, 0) };
  }).filter((r) => r.orgs > 0);
};


/* ---------------------------------------------------- dashboard: activity */

export interface ActivityTotals {
  invoices: number;
  payments: number;
  failedPayments: number;
  newOrgs: number;
  seatsBought: number;
  invitations: number;
  planChanges: number;
  walletTopups: number;
}

/* What happened on the platform in the range, counted from each organization's own records. */
export const activityTotals = (orgs: Org[], range: Range): ActivityTotals => {
  const from = rangeStart(todayOf(orgs), range);
  const all = <T extends { at: string }>(pick: (o: Org) => T[]): T[] => orgs.flatMap(pick).filter((x) => inRange(x.at, from));
  return {
    invoices: all((o) => o.invoices).length,
    payments: all((o) => o.payments).length,
    failedPayments: all((o) => o.payments).filter((p) => p.status === 'failed').length,
    newOrgs: orgs.filter((o) => inRange(o.org.createdAt, from)).length,
    seatsBought: orgs.flatMap((o) => o.seats.filter((x) => inRange(x.boughtAt, from))).length,
    invitations: orgs.flatMap((o) => o.seats.filter((x) => x.status === 'invited' && inRange(x.boughtAt, from))).length,
    planChanges: all((o) => o.orders).filter((x) => x.kind === 'plan_change').length,
    walletTopups: all((o) => o.walletEntries).filter((w) => w.kind === 'topup').length,
  };
};

/* Invoices issued per month, oldest first (for the small area chart). */
export const invoicesByMonth = (orgs: Org[]): { month: string; count: number }[] => {
  const by = countBy(orgs.flatMap((o) => o.invoices), (i) => i.at.slice(0, 7));
  return Object.keys(by).sort().map((month) => ({ month, count: by[month] }));
};

/* ------------------------------------------------------ subscriptions: plan cards */

export interface PlanCardRow extends PlanRow {
  /* What the seats on this plan cost per month at list price, from the plan record. */
  monthlyCents: number | null;
  mainOrgs: number;
  inUse: number;
  utilisation: number;
  holders: { orgId: string; orgName: string; main: boolean; inUse: number; purchased: number }[];
}

/* One card per plan that has seats: counts, list-price cost, who holds it and whether it is their main plan. */
export const planCards = (orgs: Org[]): PlanCardRow[] =>
  planRows(orgs)
    .filter((r) => r.purchased > 0)
    .map((r) => {
      const unit = seatPrice(r.plan, 'MONTHLY');
      const holders = orgs
        .map((o) => {
          const mine = o.seats.filter((x) => x.planUuid === r.plan.uuid && live(x));
          return {
            orgId: o.org.id,
            orgName: o.org.name,
            main: o.subscription?.mainPlanUuid === r.plan.uuid,
            inUse: mine.filter((x) => x.status !== 'unassigned').length,
            purchased: mine.length,
          };
        })
        .filter((h) => h.purchased > 0);
      const inUse = r.assigned + r.pending;
      return {
        ...r,
        monthlyCents: unit ? unit.perMonthCents * r.purchased : null,
        mainOrgs: holders.filter((h) => h.main).length,
        inUse,
        utilisation: r.purchased ? Math.round((inUse / r.purchased) * 100) : 0,
        holders,
      };
    });

/* People holding more than one live seat. The per-seat model says one person, one seat, one plan. */
export const peopleOnMoreThanOnePlan = (orgs: Org[]): number =>
  orgs.reduce((n, o) => {
    const per = countBy(o.seats.filter((x) => live(x) && x.personId), (x) => x.personId as string);
    return n + Object.values(per).filter((c) => c > 1).length;
  }, 0);

/* ------------------------------------------------- usage per organization */

export interface OrgUsageRow {
  orgId: string;
  orgName: string;
  code: string;
  purchased: number;
  used: number;
  remaining: number;
  utilisation: number;
  state: LimitState;
  addonUse: { name: string; assigned: number; qty: number }[];
  allowance: string | null;
  periodFrom: string | null;
  periodTo: string | null;
}

const longDay = (iso: string): string => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/* One row per subscribed organization: seats used of seats bought, add-ons used, the period. Minutes and texts are not recorded, so they are not tracked. */
export const usageByOrg = (orgs: Org[]): OrgUsageRow[] =>
  orgs
    .filter((o) => o.org.subscribed && o.subscription)
    .map((o) => {
      const c = orgSeats(o);
      const used = c.assigned + c.pending;
      const main = o.plans.find((p) => p.uuid === o.subscription!.mainPlanUuid);
      const renewal = o.subscription!.renewal;
      const cycleDays = o.subscription!.cycle === 'YEARLY' ? 365 : 30;
      return {
        orgId: o.org.id,
        orgName: o.org.name,
        code: o.org.code,
        purchased: c.purchased,
        used,
        remaining: c.available,
        utilisation: c.utilisation,
        state: limitState(c.utilisation),
        addonUse: o.heldAddons.map((h) => ({ name: o.addonCatalogue.find((a) => a.id === h.addonId)?.name ?? h.addonId, assigned: h.assignedPersonIds.length, qty: h.qty })),
        allowance: main?.pricing_bullets?.[0] ?? null,
        periodFrom: renewal ? addDays(renewal, -cycleDays) : null,
        periodTo: renewal ? addDays(renewal, -1) : null,
      };
    })
    .sort((a, b) => a.orgName.localeCompare(b.orgName));

/* ----------------------------------------------------------- revenue report */

export interface MrrRow {
  orgId: string;
  orgName: string;
  code: string;
  planName: string;
  seats: number;
  planCents: number;
  addonCents: number;
  mrrCents: number;
  billedCents: number;
}

/* Monthly recurring revenue per organization at list price from the plan and add-on records. Before tax. */
export const mrrRows = (orgs: Org[]): MrrRow[] =>
  orgs
    .filter((o) => o.org.subscribed && o.subscription)
    .map((o) => {
      const planCents = o.seats.filter(live).reduce((n, s) => {
        const p = o.plans.find((x) => x.uuid === s.planUuid);
        return n + (p ? seatPrice(p, 'MONTHLY')?.perMonthCents ?? 0 : 0);
      }, 0);
      const addonCents = o.heldAddons.reduce((n, h) => n + (o.addonCatalogue.find((a) => a.id === h.addonId)?.priceCents ?? 0) * h.qty, 0);
      return {
        orgId: o.org.id,
        orgName: o.org.name,
        code: o.org.code,
        planName: planNameIn(o.plans, o.subscription!.mainPlanUuid),
        seats: o.seats.filter(live).length,
        planCents,
        addonCents,
        mrrCents: planCents + addonCents,
        billedCents: sumCents(o.invoices.filter((i) => i.status === 'paid').map((i) => i.totalCents)),
      };
    })
    .sort((a, b) => b.mrrCents - a.mrrCents);

/* Sentences about things worth a look. Information only. */
export const recommendations = (orgs: Org[]): string[] => {
  const out: string[] = [];
  for (const o of orgs) {
    if (!o.org.subscribed || !o.subscription) {
      out.push(`${o.org.name} signed up but has no subscription yet.`);
      continue;
    }
    const c = orgSeats(o);
    if (c.available > 0) out.push(`${o.org.name} has ${c.available} unused seat${c.available === 1 ? '' : 's'} billed every month.`);
    if (o.subscription.cancelAtRenewal) out.push(`${o.org.name} cancels at renewal on ${longDay(o.subscription.renewal)}.`);
    else out.push(`${o.org.name} renews on ${longDay(o.subscription.renewal)}.`);
  }
  for (const o of orgs)
    for (const h of o.heldAddons) {
      const free = h.qty - h.assignedPersonIds.length;
      if (free > 0) out.push(`${o.addonCatalogue.find((a) => a.id === h.addonId)?.name ?? h.addonId}: ${free} of ${h.qty} purchased seats are unassigned.`);
    }
  return out;
};

/* Revenue per plan: seats held and list price per month. */
export const revenueByPlan = (orgs: Org[]): { plan: string; orgs: number; seats: number; cents: number }[] =>
  planRows(orgs)
    .filter((r) => r.purchased > 0)
    .map((r) => ({ plan: r.plan.plan_name, orgs: r.orgs, seats: r.purchased, cents: (seatPrice(r.plan, 'MONTHLY')?.perMonthCents ?? 0) * r.purchased }))
    .sort((a, b) => b.cents - a.cents);

/* Revenue per add-on: quantity held and list price. */
export const revenueByAddon = (orgs: Org[]): { addon: string; orgs: number; qty: number; cents: number }[] => {
  const m = new Map<string, { addon: string; orgs: Set<string>; qty: number; cents: number }>();
  for (const o of orgs)
    for (const h of o.heldAddons) {
      const a = o.addonCatalogue.find((x) => x.id === h.addonId);
      const r = m.get(h.addonId) ?? { addon: a?.name ?? h.addonId, orgs: new Set<string>(), qty: 0, cents: 0 };
      r.orgs.add(o.org.id);
      r.qty += h.qty;
      r.cents += (a?.priceCents ?? 0) * h.qty;
      m.set(h.addonId, r);
    }
  return Array.from(m.values()).map((r) => ({ addon: r.addon, orgs: r.orgs.size, qty: r.qty, cents: r.cents })).sort((a, b) => b.cents - a.cents);
};

/* Renewals and cancellations: one row per subscribed organization, soonest renewal first. */
export const renewalRows = (orgs: Org[]): { orgId: string; orgName: string; renewal: string; cycle: string; cancelling: boolean; status: SubStatus }[] =>
  orgs
    .filter((o) => o.org.subscribed && o.subscription)
    .map((o) => ({ orgId: o.org.id, orgName: o.org.name, renewal: o.subscription!.renewal, cycle: o.subscription!.cycle === 'YEARLY' ? 'Annual' : 'Monthly', cancelling: o.subscription!.cancelAtRenewal, status: subStatus(o) }))
    .sort((a, b) => a.renewal.localeCompare(b.renewal));
