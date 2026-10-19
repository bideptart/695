import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import { bandForMos } from '@/lib/call-quality';
import { normalizeCallNumber } from '@/lib/call-number';
import { callList, localCallList } from '@/services/api';
import { getUserNameByExtension } from '@/lib/extension-utility';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { callTalkSeconds, callWaitSeconds, isMissedCall, isQueueCall } from '@/hooks/use-call-stats';
import { convertDateFormateApis } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsTargets } from '../data/targets';
import { fmtN, mmss } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, Panel, Pill } from '../kit/ui';

/* Analytics › Business Phone › Calls & numbers › All calls.

   The calls behind the tiles, one row each, paged on the server. External calls
   come from the call list (POST report/call-list, scoped by role on the server);
   internal (extension to extension) calls are not in that list, they come from
   the internal call list, which has no role scoping, so they are listed for
   company-wide roles only. */

export type CallChip = 'all' | 'in' | 'out' | 'missed' | 'voicemail' | 'internal';
const CHIPS: { key: CallChip; label: string; filter?: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'in', label: 'Incoming', filter: 'Inbound' },
  { key: 'out', label: 'Outgoing', filter: 'Outbound' },
  { key: 'internal', label: 'Internal' },
  { key: 'missed', label: 'Missed', filter: 'Missed' },
  { key: 'voicemail', label: 'Voicemail', filter: 'Voicemail' },
];
const SIZES = [25, 50, 100];
/* The most rows read from each list to build one page of "All" (external and
   internal calls merged by time). Beyond it, narrow the range or pick a chip. */
const MERGE_CAP = 1000;
const LOCAL_MAX = 200;

const dbBody = (v: any) => v?.data?.data?.result || {};
const stamp = (r: any) => {
  const t = new Date(r?.start_stamp).getTime();
  return Number.isFinite(t) ? t : 0;
};

interface PageResult {
  rows: any[];
  total: number;
  /** Rows reachable by paging (less than total only when "All" merges two lists). */
  reachable: number;
  external: number | null;
  internal: number | null;
}

const fetchLocal = async (range: any, desc: boolean, want: number): Promise<any[]> => {
  const out: any[] = [];
  for (let page = 1; out.length < want; page += 1) {
    const r = dbBody(await localCallList({ page, limit: LOCAL_MAX, sort: { key: 'start_stamp', desc }, filter_date: range }));
    const rows = Array.isArray(r.rows) ? r.rows : [];
    out.push(...rows);
    if (rows.length < LOCAL_MAX) break;
  }
  return out.slice(0, want);
};

const loadPage = async (a: {
  range: any;
  chip: CallChip;
  search: string;
  desc: boolean;
  page: number;
  size: number;
  withInternal: boolean;
}): Promise<PageResult> => {
  const { range, chip, search, desc, page, size, withInternal } = a;
  const sort = { key: 'start_stamp', desc };
  if (chip === 'internal') {
    const r = dbBody(await localCallList({ page, limit: size, sort, filter_date: range }));
    const total = Number(r.totalItems) || 0;
    return { rows: r.rows || [], total, reachable: total, external: null, internal: total };
  }
  const filter = CHIPS.find((c) => c.key === chip)?.filter;
  const base: any = { sort, filter_date: range, ...(search ? { search } : {}), ...(filter ? { filter: [{ key: 'direction', value: filter }] } : {}) };
  if (chip === 'all' && withInternal && !search) {
    const probe = dbBody(await localCallList({ page: 1, limit: 1, sort, filter_date: range }));
    const internal = Number(probe.totalItems) || 0;
    if (internal > 0) {
      const need = Math.min(page * size, MERGE_CAP);
      const [ext, loc] = await Promise.all([callList({ ...base, page: 1, limit: need }), fetchLocal(range, desc, Math.min(need, internal))]);
      const e = dbBody(ext);
      const external = Number(e.totalItems) || 0;
      const merged = [...(e.rows || []), ...loc].sort((x, y) => (desc ? stamp(y) - stamp(x) : stamp(x) - stamp(y)));
      const total = external + internal;
      return { rows: merged.slice((page - 1) * size, page * size), total, reachable: Math.min(total, MERGE_CAP), external, internal };
    }
  }
  const r = dbBody(await callList({ ...base, page, limit: size }));
  const total = Number(r.totalItems) || 0;
  return { rows: r.rows || [], total, reachable: total, external: total, internal: chip === 'all' && withInternal ? 0 : null };
};

/* What a row shows ------------------------------------------------------- */

type Dir = 'in' | 'out' | 'internal' | 'missed' | 'voicemail' | 'blocked';
const isLocal = (r: any) => String(r?.direction || '').toLowerCase() === 'local';
const dirOf = (r: any): Dir => {
  const d = String(r?.direction || '').toLowerCase();
  if (d === 'blocked' || ['BLOCKED', 'SPAM'].includes(String(r?.status || '').toUpperCase())) return 'blocked';
  if (Number(r?.is_voicemail) === 1 || String(r?.forward_type || '').toUpperCase() === 'VOICEMAIL') return 'voicemail';
  if (d === 'local') return 'internal';
  if (d === 'missed') return 'missed';
  return d === 'outbound' ? 'out' : 'in';
};
const DIR: Record<Dir, { label: string; icon: 'arrow-in' | 'arrow-out' | 'miss' | 'vm' | 'merge' | 'shield' }> = {
  in: { label: 'Incoming', icon: 'arrow-in' },
  out: { label: 'Outgoing', icon: 'arrow-out' },
  internal: { label: 'Internal', icon: 'merge' },
  missed: { label: 'Missed', icon: 'miss' },
  voicemail: { label: 'Voicemail', icon: 'vm' },
  blocked: { label: 'Blocked', icon: 'shield' },
};
const dirTone = (d: Dir) => (d === 'missed' || d === 'blocked' ? 'var(--crit)' : d === 'voicemail' ? 'var(--accent-ink)' : 'var(--ink)');

type Outcome = { label: string; tone: string };
const outcomeOf = (r: any): Outcome => {
  const d = dirOf(r);
  const talk = callTalkSeconds(r);
  if (d === 'blocked') return { label: 'Blocked', tone: 'mute' };
  if (d === 'voicemail') return { label: 'Voicemail', tone: 'info' };
  if (isQueueCall(r) && d !== 'out' && isMissedCall(r)) return { label: 'Abandoned', tone: 'warn' };
  if (d === 'missed' || (d === 'in' && talk === 0)) return { label: 'Missed', tone: 'crit' };
  if (talk === 0) return { label: 'Not answered', tone: 'warn' };
  return { label: 'Answered', tone: 'good' };
};

const ROUTE_LABEL: Record<string, string> = {
  QUEUE: 'Queue',
  IVR: 'IVR',
  DEPARTMENT: 'Ring group',
  CAMPAIGN: 'Campaign',
  CONFERENCE: 'Conference',
  MESSAGE: 'Announcement',
  AI: 'AI agent',
};
const routeOf = (r: any) => {
  const t = String(r?.forward_type || '').toUpperCase();
  if (!ROUTE_LABEL[t] || !r?.forward_name) return null;
  return { type: ROUTE_LABEL[t], name: String(r.forward_name) };
};

const num = (v: unknown) => normalizeCallNumber(v);

interface Party {
  name: string;
  number: string;
}

const useParties = () => {
  const { users = [] } = useUsersDirectory() as any;
  return (r: any): { from: Party; to: Party; agent: Party; did: string } => {
    const ext = (e: unknown) => (e ? getUserNameByExtension(users, String(e), '') : '');
    const d = dirOf(r);
    const extension = String(r?.extension || '');
    const agent = { name: ext(extension), number: extension };
    const other = num(r?.display_caller_number) || num(r?.caller_id_number);
    const contact = String(r?.contact_name || '');
    if (isLocal(r) || d === 'internal') {
      const f = num(r?.caller_id_number) || extension;
      const t = num(r?.destination_number) || num(r?.display_caller_number);
      return { from: { name: ext(f), number: f }, to: { name: ext(t), number: t }, agent, did: '' };
    }
    if (d === 'out') {
      const t = num(r?.display_caller_number) || num(r?.destination_number);
      return {
        from: { name: agent.name, number: extension },
        to: { name: contact, number: t },
        agent,
        did: num(r?.via_did) && num(r?.via_did) !== extension ? num(r?.via_did) : '',
      };
    }
    const route = routeOf(r);
    const dest = num(r?.forward_value) || num(r?.destination_number);
    return {
      from: { name: contact, number: other },
      to: route ? { name: route.name, number: '' } : { name: ext(extension) || ext(dest), number: extension || dest },
      agent: Number(r?.is_missed) === 1 || d === 'missed' || (d === 'in' && callTalkSeconds(r) === 0) ? { name: '', number: '' } : agent,
      did: num(r?.via_did) || num(r?.destination_number),
    };
  };
};

const Who = ({ p }: { p: Party }) =>
  p.name || p.number ? (
    <div className="ab-ct-who">
      <span title={p.name || p.number}>{p.name || p.number}</span>
      {p.name && p.number ? <small>{p.number}</small> : null}
    </div>
  ) : (
    <span className="ab-muted">Not recorded</span>
  );

const waitCell = (r: any) => {
  const d = dirOf(r);
  if (d === 'out' || d === 'internal') return null;
  /* Only the switch's own measurement: total minus talk is not a wait (see use-call-stats). */
  if (r?.waitsec === null || r?.waitsec === undefined || r?.waitsec === '') return undefined;
  return callWaitSeconds(r);
};

/* Pager -------------------------------------------------------------------- */

const pageList = (cur: number, last: number): (number | 'gap')[] => {
  const keep = new Set([1, last, cur - 1, cur, cur + 1].filter((p) => p >= 1 && p <= last));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push('gap');
    out.push(p);
  });
  return out;
};

const COLS_BASE = ['Time', 'Direction', 'From', 'To', 'Number', 'Route', 'Agent', 'Duration', 'Wait', 'Outcome', 'Quality'];

const CallsTable = ({ tileCalls }: { tileCalls?: number | null }) => {
  const range = useAnalyticsRange();
  const { reach } = useAnalyticsAccess();
  const { targets } = useAnalyticsTargets();
  const parties = useParties();
  const showCost = reach === 'company' || reach === 'location';
  const withInternal = reach === 'company';

  const [chip, setChip] = useState<CallChip>('all');
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(1);
  const [desc, setDesc] = useState(true);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setSearch(text.trim()), 400);
    return () => window.clearTimeout(id);
  }, [text]);

  const dates = range.value;
  const rangeKey = `${dates?.from}|${dates?.to}`;
  useEffect(() => setPage(1), [rangeKey, chip, size, search, desc]);

  const filterDate = useMemo(() => ({ from: dates?.from, to: dates?.to, ...(dates?.timezone ? { timezone: dates.timezone } : {}) }), [dates?.from, dates?.to, dates?.timezone]);
  const q = useQuery({
    queryKey: ['analyticsCallsTable', filterDate, chip, search, desc, page, size, withInternal],
    queryFn: () => loadPage({ range: filterDate, chip, search, desc, page, size, withInternal }),
    enabled: Boolean(dates?.from && dates?.to),
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
    retry: false,
  });
  const data = q.data;
  const rows = data?.rows || [];
  const total = data?.total ?? 0;
  const last = Math.max(1, Math.ceil((data?.reachable ?? 0) / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min((page - 1) * size + rows.length, total);

  const mosCell = (r: any) => {
    const m = Number(r?.mos);
    if (r?.mos === null || r?.mos === undefined || !Number.isFinite(m) || m <= 0) return <span className="ab-muted">Not measured</span>;
    const band = bandForMos(m, targets.mosGood, targets.mosPoor);
    return <Pill tone={band === 'good' ? 'good' : band === 'fair' ? 'warn' : 'crit'}>{m.toFixed(2)}</Pill>;
  };

  const head = [...COLS_BASE, ...(showCost ? ['Cost'] : [])];
  useExportRows(
    'calls',
    head,
    data && !q.isError
      ? rows.map((r) => {
          const p = parties(r);
          const route = routeOf(r);
          const w = waitCell(r);
          const m = Number(r?.mos);
          return [
            convertDateFormateApis(r?.start_stamp, 'YYYY-MM-DD HH:mm:ss'),
            DIR[dirOf(r)].label,
            [p.from.name, p.from.number].filter(Boolean).join(' '),
            [p.to.name, p.to.number].filter(Boolean).join(' '),
            p.did,
            route ? `${route.type}: ${route.name}` : '',
            [p.agent.name, p.agent.number].filter(Boolean).join(' '),
            callTalkSeconds(r),
            typeof w === 'number' ? w : '',
            outcomeOf(r).label,
            r?.mos && Number.isFinite(m) && m > 0 ? m : '',
            ...(showCost ? [(Number(r?.chargeTotal) || Number(r?.charge) || 0).toFixed(2)] : []),
          ];
        })
      : null,
  );

  const mismatch = tileCalls != null && !q.isPending && chip === 'all' && !search && data && total !== tileCalls;
  const chipsNote =
    !withInternal && chip === 'all'
      ? 'Internal calls are listed for company-wide roles'
      : chip === 'all' && search
        ? 'Search covers calls to and from outside numbers, not internal calls'
        : null;

  const right = (
    <Link className="ab-small" to="/analytics/phone/history">
      Recordings and call legs are in Call history
    </Link>
  );

  return (
    <Panel title="All calls" flush right={right}>
      <div className="ab-ct-tools">
        <div className="ab-chips" role="group" aria-label="Call type">
          {CHIPS.filter((c) => c.key !== 'internal' || withInternal).map((c) => (
            <button key={c.key} type="button" className="ab-chip" aria-pressed={chip === c.key} onClick={() => setChip(c.key)}>
              {c.label}
            </button>
          ))}
        </div>
        <label className="ab-ct-search" style={chip === 'internal' ? { opacity: 0.5 } : undefined}>
          <Ic n="search" size={13} />
          <input
            aria-label="Search calls by number or name"
            placeholder={chip === 'internal' ? 'Search is not available for internal calls' : 'Search number or name'}
            value={text}
            disabled={chip === 'internal'}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      </div>
      {chipsNote ? <div className="ab-ct-note">{chipsNote}</div> : null}
      {mismatch ? (
        <div className="ab-ct-note">
          This list holds {fmtN(total)} calls; the Calls tile counts {fmtN(tileCalls)} from the server's call report.
        </div>
      ) : null}
      {q.isError && !data ? (
        <EmptyState title="Could not load the calls">
          <button type="button" className="ab-chip" onClick={() => q.refetch()}>
            Try again
          </button>
        </EmptyState>
      ) : q.isPending ? (
        <div className="ab-tw" aria-busy="true" aria-label="Loading calls">
          <table className="ab-table ab-ct-table">
            <tbody>
              {Array.from({ length: 6 }, (_, i) => (
                <tr key={i}>
                  {head.map((h) => (
                    <td key={h}>
                      <div className="ab-ct-sk" style={{ width: h === 'From' || h === 'To' ? 120 : 60 }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="No calls match" icon="phone">
          {search || chip !== 'all' ? 'Try another call type or clear the search.' : 'No calls in this range. Pick a longer range.'}
        </EmptyState>
      ) : (
        <div className="ab-tw" style={q.isPlaceholderData ? { opacity: 0.6 } : undefined}>
          <table className="ab-table ab-ct-table" data-testid="calls-table">
            <thead>
              <tr>
                <th aria-sort={desc ? 'descending' : 'ascending'}>
                  <button type="button" onClick={() => setDesc((v) => !v)} title="Sort by time">
                    Time {desc ? '↓' : '↑'}
                  </button>
                </th>
                {head.slice(1).map((h) => (
                  <th key={h} className={h === 'Duration' || h === 'Wait' || h === 'Cost' ? 'n' : ''}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const d = dirOf(r);
                const p = parties(r);
                const route = routeOf(r);
                const o = outcomeOf(r);
                const w = waitCell(r);
                return (
                  <tr key={`${r?.sipcall_id || r?.xml_cdr_uuid || r?.id || i}-${i}`}>
                    <td>{convertDateFormateApis(r?.start_stamp, 'D MMM, HH:mm:ss')}</td>
                    <td>
                      <span className="ab-ct-dir" style={{ color: dirTone(d) }}>
                        <Ic n={DIR[d].icon} size={13} />
                        {DIR[d].label}
                      </span>
                    </td>
                    <td>
                      <Who p={p.from} />
                    </td>
                    <td>
                      <Who p={p.to} />
                    </td>
                    <td>{p.did || <span className="ab-muted">None</span>}</td>
                    <td>
                      {route ? (
                        <div className="ab-ct-who">
                          <span title={route.name}>{route.name}</span>
                          <small>{route.type}</small>
                        </div>
                      ) : (
                        <span className="ab-muted">Direct</span>
                      )}
                    </td>
                    <td>{p.agent.name || p.agent.number ? <Who p={p.agent} /> : <span className="ab-muted">Nobody</span>}</td>
                    <td className="n">{callTalkSeconds(r) ? mmss(callTalkSeconds(r)) : <span className="ab-muted">No talk</span>}</td>
                    <td className="n">
                      {w === null ? <span className="ab-muted">Not applicable</span> : w === undefined ? <span className="ab-muted">Not measured</span> : mmss(w)}
                    </td>
                    <td>
                      <Pill tone={o.tone}>{o.label}</Pill>
                    </td>
                    <td>{mosCell(r)}</td>
                    {showCost ? <td className="n">{(Number(r?.chargeTotal) || Number(r?.charge) || 0).toFixed(2)}</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && data.reachable < total ? (
        <div className="ab-ct-note">
          Internal and external calls are merged by time, so the first {fmtN(MERGE_CAP)} are reachable. Pick a call type or a shorter range to see the rest.
        </div>
      ) : null}
      <div className="ab-ct-pager">
        <span data-testid="calls-range">
          {total ? `${fmtN(from)}–${fmtN(to)} of ${fmtN(total)}` : '0 calls'}
        </span>
        <label>
          Rows per page{' '}
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <nav className="ab-ct-pages grow" aria-label="Pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage(1)} aria-label="First page">
            {'«'}
          </button>
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
            {'‹'}
          </button>
          {pageList(page, last).map((p, i) =>
            p === 'gap' ? (
              <span key={`g${i}`} className="gap">
                {'…'}
              </span>
            ) : (
              <button key={p} type="button" aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}>
                {p}
              </button>
            ),
          )}
          <button type="button" disabled={page >= last} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
            {'›'}
          </button>
          <button type="button" disabled={page >= last} onClick={() => setPage(last)} aria-label="Last page">
            {'»'}
          </button>
        </nav>
      </div>
    </Panel>
  );
};

export default CallsTable;
