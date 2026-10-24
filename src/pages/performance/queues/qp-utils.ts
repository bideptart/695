import moment from 'moment';
import { isMissedCall, isQueueCall, queueWaitSeconds } from '@/hooks/use-call-stats';
import { SERVICE_LEVEL_DEFAULTS } from '@/lib/queue-service-target';
import { emptyFigure } from '@/lib/empty-figure';

/**
 * Pure helpers for Analytics > Queues: formatting, the status bands the spec
 * colours by, and bucketing the call log into chart samples. Nothing here
 * fetches; every number comes from data the page already has.
 */

export const DEFAULT_GOAL_PCT = SERVICE_LEVEL_DEFAULTS.percent;
export const DEFAULT_GOAL_SEC = SERVICE_LEVEL_DEFAULTS.seconds;

/** mm:ss; with no figure, "No calls" when there was nothing to time (none), else "Not measured". */
export const clock = (secs: number | null | undefined, none = false) => {
  if (secs === null || secs === undefined || !Number.isFinite(secs) || secs < 0) return emptyFigure('rate', none);
  const total = Math.round(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

/** Spec bands for ratio fills: >=80 green, >=70 amber, below red. */
export const bandOf = (value: number | null) =>
  value === null ? 'none' : value >= 80 ? 'ok' : value >= 70 ? 'warn' : 'bad';

/** A queue is below goal when its service level is under its own target (or the default). */
export const belowGoal = (sla: number | null, goalPct: number | null) =>
  sla !== null && sla < (goalPct ?? DEFAULT_GOAL_PCT);

export const agoText = (at: number, now: number) => {
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 10) return 'now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
};

/* The same queue key the call log's per-queue breakdown uses, so a chart
   sample and a table row count exactly the same calls. */
const queueKeyOf = (row: any): string => {
  const candidate = [row?.forward_value, row?.forward_uuid, row?.queue_uuid, row?.queue_id].find(
    (value) => value !== null && value !== undefined && String(value).trim() !== '',
  );
  return candidate === undefined ? '' : String(candidate).trim();
};

export type Sample = {
  /** start of the bucket, ms */
  t: number;
  label: string;
  offered: number;
  answered: number;
  /** null when no answered call in the bucket had a recorded wait */
  service: number | null;
};

export type Granularity = { minutes: number; label: string };

/** Sample size for a range: an hour up to eight days (the series report's
    finest bucket), else a day. */
export const granularityOf = (from: string, to: string): Granularity => {
  const days = moment(to, 'YYYY-MM-DD').diff(moment(from, 'YYYY-MM-DD'), 'days') + 1;
  if (days <= 8) return { minutes: 60, label: 'hour' };
  return { minutes: 1440, label: 'day' };
};

const sampleLabel = (m: moment.Moment, g: Granularity, multiDay: boolean) =>
  g.minutes >= 1440 ? m.format('D MMM') : multiDay ? m.format('ddd HH:mm') : m.format('HH:mm');

/**
 * Queue calls in the range, bucketed. Offered = every queue call that started
 * in the bucket; answered = those an agent came on the line for (so answered
 * can never exceed offered); service level = answered within the queue's own
 * target seconds over answered calls whose wait was recorded.
 */
export const buildSamples = (
  rows: any[],
  range: { from: string; to: string },
  targetSecondsByQueue: Record<string, number>,
  now: number,
): { samples: Sample[]; granularity: Granularity } => {
  const granularity = granularityOf(range.from, range.to);
  const start = moment(range.from, 'YYYY-MM-DD').startOf('day');
  const endOfRange = moment(range.to, 'YYYY-MM-DD').endOf('day');
  const end = moment.min(endOfRange, moment(now));
  const stepMs = granularity.minutes * 60 * 1000;
  const count = Math.max(1, Math.floor((end.valueOf() - start.valueOf()) / stepMs) + 1);
  const multiDay = !start.isSame(endOfRange, 'day');

  const buckets = Array.from({ length: count }, (_, i) => {
    const m = start.clone().add(i * granularity.minutes, 'minutes');
    return { t: m.valueOf(), label: sampleLabel(m, granularity, multiDay), offered: 0, answered: 0, within: 0, measured: 0 };
  });

  rows.forEach((row) => {
    if (!isQueueCall(row)) return;
    const key = queueKeyOf(row);
    if (!key) return;
    const at = moment(row?.start_stamp);
    if (!at.isValid()) return;
    const index = Math.floor((at.valueOf() - start.valueOf()) / stepMs);
    const bucket = buckets[index];
    if (!bucket) return;
    bucket.offered += 1;
    if (isMissedCall(row)) return;
    bucket.answered += 1;
    const wait = queueWaitSeconds(row);
    if (wait === null) return;
    bucket.measured += 1;
    if (wait <= (targetSecondsByQueue[key] ?? DEFAULT_GOAL_SEC)) bucket.within += 1;
  });

  return {
    granularity,
    samples: buckets.map((b) => ({
      t: b.t,
      label: b.label,
      offered: b.offered,
      answered: Math.min(b.answered, b.offered),
      service: b.measured ? (b.within / b.measured) * 100 : null,
    })),
  };
};

/** How long a window of `n` samples covers, e.g. "6h 15m" or "4d". */
export const spanText = (n: number, g: Granularity) => {
  const minutes = n * g.minutes;
  if (minutes >= 1440 && minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d ${Math.round((minutes % 1440) / 60)}h`;
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  return `${minutes}m`;
};

export const ZOOM_MIN = 8;
export const ZOOM_MAX = 96;
export const clampZoom = (value: number, available: number) =>
  Math.max(Math.min(ZOOM_MIN, Math.max(available, 1)), Math.min(ZOOM_MAX, Math.max(available, 1), Math.round(value)));

/**
 * Samples from the service-level series report: the server counts every queue
 * call in the range (no row cap) and sums the counts per bucket. Future hours
 * of today are dropped so the line ends at now.
 */
export const samplesFromSeries = (
  series: { bucket: string; offered: number; answered: number; service_level_percent: number | null }[],
  range: { from: string; to: string },
  now: number,
): { samples: Sample[]; granularity: Granularity } => {
  const granularity = granularityOf(range.from, range.to);
  const multiDay = range.from !== range.to;
  const samples = series
    .map((b) => {
      const m = moment(b.bucket);
      return {
        t: m.isValid() ? m.valueOf() : 0,
        label: m.isValid() ? sampleLabel(m, granularity, multiDay) : String(b.bucket),
        offered: Math.max(0, Number(b.offered) || 0),
        answered: Math.min(Math.max(0, Number(b.answered) || 0), Math.max(0, Number(b.offered) || 0)),
        service: typeof b.service_level_percent === 'number' ? b.service_level_percent : null,
      };
    })
    .filter((s) => s.t && s.t <= now)
    .sort((a, b) => a.t - b.t);
  return { samples, granularity };
};

/** One queue as every part of the page reads it. */
export type QRow = {
  uuid: string;
  name: string;
  members: number;
  offered: number | null;
  answered: number | null;
  abandoned: number | null;
  /** callers the queue sent on: voicemail, callback, overflow, timeout */
  sentOn: number | null;
  avgWait: number | null;
  avgHandle: number | null;
  sla: number | null;
  goalPct: number | null;
  goalSec: number;
  waiting: number;
  onCall: number;
  longestWaitTimestamp: number | null;
};

export type Triple = { offered: number; answered: number; abandoned: number; sentOn: number };
