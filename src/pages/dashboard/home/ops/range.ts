import moment from 'moment';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { useCompanyFeatures } from '@/hooks/rbac';

/**
 * Shared by the KPI cards and the live floor board: the range switch in the
 * page header, the same length of time before it, and bucketing call rows by
 * hour or day in the company's timezone.
 */

export type Range = 'today' | '7d' | '30d';

export const RANGE_WORD: Record<Range, string> = { today: 'today', '7d': '7 days', '30d': '30 days' };

export const PREVIOUS_WORD: Record<Range, string> = {
  today: 'yesterday',
  '7d': 'in the previous 7 days',
  '30d': 'in the previous 30 days',
};

export const rangeOf = (range: Range) =>
  handleDate(range === 'today' ? 'Today' : range === '7d' ? 'Last 7 Days' : 'Last 30 Days');

/* The same length of time, immediately before. */
export const previousOf = <T extends { from: string; to: string }>(current: T): T => {
  const from = moment(current.from, 'YYYY-MM-DD');
  const to = moment(current.to, 'YYYY-MM-DD');
  const days = to.diff(from, 'days') + 1;
  return {
    ...current,
    from: from.clone().subtract(days, 'days').format('YYYY-MM-DD'),
    to: from.clone().subtract(1, 'days').format('YYYY-MM-DD'),
  };
};

const partsIn = (date: Date, timeZone: string) => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 };
  } catch {
    return { day: moment(date).format('YYYY-MM-DD'), hour: date.getHours() };
  }
};

export const dayKey = (stamp: string, timeZone: string) => {
  const d = new Date(stamp);
  if (Number.isNaN(d.getTime())) return '';
  return partsIn(d, timeZone).day;
};

/** Bucket keys for the range: every hour so far today, or every day. */
export const bucketsFor = (range: Range, current: { from: string; to: string }, timeZone: string) => {
  if (range === 'today') {
    const hourNow = partsIn(new Date(), timeZone).hour;
    return Array.from({ length: hourNow + 1 }, (_, h) => ({
      key: String(h),
      label: `${String(h).padStart(2, '0')}:00`,
    }));
  }
  const out: { key: string; label: string }[] = [];
  const start = moment(current.from, 'YYYY-MM-DD');
  const end = moment(current.to, 'YYYY-MM-DD');
  for (let d = start.clone(); d.isSameOrBefore(end, 'day'); d.add(1, 'day')) {
    out.push({ key: d.format('YYYY-MM-DD'), label: d.format('D MMM') });
  }
  return out;
};

/** Which bucket a call row falls in, matching bucketsFor's keys. */
export const bucketOf = (range: Range, stamp: string | undefined, timeZone: string) => {
  if (!stamp) return '';
  const d = new Date(stamp);
  if (Number.isNaN(d.getTime())) return '';
  const parts = partsIn(d, timeZone);
  return range === 'today' ? String(parts.hour) : parts.day;
};

const pick = (obj: unknown, path: string) =>
  path
    .split('.')
    .reduce<unknown>(
      (acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined),
      obj,
    );

/** The same checks the router makes, so a card only links where you can go. */
export const useOpsAccess = () => {
  const { features, companyFeatures } = useCompanyFeatures();
  return {
    reports:
      pick(companyFeatures.plan_features, 'reports.IS_SHOW') === true &&
      pick(features.plan_features, 'reports.IS_SHOW') === true,
    monitoring: pick(features.plan_features, 'monitoring.action.view') === true,
  };
};
