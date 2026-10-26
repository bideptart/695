/* Analytics › Workforce: the pure arithmetic behind the seven Workforce pages,
   the Overview card and the Workforce dashboard widgets.

   Every figure here is worked out from rows the server already returns:
   - agent_schedules (POST /api/call-queue/workforce/schedule/list): one row per
     person and day, blocks of activity codes, published or draft;
   - the live queue duty list (listAgentDuty): on duty, on break with a reason,
     or off duty, since when;
   - the agent-day summary (POST /api/call-queue/agent-day/summary) with the
     campaign analytics kit: adherence, scheduled_s, in_adherence_s,
     conformance_pct, scheduled_on_queue_s, worked_on_queue_s, exceptions[];
   - the agent-day breaks list, time_off_request and /workforce/coverage.

   The live judgement mirrors campaign-api services/workforce.ts exactly
   (expectedBucket): on_queue expects on duty; a code whose category is
   time_off or unavailable (or a code named like that) expects off duty; every
   other code - break, meal, meeting, training, off-queue work - expects on
   break with any reason. Nothing here invents a number: where a figure has no
   source the functions return null and the page says so. */

import { dayWindows } from './agent-day';

export type Bucket = 'on_duty' | 'on_break' | 'off_duty';

export interface Block {
  start: string;
  end: string;
  code: string;
}
export interface ScheduleRowLike {
  user_uuid: string;
  date: string;
  blocks: Block[];
  published: boolean;
}
export interface DutyLike {
  duty?: string;
  reason?: string;
  reason_id?: string;
  /* epoch seconds */
  since?: number;
  on_call?: boolean;
  missed_too_many?: boolean;
}
export interface ExceptionLike {
  start: string;
  end: string;
  expected: string;
  actual: string;
  seconds: number;
}

export const ON_QUEUE = 'on_queue';
const OFF_CODES = new Set(['time_off', 'unavailable', 'off']);
const BREAK_CODES = new Set(['break', 'meal', 'lunch']);

/** "09:30" → 570; null when malformed. "24:00" is allowed as an end. */
export const toMin = (hhmm: unknown): number | null => {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(hhmm ?? '').trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v > 24 * 60 ? null : v;
};
export const hm = (minutes: number): string => {
  const t = Math.max(0, Math.round(minutes));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

const codeKey = (code: unknown) => String(code ?? '').trim().toLowerCase();

/** The category the company gave an activity code (company settings `break_reasons`). */
export const categoryOfCode = (code: string, categories: Record<string, string>): string =>
  codeKey(code) === ON_QUEUE ? 'on_queue' : String(categories[codeKey(code)] || '').toLowerCase();

/** The duty state a scheduled code expects - campaign-api expectedBucket, line for line. */
export const expectedBucket = (code: string, categories: Record<string, string> = {}): Bucket => {
  const c = codeKey(code);
  if (c === ON_QUEUE) return 'on_duty';
  const cat = String(categories[c] || '').toLowerCase();
  if (OFF_CODES.has(cat) || OFF_CODES.has(c)) return 'off_duty';
  if (BREAK_CODES.has(cat) || BREAK_CODES.has(c)) return 'on_break';
  return 'on_break';
};

/** A whole-day time-off block: what an approved request writes into the schedule. */
export const isTimeOffCode = (code: string, categories: Record<string, string>) =>
  categoryOfCode(code, categories) === 'time_off' || codeKey(code) === 'time_off';

export const cleanBlocks = (blocks: unknown): Block[] =>
  (Array.isArray(blocks) ? blocks : [])
    .map((b: any) => ({ start: String(b?.start || ''), end: String(b?.end || ''), code: codeKey(b?.code) }))
    .filter((b) => toMin(b.start) !== null && toMin(b.end) !== null && (toMin(b.end) as number) > (toMin(b.start) as number) && b.code)
    .sort((a, b) => (toMin(a.start) as number) - (toMin(b.start) as number));

/** The person-day is a time-off day: every block is a time-off code. */
export const isTimeOffDay = (row: { blocks?: unknown } | null | undefined, categories: Record<string, string>) => {
  const blocks = cleanBlocks(row?.blocks);
  return blocks.length > 0 && blocks.every((b) => isTimeOffCode(b.code, categories));
};

/** First start and last end of the working blocks (time off left out). */
export const shiftOf = (blocks: Block[], categories: Record<string, string>): { start: number; end: number } | null => {
  const work = cleanBlocks(blocks).filter((b) => !isTimeOffCode(b.code, categories));
  if (!work.length) return null;
  return { start: toMin(work[0].start) as number, end: Math.max(...work.map((b) => toMin(b.end) as number)) };
};

export const blockAt = (blocks: Block[], minute: number): Block | null =>
  cleanBlocks(blocks).find((b) => (toMin(b.start) as number) <= minute && minute < (toMin(b.end) as number)) || null;

/** What the schedule says comes next: the next block, or the end of the shift. */
export const nextOf = (blocks: Block[], minute: number): { code: string | null; at: number } | null => {
  const list = cleanBlocks(blocks);
  const now = blockAt(list, minute);
  if (now) {
    const end = toMin(now.end) as number;
    const follow = list.find((b) => toMin(b.start) === end);
    return follow ? { code: follow.code, at: end } : { code: null, at: end };
  }
  const later = list.find((b) => (toMin(b.start) as number) > minute);
  return later ? { code: later.code, at: toMin(later.start) as number } : null;
};

/** The queue duty list's state as an adherence bucket. No row = signed out. */
export const actualOfDuty = (duty: DutyLike | null | undefined): Bucket =>
  duty?.duty === 'on_duty' ? 'on_duty' : duty?.duty === 'on_break' ? 'on_break' : 'off_duty';

export const BUCKET_LABEL: Record<Bucket, string> = { on_duty: 'On duty', on_break: 'On break', off_duty: 'Off duty' };

export interface RtaRow {
  user_uuid: string;
  /** The published block now, or null. */
  code: string | null;
  /** A whole-day time-off block now: shown, never judged. */
  timeOff: boolean;
  /** Published and draft both exist; a draft is not judged. */
  draft: boolean;
  judged: boolean;
  expected: Bucket | null;
  actual: Bucket;
  ok: boolean;
  /** When the person went out of adherence (ms), the later of the block start and the duty change. */
  outSince: number | null;
  next: { code: string | null; at: number } | null;
  /** Scheduled now but signed out of the queues. */
  offNow: boolean;
  /** Has a working shift today (published). */
  working: boolean;
  shift: { start: number; end: number } | null;
}

/** One person now: today's published block against the live duty state. */
export const rtaRowOf = (input: {
  user_uuid: string;
  schedule: ScheduleRowLike | null | undefined;
  duty: DutyLike | null | undefined;
  categories: Record<string, string>;
  /** Minutes since midnight in the schedule's zone, with fractions. */
  nowMin: number;
  nowMs: number;
}): RtaRow => {
  const { schedule, duty, categories, nowMin, nowMs } = input;
  const published = Boolean(schedule?.published);
  const blocks = published ? cleanBlocks(schedule?.blocks) : [];
  const block = blockAt(blocks, Math.floor(nowMin));
  const timeOff = Boolean(block && isTimeOffCode(block.code, categories));
  const judged = Boolean(block) && !timeOff;
  const expected = judged ? expectedBucket(block!.code, categories) : null;
  const actual = actualOfDuty(duty);
  const ok = !judged || expected === actual;
  let outSince: number | null = null;
  if (!ok) {
    const blockStartMs = nowMs - (nowMin - (toMin(block!.start) as number)) * 60000;
    const dutyMs = Number(duty?.since) > 0 ? Number(duty!.since) * 1000 : 0;
    outSince = Math.min(nowMs, Math.max(blockStartMs, dutyMs));
  }
  const shift = shiftOf(blocks, categories);
  return {
    user_uuid: input.user_uuid,
    code: block ? block.code : null,
    timeOff,
    draft: Boolean(schedule && !published),
    judged,
    expected,
    actual,
    ok,
    outSince,
    next: timeOff ? null : nextOf(blocks, Math.floor(nowMin)),
    offNow: judged && actual === 'off_duty',
    working: Boolean(shift),
    shift,
  };
};

export const outMinutes = (row: RtaRow, nowMs: number) => (row.outSince === null ? 0 : Math.max(0, (nowMs - row.outSince) / 60000));

/* ---------- adherence over a range: totals from minutes, never an average ---------- */

export interface SummaryRowLike {
  user_uuid: string;
  date: string;
  name?: string;
  adherence?: number | null;
  adherence_reason?: string;
  scheduled_s?: number;
  in_adherence_s?: number;
  conformance_pct?: number | null;
  scheduled_on_queue_s?: number;
  worked_on_queue_s?: number;
  exceptions?: ExceptionLike[];
  no_activity?: boolean;
  signed_in_s?: number;
  on_duty_s?: number;
  on_call_s?: number;
  wrapup_s?: number;
  free_s?: number;
  break_s?: number;
  missed_s?: number;
  connected_calls?: number;
  first_start?: number | null;
  last_end?: number | null;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const pctOf = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null);

export interface AdherenceTotals {
  scheduled_s: number;
  in_adherence_s: number;
  out_s: number;
  adherence: number | null;
  on_queue_s: number;
  worked_on_queue_s: number;
  conformance: number | null;
  exceptions: number;
  exception_s: number;
  measured: number;
  needs: number;
  noActivity: number;
  timeOffDays: number;
}

/** Adherence and conformance over many person-days, from the minutes. A row is
    measured when the server gave it a number; time-off days are left out (the
    server judges them too, and signed out would count as in adherence). */
export const adherenceTotals = (rows: SummaryRowLike[], isTimeOff: (row: SummaryRowLike) => boolean = () => false): AdherenceTotals => {
  const t: AdherenceTotals = {
    scheduled_s: 0, in_adherence_s: 0, out_s: 0, adherence: null, on_queue_s: 0, worked_on_queue_s: 0, conformance: null,
    exceptions: 0, exception_s: 0, measured: 0, needs: 0, noActivity: 0, timeOffDays: 0,
  };
  rows.forEach((r) => {
    if (typeof r.adherence !== 'number') {
      if (String(r.adherence_reason || 'needs schedules') === 'needs schedules') t.needs += 1;
      return;
    }
    if (isTimeOff(r)) {
      t.timeOffDays += 1;
      return;
    }
    t.measured += 1;
    if (r.no_activity) t.noActivity += 1;
    t.scheduled_s += n(r.scheduled_s);
    t.in_adherence_s += n(r.in_adherence_s);
    const q = n(r.scheduled_on_queue_s);
    t.on_queue_s += q;
    /* As the server: worked on-queue time counts up to the scheduled on-queue time. */
    t.worked_on_queue_s += Math.min(n(r.worked_on_queue_s), q);
    const ex = Array.isArray(r.exceptions) ? r.exceptions : [];
    t.exceptions += ex.length;
    t.exception_s += ex.reduce((s, x) => s + n(x.seconds), 0);
  });
  t.out_s = Math.max(0, t.scheduled_s - t.in_adherence_s);
  t.adherence = pctOf(t.in_adherence_s, t.scheduled_s);
  t.conformance = pctOf(t.worked_on_queue_s, t.on_queue_s);
  return t;
};

/** Hours of one day: scheduled minutes from the published blocks (up to now),
    minus the minutes of the exceptions in that hour. The server lists only
    stretches of a minute or more, so an hour can read a little higher than the
    day's figure. Conformance has no per-hour source and is not given. */
export const hourlyAdherence = (
  days: { blocks: Block[]; exceptions: ExceptionLike[] }[],
  categories: Record<string, string>,
  untilMin: number | null,
): { label: string; hour: number; scheduled: number; inAdherence: number; adherence: number | null }[] => {
  const sch = new Array(24).fill(0);
  const out = new Array(24).fill(0);
  const limit = untilMin === null ? 24 * 60 : Math.max(0, Math.min(24 * 60, Math.floor(untilMin)));
  days.forEach(({ blocks, exceptions }) => {
    cleanBlocks(blocks).forEach((b) => {
      if (isTimeOffCode(b.code, categories)) return;
      for (let m = toMin(b.start) as number; m < Math.min(limit, toMin(b.end) as number); m += 1) sch[Math.floor(m / 60)] += 1;
    });
    (exceptions || []).forEach((x) => {
      const s = toMin(x.start);
      const e = toMin(x.end);
      if (s === null || e === null) return;
      for (let m = s; m < Math.min(limit, e); m += 1) out[Math.floor(m / 60)] += 1;
    });
  });
  const hours = sch.map((v, h) => ({ h, v })).filter((x) => x.v > 0).map((x) => x.h);
  if (!hours.length) return [];
  const list = [];
  for (let h = hours[0]; h <= hours[hours.length - 1]; h += 1) {
    const inA = Math.max(0, sch[h] - out[h]);
    list.push({ label: `${String(h).padStart(2, '0')}:00`, hour: h, scheduled: sch[h] * 60, inAdherence: inA * 60, adherence: pctOf(inA, sch[h]) });
  }
  return list;
};

export const EXCEPTION_TYPES = [
  'Late start',
  'Left early',
  'Off duty in on-queue time',
  'On break in on-queue time',
  'Worked through a break',
  'On queue in a meeting or training',
  'Off duty in a scheduled activity',
  'On duty in time off',
] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

/** What kind of stretch out of adherence this was, read from the exception and the day's shift. */
export const exceptionType = (x: ExceptionLike, shift: { start: number; end: number } | null, categories: Record<string, string>): ExceptionType => {
  const code = codeKey(x.expected);
  const s = toMin(x.start) ?? 0;
  const e = toMin(x.end) ?? 0;
  const exp = expectedBucket(code, categories);
  if (exp === 'on_duty' && x.actual === 'off_duty') {
    if (shift && s <= shift.start + 1) return 'Late start';
    if (shift && e >= shift.end - 1) return 'Left early';
    return 'Off duty in on-queue time';
  }
  if (exp === 'on_duty' && x.actual === 'on_break') return 'On break in on-queue time';
  if (exp === 'off_duty') return 'On duty in time off';
  const cat = categoryOfCode(code, categories);
  if (x.actual === 'on_duty') return BREAK_CODES.has(cat) || BREAK_CODES.has(code) ? 'Worked through a break' : 'On queue in a meeting or training';
  return 'Off duty in a scheduled activity';
};

/** The duty state minute by minute inside the scheduled time, as the server
    judged it: what the block expects, except where an exception says what was
    found. Outside scheduled time nothing is known, so nothing is drawn. */
export const judgedDuty = (blocks: Block[], exceptions: ExceptionLike[], categories: Record<string, string>, untilMin: number | null) => {
  const limit = untilMin === null ? 24 * 60 : Math.floor(untilMin);
  const segs: { start: number; end: number; bucket: Bucket }[] = [];
  cleanBlocks(blocks).forEach((b) => {
    const s = toMin(b.start) as number;
    const e = Math.min(limit, toMin(b.end) as number);
    if (e > s) segs.push({ start: s, end: e, bucket: expectedBucket(b.code, categories) });
  });
  (exceptions || []).forEach((x) => {
    const s = toMin(x.start);
    const e = toMin(x.end);
    if (s === null || e === null) return;
    const actual = (['on_duty', 'on_break', 'off_duty'].includes(x.actual) ? x.actual : 'off_duty') as Bucket;
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const g = segs[i];
      if (g.end <= s || g.start >= e) continue;
      const parts = [];
      if (g.start < s) parts.push({ ...g, end: s });
      parts.push({ start: Math.max(g.start, s), end: Math.min(g.end, e), bucket: actual });
      if (g.end > e) parts.push({ ...g, start: e });
      segs.splice(i, 1, ...parts);
    }
  });
  return segs.sort((a, b) => a.start - b.start);
};

/* ---------- occupancy ---------- */

export interface OccupancyTotals {
  signed_in_s: number;
  on_duty_s: number;
  on_call_s: number;
  wrapup_s: number;
  free_s: number;
  break_s: number;
  missed_s: number;
  busy_s: number;
  calls: number;
  occupancy: number | null;
  productive: number | null;
  first: number | null;
  last: number | null;
  days: number;
}

/** Occupancy = busy ÷ (busy + free on duty), productive = busy ÷ signed in - as the agent-day summary works them out per row. */
export const occupancyTotals = (rows: SummaryRowLike[]): OccupancyTotals => {
  const t: OccupancyTotals = {
    signed_in_s: 0, on_duty_s: 0, on_call_s: 0, wrapup_s: 0, free_s: 0, break_s: 0, missed_s: 0, busy_s: 0, calls: 0,
    occupancy: null, productive: null, first: null, last: null, days: 0,
  };
  rows.forEach((r) => {
    t.signed_in_s += n(r.signed_in_s);
    t.on_duty_s += n(r.on_duty_s);
    t.on_call_s += n(r.on_call_s);
    t.wrapup_s += n(r.wrapup_s);
    t.free_s += n(r.free_s);
    t.break_s += n(r.break_s);
    t.missed_s += n(r.missed_s);
    t.calls += n(r.connected_calls);
    if (n(r.signed_in_s) > 0) t.days += 1;
    if (Number(r.first_start) > 0 && (t.first === null || Number(r.first_start) < t.first)) t.first = Number(r.first_start);
    if (Number(r.last_end) > 0 && (t.last === null || Number(r.last_end) > t.last)) t.last = Number(r.last_end);
  });
  t.busy_s = t.on_call_s + t.wrapup_s;
  t.occupancy = pctOf(t.busy_s, t.busy_s + t.free_s);
  t.productive = pctOf(t.busy_s, t.signed_in_s);
  return t;
};

/* ---------- breaks ---------- */

export interface BreakRowLike {
  user_uuid: string;
  name?: string;
  reason?: string;
  reason_id?: string;
  source?: string;
  started: number;
  ended: number | null;
  seconds: number;
  allowance_minutes: number | null;
  over_by_s: number;
}

export const breakKey = (b: { reason_id?: string; reason?: string }) => String(b.reason_id || b.reason || 'break');

/* The span of days a page shows, as epoch ms in the company's zone: from
   midnight of the first day to midnight after the last. */
export interface MsWindow {
  start: number;
  end: number;
}
export const rangeWindow = (from: string, to: string, tz: string): MsWindow | null => {
  const days = dayWindows(from, to, tz);
  return days.length ? { start: days[0].start, end: days[days.length - 1].end } : null;
};

/* Where a break ends: when it ended, or now (never before what the server
   already measured) while it is still going. */
export const breakEndMs = (b: Pick<BreakRowLike, 'started' | 'ended' | 'seconds'>, nowMs: number = Date.now()) =>
  b.ended ?? Math.max(nowMs, n(b.started) + n(b.seconds) * 1000);

/* The part of a break inside a window. A break that began before the window
   ("carried over" from an earlier day) is cut at the window's start. This is
   the agent-day summary's own rule (src/lib/agent-day.ts summariseWindow): a
   break COUNTS once, on the day it began; its MINUTES count on each day it
   covers. */
export const breakInWindow = (b: Pick<BreakRowLike, 'started' | 'ended' | 'seconds'>, w: MsWindow | null, nowMs: number = Date.now()) => {
  const end = breakEndMs(b, nowMs);
  if (!w) return { start: n(b.started), end, seconds: n(b.seconds), carried: false, began: true };
  const start = Math.max(n(b.started), w.start);
  const cut = Math.min(end, w.end);
  return { start, end: cut, seconds: Math.max(0, Math.round((cut - start) / 1000)), carried: n(b.started) < w.start, began: n(b.started) >= w.start && n(b.started) < w.end };
};

/* Break counts and minutes. With a window, the summary's rule: only breaks
   that began inside it are counted (and judged against their allowance);
   every break adds only its minutes inside it. `carried` is how many listed
   breaks began before the window. */
export const breakFigures = (rows: BreakRowLike[], window: MsWindow | null = null, nowMs: number = Date.now()) => {
  const parts = rows.map((b) => ({ b, part: breakInWindow(b, window, nowMs) }));
  const counted = parts.filter((x) => x.part.began).map((x) => x.b);
  const over = counted.filter((b) => n(b.over_by_s) > 0);
  const byReason = new Map<string, { key: string; reason: string; count: number; seconds: number; over: number; limit: number | null }>();
  parts.forEach(({ b, part }) => {
    const k = breakKey(b);
    const e = byReason.get(k) || { key: k, reason: b.reason || 'Break', count: 0, seconds: 0, over: 0, limit: b.allowance_minutes ?? null };
    if (part.began) e.count += 1;
    e.seconds += part.seconds;
    if (part.began && n(b.over_by_s) > 0) e.over += 1;
    if (e.limit === null && b.allowance_minutes !== null && b.allowance_minutes !== undefined) e.limit = b.allowance_minutes;
    byReason.set(k, e);
  });
  const longestOver = over.reduce<BreakRowLike | null>((m, b) => (!m || n(b.over_by_s) > n(m.over_by_s) ? b : m), null);
  return {
    count: counted.length,
    carried: parts.filter((x) => x.part.carried).length,
    seconds: parts.reduce((s, x) => s + x.part.seconds, 0),
    over: over.length,
    overSeconds: over.reduce((s, b) => s + n(b.over_by_s), 0),
    longestOver,
    byReason: [...byReason.values()].sort((a, b) => b.seconds - a.seconds),
  };
};

/* ---------- coverage ---------- */

export interface CoverageBucketLike {
  start: string;
  scheduled: number;
  need: number;
  gap: number;
  calls: number;
}

/** The half hour holding `minute`. */
export const bucketAt = (buckets: CoverageBucketLike[], minute: number): CoverageBucketLike | null => {
  const i = Math.floor(minute / 30);
  return buckets.find((b) => toMin(b.start) === i * 30) || null;
};

export const coverageFigures = (buckets: CoverageBucketLike[]) => {
  const short = buckets.filter((b) => b.gap < 0);
  return {
    short: short.length,
    spare: buckets.filter((b) => b.gap > 0 && b.need > 0).length,
    peakNeed: Math.max(0, ...buckets.map((b) => n(b.need))),
    worst: short.reduce<CoverageBucketLike | null>((m, b) => (!m || b.gap < m.gap ? b : m), null),
    /* People × half hours ÷ 2 = on-queue hours. */
    neededHours: buckets.reduce((s, b) => s + n(b.need), 0) / 2,
    scheduledHours: buckets.reduce((s, b) => s + n(b.scheduled), 0) / 2,
  };
};

/* ---------- time off ---------- */

export interface TimeOffRowLike {
  id?: string;
  user_uuid: string;
  code: string;
  date_from: string;
  date_to: string;
  status: string;
  note?: string;
  decided_by?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
  created_at?: string | null;
}

const partsOf = (date: string) => String(date).split('-').map(Number) as [number, number, number];
export const addDays = (date: string, days: number) => {
  const [y, m, d] = partsOf(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
export const datesBetween = (from: string, to: string, max = 400): string[] => {
  const out: string[] = [];
  let d = from;
  while (d <= to && out.length < max) {
    out.push(d);
    d = addDays(d, 1);
  }
  return out;
};
export const covers = (t: { date_from: string; date_to: string }, date: string) => t.date_from <= date && date <= t.date_to;

export const timeOffFigures = (rows: TimeOffRowLike[], today: string, nowMs: number) => {
  const pending = rows.filter((r) => r.status === 'pending');
  const approved = rows.filter((r) => r.status === 'approved');
  const next14 = datesBetween(today, addDays(today, 13));
  const oldest = pending.reduce<number | null>((m, r) => {
    const t = Date.parse(String(r.created_at || ''));
    return Number.isFinite(t) && (m === null || t < m) ? t : m;
  }, null);
  const since30 = nowMs - 30 * 86400000;
  const decided = rows.filter((r) => r.status !== 'pending' && Date.parse(String(r.decided_at || '')) >= since30);
  return {
    pending: pending.length,
    oldestWaitingDays: oldest === null ? null : Math.max(0, Math.floor((nowMs - oldest) / 86400000)),
    offToday: approved.filter((r) => covers(r, today)),
    approvedAheadDays: approved.reduce((s, r) => s + next14.filter((d) => covers(r, d)).length, 0),
    decided30: { approved: decided.filter((r) => r.status === 'approved').length, declined: decided.filter((r) => r.status === 'declined').length },
    perDay: next14.map((d) => ({
      date: d,
      approved: approved.filter((r) => covers(r, d)).length,
      waiting: pending.filter((r) => covers(r, d)).length,
    })),
  };
};
