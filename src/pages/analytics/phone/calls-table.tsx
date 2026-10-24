import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import { bandForMos } from '@/lib/call-quality';
import { callList, localCallList } from '@/services/api';
import { callsListReport, resultOf, type CallsListBody } from '@/services/api/analytics-api';
import { convertDateFormateApis } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { useAnalyticsTargets } from '../data/targets';
import { fmtN, mmss } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { useAnalyticsRange } from '../kit/range';
import { liveRefreshFor } from '../speed';
import { EmptyState, Panel, Pill } from '../kit/ui';
import CallDetails from './call-details';
import { PersonLink, usePersonHref } from '../people/person-link';
import { NeedsBackend } from '../people/parts';
import { DIR, Who, dirTone, fromExactRow, fromListRow, partyText, useNameOfExt, type CallView } from './calls-model';

/* Analytics › Business Phone › Calls & numbers › All calls.

   The calls behind the tiles, one row each, paged on the server, and a details
   panel per call (call-details.tsx, addressable as ?call=<sipcall_id>).

   Two sources, picked by the server's capability list:
   - "calls-list" (server/analytics-kits/CONTRACT-calls-list.md): one exact
     list over the same calls the summary counts, internal included, with
     search, direction and sort done on the server. Its total is the Calls tile.
   - otherwise today's lists: the call list (POST report/call-list) for calls
     to and from outside numbers, and the internal call list merged in by time.
     Both are scoped by role on the server (tenant reports kit), so internal
     calls are listed for every role that opens this page. */

export type CallChip = 'all' | 'in' | 'out' | 'missed' | 'voicemail' | 'internal';
type SortKey = CallsListBody['sort'];
const CHIPS: { key: CallChip; label: string; filter?: string; total?: 'calls' | 'in' | 'out' | 'internal' | 'missed' | 'voicemail' }[] = [
  { key: 'all', label: 'All', total: 'calls' },
  { key: 'in', label: 'Incoming', filter: 'Inbound', total: 'in' },
  { key: 'out', label: 'Outgoing', filter: 'Outbound', total: 'out' },
  { key: 'internal', label: 'Internal', total: 'internal' },
  { key: 'missed', label: 'Missed', filter: 'Missed', total: 'missed' },
  { key: 'voicemail', label: 'Voicemail', filter: 'Voicemail', total: 'voicemail' },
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
  exact: boolean;
  rows: any[];
  total: number;
  /** Rows reachable by paging (less than total only when "All" merges two lists). */
  reachable: number;
  /** The exact list's totals for the range, with no chip or search: the tiles' figures. */
  totals: { calls: number; in: number; out: number; internal: number; missed?: number; voicemail?: number } | null;
}

/* Today's lists ---------------------------------------------------------------- */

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

const loadToday = async (a: { range: any; chip: CallChip; search: string; desc: boolean; page: number; size: number }): Promise<PageResult> => {
  const { range, chip, search, desc, page, size } = a;
  const sort = { key: 'start_stamp', desc };
  if (chip === 'internal') {
    const r = dbBody(await localCallList({ page, limit: size, sort, filter_date: range }));
    const total = Number(r.totalItems) || 0;
    return { exact: false, rows: r.rows || [], total, reachable: total, totals: null };
  }
  const filter = CHIPS.find((c) => c.key === chip)?.filter;
  const base: any = { sort, filter_date: range, ...(search ? { search } : {}), ...(filter ? { filter: [{ key: 'direction', value: filter }] } : {}) };
  if (chip === 'all' && !search) {
    const probe = dbBody(await localCallList({ page: 1, limit: 1, sort, filter_date: range }));
    const internal = Number(probe.totalItems) || 0;
    if (internal > 0) {
      const need = Math.min(page * size, MERGE_CAP);
      const [ext, loc] = await Promise.all([callList({ ...base, page: 1, limit: need }), fetchLocal(range, desc, Math.min(need, internal))]);
      const e = dbBody(ext);
      const external = Number(e.totalItems) || 0;
      const merged = [...(e.rows || []), ...loc].sort((x, y) => (desc ? stamp(y) - stamp(x) : stamp(x) - stamp(y)));
      const total = external + internal;
      return { exact: false, rows: merged.slice((page - 1) * size, page * size), total, reachable: Math.min(total, MERGE_CAP), totals: null };
    }
  }
  const r = dbBody(await callList({ ...base, page, limit: size }));
  const total = Number(r.totalItems) || 0;
  return { exact: false, rows: r.rows || [], total, reachable: total, totals: null };
};

/* The exact list ---------------------------------------------------------------- */

const loadExact = async (a: { body: Record<string, any>; chip: CallChip; search: string; sort: SortKey; page: number; size: number }): Promise<PageResult> => {
  const res: any = resultOf(
    await callsListReport({
      ...(a.body as any),
      page: a.page,
      limit: a.size,
      sort: a.sort,
      direction: a.chip,
      ...(a.search ? { search: a.search } : {}),
    }),
  );
  const total = Number(res?.total) || 0;
  const t = res?.totals;
  return {
    exact: true,
    rows: Array.isArray(res?.rows) ? res.rows : [],
    total,
    reachable: total,
    totals: t
      ? {
          calls: Number(t.calls) || 0,
          in: Number(t.in) || 0,
          out: Number(t.out) || 0,
          internal: Number(t.internal) || 0,
          /* Not in the list's totals today (CONTRACT-calls-list.md); read when a server sends them. */
          ...(t.missed !== undefined && t.missed !== null ? { missed: Number(t.missed) || 0 } : {}),
          ...(t.voicemail !== undefined && t.voicemail !== null ? { voicemail: Number(t.voicemail) || 0 } : {}),
        }
      : null,
  };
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

/* Export reads every row in the range, a page of 100 at a time (the exact
   list's largest page, CONTRACT-calls-list.md), up to this many rows. */
const EXPORT_PAGE = 100;
const EXPORT_MAX = 10000;

const loadEveryRow = async (load: (page: number, size: number) => Promise<PageResult>): Promise<{ rows: any[]; exact: boolean; total: number }> => {
  const rows: any[] = [];
  let exact = false;
  let total = 0;
  for (let page = 1; rows.length < EXPORT_MAX; page += 1) {
    const r = await load(page, EXPORT_PAGE);
    exact = r.exact;
    total = r.total;
    rows.push(...r.rows);
    if (r.rows.length < EXPORT_PAGE || rows.length >= Math.min(r.reachable, EXPORT_MAX)) break;
  }
  return { rows: rows.slice(0, EXPORT_MAX), exact, total };
};

const COLS_BASE = ['Time', 'Direction', 'From', 'To', 'Number', 'Route', 'Agent', 'Duration', 'Wait', 'Outcome', 'Quality'];

const CallsTable = ({
  tileCalls,
  userUuids,
  title = 'All calls',
  exportName = 'calls',
  defaultRange,
  chipCounts,
}: {
  tileCalls?: number | null;
  /** Counts for chips the list's own totals do not carry (Missed, Voicemail), for the same calls and dates. */
  chipCounts?: Partial<Record<CallChip, number | null | undefined>>;
  /** One person's calls only (People › a person › Calls): report/calls/list narrowed by user_uuids. */
  userUuids?: string[];
  title?: string;
  exportName?: string;
  /** The range the page shows while the address names none (People's pages open on the last 7 days). */
  defaultRange?: string;
}) => {
  const range = useAnalyticsRange(defaultRange);
  const caps = useAnalyticsCapabilities();
  const exact = caps.has('calls-list');
  const { reach } = useAnalyticsAccess();
  const { targets } = useAnalyticsTargets();
  const nameOfExt = useNameOfExt();
  const hrefFor = usePersonHref();
  const showCost = reach === 'company' || reach === 'location';

  /* The chip lives in the address (?kind=), so an export or a saved view keeps it
     and reopens on it; All is the default and is left out. */
  const [kindParams, setKindParams] = useSearchParams();
  const kindRaw = kindParams.get('kind') as CallChip | null;
  const chip: CallChip = kindRaw && CHIPS.some((c) => c.key === kindRaw) ? kindRaw : 'all';
  const setChip = useCallback(
    (next: CallChip) => {
      const p = new URLSearchParams(kindParams);
      if (next === 'all') p.delete('kind');
      else p.set('kind', next);
      setKindParams(p, { replace: true });
    },
    [kindParams, setKindParams],
  );
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortKey>('time_desc');
  const desc = sort !== 'time_asc';
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setSearch(text.trim()), 400);
    return () => window.clearTimeout(id);
  }, [text]);
  /* Talk-time order is the exact list's; today's lists sort by time only. */
  useEffect(() => {
    if (!exact && sort === 'talk_desc') setSort('time_desc');
  }, [exact, sort]);

  const dates = range.value;
  const rangeKey = `${dates?.from}|${dates?.to}`;
  useEffect(() => setPage(1), [rangeKey, chip, size, search, sort]);

  const filterDate = useMemo(() => ({ from: dates?.from, to: dates?.to, ...(dates?.timezone ? { timezone: dates.timezone } : {}) }), [dates?.from, dates?.to, dates?.timezone]);
  const people = userUuids && userUuids.length ? userUuids : null;
  const body = useMemo(() => (people ? { ...range.body, user_uuids: people } : range.body), [range.body.from, range.body.to, range.body.tz, people?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Today's lists cannot be narrowed to a person; a person's calls need the exact list. */
  const personWithoutList = Boolean(people) && caps.ready && !exact;
  const q = useQuery({
    queryKey: ['analyticsCallsTable', exact ? 'exact' : 'today', exact ? body : filterDate, chip, search, sort, page, size],
    queryFn: () =>
      exact ? loadExact({ body, chip, search, sort, page, size }) : loadToday({ range: filterDate, chip, search, desc, page, size }),
    enabled: Boolean(caps.ready && dates?.from && dates?.to) && !personWithoutList,
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
    retry: false,
    /* New calls arrive without a reload while the range holds today. */
    ...liveRefreshFor(dates?.from, dates?.to),
  });
  /* A page from the other source (the capability list arrived late) is not shown. */
  const data = q.data && q.data.exact === exact ? q.data : undefined;
  const views = useMemo<CallView[]>(
    () => (data?.rows || []).map((r) => (data?.exact ? fromExactRow(r, nameOfExt) : fromListRow(r, nameOfExt))),
    [data, nameOfExt],
  );
  const total = data?.total ?? 0;
  const last = Math.max(1, Math.ceil((data?.reachable ?? 0) / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min((page - 1) * size + views.length, total);

  /* The details panel: ?call=<sipcall_id>, so it survives a reload and can be shared. */
  const [params, setParams] = useSearchParams();
  const openId = params.get('call') || '';
  const [picked, setPicked] = useState<CallView | null>(null);
  const openCall = useCallback(
    (v: CallView) => {
      if (!v.id) return;
      setPicked(v);
      const p = new URLSearchParams(params);
      p.set('call', v.id);
      setParams(p);
    },
    [params, setParams],
  );
  const closeCall = useCallback(() => {
    const p = new URLSearchParams(params);
    p.delete('call');
    setParams(p, { replace: true });
    setPicked(null);
  }, [params, setParams]);
  const seed = openId ? (picked?.id === openId ? picked : views.find((v) => v.id === openId) || null) : null;

  const mosCell = (m: number | null) => {
    if (m === null) return <span className="ab-muted">Not measured</span>;
    const band = bandForMos(m, targets.mosGood, targets.mosPoor);
    return <Pill tone={band === 'good' ? 'good' : band === 'fair' ? 'warn' : 'crit'}>{m.toFixed(2)}</Pill>;
  };

  /* One person's calls: they took part in every one, so who answered (Agent) and the company number the
     call used (Number) are left to the details panel, which keeps the table inside the page. */
  const head = [...COLS_BASE.filter((c) => !(people && (c === 'Agent' || c === 'Number'))), ...(showCost ? ['Cost'] : [])];
  const cellsOf = useCallback(
    (v: CallView) => [
      convertDateFormateApis(v.start, 'YYYY-MM-DD HH:mm:ss'),
      DIR[v.kind].label,
      partyText(v.from),
      partyText(v.to),
      ...(people ? [] : [v.did]),
      /* The words the table shows, so a blank cell never stands for a value. */
      v.route ? `${v.route.type}: ${v.route.name}` : 'Direct',
      ...(people ? [] : [partyText(v.agent) || 'Nobody']),
      v.talk,
      typeof v.wait === 'number' ? v.wait : v.wait === null ? 'Not applicable' : 'Not measured',
      v.outcome.label,
      v.mos ?? 'Not measured',
      ...(showCost ? [v.charge === null ? '' : v.charge.toFixed(2)] : []),
    ],
    [people?.join(','), showCost], // eslint-disable-line react-hooks/exhaustive-deps
  );
  /* Export writes every call in the range with the chip and search applied, not
     only the page on screen. */
  const loadAll = useCallback(async () => {
    const all = await loadEveryRow((p, n) =>
      exact ? loadExact({ body, chip, search, sort, page: p, size: n }) : loadToday({ range: filterDate, chip, search, desc, page: p, size: n }),
    );
    return all.rows.map((r) => cellsOf(all.exact ? fromExactRow(r, nameOfExt) : fromListRow(r, nameOfExt)));
  }, [exact, body, chip, search, sort, filterDate, desc, cellsOf, nameOfExt]);
  useExportRows(exportName, head, data && !q.isError ? views.map(cellsOf) : null, {
    total: data && !q.isError ? Math.min(data.reachable, EXPORT_MAX) : undefined,
    loadAll,
  });

  /* Today's lists are two server queries apart from the tiles' report, so their
     totals can differ; the exact list counts the same calls as the tiles. */
  const mismatch = !exact && tileCalls != null && !q.isPending && chip === 'all' && !search && data && total !== tileCalls;
  const searchNote = !exact && chip === 'all' && search ? 'Search covers calls to and from outside numbers, not internal calls' : null;
  const searchOff = !exact && chip === 'internal';

  const sortTime = () => setSort((s) => (s === 'time_desc' ? 'time_asc' : 'time_desc'));
  const sortTalk = () => setSort((s) => (s === 'talk_desc' ? 'time_desc' : 'talk_desc'));

  if (personWithoutList)
    return (
      <Panel title={title} flush right={<NeedsBackend why="A person's calls are read from the exact call list (report/calls/list with user_uuids), which this server does not have yet." />}>
        <EmptyState title="This person's calls cannot be listed yet" icon="phone">
          The call list on this server cannot be narrowed to one person. Their calls are in Call history.
        </EmptyState>
      </Panel>
    );

  return (
    <Panel title={title} flush right={<span className="ab-small ab-muted">Pick a call to see its legs, route, quality and recording</span>}>
      <div className="ab-ct-tools">
        <div className="ab-chips" role="group" aria-label="Call type">
          {CHIPS.map((c) => {
            const own = data?.totals && c.total ? data.totals[c.total] : undefined;
            const given = chipCounts?.[c.key];
            const n = own !== undefined && own !== null ? own : given !== undefined && given !== null ? given : null;
            return (
              <button key={c.key} type="button" className="ab-chip" aria-pressed={chip === c.key} onClick={() => setChip(c.key)}>
                {c.label}
                {n !== null ? <span className="ab-ct-n">{fmtN(n)}</span> : null}
              </button>
            );
          })}
        </div>
        <label className="ab-ct-search" style={searchOff ? { opacity: 0.5 } : undefined}>
          <Ic n="search" size={13} />
          <input
            aria-label="Search calls by number or name"
            placeholder={searchOff ? 'Search is not available for internal calls' : exact ? 'Search number, name or extension' : 'Search number or name'}
            value={text}
            disabled={searchOff}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      </div>
      {searchNote ? <div className="ab-ct-note">{searchNote}</div> : null}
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
      ) : !data ? (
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
      ) : views.length === 0 ? (
        <EmptyState title="No calls match" icon="phone">
          {search || chip !== 'all' ? 'Try another call type or clear the search.' : 'No calls in this range. Pick a longer range.'}
        </EmptyState>
      ) : (
        <div className="ab-tw" style={q.isPlaceholderData ? { opacity: 0.6 } : undefined}>
          <table className={`ab-table ab-ct-table${people ? ' ab-ct-person' : ''}`} data-testid="calls-table" data-source={exact ? 'exact' : 'today'}>
            <thead>
              <tr>
                <th aria-sort={sort === 'time_desc' ? 'descending' : sort === 'time_asc' ? 'ascending' : 'none'}>
                  <button type="button" onClick={sortTime} title="Sort by time">
                    Time {sort === 'time_asc' ? '↑' : sort === 'time_desc' ? '↓' : ''}
                  </button>
                </th>
                {head.slice(1).map((h) =>
                  h === 'Duration' && exact ? (
                    <th key={h} className="n" aria-sort={sort === 'talk_desc' ? 'descending' : 'none'}>
                      <button type="button" onClick={sortTalk} title="Sort by talk time, longest first">
                        Duration {sort === 'talk_desc' ? '↓' : ''}
                      </button>
                    </th>
                  ) : (
                    <th key={h} className={h === 'Duration' || h === 'Wait' || h === 'Cost' ? 'n' : ''}>
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {views.map((v, i) => (
                <tr
                  key={`${v.id || i}-${i}`}
                  className={`ab-ct-row${v.id && v.id === openId ? ' on' : ''}`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('a,button')) return;
                    openCall(v);
                  }}
                >
                  <td>
                    {v.id ? (
                      <button
                        type="button"
                        className="ab-ct-open"
                        data-call={v.id}
                        onClick={() => openCall(v)}
                        aria-label={`Call details, ${convertDateFormateApis(v.start, 'D MMM HH:mm:ss')}`}
                      >
                        {convertDateFormateApis(v.start, 'D MMM, HH:mm:ss')}
                      </button>
                    ) : (
                      convertDateFormateApis(v.start, 'D MMM, HH:mm:ss')
                    )}
                  </td>
                  <td>
                    <span className="ab-ct-dir" style={{ color: dirTone(v.dir) }}>
                      <Ic n={DIR[v.dir].icon} size={13} />
                      {DIR[v.kind].label}
                    </span>
                  </td>
                  <td>
                    <Who p={v.from} />
                  </td>
                  <td>
                    <Who p={v.to} />
                  </td>
                  {people ? null : <td>{v.did || <span className="ab-muted">None</span>}</td>}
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
                  {people ? null : (
                    <td>
                      {v.agent.name || v.agent.number ? (
                        <PersonLink to={hrefFor({ extension: v.agent.number })} label={v.agent.name}>
                          <Who p={v.agent} />
                        </PersonLink>
                      ) : (
                        <span className="ab-muted">Nobody</span>
                      )}
                    </td>
                  )}
                  <td className="n">{v.talk ? mmss(v.talk) : <span className="ab-muted">No talk</span>}</td>
                  <td className="n">
                    {v.wait === null ? <span className="ab-muted">Not applicable</span> : v.wait === undefined ? <span className="ab-muted">Not measured</span> : mmss(v.wait)}
                  </td>
                  <td>
                    <Pill tone={v.outcome.tone}>{v.outcome.label}</Pill>
                  </td>
                  <td>{mosCell(v.mos)}</td>
                  {showCost ? <td className="n">{v.charge === null ? <span className="ab-muted">None</span> : v.charge.toFixed(2)}</td> : null}
                </tr>
              ))}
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
        <span data-testid="calls-range">{total ? `${fmtN(from)}–${fmtN(to)} of ${fmtN(total)}` : '0 calls'}</span>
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
      {openId ? <CallDetails id={openId} seed={seed} showCost={showCost} onClose={closeCall} /> : null}
    </Panel>
  );
};

export default CallsTable;
