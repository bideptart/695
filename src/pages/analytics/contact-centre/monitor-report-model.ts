import { goalTone } from '../data/targets';
import type { QueueSeries, SeriesBucket, SeriesCounts, SeriesMeasures } from '@/lib/queue-series';

/*
 * Monitoring › Live report: the arithmetic, kept pure so a test can prove it.
 *
 * Every figure follows the usual contact-centre definitions, and every one is
 * worked out from counts or seconds, never by averaging percentages:
 *  - service level = answered within the queue's goal ÷ (answered with a
 *    recorded wait + abandoned past the short-abandon floor) - the queue
 *    report's own figure;
 *  - average speed of answer (ASA) = total wait of answered calls ÷ answered;
 *  - abandon rate = abandoned ÷ offered, short abandons left out;
 *  - average handle time (AHT) = (talk + wrap-up) ÷ handled calls;
 *  - occupancy = (talk + wrap-up) ÷ (talk + wrap-up + free on duty).
 */

export type Level = 'crit' | 'warn';

export interface Alert {
  id: string;
  level: Level;
  title: string;
  detail: string;
  /** Where the "Open" link goes, inside Monitoring. */
  to?: string;
}

/** A common ceiling for abandoned calls; 695 keeps no per-company goal for it. */
export const ABANDON_CEILING_PCT = 5;
/** A call this much longer than today's handle time, and at least LONG_CALL_MIN_S, is called out. */
export const LONG_CALL_FACTOR = 2;
export const LONG_CALL_MIN_S = 10 * 60;

export interface QueueLive {
  id: string;
  name: string;
  goalPercent: number | null;
  goalSeconds: number | null;
  waiting: number;
  /** Seconds the longest caller has waited, or null with nobody waiting. */
  longestWaitS: number | null;
  free: number;
  onCalls: number;
  today: (SeriesCounts & SeriesMeasures) | null;
}

export interface AgentLive {
  key: string;
  name: string;
  /** Seconds on the call in progress, null when not on one. */
  callS: number | null;
  breakOverS: number;
  breakReason: string;
  /** The engine took them off the queues for too many unanswered calls. */
  stopped: boolean;
  noAnswer: number;
}

const s = (n: number) => `${Math.floor(n / 60)}:${String(Math.round(n) % 60).padStart(2, '0')}`;

export const buildAlerts = ({
  queues,
  agents,
  ahtS,
  nearGoalPts,
}: {
  queues: QueueLive[];
  agents: AgentLive[];
  ahtS: number | null;
  nearGoalPts: number;
}): Alert[] => {
  const out: Alert[] = [];
  queues.forEach((q) => {
    const to = `/analytics/contact-centre/monitoring?tab=queues&q=${encodeURIComponent(q.id)}`;
    if (q.waiting && q.longestWaitS !== null && q.goalSeconds && q.longestWaitS > q.goalSeconds)
      out.push({
        id: `wait-${q.id}`,
        level: 'crit',
        title: `${q.name}: a caller has waited ${s(q.longestWaitS)}`,
        detail: `The goal is an answer within ${q.goalSeconds} s. ${q.waiting} waiting now, ${q.free} free to answer.`,
        to,
      });
    else if (q.waiting && q.free === 0)
      out.push({
        id: `nofree-${q.id}`,
        level: 'crit',
        title: `${q.name}: ${q.waiting} waiting and nobody free`,
        detail: `${q.onCalls} on calls. Callers keep waiting until someone in the queue is free.`,
        to,
      });
    const t = q.today;
    if (t && t.service_level_percent !== null && q.goalPercent !== null) {
      const tone = goalTone(t.service_level_percent, q.goalPercent, nearGoalPts);
      if (tone === 'crit' || tone === 'warn')
        out.push({
          id: `sl-${q.id}`,
          level: tone === 'crit' ? 'crit' : 'warn',
          title: `${q.name}: service level ${Math.round(t.service_level_percent)}% today`,
          detail: `Goal ${q.goalPercent}% within ${q.goalSeconds ?? 0} s. ${t.answered_within_target} of ${t.answered_measured + t.abandoned} calls judged were answered in time.`,
          to,
        });
    }
    if (t && t.abandon_percent !== null && t.abandon_percent > ABANDON_CEILING_PCT && t.abandoned > 0)
      out.push({
        id: `ab-${q.id}`,
        level: 'warn',
        title: `${q.name}: ${Math.round(t.abandon_percent)}% of callers hung up waiting`,
        detail: `${t.abandoned} of ${t.offered} offered today, above the common ${ABANDON_CEILING_PCT}% ceiling.`,
        to,
      });
  });
  const longAfter = Math.max(LONG_CALL_MIN_S, ahtS ? ahtS * LONG_CALL_FACTOR : 0);
  agents.forEach((a) => {
    if (a.stopped)
      out.push({
        id: `stop-${a.key}`,
        level: 'crit',
        title: `${a.name} was taken off the queues`,
        detail: `${a.noAnswer} calls in a row rang without an answer, so the queues stopped offering calls until they are back on duty.`,
        to: '/analytics/contact-centre/monitoring?tab=agents',
      });
    if (a.breakOverS > 0)
      out.push({
        id: `brk-${a.key}`,
        level: 'warn',
        title: `${a.name}'s ${(a.breakReason || 'break').toLowerCase()} is ${Math.ceil(a.breakOverS / 60)} min over`,
        detail: 'Over the allowance set for that break reason.',
      });
    if (a.callS !== null && a.callS > longAfter)
      out.push({
        id: `long-${a.key}`,
        level: 'warn',
        title: `${a.name} has been on one call for ${Math.floor(a.callS / 60)} min`,
        detail: `Longer than ${Math.round(longAfter / 60)} min${ahtS ? ` (twice today's handle time of ${s(ahtS)})` : ''}. It may need help.`,
        to: '/analytics/contact-centre/monitoring?tab=agents',
      });
  });
  return [...out.filter((a) => a.level === 'crit'), ...out.filter((a) => a.level === 'warn')];
};

/** The hours of today that have begun, from the first one with a call, for the chart. */
export const hoursSoFar = (series: SeriesBucket[], nowHour: number) => {
  const today = series.filter((b) => Number(b.bucket.split(' ')[1]?.slice(0, 2)) <= nowHour);
  const first = today.findIndex((b) => b.offered > 0);
  return first < 0 ? [] : today.slice(first);
};

/** Per-queue totals by queue id, from the series report. */
export const byQueue = (queues: QueueSeries[] | undefined) => new Map((queues || []).map((q) => [q.queue_uuid, q]));

/** Occupancy and handle time from summed seconds. */
export const workTotals = (rows: { on_call_s?: number; wrapup_s?: number; free_s?: number; connected_calls?: number; break_s?: number; signed_in_s?: number }[]) => {
  const t = { talk: 0, wrap: 0, free: 0, calls: 0, brk: 0, signedIn: 0 };
  rows.forEach((r) => {
    t.talk += Number(r.on_call_s) || 0;
    t.wrap += Number(r.wrapup_s) || 0;
    t.free += Number(r.free_s) || 0;
    t.calls += Number(r.connected_calls) || 0;
    t.brk += Number(r.break_s) || 0;
    t.signedIn += Number(r.signed_in_s) || 0;
  });
  const busy = t.talk + t.wrap;
  return {
    ...t,
    occupancy: busy + t.free > 0 ? (busy / (busy + t.free)) * 100 : null,
    aht: t.calls ? busy / t.calls : null,
  };
};
