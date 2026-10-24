import moment from 'moment';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { RANGE_TYPES } from '../kit/range';

/*
 * Links into Call history carry the dates they came from. Call history opens on
 * Last 7 Days when the address names no range, so a link without one landed a
 * Today tile (or an older call) on the wrong dates.
 */

const RANGE_KEYS = ['range', 'from', 'to'] as const;

/**
 * `path` with the date range of `search` (range, and from/to for a custom
 * range). When `search` names no range, `fallbackKey` - the range the source
 * page shows by default - is written instead, so the link never falls back to
 * Call history's own default.
 */
export const withRange = (path: string, search: string | URLSearchParams = '', fallbackKey?: string) => {
  const src = new URLSearchParams(search);
  const [base, query = ''] = path.split('?');
  const out = new URLSearchParams(query);
  RANGE_KEYS.forEach((k) => out.delete(k));
  const key = src.get('range') || fallbackKey || '';
  if (key === 'custom') {
    const from = src.get('from');
    const to = src.get('to');
    if (from && to) {
      out.set('range', 'custom');
      out.set('from', from);
      out.set('to', to);
    }
  } else if (key) {
    out.set('range', key);
  }
  const qs = out.toString();
  return qs ? `${base}?${qs}` : base;
};

/** The days (YYYY-MM-DD) an address's range covers, or null when it names none. */
const daysOf = (search: string | URLSearchParams) => {
  const src = new URLSearchParams(search);
  const key = src.get('range');
  if (!key) return null;
  if (key === 'custom') {
    const from = src.get('from');
    const to = src.get('to');
    return from && to ? { from, to } : null;
  }
  return RANGE_TYPES[key] ? handleDate(RANGE_TYPES[key]) : null;
};

/**
 * A link to one call's tab of Call history on dates that hold the call: the
 * page's own range when the call falls inside it, else that call's day.
 */
export const callHistoryHref = (path: string, search: string | URLSearchParams, start: unknown) => {
  const day = start ? moment.utc(start as any).local() : null;
  if (!day || !day.isValid()) return withRange(path, search);
  const d = day.format('YYYY-MM-DD');
  const page = daysOf(search);
  if (page && page.from <= d && d <= page.to) return withRange(path, search);
  return withRange(path, `range=custom&from=${d}&to=${d}`);
};
