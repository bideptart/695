/* Licensing: who sees what, and the counts the Locations, License Assignment,
   Add-ons, Usage and Billing tabs show. Pure functions on the snapshot, so each
   rule is tested without a browser. No price is typed here: money comes from
   rules.ts and the plan records. */

import {
  addonAvailability,
  buildBill,
  parseDay,
  seatPrice,
  type AddonAvailability,
  type AddonLine,
  type Bill,
  type PricingPlan,
  type SeatLine,
} from './rules';
import type { AddonCatalogueItem, HeldAddon, LicensingSnapshot, Location, Person, Role, Seat } from './types';

/* ------------------------------------------------------------------ scope */

export interface Scope {
  role: Role;
  all: boolean;
  locationId: string | null;
  groupId: string | null;
}

export const scopeOf = (s: LicensingSnapshot): Scope => {
  const me = s.people.find((p) => p.id === s.me.personId);
  const role = s.me.role;
  const all = role === 'owner' || role === 'super_admin';
  return { role, all, locationId: all ? null : (me?.locationId ?? null), groupId: role === 'group_admin' ? (me?.groupId ?? null) : null };
};

export const personInScope = (sc: Scope, p: Person): boolean => {
  if (sc.all) return true;
  if (sc.groupId) return p.groupId === sc.groupId;
  if (sc.role === 'agent') return false;
  return p.locationId === sc.locationId;
};

export const scopedPeople = (s: LicensingSnapshot): Person[] => {
  const sc = scopeOf(s);
  return s.people.filter((p) => personInScope(sc, p));
};

export const scopedLocations = (s: LicensingSnapshot): Location[] => {
  const sc = scopeOf(s);
  return s.locations.filter((l) => sc.all || l.id === sc.locationId);
};

/* A seat is in scope when its holder is. Seats nobody holds (unassigned, or an
   invitation with no person record) belong to the organization's pool, which
   every admin sees as "available". */
export const scopedSeats = (s: LicensingSnapshot): Seat[] => {
  const sc = scopeOf(s);
  if (sc.all) return s.seats;
  const ids = new Set(scopedPeople(s).map((p) => p.id));
  return s.seats.filter((x) => (x.personId ? ids.has(x.personId) : x.status === 'unassigned'));
};

export const planOf = (s: LicensingSnapshot, uuid: string | null | undefined): PricingPlan | undefined => s.plans.find((p) => p.uuid === uuid);

export const planName = (s: LicensingSnapshot, uuid: string | null | undefined): string => planOf(s, uuid)?.plan_name ?? 'Unknown plan';

/* ------------------------------------------------------------ seat counts */

/* A revoked seat has been released and is not counted as bought. */
const counted = (x: Seat) => x.status !== 'revoked';

export interface SeatCounts {
  purchased: number;
  assigned: number;
  pending: number;
  available: number;
  /* Whole percent of purchased seats that are assigned or reserved. */
  utilisation: number;
}

export const seatCounts = (seats: Seat[]): SeatCounts => {
  let assigned = 0;
  let pending = 0;
  let available = 0;
  for (const x of seats) {
    if (!counted(x)) continue;
    if (x.status === 'assigned' || x.status === 'suspended') assigned += 1;
    else if (x.status === 'invited') pending += 1;
    else if (x.status === 'unassigned') available += 1;
  }
  const purchased = assigned + pending + available;
  return { purchased, assigned, pending, available, utilisation: purchased ? Math.round(((assigned + pending) / purchased) * 100) : 0 };
};

export interface InventoryRow extends SeatCounts {
  plan: PricingPlan;
  /* One period of the cycle at the plan's price; null when it has none. */
  periodCents: number | null;
}

export const inventoryByPlan = (s: LicensingSnapshot, seats: Seat[]): InventoryRow[] => {
  const cycle = s.subscription?.cycle ?? 'MONTHLY';
  const rows: InventoryRow[] = [];
  const uuids = Array.from(new Set(seats.filter(counted).map((x) => x.planUuid)));
  for (const uuid of uuids) {
    const plan = planOf(s, uuid);
    if (!plan) continue;
    const c = seatCounts(seats.filter((x) => x.planUuid === uuid));
    rows.push({ ...c, plan, periodCents: seatPrice(plan, cycle)?.periodCents ?? null });
  }
  return rows.sort((a, b) => a.plan.plan_name.localeCompare(b.plan.plan_name));
};

/* ---------------------------------------------------------- people rows */

export interface PersonRow {
  key: string;
  person: Person | null;
  name: string;
  email: string;
  seat: Seat | null;
}

const nameFromEmail = (e: string) => e.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/* One row per person in scope, with the seat they hold; plus a row for each
   invitation that has no person record yet. */
export const personRows = (s: LicensingSnapshot): PersonRow[] => {
  const people = scopedPeople(s);
  const seats = scopedSeats(s);
  const rows: PersonRow[] = people.map((p) => ({
    key: p.id,
    person: p,
    name: p.name,
    email: p.email,
    seat: seats.find((x) => x.personId === p.id && counted(x)) ?? null,
  }));
  for (const x of seats) {
    if (x.status === 'invited' && !x.personId && x.invitedEmail) {
      rows.push({ key: x.id, person: null, name: nameFromEmail(x.invitedEmail), email: x.invitedEmail, seat: x });
    }
  }
  return rows;
};

export interface PeopleFilter {
  q: string;
  locationId: string;
  groupId: string;
  role: string;
  planUuid: string;
  status: string;
}

export const EMPTY_PEOPLE_FILTER: PeopleFilter = { q: '', locationId: 'all', groupId: 'all', role: 'all', planUuid: 'all', status: 'all' };

export const filterPersonRows = (rows: PersonRow[], f: PeopleFilter): PersonRow[] => {
  const q = f.q.trim().toLowerCase();
  return rows.filter((r) => {
    if (q && !`${r.name} ${r.email}`.toLowerCase().includes(q)) return false;
    if (f.locationId !== 'all' && r.person?.locationId !== f.locationId) return false;
    if (f.groupId !== 'all' && r.person?.groupId !== f.groupId) return false;
    if (f.role !== 'all' && r.person?.role !== f.role) return false;
    if (f.planUuid !== 'all' && r.seat?.planUuid !== f.planUuid) return false;
    if (f.status === 'none') return !r.seat;
    if (f.status !== 'all' && r.seat?.status !== f.status) return false;
    return true;
  });
};

/* ---------------------------------------------------------------- add-ons */

export interface AddonRow {
  item: AddonCatalogueItem;
  availability: AddonAvailability;
  /* Unit price for one period on the owner's main plan; null = no price. */
  unitCents: number | null;
  held: HeldAddon | null;
  assigned: number;
}

const mainOverride = (s: LicensingSnapshot, item: AddonCatalogueItem) => {
  const uuid = s.subscription?.mainPlanUuid;
  return uuid ? item.overrides[uuid] : undefined;
};

export const addonUnitCents = (item: AddonCatalogueItem, override: { overridePriceCents: number | null } | undefined): number | null =>
  override?.overridePriceCents ?? item.priceCents;

export const addonRows = (s: LicensingSnapshot): { open: AddonRow[]; closed: AddonRow[] } => {
  const open: AddonRow[] = [];
  const closed: AddonRow[] = [];
  for (const item of s.addonCatalogue) {
    const override = mainOverride(s, item);
    const availability = addonAvailability(item, override);
    const held = s.heldAddons.find((h) => h.addonId === item.id) ?? null;
    const row: AddonRow = { item, availability, unitCents: addonUnitCents(item, override), held, assigned: held?.assignedPersonIds.length ?? 0 };
    (availability === 'not_offered' || availability === 'not_on_sale' ? closed : open).push(row);
  }
  return { open, closed };
};

/* Add-ons a seat's plan lets the person hold. */
export const addonOnPlan = (item: AddonCatalogueItem, planUuid: string): AddonAvailability =>
  addonAvailability(item, item.overrides[planUuid]);

export const whoUsesAddons = (s: LicensingSnapshot): { person: Person; seat: Seat | null; addonIds: string[] }[] => {
  const people = scopedPeople(s);
  const out: { person: Person; seat: Seat | null; addonIds: string[] }[] = [];
  for (const p of people) {
    const ids = s.heldAddons.filter((h) => h.assignedPersonIds.includes(p.id)).map((h) => h.addonId);
    if (ids.length) out.push({ person: p, seat: s.seats.find((x) => x.personId === p.id && counted(x)) ?? null, addonIds: ids });
  }
  return out;
};

/* ------------------------------------------------------------------- bill */

/* The next bill: every bought seat at its plan's price on the renewal day (a
   change scheduled on or before it is already applied), plus held add-ons. */
export const nextBill = (s: LicensingSnapshot): Bill | null => {
  const sub = s.subscription;
  if (!sub) return null;
  const seats: SeatLine[] = [];
  for (const x of s.seats) {
    if (!counted(x)) continue;
    const useNew = x.scheduled && parseDay(x.scheduled.effective) <= parseDay(sub.renewal);
    const plan = planOf(s, useNew ? x.scheduled!.toPlanUuid : x.planUuid);
    if (plan) seats.push({ seatId: x.id, plan });
  }
  const addons: AddonLine[] = [];
  for (const h of s.heldAddons) {
    const item = s.addonCatalogue.find((a) => a.id === h.addonId);
    if (!item) continue;
    const ov = mainOverride(s, item);
    if (ov?.state === 'INCLUDED') continue;
    addons.push({ addonId: item.id, name: item.name, qty: h.qty, unitCents: addonUnitCents(item, ov) ?? 0 });
  }
  return buildBill(seats, addons, sub.cycle, s.org.taxRate);
};

/* ------------------------------------------------------------- locations */

export interface LocationRow {
  location: Location;
  admin: Person | null;
  counts: SeatCounts;
  /* Per-month cost of the seats working here; null when prices are hidden. */
  monthlyCents: number | null;
  seatsHere: number;
}

export const locationRows = (s: LicensingSnapshot): LocationRow[] =>
  scopedLocations(s).map((location) => {
    const ids = new Set(s.people.filter((p) => p.locationId === location.id).map((p) => p.id));
    const seats = s.seats.filter((x) => x.personId && ids.has(x.personId) && counted(x));
    const cycle = s.subscription?.cycle ?? 'MONTHLY';
    let monthly = 0;
    for (const x of seats) {
      const plan = planOf(s, x.planUuid);
      const p = plan ? seatPrice(plan, cycle) : null;
      if (p) monthly += p.perMonthCents;
    }
    return {
      location,
      admin: s.people.find((p) => p.id === location.adminPersonId) ?? null,
      counts: seatCounts(seats),
      monthlyCents: s.showPrices ? monthly : null,
      seatsHere: seats.length,
    };
  });

export interface LocationFilter {
  q: string;
  status: 'all' | 'active' | 'deactivated';
  region: string;
  sort: 'name' | 'seats' | 'cost' | 'status';
  dir: 'asc' | 'desc';
}

export const EMPTY_LOCATION_FILTER: LocationFilter = { q: '', status: 'all', region: 'all', sort: 'name', dir: 'asc' };

export const filterLocations = (rows: LocationRow[], f: LocationFilter): LocationRow[] => {
  const q = f.q.trim().toLowerCase();
  const key = (r: LocationRow): string | number => {
    if (f.sort === 'seats') return r.seatsHere;
    if (f.sort === 'cost') return r.monthlyCents ?? 0;
    if (f.sort === 'status') return r.location.active ? 0 : 1;
    return r.location.name.toLowerCase();
  };
  const dir = f.dir === 'desc' ? -1 : 1;
  return rows
    .filter((r) => {
      const l = r.location;
      if (q && !`${l.name} ${l.address} ${l.region}`.toLowerCase().includes(q)) return false;
      if (f.status === 'active' && !l.active) return false;
      if (f.status === 'deactivated' && l.active) return false;
      return f.region === 'all' || l.region === f.region;
    })
    .sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
};

export const REGIONS: Record<string, string[]> = {
  'North America': ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix', 'America/Anchorage', 'America/Toronto', 'America/Vancouver', 'America/Mexico_City'],
  'Latin America': ['America/Bogota', 'America/Lima', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires', 'America/Santiago'],
  Europe: ['Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Amsterdam', 'Europe/Warsaw'],
  'Middle East & Africa': ['Asia/Dubai', 'Asia/Riyadh', 'Africa/Cairo', 'Africa/Lagos', 'Africa/Nairobi', 'Africa/Johannesburg'],
  'Asia Pacific': ['Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Asia/Manila', 'Australia/Sydney', 'Pacific/Auckland'],
};

export const emailOk = (e: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

export interface LocationDraft {
  name: string;
  address: string;
  region: string;
  timezone: string;
  adminMode: 'keep' | 'existing' | 'new';
  adminPersonId: string;
  adminName: string;
  adminEmail: string;
}

/* Problems with a location form, in the order the person meets the fields.
   `editingId` exempts the location's own name from the duplicate check. */
export const locationErrors = (d: LocationDraft, s: LicensingSnapshot, editingId: string | null): string[] => {
  const e: string[] = [];
  const name = d.name.trim();
  if (name.length < 2) e.push('Enter a location name.');
  else if (s.locations.some((l) => l.id !== editingId && l.name.trim().toLowerCase() === name.toLowerCase())) e.push('Another location already uses this name.');
  if (d.address.trim().length < 6) e.push('Enter the address.');
  if (!REGIONS[d.region]) e.push('Choose a region.');
  else if (!REGIONS[d.region].includes(d.timezone)) e.push(`Choose a time zone in ${d.region}.`);
  if (d.adminMode === 'new') {
    if (d.adminName.trim().length < 2) e.push("Enter the new Location Admin's name.");
    if (!emailOk(d.adminEmail)) e.push('Enter a valid e-mail address.');
    else if (s.people.some((p) => p.email.toLowerCase() === d.adminEmail.trim().toLowerCase())) e.push('That e-mail address already belongs to a person.');
  }
  if (d.adminMode === 'existing' && !d.adminPersonId) e.push('Choose the person who becomes Location Admin.');
  return e;
};

/* Seats held in a location, to warn before it is deactivated. */
export const seatsHeldIn = (s: LicensingSnapshot, locationId: string): number => {
  const ids = new Set(s.people.filter((p) => p.locationId === locationId).map((p) => p.id));
  return s.seats.filter((x) => x.personId && ids.has(x.personId) && (x.status === 'assigned' || x.status === 'suspended')).length;
};

/* ---------------------------------------------------------- order helpers */

/* The billing records as the screens read them, whatever an older or newer
   server sent: amounts as integer cents (a string or a float becomes a whole
   number; a missing amount stays null on an order, 0 elsewhere), `at` as an ISO
   timestamp, `paidAt` as YYYY-MM-DD, and each list newest first. The server
   (licensing/lib/billingHistory.js) already sends this shape; this only makes
   sure a value always displays. */
const centsOf = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};
const isoOf = (v: unknown): string => {
  const t = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return `${t}T00:00:00.000Z`;
  const d = new Date(t.includes('T') || !t ? t : `${t.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? t : d.toISOString();
};
const dayOf = (v: unknown): string | null => (v ? (/^(\d{4}-\d{2}-\d{2})/.exec(String(v))?.[1] ?? null) : null);
const newestFirst = <T extends { at: string }>(a: T, b: T) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);

export const normaliseRecords = (s: LicensingSnapshot): LicensingSnapshot => ({
  ...s,
  orders: (s.orders ?? []).map((o) => ({ ...o, at: isoOf(o.at), amountCents: centsOf(o.amountCents) })).sort(newestFirst),
  invoices: (s.invoices ?? [])
    .map((i) => ({
      ...i,
      at: isoOf(i.at),
      paidAt: i.paidAt === undefined ? undefined : dayOf(i.paidAt),
      subtotalCents: centsOf(i.subtotalCents) ?? 0,
      taxCents: centsOf(i.taxCents) ?? 0,
      totalCents: centsOf(i.totalCents) ?? 0,
      lines: (i.lines ?? []).map((l) => ({ ...l, qty: Number(l.qty) || 0, unitCents: centsOf(l.unitCents) ?? 0, amountCents: centsOf(l.amountCents) ?? 0 })),
    }))
    .sort(newestFirst),
  payments: (s.payments ?? []).map((p) => ({ ...p, at: isoOf(p.at), amountCents: centsOf(p.amountCents) ?? 0, paidAt: p.paidAt === undefined ? undefined : dayOf(p.paidAt) })).sort(newestFirst),
});

export type HistoryItem = { id: string; at: string; kind: string; text: string; amountCents: number | null };

/* Orders, invoices, payments and wallet movements as one newest-first list. */
export const billingHistory = (s: LicensingSnapshot): HistoryItem[] => {
  const items: HistoryItem[] = [
    ...s.orders.map((o) => ({ id: o.id, at: o.at, kind: 'Order', text: o.summary, amountCents: o.amountCents })),
    ...s.invoices.map((i) => ({ id: i.id, at: i.at, kind: 'Invoice', text: `Invoice for ${i.period} (${i.status})`, amountCents: i.totalCents })),
    ...s.payments.map((p) => ({ id: p.id, at: p.at, kind: 'Payment', text: p.note || `Payment ${p.status}`, amountCents: p.amountCents })),
    ...s.walletEntries.map((w) => ({ id: w.id, at: w.at, kind: 'Credits', text: w.note, amountCents: w.amountCents })),
  ];
  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
};

/* Which Billing & Orders sub-tabs a role may open. Money screens are hidden
   when the snapshot says prices are hidden (Location Admin). */
export const billingSubTabIds = (showPrices: boolean): string[] =>
  showPrices ? ['dashboard', 'estimate', 'licences', 'orders', 'history', 'activity'] : ['dashboard', 'licences', 'activity'];
