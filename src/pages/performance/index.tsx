import { useState, type ReactNode } from 'react';
import { useSearchParamManager } from '@/hooks/use-search-params';
import { PERFORMANCE_VIEWS } from '@/components/custom/nav-areas';
import DateDropdown from '@/components/custom/date-dropdown';
import { DateFilterTypes, handleDate } from '@/components/custom/date-dropdown/constant';
import Timer from '@/components/timer';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { serviceLevelBand, slaTone } from '@/lib/queue-series';
import {
  getMonitoringCallTimestamp,
  isMonitoringCallForForwardValue,
} from '@/pages/monitoring/live-call-helpers';
import QueuesActivityTab from './queues-activity-tab';
import CampaignActivityTab from './campaign-activity-tab';
import AgentsTab from './agents-tab';
import InteractionsTab from './interactions-tab';
import DashboardsTab from './dashboards-tab';
import LiveInteractionsTab from './live-interactions-tab';
import FlowsTab from './flows-tab';
import CallbacksTab from './callbacks-tab';
import SpeechTextTab from './speech-text-tab';
import ReportsTab from './reports-tab';
import Wallboard, { type WallboardQueueRow, type WallboardTile } from './wallboard';
import { formatSecsToClock } from './format';
import { useAnimatedNumber } from './use-animated-number';
import '@/components/mcm/mcm-page.css';

import AiWallboard from '@/pages/dashboard/ai-wallboard';
import VideoDashboard from '@/pages/dashboard/video-dashboard';
import CallQueueContent from '@/pages/dashboard/call-dashboard/Call-queue-content';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';

/**
 * The views this page can show — their keys, order and plan gates — live in one
 * place, PERFORMANCE_VIEWS, which the area rail reads too. This page only needs
 * the valid-key set and the default. It used to keep its own second copy of the
 * list, and a rail item ("Flows") drifted out of sync and pointed at a view
 * this page never rendered.
 *
 * The wallboards (Live/AI/Call Queue/Video) are in that list as well — they
 * used to hang off Home as a second tab strip, which put a "Home" tab inside
 * Home; they are performance surfaces, so they belong here, each still gated on
 * the plan feature that gated it before.
 *
 * Monitoring and Agent Activity are in PERFORMANCE_VIEWS too, for the rail,
 * but they carry a `hrefKind` and send you to a page outside `?view=`
 * entirely — this page has no tab body for them, so they are left out of the
 * valid-key set rather than rendering blank if `?view=` ever names one.
 */
const ALL_VIEW_KEYS = PERFORMANCE_VIEWS.filter((view) => !view.hrefKind).map((view) => view.key);
const DEFAULT_VIEW = PERFORMANCE_VIEWS[0].key;

// The live queue KPI band is queue-centric — Waiting, Longest wait, Service
// level, On a call now. It only belongs on Queues Activity: on Campaign Activity
// those metrics read 0 / — for outbound work, and on Dashboards it repeats
// figures the tab already shows.
const SHOW_KPI_HEADER_TABS = new Set(['queues-activity']);

// Maps onto the shared status tokens in mcm-page.css rather than raw colours,
// so the band stays legible in dark mode.
const KPI_TONE_STYLES: Record<string, string> = {
  default: '',
  success: 'good',
  warning: 'warnv',
  danger: 'bad',
};

const Performance = () => {
  /* Live calls stay current while Performance is open. The embedded live
     dashboard asks on the same interval; the server answers both cheaply. */
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  // The open view lives in the URL, the same `?view=` convention the calendar
  // uses. That makes a Performance view shareable and survive a refresh, and it
  // is what lets the area rail highlight the view you are actually on.
  const { setParam, getParam } = useSearchParamManager();
  const viewParam = getParam('view');
  const activeTab =
    viewParam && ALL_VIEW_KEYS.includes(viewParam as string) ? (viewParam as string) : DEFAULT_VIEW;
  const setActiveTab = (key: string) => setParam({ view: key });
  const [selectedQueueUuid, setSelectedQueueUuid] = useState<string | null>(null);
  const [isWallboardOpen, setIsWallboardOpen] = useState(false);
  const [dropdownVal, setDropdownVal] = useState(() => ({
    value: handleDate('Today'),
    date_type: 'Today',
    dateOptions: DateFilterTypes,
  }));
  const selectedRange = dropdownVal.value;

  // Queues, agents and the headline figures come from the shared live hook so
  // Home and Performance can never disagree about them. Everything below is
  // this page's own presentation of them.
  const {
    activeQueueCalls,
    usersOnlineStatus,
    queues,
    agentRows,
    queueStatsByUuid,
    liveSlaByName,
    liveQueueStatsByName,
    waitingCalls,
    callbacksWaitingCount,
    callbacksByQueueUuid,
    longestWaitTimestamp,
    longestWaitSecs,
    totals,
    onlineAgentsCount,
    serviceLevel,
    avgHandleTime,
    abandonRate,
    agentsOnCallPct,
    callStats,
    cdrByQueueUuid,
    isCdrSampled,
    isQueuesLoading,
    isAgentsLoading,
  } = useLiveContactCentre(selectedRange);

  const waitingAnimated = useAnimatedNumber(waitingCalls.length);
  const answeredAnimated = useAnimatedNumber(totals.answered);
  const onlineAgentsAnimated = useAnimatedNumber(onlineAgentsCount);
  const slAnimated = useAnimatedNumber(serviceLevel.percent);
  const abandonAnimated = useAnimatedNumber(abandonRate);
  const ahtAnimated = useAnimatedNumber(avgHandleTime);
  const onCallAnimated = useAnimatedNumber(agentsOnCallPct);

  const kpis: {
    label: string;
    value: ReactNode;
    sub?: ReactNode;
    tone?: 'default' | 'success' | 'warning' | 'danger';
  }[] = [
    {
      label: 'Waiting',
      value: String(Math.round(waitingAnimated)),
      sub: `across ${queues.length} ${queues.length === 1 ? 'queue' : 'queues'}`,
    },
    {
      label: 'Longest wait',
      value: longestWaitTimestamp ? <Timer startTime={longestWaitTimestamp} /> : '00:00',
      sub:
        longestWaitSecs > 120 ? (
          <span style={{ color: 'var(--crit)' }}>breaching</span>
        ) : (
          'within target'
        ),
    },
    {
      label: 'Service level',
      value: serviceLevel.percent === null ? '—' : `${Math.round(slAnimated)}%`,
      /* The real goal: one line when every queue asks for the same thing,
         "per-queue targets" when they do not. Never a fixed number. */
      sub: serviceLevel.targetText,
      tone: slaTone(serviceLevel.percent, serviceLevel.targetPercent),
    },
    {
      label: 'Answered',
      value: String(Math.round(answeredAnimated)),
      sub: `of ${callStats.totalCalls} calls`,
    },
    {
      label: 'Abandon rate',
      value: abandonRate === null ? '—' : `${Math.round(abandonAnimated)}%`,
      sub: abandonRate === null ? undefined : `${callStats.missedCalls} missed`,
      tone: abandonRate !== null && abandonRate > 5 ? 'danger' : 'default',
    },
    {
      label: 'Avg handle time',
      value: avgHandleTime === null ? '—' : formatSecsToClock(ahtAnimated),
      sub: 'per answered call',
    },
    {
      label: 'On queue agents',
      value: String(Math.round(onlineAgentsAnimated)),
      sub: `of ${agentRows.length} active`,
    },
    {
      label: 'On a call now',
      value: agentsOnCallPct === null ? '—' : `${Math.round(onCallAnimated)}%`,
      sub: 'of agents on queue',
    },
  ];

  // The wallboard mirrors the KPI band and the live queue table on a dark,
  // room-facing full-screen layout, so it reads from the same live sources.
  const wallboardTiles: WallboardTile[] = [
    {
      key: 'waiting',
      label: 'Waiting',
      value: String(waitingCalls.length),
      warn: waitingCalls.length > 5,
    },
    {
      key: 'longest',
      label: 'Longest wait',
      value: '00:00',
      timerStart: longestWaitTimestamp,
      warn: longestWaitSecs > 120,
    },
    {
      key: 'sl',
      label: 'Service level',
      value: serviceLevel.percent === null ? '—' : `${Math.round(serviceLevel.percent)}%`,
      warn: serviceLevelBand(serviceLevel.percent, serviceLevel.targetPercent) === 'bad',
      good: serviceLevelBand(serviceLevel.percent, serviceLevel.targetPercent) === 'good',
    },
    { key: 'answered', label: 'Answered today', value: String(totals.answered) },
    {
      key: 'abandon',
      label: 'Abandon rate',
      value: abandonRate === null ? '—' : `${Math.round(abandonRate)}%`,
      warn: abandonRate !== null && abandonRate > 5,
      good: abandonRate !== null && abandonRate <= 5,
    },
    {
      key: 'onqueue',
      label: 'On queue agents',
      value: String(onlineAgentsCount),
    },
  ];

  const wallboardQueues: WallboardQueueRow[] = queues.map((queue: any) => {
    const queueCalls = activeQueueCalls.filter((call: any) =>
      isMonitoringCallForForwardValue(call, queue.uuid),
    );
    const queueWaiting = queueCalls.filter((call: any) => call?.status === 'waiting');
    const queueLongest = queueWaiting.reduce((longest: any, call: any) => {
      if (!longest) return call;
      const callTimestamp = getMonitoringCallTimestamp(call) ?? Infinity;
      const longestTimestamp = getMonitoringCallTimestamp(longest) ?? Infinity;
      return callTimestamp < longestTimestamp ? call : longest;
    }, null);
    const nameKey = String(queue.name || '').toLowerCase();
    const liveStats = liveQueueStatsByName[nameKey];
    const sla = liveSlaByName[nameKey];
    return {
      uuid: queue.uuid,
      name: queue.name,
      waiting: queueWaiting.length,
      longestWaitTimestamp: queueLongest ? getMonitoringCallTimestamp(queueLongest) : null,
      sla: typeof sla === 'number' ? sla : null,
      handledToday: liveStats ? liveStats.totalCalls : null,
    };
  });

  return (
    // `mcm-page` scopes the shared console design system (stat tiles, panels,
    // buttons). PerfStatCard renders `.stat`, which is defined only inside
    // this scope, so without the wrapper every card on every tab loses its
    // styling entirely.
    //
    // Its base rule also swaps in its own typeface, which would leave this
    // page reading differently from the rest of the app — so the font is
    // handed back to the app's own while everything else is kept.
    <section
      className="mcm-page"
      style={
        {
          fontFamily: 'inherit',
          fontSize: 'inherit',
          lineHeight: 'inherit',
          // `--sans` and `--mono` are what the design system's own rules read
          // (`.num` puts every stat value in a monospace face, which turned
          // text values like a queue name into typewriter text). Pointing both
          // at the app's own stack keeps the layout while restoring the
          // typography; `.num` still gets its tabular figures.
          '--sans': 'inherit',
          '--mono': 'inherit',
          // The design system pins the page and scrolls one inner pane, which
          // left the tab content scrolling inside a short box. The whole page
          // scrolls as one instead.
          overflowY: 'auto',
        } as React.CSSProperties
      }
    >
      {/* The header row draws from three sources — the app's own date dropdown,
          the design system's chips and its buttons — each with a different
          control height and border colour, which is what made the row look
          unsettled. This puts them on one baseline. */}
      <style>{`
        .mcm-page .perf-tbar {
          display:flex; align-items:center; gap:10px 16px;
          flex-wrap:wrap; margin-bottom:0;
        }
        .mcm-page .perf-tbar-group {
          display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-width:0;
        }
        .mcm-page .perf-tbar-end { margin-left:auto; }
        .mcm-page .perf-tbar .fchip,
        .mcm-page .perf-tbar .btn.sm { height:36px; border-radius:9px; }
        /* the date dropdown ships its own grey border — align it to the tokens */
        .mcm-page .perf-tbar input,
        .mcm-page .perf-tbar select,
        .mcm-page .perf-tbar [role="combobox"] { border-color:var(--line); }
      `}</style>

      <div className="page-bar">
        {/* The views moved into the area rail, the way the console navigates
            Performance — a strip here as well would be a second row of the
            same navigation. The rail links through `?view=`, which is what
            `activeTab` reads. */}
        {/* This row is the whole page header now, so it carries the filters on
            the left and status plus actions on the right. The controls come
            from three places (the app's date dropdown, the design system's
            chips, its buttons) at three different heights — `perf-tbar` below
            settles them onto one baseline. */}
        <div className="tbar perf-tbar">
          <div className="perf-tbar-group">
            <DateDropdown dropdownVal={dropdownVal} setDropdownVal={setDropdownVal} />
            <span className="fchip">Division: All</span>
            <span className="fchip">Media: All</span>
          </div>

          <div className="perf-tbar-group perf-tbar-end">
            <span className="fchip live">
              <span className="dot green pulsing" />
              Live — updates every 2s
            </span>
            {/* The page header that used to carry these was removed; keeping
                the actions here so the wallboard stays reachable. */}
            <button type="button" className="btn ghost sm" onClick={() => setIsWallboardOpen(true)}>
              Wallboard
            </button>
            <button
              type="button"
              className="btn primary sm"
              onClick={() => {
                setActiveTab('dashboards');
                setSelectedQueueUuid(null);
              }}
            >
              Boards
            </button>
          </div>
        </div>
      </div>

      {SHOW_KPI_HEADER_TABS.has(activeTab) &&
        !(activeTab === 'queues-activity' && selectedQueueUuid) && (
          <div className="page-band">
            <p className="page-note">
              Waiting, Longest wait, Service level, On queue agents and On a call now are live right
              now. Answered, Abandon rate and Avg handle time cover the selected date range.
            </p>
            {/* The design system's auto-fit grid left the 8th tile alone on a
              second row with the container's divider colour showing through as
              a large grey block. Fixed column counts divide the 8 evenly. */}
            <style>{`
            .mcm-page .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
            @media (min-width: 700px) {
              .mcm-page .kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); }
            }
            @media (min-width: 1500px) {
              .mcm-page .kpis { grid-template-columns: repeat(8, minmax(0, 1fr)); }
            }
          `}</style>
            <div className="kpis">
              {kpis.map((kpi) => (
                <div key={kpi.label} className="kpi">
                  <div className="k">{kpi.label}</div>
                  <div className={`v num ${KPI_TONE_STYLES[kpi.tone || 'default']}`.trim()}>
                    {kpi.value}
                  </div>
                  {kpi.sub && <div className="d">{kpi.sub}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

      {/* Flows in the page's own scroll rather than being a separate scroll pane. */}
      <div style={{ flex: 'none' }}>
        {activeTab === 'queues-activity' && (
          <QueuesActivityTab
            queues={queues}
            activeQueueCalls={activeQueueCalls}
            queueStatsByUuid={queueStatsByUuid}
            liveSlaByName={liveSlaByName}
            liveQueueStatsByName={liveQueueStatsByName}
            cdrByQueueUuid={cdrByQueueUuid}
            isCdrSampled={isCdrSampled}
            usersOnlineStatus={usersOnlineStatus || []}
            isLoading={isQueuesLoading}
            selectedQueueUuid={selectedQueueUuid}
            setSelectedQueueUuid={setSelectedQueueUuid}
            callbacksWaitingCount={callbacksWaitingCount}
            callbacksByQueueUuid={callbacksByQueueUuid}
          />
        )}
        {activeTab === 'campaign-activity' && <CampaignActivityTab selectedRange={selectedRange} />}
        {activeTab === 'agents' && (
          <AgentsTab
            agentRows={agentRows}
            usersOnlineStatus={usersOnlineStatus || []}
            activeQueueCalls={activeQueueCalls}
            queues={queues}
            isLoading={isAgentsLoading}
            selectedRange={selectedRange}
          />
        )}
        {activeTab === 'interactions' && <InteractionsTab selectedRange={selectedRange} />}
        {activeTab === 'flows' && <FlowsTab selectedRange={selectedRange} />}
        {activeTab === 'dashboards' && <DashboardsTab />}
        {activeTab === 'live-interactions' && <LiveInteractionsTab />}
        {activeTab === 'callbacks' && <CallbacksTab />}
        {activeTab === 'speech-text' && <SpeechTextTab />}
        {activeTab === 'reports' && <ReportsTab selectedRange={selectedRange} />}

        {/* The rail's "Wallboard" used to open a different screen entirely
            (LiveDashboard, a legacy page that re-covered Calls/Agents/
            Callbacks in a less-audited form) than the actual room-facing
            Wallboard reachable from the header button below. Same component
            either way now, so there is one Wallboard, not two. */}
        {activeTab === 'live-wallboard' && (
          <Wallboard
            tiles={wallboardTiles}
            queues={wallboardQueues}
            onClose={() => setActiveTab(DEFAULT_VIEW)}
          />
        )}

        {/* The remaining wallboards predate the console language and bring
            their own layout, so they get a plain scroll container. */}
        {activeTab === 'ai-wallboard' && (
          <div className="dash-legacy">
            <AiWallboard />
          </div>
        )}
        {activeTab === 'call-queue' && (
          <div className="dash-legacy">
            <div className="p-3">
              <CallQueueContent />
            </div>
          </div>
        )}
        {activeTab === 'video-dashboard' && (
          <div className="dash-legacy">
            <VideoDashboard />
          </div>
        )}
      </div>

      {isWallboardOpen && (
        <Wallboard
          tiles={wallboardTiles}
          queues={wallboardQueues}
          onClose={() => setIsWallboardOpen(false)}
        />
      )}
    </section>
  );
};

export default Performance;
