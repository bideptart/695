import { useNavigate, useParams } from 'react-router-dom';
import QueueSeriesReport from '@/pages/performance/reports/queue-series-report';
import QueuesActivityTab from '@/pages/performance/queues-activity-tab';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { FilterBar, PageHead } from '../kit/ui';
import { useAnalyticsRange } from '../kit/range';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { useExportRows } from '../kit/head-actions';
import { viewPath } from './view-links';
import QueueSummary from './queue-summary';
import { navLabel } from '../nav';
import { useAnalyticsAccess } from '../access';

const LIVE_PATH = '/analytics/contact-centre/queues-live';

/* One queue, in full: its callers, agents and figures over the range. */
const QueueDetail = ({ queueId }: { queueId: string }) => {
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  const navigate = useNavigate();
  const range = useAnalyticsRange();
  const live = useLiveContactCentre(range.value);
  const name = live.queues.find((q: any) => q.uuid === queueId)?.name;
  const { isAgent } = useAnalyticsAccess();
  const rangeWord =
    range.key === 'today' ? 'today' : range.key === 'yesterday' ? 'yesterday' : 'in this range';

  return (
    <div className="ab-page">
      <PageHead saveView title={name || 'Queue'} back={{ to: LIVE_PATH, label: navLabel('cc-queues-live', isAgent) }} live />
      <FilterBar interval={false} />
      <QueuesActivityTab
        queues={live.queues}
        activeQueueCalls={live.activeQueueCalls}
        queueStatsByUuid={live.queueStatsByUuid}
        liveSlaByName={live.liveSlaByName}
        liveQueueStatsByName={live.liveQueueStatsByName}
        cdrByQueueUuid={live.cdrByQueueUuid}
        cdrLoaded={!live.callStats.isPending}
        isCdrSampled={live.isCdrSampled}
        usersOnlineStatus={live.usersOnlineStatus || []}
        isLoading={live.isQueuesLoading}
        selectedQueueUuid={queueId}
        setSelectedQueueUuid={(uuid: string | null) =>
          navigate(uuid ? `/analytics/contact-centre/queues/${uuid}` : LIVE_PATH)
        }
        callbacksWaitingCount={live.callbacksWaitingCount}
        callbacksByQueueUuid={live.callbacksByQueueUuid}
        rangeWord={rangeWord}
        onOpenView={(key: string) => {
          const to = viewPath(key);
          if (to) navigate(to);
        }}
      />
    </div>
  );
};

/* Queue performance over a range: service level by hour or day, per queue. */
const CcQueuesPage = () => {
  const { queueId } = useParams();
  const range = useAnalyticsRange();
  if (queueId) return <QueueDetail queueId={queueId} />;
  return <QueuesReport range={range} />;
};

/* The per-queue totals of the same server series the report below draws
   (same request, shared cache), offered for Export. The report keeps its own
   CSV of the hour-by-hour figures. */
/* More than two days reads by day: a month by the hour is 745 rows. The
   report's Hour / Day switch still offers the other. */
const spanDays = (from: string, to: string) => {
  const a = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(to).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400000) + 1 : 1;
};

const QueuesReport = ({ range }: { range: ReturnType<typeof useAnalyticsRange> }) => {
  const granularity = spanDays(range.value.from, range.value.to) > 2 ? 'day' : 'hour';
  const series = useQueueSeries(range.value, { granularity });
  const queues = series.data?.queues;
  useExportRows(
    'queues-service-level',
    ['Queue', 'Offered', 'Answered', 'Abandoned', 'Sent elsewhere', 'Service level %', 'Goal %', 'Abandon %', 'Avg speed of answer seconds'],
    queues
      ? queues.map((q) => [
          q.deleted && !/deleted/i.test(String(q.queue_name || '')) ? `${q.queue_name || q.queue_uuid} (deleted)` : q.queue_name || q.queue_uuid,
          q.totals.offered,
          q.totals.answered,
          q.totals.abandoned,
          q.totals.flow_outs ?? '',
          q.totals.service_level_percent == null ? '' : Number(q.totals.service_level_percent.toFixed(1)),
          q.target?.percent ?? '',
          q.totals.abandon_percent == null ? '' : Number(q.totals.abandon_percent.toFixed(1)),
          q.totals.asa_seconds == null ? '' : Math.round(q.totals.asa_seconds),
        ])
      : null,
  );
  return (
    <div className="ab-page">
      <PageHead saveView title={navLabel('cc-queues')} sub="Service level by hour or day, counted on the server over every call in the range" />
      <FilterBar interval={false} />
      <QueueSummary series={series} />
      <QueueSeriesReport key={granularity} selectedRange={range.value} initialGranularity={granularity} />
    </div>
  );
};

export default CcQueuesPage;
