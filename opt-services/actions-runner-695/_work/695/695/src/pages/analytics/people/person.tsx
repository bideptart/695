import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { passesFeatureGate } from '@/lib/feature-gate';
import { rtaRowOf, type ScheduleRowLike } from '@/lib/workforce-analytics';
import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID } from '../nav';
import { useAnalyticsRange, useTab } from '../kit/range';
import { FilterBar, PageHead, Pill, SkelBlock, TabBar, Timer } from '../kit/ui';
import { STATE_LABEL, STATE_TONE, extensionOf, groupNamesByKey, groupsFrom, groupsOfPerson, nameOf, personNow, spanText } from '../phone/presence-model';
import { usePhoneDepartments } from '../phone/live-sources';
import { useMonitorActions } from '../phone/use-monitor-actions';
import { DutyNow } from '../workforce/parts';
import { useWfClock, useWfCodes, useWfSchedules } from '../workforce/data';
import { officeOf, queueIdOf, queuesOf, roleOf, useActiveCalls, useMeUuid, usePersonInScope, useQueueList } from './data';
import { PEOPLE_PATH, type PersonTab } from './links';
import { clockOf } from './parts';
import { CallsTab, PerformanceTab, QueuesTab, TodayTab } from './person-tabs';
import { CaptainTab, MeetingsTab, MessagesTab, QualityTab, WorkforceTab } from './person-tabs-more';
import { MonitorButtons, type PersonCtx } from './person-ctx';
import './people.css';

/* One person's own reports (prototype Layout B v8, b8-p-person): who they
   are and what they are doing now, then Today, Calls, Performance, Queues,
   Workforce, Quality, Messages, Captain and Meetings, each read from a
   source 695 already has. An agent sees this for themselves only ("My
   reports"); a location or group admin only for their people. */

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

const OutOfScope = () => {
  const { reach } = useAnalyticsAccess();
  const words =
    reach === 'location'
      ? 'the people at the offices you look after.'
      : reach === 'group'
        ? 'the people in the groups you look after.'
        : reach === 'self'
          ? 'yourself.'
          : 'the people in your company.';
  return (
    <div className="ab-page">
      <PageHead title="Not in your scope" back={reach === 'self' ? undefined : { to: PEOPLE_PATH, label: 'People' }} />
      <section className="pp-locked" data-testid="person-out-of-scope">
        <span className="ab-empty-ic">
          <Ic n="shield" size={18} />
        </span>
        <h2>This person is outside your scope</h2>
        <p>
          Person reports open only for people your role can see: {words} The server refuses anyone else, so nothing about them is shown here.
        </p>
        <div className="pp-acts-row">
          <Link to={PEOPLE_PATH} className="ab-btn pri">
            {reach === 'self' ? 'Open my reports' : 'Back to People'}
          </Link>
        </div>
      </section>
    </div>
  );
};

const PersonPage = ({ uuid }: { uuid: string }) => {
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  const scope = usePersonInScope(uuid);
  if (scope.state === 'loading')
    return (
      <div className="ab-page">
        <PageHead title="Person" back={{ to: PEOPLE_PATH, label: 'People' }} />
        <SkelBlock rows={5} label="Loading this person…" />
      </div>
    );
  if (scope.state === 'error')
    return (
      <div className="ab-page">
        <PageHead title="Person" back={{ to: PEOPLE_PATH, label: 'People' }} />
        <p className="ab-muted">The people list could not be loaded, so this page cannot tell whether this person is in your scope. Try again in a moment.</p>
      </div>
    );
  if (scope.state === 'out' || !scope.user) return <OutOfScope />;
  return <PersonReports uuid={uuid} user={scope.user} />;
};

const PersonReports = ({ uuid, user }: { uuid: string; user: any }) => {
  const { reach, isAgent, productOn, passes, levelOf } = useAnalyticsAccess();
  const { features, companyFeatures, IS_ADMIN } = useCompanyFeatures();
  const me = useMeUuid();
  const own = uuid === me;
  const name = nameOf(user);
  const first = name.split(' ')[0] || name;
  const ext = extensionOf(user);
  const office = officeOf(user);

  const wfOn = productOn('wfm') && passes('queue');
  const ccOn = productOn('cc') && passes('queue');
  const aiOn = productOn('captain');
  const meetOn = passes('video');

  const range = useAnalyticsRange('7d');
  const tabs = useMemo(
    () =>
      [
        { key: 'today' as PersonTab, label: 'Today' },
        { key: 'calls' as PersonTab, label: 'Calls' },
        { key: 'performance' as PersonTab, label: 'Performance' },
        ...(ccOn ? [{ key: 'queues' as PersonTab, label: 'Queues' }] : []),
        ...(wfOn ? [{ key: 'workforce' as PersonTab, label: 'Workforce' }] : []),
        { key: 'quality' as PersonTab, label: 'Quality' },
        { key: 'messages' as PersonTab, label: 'Messages' },
        ...(aiOn ? [{ key: 'captain' as PersonTab, label: 'Captain' }] : []),
        ...(meetOn ? [{ key: 'meetings' as PersonTab, label: 'Meetings' }] : []),
      ],
    [ccOn, wfOn, aiOn, meetOn],
  );
  const [tab, setTab] = useTab(
    tabs.map((t) => t.key),
    'today',
  );

  /* Now: presence and the call board, the duty list, today's published block. */
  const { presence, calls } = useActiveCalls();
  const now = useMemo(() => personNow(ext, presence, calls), [ext, presence, calls]);
  const duty = useAgentDuty();
  const d = (duty.byUser || {})[uuid] || null;
  const clock = useWfClock();
  const codes = useWfCodes();
  const schedules = useWfSchedules(clock.today, clock.today, { enabled: wfOn, refetchMs: 60000 });
  const schedToday = useMemo(
    () => (schedules.data || []).find((r: ScheduleRowLike) => String(r.user_uuid) === uuid && r.date === clock.today) || null,
    [schedules.data, uuid, clock.today],
  );
  const rta = useMemo(
    () => (wfOn ? rtaRowOf({ user_uuid: uuid, schedule: schedToday, duty: d, categories: codes.categories, nowMin: clock.nowMin, nowMs: clock.nowMs }) : null),
    [wfOn, uuid, schedToday, d, codes.categories, clock],
  );

  const departments = usePhoneDepartments();
  const groupList = useMemo(() => groupsFrom(departments.data || []), [departments.data]);
  const groups = useMemo(() => groupsOfPerson(groupNamesByKey(groupList), user), [groupList, user]);
  const queueRows = useQueueList(ccOn);
  const queues = useMemo(() => queuesOf(queueRows.data || [], uuid, ext), [queueRows.data, uuid, ext]);

  const monitor = useMonitorActions(passes('monitoring'));

  const trees = { features, companyFeatures, IS_ADMIN };
  const canChat = !own && passesFeatureGate({ feature: 'chat.IS_SHOW', permission: 'chat.action.view' }, trees);
  const canCoach = !own && levelOf(ITEM_BY_ID['cc-coaching']) !== 'none';

  const ctx: PersonCtx = {
    uuid,
    user,
    name,
    first,
    ext,
    own,
    groups,
    groupList,
    queues,
    now,
    duty: d,
    rta,
    schedToday,
    clock,
    codes,
    range,
    wfOn,
    ccOn,
    aiOn,
    reach,
    monitor,
  };

  const dutySince = Number(d?.since) > 0 ? Number(d.since) * 1000 : null;
  const actions = (
    <>
      {canChat ? (
        <Link to={`/messenger?chatId=${encodeURIComponent(uuid)}&chatType=chat`} className="ab-btn">
          <Ic n="chat" size={13} />
          Message
        </Link>
      ) : null}
      {canCoach ? (
        <Link to={ITEM_BY_ID['cc-coaching'].path} className="ab-btn" title="Your coaching teams: listen, whisper and follow your trainees">
          <Ic n="headset" size={13} />
          Start coaching
        </Link>
      ) : null}
    </>
  );

  return (
    <div className="ab-page" data-testid="person-page" data-person={uuid}>
      <PageHead
        saveView
        title={own && isAgent ? 'My reports' : name}
        sub={
          own
            ? 'Your own reports: what you are doing now, your calls, performance, schedule and quality. Only you and the people who manage you see this.'
            : `${first}’s own reports, cut to the dates you choose. Only people whose scope includes ${first} can open this page.`
        }
        back={isAgent ? undefined : { to: PEOPLE_PATH, label: 'People' }}
        actions={actions}
      />
      <section className="pp-head" aria-label="Who and now">
        <span className={`ab-av c${initials(name).charCodeAt(0) % 7}`} aria-hidden="true">
          {initials(name) || '?'}
        </span>
        <div className="pp-id">
          <h2>
            {name} {roleOf(user) ? <Pill tone="mute">{roleOf(user)}</Pill> : null}
          </h2>
          <div className="pp-meta">
            <span>
              Ext <b>{ext || 'None'}</b>
            </span>
            <span>
              {groups.length > 1 ? 'Groups' : 'Group'} <b>{groups.length ? groups.join(', ') : 'None'}</b>
            </span>
            <span>
              Office <b>{office.name || 'Not set'}</b>
            </span>
            {ccOn ? (
              <span>
                Queues <b>{queueRows.isPending ? '…' : queues.length ? queues.map((q) => q?.name || queueIdOf(q)).join(', ') : 'None'}</b>
              </span>
            ) : null}
          </div>
        </div>
        <div className="pp-now" data-testid="person-now">
          <div className="pp-now-line">
            <Pill tone={STATE_TONE[now.key]} dot>
              {STATE_LABEL[now.key]}
            </Pill>
            {now.since ? (
              <span>{now.sinceKind === 'call' ? <>for <Timer since={now.since} /></> : `${spanText(Date.now() - now.since)} since sign-in`}</span>
            ) : null}
          </div>
          {d || wfOn ? (
            <div className="pp-now-line">
              <DutyNow duty={d} onCall={Boolean(now.call)} />
              {dutySince ? <span>since {clockOf(dutySince, clock.tz)}</span> : null}
            </div>
          ) : null}
          {now.call ? (
            <div className="pp-call">
              <span>
                <b>{String(now.call?.contact_name || '').trim() && now.call?.contact_name !== 'Unknown Contact' ? now.call.contact_name : now.party || 'Number not sent'}</b>
                {now.party && now.call?.contact_name && now.call.contact_name !== 'Unknown Contact' ? <small className="pr-mono"> {now.party}</small> : null}
              </span>
              <span>{now.direction === 'out' ? 'Outgoing' : now.direction === 'in' ? 'Incoming' : 'Call'}</span>
              {own ? null : <MonitorButtons call={now.call} monitor={monitor} name={name} />}
            </div>
          ) : null}
        </div>
      </section>
      {tab === 'today' ? null : (
        <FilterBar
          interval={false}
          defaultRange="7d"
          note={
            <>
              <Ic n="users" size={12} />
              {reach === 'company' ? 'Team: their groups, whole company' : 'Team: their groups, cut to your scope'}
            </>
          }
        />
      )}
      <TabBar tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'today' ? <TodayTab ctx={ctx} /> : null}
      {tab === 'calls' ? <CallsTab ctx={ctx} /> : null}
      {tab === 'performance' ? <PerformanceTab ctx={ctx} /> : null}
      {tab === 'queues' ? <QueuesTab ctx={ctx} /> : null}
      {tab === 'workforce' ? <WorkforceTab ctx={ctx} /> : null}
      {tab === 'quality' ? <QualityTab ctx={ctx} /> : null}
      {tab === 'messages' ? <MessagesTab ctx={ctx} /> : null}
      {tab === 'captain' ? <CaptainTab ctx={ctx} /> : null}
      {tab === 'meetings' ? <MeetingsTab ctx={ctx} /> : null}
    </div>
  );
};

export default PersonPage;
