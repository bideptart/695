import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID } from '../nav';
import { useAnalyticsTargets } from '../data/targets';
import { fmtN, fmtP, fmtTalk, mmss } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, PageHead, Panel, Pill, SkelBlock, Timer, Who } from '../kit/ui';
import { STATE_LABEL, STATE_ORDER, STATE_TONE, isMemberOf, spanText, type StateKey } from '../phone/presence-model';
import { ActPill } from '../workforce/parts';
import { usePeopleFloor, useMeUuid, type PersonRow } from './data';
import { personPath } from './links';
import { NeedsBackend } from './parts';
import PersonPage from './person';
import '../phone/presence.css';
import './people.css';

/* Analytics › People (prototype Layout B v8): everyone in the viewer's scope,
   what each person is doing now and how today is going, with one report page
   per person (/analytics/people/<user>). An agent opens their own page here
   ("My reports"); a location or group admin sees only their people, as the
   server lists them. */

const PAGE = 50;

type SortKey = 'status' | 'name' | 'calls' | 'missed' | 'occ' | 'adh';
const SORT_KEYS: SortKey[] = ['status', 'name', 'calls', 'missed', 'occ', 'adh'];
/** ?sort=calls-desc -> { k: 'calls', d: -1 }; anything else is the default (status, ascending). */
const sortFromParam = (raw: string | null): { k: SortKey; d: 1 | -1 } => {
  const [k, dir] = String(raw || '').split('-');
  return SORT_KEYS.includes(k as SortKey) ? { k: k as SortKey, d: dir === 'desc' ? -1 : 1 } : { k: 'status', d: 1 };
};

/** What the person is doing now, in a line, from the call board, the duty list and presence. */
export const doingNow = (r: PersonRow): { text: string; since: number | null } => {
  const n = r.now;
  if (n.call) {
    const who = String(n.call?.contact_name || '').trim();
    const party = who && who !== 'Unknown Contact' ? who : n.party || 'a caller';
    const queue = String(n.call?.queue_name || n.call?.forward_name || '').trim();
    if (n.key === 'ringing') return { text: `Ringing: ${party}`, since: n.since };
    return { text: `${n.direction === 'out' ? 'Calling' : 'With'} ${party}${queue ? ` · ${queue}` : ''}`, since: n.since };
  }
  if (n.key === 'call') return { text: 'On a call (details not received yet)', since: null };
  const d = r.duty;
  const dutySince = Number(d?.since) > 0 ? Number(d.since) * 1000 : null;
  if (d?.duty === 'on_break') return { text: `On break${d.reason ? ` · ${d.reason}` : ''}`, since: dutySince };
  if (r.rta?.timeOff) return { text: 'On time off today', since: null };
  if (n.key === 'available') return { text: d?.duty === 'on_duty' ? 'Free for a call, on duty' : 'Free for a call', since: n.since };
  if (n.key === 'dnd') return { text: 'Do not disturb', since: n.since };
  if (n.key === 'busy' || n.key === 'away') return { text: STATE_LABEL[n.key], since: n.since };
  return { text: 'Signed out', since: null };
};

const DoingCell = ({ r, nowMs }: { r: PersonRow; nowMs: number }) => {
  const d = doingNow(r);
  return (
    <span className="pp-doing">
      <Pill tone={STATE_TONE[r.now.key]} dot>
        {STATE_LABEL[r.now.key]}
      </Pill>
      <small>
        {d.text}
        {d.since ? (
          <>
            {' · '}
            {r.now.sinceKind === 'call' || r.duty?.duty === 'on_break' ? <Timer since={d.since} /> : spanText(nowMs - d.since)}
          </>
        ) : null}
      </small>
    </span>
  );
};

type Codes = ReturnType<typeof usePeopleFloor>['codes'];

const ScheduleCell = ({ r, codes, alertMin }: { r: PersonRow; codes: Codes; alertMin: number }) => {
  const x = r.rta;
  if (!x) return null;
  if (x.judged) {
    if (x.ok)
      return (
        <Pill tone="good" dot>
          On schedule
        </Pill>
      );
    const mins = x.outSince ? (Date.now() - x.outSince) / 60000 : 0;
    return (
      <Pill tone={mins >= alertMin ? 'crit' : 'warn'} dot>
        Off · {x.outSince ? <Timer since={x.outSince} /> : null}
      </Pill>
    );
  }
  if (x.code) return <ActPill code={x.code} codes={codes} />;
  if (x.draft) return <span className="ab-muted ab-small">Draft only</span>;
  return <span className="ab-muted ab-small">Not scheduled</span>;
};

const useNow = (ms = 30_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

const PeopleList = () => {
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  const navigate = useNavigate();
  const { reach, productOn, passes, levelOf } = useAnalyticsAccess();
  const wfOn = productOn('wfm') && passes('queue');
  const { targets } = useAnalyticsTargets();
  const floor = usePeopleFloor({ wfOn });
  const { rows, roster, groups, usage, codes } = floor;
  const nowMs = useNow();

  /* The filters live in the address (q, office, status, group, sort; defaults
     left out), so Save view and an export keep them and reopen on them. */
  const [filterParams, setFilterParams] = useSearchParams();
  const setParam = (key: string, value: string, fallback: string) => {
    const p = new URLSearchParams(filterParams);
    if (!value || value === fallback) p.delete(key);
    else p.set(key, value);
    setFilterParams(p, { replace: true });
  };
  const q = filterParams.get('q') || '';
  const setQ = (v: string) => setParam('q', v, '');
  const office = filterParams.get('office') || 'all';
  const setOffice = (v: string) => setParam('office', v, 'all');
  const status = (filterParams.get('status') || 'all') as 'all' | StateKey;
  const setStatus = (v: 'all' | StateKey) => setParam('status', v, 'all');
  const group = filterParams.get('group') || 'all';
  const setGroup = (v: string) => setParam('group', v, 'all');
  const sort = useMemo(() => sortFromParam(filterParams.get('sort')), [filterParams]);
  const setSort = (next: { k: SortKey; d: 1 | -1 } | ((s: { k: SortKey; d: 1 | -1 }) => { k: SortKey; d: 1 | -1 })) => {
    const v = typeof next === 'function' ? next(sort) : next;
    setParam('sort', `${v.k}-${v.d === 1 ? 'asc' : 'desc'}`, 'status-asc');
  };
  const [page, setPage] = useState(0);

  const offices = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => r.office && map.set(r.officeId || r.office, r.office));
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);
  const chips = useMemo(() => groups.filter((g) => rows.some((r) => isMemberOf(g, r.user))), [groups, rows]);
  const chosen = chips.find((g) => g.id === group) || null;
  const needle = q.trim().toLowerCase();

  const list = useMemo(() => {
    const val: Record<SortKey, (r: PersonRow) => number | string> = {
      status: (r) => STATE_ORDER.indexOf(r.now.key),
      name: (r) => r.name.toLowerCase(),
      calls: (r) => r.usage?.calls ?? -1,
      missed: (r) => r.usage?.missed ?? -1,
      occ: (r) => r.occupancy ?? -1,
      adh: (r) => (r.adherence == null ? 999 : r.adherence),
    };
    return rows
      .filter(
        (r) =>
          (!chosen || isMemberOf(chosen, r.user)) &&
          (office === 'all' || (r.officeId || r.office) === office) &&
          (status === 'all' || r.now.key === status) &&
          (!needle || r.name.toLowerCase().includes(needle) || r.ext.includes(needle) || r.email.toLowerCase().includes(needle)),
      )
      .sort((a, b) => {
        const A = val[sort.k](a);
        const B = val[sort.k](b);
        return (A < B ? -1 : A > B ? 1 : 0) * sort.d || a.name.localeCompare(b.name);
      });
  }, [rows, chosen, office, status, needle, sort]);

  useEffect(() => setPage(0), [group, office, status, needle, sort]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = list.slice(at * PAGE, at * PAGE + PAGE);

  useExportRows(
    'people',
    ['Person', 'E-mail', 'Extension', 'Groups', 'Office', 'Status', 'Doing now', ...(wfOn ? ['Schedule now'] : []), 'Calls today', 'Talk today (s)', 'Missed today', 'AHT (s)', 'Occupancy %', ...(wfOn ? ['Adherence %'] : [])],
    roster.data
      ? list.map((r) => [
          r.name,
          r.email,
          r.ext,
          r.groups.join(', '),
          r.office,
          STATE_LABEL[r.now.key],
          doingNow(r).text,
          ...(wfOn ? [r.rta?.judged ? (r.rta.ok ? 'On schedule' : 'Off schedule') : r.rta?.code ? codes.nameOf(r.rta.code) : 'Not scheduled'] : []),
          r.usage ? r.usage.calls : '',
          r.usage ? Math.round(r.usage.talk) : '',
          r.usage ? r.usage.missed : '',
          r.aht == null ? '' : Math.round(r.aht),
          r.occupancy == null ? '' : r.occupancy.toFixed(1),
          ...(wfOn ? [r.adherence == null ? '' : r.adherence.toFixed(1)] : []),
        ])
      : null,
  );

  const onCall = rows.filter((r) => r.now.key === 'call' || r.now.key === 'hold').length;
  const online = rows.filter((r) => r.now.online).length;
  const free = rows.filter((r) => r.now.key === 'available').length;
  const out = rows.filter((r) => r.rta?.judged && !r.rta.ok).length;
  const missed = rows.reduce((s, r) => s + (r.usage?.missed || 0), 0);
  const capped = roster.data && roster.data.total > roster.data.rows.length;
  const rtaOpen = levelOf(ITEM_BY_ID['wf-rta']) !== 'none';

  /* The arrow is the order the rows are in: ↑ lowest (or A) first, ↓ highest first.
     A count opens highest first, a name or status A to Z. */
  const FIRST_DOWN: SortKey[] = ['calls', 'missed', 'occ'];
  const orderWords = (k: SortKey, d: 1 | -1) =>
    k === 'name' ? (d === 1 ? 'A to Z' : 'Z to A') : k === 'status' ? (d === 1 ? 'in status order' : 'in reverse status order') : d === 1 ? 'lowest first' : 'highest first';
  const sorter = (k: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => setSort((s) => ({ k, d: s.k === k ? (s.d === 1 ? -1 : 1) : FIRST_DOWN.includes(k) ? -1 : 1 }))}
      aria-label={`Sort by ${label}`}
      title={sort.k === k ? `Sorted ${orderWords(k, sort.d)}` : `Sort by ${label}`}
    >
      {label}
      {sort.k === k ? (sort.d === 1 ? ' ↑' : ' ↓') : ''}
    </button>
  );
  const ariaSort = (k: SortKey) => (sort.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : undefined);

  return (
    <div className="ab-page">
      <PageHead
        saveView
        title="People"
        sub="Everyone in your scope: what each person is doing now and how today is going. Open a person for their own reports: calls, performance, schedule, quality and more."
      />
      {roster.isPending ? null : (
        <Kpis
          items={[
            { label: 'People', icon: 'users', value: fmtN(rows.length), sub: capped ? `first ${fmtN(rows.length)} of ${fmtN(roster.data!.total)} in your scope` : roster.reach.text },
            { label: 'Online now', icon: 'check', value: `${fmtN(online)} of ${fmtN(rows.length)}`, sub: `${fmtN(free)} free to take a call` },
            { label: 'On a call', icon: 'phone', value: fmtN(onCall), sub: 'right now' },
            ...(wfOn
              ? [
                  {
                    label: 'Out of adherence',
                    icon: 'alert' as const,
                    value: fmtN(out),
                    sub: 'against today’s published schedule',
                    tone: out ? ('warn' as const) : ('' as const),
                    to: rtaOpen ? ITEM_BY_ID['wf-rta'].path : undefined,
                  },
                ]
              : []),
            {
              label: 'Missed today',
              icon: 'miss',
              value: usage.on ? (usage.isPending ? 'Loading' : fmtN(missed)) : 'Not counted',
              sub: usage.on ? 'calls to these people nobody answered' : 'needs the calls by person report',
              tone: missed ? 'warn' : '',
            },
          ]}
        />
      )}
      <div className="ab-fbar">
        <div className="ab-fbar-box">
          <label className="pr-search">
            <Ic n="search" size={13} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, extension or e-mail" aria-label="Find a person" />
          </label>
          {offices.length > 1 ? (
            <label className="ab-fld">
              <span>Office</span>
              <select value={office} onChange={(e) => setOffice(e.target.value)}>
                <option value="all">All offices</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="ab-fld">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as 'all' | StateKey)}>
              <option value="all">Any</option>
              {STATE_ORDER.map((s) => (
                <option key={s} value={s}>
                  {STATE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <span className="ab-fnote">
            <Ic n="check" size={12} />
            Live status, today’s figures
          </span>
        </div>
      </div>
      {chips.length > 1 ? (
        <div className="ab-chips" role="group" aria-label="Group">
          <button type="button" className="ab-chip" aria-pressed={!chosen} onClick={() => setGroup('all')}>
            Everyone · {rows.length}
          </button>
          {chips.map((g) => (
            <button key={g.id} type="button" className="ab-chip" aria-pressed={chosen?.id === g.id} onClick={() => setGroup(g.id)}>
              {g.name} · {rows.filter((r) => isMemberOf(g, r.user)).length}
            </button>
          ))}
        </div>
      ) : null}
      <Panel
        title={
          <>
            People now <span className="ab-muted ab-small">{fmtN(list.length)} shown</span>
          </>
        }
        flush
        right={
          usage.on ? (
            <span className="ab-muted ab-small">Click a person for their reports</span>
          ) : (
            <NeedsBackend why="Calls, missed calls and talk time per person come from the calls by person report (report/calls/users), which this server does not have yet." />
          )
        }
      >
        {roster.isPending ? (
          <SkelBlock table rows={6} label="Loading people…" />
        ) : roster.isError ? (
          <EmptyState title="Could not load the people list">Try again in a moment.</EmptyState>
        ) : !rows.length ? (
          <EmptyState title="Nobody to show" icon="users">
            People you look after appear here once they are added to the company.
          </EmptyState>
        ) : !list.length ? (
          <EmptyState title="Nobody matches" icon="search">
            Clear a filter to see everyone in your scope.
          </EmptyState>
        ) : (
          <>
            <div className="ab-tw">
              <table className="ab-table pp-tbl" data-testid="people-table">
                <thead>
                  <tr>
                    <th aria-sort={ariaSort('name')}>{sorter('name', 'Person')}</th>
                    <th aria-sort={ariaSort('status')}>{sorter('status', 'Status and doing now')}</th>
                    {wfOn ? <th>Schedule now</th> : null}
                    <th className="n" aria-sort={ariaSort('calls')}>
                      {sorter('calls', 'Calls today')}
                    </th>
                    <th className="n" aria-sort={ariaSort('missed')}>
                      {sorter('missed', 'Missed')}
                    </th>
                    <th className="n" title="Talk and wrap-up per connected call while on queue duty, from the agent-day summary">
                      AHT
                    </th>
                    <th className="n" aria-sort={ariaSort('occ')}>
                      {sorter('occ', 'Occupancy')}
                    </th>
                    {wfOn ? (
                      <th className="n" aria-sort={ariaSort('adh')}>
                        {sorter('adh', 'Adherence')}
                      </th>
                    ) : null}
                    <th>
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const to = personPath(r.uuid);
                    return (
                      <tr
                        key={r.uuid}
                        data-person={r.uuid}
                        className="pp-click"
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest('a,button')) return;
                          navigate(to);
                        }}
                      >
                        <td>
                          <Link to={to} className="ab-plink">
                            <Who
                              name={r.name}
                              sub={
                                <>
                                  {r.email ? (
                                    <span className="pl-email" title={r.email}>
                                      {r.email}
                                    </span>
                                  ) : null}
                                  {[r.groups.join(', '), r.office, r.ext ? `Ext ${r.ext}` : ''].filter(Boolean).join(' · ') || 'No extension'}
                                </>
                              }
                            />
                          </Link>
                        </td>
                        <td>
                          <DoingCell r={r} nowMs={nowMs} />
                        </td>
                        {wfOn ? (
                          <td>
                            <ScheduleCell r={r} codes={codes} alertMin={targets.outOfAdherenceMinutes} />
                          </td>
                        ) : null}
                        <td className="n">
                          {r.usage ? (
                            <>
                              <b>{fmtN(r.usage.calls)}</b>
                              <small>{fmtTalk(r.usage.talk)} talk</small>
                            </>
                          ) : (
                            <span className="ab-muted ab-small">{usage.on ? (usage.isError ? 'Not available' : '…') : 'Not counted'}</span>
                          )}
                        </td>
                        <td className="n">{r.usage ? r.usage.missed ? <b className="ab-dn">{fmtN(r.usage.missed)}</b> : '0' : ''}</td>
                        <td className="n">{r.aht == null ? <span className="ab-muted ab-small">{r.summary ? 'No calls' : 'Not on duty'}</span> : mmss(r.aht)}</td>
                        <td className="n">{r.occupancy == null ? <span className="ab-muted ab-small">Not on duty</span> : fmtP(r.occupancy)}</td>
                        {wfOn ? <td className="n">{r.adherence == null ? <span className="ab-muted ab-small">Not measured</span> : fmtP(r.adherence)}</td> : null}
                        <td className="pp-open">
                          <button type="button" className="ab-btn sm" onClick={() => navigate(to)} aria-label={`Open ${r.name}’s reports`}>
                            Open
                            <Ic n="chev" size={11} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pr-foot">
              <span className="ab-small ab-muted">
                {list.length > PAGE ? `${at * PAGE + 1}–${at * PAGE + shown.length} of ${list.length} people` : `${list.length} ${list.length === 1 ? 'person' : 'people'}`}
                {capped ? ` · the first ${roster.data!.rows.length} of ${roster.data!.total} in your scope` : ''}
              </span>
              {pages > 1 ? (
                <span className="pr-pager">
                  <button type="button" className="ab-btn sm" disabled={at === 0} onClick={() => setPage(at - 1)}>
                    Previous
                  </button>
                  <span className="ab-small ab-tnum">
                    Page {at + 1} of {pages}
                  </span>
                  <button type="button" className="ab-btn sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
                    Next
                  </button>
                </span>
              ) : null}
            </div>
          </>
        )}
      </Panel>
      {reach !== 'company' ? (
        <p className="pp-out">
          <Ic n="shield" size={12} />
          Only the people your role looks after are listed; anyone else’s reports do not open for your role.
        </p>
      ) : null}
      <p className="pp-foot">
        From the people list and departments, presence and the live call board, the queue duty list, today’s agent-day summary
        {wfOn ? ' and published schedules' : ''}, and calls by person for today (report/calls/users).
      </p>
    </div>
  );
};

/* /analytics/people and /analytics/people/<user>. An agent's People is their own page. */
const PeopleRoute = () => {
  const { userUuid } = useParams();
  const { isAgent } = useAnalyticsAccess();
  const me = useMeUuid();
  if (userUuid) return <PersonPage uuid={userUuid} />;
  if (isAgent) return me ? <PersonPage uuid={me} /> : <SkelBlock rows={4} label="Loading your reports…" />;
  return <PeopleList />;
};

export default PeopleRoute;
