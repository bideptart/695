import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '@/hooks/use-user';
import { fetchPhone, getAIReceptionistList } from '@/services/api';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { useConsoleDialer } from '@/pages/phone/console/dial-number';
import { useLiveContactCentre, KPI_REFRESH_MS } from '@/hooks/use-live-contact-centre';
import buildQueueRows from '@/pages/performance/queue-rows';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { longDateText } from '@/lib/platform-clock';
import { useLiveFeed } from './live-widgets';
import CallParkBoard from '@/components/call-park-board';
import { rangeOf } from './ops/range';
import { useQueueSeries } from '@/hooks/use-queue-series';
import LiveFloor from './ops/live-floor';
import KpiCards from './ops/kpi-cards';
import RecentCalls from './ops/recent-calls';
import { Activity, NeedsAttention, Team } from './ops/right-column';
import buildAgentRows from '@/pages/performance/agent-rows';
import './home-v3.css';
import './ops.css';
import '@/components/mcm/mcm-page.css';
import '@/pages/dashboard/dashboard.css';

/**
 * MCM Unified Console — Home.
 *
 * The artifact's Home is a shift opener, not a dashboard: who you are, what is
 * on fire, how your own day is going, and one click to the phone. It is built
 * from the same platform components as Performance (`components/mcm/mcm-page.css`)
 * so the two read as one product.
 *
 * Everything on screen is live: the KPI strip and the attention list come from
 * the same queue/agent feeds Performance uses (`useLiveContactCentre`), "Your
 * day so far" from the signed-in user's own agent report, the digest counts
 * from the call-log API. The one panel the artifact fills that the platform has
 * no service behind — the Copilot overnight summary — says so rather than
 * inventing a summary.
 */

const Home = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const { dial, isRegistered } = useConsoleDialer();
  /* Every time on Home is in the company's zone, like the header clock. Ticks
     every 30 s so "11:49 · today" moves on its own. */
  const { now: clockNow, timeZone } = usePlatformClock(30000);
  const dayLabel = longDateText(clockNow, timeZone);

  const today = useMemo(() => handleDate('Today'), []);
  const lastWeek = useMemo(() => handleDate('Last 7 Days'), []);
  const [range, setRange] = useState<'today' | '7d' | '30d'>('today');
  /* The live floor's queue table follows the header's range, like the chart
     beside it. It used to read today whatever was picked, so a 30-day chart
     full of traffic sat above a row of dashes. Live columns (waiting, longest,
     available) are right-now either way. */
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
            sla: offered > 0 && typeof totals?.service_level_percent === 'number' ? totals.service_level_percent : null,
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
    select: (res: any) => Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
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

  /* The range the header switch picks. It drives the KPI row and the chart
     once those are rebuilt; the live figures are always "right now". */

  /* Setup strip — four steps, each read from data the page already has, plus
     the AI receptionist list (a receptionist is "on" when one is active). The
     strip waits for its sources before it shows, so a step never flashes as
     not done while its data is still loading, and it hides once all four are
     done. */
  const { data: aiReceptionists, isPending: isAiLoading } = useQuery({
    queryKey: ['getAIReceptionistList', 'home-setup'],
    queryFn: () => getAIReceptionistList({ page: 1, limit: 50, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
  });
  const setupSteps = [
    { key: 'phone', label: 'Softphone registered', done: isRegistered, to: '/phone' },
    { key: 'team', label: 'Team invited', done: agentRows.length > 1, to: '/directory?view=people' },
    { key: 'queues', label: 'Queues configured', done: hasQueues, to: '/admin-settings/phone/queues' },
    {
      key: 'ai',
      label: 'Turn on AI receptionist',
      done: (aiReceptionists || []).some((row: any) => String(row?.status || '').toLowerCase() === 'active'),
      to: '/admin-settings/captain/assistants',
    },
  ];
  /* Right column, from the same queue rows and roster the board uses. */
  const topWaiting = useMemo(() => {
    const row = [...queueRows].sort((a: any, b: any) => b.waiting - a.waiting)[0];
    return row && row.waiting > 0 ? { name: row.name, count: row.waiting } : null;
  }, [queueRows]);
  const lowestBelowGoal = useMemo(() => {
    const below = queueRows
      .filter((row: any) => typeof row.sla === 'number')
      .filter((row: any) => row.sla < (row.slaTargetPct ?? serviceLevel.targetPercent ?? 80))
      .sort((a: any, b: any) => a.sla - b.sla)[0];
    return below ? { name: below.name, sla: Number(below.sla) } : null;
  }, [queueRows, serviceLevel.targetPercent]);
  const teamMembers = useMemo(
    () =>
      buildAgentRows({ agentRows, queues, usersOnlineStatus, activeQueueCalls }).map((agent) => ({
        name: agent.name,
        extension: agent.extension,
        isOnCall: agent.isOnCall,
        isOnline: agent.isOnline,
      })),
    [agentRows, queues, usersOnlineStatus, activeQueueCalls],
  );
  const setupDone = setupSteps.filter((step) => step.done).length;
  const setupReady = !isAgentsLoading && !isQueuesLoading && !isAiLoading;
  const nextSetup = setupSteps.find((step) => !step.done);


  return (
    <div className="mcm-page home-v2 home-v3">
      <McmIconSprite />
      <div className="page">
        <div className="h4">
          {/* ── top bar ────────────────────────────────────────────────────
              Greeting and today's one-line summary on the left; the four
              things people open Home to start on the right. One row, not a
              banner plus a row of tiles. */}
          {/* ── page header ────────────────────────────────────────────────
              "Operations", today's date and who is signed in with their
              phone state; on the right the range switch, Send SMS and Make a
              call. The app's own top bar above is untouched. */}
          <header className="ops-head h4-span-12 h3-rise">
            <div className="ops-head-main">
              <h1>Operations</h1>
              <p className="ops-meta">{dayLabel}</p>
              <p className="ops-meta">
                <span className="ops-hello">Signed in as {firstName || myName}</span>
                <button
                  type="button"
                  className={`ops-status${isRegistered ? ' is-on' : ' is-off'}`}
                  onClick={() => navigate('/phone')}
                  title={isRegistered ? 'Open your phone' : 'Open your phone to connect it'}
                >
                  <span className={`ops-dot${isRegistered ? ' is-on' : ' is-off'}`} aria-hidden="true" />
                  {isRegistered ? 'Phone connected' : 'Phone not connected'}
                  {isRegistered && myExtension ? <span className="ops-mono">ext {myExtension}</span> : null}
                </button>
              </p>
            </div>
            <div className="ops-head-actions">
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
              <button type="button" className="ops-btn" onClick={() => navigate('/inbox')}>
                <Ic n="chat" size={15} />
                Send SMS
              </button>
              <button type="button" className="ops-btn is-primary" onClick={() => navigate('/phone')}>
                <Ic n="phone" size={15} />
                Make a call
              </button>
            </div>
          </header>

          {/* ── setup strip ─────────────────────────────────────────────────── */}
          {setupReady && setupDone < setupSteps.length ? (
            <section className="ops-setup h4-span-12 h3-rise" aria-label="Setup">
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

          {/* ── live floor board ──────────────────────────────────────────── */}
          <LiveFloor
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
              Tapping a parked call opens Phone and picks it up there. */}
          <CallParkBoard className="h4-span-12 h3-rise" />

          {/* ── bottom row: recent calls (1.85fr) beside the right column ─── */}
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
            <div className="ops-right">
              <NeedsAttention
                hasQueues={hasQueues}
                waiting={topWaiting}
                belowGoal={lowestBelowGoal}
                goalText={serviceLevel.targetText}
              />
              <Team members={teamMembers} myExtension={myExtension} isRegistered={isRegistered} dial={dial} />
              <Activity events={feed} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Home;
