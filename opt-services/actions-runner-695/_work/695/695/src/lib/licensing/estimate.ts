/* Licensing: the next bill, worked out from a snapshot.

   Kept apart from the in-memory driver so a screen can show "your next bill"
   with the production build (the driver is preview-only). Everything is read
   from the snapshot: no price is written here. */

import { buildBill, cycleMonths, type AddonLine, type Bill, type SeatLine } from './rules';
import type { AddonCatalogueItem, LicensingSnapshot } from './types';

/* One unit of an add-on for ONE month on this plan, or null when the add-on has
   no price here (Contact Sales) or is not offered. INCLUDED is free. */
export const addonMonthlyCents = (item: AddonCatalogueItem, planUuid: string): number | null => {
  const ov = item.overrides[planUuid];
  if (ov?.state === 'NOT_AVAILABLE') return null;
  if (ov?.state === 'INCLUDED') return 0;
  const price = ov?.overridePriceCents ?? item.priceCents;
  return price === null || price === undefined ? null : price;
};

/* What the next renewal will charge. Scheduled plan changes that fall due on
   the renewal are counted at their NEW plan, because the server applies them
   before it bills. */
export const estimateNextBill = (s: LicensingSnapshot): Bill | null => {
  if (!s.subscription) return null;
  const sub = s.subscription;
  const byUuid = new Map(s.plans.map((p) => [p.uuid, p]));
  const seatLines: SeatLine[] = [];
  for (const seat of s.seats) {
    if (seat.status === 'revoked') continue;
    const due = seat.scheduled && seat.scheduled.effective <= sub.renewal ? seat.scheduled.toPlanUuid : seat.planUuid;
    const plan = byUuid.get(due) ?? byUuid.get(seat.planUuid);
    if (plan) seatLines.push({ seatId: seat.id, plan });
  }
  const months = cycleMonths(sub.cycle);
  const addonLines: AddonLine[] = [];
  for (const h of s.heldAddons) {
    const item = s.addonCatalogue.find((a) => a.id === h.addonId);
    if (!item) continue;
    const unit = addonMonthlyCents(item, sub.mainPlanUuid);
    if (unit === null) continue;
    addonLines.push({ addonId: item.id, name: item.name, qty: h.qty, unitCents: unit * months });
  }
  return buildBill(seatLines, addonLines, sub.cycle, s.org.taxRate);
};
