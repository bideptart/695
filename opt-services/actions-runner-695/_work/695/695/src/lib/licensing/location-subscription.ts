/* The Subscription table of a location: the seats of the people working there,
   grouped by plan, with who holds them and what they cost a month. Computed
   only from the snapshot. */

import { seatPrice } from './rules';
import { planOf } from './scope';
import type { LicensingSnapshot, Location } from './types';

export interface LocationSubRow {
  planUuid: string;
  planName: string;
  seats: number;
  holders: string[];
  /* null when the plan has no price on a screen or prices are hidden. */
  monthlyCents: number | null;
  /* Every seat of the plan here is invited (not yet accepted) or suspended, etc. */
  pending: number;
  suspended: number;
}

export const locationSubscription = (s: LicensingSnapshot, location: Location): LocationSubRow[] => {
  const people = new Map(s.people.filter((p) => p.locationId === location.id).map((p) => [p.id, p]));
  const cycle = s.subscription?.cycle ?? 'MONTHLY';
  const by = new Map<string, LocationSubRow>();
  for (const x of s.seats) {
    if (!x.personId || !people.has(x.personId) || x.status === 'revoked') continue;
    const plan = planOf(s, x.planUuid);
    let row = by.get(x.planUuid);
    if (!row) {
      row = { planUuid: x.planUuid, planName: plan?.plan_name ?? 'Unknown plan', seats: 0, holders: [], monthlyCents: s.showPrices ? 0 : null, pending: 0, suspended: 0 };
      by.set(x.planUuid, row);
    }
    row.seats += 1;
    row.holders.push(people.get(x.personId)!.name);
    if (x.status === 'invited') row.pending += 1;
    if (x.status === 'suspended') row.suspended += 1;
    if (row.monthlyCents !== null) {
      const p = plan ? seatPrice(plan, cycle) : null;
      if (p) row.monthlyCents += p.perMonthCents;
    }
  }
  return Array.from(by.values()).sort((a, b) => b.seats - a.seats || a.planName.localeCompare(b.planName));
};
