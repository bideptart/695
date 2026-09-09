/* Break reasons: company-wide, admin-defined, Lunch and Break built in.
 *
 * Stored as one company-settings section (`break_reasons`). The list is the
 * same for every queue and campaign - established platforms keep it at the
 * company level too, because a reason is about the person, not the queue.
 * `limit_minutes` is a SOFT limit: the agent sees the clock go amber and
 * the supervisor sees "over by N"; nothing forces the state. */

export const BREAK_REASONS_SECTION = 'break_reasons';

export interface BreakReason {
  id: string;
  name: string;
  /* Soft limit in minutes; null = no limit. */
  limit_minutes: number | null;
  /* Optional soft cap on how many times a day; null = no cap. */
  max_per_day: number | null;
  built_in: boolean;
}

export interface BreakReasonsSettings {
  schema_version: 1;
  reasons: BreakReason[];
}

export const BUILT_IN_REASONS: BreakReason[] = [
  { id: 'break', name: 'Break', limit_minutes: 15, max_per_day: null, built_in: true },
  { id: 'lunch', name: 'Lunch', limit_minutes: 30, max_per_day: 1, built_in: true },
];

export const LIMIT_RANGE = { min: 1, max: 240 };

/* Read whatever the section holds and make it a full, sane list: the built-in
   two are always present (renaming them is fine, deleting is not), custom ones
   keep their order, limits are clamped. */
export const normaliseBreakReasons = (raw: unknown): BreakReasonsSettings => {
  const list = Array.isArray((raw as any)?.reasons) ? (raw as any).reasons : [];
  const seen = new Set<string>();
  const reasons: BreakReason[] = [];
  const push = (r: any, builtIn: boolean) => {
    const id = String(r?.id ?? '').trim();
    const name = String(r?.name ?? '').trim().slice(0, 50);
    if (!id || !name || seen.has(id)) return;
    seen.add(id);
    const limit = Number(r?.limit_minutes);
    const max = Number(r?.max_per_day);
    reasons.push({
      id,
      name,
      limit_minutes:
        Number.isFinite(limit) && limit > 0
          ? Math.max(LIMIT_RANGE.min, Math.min(LIMIT_RANGE.max, Math.round(limit)))
          : null,
      max_per_day: Number.isFinite(max) && max > 0 ? Math.min(20, Math.round(max)) : null,
      built_in: builtIn,
    });
  };
  for (const builtIn of BUILT_IN_REASONS) {
    const stored = list.find((r: any) => String(r?.id ?? '') === builtIn.id);
    push(stored ? { ...builtIn, ...stored } : builtIn, true);
  }
  for (const r of list) {
    if (!BUILT_IN_REASONS.some((b) => b.id === String(r?.id ?? ''))) push(r, false);
  }
  return { schema_version: 1, reasons };
};

export const newReasonId = (name: string, existing: BreakReason[]): string => {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'reason';
  let id = base;
  let n = 2;
  while (existing.some((r) => r.id === id)) id = `${base}-${n++}`;
  return id;
};
