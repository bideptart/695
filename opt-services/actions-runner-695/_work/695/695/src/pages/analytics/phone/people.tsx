import { useMemo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { isMissedCall } from '@/hooks/use-call-stats';
import { callReportAgentListQuiet, getMonitorDepartmentList } from '@/services/api';
import { callsUsersReport } from '@/services/api/analytics-api';
import { useAnalyticsAccess } from '../access';
import { useScopedPeople } from '../reach';
import { PersonLink, usePersonHref } from '../people/person-link';
import { useAnalyticsCapabilities } from '../capabilities';
import { StackBars } from '../kit/charts';
import { fmtN, fmtTalk } from '../kit/format';
import { useAnalyticsRange, useTab } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, TabBar, Who } from '../kit/ui';
import { useExportRows } from '../kit/head-actions';
import { LoadingNote, ReportFailed, SampleOf, useCallSample, useMe, useServerReport } from '../data/phone-data';
import { withRange } from './history-link';

const TABS = ['people', 'groups'] as const;
/* The agents report runs one database query per extension, so ask for a page
   of people at a time rather than the whole directory. */
const MAX_PEOPLE = 200;

interface UsageRow {
  key: string;
  uuid: string;
  extension: string;
  name: string;
  in: number;
  out: number;
  internal: number | null;
  missed: number | null;
  voicemail: number | null;
  talk: number;
  smsSent: number | null;
  smsRecv: number | null;
}

interface ServerUserRow {
  user_uuid: string;
  in: number;
  out: number;
  internal: number;
  missed: number;
  voicemail: number;
  talk_seconds: number;
  sms_sent: number | null;
  sms_received: number | null;
}

const nameOf = (u: any) => `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'Unnamed';

const parseMembers = (members: any): any[] => {
  try {
    const parsed = typeof members === 'string' ? JSON.parse(members || '[]') : members;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/* Departments the person may see: the server cuts this list by role. */
const useDepartments = (enabled: boolean) =>
  useQuery({
    queryKey: ['analyticsPhoneDepartments'],
    queryFn: () => getMonitorDepartmentList(),
    select: (res: any) => (res?.data?.data?.result || []) as any[],
    enabled,
    staleTime: 5 * 60 * 1000,
  });

const UsageTable = ({ rows, own }: { rows: UsageRow[]; own: boolean }) => {
  const personHref = usePersonHref();
  const has = (f: (r: UsageRow) => number | null) => rows.some((r) => f(r) != null);
  const showInternal = has((r) => r.internal);
  const showMissed = has((r) => r.missed);
  const showVm = has((r) => r.voicemail);
  const showSms = has((r) => r.smsSent);
  const cell = (v: number | null) => (v == null ? '' : fmtN(v));
  return (
    <div className="ab-tw">
      <table className="ab-table">
        <thead>
          <tr>
            <th>Person</th>
            <th className="n">In</th>
            <th className="n" title="Calls to outside numbers">Out</th>
            {showInternal ? (
              <th className="n" title="Calls between two extensions of your company. They are not counted as Out.">
                Internal
              </th>
            ) : null}
            {showMissed ? <th className="n">Missed</th> : null}
            <th className="n">Talk time</th>
            {showVm ? <th className="n">Voicemails</th> : null}
            {showSms ? <th className="n">SMS sent</th> : null}
            {showSms ? <th className="n">SMS received</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>
                <PersonLink to={personHref({ uuid: r.uuid, extension: r.extension })} label={r.name}>
                  <Who name={r.name} sub={r.extension ? `Ext ${r.extension}` : undefined} />
                </PersonLink>
              </td>
              <td className="n">{fmtN(r.in)}</td>
              <td className="n">{fmtN(r.out)}</td>
              {showInternal ? <td className="n">{cell(r.internal)}</td> : null}
              {showMissed ? <td className="n">{cell(r.missed)}</td> : null}
              <td className="n">{fmtTalk(r.talk)}</td>
              {showVm ? <td className="n">{cell(r.voicemail)}</td> : null}
              {showSms ? <td className="n">{cell(r.smsSent)}</td> : null}
              {showSms ? <td className="n">{cell(r.smsRecv)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {own ? null : (
        <p className="ab-small ab-muted" style={{ padding: '10px 14px', margin: 0 }}>
          Only the people your role can see are listed.
        </p>
      )}
    </div>
  );
};

const GroupsView = ({ rows, departments, everyone }: { rows: UsageRow[]; departments: any[]; everyone: boolean }) => {
  const groups = useMemo(() => {
    const byExt = new Map(rows.filter((r) => r.extension).map((r) => [r.extension, r]));
    const byUuid = new Map(rows.filter((r) => r.uuid).map((r) => [r.uuid, r]));
    return departments
      .map((d: any) => {
        const seen = new Set<string>();
        parseMembers(d?.members).forEach((m: any) => {
          const row = byUuid.get(String(m?.uuid || m?.user_uuid || '')) || byExt.get(String(m?.extension || m?.value || ''));
          if (row) seen.add(row.key);
        });
        const mine = rows.filter((r) => seen.has(r.key));
        const sum = (f: (r: UsageRow) => number | null) => mine.reduce((s, r) => s + (f(r) || 0), 0);
        return {
          label: String(d?.name || 'Unnamed group'),
          /* Below the whole company, a group counts only the members the viewer can see. */
          people: everyone ? parseMembers(d?.members).length : seen.size,
          visible: seen.size,
          in: sum((r) => r.in),
          out: sum((r) => r.out),
          missed: mine.some((r) => r.missed != null) ? sum((r) => r.missed) : null,
          talk: sum((r) => r.talk),
        };
      })
      .filter((g) => everyone || g.visible > 0)
      .sort((a, b) => b.in + b.out - (a.in + a.out));
  }, [rows, departments, everyone]);
  useExportRows(
    'group-usage',
    ['Group', 'People', 'Incoming', 'Outgoing', 'Missed', 'Talk seconds'],
    groups.map((g) => [g.label, g.people, g.in, g.out, g.missed ?? '', Math.round(g.talk)]),
  );

  if (!groups.length) return <EmptyState title="No groups to show">Groups are the departments and ring groups set up for your company.</EmptyState>;
  const showMissed = groups.some((g) => g.missed != null);
  return (
    <div className="ab-cols2">
      <Panel title="Calls by group">
        <StackBars
          grouped
          data={groups.map((g) => ({ label: g.label, in: g.in, out: g.out }))}
          keys={[
            { key: 'in', label: 'Incoming' },
            { key: 'out', label: 'Outgoing' },
          ]}
        />
      </Panel>
      <Panel title="Groups" flush>
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Group</th>
                <th className="n">People</th>
                <th className="n">In</th>
                <th className="n">Out</th>
                {showMissed ? <th className="n">Missed</th> : null}
                <th className="n">Talk time</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.label}>
                  <td>
                    <b>{g.label}</b>
                  </td>
                  <td className="n">{fmtN(g.people)}</td>
                  <td className="n">{fmtN(g.in)}</td>
                  <td className="n">{fmtN(g.out)}</td>
                  {showMissed ? <td className="n">{fmtN(g.missed)}</td> : null}
                  <td className="n">{fmtTalk(g.talk)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};

const UsageKpis = ({ rows, own }: { rows: UsageRow[]; own: boolean }) => {
  /* Links into Call history keep this page's dates (it opens on Today). */
  const { search } = useLocation();
  const historyTo = (tab: string) => withRange(`/analytics/phone/history?tab=${tab}`, search, 'today');
  const calls = rows.reduce((s, r) => s + r.in + r.out + (r.internal || 0), 0);
  const talk = rows.reduce((s, r) => s + r.talk, 0);
  const known = rows.some((r) => r.missed != null);
  const missed = rows.reduce((s, r) => s + (r.missed || 0), 0);
  const vm = rows.reduce((s, r) => s + (r.voicemail || 0), 0);
  const active = rows.filter((r) => r.in + r.out + (r.internal || 0) > 0).length;
  /* Per person means per person who made or took a call: dividing by everyone
     in reach (12, of whom 3 called) read 1.4 calls and 0m of talk. */
  const n = Math.max(1, active);
  const perWho = active ? `per active person (${fmtN(active)})` : 'nobody made or took a call';
  if (own) {
    return (
      <Kpis
        items={[
          { label: 'My calls', value: fmtN(calls), sub: `${fmtN(rows.reduce((s, r) => s + r.in, 0))} in · ${fmtN(rows.reduce((s, r) => s + r.out, 0))} out` },
          ...(known ? [{ label: 'Missed', value: fmtN(missed), tone: missed ? ('warn' as const) : ('' as const), to: historyTo('missed') }] : []),
          { label: 'Talk time', value: fmtTalk(talk) },
          ...(rows.some((r) => r.voicemail != null) ? [{ label: 'Voicemails', value: fmtN(vm), to: historyTo('voicemail') }] : []),
        ]}
      />
    );
  }
  return (
    <Kpis
      items={[
        { label: 'Active people', value: `${fmtN(active)} of ${fmtN(rows.length)}`, sub: 'made or took a call' },
        { label: 'Calls per person', value: (calls / n).toFixed(1), sub: perWho },
        ...(known ? [{ label: 'Missed calls', value: fmtN(missed), tone: missed ? ('warn' as const) : ('' as const) }] : []),
        { label: 'Talk per person', value: fmtTalk(talk / n), sub: perWho },
      ]}
    />
  );
};

/* ---- the two sources ------------------------------------------------------ */

const useServerRows = (users: any[], own: boolean, me: ReturnType<typeof useMe>) => {
  const report = useServerReport<{ rows: ServerUserRow[]; sms_counted?: boolean }>('calls-users', callsUsersReport);
  const rows = useMemo<UsageRow[]>(() => {
    const byUuid = new Map(users.map((u: any) => [u?.uuid, u]));
    const listed = (report.data?.rows || []).filter((r) => !own || !me.uuid || r.user_uuid === me.uuid);
    /* The report counts texts when it says so (sms_counted, tenant-api
       MCM_TENANT_SMS_PER_PERSON_V1) or when a row carries a number; then a
       person it has no row for sent and received none: 0, not blank. */
    const smsCounted = report.data?.sms_counted === true || listed.some((r) => r.sms_sent != null);
    /* Asked and answered: a person in reach the report has no row for made no
       calls in the range, so they are listed with zeros, as People lists them. */
    const have = new Set(listed.map((r) => String(r.user_uuid)));
    const none = smsCounted ? 0 : null;
    const quiet: ServerUserRow[] = report.data && !own
      ? users
          .filter((u: any) => u?.uuid && u?.extension && !have.has(String(u.uuid)))
          .map((u: any) => ({ user_uuid: String(u.uuid), in: 0, out: 0, internal: 0, missed: 0, voicemail: 0, talk_seconds: 0, sms_sent: none, sms_received: none }))
      : [];
    return [...listed, ...quiet]
      .map((r) => {
        const u = byUuid.get(r.user_uuid);
        return {
          key: r.user_uuid,
          uuid: r.user_uuid,
          extension: String(u?.extension || ''),
          name: u ? nameOf(u) : own ? me.name || 'Me' : 'Former colleague',
          in: Number(r.in) || 0,
          out: Number(r.out) || 0,
          internal: Number(r.internal) || 0,
          missed: Number(r.missed) || 0,
          voicemail: Number(r.voicemail) || 0,
          talk: Number(r.talk_seconds) || 0,
          /* null: the server did not count texts (they live in the SMS service); the columns then stay hidden. */
          smsSent: r.sms_sent == null ? (smsCounted ? 0 : null) : Number(r.sms_sent) || 0,
          smsRecv: r.sms_received == null ? (smsCounted ? 0 : null) : Number(r.sms_received) || 0,
        };
      })
      .sort((a, b) => b.in + b.out - (a.in + a.out));
  }, [report.data, users, own, me.uuid, me.name]);
  return { rows, isPending: report.isPending, isError: report.isError };
};

/* Per-person calls from the agents report; missed and voicemail are counted
   from the latest calls, because that report carries neither. */
const useSampleRows = (users: any[], own: boolean, me: ReturnType<typeof useMe>) => {
  const range = useAnalyticsRange();
  const sample = useCallSample();
  const people = useMemo(() => {
    const withExt = users.filter((u: any) => u?.extension);
    if (own) return withExt.filter((u: any) => String(u.extension) === me.extension);
    return withExt;
  }, [users, own, me.extension]);
  const extensions = (own ? [me.extension].filter(Boolean) : people.map((u: any) => String(u.extension))).slice(0, MAX_PEOPLE);

  const { data: stats = [], isPending, isError } = useQuery({
    queryKey: ['analyticsPhoneAgentsReport', range.value.from, range.value.to, extensions.join(',')],
    queryFn: () =>
      callReportAgentListQuiet({
        page: 1,
        limit: MAX_PEOPLE,
        timezone: range.value.timezone,
        filter_date: range.value,
        extensions,
      }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    enabled: extensions.length > 0,
    staleTime: 30 * 1000,
  });

  const rows = useMemo<UsageRow[]>(() => {
    const missed: Record<string, number> = {};
    const voicemail: Record<string, number> = {};
    sample.rows.forEach((r: any) => {
      const ext = String(r?.extension ?? '').trim();
      if (!ext) return;
      if (isMissedCall(r)) missed[ext] = (missed[ext] || 0) + 1;
      if (r?.is_voicemail) voicemail[ext] = (voicemail[ext] || 0) + 1;
    });
    const nameByExt = new Map(users.map((u: any) => [String(u?.extension || ''), nameOf(u)]));
    return stats
      .map((r: any) => {
        const ext = String(r?.extension ?? '');
        const st = r?.stats || {};
        return {
          key: String(r?.user_uuid || r?.uuid || ext),
          uuid: String(r?.user_uuid || r?.uuid || ''),
          extension: ext,
          name: nameByExt.get(ext) || `${r?.first_name || ''} ${r?.last_name || ''}`.trim() || `Extension ${ext}`,
          in: Number(st.incoming_calls) || 0,
          out: Number(st.outgoing_calls) || 0,
          internal: null,
          missed: missed[ext] || 0,
          voicemail: voicemail[ext] || 0,
          talk: st.time_on_calls_raw != null && Number.isFinite(Number(st.time_on_calls_raw)) ? Number(st.time_on_calls_raw) : (Number(st.time_on_calls_minutes) || 0) * 60,
          smsSent: null,
          smsRecv: null,
        };
      })
      .sort((a, b) => b.in + b.out - (a.in + a.out));
  }, [stats, sample.rows, users]);

  return {
    rows,
    isPending: isPending && extensions.length > 0,
    isError,
    sample,
    cappedPeople: !own && people.length > MAX_PEOPLE ? people.length : 0,
  };
};

const UsageBody = ({
  tab,
  rows,
  own,
  isPending,
  isError,
  note,
  departments,
  tabBar,
  everyone,
}: {
  everyone: boolean;
  tab: (typeof TABS)[number];
  rows: UsageRow[];
  own: boolean;
  isPending: boolean;
  isError: boolean;
  note?: ReactNode;
  departments: any[];
  /** The People / Groups tabs: under the KPI row, as in the prototype. */
  tabBar?: ReactNode;
}) => {
  useExportRows(
    own ? 'my-usage' : 'people-usage',
    ['Person', 'Extension', 'Incoming', 'Outgoing', 'Internal', 'Missed', 'Talk seconds', 'Voicemails', 'SMS sent', 'SMS received'],
    isPending || isError || tab === 'groups'
      ? null
      : rows.map((r) => [r.name, r.extension, r.in, r.out, r.internal ?? '', r.missed ?? '', Math.round(r.talk), r.voicemail ?? '', r.smsSent ?? '', r.smsRecv ?? '']),
  );
  if (isPending)
    return (
      <>
        {tabBar}
        <LoadingNote />
      </>
    );
  if (isError)
    return (
      <>
        {tabBar}
        <ReportFailed />
      </>
    );
  if (!rows.length)
    return (
      <>
        <UsageKpis rows={rows} own={own} />
        {tabBar}
        <EmptyState title={own ? 'No calls of yours in this range' : 'No people to show'}>
          {own ? 'Pick a longer range to see your usage.' : 'There is nobody with an extension in your scope yet.'}
        </EmptyState>
      </>
    );
  return (
    <>
      <UsageKpis rows={rows} own={own} />
      {tabBar}
      {tab === 'groups' ? (
        <GroupsView rows={rows} departments={departments} everyone={everyone} />
      ) : (
        <Panel title={own ? 'My usage' : 'People'} flush right={note}>
          <UsageTable rows={rows} own={own} />
        </Panel>
      )}
    </>
  );
};

type UsageProps = { tab: (typeof TABS)[number]; users: any[]; own: boolean; me: ReturnType<typeof useMe>; departments: any[]; tabBar?: ReactNode; everyone: boolean; usersPending: boolean };

const ServerUsage = (props: UsageProps) => {
  const r = useServerRows(props.users, props.own, props.me);
  return <UsageBody {...r} isPending={r.isPending || props.usersPending} tab={props.tab} own={props.own} departments={props.departments} tabBar={props.tabBar} everyone={props.everyone} />;
};

const SampleUsage = (props: UsageProps) => {
  const r = useSampleRows(props.users, props.own, props.me);
  const note = (
    <>
      {r.sample.sampled ? <SampleOf shown={r.sample.shown} total={r.sample.total} what="calls (for missed and voicemail)" /> : null}
      {r.cappedPeople ? <span className="ab-sample">First {MAX_PEOPLE} of {r.cappedPeople} people</span> : null}
    </>
  );
  return <UsageBody {...r} isPending={r.isPending || props.usersPending} tab={props.tab} own={props.own} departments={props.departments} note={note} tabBar={props.tabBar} everyone={props.everyone} />;
};

const PhonePeoplePage = () => {
  const { isAgent: roleAgent } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
  const me = useMe();
  /* The people in the viewer's reach (the user list is not cut by the server). */
  const people = useScopedPeople();
  const users = useMemo(() => (people.data?.rows || []) as any[], [people.data]);
  /* Only themselves: an agent, or anyone the server cuts to their own calls. */
  const isAgent = roleAgent || people.reach.level === 'own';
  const [tab, setTab] = useTab(TABS, 'people');
  const wantGroups = !isAgent && tab === 'groups';
  const { data: departments = [] } = useDepartments(wantGroups);
  const current = isAgent ? 'people' : tab;
  /* Prototype order: range, KPI row, then the People / Groups tabs. */
  const tabBar = isAgent ? null : (
    <TabBar
      tabs={[
        { key: 'people', label: 'People' },
        { key: 'groups', label: 'Groups' },
      ]}
      value={current}
      onChange={setTab}
    />
  );

  return (
    <div className="ab-page">
      <PageHead saveView
        title={isAgent ? 'My usage' : 'People & groups'}
        sub={
          isAgent
            ? 'Your calls and talk time'
            : 'Calls, missed calls and talk time per person and per group, including people who never take queue calls'
        }
      />
      <FilterBar interval={false} />
      {!caps.ready ? (
        <LoadingNote />
      ) : caps.has('calls-users') ? (
        <ServerUsage tab={current} users={users} own={isAgent} me={me} departments={departments} tabBar={tabBar} everyone={people.reach.all} usersPending={people.isPending} />
      ) : (
        <SampleUsage tab={current} users={users} own={isAgent} me={me} departments={departments} tabBar={tabBar} everyone={people.reach.all} usersPending={people.isPending} />
      )}
    </div>
  );
};

export default PhonePeoplePage;
