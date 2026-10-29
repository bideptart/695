import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LIVE_CALLS_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useAnalyticsAccess } from '../access';
import { fmtN } from '../kit/format';
import { PageHead, SkelBlock, TabBar, Timer, type KpiProps } from '../kit/ui';
import { useMonitorActions } from '../phone/use-monitor-actions';
import { AgentsView } from './monitor-agents';
import { AllCallsView } from './monitor-calls';
import { LiveReportView } from './monitor-report';
import { EndedView, endedWithin, isMissedOutcome, useJustEnded, useMinuteClock } from './monitor-ended';
import {
  useLiveBoard,
  useLiveQueueFeed,
  useMonitorCampaigns,
  useMonitorQueues,
  usePeopleIndex,
  type LiveRow,
  type MonQueue,
} from './monitor-model';
import { NoQueues, QueuePicker, QueueView, QueuesLoading, queueNow, type QueueFeed } from './monitor-queue';
import { SessionsView } from './monitor-sessions';
import MonitoringSummary from './monitoring-summary';
import '../phone/presence.css';
import './monitoring.css';

/*
 * Contact centre › Live › Monitoring, as the approved prototype (Layout B v8):
 * the headline tiles, a strip with each queue right now, and six tabs -
 * Live report (the default: service level, speed of answer, abandon rate,
 * handle time, occupancy, what needs attention and an agent scorecard),
 * All calls, By queue, By agent, Just ended and Sessions.
 *
 * Live figures come from the socket's live-call board (refreshed every 5 s
 * while the page is open, the same refresh every monitoring screen uses) and
 * the presence feed; "Just ended" from the exact call list on the server,
 * asked every 30 s. Listen, whisper, barge, intercept and hang up are the
 * same handler and rules as Calls & presence, each offered only when the
 * company's plan allows it. There is no live sentiment, so none is shown;
 * 695 keeps no record of monitoring sessions, which the Sessions tab says.
 */

const TABS = ['report', 'all', 'queues', 'agents', 'ended', 'sessions'] as const;
type Tab = (typeof TABS)[number];
/* Addresses from before the rebuild (and the old /monitoring/... redirects). */
const ALIAS: Record<string, Tab> = { 'all-calls': 'all', campaigns: 'queues', 'call-queue': 'queues' };

const useBoardReady = (answered: boolean) => {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setWaited(true), 4000);
    return () => window.clearTimeout(id);
  }, []);
  return answered || waited;
};

const QueueStrip = ({
  queues,
  rows,
  pick,
  picked,
  feed,
  presence,
  active,
}: {
  queues: MonQueue[];
  rows: LiveRow[];
  pick: (id: string) => void;
  picked: string | null;
  feed: QueueFeed;
  presence: any[];
  active: any[];
}) => (
  <div className="mon-qstrip" role="group" aria-label="Queues right now" data-testid="mon-queue-strip">
    {queues.map((q) => {
      const n = queueNow(q, rows, feed, presence, active);
      const late = n.longest && q.target ? (Date.now() - n.longest) / 1000 > q.target.seconds : false;
      return (
        <button
          key={q.id}
          type="button"
          className={`mon-qcard${late ? ' crit' : n.waiting.length > 2 ? ' warn' : ''}`}
          aria-pressed={picked === q.id}
          data-queue={q.id}
          onClick={() => pick(q.id)}
          title={`Open ${q.name} in By queue`}
        >
          <span className="mon-qh">
            <span className="mon-qn">{q.name}</span>
            {q.target?.percent ? (
              <span className="ab-small ab-muted" title={`Goal: ${q.target.percent}% answered within ${q.target.seconds} s`}>
                {q.target.percent}/{q.target.seconds}
              </span>
            ) : null}
          </span>
          <span className="mon-qf">
            <span>
              <small>Waiting</small>
              <b>{fmtN(n.waiting.length)}</b>
            </span>
            <span>
              <small>Longest</small>
              <b>{n.longest ? <Timer since={n.longest} /> : '0:00'}</b>
            </span>
            <span>
              <small>On calls</small>
              <b>{fmtN(n.onCalls.length)}</b>
            </span>
            <span>
              <small>Free</small>
              <b>{fmtN(n.free)}</b>
            </span>
          </span>
        </button>
      );
    })}
  </div>
);

const CcMonitoringPage = () => {
  useLiveCallsRefresh(LIVE_CALLS_REFRESH_MS);
  const { passes } = useAnalyticsAccess();
  const showCampaigns = passes('campaign');
  const monitor = useMonitorActions(passes('monitoring'));
  const { user } = useUser();
  const { usersOnlineStatus } = useSocketEvents();
  const presence = useMemo(() => (Array.isArray(usersOnlineStatus) ? usersOnlineStatus : []), [usersOnlineStatus]);

  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') || '';
  const tab: Tab = (TABS as readonly string[]).includes(raw) ? (raw as Tab) : ALIAS[raw] || 'report';
  const setTab = useCallback(
    (t: Tab) => {
      const p = new URLSearchParams(params);
      if (t === 'report') p.delete('tab');
      else p.set('tab', t);
      p.delete('call');
      setParams(p, { replace: true });
    },
    [params, setParams],
  );

  const people = usePeopleIndex();
  const board = useLiveBoard(people);
  const ready = useBoardReady(board.answered);
  const feed = useLiveQueueFeed();
  const { listed: queues, all: allQueues, listPending: queuesPending, allPending } = useMonitorQueues(tab === 'queues');
  const { campaigns, pending: campaignsPending } = useMonitorCampaigns(showCampaigns && tab === 'queues', String(user?.uuid || ''));

  /* The queue or campaign open under By queue: ?q=<queue uuid> or ?q=camp:<campaign uuid>. */
  const qParam = params.get('q') || '';
  const pickedId =
    (qParam && (allQueues.some((q) => q.id === qParam) || campaigns.some((c) => `camp:${c.id}` === qParam)) ? qParam : '') ||
    (raw === 'campaigns' && campaigns[0] ? `camp:${campaigns[0].id}` : '') ||
    allQueues[0]?.id ||
    (campaigns[0] ? `camp:${campaigns[0].id}` : '');
  const picked = pickedId.startsWith('camp:')
    ? campaigns.find((c) => `camp:${c.id}` === pickedId) || null
    : allQueues.find((q) => q.id === pickedId) || null;
  const pickQueue = (id: string) => {
    const p = new URLSearchParams(params);
    p.set('tab', 'queues');
    p.set('q', id);
    p.delete('call');
    setParams(p, { replace: true });
  };

  const je = useJustEnded();
  const now = useMinuteClock();
  const [win, setWin] = useState<30 | 60>(30);
  const hour = je.has ? endedWithin(je, 60, now) : [];
  const endedTile: KpiProps | null = !je.ready
    ? { label: 'Ended, last hour', icon: 'rec', value: 'Loading', sub: ' ' }
    : je.has && !(je.query.isError && !je.query.data)
      ? {
          label: 'Ended, last hour',
          icon: 'rec',
          value: je.query.isPending ? 'Loading' : fmtN(hour.length),
          sub: je.query.isPending ? ' ' : `${fmtN(hour.filter(isMissedOutcome).length)} missed or abandoned`,
          to: '/analytics/contact-centre/monitoring?tab=ended',
        }
      : null;

  const lateAfter = useMemo(() => {
    const m = new Map(allQueues.map((q) => [q.id, q.target?.seconds ?? null]));
    return (r: LiveRow) => (r.queueId ? m.get(r.queueId) ?? null : null);
  }, [allQueues]);

  const endedCount = je.has && je.query.data ? endedWithin(je, win, now).length : undefined;

  return (
    <div className="ab-page mon-page">
      <PageHead
        title="Monitoring"
        sub="Calls in progress, with listen, whisper and barge; the queues and people right now; and the calls that just ended"
        live
      />
      <MonitoringSummary ended={endedTile} ready={ready} />
      {queuesPending && !queues.length ? (
        <SkelBlock rows={2} label="Loading queues…" />
      ) : queues.length ? (
        <QueueStrip
          queues={queues}
          rows={board.rows}
          pick={pickQueue}
          picked={tab === 'queues' ? pickedId : null}
          feed={feed}
          presence={presence}
          active={board.calls}
        />
      ) : null}
      <TabBar
        tabs={[
          { key: 'report' as const, label: 'Live report' },
          { key: 'all' as const, label: 'All calls', count: ready ? board.rows.length : undefined },
          { key: 'queues' as const, label: 'By queue' },
          { key: 'agents' as const, label: 'By agent' },
          { key: 'ended' as const, label: 'Just ended', count: endedCount },
          { key: 'sessions' as const, label: 'Sessions' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'report' ? (
        <LiveReportView people={people} rows={board.rows} queues={queues} presence={presence} active={board.calls} feed={feed} />
      ) : null}
      {tab === 'all' ? (
        ready ? (
          <AllCallsView rows={board.rows} queues={queues} people={people} monitor={monitor} lateAfter={lateAfter} />
        ) : (
          <SkelBlock table rows={5} label="Loading the calls in progress…" />
        )
      ) : null}
      {tab === 'queues' ? (
        (allPending || campaignsPending) && !allQueues.length && !campaigns.length ? (
          <QueuesLoading />
        ) : !allQueues.length && !campaigns.length ? (
          <NoQueues />
        ) : (
          <QueueView
            q={picked}
            rows={board.rows}
            people={people}
            monitor={monitor}
            feed={feed}
            presence={presence}
            active={board.calls}
            picker={<QueuePicker queues={allQueues} campaigns={campaigns} value={pickedId} onChange={pickQueue} />}
          />
        )
      ) : null}
      {tab === 'agents' ? (
        <AgentsView people={people} rows={board.rows} queues={queues} presence={presence} active={board.calls} monitor={monitor} />
      ) : null}
      {tab === 'ended' ? <EndedView je={je} people={people} win={win} setWin={setWin} now={now} /> : null}
      {tab === 'sessions' ? <SessionsView /> : null}
    </div>
  );
};

export default CcMonitoringPage;
