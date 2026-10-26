import { useMemo } from 'react';
import type { AttentionItem } from '@/pages/dashboard/home/attention';
import { BUCKET_LABEL, bucketAt, breakFigures, hourlyAdherence, rangeWindow } from '@/lib/workforce-analytics';
import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID } from '../nav';
import { useAnalyticsTargets } from '../data/targets';
import { useCoverageDays } from './coverage';
import { useWfBreaks, useWfLive } from './data';

/**
 * The Workforce card and its "Needs attention" items on the Overview, from
 * the same reads the Workforce pages make: today's adherence (agent-day
 * summary), who is out of adherence now (published schedule against the live
 * duty list), staffing this half hour (coverage: scheduled against need) and
 * breaks over their allowance today. Nothing is shown where a read has not
 * answered.
 */
export const useWfOverview = (enabled: boolean) => {
  const { levelOf } = useAnalyticsAccess();
  const { targets } = useAnalyticsTargets();
  const live = useWfLive({ enabled });
  const { clock, codes } = live;
  const coverageOn = enabled && levelOf(ITEM_BY_ID['wf-coverage']) !== 'none';
  const [cov] = useCoverageDays([clock.today], clock.tz, { occupancy: targets.occupancyTargetPct, enabled: coverageOn });
  const breaks = useWfBreaks(clock.today, clock.today, clock.tz, { enabled });
  const goal = targets.adherenceGoalPct;
  const alertMin = targets.outOfAdherenceMinutes;

  return useMemo(() => {
    let sch = 0;
    let inA = 0;
    live.rows.forEach((r) => {
      if (r.today === null || !r.summary) return;
      sch += Number(r.summary.scheduled_s) || 0;
      inA += Number(r.summary.in_adherence_s) || 0;
    });
    const adherence = sch > 0 ? (inA / sch) * 100 : null;
    const spark = hourlyAdherence(
      live.rows
        .filter((r) => r.today !== null)
        .map((r) => ({ blocks: live.scheduleRows.find((s) => s.user_uuid === r.user_uuid && s.date === clock.today)?.blocks || [], exceptions: r.summary?.exceptions || [] })),
      codes.categories,
      clock.nowMin,
    ).map((h) => h.adherence);
    const buckets = Array.isArray((cov?.data as any)?.buckets) ? (cov!.data as any).buckets : [];
    const now = coverageOn ? bucketAt(buckets, clock.nowMin) : null;
    /* Counted on the day a break began, as the Breaks page counts it. */
    const br = breakFigures(breaks.rows, rangeWindow(clock.today, clock.today, clock.tz));
    const openOver = breaks.rows.filter((b) => b.ended === null && b.over_by_s > 0);

    const tone: 'good' | 'warn' | 'crit' | 'mute' =
      adherence === null && !live.scheduled.length
        ? 'mute'
        : (adherence !== null && adherence < 75) || live.alerting.length >= 3
          ? 'crit'
          : (adherence !== null && adherence < goal) || live.alerting.length > 0
            ? 'warn'
            : 'good';
    const rule = `Rule: today’s adherence against the ${goal}% goal, and people out of adherence for ${alertMin} minutes or more. On goal with nobody past ${alertMin} minutes is on track; below the goal or anyone past it is watch; under 75% or three or more people past it is act now.`;
    const status =
      tone === 'mute'
        ? { tone, text: 'Nobody scheduled', rule }
        : { tone, text: tone === 'good' ? 'On track' : tone === 'warn' ? (live.alerting.length ? 'People off schedule' : 'Watch') : 'Act now', rule };

    const items: AttentionItem[] = [];
    if (now && now.gap < 0)
      items.push({
        id: 'wf-short',
        level: now.gap <= -2 ? 'crit' : 'warn',
        icon: 'users',
        title: `Short by ${-now.gap} this half hour`,
        detail: `${now.start}: ${now.scheduled} scheduled on queue, ${now.need} needed (coverage, company-wide).`,
        action: { label: 'Open', to: '/analytics/workforce/coverage' },
      });
    live.alerting.slice(0, 4).forEach((r) =>
      items.push({
        id: `wf-out-${r.user_uuid}`,
        level: 'warn',
        icon: 'cal',
        title: `${r.name} is out of adherence`,
        detail: `Scheduled: ${codes.nameOf(r.code)}, expects ${r.expected ? BUCKET_LABEL[r.expected] : 'nothing'}. Now: ${r.duty?.duty === 'on_break' && r.duty?.reason ? `On break · ${r.duty.reason}` : BUCKET_LABEL[r.actual]}, for ${Math.round(r.outMin)} min.`,
        action: { label: 'Open', to: '/analytics/workforce/real-time' },
      }),
    );
    openOver.slice(0, 3).forEach((b) =>
      items.push({
        id: `wf-brk-${b.user_uuid}-${b.started}`,
        level: 'warn',
        icon: 'pause',
        title: `${live.rows.find((r) => r.user_uuid === b.user_uuid)?.name || b.name || 'Someone'}’s ${String(b.reason || 'break').toLowerCase()} is over its allowance`,
        detail: `${Math.round(b.seconds / 60)} min so far against ${b.allowance_minutes} min allowed.`,
        action: { label: 'Open', to: '/analytics/workforce/breaks?tab=breaks' },
      }),
    );

    return {
      adherence,
      goal,
      out: live.out,
      alerting: live.alerting,
      staffing: now,
      coverageOn,
      coveragePending: coverageOn && Boolean(cov?.isPending),
      breaksOver: br.over,
      breaksPending: breaks.isPending,
      pending: live.pending,
      spark,
      status,
      attention: items,
      me: live.rows.find((r) => r.user_uuid === live.myUuid) || null,
      codes,
    };
  }, [live, cov, coverageOn, breaks.rows, breaks.isPending, codes, clock, goal, alertMin]);
};
