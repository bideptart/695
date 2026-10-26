import { useMemo } from 'react';
import moment from 'moment';
import { Link } from 'react-router-dom';
import { bandForMos, readQualityFigures } from '@/lib/call-quality';
import { callsQualityReport } from '@/services/api/analytics-api';
import { useAnalyticsCapabilities } from '../capabilities';
import { HBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill } from '../kit/ui';
import { LoadingNote, ReportFailed, SampleOf, useCallSample, useServerReport } from '../data/phone-data';
import { useExportRows } from '../kit/head-actions';
import { useAnalyticsTargets } from '../data/targets';

const DIR_WORDS: Record<string, string> = { in: 'Incoming', out: 'Outgoing', internal: 'Internal' };
const dirWord = (d?: string) => (d ? DIR_WORDS[d] || 'Other' : 'Not recorded');

const mos2 = (v: number | null) => (v == null ? 'Not measured' : v.toFixed(2));
const jit = (v: number | null) => (v == null ? 'Not measured' : `${Math.round(v)} ms`);

/* Good and poor MOS come from Analytics › Settings (the company's targets). */
type Mos = { good: number; poor: number };
const useMosRule = (): Mos => {
  const { targets } = useAnalyticsTargets();
  return useMemo(() => ({ good: targets.mosGood, poor: targets.mosPoor }), [targets.mosGood, targets.mosPoor]);
};

const MosPill = ({ mos, rule }: { mos: number; rule: Mos }) => {
  const band = bandForMos(mos, rule.good, rule.poor);
  return <Pill tone={band === 'good' ? 'good' : band === 'fair' ? 'warn' : 'crit'}>{mos.toFixed(2)}</Pill>;
};

const bandsOf = (rule: Mos) => [
  { band: 'good', label: `Good (${rule.good.toFixed(1)} or more)` },
  { band: 'fair', label: `Fair (${rule.poor.toFixed(1)} to ${rule.good.toFixed(1)})` },
  { band: 'poor', label: `Poor (below ${rule.poor.toFixed(1)})` },
];

const Note = () => (
  <p className="ab-small ab-muted" style={{ margin: 0 }}>
    MOS is a 1 to 4.5 score worked out from network loss, delay and jitter on each call. The switch has measured it since 9 September 2026;
    calls before that, and calls with no media, are not counted.
  </p>
);

interface ServerQuality {
  avg_mos: number | null;
  measured: number;
  poor: number;
  dropped: number;
  bands: { band: string; count: number }[];
  by_office: { office: string; calls: number; avg_mos: number | null; poor: number; jitter_ms: number | null }[];
  /* The call log records no device, so the server splits by direction instead. */
  by_direction: { direction: string; label: string; calls: number; avg_mos: number | null; poor: number; jitter_ms: number | null }[];
  worst: {
    sipcall_id: string;
    user: string;
    extension?: string;
    /** in | out | internal | other */
    direction?: string;
    mos: number;
    jitter_ms: number | null;
    has_recording: boolean;
    /** UTC ISO */
    start_stamp?: string | null;
  }[];
  /** The thresholds the server counted bands and poor calls with. */
  thresholds?: { good_above: number; poor_below: number };
}

const ServerQualityView = () => {
  const { data, isPending, isError } = useServerReport<ServerQuality>('calls-quality', callsQualityReport);
  const rule = useMosRule();
  /* The Call-ID stays in the export only: on screen a call is its time, person and direction. */
  useExportRows(
    'worst-calls',
    ['When', 'Person', 'Direction', 'MOS', 'Jitter ms', 'Recorded', 'Call ID'],
    data
      ? (data.worst || []).map((w) => [
          w.start_stamp ? moment(w.start_stamp).format('YYYY-MM-DD HH:mm') : '',
          w.user || '',
          dirWord(w.direction),
          w.mos,
          w.jitter_ms ?? '',
          w.has_recording ? 'yes' : 'no',
          w.sipcall_id,
        ])
      : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  /* The server counts bands and poor calls with its own thresholds and says
     which; the labels follow what it counted. */
  const counted: Mos = data.thresholds
    ? { good: Number(data.thresholds.good_above) || rule.good, poor: Number(data.thresholds.poor_below) || rule.poor }
    : rule;
  const BANDS = bandsOf(counted);
  const kpis = (
    <Kpis
      items={[
        { label: 'Average MOS', value: mos2(data.avg_mos), sub: `${counted.good.toFixed(1)} or more is good`, tone: data.avg_mos != null && !(data.avg_mos >= counted.good) ? 'warn' : '' },
        { label: 'Poor calls', value: fmtP(pct(data.poor, data.measured), 1), sub: `MOS below ${counted.poor.toFixed(1)}` },
        { label: 'Dropped calls', value: fmtN(data.dropped), sub: 'ended by the network' },
        { label: 'Calls measured', value: fmtN(data.measured) },
      ]}
    />
  );
  if (!data.measured)
    return (
      <>
        {kpis}
        <EmptyState title="No measured calls in this range">Quality is measured on answered calls with media.</EmptyState>
      </>
    );
  return (
    <>
      {kpis}
      <div className="ab-cols2">
        <Panel title="Calls by quality">
          <HBars items={(data.bands || []).map((b) => ({ label: BANDS.find((x) => x.band === b.band)?.label ?? b.band, value: b.count }))} />
        </Panel>
        <Panel title="By direction" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Direction</th>
                  <th className="n">Calls</th>
                  <th className="n">Avg MOS</th>
                  <th className="n">Poor</th>
                  <th className="n">Jitter</th>
                </tr>
              </thead>
              <tbody>
                {(data.by_direction || []).map((e) => (
                  <tr key={e.direction}>
                    <td>
                      <b>{e.label}</b>
                    </td>
                    <td className="n">{fmtN(e.calls)}</td>
                    <td className="n">{mos2(e.avg_mos)}</td>
                    <td className="n">{fmtN(e.poor)}</td>
                    <td className="n">{jit(e.jitter_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
      {(data.by_office || []).length > 1 ? (
        <Panel title="By office" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Office</th>
                  <th className="n">Calls</th>
                  <th className="n">Avg MOS</th>
                  <th className="n">Poor</th>
                  <th className="n">Jitter</th>
                </tr>
              </thead>
              <tbody>
                {data.by_office.map((o) => (
                  <tr key={o.office}>
                    <td>
                      <b>{o.office}</b>
                    </td>
                    <td className="n">{fmtN(o.calls)}</td>
                    <td className="n">{mos2(o.avg_mos)}</td>
                    <td className="n">{fmtN(o.poor)}</td>
                    <td className="n">{jit(o.jitter_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}
      <Panel title="Worst calls" flush>
        {(data.worst || []).length === 0 ? (
          <EmptyState title="No poor calls in this range" />
        ) : (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Person</th>
                  <th>Direction</th>
                  <th className="n">MOS</th>
                  <th className="n">Jitter</th>
                  <th>Recording</th>
                </tr>
              </thead>
              <tbody>
                {data.worst.map((w) => (
                  <tr key={w.sipcall_id}>
                    <td>
                      {/* Opens the call's own panel (legs, route, recording). */}
                      <Link to={`/analytics/phone/calls?tab=calls&call=${encodeURIComponent(w.sipcall_id)}`} title="Open this call">
                        {w.start_stamp ? moment(w.start_stamp).format('D MMM, HH:mm') : 'Open the call'}
                      </Link>
                    </td>
                    <td>{w.user || 'Not recorded'}</td>
                    <td>{dirWord(w.direction)}</td>
                    <td className="n">
                      <MosPill mos={w.mos} rule={rule} />
                    </td>
                    <td className="n">{jit(w.jitter_ms)}</td>
                    <td>{w.has_recording ? 'Recorded' : <span className="ab-muted">Not recorded</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
};

/* From the latest calls: every figure here is the browser's own count. */
const SampleQualityView = () => {
  const s = useCallSample();
  const rule = useMosRule();
  const q = useMemo(() => {
    const POOR = rule.poor;
    const BANDS = bandsOf(rule);
    const measured = s.rows
      .map((r) => ({ row: r, f: readQualityFigures(r) }))
      .filter((m): m is { row: any; f: ReturnType<typeof readQualityFigures> & { mos: number } } => m.f.mos != null);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const poor = measured.filter((m) => m.f.mos < POOR);
    const bands = BANDS.map((b) => ({ label: b.label, value: measured.filter((m) => bandForMos(m.f.mos, rule.good, rule.poor) === b.band).length }));
    const dirs = new Map<string, typeof measured>();
    measured.forEach((m) => {
      const d = String(m.row?.direction || '').toLowerCase();
      const label = d === 'inbound' ? 'Incoming' : d === 'outbound' ? 'Outgoing' : 'Other';
      dirs.set(label, [...(dirs.get(label) || []), m]);
    });
    return {
      count: measured.length,
      avg: avg(measured.map((m) => m.f.mos)),
      poor: poor.length,
      bands,
      byDirection: [...dirs.entries()].map(([label, list]) => ({
        label,
        calls: list.length,
        avg: avg(list.map((m) => m.f.mos)),
        poor: list.filter((m) => m.f.mos < POOR).length,
        jitter: avg(list.map((m) => m.f.jitterMs).filter((v): v is number => v != null)),
      })),
      worst: [...measured].sort((a, b) => a.f.mos - b.f.mos).slice(0, 10),
    };
  }, [s.rows, rule]);
  useExportRows(
    'worst-calls',
    ['When', 'Person', 'Direction', 'MOS', 'Jitter ms', 'Packets lost %'],
    s.isPending
      ? null
      : q.worst.map((w) => [
          w.row?.start_stamp ? moment(w.row.start_stamp).format('YYYY-MM-DD HH:mm') : '',
          String(w.row?.contact_name || '').trim() || (w.row?.extension ? `Extension ${w.row.extension}` : ''),
          String(w.row?.direction || ''),
          Number(w.f.mos.toFixed(2)),
          w.f.jitterMs == null ? '' : Math.round(w.f.jitterMs),
          w.f.packetLossPct == null ? '' : Number(w.f.packetLossPct.toFixed(1)),
        ]),
  );

  if (s.isPending) return <LoadingNote />;
  const kpis = (
    <Kpis
      items={[
        { label: 'Average MOS', value: mos2(q.avg), sub: `${rule.good.toFixed(1)} or more is good`, tone: q.avg != null && !(q.avg >= rule.good) ? 'warn' : '' },
        { label: 'Poor calls', value: fmtP(pct(q.poor, q.count), 1), sub: `MOS below ${rule.poor.toFixed(1)}` },
        { label: 'Calls measured', value: fmtN(q.count), sub: `of ${fmtN(s.shown)} read` },
      ]}
    />
  );
  if (!q.count) {
    return (
      <>
        {kpis}
        <EmptyState title="No measured calls in this range">
          {s.rows.length ? 'None of the latest calls carry a quality score.' : 'There are no calls in this range.'}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {kpis}
      {s.sampled ? (
        <p className="ab-small" style={{ margin: 0 }}>
          <SampleOf shown={s.shown} total={s.total} />
        </p>
      ) : null}
      <div className="ab-cols2">
        <Panel title="Calls by quality">
          <HBars items={q.bands} />
        </Panel>
        <Panel title="By direction" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Direction</th>
                  <th className="n">Calls</th>
                  <th className="n">Avg MOS</th>
                  <th className="n">Poor</th>
                  <th className="n">Jitter</th>
                </tr>
              </thead>
              <tbody>
                {q.byDirection.map((d) => (
                  <tr key={d.label}>
                    <td>
                      <b>{d.label}</b>
                    </td>
                    <td className="n">{fmtN(d.calls)}</td>
                    <td className="n">{mos2(d.avg)}</td>
                    <td className="n">{fmtN(d.poor)}</td>
                    <td className="n">{jit(d.jitter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
      <Panel title="Worst calls" flush>
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Person</th>
                <th>Direction</th>
                <th className="n">MOS</th>
                <th className="n">Jitter</th>
                <th className="n">Packets lost</th>
              </tr>
            </thead>
            <tbody>
              {q.worst.map((w, i) => (
                <tr key={String(w.row?.sipcall_id || w.row?.uuid || i)}>
                  <td>{w.row?.start_stamp ? moment(w.row.start_stamp).format('D MMM, HH:mm') : 'Not recorded'}</td>
                  <td>
                    {String(w.row?.contact_name || '').trim() || (w.row?.extension ? `Extension ${w.row.extension}` : 'Not recorded')}
                  </td>
                  <td>{String(w.row?.direction || 'Not recorded')}</td>
                  <td className="n">
                    <MosPill mos={w.f.mos} rule={rule} />
                  </td>
                  <td className="n">{jit(w.f.jitterMs)}</td>
                  <td className="n">{w.f.packetLossPct == null ? 'Not measured' : `${w.f.packetLossPct.toFixed(1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className="ab-small ab-muted" style={{ margin: 0 }}>
        By device, by office and dropped calls need the call quality report: the call log does not say which device carried a call or
        define a dropped one.
      </p>
    </>
  );
};

const PhoneQualityPage = () => {
  const caps = useAnalyticsCapabilities();
  return (
    <div className="ab-page">
      <PageHead saveView title="Call quality" sub="How calls sounded: average score, poor calls and the worst ones" />
      <FilterBar interval={false} />
      {!caps.ready ? <LoadingNote /> : caps.has('calls-quality') ? <ServerQualityView /> : <SampleQualityView />}
      <Note />
    </div>
  );
};

export default PhoneQualityPage;
