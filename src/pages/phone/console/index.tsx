import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/hooks/use-user';
import DialpadTranscriptManager from '@/components/dialpad/components/dialpad-transcript-manager';
import { ConsoleIconSprite, Ic, type ConsoleIconName } from './icons';
import CallListColumn, { type ConsoleCallRow, type ConsoleLogSource } from './call-list-column';
import ParkedCallsList from './parked-calls-list';
import { useSocketEvents } from '@/hooks/use-socket-events';
import StageColumn from './stage-column';
import PanelColumn from './panel-column';
import CallRecord from './call-record';
import ConferenceRecord from './conference-record';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useConsoleCall } from './use-console-call';
import { useCallLogRefresh } from './use-call-log-refresh';
import { useCallerName } from './use-caller-name';
import { checklistState, scoreSentiment, talkRatio, toConsoleTurns } from './copilot-adapter';
import './console.css';
import './console-polish.css';
import './console-incall.css';
import './console-redesign.css';
import './console-interactions.css';

/* The dialer card's tabs, after the phone prototype. Keypad and Active Call
   are two views of the one stage; History, Recordings and Voicemails are the
   call log's three sources. Parked is the company's park lot, kept with the
   phone as in Dialpad's line inbox. */
type LeftTab = 'keypad' | 'active' | 'history' | 'recordings' | 'voicemails' | 'parked';
const LEFT_TABS: { id: LeftTab; label: string; icon: ConsoleIconName; source?: ConsoleLogSource }[] = [
  { id: 'keypad', label: 'Keypad', icon: 'grid' },
  { id: 'active', label: 'Active Call', icon: 'phone' },
  { id: 'history', label: 'History', icon: 'clock', source: 'call' },
  { id: 'recordings', label: 'Recordings', icon: 'rec', source: 'recording' },
  { id: 'voicemails', label: 'Voicemails', icon: 'vm', source: 'voicemail' },
  { id: 'parked', label: 'Parked', icon: 'park' },
];
const RECORD_LABEL: Record<ConsoleLogSource, string> = {
  call: 'Call details',
  recording: 'Recording details',
  voicemail: 'Voicemail details',
};

/**
 * MCM Unified Console — phone console.
 *
 * Layout, states and surfaces follow the "MCM Unified Console" design artifact:
 * a three-zone console (call list │ softphone stage │ intelligence panel) with
 * the call lifecycle idle → incoming/dialing → active → wrap-up.
 *
 * Everything on screen is driven by the platform: the stage is bound to the
 * real jssip session in DialpadContext, the call list to the call-log API, the
 * transcript to the speech service, notes/dispositions/history to the same
 * endpoints the dialpad uses. The parts with no service behind them yet live
 * in `copilot-adapter.ts` and label themselves as such.
 */
const PhoneConsole = () => {
  const { user } = useUser();
  const { dialpad, session, state, secs, wrapupRemaining, endWrapup } = useConsoleCall();

  /* A call placed from this page did not show up in the list beside it until
     the query happened to refetch. This watches for hangup and refreshes. */
  const pendingCalls = useCallLogRefresh();
  const [selectedCall, setSelectedCall] = useState<ConsoleCallRow | null>(null);
  /* A row stands for every call to a number; this is the one call inside it the
     panel should describe. Cleared whenever the row changes, so the panel never
     shows a leg from the group you just left. */
  const [selectedLeg, setSelectedLeg] = useState<any>(null);
  /* The open tab is kept in the address (?view=history), so a refresh comes
     back to the same tab instead of dropping the agent on the keypad. Active
     Call only makes sense with a call, so without one it falls back. */
  const viewFromUrl = (() => {
    const view = new URLSearchParams(window.location.search).get('view');
    return LEFT_TABS.find((t) => t.id === view)?.id ?? null;
  })();
  const [logSource, setLogSource] = useState<ConsoleLogSource>(
    () => LEFT_TABS.find((t) => t.id === viewFromUrl)?.source ?? 'call',
  );
  const [leftTab, setLeftTab] = useState<LeftTab>(() =>
    viewFromUrl && !(viewFromUrl === 'active' && state === 'idle')
      ? viewFromUrl
      : state === 'idle'
        ? 'keypad'
        : 'active',
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('view') === leftTab) return;
    url.searchParams.set('view', leftTab);
    window.history.replaceState(window.history.state, '', url);
  }, [leftTab]);
  const { socketEventsManager } = useSocketEvents();
  /* Which of the stage's two views was last on screen. The stage stays
     mounted under every tab, so a park, merge or transfer in flight is not
     lost when the agent looks at History mid-call. */
  const stageView: 'keypad' | 'active' = leftTab === 'keypad' ? 'keypad' : 'active';
  const [fullscreen, setFullscreen] = useState(false);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const { features } = useCompanyFeatures();
  const canSeeRecordings = Boolean(
    features?.plan_features?.advance_call_management?.access?.RECORDING,
  );
  // A request from the stage to open a specific panel tab. `at` makes repeat
  // requests focus the composer even when the same tab is already selected.
  const [panelRequest, setPanelRequest] = useState<{
    tab: 'transcript' | 'notes';
    leg?: any;
    at: number;
  } | null>(null);

  /* A call that starts, rings in, or ends into wrap-up brings the Active
     Call tab forward; nothing else moves the agent between tabs. */
  const prevState = useRef(state);
  useEffect(() => {
    const before = prevState.current;
    prevState.current = state;
    if (before === state) return;
    if (state === 'incoming' || state === 'dialing' || state === 'wrapup') setLeftTab('active');
    else if (state === 'active' && before === 'idle') setLeftTab('active');
  }, [state]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const clearSelection = useCallback(() => {
    setSelectedCall(null);
    setSelectedLeg(null);
    setPanelRequest(null);
  }, []);

  const openTab = (next: LeftTab) => {
    const meta = LEFT_TABS.find((t) => t.id === next);
    if (meta?.source && meta.source !== logSource) {
      setLogSource(meta.source);
      clearSelection();
    }
    setLeftTab(next);
  };

  /* The list refetches when cdr-ingest publishes a completed call. Keep the
     already-open conversation on that freshly returned row too; otherwise the
     left column can say 16 calls while the middle column remains frozen at 15. */
  const refreshSelectedCall = useCallback((row: ConsoleCallRow) => {
    setSelectedCall(row);
    setSelectedLeg(null);
    setPanelRequest(null);
  }, []);

  const agentName =
    `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim() || 'You';

  /* Transcript rows are labelled with who spoke, so they need the resolved
     name too — otherwise every turn from the colleague at ext 7242 reads
     "Unknown". */
  const { callerName } = useCallerName();
  const turns = useMemo(
    () => toConsoleTurns(session?.transcriptionMessages, agentName, callerName(session)),
    [session?.transcriptionMessages, agentName, session, callerName],
  );

  const spoken = useMemo(() => turns.filter((t) => !t.isSummary), [turns]);
  const sentiment = useMemo(() => scoreSentiment(spoken), [spoken]);
  const talk = useMemo(() => talkRatio(spoken), [spoken]);
  const checklist = useMemo(() => checklistState(spoken), [spoken]);

  const liveCall = state !== 'idle';
  const listTab = leftTab === 'history' || leftTab === 'recordings' || leftTab === 'voicemails';
  const parkedTab = leftTab === 'parked';
  const tabs = LEFT_TABS.filter((t) => t.id !== 'recordings' || canSeeRecordings);

  return (
    <div className={`mcm-console pc-redesign${fullscreen ? ' ws-full' : ''}`}>
      <ConsoleIconSprite />
      {/* Headless. It relays transcript socket messages onto the session and
          auto-starts transcription per the user's settings. Normally mounted by
          the Dialpad component, but DialpadGlobalOverlay renders nothing on
          /phone — without this the console's live transcript would stay empty
          on the one page that shows it. */}
      <DialpadTranscriptManager />
      <div className="phone-grid pc-grid" ref={workspaceRef}>
        <section className="pc-phone" aria-label="Phone" hidden={fullscreen}>
          <div className="pc-tabs" role="tablist" aria-label="Phone">
            {tabs.map((t) => (
              <button
                type="button"
                key={t.id}
                role="tab"
                aria-selected={leftTab === t.id}
                className={`pc-tab${leftTab === t.id ? ' on' : ''}`}
                title={t.id === 'active' && liveCall ? 'A call is in progress' : undefined}
                onClick={() => openTab(t.id)}
              >
                <Ic n={t.icon} size={16} />
                <span>{t.label}</span>
                {t.id === 'active' && liveCall ? <i className="pc-tab-ping" aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
          <div className={`pc-tabbody${listTab || parkedTab ? ' is-list' : ''}`}>
            <div className="pc-pane" hidden={listTab || parkedTab}>
              <StageColumn
                state={state}
                session={session}
                secs={secs}
                dialpad={dialpad}
                turns={spoken}
                allTurns={turns}
                sentiment={sentiment}
                checklist={checklist}
                onEndWrapup={endWrapup}
                wrapupRemaining={wrapupRemaining}
                onOpenNotes={() => setPanelRequest({ tab: 'notes', at: Date.now() })}
                view={stageView}
                onShowKeypad={() => setLeftTab('keypad')}
                onShowActive={() => setLeftTab('active')}
              />
            </div>
            <div className="pc-pane" hidden={!parkedTab}>
              {parkedTab ? (
                <ParkedCallsList
                  socketEventsManager={socketEventsManager}
                  ownExtension={String(user?.user_info?.extension || '').trim()}
                />
              ) : null}
            </div>
            <div className="pc-pane" hidden={!listTab}>
              <CallListColumn
                variant="tab"
                selectedId={selectedCall?.id || null}
                selectedCall={selectedCall}
                onSelectedRefresh={refreshSelectedCall}
                onSelect={(row) => {
                  setSelectedCall(row);
                  setSelectedLeg(null);
                  setPanelRequest(null);
                  /* One column on a phone: the details open below the list,
                     so bring them into view, as the prototype does. */
                  if (window.matchMedia?.('(max-width: 979px)').matches) {
                    window.setTimeout(() => {
                      workspaceRef.current
                        ?.querySelector('.panel-col')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 60);
                  }
                }}
                source={logSource}
                onSourceChange={(next) => {
                  setLogSource(next);
                  clearSelection();
                }}
                liveNumber={session?.remoteNumber}
                pendingCalls={pendingCalls}
              />
            </div>
          </div>
        </section>
        <PanelColumn
          state={state}
          session={session}
          turns={turns}
          sentiment={sentiment}
          talk={talk}
          checklist={checklist}
          selectedNumber={selectedCall?.number}
          selectedCall={selectedCall}
          selectedLeg={selectedLeg}
          panelRequest={panelRequest}
          fullscreen={fullscreen}
          onToggleFullscreen={() => setFullscreen((on) => !on)}
          record={
            selectedCall
              ? {
                  key: selectedCall.id,
                  label: selectedCall.conference ? 'Conference details' : RECORD_LABEL[logSource],
                  content: selectedCall.conference ? (
                    <ConferenceRecord
                      row={selectedCall}
                      onBack={clearSelection}
                      onOpenPerson={(row) => {
                        setSelectedCall(row);
                        setSelectedLeg(null);
                        setPanelRequest(null);
                      }}
                    />
                  ) : (
                    <CallRecord
                      row={selectedCall}
                      onBack={clearSelection}
                      onOpenTranscript={(leg) =>
                        setPanelRequest({ tab: 'transcript', leg, at: Date.now() })
                      }
                      onSelectLeg={setSelectedLeg}
                    />
                  ),
                }
              : null
          }
        />
      </div>
    </div>
  );
};

export default PhoneConsole;
