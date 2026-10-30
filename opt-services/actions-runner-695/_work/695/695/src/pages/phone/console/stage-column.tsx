import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useJoinCalls } from './use-join-calls';
import { lineHealth } from './copilot-adapter';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import DialpadEndedScreen from '@/components/dialpad/components/dialpad-ended-screen';
import DialpadConferenceMembersList from '@/components/dialpad/components/dialpad-conference-members-list';
import DialpadMaxiScriptSidebar from '@/components/dialpad/components/dialpad-maxi-script-sidebar';
import { useDialpadCallerIdOptions } from '@/hooks/use-dialpad-caller-id-options';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useContactBook, useContactSuggestions } from '@/hooks/use-contact-suggestions';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { recordingControlState, willThisCallRecord } from '@/lib/recording-policy';
import { groupLiveSessions } from '@/lib/console-live-session-groups';
import { getHeaderFirstValue } from '@/components/dialpad/session-display';
import { getDialpadSessionState } from '@/components/dialpad/session-status';
import { buildConferenceMergePayload } from '@/components/dialpad/utils/merge-payload';
import NumberWithFlag from '@/components/custom/number-with-flag';
import type { DialpadSession } from '@/context/dialpad-context';
import { Ic } from './icons';
import { KEYPAD_KEYS } from './keypad-keys';
import CountryCodePicker from './country-code-picker';
import ContactsPicker from './contacts-picker';
import type { ConsoleIconName } from './icons';
import { useConsoleDialer } from './dial-number';
import { useCallerName } from './use-caller-name';
import ParkedCallsStrip, { type ParkedCall } from './parked-calls-strip';
import CallParkPanel from './call-park-panel';
import ConferenceParticipants from './conference-participants';
import AddParticipant from './add-participant';
import TransferPanel from './transfer-panel';
import TranslatePanel from './translate-panel';
import { useCallTranslation } from './use-call-translation';
import LiveSummaryCard from './live-summary-card';
import CsatWrapupCard from './csat-wrapup-card';
import { isTerminalSession, mmss, sessionSeconds, type ConsoleCallState } from './use-console-call';
import { usePhoneAccess } from '@/lib/phone-access';
import {
  buildEnrichment,
  CHECKLIST,
  initialsOf,
  isNumberLike,
  type ConsoleTurn,
} from './copilot-adapter';

/* Mirrors dialpad-transcript-manager.tsx's own helper of the same name - the
   Park control needs the same call id the transcript path uses to name the
   call to the switch, and it isn't exported from that file. */
const getSessionSipCallId = (session: DialpadSession | null | undefined): string => {
  if (!session) return '';
  return String(
    session?.liveCallData?.sip_call_id ||
      getHeaderFirstValue(session?.headers, 'x-cid') ||
      getHeaderFirstValue(session?.headers, 'call-id') ||
      '',
  ).trim();
};
const parkNumberKey = (value: unknown) => String(value || '').replace(/\D/g, '');

/* ------------------------------------------------------------- dial guard ---
 * The dialler field doubles as a directory search, so it holds whatever was
 * typed — including a name like "Helo". That string used to be handed straight
 * to the SIP stack, which tried to place a call to it. One rule, used by both
 * the Call button and the Enter key.
 * -------------------------------------------------------------------------- */

/** null when `target` is dialable, otherwise why it is not. */
export const dialTargetIssue = (raw: unknown): string | null => {
  const target = String(raw ?? '').trim();
  if (!target) return 'Type a number to call.';
  if (/[a-z]/i.test(target)) {
    return 'That looks like a name. Pick someone from the suggestions, or type a number.';
  }
  // *67, #31 and friends are feature codes, not short numbers.
  if (/^[*#]\d+$/.test(target)) return null;
  if (target.replace(/\D/g, '').length < 3) {
    return 'That is too short to dial — extensions are at least 3 digits.';
  }
  return null;
};

const KEYS = KEYPAD_KEYS;
/* How soon after Merge one leg ending (and the other staying up) is read as
   the merge having happened. */
const LOCAL_MERGE_WINDOW_MS = 20_000;

type StageProps = {
  state: ConsoleCallState;
  session: DialpadSession | null;
  secs: number;
  dialpad: ReturnType<typeof import('@/hooks/use-dialpad').useDialpad>;
  turns: ConsoleTurn[];
  checklist: boolean[];
  onEndWrapup: () => void;
  wrapupRemaining: number;
  onOpenNotes: () => void;
  /** Transcript turns including the ASR's summary turns, for the live-summary
      card (plain `turns` is already filtered to spoken turns). */
  allTurns?: ConsoleTurn[];
  /** The same derived sentiment score the panel's meters use. */
  sentiment?: number;
  /** Which tab of the dialer card is showing: the keypad or the call. A past
      call picked from History/Recordings/Voicemails opens in the workspace. */
  view: 'keypad' | 'active';
  onShowKeypad: () => void;
  onShowActive: () => void;
};

/* ---------------------------------------------------------------- caller ---- */

const CallerBlock = ({
  session,
  state,
  secs,
}: {
  session: DialpadSession | null;
  state: ConsoleCallState;
  secs: number;
}) => {
  const { callerName } = useCallerName();
  const name = callerName(session);
  /* The label comes from the shared reader, not from the console's own idea of
     the state. `state` collapses every outgoing call to 'dialing' the moment it
     is created (use-console-call: `direction === 'outgoing'` is enough), so
     labelling that "Ringing" told the agent the far end was alerting before we
     had heard anything back from it — often before the call had left the switch.

     getDialpadSessionState only says "Ringing" once a real 180 has arrived
     (session.hasAlerting), and says "Calling" until then. Keeping the console on
     the same reader as the dialpad means the two surfaces cannot drift apart
     again, which is how this diverged in the first place. */
  const shared = getDialpadSessionState(session);
  const pill =
    state === 'incoming'
      ? { cls: 'ringing', label: shared.label }
      : state === 'dialing'
        ? { cls: 'ringing', label: shared.label }
        : state === 'wrapup'
          ? { cls: 'wrap', label: 'Wrap-up' }
          : session?.isOnHold
            ? { cls: 'held', label: 'On hold' }
            : { cls: 'live', label: 'Connected' };

  const contact = session?.contactInfo;
  const queue = session?.queueMetaData?.response;
  /* The number the other side sees. On a campaign call it is the campaign's
     number (sent as X-CallerId), which used to be invisible here while the
     idle screen kept showing the agent's own default. */
  const { user } = useUser();
  /* Same source as the idle chip, so a person calling from a company number
     (no number of their own) sees that number here rather than a blank. */
  const { defaultCallerIdOption } = useDialpadCallerIdOptions();

  /* The company rule, because recording is not the person's decision alone.
     A company rule that is applied and locked overrides them, and this screen
     used to have no idea such a rule existed — see the header of
     src/lib/recording-policy.ts for the call this got wrong on 20 Sep 2026. */
  const { data: companyDefaults = null } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    refetchOnWindowFocus: false,
  });

  /* Resolved the way the switch resolves it, not the way this screen used to
     guess. `session.isRecording` is browser-local state that only the manual
     Record button sets, so on its own it reads "Off" for every automatically
     recorded call, forever. It is still OR-ed in: a person can start an
     on-demand recording on a call that is not recorded automatically. */
  const recordingState = willThisCallRecord({
    companyRecording: (companyDefaults?.settings as any)?.recording,
    /* Always absent today: site_policy_sections has no rows on any of the 82
       tenants. Passed explicitly so the day an office policy exists, this
       screen honours it without another change. */
    officeRecording: (user as any)?.site_settings?.recording ?? null,
    userRecording: (user as any)?.settings?.recording,
    direction: session?.direction === 'incoming' ? 'inbound' : 'outbound',
    manuallyRecording: Boolean(session?.isRecording),
  });
  const recordingControl = recordingControlState({
    policy: recordingState,
    sessionRecording: Boolean(session?.isRecording),
    sessionLocked: Boolean(session?.recordingLocked),
    pending: session?.recordingPending || null,
  });
  const shownAs =
    session?.direction === 'incoming'
      ? ''
      : getHeaderFirstValue(session?.headers, 'x-callerid') ||
        String(
          (session?.extraHeaders || [])
            .find((header) => String(header || '').trim().toLowerCase().startsWith('x-callerid:'))
            ?.split(':')
            .slice(1)
            .join(':') || '',
        ).trim() ||
        String(session?.campaignMetaData?.response?.callerId?.[0] || '') ||
        String(user?.user_info?.caller_id || '') ||
        String(defaultCallerIdOption?.number || '');

  return (
    <div className="card">
      <div className="caller">
        <div className="caller-av">
          {(isNumberLike(name) ? '' : initialsOf(name)) || <Ic n="user" size={22} />}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="caller-name">{name}</div>
          <div className="caller-num num">
            <NumberWithFlag number={session?.remoteNumber} />
            {contact?.company ? ` · ${contact.company}` : ''}
          </div>
        </div>
        <div className="caller-state">
          <span
            className={`state-pill ${pill.cls} ${state === 'incoming' || state === 'dialing' ? 'pulsing' : ''}`}
          >
            {state === 'active' && !session?.isOnHold ? <span className="dot green" /> : null}
            {pill.label}
          </span>
          {state === 'active' || state === 'wrapup' ? (
            <div className="timer num">{mmss(secs)}</div>
          ) : null}
        </div>
      </div>
      <div className="popstrip">
        <div className="popcell">
          <div className="k">Contact</div>
          <div className="v">{contact ? name : 'Not in contacts'}</div>
        </div>
        <div className="popcell">
          <div className="k">Company</div>
          <div className="v">{contact?.company || '—'}</div>
        </div>
        <div className="popcell">
          <div className="k">Queue</div>
          <div className="v">{queue?.name || '—'}</div>
        </div>
        <div className="popcell">
          <div className="k">Direction</div>
          <div className="v">{session?.direction === 'incoming' ? 'Inbound' : 'Outbound'}</div>
        </div>
        {shownAs ? (
          <div className="popcell">
            <div className="k">Shown as</div>
            <div className="v">
              <NumberWithFlag number={shownAs} />
            </div>
          </div>
        ) : null}
        <div className="popcell">
          <div className="k">Recording</div>
          <div
            className="v"
            style={{ color: recordingControl.recording ? 'var(--crit)' : undefined }}
            title={recordingControl.title}
          >
            {recordingControl.statusLabel}
            {recordingControl.recording && recordingControl.locked ? (
              <span className="mcm-field-note" style={{ marginLeft: 6 }}>
                by your company
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------- session switch ---- */

/**
 * Multiple concurrent calls. The dialpad overlay (which carries the platform's
 * own session switcher) renders nothing on /phone, so the console has to offer
 * this itself — otherwise a second inbound call while you are talking is
 * invisible and unanswerable on this page.
 */
const SessionStrip = ({
  sessions,
  activeId,
  onSwitch,
}: {
  sessions: DialpadSession[];
  activeId: string | null;
  onSwitch: (id: string) => void;
}) => {
  // Before the early return — hooks cannot sit behind a condition.
  const { callerName } = useCallerName();
  if (sessions.length < 2) return null;
  return (
    <div
      className="card card-pad"
      style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
    >
      <span className="eyebrow" style={{ marginRight: 2 }}>
        {sessions.length} calls
      </span>
      {sessions.map((s) => {
        const ringing = !s.hasAnswered;
        return (
          <button
            type="button"
            key={s.id}
            className={`chip ${activeId === s.id ? 'on' : ''}`}
            onClick={() => onSwitch(s.id)}
          >
            <span
              className={`dot ${ringing ? 'amber' : s.isOnHold ? 'red' : 'green'} ${ringing ? 'pulsing' : ''}`}
            />
            {callerName(s)}
            <span className="num" style={{ opacity: 0.7 }}>
              {ringing
                ? s.direction === 'incoming'
                  ? 'ringing'
                  : 'calling'
                : s.isOnHold
                  ? 'hold'
                  : 'live'}
            </span>
          </button>
        );
      })}
    </div>
  );
};

const copyText = (text: string) => {
  const value = String(text || '').trim();
  if (!value) return;
  navigator.clipboard?.writeText(value).then(
    () => toast.success('Number copied.'),
    () => toast.error('Could not copy the number.'),
  );
};

/** Each live leg stays visible while the agent consults or manages two calls.
 *  One call: the prototype's call card. Several: the call you are on, then
 *  the others under "calls on hold", each with its own controls. */
const LiveCallCards = ({
  sessions,
  activeId,
  dialpad,
  recording = false,
  merge,
}: {
  sessions: DialpadSession[];
  activeId: string | null;
  dialpad: StageProps['dialpad'];
  /** effective recording state of the active call (company rule included) */
  recording?: boolean;
  /** the bar's own Merge action, offered again beside the held calls */
  merge?: { label: string; disabled: boolean; title: string; onClick: () => void };
}) => {
  const { callerName } = useCallerName();
  if (!sessions.length) return null;
  const ordered = [...sessions].sort((a, b) => a.startedAt - b.startedAt);
  const solo = ordered.length === 1;
  const items = ordered.map((leg, index) => {
    const connected = Boolean(leg.hasAnswered);
    const held = Boolean(leg.isOnHold);
    const selected = leg.id === activeId;
    const name = callerName(leg);
    const status = !connected ? leg.direction === 'incoming' ? 'Ringing' : 'Calling' : held ? 'On hold' : selected ? 'You are speaking' : 'Connected';
    const tone = !connected ? 'ring' : held ? 'held' : 'live';
    const node = (
      <article
        className={`console-live-leg pc-leg ${solo ? 'solo' : selected ? 'lead' : 'other'} is-${tone}${selected ? ' selected' : ''}${connected ? ' connected' : ''}`}
        key={leg.id}
      >
        <div className="console-live-leg-identity">
          <span className="console-live-leg-avatar">
            {held && !solo ? <Ic n="pause" size={14} /> : (isNumberLike(name) ? '' : initialsOf(name)) || <Ic n="user" size={solo ? 20 : 16} />}
            {solo ? <span className={`pc-av-dot is-${tone}`} /> : null}
          </span>
          <span className="console-live-leg-name">
            {/* An unsaved number is its own title; it is not printed twice. */}
            <strong>{isNumberLike(name) ? <NumberWithFlag number={leg.remoteNumber || name} /> : name}</strong>
            <small>
              {isNumberLike(name) ? null : <NumberWithFlag number={leg.remoteNumber} />}
              {leg.remoteNumber ? (
                <button
                  type="button"
                  className="pc-copy"
                  aria-label={`Copy ${leg.remoteNumber}`}
                  title="Copy number"
                  onClick={() => copyText(leg.remoteNumber)}
                >
                  <Ic n="copy" size={12} />
                </button>
              ) : null}
              {solo ? null : (
                <span className="pc-leg-kind"> · {index === 0 ? 'Original call' : 'Added call'}</span>
              )}
            </small>
            {!solo ? (
              <span className="pc-leg-sub num">
                {mmss(sessionSeconds(leg))} · {status}
              </span>
            ) : null}
          </span>
          <span className={`console-live-leg-status${held ? ' held' : ''}`}>
            {status}
          </span>
          {solo ? (
            <span className="pc-solo-time">
              <b className="num" aria-label={`Call time ${mmss(sessionSeconds(leg))}`}>
                {mmss(sessionSeconds(leg))}
              </b>
              <span className={`pc-pill ${tone}`}>
                <i />
                {connected ? (held ? 'On hold' : 'Connected') : status}
              </span>
            </span>
          ) : null}
        </div>
        {solo ? (
          <dl className="pc-solo-facts">
            <div>
              <dt>Call type</dt>
              <dd>
                <Ic n={leg.direction === 'incoming' ? 'arrow-in' : 'arrow-out'} size={13} />
                {leg.direction === 'incoming' ? 'Inbound' : 'Outbound'}
              </dd>
            </div>
            <div>
              <dt>Started</dt>
              <dd className="num">
                {leg.connectedAt || leg.startedAt
                  ? new Date(leg.connectedAt || leg.startedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Not started'}
              </dd>
            </div>
            <div>
              <dt>Recording</dt>
              <dd className={recording ? 'is-rec' : ''}>
                {recording ? <i aria-hidden="true" /> : null}
                {recording ? 'Recording' : 'Not recording'}
              </dd>
            </div>
          </dl>
        ) : null}
        <div className="console-live-leg-actions">
          {!connected && leg.direction === 'incoming' ? (
            <button type="button" className="pc-act-main answer" onClick={() => dialpad.answerCall(leg.id)}>
              <Ic n="phone" size={13} />Answer this call
            </button>
          ) : <button
            type="button"
            className="pc-act-main"
            disabled={!connected}
            onClick={() =>
              held || !selected
                ? dialpad.switchActiveSession(leg.id)
                : dialpad.holdCall(leg.id)
            }
          >
            <Ic n={held || !selected ? 'swap' : 'pause'} size={13} />
            {held ? 'Resume this call' : selected ? 'Put on hold' : 'Switch to this call'}
          </button>}
          <button
            type="button"
            className={`pc-act-icon${leg.isMuted ? ' muted' : ''}`}
            disabled={!connected}
            aria-label={`${leg.isMuted ? 'Unmute' : 'Mute'} ${name}`}
            title={leg.isMuted ? 'Unmute' : 'Mute'}
            aria-pressed={Boolean(leg.isMuted)}
            onClick={() => leg.isMuted ? dialpad.unmuteCall(leg.id) : dialpad.muteCall(leg.id)}
          >
            <Ic n={leg.isMuted ? 'micoff' : 'mic'} size={14} />
            <span className="pc-act-text">{leg.isMuted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button
            type="button"
            className="danger pc-act-icon"
            aria-label={`${connected ? 'Hang up' : leg.direction === 'incoming' ? 'Decline' : 'Cancel'} ${name}`}
            title={connected ? 'Hang up this call' : leg.direction === 'incoming' ? 'Decline this call' : 'Cancel this call'}
            onClick={() => dialpad.endCall(leg.id)}
          >
            <Ic n="hangup" size={15} fill />
            <span className="pc-act-text">
              {connected ? 'Hang up this call' : leg.direction === 'incoming' ? 'Decline this call' : 'Cancel this call'}
            </span>
          </button>
        </div>
      </article>
    );
    return { id: leg.id, selected, held, node };
  });
  const lead = items.find((item) => item.selected) || items[items.length - 1];
  const rest = items.filter((item) => item !== lead);
  const allHeld = rest.every((item) => item.held);
  return (
    <section className={`console-live-calls pc-calls${solo ? ' solo' : ''}`} aria-label={ordered.length > 1 ? 'Manage both calls' : 'Current call'}>
      {lead.node}
      {rest.length ? (
        <div className="pc-held">
          <div className="pc-held-head">
            <span className="pc-held-ic" aria-hidden="true"><Ic n="pause" size={14} /></span>
            <span className="pc-held-title">
              <strong>
                {rest.length} {rest.length === 1 ? 'call' : 'calls'} {allHeld ? 'on hold' : 'waiting'}
              </strong>
              <small>Switch or merge with the active call</small>
            </span>
            {merge ? (
              <button type="button" className="pc-merge" disabled={merge.disabled} title={merge.title} onClick={merge.onClick}>
                <Ic n="users" size={14} />
                {merge.label}
              </button>
            ) : null}
          </div>
          {rest.map((item) => item.node)}
        </div>
      ) : null}
    </section>
  );
};

/* ------------------------------------------------------------ enrichment ---- */

const EnrichmentTicker = ({
  title,
  session,
}: {
  title: string;
  session: DialpadSession | null;
}) => {
  const { resolveName } = useCallerName();
  const rows = buildEnrichment(session, resolveName);
  return (
    <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="sect-title">
        <Ic n="merge" size={13} /> {title}
      </div>
      <div className="enrich">
        {rows.map((row) => (
          <div className={`erow ${row.done ? '' : 'pending'}`} key={row.k}>
            <span className={`edot ${row.done ? '' : 'wait'}`}>
              {row.done ? <Ic n="check" size={10} /> : null}
            </span>
            <span className="ek">{row.k}</span>
            <span className="ev">
              {row.v}
              <span
                className={`src ${row.source === 'live' ? 'live' : ''}`}
                style={{ marginLeft: 6 }}
              >
                {row.src}
              </span>
            </span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11, color: 'var(--ink-4)', lineHeight: 1.5 }}>
        Each row names the system it came from. Rows marked <strong>Not connected</strong> have no
        service behind them yet — nothing there is inferred.
      </div>
    </div>
  );
};

/* --------------------------------------------------------------- transfer ---- */

/* One row of the More sheet. A row, not a tile: these are the controls an agent
   reaches for rarely, so each one gets a sentence saying what it does rather
   than a two-word label they have to remember the meaning of. A row that does
   not apply is shown disabled WITH ITS REASON, never removed - the bar and this
   sheet must look the same on every call. */
const MoreRow = ({
  icon,
  label,
  hint,
  active,
  disabled,
  disabledHint,
  onClick,
}: {
  icon: ConsoleIconName;
  label: string;
  hint: string;
  active?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    className={`more-row${active ? ' on' : ''}`}
    disabled={disabled}
    title={disabled ? disabledHint : hint}
    onClick={onClick}
  >
    <span className="more-row-ic">
      <Ic n={icon} size={15} />
    </span>
    <span className="more-row-text">
      <span className="more-row-label">{label}</span>
      <span className="more-row-hint">{disabled && disabledHint ? disabledHint : hint}</span>
    </span>
  </button>
);

/* ------------------------------------------------------------------ stage ---- */

const StageColumn = ({
  state,
  session,
  secs,
  dialpad,
  turns,
  checklist,
  onEndWrapup,
  wrapupRemaining,
  onOpenNotes,
  allTurns,
  sentiment,
  view,
  onShowKeypad,
  onShowActive,
}: StageProps) => {
  const [dial, setDial] = useState('');
  const dialInputRef = useRef<HTMLInputElement>(null);
  const [transfer, setTransfer] = useState<null | { conference: boolean }>(null);
  const [dtmfOpen, setDtmfOpen] = useState(false);
  const [panel, setPanel] = useState<
    null | 'add-user' | 'members' | 'script' | 'more' | 'merge' | 'translate'
  >(null);
  /* Add (for a merge) and "Ask first" (for a transfer) share the same consult
     mechanism underneath; only the transfer wants the Complete / Cancel bar. */
  const [consultOrigin, setConsultOrigin] = useState<null | 'transfer' | 'add'>(null);
  const [mergePending, setMergePending] = useState(false);
  const [mergeUnconfirmed, setMergeUnconfirmed] = useState(false);
  const [parkPending, setParkPending] = useState<{
    sessionId: string;
    caller: string;
    remoteNumberKey: string;
    /** the slot the agent chose; '' when the switch was left to choose */
    slot: string;
    baselineRows: string[];
    expiresAt: number;
  } | null>(null);
  const [parkPanelOpen, setParkPanelOpen] = useState(false);
  const [parkError, setParkError] = useState<string | null>(null);
  const [observedParkedRows, setObservedParkedRows] = useState<ParkedCall[]>([]);
  const [parkRowsReady, setParkRowsReady] = useState(false);
  const handleParkRowsChange = useCallback((rows: ParkedCall[]) => {
    setObservedParkedRows(rows);
    setParkRowsReady(true);
  }, []);
  const mergeSendTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeAddPanel = useCallback(() => setPanel(null), []);
  const [showDone, setShowDone] = useState(false);
  /* Tones sent from the Keypad tab during a call, shown back to the agent. */
  const [tones, setTones] = useState('');
  const access = usePhoneAccess();
  const previousCallState = useRef(state);
  useEffect(() => {
    if (!dialpad.activeSpeakFirstTarget) setConsultOrigin(null);
  }, [dialpad.activeSpeakFirstTarget]);
  useEffect(() => {
    setTones('');
  }, [session?.id]);
  useEffect(() => {
    if (previousCallState.current === 'wrapup' && state === 'idle') setShowDone(true);
    if (state !== 'idle') setShowDone(false);
    previousCallState.current = state;
  }, [state]);
  const {
    callerIdOptions,
    defaultCallerIdOption,
    isCallerIdUpdating,
    updateCallerIdSelection,
  } = useDialpadCallerIdOptions();
  const [callerIdOpen, setCallerIdOpen] = useState(false);
  const { users } = useUsersDirectory();
  const { dial: dial2 } = useConsoleDialer();
  const { socketEventsManager } = useSocketEvents();
  const socketEventsManagerRef = useRef(socketEventsManager);
  socketEventsManagerRef.current = socketEventsManager;
  const { user } = useUser();
  const { callerName } = useCallerName();
  const { data: companyDefaults = null } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    refetchOnWindowFocus: false,
  });

  /* Add-and-join, and one-press merge. Lives here, above every early return,
     because the stage swaps to its dialing screen while the second call rings
     and anything held lower down is thrown away - see use-join-calls.ts. */
  const joinCalls = useJoinCalls({
    session,
    dialpad,
    socketEventsManager,
    conferenceOwner: String(
      user?.user_info?.extension || (user as any)?.sip_credentials?.extension || '',
    ).trim(),
  });
  const joiningLine = joinCalls.job
    ? joinCalls.job.kind === 'add' && joinCalls.job.phase === 'calling'
      ? `Calling ${joinCalls.job.name}. When they answer, press Merge into one call to join them.`
      : 'Joining your calls into one…'
    : null;

  // same resolution order the dialpad's maxi side panel uses
  const scriptId = String(
    session?.queueMetaData?.response?.script ||
      session?.campaignMetaData?.response?.script ||
      (session?.campaignMetaData as any)?.script ||
      session?.liveCallData?.scriptId ||
      session?.liveCallData?.script ||
      '',
  ).trim();

  const liveSessions = useMemo(
    () => Object.values(dialpad.sessions || {}).filter((s) => !isTerminalSession(s)),
    [dialpad.sessions],
  );
  const recordingPolicy = willThisCallRecord({
    companyRecording: (companyDefaults?.settings as any)?.recording,
    officeRecording: (user as any)?.site_settings?.recording ?? null,
    userRecording: (user as any)?.settings?.recording,
    direction: session?.direction === 'incoming' ? 'inbound' : 'outbound',
    manuallyRecording: Boolean(session?.isRecording),
  });
  const recordingControl = recordingControlState({
    policy: recordingPolicy,
    sessionRecording: Boolean(session?.isRecording),
    sessionLocked: Boolean(session?.recordingLocked),
    pending: session?.recordingPending || null,
  });
  const sessionsRef = useRef(dialpad.sessions);
  sessionsRef.current = dialpad.sessions;

  // The deployed park event is fire-and-forget. Confirmation is a new row from
  // the switch park lot for this call: in the slot the agent chose, or carrying
  // this caller's number. A local SIP leg ending alone is not enough: that can
  // also be a network failure and must not claim success.
  //
  // The number alone is not reliable. On a call the agent placed, the parked
  // leg is the outbound one and the switch reports the company's own caller ID
  // on it, so a park that worked was reported as unconfirmed.
  useEffect(() => {
    if (!parkPending) return;
    const baseline = new Set(parkPending.baselineRows);
    const confirmedRow = observedParkedRows.find((row) => {
      const rowKey = row.uuid || `slot:${row.slot}`;
      if (baseline.has(rowKey)) return false;
      if (parkPending.slot) return String(row.slot) === parkPending.slot;
      return (
        (Boolean(parkPending.remoteNumberKey) &&
          parkNumberKey(row.caller_number) === parkPending.remoteNumberKey) ||
        !sessionsRef.current?.[parkPending.sessionId] ||
        isTerminalSession(sessionsRef.current?.[parkPending.sessionId])
      );
    });
    if (confirmedRow) {
      toast.success(`${parkPending.caller} is parked on *${confirmedRow.slot}. Dial *${confirmedRow.slot} or press Pick up under Parked calls.`);
      setParkPending(null);
      setParkPanelOpen(false);
      return;
    }
    const remaining = Math.max(0, parkPending.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      const message = 'The call service did not confirm Park. Check the call and try again.';
      toast.error(message);
      setParkError(message);
      setParkPending(null);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [observedParkedRows, parkPending]);
  // The panel belongs to one live call: it closes when that call is gone.
  useEffect(() => {
    if (state !== 'active') setParkPanelOpen(false);
  }, [state]);
  const { conferenceSessions, independentSessions } = useMemo(
    () => groupLiveSessions(liveSessions),
    [liveSessions],
  );
  const hasConference = conferenceSessions.length > 0;
  const primaryConferenceSession =
    conferenceSessions.find((leg) => leg.id === session?.id) || conferenceSessions[0] || null;
  useEffect(() => {
    if (hasConference && consultOrigin === 'transfer') setConsultOrigin(null);
  }, [hasConference, consultOrigin]);
  useEffect(() => {
    if (liveSessions.length > 1 && !hasConference && panel === 'add-user') setPanel(null);
  }, [hasConference, liveSessions.length, panel]);
  useEffect(() => {
    if (hasConference || liveSessions.length < 2) {
      if (mergeSendTimeoutRef.current) {
        clearTimeout(mergeSendTimeoutRef.current);
        mergeSendTimeoutRef.current = null;
      }
      setMergePending(false);
      setMergeUnconfirmed(false);
    }
  }, [hasConference, liveSessions.length]);
  useEffect(() => () => {
    if (mergeSendTimeoutRef.current) clearTimeout(mergeSendTimeoutRef.current);
  }, []);
  useEffect(() => {
    if (!mergePending) return;
    const timeout = window.setTimeout(() => {
      setMergePending(false);
      setMergeUnconfirmed(true);
    }, 12000);
    return () => window.clearTimeout(timeout);
  }, [mergePending]);
  /* A participant who is not the host merging their other call into the
     conference they are in: the call manager answers on the tenant's socket
     room (2 Oct 2026). Only our own answer counts. The stage stops waiting at
     once and says why, instead of "Merge unconfirmed" twelve seconds later. */
  const myExtension = String(
    user?.user_info?.extension || (user as any)?.sip_credentials?.extension || '',
  ).trim();
  const unholdCallRef = useRef(dialpad.unholdCall);
  unholdCallRef.current = dialpad.unholdCall;
  useEffect(() => {
    if (!socketEventsManager || !myExtension) return;
    const timers: number[] = [];
    const onResult = (result: any) => {
      if (String(result?.requester_extension || '').trim() !== myExtension) return;
      setMergePending(false);
      setMergeUnconfirmed(false);
      if (!result?.ok) {
        toast.error(String(result?.reason || '').trim() || 'These calls could not be merged. Both calls are unchanged.');
        return;
      }
      toast.success('They are joining the conference.');
      /* The switch ends your own line to the person you added; the conference
         line you put on hold to call them is then the only call left, and is
         resumed. Never resumes anything while a second call is still up. */
      let tries = 0;
      const resumeHeldConferenceLine = () => {
        tries += 1;
        const live = Object.values(sessionsRef.current || {}).filter((leg) => !isTerminalSession(leg));
        if (live.length === 1) {
          if (live[0].isOnHold) unholdCallRef.current(live[0].id);
          return;
        }
        if (tries < 8) timers.push(window.setTimeout(resumeHeldConferenceLine, 1000));
      };
      timers.push(window.setTimeout(resumeHeldConferenceLine, 2500));
    };
    socketEventsManager.on('conference-merge-result', onResult);
    return () => {
      socketEventsManager.off('conference-merge-result', onResult);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [socketEventsManager, myExtension]);
  /* The two calls this page just asked the switch to merge, with who is on
     each. The switch's own conference update does not always reach this
     page or match these calls (5 Oct 2026, conference ac4a9550…_f8f588b8…),
     and then the page kept a plain "Live call" with the last person only.
     The merge itself leaves a clear trace here: one of the two calls is
     ended by the switch and the other stays up. When that happens soon
     after the request, the call that stays up is shown as the conference,
     with both people, until the switch's own roster replaces it
     (dialpad-context: a "local:" conference is always replaceable). */
  const localMergeRef = useRef<{
    ids: string[];
    at: number;
    people: { name: string; number: string; joined: number }[];
    /** one of the merged calls was being recorded on demand */
    wasRecording: boolean;
    /** when the earliest merged call connected */
    startedAt: number;
  } | null>(null);
  /* When each conference began, by the call that carries it: the earliest of
     the merged calls, not the call the switch kept (which can be the one
     added last - its clock made the conference look as if it restarted). */
  const [conferenceStartById, setConferenceStartById] = useState<Record<string, number>>({});
  const rememberMerge = useCallback(
    (legs: DialpadSession[]) => {
      localMergeRef.current = {
        ids: legs.map((leg) => leg.id),
        at: Date.now(),
        people: legs.map((leg) => ({
          name: callerName(leg),
          number: String(leg.remoteNumber || '').trim(),
          joined: leg.connectedAt || leg.startedAt || Date.now(),
        })),
        wasRecording: legs.some((leg) => Boolean(leg.isRecording) && !leg.recordingLocked),
        startedAt: Math.min(...legs.map((leg) => leg.connectedAt || leg.startedAt || Date.now())),
      };
    },
    [callerName],
  );
  useEffect(() => {
    const pending = localMergeRef.current;
    if (!pending) return;
    if (Date.now() - pending.at > LOCAL_MERGE_WINDOW_MS) {
      localMergeRef.current = null;
      return;
    }
    const all = dialpad.sessions || {};
    const stillUp = pending.ids.filter((id) => all[id] && !isTerminalSession(all[id]));
    if (stillUp.length !== 1) return;
    const keep = all[stillUp[0]];
    localMergeRef.current = null;
    console.info('[phone-conference] merge settled', {
      merged: pending.ids,
      stillUp: keep.id,
      conference: keep.conferenceData?.conference_id || null,
    });
    setConferenceStartById((current) => ({ ...current, [keep.id]: pending.startedAt }));
    /* The switch ends this phone's leg of one merged call, and an on-demand
       recording running on that leg ends with it (6 Oct 2026 12:43, conference
       c8e161fb…: recorded on the Neel call, which was the leg ended). Carry it
       on: start recording on the call that stayed up, through the same Record
       request the button sends. Automatic recording needs nothing - the switch
       records those calls on its own. */
    if (
      pending.wasRecording &&
      !keep.isRecording &&
      !keep.recordingLocked &&
      !keep.recordingPending
    ) {
      dialpad.toggleRecordingCall(keep.id);
    }
    if (keep.conferenceData) return;
    const myName =
      `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim() || 'You';
    dialpad.updateConferenceDataBySipCallIds({
      conference_id: `local:${pending.ids.join('_')}`,
      sip_call_id: keep.id,
      local: true,
      conference_members: [
        { uniqueId: '', name: myName, number: myExtension, is_owner: true, joined: pending.at },
        ...pending.people.map((person) => ({
          uniqueId: '',
          name: person.name,
          number: person.number,
          joined: person.joined,
          added_by: myExtension,
        })),
      ],
    });
  }, [dialpad.sessions, dialpad, myExtension, user]);

  const mergeBlocked = mergePending || mergeUnconfirmed;
  const canMerge = !hasConference && liveSessions.length === 2 && liveSessions.every((leg) =>
    leg.hasAnswered && ['accepted', 'confirmed'].includes(String(leg.status || '').toLowerCase()),
  );
  const mergeCalls = () => {
    if (!canMerge || mergeBlocked || !session) return;
    if (!socketEventsManager?.connected) {
      toast.error('The call service is unavailable. Try again when it reconnects.');
      return;
    }
    const current = liveSessions.find((leg) => leg.id === session.id);
    const target = liveSessions.find((leg) => leg.id !== session.id);
    if (!current || !target) return;
    const conferenceOwner = String(
      user?.user_info?.extension || (user as any)?.sip_credentials?.extension || (user as any)?.extension || '',
    ).trim();
    const buildPayload = (anchor: DialpadSession, other: DialpadSession) =>
      buildConferenceMergePayload({
        anchorSession: anchor,
        currentSession: anchor,
        targetSession: other,
        conferenceId: '',
        conferenceOwner,
      });
    const initial = buildPayload(current, target);
    if (initial.error) {
      toast.error(initial.error);
      return;
    }

    setDtmfOpen(false);
    setPanel(null);
    setTransfer(null);
    setConsultOrigin(null);
    setMergeUnconfirmed(false);
    setMergePending(true);
    /* The switch expects both legs to settle before the conference request.
       Recheck the live sessions and rebuild their IDs immediately before send:
       either caller can hang up during this short wait. */
    mergeSendTimeoutRef.current = setTimeout(() => {
      mergeSendTimeoutRef.current = null;
      const latestCurrent = sessionsRef.current[current.id];
      const latestTarget = sessionsRef.current[target.id];
      const ready = (leg?: DialpadSession) => Boolean(
        leg?.hasAnswered && ['accepted', 'confirmed'].includes(String(leg.status || '').toLowerCase()),
      );
      if (!ready(latestCurrent) || !ready(latestTarget) || latestCurrent?.conferenceData || latestTarget?.conferenceData) {
        setMergePending(false);
        toast.error('A call changed before Merge started. The merge was canceled.');
        return;
      }
      const latest = buildPayload(latestCurrent!, latestTarget!);
      if (latest.error || !latest.payload) {
        setMergePending(false);
        toast.error(latest.error || 'These calls cannot be merged yet.');
        return;
      }
      const currentSocket = socketEventsManagerRef.current;
      if (!currentSocket?.connected) {
        setMergePending(false);
        toast.error('The call service disconnected before Merge started. Try again when it reconnects.');
        return;
      }
      /* Lets the page tie the conference back to these two calls when the
         switch's update carries no id it can match (dialpad-context). */
      dialpad.expectConference?.([latestCurrent!.id, latestTarget!.id]);
      rememberMerge([latestCurrent!, latestTarget!]);
      console.info('[phone-conference] merge sent', { calls: [latestCurrent!.id, latestTarget!.id] });
      currentSocket.emit('add-call-conf', { data: latest.payload });
    }, 2000);
  };
  /* One definition for the whole control bar, so every control agrees about
     what "connected" means. A control that is live on one button and dead on
     the next is how a bar stops being trustworthy. */
  const isCallConnected = Boolean(session) && state === 'active';
  /* Live translation of this call (Translate button, just before More). Not
     offered on a conference: the translator joins exactly two parties. */
  const translation = useCallTranslation(isCallConnected && !session?.conferenceData);
  const translateState = translation.status?.state ?? 'off';
  const mergeNow = () => {
    const others = liveSessions.filter((s) => s.id !== session?.id);
    if (others.length === 1) {
      setPanel(null);
      if (session) rememberMerge([session, others[0]]);
      joinCalls.startMerge(others[0], others[0].remoteNumber || 'the other call');
      return;
    }
    setPanel('merge');
  };
  const sessionStrip = (
    <SessionStrip
      sessions={liveSessions}
      activeId={session?.id || dialpad.activeSessionId}
      onSwitch={dialpad.switchActiveSession}
    />
  );

  /* Saved contacts, from the contact book — not the call log. The two groups
     share one scroller below so a long list cannot push the keypad off-card. */
  const { matches: contactHits } = useContactSuggestions(dial);

  /* Everyone with an extension: the Team list in the contacts picker, and the
     pool the typed suggestions search. */
  const team = useMemo(
    () =>
      (users || [])
        .map((u: any) => ({
          name: `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'User',
          extension: String(u?.extension || u?.user_info?.extension || '').trim(),
          role: String(u?.role || u?.department_name || 'Extension'),
        }))
        .filter((u) => u.extension),
    [users],
  );
  const { contacts: contactBook } = useContactBook();

  const directoryHits = useMemo(() => {
    const q = dial.trim().toLowerCase();
    if (!q) return [];
    return team.filter((u) => `${u.name} ${u.extension}`.toLowerCase().includes(q)).slice(0, 6);
  }, [team, dial]);

  const dialIssue = dialTargetIssue(dial);

  /* A suggestion goes INTO the field so it can be checked, edited or added to
     before anything is dialled. */
  const pickSuggestion = (target: string) => {
    const value = String(target || '').trim();
    if (!value) return;
    setDial(value);
  };

  const placeCall = (target: string) => {
    const issue = dialTargetIssue(target);
    if (issue) {
      // Failing silently here just looked like a broken button.
      toast.error(issue);
      return;
    }
    if (dial2(target)) setDial('');
  };

  const pressKey = (key: string) => {
    if (state === 'active' && session) {
      dialpad.sendDtmf(session.id, key);
      return;
    }
    setDial((d) => d + key);
  };

  const openParkPanel = () => {
    setParkError(null);
    setPanel(null);
    setParkPanelOpen(true);
  };

  /* `slot` is the one the agent chose in the Call Park panel, or '' to let the
     switch take the first free one. Failures are shown in the panel, where the
     agent is looking, as well as in a toast. */
  const parkCall = (slot = '') => {
    if (!session || liveSessions.length !== 1 || parkPending) return;
    const fail = (message: string) => {
      setParkError(message);
      toast.error(message);
    };
    if (!parkRowsReady) {
      fail('Parked calls are still loading. Try Park again in a moment.');
      return;
    }
    if (!socketEventsManager?.connected) {
      fail('The call service is unavailable. Try Park again when it reconnects.');
      return;
    }
    const sipCallId = getSessionSipCallId(session);
    if (!sipCallId) {
      fail('This call is missing its call ID, so it cannot be parked safely.');
      return;
    }
    if (slot && observedParkedRows.some((row) => String(row.slot) === slot)) {
      fail(`*${slot} already holds a call. Choose a free slot.`);
      return;
    }
    try {
      setParkError(null);
      socketEventsManager.emit('park-call', {
        data: {
          type: 'park-call',
          sipCallId,
          conferenceOwner: String(user?.user_info?.extension || '').trim(),
          ...(slot ? { slot } : {}),
        },
      });
      setParkPending({
        sessionId: session.id,
        caller: callerName(session),
        remoteNumberKey: parkNumberKey(session.remoteNumber),
        slot,
        baselineRows: observedParkedRows.map((row) => row.uuid || `slot:${row.slot}`),
        expiresAt: Date.now() + 12000,
      });
    } catch {
      fail('Could not reach the call service. The call remains connected.');
    }
  };

  const parkedCallsStrip = (
    <ParkedCallsStrip
      socketEventsManager={socketEventsManager}
      ownExtension={String(user?.user_info?.extension || '').trim()}
      onPickup={(code) => {
        if (!dialpad.makeCall(code)) toast.error('Could not start the pick-up call.');
      }}
      onTaken={(ok, error) => {
        if (ok) toast.info('Taking the call. Your phone will ring; answer it to talk to the caller.');
        else toast.error(error || 'That call could not be taken.');
      }}
      onRowsChange={handleParkRowsChange}
    />
  );

  if (state === 'idle' && showDone && view === 'active') {
    return (
      <div className="col stage">
        <div className="stage-inner">
          {parkedCallsStrip}
          <section className="card card-pad console-call-done">
            <span className="console-done-mark" aria-hidden="true">
              <Ic n="check" size={28} />
            </span>
            <h2>Wrap-up complete</h2>
            <p>The call has been saved. You're ready for the next one.</p>
            <button
              type="button"
              className="btn primary"
              autoFocus
              onClick={() => {
                setShowDone(false);
                onShowKeypad();
              }}
            >
              <Ic n="phone" size={16} />
              New call
            </button>
          </section>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------- idle · active tab ---- */
  // Nothing live and the Active Call tab is showing: say so, offer the keypad,
  // and keep the company's parked calls in reach.
  if (state === 'idle' && view === 'active') {
    return (
      <div className="col stage">
        <div className="stage-inner">
          <section className="pc-idle-card">
            <Ic n="hangup" size={30} />
            <h2>No active call</h2>
            <p>Use the keypad to place a call, or wait here for an incoming one.</p>
            <button type="button" onClick={onShowKeypad}>
              <Ic n="grid" size={14} />
              Open keypad
            </button>
          </section>
          {parkedCallsStrip}
        </div>
      </div>
    );
  }

  /* ----------------------------------------------- keypad · during a call ---- */
  // The Keypad tab while a call is up is the call's own keypad: tones go to
  // the call (pressKey), exactly like the Keypad control on the call.
  if (view === 'keypad' && state !== 'idle') {
    const canTone = state === 'active' && Boolean(session);
    return (
      <div className="col stage">
        <div className="stage-inner">
          <section className="card card-pad console-call-keypad pc-tonepad">
            <div className="console-call-keypad-head">
              <strong>Keypad</strong>
              <span>
                {canTone
                  ? 'Send tones to this call’s phone menu'
                  : state === 'wrapup'
                    ? 'Finish the wrap-up on the Active Call tab first'
                    : 'Tones can be sent once the call connects'}
              </span>
            </div>
            <div className="pc-tones num" aria-live="polite">
              {tones || <span>Tones you press appear here</span>}
            </div>
            <div className="keypad">
              {KEYS.map(([d, l]) => (
                <button
                  type="button"
                  className="key"
                  key={d}
                  data-key={d}
                  disabled={!canTone}
                  onClick={() => {
                    pressKey(d);
                    setTones((t) => `${t}${d}`.slice(-24));
                  }}
                >
                  <b>{d}</b>
                  <i>{l}</i>
                </button>
              ))}
            </div>
            <div className="console-call-keypad-actions">
              <button
                type="button"
                disabled={!canTone || (liveSessions.length > 1 && !session?.conferenceData) || Boolean(session?.conferenceData?.local)}
                onClick={() => {
                  setDtmfOpen(false);
                  setPanel('add-user');
                  onShowActive();
                }}
              >
                Add a call
              </button>
              <button
                type="button"
                disabled={!canTone || liveSessions.length > 1 || hasConference}
                onClick={() => {
                  setDtmfOpen(false);
                  setTransfer({ conference: false });
                  onShowActive();
                }}
              >
                Transfer to a number
              </button>
              <button type="button" onClick={onShowActive}>
                Back to the call
              </button>
            </div>
          </section>
          {parkedCallsStrip}
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------------- idle ---- */
  if (state === 'idle') {
    return (
      <div className="col stage">
        <div className="stage-inner pc-keypad-view">
          <div
            className="card card-pad pc-dialer"
            style={{ display: 'flex', flexDirection: 'column', gap: 13 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="eyebrow">Calling as</span>

              {/* This was a static chip, so the number shown here could not be
                  changed without opening the floating dialpad — and when nothing
                  is stored on the account it shows whichever number happens to
                  be first. Picking one here writes it, which is the only way it
                  stops defaulting. */}
              <div style={{ marginLeft: 'auto', position: 'relative' }}>
                <button
                  type="button"
                  className="chip"
                  style={{ height: 26, fontSize: 11, cursor: 'pointer' }}
                  disabled={isCallerIdUpdating || callerIdOptions.length === 0}
                  aria-haspopup="listbox"
                  aria-expanded={callerIdOpen}
                  title="Choose which of your numbers people see"
                  onClick={() => setCallerIdOpen((open) => !open)}
                >
                  {/* The country of the number people will see beats a generic
                      globe. NumberWithFlag normalises the DID first — they are
                      stored both with and without a leading "+", and a raw one
                      renders no flag at all. */}
                  {isCallerIdUpdating ? (
                    'Saving…'
                  ) : defaultCallerIdOption?.number ? (
                    <NumberWithFlag number={defaultCallerIdOption.number} />
                  ) : (
                    <>
                      <Ic n="globe" size={12} />
                      No caller ID
                    </>
                  )}
                  {callerIdOptions.length > 1 ? <Ic n="chev" size={11} /> : null}
                </button>

                {callerIdOpen ? (
                  <>
                    <div
                      onClick={() => setCallerIdOpen(false)}
                      style={{ position: 'fixed', inset: 0, zIndex: 40 }}
                      aria-hidden
                    />
                    <div
                      role="listbox"
                      aria-label="Caller ID"
                      className="card"
                      style={{
                        position: 'absolute',
                        top: 32,
                        right: 0,
                        zIndex: 41,
                        minWidth: 232,
                        padding: 5,
                        maxHeight: 280,
                        overflowY: 'auto',
                      }}
                    >
                      {callerIdOptions.map((option) => {
                        const active = option.id === defaultCallerIdOption?.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="option"
                            aria-selected={active}
                            className="popcell"
                            style={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                            onClick={async () => {
                              setCallerIdOpen(false);
                              /* No-ops for the placeholder option, and the hook
                                 refreshes the user so the label follows. */
                              await updateCallerIdSelection(option);
                            }}
                          >
                            <span className="k" style={{ minWidth: 62 }}>
                              {option.label}
                            </span>
                            <span className="v" style={{ flex: 1 }}>
                              <NumberWithFlag number={option.number} />
                            </span>
                            {active ? <Ic n="check" size={12} /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
            <div className="dial-row" style={{ display: 'flex', alignItems: 'center', position: 'relative' }}>
              <span className="dial-flag-slot">
                <CountryCodePicker
                  dial={dial}
                  onPick={(next) => {
                    setDial(next);
                    dialInputRef.current?.focus();
                  }}
                />
              </span>
              <input
                ref={dialInputRef}
                className="dial-display num"
                placeholder="Search contacts or dial a number"
                value={dial}
                onChange={(e) => setDial(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') placeCall(dial);
                }}
                aria-label="Search contacts or dial a number"
                autoComplete="off"
                style={{ flex: 1 }}
              />
              <span className="dial-flag-slot">
                <ContactsPicker
                  contacts={contactBook}
                  team={team}
                  onPick={(target) => {
                    pickSuggestion(target);
                    dialInputRef.current?.focus();
                  }}
                  onCall={placeCall}
                />
              </span>
            </div>
            {/* Suggestions sit ABOVE the keypad, never instead of it. They used
                to replace it, so typing "9" — which matches ext 9088 — made the
                dialler vanish with no way to finish the number.

                Both groups share one scroller: capping each list separately let
                two full lists stack past the card and push the keypad out of
                view. */}
            {dial.trim() && (contactHits.length || directoryHits.length || /[a-z]/i.test(dial)) ? (
              <div className="dres-scroll">
                {contactHits.length ? (
                  <div className="dres">
                    <div className="dres-group">
                      {contactHits.length} match{contactHits.length > 1 ? 'es' : ''} · contacts
                    </div>
                    {contactHits.map((c) => (
                      <div className="dres-row" key={c.id || c.phone}>
                        {/* Picking a suggestion FILLS the field — it does not
                            dial. Brushing a name while scanning used to place a
                            real call; the phone button is now the only thing
                            that starts one. */}
                        <button
                          type="button"
                          className="dres-pick"
                          disabled={!c.phone}
                          title={c.phone ? `Put ${c.phone} in the dialler` : 'No number saved'}
                          onClick={() => pickSuggestion(c.phone)}
                        >
                          <span className="dres-av">{initialsOf(c.name)}</span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span className="dres-n" style={{ display: 'block' }}>
                              {c.name || c.phone}
                            </span>
                            <span className="dres-m">
                              {c.company ? `${c.company} · ` : ''}
                              <NumberWithFlag number={c.phone} className="num" />
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="dres-call"
                          disabled={!c.phone}
                          aria-label={`Call ${c.name || c.phone}`}
                          title={c.phone ? `Call ${c.name || c.phone}` : 'No number saved'}
                          onClick={() => placeCall(c.phone)}
                        >
                          <Ic n="phone" size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {directoryHits.length ? (
                  <div className="dres">
                    <div className="dres-group">
                      {directoryHits.length} match{directoryHits.length > 1 ? 'es' : ''} · directory
                    </div>
                    {directoryHits.map((d: any) => (
                      <div className="dres-row" key={d.extension}>
                        <button
                          type="button"
                          className="dres-pick"
                          title={`Put ext ${d.extension} in the dialler`}
                          onClick={() => pickSuggestion(d.extension)}
                        >
                          <span className="dres-av">{initialsOf(d.name)}</span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span className="dres-n" style={{ display: 'block' }}>
                              {d.name}
                            </span>
                            <span className="dres-m">
                              {d.role} · <span className="num">ext {d.extension}</span>
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="dres-call"
                          aria-label={`Call ${d.name}`}
                          title={`Call ${d.name}`}
                          onClick={() => placeCall(d.extension)}
                        >
                          <Ic n="phone" size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Empty space reads as "still searching". Say it found nothing. */}
                {!contactHits.length && !directoryHits.length && /[a-z]/i.test(dial) ? (
                  <div className="dres-none">No contact or extension matches “{dial.trim()}”.</div>
                ) : null}
              </div>
            ) : null}

            <div className="keypad">
              {KEYS.map(([d, l]) => (
                <button type="button" className="key" key={d} data-key={d} onClick={() => pressKey(d)}>
                  <b>{d}</b>
                  <i>{l}</i>
                </button>
              ))}
            </div>
            <div className="dial-actions" style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn primary"
                style={{ flex: 1 }}
                disabled={Boolean(dialIssue)}
                title={dialIssue || `Call ${dial}`}
                onClick={() => placeCall(dial)}
              >
                <Ic n="phone" />
                Call
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setDial('')}
                aria-label="Clear"
              >
                <Ic n="x" />
              </button>
            </div>
          </div>

          {parkedCallsStrip}

          <div
            className="card card-pad pc-ready"
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div className="sect-title">
              <Ic n="bolt" size={13} /> Ready state
            </div>
            <div className="kv">
              <span className="k">Station</span>
              <span
                className="v"
                style={{ color: dialpad.isRegistered ? 'var(--live)' : 'var(--crit)' }}
              >
                WebRTC · {dialpad.isRegistered ? 'registered' : dialpad.uaStatus}
              </span>
            </div>
            <div className="kv">
              <span className="k">Extension</span>
              <span className="v num">{dialpad.sipCredentials?.extension || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">Caller ID</span>
              <span className="v num">
                {defaultCallerIdOption?.number ? (
                  <NumberWithFlag number={defaultCallerIdOption.number} />
                ) : (
                  '—'
                )}
              </span>
            </div>
            <div className="kv" title={access.scopeLabel}>
              <span className="k">Role</span>
              <span className="v">{access.tierLabel}</span>
            </div>
            {dialpad.lastError ? (
              <div className="kv">
                <span className="k">Last error</span>
                <span className="v" style={{ color: 'var(--crit)' }}>
                  {dialpad.lastError}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  /* ----------------------------------------------------- dialing / incoming ---- */
  if (state === 'dialing' || state === 'incoming') {
    return (
      <div className="col stage">
        <div className="stage-inner">
          {sessionStrip}
          <section className={`pc-ring ${state}`} aria-label={state === 'incoming' ? 'Incoming call' : 'Outgoing call'}>
          <div className="pc-ring-head">
            <Ic n={state === 'incoming' ? 'arrow-in' : 'arrow-out'} size={16} />
            <span>{state === 'incoming' ? 'Incoming call' : 'Calling'}</span>
            <i className="pc-ring-dots" aria-hidden="true" />
          </div>
          <CallerBlock session={session} state={state} secs={secs} />
          {joiningLine ? (
            <div className="console-add-progress">
              <span className="dot amber pulsing" />
              <span>{joiningLine}</span>
            </div>
          ) : null}
          {state === 'incoming' ? (
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn answer"
                style={{ flex: 1, height: 46, order: 2 }}
                onClick={() => session && dialpad.answerCall(session.id)}
              >
                <Ic n="phone" />
                Answer
              </button>
              <button
                type="button"
                className="btn ghost pc-decline"
                style={{ flex: 1, height: 46 }}
                onClick={() => session && dialpad.endCall(session.id)}
              >
                <Ic n="hangup" size={17} fill />
                Decline
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn danger"
                style={{ flex: 1, height: 46 }}
                onClick={() => session && dialpad.endCall(session.id)}
              >
                <Ic n="hangup" size={18} fill />
                Cancel
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ height: 46 }}
                onClick={() =>
                  session &&
                  (session.isMuted ? dialpad.unmuteCall(session.id) : dialpad.muteCall(session.id))
                }
              >
                <Ic n={session?.isMuted ? 'micoff' : 'mic'} size={17} />
                {session?.isMuted ? 'Unmute' : 'Mute'}
              </button>
            </div>
          )}
          </section>
          <EnrichmentTicker
            title={
              state === 'incoming' ? 'Enriching before you answer' : 'Resolving who you are calling'
            }
            session={session}
          />
        </div>
      </div>
    );
  }

  /* -------------------------------------------------------------- wrap-up ---- */
  if (state === 'wrapup') {
    return (
      <div className="col stage">
        <div className="stage-inner">
          {parkedCallsStrip}
          <section className="card card-pad console-wrapup">
            <div className="console-wrapup-heading">
              <h2>Wrap-up{session ? ` · ${callerName(session)}` : ''}</h2>
              <p>{wrapupRemaining > 1 ? `${wrapupRemaining} calls to finish. ` : ''}Choose the outcome, add notes, then finish this call.</p>
            </div>
            {/* The existing ended screen saves notes, disposition, callback and
                queue/campaign availability through the real platform APIs. */}
            <DialpadEndedScreen
              session={session}
              onAddNotes={onOpenNotes}
              onCallAgain={() => session?.remoteNumber && placeCall(session.remoteNumber)}
              onClose={() => {
                onEndWrapup();
                setShowDone(true);
              }}
            />
          </section>
          <CsatWrapupCard customerName={callerName(session)} />
        </div>
      </div>
    );
  }

  /* --------------------------------------------------------------- active ---- */
  return (
    <div className="col stage">
      <div className="stage-inner">
        <section className="console-live-bar" aria-label="Live call controls">
          <div className="console-live-bar-label">
            <span className="dot green" />
            <strong>{session?.conferenceData ? 'Conference' : liveSessions.length > 1 ? `${liveSessions.length} calls` : 'Live call'}</strong>
            {recordingControl.recording ? <span className="console-recording-pill">Recording</span> : null}
            <small>
              {callerName(session)} ·{' '}
              {mmss(
                session && conferenceStartById[session.id] && session.conferenceData
                  ? Math.max(0, Math.floor((Date.now() - conferenceStartById[session.id]) / 1000))
                  : secs,
              )}
            </small>
          </div>
          <div className="console-live-bar-actions">
            <button type="button" data-k="mute" disabled={!isCallConnected} className={session?.isMuted ? 'on' : ''}
              onClick={() => session && (session.isMuted ? dialpad.unmuteCall(session.id) : dialpad.muteCall(session.id))}>
              <Ic n={session?.isMuted ? 'micoff' : 'mic'} size={18} />{session?.isMuted ? 'Unmute' : 'Mute'}
            </button>
            <button type="button" data-k="hold" disabled={!isCallConnected} className={session?.isOnHold ? 'on' : ''}
              onClick={() => session && (session.isOnHold ? dialpad.switchActiveSession(session.id) : dialpad.holdCall(session.id))}>
              <Ic n={session?.isOnHold ? 'play' : 'pause'} size={18} />{session?.isOnHold ? 'Resume' : 'Hold'}
            </button>
            <button type="button" data-k="keypad" disabled={!isCallConnected} className={dtmfOpen ? 'on' : ''}
              onClick={() => setDtmfOpen((open) => !open)}><Ic n="grid" size={18} />Keypad</button>
            <button
              type="button"
              data-k="rec"
              disabled={!isCallConnected || Boolean(session?.recordingPending) || recordingControl.locked}
              className={recordingControl.recording ? 'recording' : ''}
              title={recordingControl.title}
              onClick={() => session && dialpad.toggleRecordingCall(session.id)}
            >
              <Ic n="rec" size={18} />{recordingControl.buttonLabel}
            </button>
            <button type="button" data-k="transfer" disabled={!isCallConnected || hasConference}
              title="Transfer this call" onClick={() => setTransfer({ conference: false })}><Ic n="transfer" size={18} />Transfer</button>
            {!hasConference ? (
              <button type="button" className="merge" data-k="merge"
                disabled={mergeBlocked || !canMerge}
                title={mergeBlocked ? 'Check the two call cards before taking another action' : canMerge ? 'Join both connected calls' : 'Available when two calls are connected'}
                onClick={mergeCalls}>
                <Ic n="users" size={18} />{mergeUnconfirmed ? 'Merge unconfirmed' : mergePending ? 'Joining calls…' : 'Merge calls'}
              </button>
            ) : null}
            {dialpad.activeSpeakFirstTarget && consultOrigin === 'transfer' && !hasConference && !mergeBlocked ? (
              <button type="button" className="transfer-complete" data-k="add" disabled={!canMerge}
                title={canMerge ? 'Send the original caller to this recipient' : 'Available when the recipient connects'}
                onClick={() => dialpad.handleTransfer('transfer_now', dialpad.activeSpeakFirstTarget!)}>
                <Ic n="check" size={18} />Complete transfer
              </button>
            ) : (
              <button type="button" data-k="add" disabled={!isCallConnected || (liveSessions.length > 1 && !session?.conferenceData) || Boolean(session?.conferenceData?.local)}
                title={session?.conferenceData?.local ? 'Nobody can be added yet: the call service has not sent this conference’s details' : liveSessions.length > 1 && !session?.conferenceData ? 'Manage the two calls below' : 'Add someone to this call'}
                onClick={() => { setConsultOrigin('add'); setPanel('add-user'); }}><Ic n="phone-plus" size={18} />Add call</button>
            )}
            <button type="button" data-k="park" disabled={!isCallConnected || !socketEventsManager?.connected || !parkRowsReady || liveSessions.length !== 1 || Boolean(session?.conferenceData) || Boolean(parkPending)}
              className={parkPanelOpen ? 'on' : ''}
              title={
                session?.conferenceData
                  ? 'A conference cannot be parked. Park a caller before merging, or hang up the others first.'
                  : liveSessions.length > 1
                    ? 'Park works on one call at a time. End or merge the other call first.'
                    : !parkRowsReady
                      ? 'Loading the company park lot'
                      : 'Park this one call for a colleague to pick up'
              }
              onClick={() => (parkPanelOpen ? setParkPanelOpen(false) : openParkPanel())}>
              <Ic n="park" size={18} />{parkPending ? 'Parking…' : 'Park'}
            </button>
            <button type="button" data-k="translate"
              disabled={!isCallConnected || Boolean(session?.conferenceData)}
              className={panel === 'translate' || translateState !== 'off' ? 'on' : ''}
              aria-pressed={translateState !== 'off'}
              title={
                session?.conferenceData
                  ? 'Translation works between two people, not in a conference'
                  : translateState === 'on'
                    ? 'Translation is on — change languages or pause'
                    : 'Translate this call live into each person’s language'
              }
              onClick={() => setPanel(panel === 'translate' ? null : 'translate')}>
              <Ic n="globe" size={18} />
              {translateState === 'on' ? 'Translating' : translateState === 'connecting' ? 'Connecting…' : translateState === 'paused' ? 'Paused' : 'Translate'}
            </button>
            <button type="button" data-k="more" disabled={mergePending} onClick={() => setPanel(panel === 'more' ? null : 'more')}
              className={panel === 'more' ? 'on' : ''}><Ic n="dots" size={18} />More</button>
            <button type="button" className="danger" data-k="end" disabled={!session}
              title={liveSessions.length > 1 ? `Hang up ${callerName(session)}` : 'Hang up call'}
              aria-label={liveSessions.length > 1 ? `Hang up ${callerName(session)}` : 'Hang up call'}
              onClick={() => session && dialpad.endCall(session.id)}>
              <Ic n="hangup" size={19} fill />End call
            </button>
          </div>
        </section>

        {hasConference ? (
          <>
            {conferenceSessions.map((conferenceSession) => (
              <ConferenceParticipants
                key={conferenceSession.id}
                session={conferenceSession}
                recording={recordingControl.recording}
                startedAt={conferenceStartById[conferenceSession.id]}
              />
            ))}
            <LiveCallCards
              sessions={independentSessions}
              activeId={session?.id || dialpad.activeSessionId}
              dialpad={dialpad}
              recording={recordingControl.recording}
            />
          </>
        ) : (
          <LiveCallCards
            sessions={liveSessions}
            activeId={session?.id || dialpad.activeSessionId}
            dialpad={dialpad}
              recording={recordingControl.recording}
              merge={
                !hasConference
                  ? {
                      label: mergeUnconfirmed ? 'Merge unconfirmed' : mergePending ? 'Joining calls…' : 'Merge all',
                      disabled: mergeBlocked || !canMerge,
                      title: mergeBlocked
                        ? 'Check the two call cards before taking another action'
                        : canMerge
                          ? 'Join both connected calls'
                          : 'Available when two calls are connected',
                      onClick: mergeCalls,
                    }
                  : undefined
              }
          />
        )}

        {/* Interaction surfaces from the "MCM Phone Workspace22" prototype:
            sentiment + live summary, kept on the call. The prototype's
            Translation card is NOT ported here yet — this platform's own live
            translation landed after this branch's base, so wiring the card
            belongs with whoever holds the current tree. */}
        <LiveSummaryCard
          spoken={turns}
          allTurns={allTurns ?? turns}
          sentiment={sentiment ?? 0}
          checklist={checklist}
        />

        {parkPanelOpen && session ? (
          <div
            className="pc-park-layer"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !parkPending) setParkPanelOpen(false);
            }}
          >
            <CallParkPanel
              callerLabel={callerName(session)}
              callerNumber={String(session.remoteNumber || '')}
              callSeconds={secs}
              extension={myExtension}
              direction={session.direction === 'incoming' ? 'Inbound' : 'Outbound'}
              parkedRows={observedParkedRows}
              rowsReady={parkRowsReady}
              pending={Boolean(parkPending)}
              error={parkError}
              onCancel={() => setParkPanelOpen(false)}
              onPark={parkCall}
            />
          </div>
        ) : null}

        {mergeUnconfirmed ? (
          <div className="card card-pad console-merge-unconfirmed" role="status">
            Conference confirmation has not arrived. Both calls remain visible. Use each call’s own controls to manage or end it.
          </div>
        ) : null}

        {panel === 'translate' && isCallConnected ? (
          <TranslatePanel
            translation={translation}
            otherPartyName={callerName(session)}
            onClose={() => setPanel(null)}
          />
        ) : null}

        {(panel === 'members' || panel === 'script') ? (
          <div className="card card-pad console-embed-panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span className="sect-title">
                <Ic
                  n={panel === 'script' ? 'list' : 'users'}
                  size={13}
                />
                {panel === 'script' ? 'Call script' : 'Conference members'}
              </span>
              <button
                type="button"
                className="thumb"
                style={{ marginLeft: 'auto' }}
                disabled={mergePending}
                onClick={() => setPanel(null)}
              >
                <Ic n="x" size={13} />
              </button>
            </div>
            {/* The platform's existing conference roster and call-script panels. */}
            {panel === 'members' ? (
              <DialpadConferenceMembersList
                session={primaryConferenceSession || session}
                onBack={() => setPanel(null)}
              />
            ) : null}
            {panel === 'script' ? (
              <DialpadMaxiScriptSidebar scriptId={scriptId} sessionId={session?.id} />
            ) : null}
          </div>
        ) : null}


        {transfer ? (
          <TransferPanel
            direction={(session as any)?.direction}
            currentNumber={session?.remoteNumber}
            conference={transfer.conference}
            onClose={() => setTransfer(null)}
            onTransfer={(target, type) => {
              const started = dialpad.handleTransfer(type, target);
              if (started) {
                if (type === 'speak_first') setConsultOrigin('transfer');
                setTransfer(null);
              }
              return started;
            }}
          />
        ) : null}

        <div className="console-active-flow">
          {/* Parked calls in the company lot, with a pick-up button, so nobody
              has to be told a slot number by voice (built 14 Sep 2026). */}
          {parkedCallsStrip}
          {/* Adding somebody. Rendered on the stage, not inside the titled
              sub-panel below: adding a person to a live call is a primary act
              and it needs to sit beside the call it is changing. */}
          {panel === 'add-user' ? (
            <AddParticipant
              session={session?.conferenceData ? session : primaryConferenceSession || session}
              onClose={closeAddPanel}
              onDialAndJoin={joinCalls.startAdd}
            />
          ) : null}

          {joinCalls.failed ? (
            <p className="console-add-fail" style={{ display: 'flex', gap: 8 }}>
              <span style={{ flex: 1 }}>{joinCalls.failed}</span>
              <button type="button" className="thumb" onClick={joinCalls.clearFailed} aria-label="Dismiss">
                <Ic n="x" size={13} />
              </button>
            </p>
          ) : null}

          {/* The overflow sheet. Rows rather than tiles, because each of these
              needs a sentence saying what it does - they are the controls an
              agent uses rarely and therefore does not remember. */}
          {panel === 'more' ? (
            <div className="card card-pad console-more-sheet">
              <MoreRow
                icon="rec"
                label={session?.isRecording ? 'Stop recording' : 'Record this call'}
                hint={
                  session?.isRecording
                    ? 'Recording. Press to stop.'
                    : 'Start recording from this point on'
                }
                active={Boolean(session?.isRecording)}
                disabled={!isCallConnected}
                disabledHint="Available once the call connects"
                onClick={() => session && dialpad.toggleRecordingCall(session.id)}
              />
              <MoreRow
                icon="park"
                label="Park the call"
                hint="Puts the caller in a numbered slot so any colleague can pick them up"
                disabled={!session || state !== 'active' || !socketEventsManager}
                disabledHint="Available on a connected call"
                onClick={openParkPanel}
              />
              <MoreRow
                icon="mega"
                label={session?.isSpeakerOn !== false ? 'Silence the other side' : 'Hear the other side'}
                hint={
                  session?.isSpeakerOn !== false
                    ? 'You can hear them now. This stops their audio reaching you.'
                    : 'Their audio is silenced. Press to hear them again.'
                }
                active={session?.isSpeakerOn === false}
                disabled={!session}
                disabledHint="Available on a connected call"
                onClick={() => session && dialpad.toggleSpeakerCall(session.id)}
              />
              <MoreRow
                icon="merge"
                label="Merge two calls"
                hint="Joins your separate calls so everyone hears each other"
                disabled={liveSessions.length < 2}
                disabledHint="Needs a second call before there is anything to merge"
                onClick={mergeNow}
              />
              <MoreRow
                icon="users"
                label="Who is on this call"
                hint="Everyone connected, and who has left"
                disabled={!session?.conferenceData}
                disabledHint="Only a conference has more than two people on it"
                onClick={() => setPanel('members')}
              />
              {scriptId ? (
                <MoreRow
                  icon="list"
                  label="Call script"
                  hint="The script for this campaign"
                  onClick={() => setPanel('script')}
                />
              ) : null}
            </div>
          ) : null}

          {dtmfOpen ? (
            <section className="card card-pad console-call-keypad">
              <div className="console-call-keypad-head">
                <strong>Keypad</strong>
                <span>Send tones to this call’s phone menu</span>
              </div>
              <div className="console-call-keypad-actions">
                <button type="button" disabled={(liveSessions.length > 1 && !session?.conferenceData) || Boolean(session?.conferenceData?.local)}
                  onClick={() => { setDtmfOpen(false); setPanel('add-user'); }}>Add a call</button>
                <button type="button" disabled={liveSessions.length > 1 || hasConference}
                  onClick={() => { setDtmfOpen(false); setTransfer({ conference: false }); }}>Transfer to a number</button>
              </div>
              <div className="keypad">
              {KEYS.map(([d, l]) => (
                <button type="button" className="key" key={d} data-key={d} onClick={() => pressKey(d)}>
                  <b>{d}</b>
                  <i>{l}</i>
                </button>
              ))}
              </div>
            </section>
          ) : null}

          {dialpad.activeSpeakFirstTarget && consultOrigin === 'transfer' && !hasConference && !mergeBlocked ? (
            /* "Ask first" in progress: the caller is on hold while this consult
               call runs. Until 5 Sep 2026 the only way to finish was to reopen
               Transfer, retype the target and press "Transfer now". */
            <div
              className="card card-pad"
              style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
            >
              <span style={{ flex: 1, minWidth: 160, fontSize: 13 }}>
                Asking <b className="num">{dialpad.activeSpeakFirstTarget}</b> first. The caller
                is on hold.
              </span>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  if (dialpad.cancelSpeakFirstTransfer()) setConsultOrigin(null);
                }}
              >
                <Ic n="x" />
                Cancel, back to caller
              </button>
            </div>
          ) : null}

        </div>

        <details className="pc-details">
          <summary>
            <Ic n="dots" size={15} />
            <span>Call details</span>
            <Ic n="chev" size={14} className="pc-details-chev" />
          </summary>
          <div className="pc-details-body">
        <dl className="pc-detail-list">
          <div>
            <dt><Ic n="phone" size={12} /> Phone number</dt>
            <dd className="num">{session?.remoteNumber ? <NumberWithFlag number={session.remoteNumber} /> : 'Not known'}</dd>
          </div>
          <div>
            <dt><Ic n={session?.direction === 'incoming' ? 'arrow-in' : 'arrow-out'} size={12} /> Call type</dt>
            <dd>{session?.direction === 'incoming' ? 'Inbound' : 'Outbound'}</dd>
          </div>
          <div>
            <dt><Ic n="users" size={12} /> Queue / Campaign</dt>
            <dd>
              {String(
                session?.queueMetaData?.response?.name ||
                  (session?.campaignMetaData as any)?.response?.name ||
                  (session?.campaignMetaData as any)?.name ||
                  '',
              ).trim() || 'Not from a queue or campaign'}
            </dd>
          </div>
          <div>
            <dt><Ic n="user" size={12} /> Customer</dt>
            <dd>{session?.contactInfo ? callerName(session) : 'Not in contacts'}</dd>
          </div>
          <div>
            <dt><Ic n="clock" size={12} /> Started</dt>
            <dd className="num">
              {session?.connectedAt || session?.startedAt
                ? new Date(session.connectedAt || session.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : 'Not started'}
            </dd>
          </div>
          <div>
            <dt><Ic n="rec" size={12} /> Recording</dt>
            <dd>{recordingControl.recording ? 'On' : 'Off'}</dd>
          </div>
        </dl>
        <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          <div className="sect-title">
            <Ic n="check" size={13} /> Quality checklist
            <span className="src" style={{ marginLeft: 'auto' }}>
              transcript · derived
            </span>
          </div>
          {CHECKLIST.map((item, i) => (
            <div
              key={item.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                fontSize: 12.5,
                color: checklist[i] ? undefined : 'var(--ink-3)',
              }}
            >
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 6,
                  display: 'grid',
                  placeItems: 'center',
                  flex: 'none',
                  background: checklist[i] ? 'var(--live)' : 'var(--surface-3)',
                  color: '#fff',
                }}
              >
                {checklist[i] ? <Ic n="check" size={11} /> : null}
              </span>
              {item.label}
              {checklist[i] ? (
                <span className="tag pos" style={{ marginLeft: 'auto' }}>
                  detected
                </span>
              ) : null}
            </div>
          ))}
          {!turns.length ? (
            <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>
              Ticks appear once transcription is streaming.
            </div>
          ) : null}
        </div>

        <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          <div className="sect-title">
            <Ic n="bolt" size={13} /> Line health · this leg
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10 }}>
            {lineHealth(session, recordingControl.recording).map((m) => (
              <div key={m.k}>
                <div
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    letterSpacing: '.08em',
                    textTransform: 'uppercase',
                    color: 'var(--ink-4)',
                  }}
                >
                  {m.k}
                </div>
                <div
                  className="num"
                  style={{
                    fontSize: 15,
                    fontWeight: 800,
                    letterSpacing: '-.03em',
                    marginTop: 2,
                    color: m.source === 'stub' ? 'var(--ink-4)' : 'var(--live)',
                  }}
                >
                  {m.v}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>
            Live browser WebRTC measurements refresh every two seconds. MOS is an estimate from
            delay, jitter and packet loss; it is labelled separately from switch-side call records.
          </div>
        </div>
          </div>
        </details>
      </div>
    </div>
  );
};

export default StageColumn;
