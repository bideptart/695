import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
import { fetchPhone } from '@/services/api';
import { Ic } from '@/components/mcm/icons';
import { KPI_REFRESH_MS } from '@/hooks/use-live-contact-centre';

/**
 * Home widget — Missed calls today.
 *
 * A sample of the shape a Home widget takes: one query of its own, a headline
 * figure, a picture of the day, and the action the figure asks for. Here that
 * is "who did we miss, when, and call them back".
 *
 * The hour strip is drawn from the most recent 200 missed calls (the call-log
 * page limit). On a day with more than that the headline still shows the true
 * total and the strip says it is a sample, rather than quietly undercounting.
 */

const PAGE_LIMIT = 200;
const SHOW_CALLERS = 5;

type MissedRow = {
  id?: string | number;
  start_stamp?: string;
  contact_name?: string;
  contact_username?: string;
  caller_id_number?: string;
  display_caller_number?: string;
};

const callerNumber = (row: MissedRow) =>
  String(row.display_caller_number || row.caller_id_number || '').trim();

const callerLabel = (row: MissedRow) =>
  row.contact_name || row.contact_username || callerNumber(row) || 'Number withheld';

type Props = {
  from?: string;
  to?: string;
  dial: (target: string) => unknown;
  isRegistered: boolean;
};

const MissedCallsWidget = ({ from, to, dial, isRegistered }: Props) => {
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['homeMissedCallsWidget', from, to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: PAGE_LIMIT,
        filter: [{ key: 'direction', value: 'Missed' }],
        filter_date: { from, to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) => ({
      rows: (res?.data?.data?.result?.rows || []) as MissedRow[],
      total: Number(res?.data?.data?.result?.totalRecords) || 0,
    }),
    refetchInterval: KPI_REFRESH_MS * 15,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const sampled = total > rows.length;

  /* One bar per hour from midnight to now. */
  const hours = useMemo(() => {
    const lastHour = new Date().getHours();
    const counts = Array.from({ length: lastHour + 1 }, () => 0);
    rows.forEach((row) => {
      const at = row.start_stamp ? moment(row.start_stamp) : null;
      if (at?.isValid() && at.hour() <= lastHour) counts[at.hour()] += 1;
    });
    return counts;
  }, [rows]);
  const peak = Math.max(0, ...hours);
  const peakHour = peak ? hours.indexOf(peak) : -1;

  /* Latest missed call per number, newest first, with how many times they tried. */
  const callers = useMemo(() => {
    const byNumber = new Map<string, { row: MissedRow; tries: number }>();
    rows.forEach((row) => {
      const key = callerNumber(row) || `withheld-${row.id}`;
      const seen = byNumber.get(key);
      if (seen) seen.tries += 1;
      else byNumber.set(key, { row, tries: 1 });
    });
    return [...byNumber.values()].slice(0, SHOW_CALLERS);
  }, [rows]);

  return (
    <div className="panel-card missed-widget" style={{ marginTop: 16 }}>
      <div className="pc-head">
        <h3>Missed calls today</h3>
        <button type="button" className="btn sm ghost pc-right" onClick={() => navigate('/phone')}>
          <Ic n="phone" />
          Call log
        </button>
      </div>

      <div className="pc-body">
        {isLoading ? (
          <div className="empty">
            <p>Loading…</p>
          </div>
        ) : isError ? (
          <div className="empty">
            <Ic n="alert" />
            <p>Could not load missed calls.</p>
          </div>
        ) : !total ? (
          <div className="empty">
            <Ic n="check" />
            <p>No missed calls today.</p>
          </div>
        ) : (
          <div className="mw-grid">
            <div>
              <div className="mw-total">
                <span className="num">{total}</span>
                <small>
                  missed
                  {peakHour >= 0 ? ` · busiest ${String(peakHour).padStart(2, '0')}:00` : ''}
                </small>
              </div>
              <div
                className="mw-bars"
                role="img"
                aria-label={`Missed calls by hour: ${hours
                  .map((n, h) => (n ? `${h}:00 ${n}` : ''))
                  .filter(Boolean)
                  .join(', ')}`}
              >
                {hours.map((count, hour) => (
                  <span
                    key={hour}
                    className={hour === peakHour ? 'peak' : ''}
                    style={{ height: `${peak ? Math.max(6, (count / peak) * 100) : 6}%` }}
                    title={`${String(hour).padStart(2, '0')}:00 · ${count} missed`}
                  />
                ))}
              </div>
              <div className="mw-axis num">
                <span>00:00</span>
                <span>now</span>
              </div>
              {sampled ? (
                <p className="mw-note">Hours show the latest {rows.length} of {total}.</p>
              ) : null}
            </div>

            <div className="mw-list">
              {callers.map(({ row, tries }) => {
                const number = callerNumber(row);
                return (
                  <div className="mw-row" key={`${number}-${row.id}`}>
                    <span className="mw-ic">
                      <Ic n="phone" size={14} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="mw-name">
                        {callerLabel(row)}
                        {tries > 1 ? <span className="tag neg">{tries}×</span> : null}
                      </div>
                      <div className="mw-meta num">
                        {row.start_stamp ? moment(row.start_stamp).format('HH:mm') : '—'}
                        {number && callerLabel(row) !== number ? ` · ${number}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={!number || !isRegistered}
                      title={
                        !number
                          ? 'The caller withheld their number'
                          : !isRegistered
                            ? 'Your phone is not registered yet'
                            : `Call ${number}`
                      }
                      onClick={() => dial(number)}
                    >
                      Call back
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MissedCallsWidget;
