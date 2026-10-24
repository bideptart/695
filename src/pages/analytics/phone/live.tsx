import { useEffect, useMemo, useState } from 'react';
import { Ic } from '@/components/mcm/icons';
import { LIVE_CALLS_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForForwardValue,
} from '@/pages/monitoring/live-call-helpers';
import { useAnalyticsAccess } from '../access';
import { PersonLink, usePersonHref } from '../people/person-link';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, PageHead, Panel, Pill, SkelBlock, TabBar, Timer, Who } from '../kit/ui';
import { useTab } from '../kit/range';
import { LiveKpis } from './record-kpis';
import { usePhoneDepartments } from './live-sources';
import { useScopedPeople } from '../reach';
import {
  STATE_LABEL,
  STATE_ORDER,
  STATE_TONE,
  deviceOf,
  extensionOf,
  groupNamesByKey,
  groupsFrom,
  groupsOfPerson,
  isMemberOf,
  memberKeys,
  nameOf,
  personKeys,
  personNow,
  presenceFor,
  spanText,
  type Group,
  type PersonNow,
} from './presence-model';
import { useMonitorActions } from './use-monitor-actions';
import './presence.css';

const TABS = ['people', 'groups'] as const;
const PAGE = 50;

type Row = { key: string; user: any; name: string; ext: string; groups: string[]; now: PersonNow; presence: any };
type Monitor = ReturnType<typeof useMonitorActions>;

/** Everyone in scope with their state now, from the roster, the departments, presence and the call board. */
const useFloor = () => {
  const { usersOnlineStatus, liveCalls, eventLiveCallsData } = useSocketEvents();
  /* Neither waits for the other: the table draws from the people list as soon
     as it is here, and the Group column joins when the departments do. */
  const roster = useScopedPeople();
  const departments = usePhoneDepartments();
  const presence = useMemo(() => (Array.isArray(usersOnlineStatus) ? usersOnlineStatus : []), [usersOnlineStatus]);
  const calls = useMemo(
    () => (getMonitoringLiveCalls(liveCalls, eventLiveCallsData) || []).filter(isActiveMonitoringCall),
    [liveCalls, eventLiveCallsData],
  );
  const groups = useMemo(() => groupsFrom(departments.data || []), [departments.data]);
  const toRow = useMemo(() => {
    const byKey = groupNamesByKey(groups);
    return (user: any, fallbackKey: string): Row => {
      const ext = extensionOf(user) || String(user?.value ?? '').trim();
      return {
        key: personKeys(user)[0] || memberKeys(user)[0] || fallbackKey,
        user,
        name: nameOf(user),
        ext,
        groups: groupsOfPerson(byKey, user),
        now: personNow(ext, presence, calls),
        presence: presenceFor(presence, ext),
      };
    };
  }, [groups, presence, calls]);
  const rows = useMemo(() => {
    const list = (roster.data?.rows || []).map((u, i) => toRow(u, `person-${i}`));
    const rank = (r: Row) => STATE_ORDER.indexOf(r.now.key);
    return list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [roster.data, toRow]);
  return { roster, departments, groups, rows, calls, toRow };
};
type Floor = ReturnType<typeof useFloor>;

/* ---------- cells ---------------------------------------------------------- */

const StatusCell = ({ r }: { r: Row }) => {
  const holiday = String(r.presence?.status || '').toLowerCase() === 'holiday';
  return (
    <Pill tone={STATE_TONE[r.now.key]} dot>
      {holiday && r.now.key === 'away' ? 'On holiday' : STATE_LABEL[r.now.key]}
    </Pill>
  );
};

const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const ForCell = ({ r, nowMs }: { r: Row; nowMs: number }) => {
  const n = r.now;
  if (n.sinceKind === 'call' && n.since)
    return (
      <span className="pr-for">
        <Timer since={n.since} />
        <small>{n.key === 'ringing' ? 'ringing' : 'on this call'}</small>
      </span>
    );
  if (n.until)
    return (
      <span className="pr-for" title="The holiday end date set on their presence">
        <span>until {day(n.until)}</span>
        <small>on holiday</small>
      </span>
    );
  if (n.sinceKind === 'signin' && n.since)
    return (
      <span
        className="pr-for"
        title="Time since their earliest open sign-in. The presence service does not record when a status itself changed."
      >
        <span className="ab-tnum">{spanText(nowMs - n.since)}</span>
        <small>since sign-in</small>
      </span>
    );
  return (
    <span
      className="ab-muted"
      title={
        n.key === 'offline'
          ? 'The presence service does not send when someone signed out.'
          : n.call
            ? 'The call board has not sent a start time for this call yet.'
            : 'Their presence did not include a sign-in time.'
      }
    >
      —
    </span>
  );
};

const CallCell = ({ r }: { r: Row }) => {
  const n = r.now;
  if (!n.call) {
    if (n.key === 'call')
      return (
        <span className="ab-muted" title="Presence says they are on a call; the call board has not listed it yet.">
          Details not received
        </span>
      );
    return <span className="ab-muted">none</span>;
  }
  const contact = String(n.call?.contact_name || '').trim();
  const icon = n.direction === 'out' ? 'arrow-out' : n.direction === 'in' ? 'arrow-in' : 'phone';
  const dirWord =
    n.direction === 'out' ? 'Outgoing' : n.direction === 'in' ? 'Incoming' : n.call?.call_type === 'conference' ? 'Conference' : 'Call';
  return (
    <span className="pr-call" title={dirWord}>
      <Ic n={icon} size={13} />
      <span className="pr-call-t">
        {contact && contact !== 'Unknown Contact' ? <b>{contact}</b> : null}
        <span className="pr-mono">{n.party || (n.call?.call_type === 'conference' ? 'Conference' : 'Number not sent')}</span>
      </span>
    </span>
  );
};

const DeviceCell = ({ r }: { r: Row }) => {
  if (!r.now.online) return <span className="ab-muted">Not signed in</span>;
  const d = deviceOf(r.presence);
  if (!d.text)
    return (
      <span className="ab-muted" title="Their sign-in did not say which device it is.">
        —
      </span>
    );
  return <span title={d.detail || undefined}>{d.text}</span>;
};

const ActionsCell = ({ r, monitor }: { r: Row; monitor: Monitor }) => {
  const call = r.now.call;
  if (!call) return null;
  const why = monitor.blocked(call);
  if (why) return <span className="ab-muted ab-small pr-why">{why}</span>;
  const p = monitor.plan;
  if (!p.listen && !p.whisper && !p.barge && !p.intercept && !p.hangup) return null;
  return (
    <span className="pr-acts">
      {p.listen ? (
        <button type="button" className="ab-btn sm" onClick={() => monitor.start('*87', call)}>
          <Ic n="headset" size={12} />
          Listen
        </button>
      ) : null}
      {p.whisper ? (
        <button type="button" className="ab-btn sm pr-ic" title="Whisper: only they hear you" aria-label={`Whisper to ${r.name}`} onClick={() => monitor.start('*86', call)}>
          <Ic n="mic" size={13} />
        </button>
      ) : null}
      {p.barge ? (
        <button type="button" className="ab-btn sm pr-ic" title="Barge: join the call" aria-label={`Barge into ${r.name}'s call`} onClick={() => monitor.start('*88', call)}>
          <Ic n="users" size={13} />
        </button>
      ) : null}
      {p.intercept ? (
        <button type="button" className="ab-btn sm pr-ic" title="Intercept: take the call over" aria-label={`Intercept ${r.name}'s call`} onClick={() => monitor.start('*89', call)}>
          <Ic n="transfer" size={13} />
        </button>
      ) : null}
      {p.hangup ? (
        <button type="button" className="ab-btn sm pr-ic" title="Hang up the call" aria-label={`Hang up ${r.name}'s call`} onClick={() => monitor.hangup(call)}>
          <Ic n="hangup" size={13} />
        </button>
      ) : null}
    </span>
  );
};

/** A ticking clock for the "since sign-in" spans; call timers tick on their own. */
const useNow = (ms = 30_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

const PeopleTable = ({ rows, showGroup, monitor }: { rows: Row[]; showGroup: boolean; monitor: Monitor }) => {
  const nowMs = useNow();
  const personHref = usePersonHref();
  return (
    <div className="ab-tw">
      <table className="ab-table pr-table" data-testid="presence-table">
        <thead>
          <tr>
            <th>Person</th>
            {showGroup ? <th>Group</th> : null}
            <th>Status</th>
            <th>For</th>
            <th>Current call</th>
            <th>Device</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-person={r.ext || r.key} className={r.now.call ? 'pr-oncall' : undefined}>
              <td>
                <PersonLink to={personHref({ uuid: String(r.user?.uuid || r.user?.user_uuid || ''), extension: r.ext })} label={r.name}>
                  <Who name={r.name} sub={r.ext ? `Ext ${r.ext}` : 'No extension'} />
                </PersonLink>
              </td>
              {showGroup ? (
                <td className="pr-groups">{r.groups.length ? r.groups.join(', ') : <span className="ab-muted">No group</span>}</td>
              ) : null}
              <td>
                <StatusCell r={r} />
              </td>
              <td>
                <ForCell r={r} nowMs={nowMs} />
              </td>
              <td>
                <CallCell r={r} />
              </td>
              <td className="pr-device">
                <DeviceCell r={r} />
              </td>
              <td className="pr-act-td">
                <ActionsCell r={r} monitor={monitor} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const EXPORT_COLUMNS = ['Person', 'Extension', 'Groups', 'Status', 'Call started', 'Current call', 'Device'];
const exportCells = (rows: Row[]) =>
  rows.map((r) => [
    r.name,
    r.ext,
    r.groups.join(', '),
    STATE_LABEL[r.now.key],
    r.now.sinceKind === 'call' && r.now.since ? new Date(r.now.since).toISOString() : '',
    r.now.party || '',
    r.now.online ? deviceOf(r.presence).text || '' : '',
  ]);

/* ---------- People --------------------------------------------------------- */

const PeopleView = ({ floor, monitor }: { floor: Floor; monitor: Monitor }) => {
  const [group, setGroup] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const { rows, groups, roster } = floor;

  const chips = useMemo(() => groups.filter((g) => rows.some((r) => isMemberOf(g, r.user))), [groups, rows]);
  const chosen = chips.find((g) => g.id === group) || null;
  const needle = q.trim().toLowerCase();
  const list = useMemo(
    () =>
      rows.filter(
        (r) => (!chosen || isMemberOf(chosen, r.user)) && (!needle || r.name.toLowerCase().includes(needle) || r.ext.includes(needle)),
      ),
    [rows, chosen, needle],
  );
  useEffect(() => setPage(0), [group, needle]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = list.slice(at * PAGE, at * PAGE + PAGE);
  useExportRows('calls-and-presence', EXPORT_COLUMNS, roster.data ? exportCells(list) : null);
  const capped = roster.data && roster.data.total > roster.data.rows.length;

  return (
    <>
      {chips.length ? (
        <div className="ab-chips" role="group" aria-label="Show group">
          <button type="button" className="ab-chip" aria-pressed={!chosen} onClick={() => setGroup('all')}>
            Everyone
          </button>
          {chips.map((g) => (
            <button key={g.id} type="button" className="ab-chip" aria-pressed={chosen?.id === g.id} onClick={() => setGroup(g.id)}>
              {g.name}
            </button>
          ))}
        </div>
      ) : null}
      <Panel
        title="People"
        flush
        right={
          <label className="pr-search">
            <Ic n="search" size={13} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name or extension"
              aria-label="Find a person by name or extension"
            />
          </label>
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
            {needle
              ? `No one in ${chosen ? chosen.name : 'your scope'} matches “${q.trim()}”.`
              : `Nobody in ${chosen?.name || 'this group'} is on your list.`}
          </EmptyState>
        ) : (
          <>
            <PeopleTable rows={shown} showGroup={groups.length > 0} monitor={monitor} />
            <div className="pr-foot">
              <span className="ab-small ab-muted">
                {list.length > PAGE
                  ? `${at * PAGE + 1}–${at * PAGE + shown.length} of ${list.length} people`
                  : `${list.length} ${list.length === 1 ? 'person' : 'people'}`}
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
    </>
  );
};

/* ---------- Groups --------------------------------------------------------- */

/** Calls routed to the group itself (a department number), as the old Groups screen counted them. */
const groupCalls = (calls: any[], g: Group) =>
  calls.filter((c) => {
    const routed =
      String(c?.forward_type || '').toUpperCase() === 'DEPARTMENT' ||
      String(c?.call_type || '').toUpperCase() === 'DEPARTMENT' ||
      Boolean(c?.department_uuid || c?.department_id);
    return routed && isMonitoringCallForForwardValue(c, g.id);
  });

const GroupsView = ({ floor, monitor }: { floor: Floor; monitor: Monitor }) => {
  const { departments, rows, calls, toRow, roster } = floor;
  const everyone = roster.reach.all;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const membersOf = (g: Group): Row[] => {
    const seen = new Set<string>();
    const out: Row[] = [];
    g.members.forEach((m, i) => {
      const keys = memberKeys(m);
      /* The roster row when the person is on it (full name, presence by
         extension); else the member as the department lists them. */
      const known = rows.find((r) => personKeys(r.user).some((k) => keys.includes(k)));
      /* Below the whole company, only people inside the viewer's reach are shown. */
      if (!known && !everyone) return;
      const row = known || toRow(m, `${g.id}-m${i}`);
      if (seen.has(row.key)) return;
      seen.add(row.key);
      out.push(row);
    });
    const rank = (r: Row) => STATE_ORDER.indexOf(r.now.key);
    return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  };

  /* A group none of whose members the viewer can see is not listed to them. */
  const groups = everyone ? floor.groups : floor.groups.filter((g) => membersOf(g).length > 0);
  /* People in no group are listed last under "No group", so the tab holds everyone the People tab does. */
  const rankOf = (r: Row) => STATE_ORDER.indexOf(r.now.key);
  const loose = rows.filter((r) => !r.groups?.length).sort((a, b) => rankOf(a) - rankOf(b) || a.name.localeCompare(b.name));
  const sections: { id: string; name: string; members: Row[]; group: Group | null }[] = [
    ...groups.map((g) => ({ id: g.id, name: g.name, members: membersOf(g), group: g as Group | null })),
    ...(loose.length ? [{ id: '__no-group', name: 'No group', members: loose, group: null }] : []),
  ];

  if (departments.isPending) return <SkelBlock table rows={4} label="Loading groups…" />;
  if (departments.isError) return <EmptyState title="Could not load the groups">Try again in a moment.</EmptyState>;
  if (!sections.length)
    return (
      <EmptyState title="No groups to show" icon="users">
        Groups are the departments set up for your company under Phone System › Departments.
      </EmptyState>
    );

  return (
    <div className="pr-groups-list">
      {sections.map((g, i) => {
        const members = g.members;
        const isOpen = open[g.id] ?? i === 0;
        const count = (k: PersonNow['key'][]) => members.filter((r) => k.includes(r.now.key)).length;
        const onCall = count(['call', 'ringing', 'hold']);
        const free = count(['available']);
        const routed = g.group ? groupCalls(calls, g.group).length : 0;
        return (
          <section key={g.id} className="ab-panel pr-group" data-testid="presence-group">
            <button type="button" className="pr-group-h" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [g.id]: !isOpen }))}>
              <span className="pr-chev" aria-hidden="true">
                <Ic n="chev" size={12} />
              </span>
              <b>{g.name}</b>
              <span className="ab-small ab-muted">
                {members.length} {members.length === 1 ? 'person' : 'people'} · {onCall} on a call · {free} available
                {routed ? ` · ${routed} ${routed === 1 ? 'call' : 'calls'} to this group now` : ''}
              </span>
            </button>
            {isOpen ? (
              members.length ? (
                <PeopleTable rows={members} showGroup={false} monitor={monitor} />
              ) : (
                <p className="ab-small ab-muted pr-note">Nobody is in this group yet.</p>
              )
            ) : null}
          </section>
        );
      })}
    </div>
  );
};

/* Who is free or busy and every call in progress, for people and for groups,
   in the prototype's table: person, group, status, for how long, the current
   call, the device, and listen when the viewer may monitor. Idle people show
   their presence, sign-in time and device instead of empty call columns. */
const PhoneLivePage = () => {
  useLiveCallsRefresh(LIVE_CALLS_REFRESH_MS);
  const [tab, setTab] = useTab(TABS, 'people');
  const { passes } = useAnalyticsAccess();
  const monitor = useMonitorActions(passes('monitoring'));
  const floor = useFloor();

  return (
    <div className="ab-page">
      <PageHead title="Calls & presence" sub="Who is free or busy, and every call in progress" live />
      <LiveKpis />
      <TabBar
        tabs={[
          { key: 'people', label: 'People' },
          { key: 'groups', label: 'Groups' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'people' ? <PeopleView floor={floor} monitor={monitor} /> : <GroupsView floor={floor} monitor={monitor} />}
    </div>
  );
};

export default PhoneLivePage;
