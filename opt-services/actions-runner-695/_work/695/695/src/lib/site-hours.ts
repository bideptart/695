/* Opening hours per location (audit row 9.2, Section 1 item 12).
 *
 * A location can keep opening hours of its own. They live on the company
 * record as one section, `site_hours`, shaped { [site_uuid]: <operational_hours
 * block> } — the same block shape the company hours and every line's hours
 * use, so the router (patch_site_hours) reads it with the code it already has.
 * No schema change: the sites table is untouched.
 *
 * Pure. Tested in tests/site-hours-test.cjs. */
import { DAY_KEYS, type DayKey, type HoursPeriod, buildDayEntry } from '@/lib/location-hours';

export const SITE_HOURS_KEY = 'site_hours';

/* The stored block, in the shape the router and the dialogs read. */
export interface OperationalHoursBlock {
  type: '24_hours' | 'weekly';
  value?: Record<string, any>;
  regional?: { timezone?: { value?: string; label?: string } };
  holidays?: any[];
}

export type SiteHoursMap = Record<string, OperationalHoursBlock>;

/* The stored map, cleaned: only entries that are objects with a type. */
export const readSiteHours = (stored: unknown): SiteHoursMap => {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const out: SiteHoursMap = {};
  Object.entries(stored as Record<string, any>).forEach(([uuid, block]) => {
    const key = String(uuid || '').trim();
    if (!key || !block || typeof block !== 'object' || Array.isArray(block)) return;
    const type = String((block as any).type || '').trim();
    if (type !== '24_hours' && type !== 'weekly') return;
    out[key] = block as OperationalHoursBlock;
  });
  return out;
};

export const siteHoursFor = (map: SiteHoursMap, siteUuid: string | null | undefined): OperationalHoursBlock | null => {
  const key = String(siteUuid || '').trim();
  return (key && map[key]) || null;
};

/* The map with one location's hours set, or cleared with null. */
export const setSiteHours = (
  map: SiteHoursMap,
  siteUuid: string,
  block: OperationalHoursBlock | null,
): SiteHoursMap => {
  const next = { ...map };
  const key = String(siteUuid || '').trim();
  if (!key) return next;
  if (block) next[key] = block;
  else delete next[key];
  return next;
};

/* A fresh weekly block for the editor: Monday to Friday 09:00-17:00 on the
   location's own clock. */
export const defaultSiteHours = (timezone?: string): OperationalHoursBlock => {
  const value: Record<string, any> = {};
  DAY_KEYS.forEach((day) => {
    const weekday = !['saturday', 'sunday'].includes(day);
    value[day] = weekday
      ? { open: true, start: '09:00', end: '17:00', is_checked: false }
      : { open: false, start: '', end: '', is_checked: false };
  });
  return {
    type: 'weekly',
    value,
    ...(timezone ? { regional: { timezone: { value: timezone, label: timezone } } } : {}),
  };
};

/* The editor's model for one day, and the block written back from it. */
export interface DayEdit {
  day: DayKey;
  open: boolean;
  periods: HoursPeriod[];
}

export const blockToDays = (block: OperationalHoursBlock | null): DayEdit[] =>
  DAY_KEYS.map((day) => {
    const entry = block?.value?.[day];
    const open = Boolean(entry && entry.open !== false && (entry.start || (Array.isArray(entry.periods) && entry.periods.length)));
    const raw: any[] = Array.isArray(entry?.periods) && entry.periods.length ? entry.periods : [{ start: entry?.start, end: entry?.end }];
    const periods: HoursPeriod[] = open
      ? raw.map((p) => ({ start: `${p?.start ?? ''}`.trim(), end: `${p?.end ?? ''}`.trim() })).filter((p) => p.start || p.end)
      : [];
    return { day, open, periods };
  });

export const daysToBlock = (
  days: DayEdit[],
  base: OperationalHoursBlock | null,
  alwaysOpen: boolean,
  timezone?: string,
): OperationalHoursBlock => {
  const regional = timezone ? { timezone: { value: timezone, label: timezone } } : base?.regional;
  if (alwaysOpen) {
    return { type: '24_hours', value: base?.value, ...(regional ? { regional } : {}) };
  }
  const value: Record<string, any> = {};
  days.forEach(({ day, open, periods }) => {
    const previous = base?.value?.[day] || {};
    value[day] = open && periods.length
      ? buildDayEntry({ ...previous, is_checked: false }, periods)
      : { ...previous, open: false, start: '', end: '', periods: undefined };
  });
  return { type: 'weekly', value, ...(regional ? { regional } : {}) };
};
