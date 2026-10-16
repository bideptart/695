import { useContext, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { SocketEvents } from '@/context/socket-events-context';
import { isMissedCall, useCallStats } from '@/hooks/use-call-stats';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { bucketLabel, type QueueSeriesResponse } from '@/lib/queue-series';
import { buildAgentRows, AGENT_STATES } from '@/pages/performance/agent-rows';
import { getMonitoringCallTimestamp, isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { fetchPhone } from '@/services/api';
import { RANGE_TYPES } from '../kit/range';
import { fmtN, fmtP, mmss } from '../kit/format';
import { HBars, LineGoal, StackBars } from '../kit/charts';
import { SampleNote } from '../kit/ui';
import type { DashSection, WidgetSize } from '../shared/analytics-store';

/**
 * The widgets a dashboard can hold. Each one reads a feed an Analytics page
 * already reads - the call log, the live queue feed, the queue report, the AI
 * board - and names the page it comes from, so a person without that page sees
 * a locked tile instead of its figures. Nothing here is typed in by hand.
 */

export const RANGE_LABELS: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
export const DASH_RANGES = ['today', 'yesterday', '7d', '30d'] as const;

export const SECTION_TEXT: Record<DashSection, { label: string; blurb: string }> = {
  phone: { label: 'Business Phone', blurb: 'Calls, voicemail and who is reachable.' },
  cc: { label: 'Contact centre', blurb: 'Queues, agents, callbacks and service level.' },
  captain: { label: 'Captain', blurb: 'AI calls and how much they solve.' },
};

/* ---------- the data a dashboard loads, once, for all its widgets ---------- */

export const useDashData = (section: DashSection, rangeKey: string) => {
  const range = useMemo(() => handleDate(RANGE_TYPES[rangeKey] || 'Today'), [rangeKey]);
  const short = rangeKey === 'today' || rangeKey === 'yesterday';
  const phone = section === 'phone';
  const cc = section === 'cc';

  const calls = useCallStats(phone ? range : (null as any));
  const { data: voicemails } = useQuery({
    queryKey: ['analyticsDashVoicemails', range.from, range.to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: range.from, to: range.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) => Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: 30000,
    enabled: phone,
  });

  const live = useLiveContactCentre(range, { enabled: cc });
  const queueUuids = useMemo(() => live.queues.map((q: any) => q.uuid).filter(Boolean) as string[], [live.queues]);
  const series = useQueueSeries(range, {
    granularity: short ? 'hour' : 'day',
    queueUuids,
    enabled: cc && queueUuids.length > 0,
    refetchMs: 60000,
  });

  const { campaignAiLiveCallData, liveCalls } = useContext(SocketEvents);
  const ai = campaignAiLiveCallData?.data?.result;
  const aiLiveNow = Array.isArray(liveCalls)
    ? liveCalls.filter((c: any) => String(c?.call_type || '').toLowerCase() === 'ai').length
    : 0;

  const agents = useMemo(
    () =>
      cc
        ? buildAgentRows({
            agentRows: live.agentRows,
            queues: live.queues,
            usersOnlineStatus: live.usersOnlineStatus,
            activeQueueCalls: live.activeQueueCalls,
          })
        : [],
    [cc, live.agentRows, live.queues, live.usersOnlineStatus, live.activeQueueCalls],
  );

  return {
    rangeKey,
    short,
    calls,
    voicemails: voicemails as number | undefined,
    live,
    agents,
    series: series.data as QueueSeriesResponse | null | undefined,
    seriesPending: series.isPending && series.fetchStatus !== 'idle',
    ai,
    aiLiveNow,
  };
};

export type DashData = ReturnType<typeof useDashData>;

/* ---------- small renderers ---------- */

const Big = ({ value, sub, tone }: { value: ReactNode; sub?: ReactNode; tone?: 'warn' | 'crit' | 'good' | '' }) => (
  <div className="ab-d-big">
    <b className={tone || ''}>{value}</b>
    <small>{sub ?? ' '}</small>
  </div>
);

const Empty = ({ children }: { children: ReactNode }) => <p className="ab-muted ab-small ab-d-empty">{children}</p>;

const toneOf = (value: number | null | undefined, goal: number | null | undefined) =>
  value == null || goal == null ? '' : value >= goal ? 'good' : value >= goal - 8 ? 'warn' : 'crit';

const STATE_COLOUR: Record<string, string> = {
  'On Call': 'var(--ab-s1)',
  Ringing: 'var(--ab-s3)',
  'On Hold': 'var(--ab-s2)',
  Available: 'var(--ab-good)',
  Busy: 'var(--warn)',
  'Do Not Disturb': 'var(--crit)',
  Offline: 'var(--surface-3)',
};

const whenOf = (row: any) => {
  const d = new Date(row?.start_stamp);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/* ---------- the catalogue ---------- */

export interface WidgetDef {
  id: string;
  section: DashSection;
  name: string;
  desc: string;
  size: WidgetSize;
  /** The Analytics page the figures come from (nav.ts id); its access decides the tile. */
  item: string;
  /** Names or ranks colleagues, so a person who sees only their own figures cannot have it. */
  broad?: boolean;
  /** What the chip says: live feed, today only, or the dashboard's date range. */
  chip: 'live' | 'today' | 'range';
  render: (d: DashData) => ReactNode;
}

export const WIDGETS: WidgetDef[] = [
  /* ----- Business Phone ----- */
  {
    id: 'ph-calls', section: 'phone', name: 'Calls', desc: 'Every call in the range, in and out', size: 's', item: 'phone-history', chip: 'range',
    render: (d) => (
      <Big
        value={d.calls.isPending ? 'Loading' : fmtN(d.calls.totalCalls)}
        sub={d.calls.isPending ? ' ' : `${fmtN(d.calls.inboundCalls)} in · ${fmtN(d.calls.outboundCalls)} out`}
      />
    ),
  },
  {
    id: 'ph-missed', section: 'phone', name: 'Missed calls', desc: 'Incoming calls nobody answered', size: 's', item: 'phone-history', chip: 'range',
    render: (d) => (
      <Big
        value={d.calls.isPending ? 'Loading' : fmtN(d.calls.missedCalls)}
        sub={d.calls.totalCalls ? `${fmtP(d.calls.abandonRate, 1)} of all calls` : 'No calls yet'}
        tone={d.calls.missedCalls > 0 ? 'warn' : ''}
      />
    ),
  },
  {
    id: 'ph-voicemail', section: 'phone', name: 'Voicemails', desc: 'Voicemails left in the range', size: 's', item: 'phone-history', chip: 'range',
    render: (d) => <Big value={d.voicemails === undefined ? 'Loading' : fmtN(d.voicemails)} sub={RANGE_LABELS[d.rangeKey]} />,
  },
  {
    id: 'ph-return', section: 'phone', name: 'Missed calls to return', desc: 'The latest missed calls and voicemails', size: 'm', item: 'phone-history', chip: 'range',
    render: (d) => {
      const list = d.calls.rows
        .filter((r: any) => (isMissedCall(r) || Number(r?.is_voicemail)) && String(r?.direction || '').toLowerCase() === 'inbound')
        .sort((a: any, b: any) => new Date(b.start_stamp).getTime() - new Date(a.start_stamp).getTime())
        .slice(0, 5);
      if (!list.length) return <Empty>{d.calls.isPending ? 'Loading' : 'No missed calls in this range.'}</Empty>;
      return (
        <div className="ab-d-list">
          {list.map((r: any, i: number) => {
            const number = String(r.display_caller_number || r.caller_id_number || '');
            return (
              <Link key={`${r.id ?? i}-${r.start_stamp}`} to="/analytics/phone/history?tab=missed">
                <span>
                  <b>{r.contact_name || number || 'Number withheld'}</b>
                  {r.contact_name && number ? <small>{number}</small> : null}
                </span>
                <span className="ab-muted ab-small">{Number(r.is_voicemail) ? 'Voicemail · ' : ''}{whenOf(r)}</span>
              </Link>
            );
          })}
        </div>
      );
    },
  },
  {
    id: 'ph-by-hour', section: 'phone', name: 'Calls by hour', desc: 'Incoming, outgoing and internal, by hour of the day', size: 'm', item: 'phone-calls', chip: 'range',
    render: (d) => {
      const rows = d.calls.rows;
      if (!rows.length) return <Empty>{d.calls.isPending ? 'Loading' : 'No calls in this range.'}</Empty>;
      const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, in: 0, out: 0, internal: 0 }));
      rows.forEach((r: any) => {
        const t = new Date(r.start_stamp);
        if (Number.isNaN(t.getTime())) return;
        const dir = String(r.direction || '').toLowerCase();
        hours[t.getHours()][dir === 'inbound' ? 'in' : dir === 'outbound' ? 'out' : 'internal'] += 1;
      });
      const used = hours.filter((h) => h.in + h.out + h.internal > 0);
      const first = hours.indexOf(used[0]);
      const last = hours.indexOf(used[used.length - 1]);
      return (
        <>
          <StackBars
            data={hours.slice(first, last + 1)}
            keys={[
              { key: 'in', label: 'Incoming' },
              { key: 'out', label: 'Outgoing' },
              { key: 'internal', label: 'Internal' },
            ]}
            height={190}
          />
          {d.calls.isQueueBreakdownSampled ? <SampleNote shown={d.calls.sampledRowCount} total={d.calls.totalCount} /> : null}
        </>
      );
    },
  },

  /* ----- Contact centre ----- */
  {
    id: 'cc-waiting', section: 'cc', name: 'Waiting now', desc: 'Callers holding in queues', size: 's', item: 'cc-queues-live', chip: 'live',
    render: (d) => (
      <Big
        value={fmtN(d.live.waitingCalls.length)}
        sub={d.live.waitingCalls.length ? `Longest ${mmss(d.live.longestWaitSecs)}` : 'Nobody waiting'}
        tone={d.live.waitingCalls.length > 0 ? 'warn' : ''}
      />
    ),
  },
  {
    id: 'cc-online', section: 'cc', name: 'Agents online', desc: 'Signed in now, and how many are on a call', size: 's', item: 'cc-agents-live', chip: 'live', broad: true,
    render: (d) => (
      <Big
        value={`${fmtN(d.live.onlineAgentsCount)} / ${fmtN(d.agents.length)}`}
        sub={`${fmtN(d.live.interactingCalls.length)} on a call`}
      />
    ),
  },
  {
    id: 'cc-callbacks', section: 'cc', name: 'Callbacks waiting', desc: 'Callers waiting to be called back', size: 's', item: 'cc-callbacks', chip: 'live',
    render: (d) => <Big value={fmtN(d.live.callbacksWaitingCount)} sub={d.live.callbacksWaitingCount ? 'Keeping their place' : 'None waiting'} />,
  },
  {
    id: 'cc-sl', section: 'cc', name: 'Service level', desc: 'Calls answered within the goal', size: 's', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const sl = d.live.serviceLevel;
      return (
        <Big
          value={fmtP(sl.percent, 0, 'No calls yet')}
          sub={
            sl.source === 'call-log' && d.live.isCdrSampled
              ? `Counted from the latest ${fmtN(d.live.callStats.sampledRowCount)} calls`
              : sl.targetPercent != null
                ? `Goal ${sl.targetPercent}%`
                : ' '
          }
          tone={toneOf(sl.percent, sl.targetPercent)}
        />
      );
    },
  },
  {
    id: 'cc-abandon', section: 'cc', name: 'Abandon rate', desc: 'Callers who gave up', size: 's', item: 'cc-queues', chip: 'range',
    render: (d) => <Big value={fmtP(d.live.abandonRate, 1, 'No calls yet')} sub={RANGE_LABELS[d.rangeKey]} />,
  },
  {
    id: 'cc-queues', section: 'cc', name: 'Queues right now', desc: 'Waiting, longest wait and free members per queue', size: 'm', item: 'cc-queues-live', chip: 'live',
    render: (d) => {
      const queues: any[] = d.live.queues;
      if (!queues.length) return <Empty>{d.live.isQueuesLoading ? 'Loading' : 'There are no queues to show.'}</Empty>;
      return (
        <div className="ab-tw ab-d-flush">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Queue</th>
                <th className="n">Waiting</th>
                <th className="n">Longest</th>
                <th className="n">Free</th>
              </tr>
            </thead>
            <tbody>
              {queues.map((q) => {
                const waiting = d.live.waitingCalls.filter((c: any) => isMonitoringCallForForwardValue(c, q.uuid));
                const oldest = waiting.reduce((min: number, c: any) => Math.min(min, getMonitoringCallTimestamp(c) ?? Infinity), Infinity);
                const free = d.live.liveQueueStatsByName[String(q.name).toLowerCase()]?.availableCount;
                return (
                  <tr key={q.uuid}>
                    <td><b>{q.name}</b></td>
                    <td className="n">{fmtN(waiting.length)}</td>
                    <td className="n">{waiting.length && Number.isFinite(oldest) ? mmss(Math.max(0, Math.round((Date.now() - oldest) / 1000))) : '–'}</td>
                    <td className="n">{free === undefined ? '–' : fmtN(free)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'cc-team', section: 'cc', name: 'Team status', desc: 'Who is on a call, free, busy or offline', size: 'm', item: 'cc-agents-live', chip: 'live', broad: true,
    render: (d) => {
      if (!d.agents.length) return <Empty>{d.live.isAgentsLoading ? 'Loading' : 'There are no agents to show.'}</Empty>;
      const counts = AGENT_STATES.map((s) => ({ s, n: d.agents.filter((a) => a.status === s).length })).filter((x) => x.n > 0);
      return (
        <>
          <div className="ab-d-strip" role="img" aria-label={counts.map((c) => `${c.s}: ${c.n}`).join(', ')}>
            {counts.map((c) => (
              <span key={c.s} style={{ flex: c.n, background: STATE_COLOUR[c.s] }} title={`${c.s}: ${c.n}`} />
            ))}
          </div>
          <div className="ab-legend ab-d-legend">
            {counts.map((c) => (
              <span key={c.s}><i style={{ background: STATE_COLOUR[c.s] }} />{c.s} {c.n}</span>
            ))}
          </div>
        </>
      );
    },
  },
  {
    id: 'cc-sl-trend', section: 'cc', name: 'Service level trend', desc: 'Against the goal line', size: 'm', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const s = d.series?.totals?.series || [];
      const gran = d.short ? 'hour' : 'day';
      const data = s
        .filter((b) => b.offered > 0 && b.service_level_percent != null)
        .map((b) => ({ label: bucketLabel(b.bucket, gran), serviceLevel: b.service_level_percent }));
      if (!data.length)
        return <Empty>{d.seriesPending ? 'Loading' : 'No service level history for this range yet.'}</Empty>;
      return <LineGoal data={data} yKey="serviceLevel" label="Service level" goal={d.live.serviceLevel.targetPercent} min={0} height={190} />;
    },
  },
  {
    id: 'cc-top', section: 'cc', name: 'Most calls answered', desc: 'Top people by queue calls answered', size: 'm', item: 'cc-agents', chip: 'range', broad: true,
    render: (d) => {
      const top = [...d.agents].filter((a) => a.handledToday > 0).sort((a, b) => b.handledToday - a.handledToday).slice(0, 6);
      if (!top.length) return <Empty>{d.live.isAgentsLoading ? 'Loading' : 'Nobody has answered a queue call in this range.'}</Empty>;
      return <HBars items={top.map((a) => ({ label: a.name, value: a.handledToday }))} />;
    },
  },

  /* ----- Captain ----- */
  {
    id: 'ai-now', section: 'captain', name: 'AI calls live now', desc: 'Calls Captain is on this moment', size: 's', item: 'ai-live', chip: 'live',
    render: (d) => <Big value={fmtN(d.aiLiveNow)} sub="On the AI board" />,
  },
  {
    id: 'ai-today', section: 'captain', name: 'AI calls today', desc: 'Calls Captain has taken today', size: 's', item: 'ai-live', chip: 'today',
    render: (d) =>
      typeof d.ai?.total_ai_calls === 'number' ? (
        <Big value={fmtN(d.ai.total_ai_calls)} sub="Since midnight" />
      ) : (
        <Empty>Appears once the AI board has reported. Open it to load them.</Empty>
      ),
  },
  {
    id: 'ai-solved', section: 'captain', name: 'Solved by AI', desc: 'Share of AI calls finished without a person', size: 's', item: 'ai-live', chip: 'today',
    render: (d) =>
      typeof d.ai?.ai_containment_percent === 'number' ? (
        <Big value={fmtP(d.ai.ai_containment_percent, 0)} sub="Today" />
      ) : (
        <Empty>Appears once the AI board has reported. Open it to load them.</Empty>
      ),
  },
];

export const WIDGET_BY_ID: Record<string, WidgetDef> = Object.fromEntries(WIDGETS.map((w) => [w.id, w]));

