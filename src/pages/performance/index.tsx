import { useState, type ReactNode } from 'react';
import { useSearchParamManager } from '@/hooks/use-search-params';
import { PERFORMANCE_VIEWS } from '@/components/custom/nav-areas';
import DateDropdown from '@/components/custom/date-dropdown';
import { DateFilterTypes, handleDate } from '@/components/custom/date-dropdown/constant';
import Timer from '@/components/timer';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { describeTargets, serviceLevelBand, slaTone } from '@/lib/queue-series';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { TooltipProvider } from '@/components/ui/tooltip';
import InfoTip from './info-tip';
import QueuesActivityTab from './queues-activity-tab';
import QueuesPage from './queues';
import AgentsPage from './agents';
import CampaignActivityTab from './campaign-activity-tab';
import InteractionsTab from './interactions-tab';
import DashboardsTab from './dashboards-tab';
import LiveInteractionsTab from './live-interactions-tab';
import FlowsTab from './flows-tab';
import CallbacksTab from './callbacks-tab';
import SpeechTextTab from './speech-text-tab';
import ReportsTab from './reports-tab';
import { formatSecsToClock } from './format';
import AnimatedNumber from './animated-number';
import '@/components/mcm/mcm-page.css';
import '@/components/mcm/analytics-report-shell.css';
import './perf-kpis.css';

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
  const activeView = PERFORMANCE_VIEWS.find((view) => view.key === activeTab);
  const activeViewTitle = `${activeView?.label || 'Analytics'} analytics`;
  const setActiveTab = (key: string) => setParam({ view: key });
  const [selectedQueueUuid, setSelectedQueueUuid] = useState<string | null>(null);
  const [dropdownVal, setDropdownVal] = useState(() => ({
    value: handleDate('Today'),
    date_type: 'Today',
    dateOptions: DateFilterTypes,
  }));
  const selectedRange = dropdownVal.value;

  // Queues, agents and the headline figures come from the shared live hook so
  // Home and Performance can never disagree about them. Everything below is
  // this page's own presentation of them.
  const live = useLiveContactCentre(selectedRange);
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
  } = live;

  /* The Queues overview is its own full page now ("Queue performance"), with
     its own header, range picker and view switch; the shared toolbar and KPI
     band stay for every other view and for one queue's detail. */
  const isQueuesOverview = activeTab === 'queues-activity' && !selectedQueueUuid;
  /* Views rebuilt as full pages carry their own header (title, range, view
     switch), so the shared toolbar is not drawn above them. */
  const hasOwnHeader = isQueuesOverview || activeTab === 'agents';


  /* The figures follow the date picker, so their captions say which range. */
  const rangeType = String(dropdownVal.date_type || '');
  const rangeWord =
    rangeType === 'Today' ? 'today' : rangeType === 'Yesterday' ? 'yesterday' : 'in this range';
  const rangeLabel = rangeType || 'Selected range';

  /* A caller holding longer than the queues' answer target has already missed
     it. This used to flag "breaching" only after a fixed 120 s, so a caller at
     90 s on a 20 s goal read "within target". */
  const goalSecs = describeTargets(
    queues.map((queue: any) => ({
      percent: queue?.target?.percent ?? null,
      seconds: queue?.target?.seconds ?? null,
    })),
  ).seconds;
  const isWaiting = Boolean(longestWaitTimestamp);
  const waitOverGoal = isWaiting && goalSecs !== null && longestWaitSecs > goalSecs;
  const slBand = serviceLevelBand(serviceLevel.percent, serviceLevel.targetPercent);
  const onCallCount =
    agentsOnCallPct === null ? 0 : Math.round((agentsOnCallPct / 100) * onlineAgentsCount);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const kpis: {
    key: string;
    label: string;
    icon: McmIconName;
    live: boolean;
    value: ReactNode;
    sub?: ReactNode;
    tone?: 'default' | 'success' | 'warning' | 'danger';
    hint: string;
    view?: string;
    viewName?: string;
  }[] = [
    {
      key: 'waiting',
      label: 'Waiting',
      icon: 'users',
      live: true,
      value: <AnimatedNumber value={waitingCalls.length} />,
      sub: `across ${plural(queues.length, 'queue', 'queues')}`,
      tone: waitingCalls.length > 0 ? 'warning' : 'default',
      hint: 'Callers on hold in a queue right now, waiting for someone to answer.',
      view: 'live-interactions',
      viewName: 'Live',
    },
    {
      key: 'longest',
      label: 'Longest wait',
      icon: 'clock',
      live: true,
      value: isWaiting ? <Timer startTime={longestWaitTimestamp} /> : '—',
      sub: !isWaiting
        ? 'nobody waiting'
        : goalSecs === null
          ? 'waiting now'
          : waitOverGoal
            ? `past the ${goalSecs} s answer goal`
            : `within the ${goalSecs} s answer goal`,
      tone: waitOverGoal ? 'danger' : 'default',
      hint: 'How long the caller who has been on hold the longest has waited so far.',
      view: 'live-interactions',
      viewName: 'Live',
    },
    {
      key: 'sl',
      label: 'Service level',
      icon: 'target',
      live: false,
      value:
        serviceLevel.percent === null ? (
          '—'
        ) : (
          <AnimatedNumber value={serviceLevel.percent} format={(n) => `${Math.round(n)}%`} />
        ),
      /* The real goal: one line when every queue asks for the same thing,
         "per-queue targets" when they do not. Never a fixed number. The words
         "below goal" carry the state too, so it is not colour alone. */
      sub:
        serviceLevel.percent === null
          ? `goal ${serviceLevel.targetText}`
          : slBand === 'bad'
            ? `below goal · ${serviceLevel.targetText}`
            : `goal ${serviceLevel.targetText}`,
      tone: slaTone(serviceLevel.percent, serviceLevel.targetPercent),
      hint: 'Share of queue calls answered within the target seconds. Abandoned calls count against it.',
      view: 'reports',
      viewName: 'Reports',
    },
    {
      key: 'answered',
      label: 'Answered',
      icon: 'check',
      live: false,
      value: <AnimatedNumber value={totals.answered} />,
      sub: `of ${plural(callStats.totalCalls, 'call', 'calls')} ${rangeWord}`,
      hint: 'Calls somebody picked up, out of every call in the selected range.',
      view: 'interactions',
      viewName: 'Calls',
    },
    {
      key: 'abandon',
      label: 'Abandon rate',
      icon: 'miss',
      live: false,
      value:
        abandonRate === null ? (
          '—'
        ) : (
          <AnimatedNumber value={abandonRate} format={(n) => `${Math.round(n)}%`} />
        ),
      sub:
        abandonRate === null
          ? `no calls ${rangeWord}`
          : `${callStats.missedCalls} missed${abandonRate > 5 ? ' · above 5%' : ''}`,
      tone: abandonRate !== null && abandonRate > 5 ? 'danger' : 'default',
      hint: 'Calls that ended before anyone answered, as a share of all calls. Above 5% is worth a look.',
      view: 'interactions',
      viewName: 'Calls',
    },
    {
      key: 'aht',
      label: 'Avg handle time',
      icon: 'headset',
      live: false,
      value:
        avgHandleTime === null ? (
          '—'
        ) : (
          <AnimatedNumber value={avgHandleTime} format={formatSecsToClock} />
        ),
      sub: avgHandleTime === null ? `no answered calls ${rangeWord}` : 'per answered call',
      hint: 'How long an answered call lasted, on average.',
      view: 'agents',
      viewName: 'Agents',
    },
    {
      key: 'online',
      label: 'Online now',
      icon: 'user',
      live: true,
      value: <AnimatedNumber value={onlineAgentsCount} />,
      sub: `of ${plural(agentRows.length, 'person', 'people')}`,
      hint: 'People signed in to the app right now.',
      view: 'agents',
      viewName: 'Agents',
    },
    {
      key: 'oncall',
      label: 'On a call now',
      icon: 'phone',
      live: true,
      value:
        agentsOnCallPct === null ? (
          '—'
        ) : (
          <AnimatedNumber value={agentsOnCallPct} format={(n) => `${Math.round(n)}%`} />
        ),
      /* Divided by everyone online, not only queue members - the caption used
         to say "of agents on queue", which is not what the figure measures. */
      sub:
        agentsOnCallPct === null
          ? 'nobody online'
          : `${onCallCount} of ${plural(onlineAgentsCount, 'person', 'people')} online`,
      hint: 'The share of people online who are on a queue call right now.',
      view: 'live-interactions',
      viewName: 'Live',
    },
  ];


  return (
    // One provider for every hover explanation on every tab (see `info-tip.tsx`).
    // The shared `Tooltip` wrapper carries a provider of its own, which is fine
    // for the odd one-off but would mean one more context per tip in tables
    // that redraw on live socket traffic. The tips below use the Radix root
    // directly and share this one.
    //
    // `mcm-page` scopes the shared console design system (stat tiles, panels,
    // buttons). PerfStatCard renders `.stat`, which is defined only inside
    // this scope, so without the wrapper every card on every tab loses its
    // styling entirely.
    //
    // Its base rule also swaps in its own typeface, which would leave this
    // page reading differently from the rest of the app — so the font is
    // handed back to the app's own while everything else is kept.
    <TooltipProvider delayDuration={120} skipDelayDuration={300}>
    <section
      className="mcm-page analytics-standard"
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

      <McmIconSprite />
      {!hasOwnHeader ? (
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
        <div className="analytics-standard__heading">
          <h1>{activeViewTitle}</h1>
          <p className="analytics-standard__meta">
            <span className="analytics-standard__dot" aria-hidden="true" />
            Live status · report totals follow the selected range
          </p>
          <p className="analytics-standard__hint">Hover a tile’s icon for what its figure means</p>
        </div>
        <div className="tbar perf-tbar">
          <div className="perf-tbar-group">
            {/* "Division: All" and "Media: All" sat here as chips that looked
                like filters but did nothing - there are no divisions, and every
                queue is voice. Removed rather than left pretending. */}
            <DateDropdown dropdownVal={dropdownVal} setDropdownVal={setDropdownVal} />
          </div>

          <div className="perf-tbar-group perf-tbar-end">
            {/* Not every figure refreshes every 2 s (the call-log totals run
                every 15 s), so the chip says "Live" and the tip says how. */}
            <InfoTip
              side="bottom"
              tip="Live figures update within seconds. Call-log totals refresh every 15 seconds."
            >
              <span className="fchip live" tabIndex={0}>
                <span className="dot green pulsing" />
                Live
              </span>
            </InfoTip>
            {/* The page header that used to carry these was removed; keeping
                the actions here so the wallboard stays reachable. */}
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
      ) : null}

      {SHOW_KPI_HEADER_TABS.has(activeTab) &&
        !isQueuesOverview &&
        !(activeTab === 'queues-activity' && selectedQueueUuid) && (
          <div className="page-band pk-band">
            {/* Which figures are live and which follow the date picker used to
                be a paragraph to read first; each tile now carries its own
                marker, and this line is the key to them. */}
            <div className="pk-key">
              <span className="pk-tag is-live">
                <i aria-hidden="true" />
                Live now
              </span>
              <span className="pk-tag is-range">
                <Ic n="cal" size={12} />
                {rangeLabel}
              </span>
              <span className="pk-key-note">Hover the icon for what a figure means · click to open it</span>
            </div>
            <div className="pk-grid">
              {kpis.map((kpi) => (
                    <button
                      key={kpi.key}
                      type="button"
                      className={`pk tone-${kpi.tone || 'default'}`}
                      onClick={() => {
                        if (kpi.view) setActiveTab(kpi.view);
                      }}
                    >
                      <span className="pk-head">
                        {/* On the icon, not the whole card - see queues/index.tsx. */}
                        <InfoTip tip={`${kpi.hint}${kpi.viewName ? ` Click to open ${kpi.viewName}.` : ''}`}>
                          <span className="pk-icon has-tip">
                            <Ic n={kpi.icon} size={15} />
                          </span>
                        </InfoTip>
                        <span className="pk-k">{kpi.label}</span>
                        <span
                          className={`pk-when ${kpi.live ? 'is-live' : 'is-range'}`}
                          aria-label={kpi.live ? 'live now' : rangeLabel}
                        >
                          {kpi.live ? <i /> : <Ic n="cal" size={11} />}
                        </span>
                      </span>
                      <span className={`pk-v num ${KPI_TONE_STYLES[kpi.tone || 'default']}`.trim()}>
                        {kpi.value}
                      </span>
                      {kpi.sub ? <span className="pk-d">{kpi.sub}</span> : null}
                      {kpi.viewName ? <span className="sr-only">. Opens {kpi.viewName}</span> : null}
                    </button>
              ))}
            </div>
          </div>
        )}

      {/* Flows in the page's own scroll rather than being a separate scroll pane. */}
      <div className="analytics-standard__content" style={{ flex: 'none' }}>
        {isQueuesOverview ? (
          <QueuesPage
            live={live}
            dropdownVal={dropdownVal}
            setDropdownVal={setDropdownVal}
            onOpenQueue={setSelectedQueueUuid}
            onView={setActiveTab}
          />
        ) : null}
        {activeTab === 'queues-activity' && selectedQueueUuid && (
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
            rangeWord={rangeWord}
            onOpenView={setActiveTab}
          />
        )}
        {activeTab === 'campaign-activity' && <CampaignActivityTab selectedRange={selectedRange} />}
        {activeTab === 'agents' && (
          <AgentsPage
            agentRows={agentRows}
            usersOnlineStatus={usersOnlineStatus || []}
            activeQueueCalls={activeQueueCalls}
            queues={queues}
            isLoading={isAgentsLoading}
            dropdownVal={dropdownVal}
            setDropdownVal={setDropdownVal}
            onView={setActiveTab}
          />
        )}
        {activeTab === 'interactions' && <InteractionsTab selectedRange={selectedRange} />}
        {activeTab === 'flows' && <FlowsTab selectedRange={selectedRange} />}
        {activeTab === 'dashboards' && <DashboardsTab />}
        {activeTab === 'live-interactions' && <LiveInteractionsTab />}
        {activeTab === 'callbacks' && <CallbacksTab />}
        {activeTab === 'speech-text' && <SpeechTextTab />}
        {activeTab === 'reports' && <ReportsTab selectedRange={selectedRange} />}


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

    </section>
    </TooltipProvider>
  );
};

export default Performance;
