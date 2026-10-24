import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { passesFeatureGate } from '@/lib/feature-gate';
import { rtaRowOf, type ScheduleRowLike } from '@/lib/workforce-analytics';
import { useAnalyticsAccess } from '../access';
import { useViewerLevel } from '../reach';
import { ITEM_BY_ID } from '../nav';
import { useAnalyticsRange, useTab } from '../kit/range';
import { FilterBar, PageHead, Pill, SkelBlock, TabBar, Timer } from '../kit/ui';
import { STATE_LABEL, STATE_TONE, extensionOf, groupNamesByKey, groupsFrom, groupsOfPerson, nameOf, personNow, spanText } from '../phone/presence-model';
import { usePhoneDepartments } from '../phone/live-sources';
import { useMonitorActions } from '../phone/use-monitor-actions';
import { DutyNow } from '../workforce/parts';
import { useWfClock, useWfCodes, useWfSchedules } from '../workforce/data';
import { officeOf, personCallsQuery, queueIdOf, queuesOf, roleOf, useActiveCalls, useMeUuid, usePersonInScope, useQueueList } from './data';
import { PEOPLE_PATH, PERSON_TABS, personTabOf, type PersonTab } from './links';
import { sinceText } from './parts';
import { CallsTab, PerformanceTab, QueuesTab, TodayTab } from './person-tabs';
import { CaptainTab, MeetingsTab, MessagesTab, QualityTab, WorkforceTab } from './person-tabs-more';
import { ActivityTab, CampaignsTab, VoicemailTab } from './person-tabs-extra';
import { ContactMenu, emailOf } from './person-contact';
import { useAnalyticsCapabilities } from '../capabilities';
import { ScheduleDrawer } from '../shared/lib-scheduled';
import { useScheduleTypes } from '../shared/library-hooks';
import '../shared/library.css';
import { MonitorButtons, type PersonCtx } from './person-ctx';
import './people.css';

/* One person's own reports (prototype Layout B v8, b8-p-person): who they
   are and what they are doing now, then Today, Calls, Voicemail & recordings,
   Performance, Queues, Workforce, Activity & sign-ins, Quality & coaching,
   Messages (SMS, fax, Inbox conversations), Campaigns, Captain and Meetings,
   each read from a source 695 already has or a server report once
   /api/analytics/capabilities names it. An agent sees this for themselves
   only ("My reports"); a location or group admin only for their people. The
   header's Contact menu says which way of reaching them each action is. */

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
  /* The reach the server applies wins: a group admin who runs no group reaches only themselves. */
  const { level } = useViewerLevel();
  const words =
    level === 'location'
      ? 'the people at the offices you look after.'
      : level === 'group'
        ? 'the people in the groups you look after.'
        : level === 'own'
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
  const { reach, isAgent, isAdmin, productOn, passes, levelOf } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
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
  const campOn = productOn('cc') && passes('campaign');

  const range = useAnalyticsRange('7d');
  const tabs = useMemo(
    () =>
      [
        { key: 'today' as PersonTab, label: 'Today' },
        { key: 'calls' as PersonTab, label: 'Calls' },
        { key: 'voicemail' as PersonTab, label: 'Voicemail & recordings' },
        { key: 'performance' as PersonTab, label: 'Performance' },
        ...(ccOn ? [{ key: 'queues' as PersonTab, label: 'Queues' }] : []),
        ...(wfOn ? [{ key: 'workforce' as PersonTab, label: 'Workforce' }] : []),
        { key: 'activity' as PersonTab, label: 'Activity & sign-ins' },
        { key: 'quality' as PersonTab, label: 'Quality & coaching' },
        { key: 'messages' as PersonTab, label: 'Messages' },
        ...(campOn ? [{ key: 'campaigns' as PersonTab, label: 'Campaigns' }] : []),
        ...(aiOn ? [{ key: 'captain' as PersonTab, label: 'Captain' }] : []),
        ...(meetOn ? [{ key: 'meetings' as PersonTab, label: 'Meetings' }] : []),
      ],
    [ccOn, wfOn, aiOn, meetOn, campOn],
  );
  /* Once the page is idle, ask for the person's calls in the page's dates: Calls, Voicemail & recordings,
     Queues and Quality all read that one answer (the same request and cache entry), so their figures are
     there when the tab is opened. Asked only when this tab knows the server has the exact call list. */
  const client = useQueryClient();
  const hasList = caps.has('calls-list');
  useEffect(() => {
    if (!hasList) return undefined;
    const ask = () => void client.prefetchQuery(personCallsQuery(uuid, range.body, 5, 'all'));
    const w = window as any;
    const id = w.requestIdleCallback ? w.requestIdleCallback(ask, { timeout: 2500 }) : window.setTimeout(ask, 1200);
    return () => (w.cancelIdleCallback ? w.cancelIdleCallback(id) : window.clearTimeout(id));
  }, [client, hasList, uuid, range.body.from, range.body.to, range.body.tz]); // eslint-disable-line react-hooks/exhaustive-deps

  /* An older or friendlier address (?tab=recordings, ?tab=coaching, ?tab=sms…) opens the tab that holds it. */
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  useEffect(() => {
    if (!rawTab || (PERSON_TABS as readonly string[]).includes(rawTab)) return;
    const to = personTabOf(rawTab);
    if (!to) return;
    const p = new URLSearchParams(params);
    if (to === 'today') p.delete('tab');
    else p.set('tab', to);
    setParams(p, { replace: true });
  }, [rawTab]); // eslint-disable-line react-hooks/exhaustive-deps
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
  /* Schedule by e-mail: the Library's schedule drawer, cut to this person, once the server takes a person filter. */
  const canSchedule = isAdmin && caps.has('report-schedules-person');
  const scheduleTypes = useScheduleTypes(canSchedule);
  const [scheduling, setScheduling] = useState(false);
  const actions = (
    <>
      {own ? null : <ContactMenu uuid={uuid} name={name} ext={ext} email={emailOf(user)} canChat={canChat} />}
      {canSchedule ? (
        <button type="button" className="ab-btn" onClick={() => setScheduling(true)} title={`E-mail a report about ${first} on a schedule`}>
          <Ic n="cal" size={13} />
          Schedule by e-mail
        </button>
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
            <span data-testid="person-email">
              E-mail{' '}
              {emailOf(user) ? (
                <b className="pp-email" title={emailOf(user)}>
                  {emailOf(user)}
                </b>
              ) : (
                <b>Not set</b>
              )}
            </span>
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
              {dutySince ? <span>since {sinceText(dutySince, clock.tz)}</span> : null}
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
      <div className="pp-tabs">
        <TabBar tabs={tabs} value={tab} onChange={setTab} />
      </div>
      {tab === 'today' ? <TodayTab ctx={ctx} /> : null}
      {tab === 'calls' ? <CallsTab ctx={ctx} /> : null}
      {tab === 'voicemail' ? <VoicemailTab ctx={ctx} /> : null}
      {tab === 'activity' ? <ActivityTab ctx={ctx} /> : null}
      {tab === 'campaigns' ? <CampaignsTab ctx={ctx} /> : null}
      {tab === 'performance' ? <PerformanceTab ctx={ctx} /> : null}
      {tab === 'queues' ? <QueuesTab ctx={ctx} /> : null}
      {tab === 'workforce' ? <WorkforceTab ctx={ctx} /> : null}
      {tab === 'quality' ? <QualityTab ctx={ctx} /> : null}
      {tab === 'messages' ? <MessagesTab ctx={ctx} /> : null}
      {tab === 'captain' ? <CaptainTab ctx={ctx} /> : null}
      {tab === 'meetings' ? <MeetingsTab ctx={ctx} /> : null}
      {scheduling ? <ScheduleDrawer schedule={null} types={scheduleTypes} person={{ uuid, name }} onClose={() => setScheduling(false)} /> : null}
    </div>
  );
};

export default PersonPage;
