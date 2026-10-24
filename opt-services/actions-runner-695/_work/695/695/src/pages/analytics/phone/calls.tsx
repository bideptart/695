import { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import moment from 'moment';
import CallVolume from '@/pages/reports/call-logs/call-volumn';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
import { callOutcomeSummary, dnisPerformance, costSummary, repeatCallers } from '@/pages/performance/reports/builders';
import { callsDidsReport, callsRepeatCallersReport, callsSummaryReport } from '@/services/api/analytics-api';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { Donut, HBars, Heatmap, StackBars } from '../kit/charts';
import { fmtN, fmtP, fmtPhone, pct } from '../kit/format';
import { useAnalyticsRange, useTab } from '../kit/range';
import { EmptyState, FilterBar, Kpis, Legend, PageHead, Panel, TabBar } from '../kit/ui';
import {
  LoadingNote,
  ReportFailed,
  ReportTableView,
  SampleOf,
  ctxOf,
  useCallSample,
  useServerReport,
} from '../data/phone-data';
import { useExportRows, useExportTable } from '../kit/head-actions';
import CallsTable from './calls-table';
import { withRange } from './history-link';

const TABS = ['volume', 'calls', 'outcomes', 'repeat', 'numbers'] as const;
type TabKey = (typeof TABS)[number];
const TAB_LIST: { key: TabKey; label: string }[] = [
  { key: 'volume', label: 'Call volume' },
  { key: 'calls', label: 'All calls' },
  { key: 'outcomes', label: 'Outcomes' },
  { key: 'repeat', label: 'Repeat callers' },
  { key: 'numbers', label: 'Numbers (DNIS)' },
];

interface Summary {
  totals: {
    calls: number;
    in: number;
    out: number;
    internal: number;
    answered: number;
    missed: number;
    abandoned: number;
    voicemail: number;
    talk_seconds: number;
    charge: number;
  };
  buckets: { start: string; in: number; out: number; internal: number; missed: number }[];
  heat: { dow: number; hour: number; count: number }[];
  outcomes: { status: string; count: number }[];
}

/* Day of week as the server counts it: 0 is Sunday. Shown Monday first. */
const WEEK = [
  { dow: 1, label: 'Monday' },
  { dow: 2, label: 'Tuesday' },
  { dow: 3, label: 'Wednesday' },
  { dow: 4, label: 'Thursday' },
  { dow: 5, label: 'Friday' },
  { dow: 6, label: 'Saturday' },
  { dow: 0, label: 'Sunday' },
];

const DirectionPanel = ({ inC, outC, internalC }: { inC: number; outC: number; internalC?: number | null }) => {
  const parts = [
    { label: 'Incoming', value: inC, color: 'var(--ab-s1)' },
    { label: 'Outgoing', value: outC, color: 'var(--ab-s2)' },
    ...(internalC != null ? [{ label: 'Internal (extension to extension)', value: internalC, color: 'var(--ab-s3)' }] : []),
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <Panel title="Direction">
      {total === 0 ? (
        <EmptyState title="No calls in this range">Pick a longer range to see how calls split.</EmptyState>
      ) : (
        <div className="ab-donut-row">
          <Donut parts={parts} centre={fmtN(total)} sub="calls" />
          <Legend items={parts.map((p) => ({ label: `${p.label} ${fmtN(p.value)} · ${fmtP(pct(p.value, total))}`, color: p.color }))} />
        </div>
      )}
    </Panel>
  );
};

/* The headline tiles. The server's summary when it exists; otherwise the call
   log's own totals, which are exact for the range (internal calls are not in them). */
const CallsKpis = ({
  summary,
  server,
}: {
  summary?: Summary['totals'];
  /** The server summary's state; without it (the older volume screen) the call log's totals are used. */
  server?: { on: boolean; isPending: boolean; isError: boolean };
}) => {
  /* The call log is asked only when the server summary is not there to give
     these figures: not installed, or it failed. While the summary is on its
     way the tiles wait for it rather than showing the log's totals first. */
  const fromLog = !server?.on || server.isError;
  const sample = useCallSample(fromLog);
  const waiting = fromLog ? sample.isPending : server.isPending && !summary;
  const loc = useLocation();
  const callsTo = `${loc.pathname}?${(() => { const p = new URLSearchParams(loc.search); p.set('tab', 'calls'); return p.toString(); })()}`;
  const t = summary
    ? {
        calls: summary.calls,
        in: summary.in,
        out: summary.out,
        internal: summary.internal as number | null,
        missed: summary.missed + (summary.abandoned || 0),
      }
    : {
        calls: sample.totals.calls,
        in: sample.totals.in,
        out: sample.totals.out,
        /* The summary's Internal tile keeps its place while the summary is on its way. */
        internal: fromLog ? null : (0 as number | null),
        missed: sample.totals.missed,
      };
  const show = (n: number) => (waiting ? 'Loading' : fmtN(n));
  return (
    <Kpis
      items={[
        { label: 'Calls', value: show(t.calls), sub: 'see each call', to: callsTo },
        { label: 'Incoming', value: show(t.in), sub: 'from outside numbers' },
        { label: 'Outgoing', value: show(t.out), sub: 'to outside numbers' },
        ...(t.internal != null ? [{ label: 'Internal', value: show(t.internal), sub: 'extension to extension' }] : []),
        {
          label: 'Missed or abandoned',
          value: show(t.missed),
          sub: 'nobody answered',
          tone: t.missed ? ('warn' as const) : ('' as const),
          /* On the tile's own dates (the page opens on Today). */
          to: withRange('/analytics/phone/history?tab=missed', loc.search, 'today'),
        },
      ]}
    />
  );
};

const VolumeServer = ({ range }: { range: ReturnType<typeof useAnalyticsRange> }) => {
  const { data, isPending, isError } = useServerReport<Summary>('calls-summary', callsSummaryReport);
  const heat = useMemo(() => {
    const rows = data?.heat || [];
    const live = rows.filter((h) => h.count > 0).map((h) => h.hour);
    if (!live.length) return null;
    const lo = Math.min(...live);
    const hi = Math.max(...live);
    const hours = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    const days = WEEK.filter((d) => rows.some((h) => h.dow === d.dow && h.count > 0));
    return {
      rows: days.map((d) => d.label),
      cols: hours.map((h) => String(h).padStart(2, '0')),
      values: days.map((d) => hours.map((h) => rows.find((x) => x.dow === d.dow && x.hour === h)?.count || 0)),
    };
  }, [data]);
  /* "Hour of day" over more than one day: the report sends one bucket per hour
     of the whole range, so they are added into the 24 hours of a day (00-23),
     as the option's name says. Today and Yesterday keep their own hours. */
  const hourOfDay = range.interval === 'hour' && !range.isShort;
  const series = useMemo(() => {
    const buckets = data?.buckets || [];
    if (hourOfDay) {
      const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, in: 0, out: 0, internal: 0 }));
      buckets.forEach((b) => {
        const m = moment(b.start);
        if (!m.isValid()) return;
        const slot = hours[m.hour()];
        slot.in += Number(b.in) || 0;
        slot.out += Number(b.out) || 0;
        slot.internal += Number(b.internal) || 0;
      });
      return hours;
    }
    return buckets.map((b) => ({
      label: moment(b.start).format(range.interval === 'hour' ? 'HH:mm' : 'D MMM'),
      in: b.in,
      out: b.out,
      internal: b.internal,
    }));
  }, [data, range.interval, hourOfDay]);
  useExportRows(
    `calls-by-${hourOfDay ? 'hour-of-day' : range.interval}`,
    [hourOfDay ? 'Hour of day' : range.interval === 'hour' ? 'Hour' : 'Day', 'Incoming', 'Outgoing', 'Internal'],
    data ? series.map((b) => [b.label, b.in, b.out, b.internal]) : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  return (
    <>
      <div className="ab-cols3">
        <Panel title="When calls happen">{heat ? <Heatmap {...heat} /> : <EmptyState title="No calls in this range" />}</Panel>
        <DirectionPanel inC={data.totals.in} outC={data.totals.out} internalC={data.totals.internal} />
      </div>
      {series.length > 1 ? (
        <Panel title={hourOfDay ? 'Calls by hour of day' : range.interval === 'hour' ? 'Calls by hour' : 'Calls by day'}>
          <StackBars
            data={series}
            keys={[
              { key: 'in', label: 'Incoming' },
              { key: 'out', label: 'Outgoing' },
              { key: 'internal', label: 'Internal' },
            ]}
          />
        </Panel>
      ) : null}
    </>
  );
};

const OutcomesServer = () => {
  const { data, isPending, isError } = useServerReport<Summary>('calls-summary', callsSummaryReport);
  const rows = [...(data?.outcomes || [])].sort((a, b) => b.count - a.count);
  const total = rows.reduce((s, r) => s + r.count, 0);
  useExportRows(
    'call-outcomes',
    ['Outcome', 'Calls', 'Share %'],
    data ? rows.map((r) => [r.status, r.count, total ? Number(((r.count / total) * 100).toFixed(1)) : 0]) : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  if (!total) return <EmptyState title="No calls in this range" />;
  return (
    <div className="ab-cols3">
      <Panel title="Outcomes" flush>
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Outcome</th>
                <th className="n">Calls</th>
                <th className="n">Share</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.status}>
                  <td>
                    <b>{r.status}</b>
                  </td>
                  <td className="n">{fmtN(r.count)}</td>
                  <td className="n">{fmtP(pct(r.count, total), 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Share">
        <HBars items={rows.map((r) => ({ label: r.status, value: r.count }))} />
      </Panel>
    </div>
  );
};

/* The "Sample" parts are counted in the browser from the latest calls. */
const OutcomesSample = () => {
  const s = useCallSample();
  const table = useMemo(() => callOutcomeSummary(ctxOf(s.rows, s.sampled)), [s.rows, s.sampled]);
  useExportTable('call-outcomes', s.isPending ? null : table);
  if (s.isPending) return <LoadingNote />;
  if (!s.rows.length) return <EmptyState title="No calls in this range" />;
  return (
    <div className="ab-cols3">
      <Panel title="Outcomes" flush right={s.sampled ? <SampleOf shown={s.shown} total={s.total} /> : undefined}>
        <ReportTableView table={table} />
      </Panel>
      <Panel title="Share">
        <HBars items={table.rows.map((r) => ({ label: String(r[0]), value: Number(r[1]) || 0 }))} />
      </Panel>
    </div>
  );
};

interface RepeatRow {
  number: string;
  name?: string;
  calls: number;
  queues?: string[];
  last_status?: string;
  last_at?: string;
}

const RepeatServer = () => {
  const { data, isPending, isError } = useServerReport<{ rows: RepeatRow[] }>('calls-repeat', callsRepeatCallersReport);
  useExportRows(
    'repeat-callers',
    ['Number', 'Name', 'Calls', 'Queues', 'Last outcome', 'Last call'],
    data ? (data.rows || []).map((r) => [fmtPhone(r.number), r.name || '', r.calls, (r.queues || []).join('; '), r.last_status || '', r.last_at || '']) : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  const rows = data.rows || [];
  return (
    <Panel
      title="Callers who rang more than once"
      flush
      right={<span className="ab-muted ab-small">A high count can mean the first call did not solve the problem</span>}
    >
      {rows.length === 0 ? (
        <EmptyState title="No repeat callers in this range" />
      ) : (
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Caller</th>
                <th className="n">Calls</th>
                <th>Queues</th>
                <th>Last outcome</th>
                <th>Last call</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.number}>
                  <td>
                    <b>{r.name || fmtPhone(r.number)}</b>
                    {r.name ? <div className="ab-small ab-muted">{fmtPhone(r.number)}</div> : null}
                  </td>
                  <td className="n">{fmtN(r.calls)}</td>
                  <td>{(r.queues || []).join(', ') || 'No queue'}</td>
                  <td>{r.last_status || 'Not recorded'}</td>
                  <td>{r.last_at ? moment(r.last_at).format('D MMM, HH:mm') : 'Not recorded'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};

const RepeatSample = () => {
  const s = useCallSample();
  const table = useMemo(() => repeatCallers(ctxOf(s.rows, s.sampled)), [s.rows, s.sampled]);
  useExportTable('repeat-callers', s.isPending ? null : table);
  if (s.isPending) return <LoadingNote />;
  return (
    <Panel title="Callers who rang more than once" flush right={s.sampled ? <SampleOf shown={s.shown} total={s.total} /> : undefined}>
      {table.rows.length === 0 ? <EmptyState title="No repeat callers in this range" /> : <ReportTableView table={table} />}
    </Panel>
  );
};

interface DidRow {
  did: string;
  label?: string;
  routes_to?: string;
  calls: number;
  answered: number;
  abandoned: number;
  /* Answered within the target wait over answered (wait measured) plus abandoned;
     null when no wait was measured on this number's calls. */
  sl_pct?: number | null;
  sl_seconds?: number;
  charge?: number;
}

const COST_HINT = <span className="ab-muted ab-small">Call cost is shown to company and location admins</span>;

const NumbersServer = ({ showCost }: { showCost: boolean }) => {
  const { data, isPending, isError } = useServerReport<{ rows: DidRow[]; sl_seconds?: number }>('calls-dids', callsDidsReport);
  const slHead = `SL % (${data?.sl_seconds ?? 20}s)`;
  useExportRows(
    'numbers',
    ['Number', 'Name', 'Routes to', 'Calls', 'Answered', 'Abandon %', slHead, ...(showCost ? ['Charge'] : [])],
    data
      ? (data.rows || []).map((r) => [
          r.did,
          r.label || '',
          r.routes_to || '',
          r.calls,
          r.answered,
          r.calls ? Number(((r.abandoned / r.calls) * 100).toFixed(1)) : 0,
          r.sl_pct ?? '',
          ...(showCost ? [(Number(r.charge) || 0).toFixed(2)] : []),
        ])
      : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  const rows = data.rows || [];
  return (
    <Panel title="Numbers" flush right={showCost ? undefined : COST_HINT}>
      {rows.length === 0 ? (
        <EmptyState title="No calls on your numbers in this range" />
      ) : (
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Name</th>
                <th>Routes to</th>
                <th className="n">Calls</th>
                <th className="n">Answered</th>
                <th className="n">Abandon %</th>
                <th className="n" title="Answered within the target wait, over answered calls whose wait was measured plus abandoned calls">
                  {slHead}
                </th>
                {showCost ? <th className="n">Charge</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.did}>
                  <td>
                    <b>{r.did}</b>
                  </td>
                  <td>{r.label || 'Not named'}</td>
                  <td>{r.routes_to || 'Not recorded'}</td>
                  <td className="n">{fmtN(r.calls)}</td>
                  <td className="n">{fmtN(r.answered)}</td>
                  <td className="n">{fmtP(pct(r.abandoned, r.calls), 1)}</td>
                  <td className="n">{r.sl_pct == null ? <span className="ab-muted">Not measured</span> : fmtP(r.sl_pct, 1)}</td>
                  {showCost ? <td className="n">{(Number(r.charge) || 0).toFixed(2)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};

const NumbersSample = ({ showCost }: { showCost: boolean }) => {
  const s = useCallSample();
  const { table, charges } = useMemo(() => {
    const ctx = ctxOf(s.rows, s.sampled);
    const map: Record<string, string> = {};
    costSummary(ctx).rows.forEach((r) => (map[String(r[0])] = String(r[2])));
    return { table: dnisPerformance(ctx), charges: map };
  }, [s.rows, s.sampled]);
  useExportRows(
    'numbers',
    [...table.head, ...(showCost ? ['Charge'] : [])],
    s.isPending ? null : table.rows.map((r) => [...r, ...(showCost ? [charges[String(r[0])] ?? '0.00'] : [])]),
  );
  if (s.isPending) return <LoadingNote />;
  return (
    <Panel
      title="Numbers"
      flush
      right={s.sampled ? <SampleOf shown={s.shown} total={s.total} /> : showCost ? undefined : COST_HINT}
    >
      {table.rows.length === 0 ? (
        <EmptyState title="No calls on your numbers in this range" />
      ) : (
        <ReportTableView table={table} extraCol={showCost ? { head: 'Charge', values: charges } : undefined} />
      )}
    </Panel>
  );
};

/* Direction totals from the call log's own aggregate: exact for the range. */
const DirectionFromLog = () => {
  const s = useCallSample();
  return <DirectionPanel inC={s.totals.in} outC={s.totals.out} />;
};

const PhoneCallsPage = () => {
  const range = useAnalyticsRange();
  const caps = useAnalyticsCapabilities();
  const { reach } = useAnalyticsAccess();
  const [tab, setTab] = useTab(TABS, 'volume');
  const showCost = reach === 'company' || reach === 'location';
  const summary = useServerReport<Summary>('calls-summary', callsSummaryReport);
  const tabBar = <TabBar tabs={TAB_LIST} value={tab} onChange={setTab} />;

  /* Without the server report the volume tab is the existing call-volume
     screen. It draws its own title bar (the tabs go under it) and always
     shows the latest week. Laid out as the prototype in analytics.css
     (.ab-calls-legacy): title, range, tiles, tabs, then the grid beside
     the direction panel. */
  if (tab === 'volume' && caps.ready && !caps.has('calls-summary')) {
    return (
      <div className="ab-page ab-calls-legacy">
        <ReportTabsSlot.Provider value={tabBar}>
          <CallVolume />
        </ReportTabsSlot.Provider>
        <FilterBar interval={false} note="The hour-by-day grid always shows the latest week" />
        <CallsKpis />
        <DirectionFromLog />
      </div>
    );
  }

  return (
    <div className="ab-page">
      <PageHead saveView title="Calls & numbers" sub="All calls, not only queue calls: direction, outcomes, repeat callers and each phone number" />
      <FilterBar interval={tab === 'volume'} />
      {!caps.ready ? (
        <LoadingNote />
      ) : (
        <>
          <CallsKpis summary={summary.data?.totals} server={summary} />
          {tabBar}
          {tab === 'volume' ? <VolumeServer range={range} /> : null}
          {tab === 'calls' ? <CallsTable tileCalls={summary.data?.totals?.calls ?? null} /> : null}
          {tab === 'outcomes' ? caps.has('calls-summary') ? <OutcomesServer /> : <OutcomesSample /> : null}
          {tab === 'repeat' ? caps.has('calls-repeat') ? <RepeatServer /> : <RepeatSample /> : null}
          {tab === 'numbers' ? (
            caps.has('calls-dids') ? <NumbersServer showCost={showCost} /> : <NumbersSample showCost={showCost} />
          ) : null}
          <p className="ab-small ab-muted">
            Every call, with its recording, is in <Link to={withRange('/analytics/phone/history', range.key === 'custom' ? `range=custom&from=${range.value.from}&to=${range.value.to}` : '', range.key)}>Call history</Link>.
          </p>
        </>
      )}
    </div>
  );
};

export default PhoneCallsPage;
