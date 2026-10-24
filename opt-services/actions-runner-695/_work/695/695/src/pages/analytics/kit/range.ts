import { useMemo } from 'react';
import moment from 'moment';
import { useSearchParams } from 'react-router-dom';
import { DateFilterTypes, handleDate } from '@/components/custom/date-dropdown/constant';

/**
 * The date range, interval, queue and compare switches of an Analytics page,
 * kept in the address so that a page can be linked, bookmarked, saved as a
 * view and reopened exactly as it was - and so Back undoes a filter change.
 *
 * `dropdownVal` is the shape the app's DateDropdown and the existing
 * Performance screens already take, so those screens can be reused unchanged.
 */

export const RANGE_TYPES: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  month: 'This Month',
  'last-month': 'Last Month',
};
/* "Last 7 Days" is today and the six days before it (7 calendar days), and
   "Last 30 Days" today and the 29 before. The app-wide date dropdown counts
   7 / 30 days back from today and so spans 8 / 31 days; Analytics wraps it
   here rather than changing it for every other screen. */
const DAYS_BACK: Record<string, number> = { 'Last 7 Days': 6, 'Last 30 Days': 29 };

/** The dates of a named range, as Analytics counts them. */
export const analyticsDates = (type: string): RangeValue => {
  const v = handleDate(type);
  const back = DAYS_BACK[type];
  return back === undefined ? v : { ...v, from: moment().subtract(back, 'days').startOf('day').format('YYYY-MM-DD') };
};

const TYPE_TO_KEY = Object.fromEntries(Object.entries(RANGE_TYPES).map(([k, v]) => [v, k]));

export interface RangeValue {
  from: string;
  to: string;
  timezone?: string;
}

export const useAnalyticsRange = (defaultKey = 'today') => {
  const [params, setParams] = useSearchParams();
  const key = params.get('range') || defaultKey;
  const customFrom = params.get('from') || '';
  const customTo = params.get('to') || '';

  const value: RangeValue = useMemo(() => {
    if (key === 'custom' && customFrom && customTo) {
      return { ...handleDate('Today'), from: customFrom, to: customTo };
    }
    return analyticsDates(RANGE_TYPES[key] || RANGE_TYPES[defaultKey]);
  }, [key, customFrom, customTo, defaultKey]);

  const label = key === 'custom' ? `${customFrom} to ${customTo}` : RANGE_TYPES[key] || RANGE_TYPES[defaultKey];
  const isShort = key === 'today' || key === 'yesterday';
  const interval = (params.get('interval') as 'hour' | 'day') || (isShort ? 'hour' : 'day');
  const compare = params.get('compare') !== '0';
  const queue = params.get('queue') || 'all';

  const update = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    Object.entries(next).forEach(([k, v]) => (v === null ? p.delete(k) : p.set(k, v)));
    setParams(p, { replace: true });
  };

  const dropdownVal = {
    value,
    date_type: key === 'custom' ? 'Custom' : RANGE_TYPES[key] || RANGE_TYPES[defaultKey],
    dateOptions: DateFilterTypes,
  };

  /** For the existing screens that call `setDropdownVal`. */
  const setDropdownVal = (next: any) => {
    const resolved = typeof next === 'function' ? next(dropdownVal) : next;
    const type = resolved?.date_type;
    if (type && TYPE_TO_KEY[type]) update({ range: TYPE_TO_KEY[type], from: null, to: null, interval: null });
    else if (resolved?.value?.from && resolved?.value?.to)
      update({ range: 'custom', from: resolved.value.from, to: resolved.value.to, interval: null });
  };

  return {
    key,
    label,
    value,
    isShort,
    interval: isShort ? 'hour' : interval,
    compare,
    queue,
    dropdownVal,
    setDropdownVal,
    setRange: (k: string) => update({ range: k, from: null, to: null, interval: null }),
    setInterval: (v: 'hour' | 'day') => update({ interval: v }),
    setCompare: (v: boolean) => update({ compare: v ? null : '0' }),
    setQueue: (v: string) => update({ queue: v === 'all' ? null : v }),
    /** The body the server reports take. */
    body: { from: value.from, to: value.to, tz: value.timezone },
  };
};

/** The tab of a page, kept in `?tab=`. */
export const useTab = <T extends string>(tabs: readonly T[], fallback: T) => {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') as T | null;
  const tab = raw && tabs.includes(raw) ? raw : fallback;
  const setTab = (next: T) => {
    const p = new URLSearchParams(params);
    if (next === fallback) p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
  };
  return [tab, setTab] as const;
};
