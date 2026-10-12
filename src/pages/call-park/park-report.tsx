/* Call Park report: how much parking happened and how it ended.
 *
 * Reads /api/park/report (server/services-104/park-report), which answers for
 * the signed-in person's own company from <tenant>.call_park_events. Every
 * number here is a count of real parks; nothing is estimated.
 */
import { useEffect, useState } from 'react';
import { getEnv, SESSION_NAME } from '@/lib/utils';
import { mmss } from '@/pages/phone/console/use-console-call';
import './call-park-page.css';

interface Totals {
  parked: number;
  picked_up: number;
  timed_out: number;
  abandoned: number;
  other: number;
  avg_wait_seconds: number;
  max_wait_seconds: number;
  pickup_rate: number;
}
interface Report {
  totals: Totals;
  by_day: { day: string; parked: number; picked_up: number; abandoned: number; timed_out: number; avg_wait_seconds: number }[];
  by_agent: { extension: string; parked: number; picked_up: number }[];
  by_slot: { slot: string; parked: number; avg_wait_seconds: number }[];
  recent: {
    parked_at: string | null;
    slot: string | null;
    parked_by: string | null;
    caller_number: string | null;
    wait_seconds: number;
    outcome: string;
    picked_up_by: string | null;
  }[];
}

const RANGES = [
  { days: 1, label: 'Today' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
] as const;

const OUTCOME_LABEL: Record<string, string> = {
  picked_up: 'Picked up',
  timed_out: 'Returned to parker',
  abandoned: 'Caller hung up',
  ended: 'Ended',
};

const when = (iso: string | null) => {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const ParkReport = () => {
  const [days, setDays] = useState<number>(7);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const token = localStorage.getItem(SESSION_NAME) || '';
    fetch(`${getEnv().VITE_API_BASE_URL}/api/park/report?days=${days}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok || !body?.success) {
          throw new Error(
            response.status === 404 || response.status === 502
              ? 'The park report is not switched on for this server yet.'
              : body?.message || 'The park report could not be loaded.',
          );
        }
        setData(body as Report);
      })
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [days]);

  const t = data?.totals;
  const tiles: { label: string; value: string; hint?: string; tone?: string }[] = t
    ? [
        { label: 'Calls parked', value: String(t.parked) },
        { label: 'Picked up', value: String(t.picked_up), hint: t.parked ? `${t.pickup_rate}%` : undefined, tone: 'ok' },
        { label: 'Returned to parker', value: String(t.timed_out), tone: t.timed_out ? 'warn' : undefined },
        { label: 'Caller hung up', value: String(t.abandoned), tone: t.abandoned ? 'bad' : undefined },
        { label: 'Average wait', value: mmss(t.avg_wait_seconds) },
        { label: 'Longest wait', value: mmss(t.max_wait_seconds) },
      ]
    : [];

  return (
    <section className="park-report" aria-label="Call park report">
      <div className="park-report-bar">
        <div className="park-report-range" role="tablist" aria-label="Period">
          {RANGES.map((range) => (
            <button
              key={range.days}
              type="button"
              role="tab"
              aria-selected={days === range.days}
              className={days === range.days ? 'is-on' : ''}
              onClick={() => setDays(range.days)}
            >
              {range.label}
            </button>
          ))}
        </div>
        <span className="park-report-note">Times are UTC</span>
      </div>

      {error ? <p className="park-report-error" role="alert">{error}</p> : null}
      {loading && !data ? <p className="park-report-muted">Loading…</p> : null}

      {t ? (
        <>
          <div className="park-report-tiles">
            {tiles.map((tile) => (
              <div key={tile.label} className={`park-report-tile${tile.tone ? ` is-${tile.tone}` : ''}`}>
                <span>{tile.label}</span>
                <strong className="num">{tile.value}</strong>
                {tile.hint ? <em>{tile.hint} of parked calls</em> : null}
              </div>
            ))}
          </div>

          {t.parked === 0 ? (
            <p className="park-report-muted">No calls were parked in this period.</p>
          ) : (
            <div className="park-report-grid">
              <div className="park-report-card">
                <h3>By person</h3>
                <table>
                  <thead>
                    <tr><th>Extension</th><th className="num">Parked</th><th className="num">Picked up</th></tr>
                  </thead>
                  <tbody>
                    {data!.by_agent.map((row) => (
                      <tr key={row.extension}>
                        <td>{row.extension}</td>
                        <td className="num">{row.parked}</td>
                        <td className="num">{row.picked_up}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="park-report-card">
                <h3>By day</h3>
                <table>
                  <thead>
                    <tr><th>Day</th><th className="num">Parked</th><th className="num">Picked up</th><th className="num">Hung up</th><th className="num">Avg wait</th></tr>
                  </thead>
                  <tbody>
                    {data!.by_day.map((row) => (
                      <tr key={row.day}>
                        <td>{row.day}</td>
                        <td className="num">{row.parked}</td>
                        <td className="num">{row.picked_up}</td>
                        <td className="num">{row.abandoned}</td>
                        <td className="num">{mmss(row.avg_wait_seconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="park-report-card is-wide">
                <h3>Recent parks</h3>
                <div className="park-report-scroll">
                  <table>
                    <thead>
                      <tr><th>When</th><th>Slot</th><th>Caller</th><th>Parked by</th><th className="num">Wait</th><th>Outcome</th><th>Picked up by</th></tr>
                    </thead>
                    <tbody>
                      {data!.recent.map((row, index) => (
                        <tr key={`${row.parked_at}-${index}`}>
                          <td>{when(row.parked_at)}</td>
                          <td className="num">{row.slot ? `*${row.slot}` : '—'}</td>
                          <td>{row.caller_number || '—'}</td>
                          <td>{row.parked_by || '—'}</td>
                          <td className="num">{mmss(row.wait_seconds)}</td>
                          <td><span className={`park-outcome is-${row.outcome}`}>{OUTCOME_LABEL[row.outcome] || row.outcome}</span></td>
                          <td>{row.picked_up_by || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
};

export default ParkReport;
