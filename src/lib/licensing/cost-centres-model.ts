/* Cost centres for the Billing screens: who a seat's cost is reported against.

   Cost centres are labels for REPORTS. They never change an invoice, a total or a
   tax. The rules (what a code is, the 100% rule, which split wins, rounding) are in
   lib/cost-centres.ts; this file only works out each seat's monthly cost and
   spreads it over the split that applies, then builds the three reports.

   A seat's split is the most specific one set: the person's own, else the one on
   their licence type (plan), else the one on their location. Nothing set anywhere
   means "Unassigned", 100%, which is a real answer for a report, not an error. */

import { resolveAllocation, splitAmount, type Allocation, type AllocationLevel, type CostCentre } from '../cost-centres';
import { seatPrice } from './rules';
import { planOf } from './scope';
import { liveSeats } from './view';
import type { LicensingSnapshot } from './types';

export const UNASSIGNED = 'UNASSIGNED';

export interface Allocations {
  person: Record<string, Allocation[]>;
  licence: Record<string, Allocation[]>;
  location: Record<string, Allocation[]>;
}

export const EMPTY_ALLOCATIONS: Allocations = { person: {}, licence: {}, location: {} };

const cleanParts = (v: unknown): Allocation[] =>
  Array.isArray(v)
    ? v
        .filter((p) => p && typeof p.code === 'string' && p.code)
        .map((p) => ({ code: String(p.code), percent: Number(p.percent) || 0 }))
    : [];

const cleanLevel = (v: unknown): Record<string, Allocation[]> => {
  const out: Record<string, Allocation[]> = {};
  if (v && typeof v === 'object') {
    for (const [k, parts] of Object.entries(v as Record<string, unknown>)) {
      const c = cleanParts(parts);
      if (c.length) out[k] = c;
    }
  }
  return out;
};

/* What was stored, made safe: anything not shaped like a split is dropped. */
export const readAllocations = (raw: unknown): Allocations => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { person: cleanLevel(r.person), licence: cleanLevel(r.licence), location: cleanLevel(r.location) };
};

export const readCentres = (raw: unknown): CostCentre[] =>
  Array.isArray(raw)
    ? raw
        .filter((c) => c && typeof c.code === 'string')
        .map((c) => ({ code: String(c.code), name: String(c.name ?? ''), externalReference: c.externalReference ? String(c.externalReference) : undefined, archived: Boolean(c.archived) }))
    : [];

export interface SeatCost {
  seatId: string;
  personId: string | null;
  person: string;
  email: string;
  locationId: string;
  locationName: string;
  planUuid: string;
  planName: string;
  status: string;
  /* A seat nobody holds yet. */
  free: boolean;
  monthlyCents: number;
  /* Cents a month per cost centre (UNASSIGNED when no split applies). */
  split: { code: string; cents: number }[];
  from: AllocationLevel | 'none';
}

export const seatCosts = (s: LicensingSnapshot, allocs: Allocations): SeatCost[] => {
  const cycle = s.subscription?.cycle ?? 'MONTHLY';
  const people = new Map(s.people.map((p) => [p.id, p]));
  const locations = new Map(s.locations.map((l) => [l.id, l]));
  return liveSeats(s).map((x) => {
    const plan = planOf(s, x.planUuid);
    const person = x.personId ? people.get(x.personId) : undefined;
    const price = plan ? seatPrice(plan, cycle) : null;
    const monthlyCents = price?.perMonthCents ?? 0;
    const locationId = person?.locationId ?? '';
    const { parts, from } = resolveAllocation({ person: x.personId ? allocs.person[x.personId] : undefined, licence: allocs.licence[x.planUuid], location: locationId ? allocs.location[locationId] : undefined });
    const split = parts.length
      ? splitAmount(monthlyCents / 100, parts).map((r) => ({ code: r.code, cents: Math.round(r.amount * 100) }))
      : [{ code: UNASSIGNED, cents: monthlyCents }];
    return {
      seatId: x.id,
      personId: x.personId,
      person: person?.name || x.invitedEmail || 'Free seat',
      email: person?.email || x.invitedEmail || '',
      locationId,
      locationName: locations.get(locationId)?.name ?? '',
      planUuid: x.planUuid,
      planName: plan?.plan_name ?? 'Unknown plan',
      status: x.status,
      free: !x.personId && x.status === 'unassigned',
      monthlyCents,
      split,
      from,
    };
  });
};

export interface SummaryRow {
  code: string;
  name: string;
  /* Seats counted by their share, so a seat split 50/50 is half a seat in each. */
  seats: number;
  monthlyCents: number;
}

export const summaryReport = (costs: SeatCost[], directory: CostCentre[]): SummaryRow[] => {
  const by = new Map<string, SummaryRow>();
  for (const c of costs) {
    const total = c.monthlyCents || 0;
    for (const part of c.split) {
      const row = by.get(part.code) ?? { code: part.code, name: directory.find((d) => d.code === part.code)?.name ?? (part.code === UNASSIGNED ? 'Not allocated' : part.code), seats: 0, monthlyCents: 0 };
      row.monthlyCents += part.cents;
      row.seats += total > 0 ? part.cents / total : 1 / c.split.length;
      by.set(part.code, row);
    }
  }
  return Array.from(by.values()).sort((a, b) => b.monthlyCents - a.monthlyCents || a.code.localeCompare(b.code));
};

export interface LicenceRow {
  planUuid: string;
  planName: string;
  seats: number;
  free: number;
  monthlyCents: number;
  split: { code: string; cents: number }[];
}

export const licenceReport = (costs: SeatCost[]): LicenceRow[] => {
  const by = new Map<string, LicenceRow>();
  for (const c of costs) {
    const row = by.get(c.planUuid) ?? { planUuid: c.planUuid, planName: c.planName, seats: 0, free: 0, monthlyCents: 0, split: [] };
    row.seats += 1;
    if (c.free) row.free += 1;
    row.monthlyCents += c.monthlyCents;
    for (const p of c.split) {
      const at = row.split.find((x) => x.code === p.code);
      if (at) at.cents += p.cents;
      else row.split.push({ ...p });
    }
    by.set(c.planUuid, row);
  }
  return Array.from(by.values()).sort((a, b) => b.monthlyCents - a.monthlyCents || a.planName.localeCompare(b.planName));
};

export const personReport = (costs: SeatCost[]): SeatCost[] => costs.filter((c) => !c.free).sort((a, b) => a.person.localeCompare(b.person));

export const splitText = (split: { code: string; cents: number }[], monthlyCents: number): string =>
  split
    .map((p) => (monthlyCents > 0 ? `${p.code} ${Math.round((p.cents / monthlyCents) * 100)}%` : p.code))
    .join(' · ');

/* The three reports as a header and rows. They are written to a file by
   downloadCsv (lib/csv-download.ts), which guards every cell against formulas. */
export interface Table {
  head: string[];
  rows: (string | number)[][];
}

const dollars = (cents: number): string => (cents / 100).toFixed(2);

export const summaryTable = (rows: SummaryRow[]): Table => ({
  head: ['Cost centre code', 'Name', 'Seats (by share)', 'Monthly cost (USD)'],
  rows: rows.map((r) => [r.code, r.name, r.seats.toFixed(2), dollars(r.monthlyCents)]),
});

export const licenceTable = (rows: LicenceRow[]): Table => ({
  head: ['Licence type', 'Seats', 'Free seats', 'Monthly cost (USD)', 'Split'],
  rows: rows.map((r) => [r.planName, r.seats, r.free, dollars(r.monthlyCents), splitText(r.split, r.monthlyCents)]),
});

export const personTable = (rows: SeatCost[]): Table => ({
  head: ['Person', 'E-mail', 'Location', 'Licence type', 'Monthly cost (USD)', 'Split', 'Split comes from'],
  rows: rows.map((r) => [r.person, r.email, r.locationName, r.planName, dollars(r.monthlyCents), splitText(r.split, r.monthlyCents), r.from === 'none' ? 'not set' : r.from]),
});
