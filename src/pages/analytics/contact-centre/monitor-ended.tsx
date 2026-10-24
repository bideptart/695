import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import { callsListReport, resultOf } from '@/services/api/analytics-api';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { mmss } from '../kit/format';
import { EmptyState, Panel, Pill, SkelBlock } from '../kit/ui';
import CallDetails from '../phone/call-details';
import { DIR, Who, dirTone, fromExactRow, useNameOfExt, type CallView } from '../phone/calls-model';
import { PersonName } from './monitor-cells';
import { normExt, type PeopleIndex } from './monitor-model';

/*
 * Calls that just ended, from the exact call list on the server
 * (POST /api/tenant/report/calls/list, capability "calls-list"): today's
 * calls, newest first, kept to those whose last leg ended in the last 30 or
 * 60 minutes. A call is listed once its record is written, a few seconds
 * after it ends. Asked again every 30 seconds while the page is open (and
 * the tab is in front); nothing faster.
 */

const REFRESH_MS = 30_000;
const PAGE = 100;
const MAX_PAGES = 5;
/* The list is ordered by when calls started; reading back this far covers
   any call that ended within the hour unless it lasted over two hours. */
const LOOK_BACK_MS = 3 * 60 * 60 * 1000;

const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export interface EndedRow {
  raw: any;
  view: CallView;
  end: number;
}

const toMs = (v: unknown) => {
  const t = Date.parse(String(v ?? ''));
  return Number.isFinite(t) ? t : null;
};

export const useJustEnded = () => {
  const caps = useAnalyticsCapabilities();
  const has = caps.has('calls-list');
  const nameOfExt = useNameOfExt();
  const q = useQuery({
    queryKey: ['monitorJustEnded'],
    queryFn: async () => {
      const now = Date.now();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const rows: any[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const res: any = resultOf(
          await callsListReport({ from: ymd(now - LOOK_BACK_MS), to: ymd(now), tz, page, limit: PAGE, sort: 'time_desc', direction: 'all' }),
        );
        const got = Array.isArray(res?.rows) ? res.rows : [];
        rows.push(...got);
        const oldest = toMs(got[got.length - 1]?.start);
        if (got.length < PAGE || (oldest !== null && oldest < now - LOOK_BACK_MS + 60 * 60 * 1000)) break;
      }
      return { at: now, rows };
    },
    enabled: caps.ready && has,
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS - 5000,
    retry: false,
  });
  const ended = useMemo<EndedRow[]>(
    () =>
      (q.data?.rows || [])
        .map((raw: any) => ({ raw, view: fromExactRow(raw, nameOfExt), end: toMs(raw?.end) ?? 0 }))
        .filter((r: EndedRow) => r.end > 0)
        .sort((a: EndedRow, b: EndedRow) => b.end - a.end),
    [q.data, nameOfExt],
  );
  return { ready: caps.ready, has, query: q, ended };
};

export type JustEnded = ReturnType<typeof useJustEnded>;

/** A clock that moves the 30/60-minute windows along between refreshes. */
export const useMinuteClock = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

export const endedWithin = (je: JustEnded, minutes: number, now: number) =>
  je.ended.filter((r) => r.end >= now - minutes * 60_000 && r.end <= now + 60_000);

export const isMissedOutcome = (r: EndedRow) => ['missed', 'abandoned'].includes(String(r.raw?.outcome || '').toLowerCase());

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const NeedsBackend = ({ children }: { children: ReactNode }) => (
  <div className="mon-note warn" data-testid="mon-needs-backend">
    <Ic n="alert" size={14} />
    <span>
      <b className="mon-needs">Needs backend work</b> {children}
    </span>
  </div>
);

export const EndedView = ({ je, people, win, setWin, now }: { je: JustEnded; people: PeopleIndex; win: 30 | 60; setWin: (w: 30 | 60) => void; now: number }) => {
  const { reach } = useAnalyticsAccess();
  const [params, setParams] = useSearchParams();
  const openId = params.get('call') || '';
  const [picked, setPicked] = useState<CallView | null>(null);
  const open = useCallback(
    (v: CallView) => {
      if (!v.id) return;
      setPicked(v);
      const p = new URLSearchParams(params);
      p.set('call', v.id);
      setParams(p);
    },
    [params, setParams],
  );
  const close = useCallback(() => {
    const p = new URLSearchParams(params);
    p.delete('call');
    setParams(p, { replace: true });
    setPicked(null);
  }, [params, setParams]);

  if (!je.ready) return <SkelBlock table rows={5} label="Loading the calls that just ended…" />;
  if (!je.has)
    return (
      <NeedsBackend>
        Calls that just ended come from the exact call list on the server (report calls/list), which this server does not have
        yet. Once it is installed they are listed here.
      </NeedsBackend>
    );
  const list30 = endedWithin(je, 30, now);
  const list60 = endedWithin(je, 60, now);
  const list = win === 30 ? list30 : list60;
  const seed = openId ? (picked?.id === openId ? picked : list60.find((r) => r.view.id === openId)?.view || null) : null;

  return (
    <>
      <div className="ab-chips" role="group" aria-label="Ended within">
        {([30, 60] as const).map((w) => (
          <button key={w} type="button" className="ab-chip" aria-pressed={win === w} onClick={() => setWin(w)}>
            Last {w} min <span className="ab-ct-n">{(w === 30 ? list30 : list60).length}</span>
          </button>
        ))}
      </div>
      <Panel
        title="Just ended"
        flush={list.length > 0}
        right={<span className="ab-small ab-muted">From the call records: a call is listed a few seconds after it ends. Click one for its details.</span>}
      >
        {je.query.isPending ? (
          <SkelBlock table rows={5} label="Loading the calls that just ended…" />
        ) : je.query.isError && !je.query.data ? (
          <EmptyState title="Could not load the calls that just ended">
            <button type="button" className="ab-chip" onClick={() => je.query.refetch()}>
              Try again
            </button>
          </EmptyState>
        ) : list.length ? (
          <div className="ab-tw">
            <table className="ab-table mon-table" data-testid="mon-ended-table">
              <thead>
                <tr>
                  <th>Ended</th>
                  <th>Caller</th>
                  <th>Direction</th>
                  <th>Queue or route</th>
                  <th>Agent</th>
                  <th className="n">Talk</th>
                  <th className="n">Wait</th>
                  <th>Outcome</th>
                  <th>Recording</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r, i) => {
                  const v = r.view;
                  const ext = normExt(r.raw?.agent?.extension);
                  const person = ext ? people.byExt.get(ext) || null : null;
                  const ago = Math.max(0, Math.round((now - r.end) / 60_000));
                  return (
                    <tr
                      key={`${v.id || i}-${i}`}
                      className={`mon-row${v.id && v.id === openId ? ' on' : ''}`}
                      data-call={v.id}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('a,button')) return;
                        open(v);
                      }}
                    >
                      <td className="mon-nowrap">
                        <button type="button" className="ab-ct-open" onClick={() => open(v)} aria-label={`Call details, ended ${hhmm(r.end)}`}>
                          {hhmm(r.end)}
                        </button>{' '}
                        <span className="ab-small ab-muted">· {ago < 1 ? 'just now' : `${ago} min ago`}</span>
                      </td>
                      <td>
                        <Who p={v.dir === 'out' ? v.to : v.from} />
                      </td>
                      <td>
                        <span className="ab-ct-dir" style={{ color: dirTone(v.dir) }}>
                          <Ic n={DIR[v.dir].icon} size={13} />
                          {DIR[v.kind].label}
                        </span>
                      </td>
                      <td>
                        {v.route ? (
                          <div className="ab-ct-who">
                            <span title={v.route.name}>{v.route.name}</span>
                            <small>{v.route.type}</small>
                          </div>
                        ) : (
                          <span className="ab-muted">Direct</span>
                        )}
                      </td>
                      <td>
                        {v.agent.name || v.agent.number ? (
                          <PersonName person={person} name={v.agent.name} ext={ext} />
                        ) : (
                          <span className="ab-muted">Nobody</span>
                        )}
                      </td>
                      <td className="n">{v.talk ? mmss(v.talk) : <span className="ab-muted">No talk</span>}</td>
                      <td className="n">
                        {v.wait === null ? (
                          <span className="ab-muted">Not queued</span>
                        ) : v.wait === undefined ? (
                          <span className="ab-muted">Not measured</span>
                        ) : (
                          mmss(v.wait)
                        )}
                      </td>
                      <td>
                        <Pill tone={v.outcome.tone}>{v.outcome.label}</Pill>
                      </td>
                      <td>
                        {v.hasRecording ? (
                          <span className="mon-rec">
                            <i aria-hidden="true" />
                            Recorded
                          </span>
                        ) : (
                          <span className="ab-muted">No</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={`No calls ended in the last ${win} minutes`} icon="rec">
            Calls are listed here a few seconds after they end.
          </EmptyState>
        )}
      </Panel>
      {openId ? <CallDetails id={openId} seed={seed} showCost={reach === 'company' || reach === 'location'} onClose={close} /> : null}
    </>
  );
};
