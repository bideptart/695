import { useMemo } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  countsOfSeries,
  describeTargets,
  serviceLevelBand,
  serviceLevelOf,
  type QueueSeriesResponse,
  type SeriesBucket,
} from '@/lib/queue-series';
import { LineGoal, StackBars } from '../kit/charts';
import { fmtN, fmtP, mmss, pct } from '../kit/format';
import { EmptyState, Kpis, Panel, type Tone } from '../kit/ui';
import './kpi.css';

/* The headline row and the two charts at the top of Queues, as in the
   prototype. Every figure is the server's series report - the same request,
   same key, that the hour-by-hour report below draws and Export reads, so
   nothing extra is fetched. Totals are the server's own sums; a service level
   for a whole day is computed from that day's summed counts
   (serviceLevelOf), never by averaging hourly percentages. Handle time is
   not part of this report, so it is not shown here. */

const BAND_TONE: Record<string, Tone> = { good: 'good', warn: 'warn', bad: 'crit' };

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

type Point = {
  label: string;
  offered: number;
  answered: number;
  abandoned: number;
  elsewhere: number;
  sl: number | null;
};

const dateOf = (bucket: string) => bucket.split(' ')[0] || bucket;
const timeOf = (bucket: string) => bucket.split(' ')[1] || bucket;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/* "23 Sep": day before month, whatever the browser's locale. */
const dayText = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return `${d} ${MONTHS[m - 1]}`;
};

/* One day: its hours, from the first to the last that had a call. Several
   days: one point a day, the counts summed. */
const pointsOf = (series: SeriesBucket[]): Point[] => {
  const dates = Array.from(new Set(series.map((b) => dateOf(b.bucket))));
  if (dates.length <= 1) {
    const busy = series.map((b) => num(b.offered) > 0);
    const first = busy.indexOf(true);
    const last = busy.lastIndexOf(true);
    if (first < 0) return [];
    return series.slice(first, last + 1).map((b) => ({
      label: timeOf(b.bucket),
      offered: num(b.offered),
      answered: num(b.answered),
      abandoned: num(b.abandoned),
      elsewhere: num(b.flow_outs),
      sl: b.service_level_percent,
    }));
  }
  return dates.map((date) => {
    const day = series.filter((b) => dateOf(b.bucket) === date);
    const sum = (k: keyof SeriesBucket) => day.reduce((s, b) => s + num(b[k]), 0);
    return {
      label: dayText(date),
      offered: sum('offered'),
      answered: sum('answered'),
      abandoned: sum('abandoned'),
      elsewhere: sum('flow_outs'),
      sl: serviceLevelOf({
        answeredWithinTarget: sum('answered_within_target'),
        answeredMeasured: sum('answered_measured'),
        abandoned: sum('abandoned'),
      }),
    };
  });
};

const QueueSummary = ({ series }: { series: UseQueryResult<QueueSeriesResponse | null> }) => {
  const data = series.data;
  const buckets = useMemo(() => (Array.isArray(data?.totals?.series) ? data!.totals!.series : []), [data]);
  const points = useMemo(() => pointsOf(buckets), [buckets]);
  /* The report answers 404 until its service is installed; the report below
     says so itself, so the summary stays out of the way. */
  if (series.isError || !data) return null;

  const t = data.totals?.totals;
  const offered = num(t?.offered);
  const answered = num(t?.answered);
  const abandoned = num(t?.abandoned);
  const short = num(t?.short_abandons);
  const elsewhere = num(t?.flow_outs);
  const sl = t ? (t.service_level_percent ?? serviceLevelOf(countsOfSeries(t))) : null;
  const queues = Array.isArray(data.queues) ? data.queues : [];
  const target = describeTargets(queues.map((q) => q.target).filter(Boolean));
  const band = serviceLevelBand(sl, target.percent);
  const queueCount = queues.length;
  /* Calls to queues deleted since (gateway v5 lists them, named "(deleted…)") are counted in the totals. */
  const deletedCount = queues.filter((q) => q.deleted).length;
  const days = new Set(buckets.map((b) => dateOf(b.bucket)));
  const emptyText = days.size > 1 ? 'No queue calls in these dates' : 'No queue calls on this day';

  return (
    <div className="cck-block" data-testid="cc-queues-summary">
      <Kpis
        items={[
          {
            label: 'Offered',
            icon: 'phone',
            value: fmtN(offered),
            sub: `${queueCount} ${queueCount === 1 ? 'queue' : 'queues'}${deletedCount ? `, ${deletedCount} deleted since` : ''}`,
            spark: buckets.map((b) => num(b.offered)),
          },
          {
            label: 'Answered',
            icon: 'check',
            value: fmtN(answered),
            sub: offered ? `${fmtP(pct(answered, offered), 1)} of offered` : 'no calls offered',
            spark: buckets.map((b) => num(b.answered)),
          },
          {
            label: 'Service level',
            icon: 'target',
            value: fmtP(sl),
            sub: `goal ${target.text}`,
            tone: band ? BAND_TONE[band] : '',
            spark: buckets.map((b) => b.service_level_percent),
          },
          {
            label: 'Abandon rate',
            icon: 'miss',
            value: fmtP(t?.abandon_percent, 1),
            sub: `${fmtN(abandoned)} abandoned${short ? ` · ${fmtN(short)} short` : ''}`,
            spark: buckets.map((b) => b.abandon_percent),
          },
          {
            label: 'ASA',
            icon: 'clock',
            value: t?.asa_seconds == null ? 'No calls' : mmss(t.asa_seconds),
            sub: 'average speed of answer',
          },
          {
            label: 'Sent elsewhere',
            icon: 'route',
            value: fmtN(elsewhere),
            sub: 'routed out of the queue',
          },
        ]}
      />
      {/* Both panels always stand; with no queue call they say so instead of disappearing. */}
      <div className="ab-cols2">
        <Panel title="Calls">
          {points.length ? (
            <StackBars
              data={points}
              height={200}
              keys={[
                { key: 'answered', label: 'Answered' },
                { key: 'abandoned', label: 'Abandoned' },
                { key: 'elsewhere', label: 'Sent elsewhere' },
              ]}
            />
          ) : (
            <EmptyState title={emptyText} icon="phone" />
          )}
        </Panel>
        <Panel title="Service level">
          {points.length ? (
            <LineGoal data={points} yKey="sl" label="Service level" goal={target.percent} height={200} />
          ) : (
            <EmptyState title={emptyText} icon="target">
              The service level is drawn once a queue takes a call.
            </EmptyState>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default QueueSummary;
