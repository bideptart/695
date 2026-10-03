import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '@/hooks/use-user';
import { fetchPhone, getAIReceptionistListQuiet } from '@/services/api';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { useConsoleDialer } from '@/pages/phone/console/dial-number';
import { useLiveContactCentre, KPI_REFRESH_MS } from '@/hooks/use-live-contact-centre';
import { useSocketEvents } from '@/hooks/use-socket-events';
import buildQueueRows from '@/pages/performance/queue-rows';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { longDateText } from '@/lib/platform-clock';
import { useLiveFeed } from './live-widgets';
import { rangeOf, useOpsAccess } from './ops/range';
import { useQueueSeries } from '@/hooks/use-queue-series';
import LiveFloor from './ops/live-floor';
import KpiCards from './ops/kpi-cards';
import RecentCalls from './ops/recent-calls';
import SystemHealth from './ops/system-health';
import CommsOverview from './ops/comms-overview';
import LiveActivity from './ops/live-activity';
import QueuesPanel from './ops/queues-panel';
import TopPerformers from './ops/top-performers';
import QuickDial from './ops/quick-dial';
import { Team } from './ops/right-column';
import CallParkBoard from '@/components/call-park-board';
import buildAgentRows from '@/pages/performance/agent-rows';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import './home-v3.css';
import './ops.css';
import '@/components/mcm/mcm-page.css';
import '@/pages/dashboard/dashboard.css';

/**
 * MCM Unified Console — Home, built to the current design sheet.
 *
 * The page reads top to bottom as a shift opener: who you are and whether the
 * platform is well, the four numbers for the range you picked, volume across
 * every channel beside what is happening this second, the live floor, then the
 * queues, the people and the phone.
 *
 * Every figure comes from the service that owns it — the call log, the queue
 * and agent reports, the live socket feed, the meeting listing, the SMS graph.
 * Where the sheet asked for something no service here measures (a thirty-day
 * uptime history, a per-call quality score, a day-by-day AI breakdown) the
 * panel shows what is measured and says so, rather than drawing a number
 * nobody recorded.
 */

const Home = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const { dial, isRegistered } = useConsoleDialer();
  const { isSocketConnected } = useSocketEvents();
  const access = useOpsAccess();
  /* Every time on Home is in the company's zone, like the header clock. Ticks
     every 30 s so the date line moves on its own. */
  const { now: clockNow, timeZone } = usePlatformClock(30000);
  const dayLabel = longDateText(clockNow, timeZone);

  const today = useMemo(() => handleDate('Today'), []);
  const lastWeek = useMemo(() => handleDate('Last 7 Days'), []);
  const [range, setRange] = useState<'today' | '7d' | '30d'>('today');
  /* The live floor's tiles and the queue card follow the header's range, like
     the KPI cards above them. Live columns (waiting, longest, available) are
     right-now either way. */
  const rangeDates = useMemo(() => rangeOf(range), [range]);

  const live = useLiveContactCentre(rangeDates);
  const {
    queues,
    agentRows,
    activeQueueCalls,
    liveSlaByName,
    usersOnlineStatus,
    onlineAgentsCount,
    serviceLevel,
    isAgentsLoading,
    isQueuesLoading,
    queueReportFailed,
    agentReportFailed,
  } = live;

  const firstName = String(user?.user_info?.first_name || '').trim();
  const myExtension = String(user?.user_info?.extension || '').trim();
  const myName =
    `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim() || 'you';

  /* ── every queue's live row, from the derivation Performance uses ────── */
  const queueUuids = useMemo(() => queues.map((q: any) => q.uuid).filter(Boolean), [queues]);
  /* Service level and abandoned for the picked range come from the queue
     series report, which the server counts in full; the call log (a capped
     sample) is the fallback when the report is unavailable. Never today's
     live socket figures under a 30-day heading. */
  const queueSeries = useQueueSeries(rangeDates, {
    granularity: 'day',
    queueUuids,
    enabled: queueUuids.length > 0,
    refetchMs: 15000,
  });
  const queueRows = useMemo(() => {
    const report: Record<string, any> = {};
    (queueSeries.data?.queues || []).forEach((q: any) => {
      if (q?.queue_uuid) report[q.queue_uuid] = q.totals;
    });
    return buildQueueRows({
      queues,
      activeQueueCalls,
      queueStatsByUuid: live.queueStatsByUuid,
      liveSlaByName,
      liveQueueStatsByName: live.liveQueueStatsByName,
      cdrByQueueUuid: live.cdrByQueueUuid,
    })
      .map((row: any) => {
        const totals = report[row.uuid];
        const cdr = live.cdrByQueueUuid?.[row.uuid];
        if (queueSeries.data) {
          const offered = Number(totals?.offered) || 0;
          return {
            ...row,
            offered,
            sla:
              offered > 0 && typeof totals?.service_level_percent === 'number'
                ? totals.service_level_percent
                : null,
            abandoned: offered > 0 ? Math.min(Number(totals?.abandoned) || 0, offered) : null,
          };
        }
        if (live.callStats?.isPending) return { ...row, offered: null, sla: null, abandoned: null };
        return {
          ...row,
          offered: cdr ? cdr.total : 0,
          sla: cdr?.serviceLevelPct ?? null,
          abandoned: cdr ? cdr.missed : null,
        };
      })
      .sort(
        (a: any, b: any) =>
          b.waiting - a.waiting || b.interacting - a.interacting || a.name.localeCompare(b.name),
      );
  }, [live, queues, activeQueueCalls, liveSlaByName, queueSeries.data]);

  /* ── voicemails today, straight off the call log ─────────────────────── */
  const { data: voicemails = 0 } = useQuery({
    queryKey: ['homeVoicemailCount', today],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: today?.from, to: today?.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) =>
      Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: KPI_REFRESH_MS * 15,
  });

  /* ── live activity: changes in the live call and presence feeds ──────── */
  const feed = useLiveFeed({
    liveCalls: activeQueueCalls,
    usersOnlineStatus,
    nameOfExtension: (extension: string) => {
      const agent: any = agentRows.find((row: any) => String(row?.extension || '') === extension);
      const name = `${agent?.first_name || ''} ${agent?.last_name || ''}`.trim();
      return name || `Extension ${extension}`;
    },
  });

  const hasQueues = queues.length > 0;

  /* Setup strip — four steps, each read from data the page already has, plus
     the AI receptionist list (a receptionist is "on" when one is active). The
     strip waits for its sources before it shows, so a step never flashes as
     not done while its data is still loading, and it hides once all four are
     done. */
  const { data: aiReceptionists, isPending: isAiLoading } = useQuery({
    queryKey: ['getAIReceptionistList', 'home-setup'],
    queryFn: () => getAIReceptionistListQuiet({ page: 1, limit: 50, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
  });
  const activeAiAgents = (aiReceptionists || []).filter(
    (row: any) => String(row?.status || '').toLowerCase() === 'active',
  ).length;
  const setupSteps = [
    { key: 'phone', label: 'Softphone registered', done: isRegistered, to: '/phone' },
    {
      key: 'team',
      label: 'Team invited',
      done: agentRows.length > 1,
      to: '/directory?view=people',
    },
    {
      key: 'queues',
      label: 'Queues configured',
      done: hasQueues,
      to: '/admin-settings/phone/queues',
    },
    {
      key: 'ai',
      label: 'Turn on AI receptionist',
      done: activeAiAgents > 0,
      to: '/admin-settings/captain/assistants',
    },
  ];

  /* The roster, once, for the three cards that read people: Top performers,
     Team and Quick dial. */
  const teamMembers = useMemo(() => {
    /* The person's role for the performers card. It travels on the roster row
       the live hook already loaded, not on the derived row, so it is looked up
       by extension rather than fetched again. */
    const roleOf = new Map<string, string>(
      agentRows.map((agent: any): [string, string] => [
        String(agent?.extension ?? ''),
        /* The stored name is the raw one - ADMIN, SUB-ADMIN. The same helper
           the People and Roles screens use turns it into the words a person
           reads, so a performer's role matches what Directory calls it. */
        roleDisplayName(
          String(
            agent?.role?.name || (typeof agent?.role === 'string' ? agent.role : '') || '',
          ).trim(),
        ),
      ]),
    );
    return buildAgentRows({ agentRows, queues, usersOnlineStatus, activeQueueCalls }).map(
      (agent) => ({
        name: agent.name,
        extension: agent.extension,
        role: roleOf.get(String(agent.extension ?? '')) || '',
        isOnCall: agent.isOnCall,
        isOnline: agent.isOnline,
        handledToday: agent.handledToday,
        aht: agent.aht,
      }),
    );
  }, [agentRows, queues, usersOnlineStatus, activeQueueCalls]);
  const setupDone = setupSteps.filter((step) => step.done).length;
  const setupReady = !isAgentsLoading && !isQueuesLoading && !isAiLoading;
  const nextSetup = setupSteps.find((step) => !step.done);

  const reportsOk = !(hasQueues && queueReportFailed) && !agentReportFailed;

  return (
    <div className="mcm-page home-v2 home-v3">
      <McmIconSprite />
      <div className="page">
        <div className="h4">
          {/* ── page header ────────────────────────────────────────────────
              "Dashboard", today's date and who is signed in with their phone
              state; the system status card on the right. Underneath, the
              three things people open Home to start, and the range switch
              that drives the numbers below. */}
          <header className="ops-head h4-span-12 h3-rise">
            <div className="ops-head-top">
              <div className="ops-head-main">
                <h1>Dashboard</h1>
                <p className="ops-meta">{dayLabel}</p>
                <p className="ops-meta">
                  <span className="ops-hello">Welcome, {firstName || myName}</span>
                  <button
                    type="button"
                    className={`ops-status${isRegistered ? ' is-on' : ' is-off'}`}
                    onClick={() => navigate('/phone')}
                    title={isRegistered ? 'Open your phone' : 'Open your phone to connect it'}
                  >
                    <span
                      className={`ops-dot${isRegistered ? ' is-on' : ' is-off'}`}
                      aria-hidden="true"
                    />
                    {isRegistered ? 'Phone connected' : 'Phone not connected'}
                    {isRegistered && myExtension ? (
                      <span className="ops-mono">ext {myExtension}</span>
                    ) : null}
                  </button>
                </p>
              </div>
              <SystemHealth
                socketConnected={Boolean(isSocketConnected)}
                phoneRegistered={isRegistered}
                reportsOk={reportsOk}
              />
            </div>

            <div className="ops-head-bar">
              <div className="ops-head-actions">
                <button type="button" className="ops-btn" onClick={() => navigate('/video')}>
                  <Ic n="cal" size={15} />
                  Schedule meeting
                </button>
                <button type="button" className="ops-btn" onClick={() => navigate('/inbox')}>
                  <Ic n="chat" size={15} />
                  Send SMS
                </button>
                <button
                  type="button"
                  className="ops-btn is-primary"
                  onClick={() => navigate('/phone')}
                >
                  <Ic n="phone" size={15} />
                  Make a call
                </button>
              </div>
              <div className="ops-range" role="tablist" aria-label="Time range">
                {(
                  [
                    ['today', 'Today'],
                    ['7d', '7 days'],
                    ['30d', '30 days'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={range === key}
                    className={range === key ? 'is-on' : ''}
                    onClick={() => setRange(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </header>

          {/* ── setup strip ───────────────────────────────────────────────────
              Shown whenever its four sources have answered, complete or not:
              the design sheet has it on the page, and on an account that has
              finished setting up it reads 4 / 4 with every step ticked rather
              than vanishing. "Continue setup" only appears while a step is
              still outstanding. It still waits for its sources, so a step
              never flashes as not done while its data is loading. */}
          {setupReady ? (
            <section
              className={`ops-setup h4-span-12 h3-rise${nextSetup ? '' : ' is-complete'}`}
              aria-label="Setup"
            >
              {/* The count as a ring: four steps, and how far round you are. */}
              <div className="ops-setup-title">
                <span className="ops-setup-ring" aria-hidden="true">
                  <svg viewBox="0 0 36 36">
                    <circle className="ops-ring-track" cx="18" cy="18" r="15.5" />
                    <circle
                      className="ops-ring-fill"
                      cx="18"
                      cy="18"
                      r="15.5"
                      style={{
                        strokeDasharray: `${
                          (setupDone / Math.max(1, setupSteps.length)) * 97.4
                        } 97.4`,
                      }}
                    />
                  </svg>
                </span>
                <span className="ops-setup-words">
                  <span className="ops-setup-word">Setup</span>
                  <span className="ops-setup-count">
                    {setupDone} / {setupSteps.length}
                    {nextSetup ? '' : ' · All set'}
                  </span>
                </span>
              </div>
              <span className="ops-setup-rule" aria-hidden="true" />
              <ul className="ops-setup-steps">
                {setupSteps.map((step) => (
                  <li key={step.key}>
                    <button
                      type="button"
                      className={`ops-step${step.done ? ' is-done' : ''}`}
                      onClick={() => navigate(step.to)}
                      aria-label={`${step.label}${step.done ? ', done' : ', not done yet'}`}
                    >
                      <span className="ops-check" aria-hidden="true">
                        {step.done ? <Ic n="check" size={10} /> : null}
                      </span>
                      {step.label}
                    </button>
                  </li>
                ))}
              </ul>
              {nextSetup ? (
                <button type="button" className="ops-link" onClick={() => navigate(nextSetup.to)}>
                  Continue setup
                  <Ic n="arrow-out" size={13} />
                </button>
              ) : null}
            </section>
          ) : null}

          {/* One line, once, when a report behind this page is failing -
              instead of a red toast on every poll that came back the moment
              it was closed. The figures that did load stay on screen. */}
          {(hasQueues && queueReportFailed) || agentReportFailed ? (
            <div className="h4-alert h4-span-12" role="status">
              <Ic n="alert" size={14} />
              <span>
                {hasQueues && queueReportFailed && agentReportFailed
                  ? 'Queue figures and your day could not load right now.'
                  : hasQueues && queueReportFailed
                    ? 'Queue figures could not load right now.'
                    : 'Your day could not load right now.'}{' '}
                Everything else on this page is live and keeps updating.
              </span>
            </div>
          ) : null}

          {/* ── KPI cards for the range in the header ────────────────────── */}
          <KpiCards range={range} timeZone={timeZone} />

          {/* ── volume across every channel, beside what is happening now ── */}
          <div className="ops-wide h4-span-12">
            <CommsOverview timeZone={timeZone} initialRange={range} />
            <LiveActivity
              events={feed}
              activeCalls={activeQueueCalls.length}
              aiAgentsActive={isAiLoading ? null : activeAiAgents}
              canSeeMonitoring={access.monitoring}
            />
          </div>

          {/* ── live floor board: the live tiles ──────────────────────────── */}
          <LiveFloor
            tilesOnly
            range={range}
            timeZone={timeZone}
            activeCalls={activeQueueCalls}
            queues={queues}
            queueRows={queueRows}
            usersOnlineStatus={usersOnlineStatus}
            onlineCount={onlineAgentsCount}
            rosterCount={agentRows.length}
            voicemailsToday={voicemails}
            serviceGoalText={serviceLevel.targetText}
            serviceGoalPercent={serviceLevel.targetPercent}
          />

          {/* The company's park lot: every slot, for agents and admins alike.
              Tapping a parked call opens Phone and picks it up there.
              (Added on develop after the redesign; placed where develop has
              it - straight after the live floor.) */}
          {/* Compact on the dashboard (one bar, a chip per slot); the full
              board is the Call Park page. A newly parked call raises a notice. */}
          <CallParkBoard className="h4-span-12 h3-rise" variant="strip" notify />

          {/* ── queues, top performers and the team ───────────────────────── */}
          <div className="ops-trio h4-span-12">
            <QueuesPanel
              range={range}
              queues={queues}
              queueRows={queueRows}
              usersOnlineStatus={usersOnlineStatus}
              activeCalls={activeQueueCalls}
              serviceGoalText={serviceLevel.targetText}
              serviceGoalPercent={serviceLevel.targetPercent}
            />
            <TopPerformers members={teamMembers} myExtension={myExtension} />
            <Team
              members={teamMembers}
              myExtension={myExtension}
              isRegistered={isRegistered}
              dial={dial}
            />
          </div>

          {/* ── recent calls beside the keypad ────────────────────────────── */}
          <div className="ops-bottom h4-span-12">
            <RecentCalls
              from={lastWeek.from}
              to={lastWeek.to}
              timeZone={timeZone}
              extension={myExtension}
              myName={myName}
              dial={dial}
              isRegistered={isRegistered}
            />
            <QuickDial
              from={lastWeek.from}
              to={lastWeek.to}
              myName={myName}
              members={teamMembers}
              dial={dial}
              isRegistered={isRegistered}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default Home;
