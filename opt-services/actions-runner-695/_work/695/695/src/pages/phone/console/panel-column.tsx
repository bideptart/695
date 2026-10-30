import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getEnv } from '@/lib/utils';
import type { DialpadSession } from '@/context/dialpad-context';
import type { ConsoleCallRow } from './call-list-column';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import { Ic } from './icons';
import type { ConsoleCallState } from './use-console-call';
import { useCopilotAsk } from './use-copilot-ask';
import { useCopilotContext, useCopilotSuggestions } from './copilot-client';
import SummaryPane from './panes/summary-pane';
import TranscriptPane from './panes/transcript-pane';
import NotesPane from './panes/notes-pane';
import HistoryPane from './panes/history-pane';
import ContactPane from './panes/contact-pane';
import MessagesPane from './panes/messages-pane';
import CrmPane from './panes/crm-pane';
import Turn from './panes/turn';
import {
  buildBrief,
  buildCards,
  buildSayNext,
  sentimentColor,
  SUGGESTED_QUESTIONS,
  type ConsoleTurn,
  type CopilotCard,
} from './copilot-adapter';

type PanelTab =
  | 'copilot'
  | 'summary'
  | 'transcript'
  | 'notes'
  | 'history'
  | 'contact'
  | 'crm'
  | 'messages';
type WorkspaceTab = PanelTab | 'record';

/* Tab set and order follow the owner's "MCM Phone Workspace22" prototype
   (Customer 360 · Copilot · CRM · Notes · Messages); the console's own
   Transcript, History and Summary tabs stay because they carry real stored
   data the prototype keeps elsewhere. */
const TABS: { id: PanelTab; label: string; ai?: boolean }[] = [
  { id: 'contact', label: 'Customer 360' },
  { id: 'copilot', label: 'Copilot', ai: true },
  { id: 'crm', label: 'CRM' },
  { id: 'notes', label: 'Notes' },
  { id: 'messages', label: 'Messages' },
  { id: 'transcript', label: 'Transcript' },
  { id: 'history', label: 'History' },
  { id: 'summary', label: 'Summary' },
];

const TAB_ICON: Partial<Record<PanelTab, import('./icons').ConsoleIconName>> = {
  summary: 'list',
  transcript: 'transcript',
  notes: 'note',
  history: 'clock',
  contact: 'user',
  crm: 'target',
  messages: 'send',
};

type Props = {
  state: ConsoleCallState;
  session: DialpadSession | null;
  turns: ConsoleTurn[];
  sentiment: number;
  talk: number;
  checklist: boolean[];
  selectedNumber?: string;
  selectedCall?: ConsoleCallRow | null;
  /** The one call inside the selected row that the panel should describe. */
  selectedLeg?: any;
  panelRequest?: { tab: 'transcript' | 'notes'; leg?: any; at: number } | null;
  /** A row picked in History, Recordings or Voicemails: shown as the first
      tab of the workspace, opened whenever a new row is picked. */
  record?: { key: string; label: string; content: ReactNode } | null;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
};

/* ---------------------------------------------------------------- meters ---- */

const Meters = ({
  sentiment,
  talk,
  checklist,
}: {
  sentiment: number;
  talk: number;
  checklist: boolean[];
}) => {
  const done = checklist.filter(Boolean).length;
  return (
    <div className="meters">
      <div className="meter">
        <div className="k">Customer sentiment</div>
        <div className="v num" style={{ color: sentimentColor(sentiment) }}>
          {sentiment > 0 ? '+' : ''}
          {sentiment}
        </div>
        <div className="bar">
          <i style={{ width: `${Math.abs(sentiment)}%`, background: sentimentColor(sentiment) }} />
        </div>
      </div>
      <div className="meter">
        <div className="k">Your talk ratio</div>
        <div className="v num">{talk}%</div>
        <div className="bar">
          <i
            style={{ width: `${talk}%`, background: talk > 55 ? 'var(--warn)' : 'var(--accent)' }}
          />
        </div>
      </div>
      <div className="meter">
        <div className="k">Checklist</div>
        <div className="v num">
          {done}
          <span style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 600 }}>
            /{checklist.length}
          </span>
        </div>
        <div className="bar">
          <i style={{ width: `${(done / checklist.length) * 100}%`, background: 'var(--live)' }} />
        </div>
      </div>
    </div>
  );
};

/* ----------------------------------------------------------------- cards ---- */

const Card = ({ card }: { card: CopilotCard }) => (
  <div
    className={`aicard ${card.level === 'crit' ? 'critc' : card.level === 'warn' ? 'warnc' : ''}`}
  >
    <div className="ac-head">
      <span className="ac-kind">
        {card.level ? <Ic n="alert" size={12} /> : <Ic n="spark" size={12} fill />} {card.title}
      </span>
      <span
        className={`src ${card.source === 'live' ? 'live' : card.source === 'stub' ? '' : 'ai'}`}
        style={{ marginLeft: 'auto' }}
      >
        {card.src}
      </span>
    </div>
    <div className="ac-body" dangerouslySetInnerHTML={{ __html: card.body }} />
  </div>
);

/* -------------------------------------------------------------- ask dock ---- */

const AskDock = ({ session }: { session: DialpadSession | null }) => {
  const {
    ask,
    askDisabledReason,
    contextSummary,
    messages,
    canAsk,
  } = useCopilotAsk(session);
  const [text, setText] = useState('');

  const send = (value: string) => {
    if (!value.trim() || !canAsk) return;
    ask(value);
    setText('');
  };

  return (
    <>
      {/* Only once something has been asked: an empty answers area took half
          the pane and pushed the Copilot message up against the tabs. */}
      {messages.length ? (
        <div className="pscroll" style={{ borderTop: '1px solid var(--line)' }}>
          {messages.map((m, i) => (
            <div className="qa" key={i}>
              {m.role === 'q' ? (
                <div className="bub-q">{m.text}</div>
              ) : m.pending ? (
                <div className="bub-a">
                  <span className="typing">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              ) : (
                <div className="bub-a">{m.text}</div>
              )}
            </div>
          ))}
        </div>
      ) : null}
      <div className="askdock">
        <div className="scope">
          <span className="scopebtn">Answers from this call</span>
        </div>
        <div className="askrow">
          <textarea
            rows={1}
            placeholder={
              canAsk
                  ? 'Ask the Copilot about this call…'
                  : askDisabledReason || 'Available once a call is connected'
            }
            value={text}
            disabled={!canAsk}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
          />
          <button
            type="button"
            className="sendbtn"
            aria-label="Ask"
            disabled={!canAsk}
            onClick={() => send(text)}
          >
            <Ic n="send" size={17} />
          </button>
        </div>
        {canAsk && contextSummary ? (
          <div className="ask-context">
            <Ic n="merge" size={10} />
            Sending with this call: {contextSummary.hasContact ? 'contact record' : 'number only'}
            {contextSummary.turns
              ? ` · last ${contextSummary.turns} turns`
              : ' · no transcript yet'}
          </div>
        ) : null}
        {!messages.length && canAsk ? (
          <div className="suggests">
            {SUGGESTED_QUESTIONS.map((s) => (
              <button type="button" className="sugg" key={s} onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
};

/* ----------------------------------------------------------------- panes ---- */

const CopilotPane = ({
  state,
  session,
  turns,
  sentiment,
  talk,
  checklist,
  selectedCall,
  selectedLeg,
  onGoTab,
}: Props & { onGoTab?: (tab: PanelTab) => void }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [briefOpen, setBriefOpen] = useState(true);
  // Live copilot output wins; the derived cards remain the fallback until the
  // backend worker is shipped (see copilot-client.ts).
  const live = useCopilotSuggestions(session);
  const liveBrief = useCopilotContext(session);

  const derivedCards = useMemo(
    () => buildCards(session, turns, checklist),
    [session, turns, checklist],
  );
  const derivedSayNext = useMemo(() => buildSayNext(turns, checklist), [turns, checklist]);
  const cards = live.cards.length ? live.cards : derivedCards;
  const sayNext = live.sayNext || derivedSayNext;
  const brief = useMemo(() => liveBrief || buildBrief(session), [liveBrief, session]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [turns.length, cards.length]);

  /* What "Selected call" describes.
     A row in the list stands for EVERY call to a number, so its own figures are
     the latest call's. Click one of the calls in the middle column and the
     panel follows it instead — before this, opening any leg of a 92-call group
     still showed 52:17, the group's calls added together, which read as a
     single 52-minute conversation that never happened. */
  const callFacts = useMemo(() => {
    const legDirection = String(selectedLeg?.direction || '').toLowerCase();
    const asLabel = (value: string) =>
      value === 'out' || value === 'outbound'
        ? 'Outbound'
        : value === 'miss' || value === 'missed'
          ? 'Missed'
          : 'Inbound';

    if (selectedLeg) {
      return {
        direction: asLabel(legDirection || selectedLeg?.dir || ''),
        when: selectedLeg.when || '—',
        duration: selectedLeg.duration || '—',
        by: String(selectedLeg.by || '').replace(/^—$/, ''),
        status: selectedLeg.outcomeLabel || '—',
        reason: selectedLeg.outcomeDetail || '—',
        statusTone: selectedLeg.outcomeTone || 'neu',
      };
    }

    return {
      direction: asLabel(selectedCall?.direction || ''),
      when: selectedCall?.time || '—',
      duration: selectedCall?.duration || '—',
      by: '',
      status: selectedCall?.outcomeLabel || '—',
      reason: selectedCall?.outcomeDetail || '—',
      statusTone: selectedCall?.outcomeTone || 'neu',
    };
  }, [selectedLeg, selectedCall]);

  if (state === 'idle') {
    return (
      <>
        <div className="pscroll">
          {selectedCall ? (
            // a past call is open in the stage — show what we know about it
            // rather than an empty "armed" state
            <>
              <div className="card card-pad">
                <div className="sect-title" style={{ marginBottom: 10 }}>
                  <Ic n="clock" size={13} /> Selected call
                </div>
                <div className="kv">
                  <span className="k">Contact</span>
                  <span className="v">{selectedCall.name}</span>
                </div>
                <div className="kv">
                  <span className="k">Number</span>
                  <span className="v num">
                    <NumberWithFlag number={selectedCall.number} />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">Direction</span>
                  <span className="v">{callFacts.direction}</span>
                </div>
                <div className="kv">
                  <span className="k">Status</span>
                  <span className="v">
                    <span className={`tag ${callFacts.statusTone}`}>{callFacts.status}</span>
                  </span>
                </div>
                <div className="kv">
                  <span className="k">Result</span>
                  <span className="v">{callFacts.reason}</span>
                </div>
                <div className="kv">
                  <span className="k">When</span>
                  <span className="v">{callFacts.when}</span>
                </div>
                <div className="kv">
                  <span className="k">Duration</span>
                  <span className="v num">{callFacts.duration}</span>
                </div>
                {callFacts.by ? (
                  <div className="kv">
                    <span className="k">
                      {callFacts.direction === 'Outbound' ? 'Called by' : 'Received by'}
                    </span>
                    <span className="v">{callFacts.by}</span>
                  </div>
                ) : null}
                {/* Says plainly which of the group's calls these facts describe,
                    so nobody reads one call's length as the group's. */}
                {selectedCall.callCount > 1 ? (
                  <div className="kv">
                    <span className="k">Calls</span>
                    <span className="v">
                      {selectedLeg
                        ? `1 of ${selectedCall.callCount} calls`
                        : `${selectedCall.callCount} calls · showing the latest`}
                    </span>
                  </div>
                ) : null}
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="mini" onClick={() => onGoTab?.('transcript')}>
                  <Ic n="book" size={12} />
                  Transcript
                </button>
                <button type="button" className="mini" onClick={() => onGoTab?.('notes')}>
                  <Ic n="note" size={12} />
                  Notes
                </button>
                <button type="button" className="mini" onClick={() => onGoTab?.('history')}>
                  <Ic n="clock" size={12} />
                  All calls with this number
                </button>
              </div>

              <div className="aicard">
                <div className="ac-head">
                  <span className="ac-kind">
                    <Ic n="spark" size={12} fill /> Copilot
                  </span>
                  <span className="src" style={{ marginLeft: 'auto' }}>
                    live calls only
                  </span>
                </div>
                <div className="ac-body">
                  Ask Copilot works while you are on a call. For this past call, the stored
                  transcript and notes are in the tabs above.
                </div>
              </div>
            </>
          ) : (
            <div className="empty">
              <Ic n="spark" size={30} fill />
              {String(getEnv().VITE_AI_SOCKET_URL || '').trim() ? (
                <p>
                  <strong style={{ color: 'var(--ink)' }}>Copilot is armed.</strong>
                  <br />
                  It transcribes as soon as a call connects, and you can ask it about the call
                  while you are on it.
                </p>
              ) : (
                <p>
                  {/* Transcripts run through the phone system; only proactive suggestions need the AI socket. */}
                  <strong style={{ color: 'var(--ink)' }}>Live transcript appears during a call.</strong>
                    <br />
                    When transcription is on for your account, the transcript shows here once the
                    call connects. Proactive suggestions are not switched on yet. You can still ask
                    Copilot about the call below.
                </p>
              )}
            </div>
          )}
        </div>
        <AskDock session={session} />
      </>
    );
  }

  return (
    <>
      {state === 'active' || state === 'wrapup' ? (
        <Meters sentiment={sentiment} talk={talk} checklist={checklist} />
      ) : null}
      <div className="pscroll" ref={scrollRef}>
        <div className={`brief ${briefOpen ? '' : 'closed'}`}>
          <button type="button" className="brief-head" onClick={() => setBriefOpen((v) => !v)}>
            <span className="ac-kind" style={{ color: 'var(--accent-ink)' }}>
              <Ic n="user" size={12} /> Customer brief
            </span>
            <span className="brief-chev">
              <Ic n="chev" size={14} />
            </span>
          </button>
          <div className="brief-body">
            {brief.map((row) => (
              <div className="brow" key={row.k}>
                <div className="bk">
                  {row.k}
                  <span className={`src ${row.source === 'live' ? 'live' : ''}`}>{row.src}</span>
                </div>
                <div className="bv" dangerouslySetInnerHTML={{ __html: row.v }} />
              </div>
            ))}
          </div>
        </div>

        {state === 'incoming' || state === 'dialing' ? (
          <div className="aicard">
            <div className="ac-head">
              <span className="ac-kind">
                <Ic n="spark" size={12} fill /> Transcript
              </span>
              <span className="src" style={{ marginLeft: 'auto' }}>
                ASR · standing by
              </span>
            </div>
            <div className="ac-body">
              Streaming starts when media connects. Everything above came from stored platform data
              — no audio has been processed yet.
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span className="eyebrow">Live transcript</span>
              <span className={`tag ${turns.length ? 'pos' : 'neu'}`}>
                {session?.transcriptionHasStarted === 'start'
                  ? 'streaming'
                  : turns.length
                    ? 'ended'
                    : 'not started'}
              </span>
            </div>
            {turns.length ? (
              turns.filter((t) => !t.isSummary).map((t) => <Turn key={t.id} turn={t} />)
            ) : (
              <div className="empty" style={{ padding: '18px 0' }}>
                <Ic n="mic" size={28} />
                <p>
                  No transcript yet. Start transcription from the call controls if it did not begin
                  automatically.
                </p>
              </div>
            )}
            {cards.map((c) => (
              <Card card={c} key={c.id} />
            ))}
            {sayNext && state === 'active' ? (
              <div className="saynext">
                <div className="ac-head">
                  <span className="ac-kind">
                    <Ic n="spark" size={12} fill /> Say this next
                  </span>
                  <span className="src ai" style={{ marginLeft: 'auto' }}>
                    {sayNext.src}
                  </span>
                </div>
                <div className="q">{sayNext.text}</div>
              </div>
            ) : null}
          </>
        )}
      </div>
      <AskDock session={session} />
    </>
  );
};

/* ----------------------------------------------------------------- panel ---- */

const PanelColumn = (props: Props) => {
  const [tab, setTab] = useState<WorkspaceTab>('copilot');
  const { state, session, turns, record } = props;

  /* A newly picked row opens on its own details; closing it goes back to
     the tab that was open before. */
  const recordKey = record?.key || '';
  const beforeRecord = useRef<PanelTab>('copilot');
  useEffect(() => {
    if (recordKey) {
      setTab((current) => {
        if (current !== 'record') beforeRecord.current = current;
        return 'record';
      });
    } else {
      setTab((current) => (current === 'record' ? beforeRecord.current : current));
    }
  }, [recordKey]);

  // Follow the call the way the artifact does: copilot while live, recap after.
  const requestAt = props.panelRequest?.at;
  useEffect(() => {
    if (requestAt && props.panelRequest?.tab) setTab(props.panelRequest.tab);
  }, [requestAt]);

  const prevState = useRef<ConsoleCallState>(state);
  useEffect(() => {
    if (prevState.current !== 'wrapup' && state === 'wrapup') setTab('summary');
    if (prevState.current === 'idle' && (state === 'incoming' || state === 'dialing')) {
      setTab('copilot');
    }
    prevState.current = state;
  }, [state]);

  const counts: Partial<Record<PanelTab, number>> = { copilot: turns.length || 0 };

  /* A call between two of the company's own extensions has no customer on
     the other end for any of these tabs to say anything useful about, and —
     as these panes wire up to real transcription/AI services — no reason to
     spend on one. Checked against both a live session's remote party and a
     past call's number, the same way the rest of the console already tells
     an internal call apart (see dialpad-connected-screen.tsx and friends). */
  const isInternalCall = useMemo(() => {
    const liveTarget = String(
      (session as any)?.remoteNumber || (session as any)?.extension || '',
    ).trim();
    const pastTarget = String(props.selectedCall?.number || '').trim();
    /* A stored transcript is a fact about the call, not a live AI service: a
       voicemail left by a colleague (5 Sep 2026) has one, and hiding the
       panel for "internal" would hide it. */
    const hasStoredTranscript = Boolean(
      (props.selectedLeg as any)?.transcriptUrl ||
        (props.selectedLeg as any)?.transcript_file ||
        (props.selectedCall as any)?.transcript_file,
    );
    if (hasStoredTranscript) return false;
    return isExtensionDialTarget(liveTarget) || isExtensionDialTarget(pastTarget);
  }, [session, props.selectedCall, props.selectedLeg]);

  return (
    <div className="col panel-col">
      <div className="panel">
        <div className="panel-tabs" role="tablist" aria-label="Workspace">
          {record ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'record'}
              className={`ptab record-tab ${tab === 'record' ? 'on' : ''}`}
              onClick={() => setTab('record')}
            >
              <Ic n="phone" size={12} />
              {record.label}
            </button>
          ) : null}
          {TABS.map((t) => (
            <button
              type="button"
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`ptab ${t.ai ? 'ai-tab' : ''} ${tab === t.id ? 'on' : ''}`}
              disabled={isInternalCall}
              onClick={() => setTab(t.id)}
            >
              {t.ai ? <Ic n="spark" size={12} fill /> : TAB_ICON[t.id] ? <Ic n={TAB_ICON[t.id]!} size={12} /> : null}
              {t.label}
              {t.id === 'copilot' && state === 'active' ? <span className="lv">LIVE</span> : null}
              {counts[t.id] ? <span className="cnt">{counts[t.id]}</span> : null}
            </button>
          ))}
          {props.onToggleFullscreen ? (
            <button
              type="button"
              className="ws-full-btn"
              aria-pressed={Boolean(props.fullscreen)}
              aria-label={props.fullscreen ? 'Exit full screen' : 'Full screen workspace'}
              title={props.fullscreen ? 'Exit full screen (Esc)' : 'Full screen workspace'}
              onClick={props.onToggleFullscreen}
            >
              <Ic n={props.fullscreen ? 'shrink' : 'expand'} size={15} />
            </button>
          ) : null}
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {tab === 'record' && record ? (
            /* A past call's own record is a fact about the call, not an AI
               product, so it stays open for internal calls too. */
            <div className="ppane on record-pane">
              <div className="pscroll">{record.content}</div>
            </div>
          ) : isInternalCall ? (
            <div className="ppane on" style={{ position: 'relative' }}>
              <div
                aria-hidden
                style={{
                  position: 'absolute',
                  inset: 0,
                  filter: 'blur(6px)',
                  opacity: 0.5,
                  pointerEvents: 'none',
                  padding: 16,
                }}
              >
                <div className="card card-pad" style={{ marginBottom: 10 }}>
                  <div className="kv">
                    <span className="k">Contact</span>
                    <span className="v">████████</span>
                  </div>
                  <div className="kv">
                    <span className="k">Summary</span>
                    <span className="v">████████████████</span>
                  </div>
                  <div className="kv">
                    <span className="k">Transcript</span>
                    <span className="v">████████████</span>
                  </div>
                </div>
              </div>
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  height: '100%',
                  padding: 24,
                  textAlign: 'center',
                }}
              >
                <Ic n="shield" size={22} />
                <strong style={{ color: 'var(--ink)' }}>Internal call</strong>
                <p style={{ color: 'var(--muted)', maxWidth: 280, margin: 0 }}>
                  Copilot, summaries, transcripts and notes aren't generated for calls between
                  your own extensions.
                </p>
              </div>
            </div>
          ) : (
            <div className="ppane on">
              {tab === 'copilot' ? <CopilotPane {...props} onGoTab={setTab} /> : null}
              {tab === 'summary' ? (
                <SummaryPane
                  state={state}
                  session={session}
                  turns={turns}
                  sentiment={props.sentiment}
                  talk={props.talk}
                  checklist={props.checklist}
                  selectedCall={props.selectedCall}
                />
              ) : null}
              {tab === 'transcript' ? (
                <TranscriptPane
                  session={session}
                  turns={turns}
                  selectedCall={props.selectedCall}
                  legOverride={props.panelRequest?.leg}
                />
              ) : null}
              {tab === 'notes' ? (
                <NotesPane
                  session={session}
                  selectedCall={props.selectedCall}
                  focusRequestAt={
                    props.panelRequest?.tab === 'notes' ? props.panelRequest.at : undefined
                  }
                />
              ) : null}
              {tab === 'history' ? (
                <HistoryPane
                  session={session}
                  selectedCall={props.selectedCall}
                  selectedNumber={props.selectedNumber}
                />
              ) : null}
              {tab === 'contact' ? (
                <ContactPane
                  session={session}
                  selectedCall={props.selectedCall}
                  turns={turns}
                  onOpenHistory={() => setTab('history')}
                />
              ) : null}
              {tab === 'messages' ? (
                <MessagesPane session={session} selectedCall={props.selectedCall} />
              ) : null}
              {tab === 'crm' ? (
                <CrmPane session={session} selectedCall={props.selectedCall} />
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PanelColumn;
