/* The on-call bar: the live call, controllable from any page.
 *
 * Leaving Phone during a call used to shrink the whole dialpad into a small
 * floating box. This replaces that box with one bar across the bottom of the
 * screen, Dialpad-style: who you are talking to, how long, and every control
 * the call has - AI (live transcription and assist), mute, hold, transfer,
 * record, keypad, add a call, share, end. Clicking the caller opens Phone.
 *
 * Every button drives the same DialpadContext call the Phone console uses, so
 * the bar and the console can never disagree about the call. It renders
 * nothing on /phone (the console is the call screen there), nothing for a
 * campaign dialer (that has its own full-page screen), and nothing once no
 * call is live.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  Circle,
  Grid3x3,
  Mic,
  MicOff,
  Pause,
  PhoneForwarded,
  PhoneOff,
  Play,
  Share2,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import type { DialpadSession } from '@/context/dialpad-context';
import { formatPhoneNumber } from '@/lib/utils';
import { getDialpadSessionDisplayInfo } from '@/components/dialpad/session-display';
import { emitTranscriptionRequest } from '@/components/dialpad/utils/transcription-request';
import { useOpenCampaignScreen } from '@/components/dialpad/use-open-campaign-screen';
import './on-call-bar.css';

const ENDED = new Set(['ended', 'failed', 'missed', 'reject', 'rejected', 'terminated']);
const CONNECTED = new Set(['accepted', 'confirmed']);
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

type Panel = null | 'keypad' | 'transfer' | 'add';

const isLive = (session?: DialpadSession | null) =>
  Boolean(session) && !ENDED.has(String(session?.status || '').toLowerCase());

/** The call the bar is about: the active one when it is live, else any
 *  answered call, else one still dialling out. */
export const pickBarSession = (
  sessions: Record<string, DialpadSession> | null | undefined,
  activeSessionId: string | null,
): DialpadSession | null => {
  const all = Object.values(sessions || {}).filter(isLive);
  const active = activeSessionId ? sessions?.[activeSessionId] : null;
  if (active && isLive(active) && (active.hasAnswered || active.direction === 'outgoing')) return active;
  return all.find((s) => s.hasAnswered) || all.find((s) => s.direction === 'outgoing') || null;
};

export const initialsOf = (name: string, number: string): string => {
  const words = String(name || '')
    .split(/[\s\-_.]+/)
    .filter((word) => /[a-z]/i.test(word));
  if (words.length > 1) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  const digits = String(number || '').replace(/\D/g, '');
  return digits ? digits.slice(-2) : '?';
};

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

interface Props {
  /** The overlay decides when the bar may show at all (route, campaign). */
  enabled: boolean;
}

const OnCallBar = ({ enabled }: Props) => {
  const dialpad = useDialpad();
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const navigate = useNavigate();
  const location = useLocation();
  const [panel, setPanel] = useState<Panel>(null);
  const [target, setTarget] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const barRef = useRef<HTMLDivElement>(null);

  const session = useMemo(
    () => pickBarSession(dialpad.sessions, dialpad.activeSessionId),
    [dialpad.sessions, dialpad.activeSessionId],
  );
  const liveCount = useMemo(
    () => Object.values(dialpad.sessions || {}).filter(isLive).length,
    [dialpad.sessions],
  );
  const visible = enabled && Boolean(session);

  /* Keep the bottom of every page reachable: the bar floats over it. */
  useEffect(() => {
    if (!visible) return;
    document.body.classList.add('has-on-call-bar');
    return () => document.body.classList.remove('has-on-call-bar');
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [visible]);

  /* A panel belongs to the call it was opened on, and to this page. */
  useEffect(() => {
    setPanel(null);
    setTarget('');
  }, [session?.id, location.pathname]);

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPanel(null);
    };
    const onPointer = (event: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(event.target as Node)) setPanel(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [panel]);

  const display = useMemo(() => getDialpadSessionDisplayInfo(session), [session]);

  const toggleAi = useCallback(() => {
    if (!session) return;
    const running =
      session.transcriptionHasStarted === 'start' || session.transcriptionHasStarted === 'resume';
    const next = running ? 'stop' : 'start';
    const sent = emitTranscriptionRequest({ socketEventsManager, session, user, status: next });
    if (!sent) {
      toast.error('AI could not be switched for this call. Open Phone and try again.');
      return;
    }
    dialpad.handleTranscription(session, next);
  }, [dialpad, session, socketEventsManager, user]);

  /* A joined Inbound campaign's lead call belongs on the campaign screen,
     not on Phone (owner, 20 Oct 2026); every other call opens Phone. */
  const campaignScreen = useOpenCampaignScreen();

  if (!visible || !session) return null;

  const status = String(session.status || '').toLowerCase();
  const connected = CONNECTED.has(status) || Boolean(session.hasAnswered);
  const name = String(display.contactName || '').trim();
  const rawNumber = String(display.contactNumber || session.remoteNumber || '').trim();
  const number = formatPhoneNumber(rawNumber) || rawNumber;
  const title = name && name !== '-' && name !== rawNumber ? name : number || 'Unknown caller';
  const since = session.connectedAt || session.startedAt;
  const elapsed = connected && since ? clock((now - since) / 1000) : null;
  const aiOn =
    session.transcriptionHasStarted === 'start' || session.transcriptionHasStarted === 'resume';
  const recording = Boolean(session.isRecording);
  const recordBusy = Boolean(session.recordingPending) || Boolean(session.recordingLocked);

  const openPhone = () => navigate('/phone');
  const opensCampaignScreen = campaignScreen.decide(session).open;
  const openCallScreen = () => {
    if (!campaignScreen.open(session)) openPhone();
  };
  const togglePanel = (next: Exclude<Panel, null>) => {
    setTarget('');
    setPanel((current) => (current === next ? null : next));
  };

  const doTransfer = () => {
    const number = target.trim();
    if (!number) return;
    if (dialpad.handleTransfer('transfer_now', number)) {
      toast.info(`Transferring to ${number}…`);
      setPanel(null);
    } else {
      toast.error('The transfer could not be started.');
    }
  };

  const doAdd = () => {
    const number = target.trim();
    if (!number) return;
    if (dialpad.makeCall(number)) {
      toast.info(`Calling ${number}. ${title} is on hold; open Phone to merge the calls.`);
      setPanel(null);
    }
  };

  const share = async () => {
    const text = `${title}${number && number !== title ? ` · ${number}` : ''}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Caller', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.success('Caller details copied.');
    } catch {
      /* the person closed the share sheet */
    }
  };

  const buttons: {
    key: string;
    label: string;
    icon: ReactElement;
    onClick: () => void;
    on?: boolean;
    tone?: 'ai' | 'rec';
    disabled?: boolean;
    hint: string;
  }[] = [
    {
      key: 'ai',
      label: aiOn ? 'Ai On' : 'Ai Off',
      icon: <Sparkles />,
      onClick: toggleAi,
      on: aiOn,
      tone: 'ai',
      disabled: !connected,
      hint: aiOn ? 'Stop live transcription and AI assist' : 'Start live transcription and AI assist',
    },
    {
      key: 'mute',
      label: session.isMuted ? 'Unmute' : 'Mute',
      icon: session.isMuted ? <MicOff /> : <Mic />,
      onClick: () => (session.isMuted ? dialpad.unmuteCall(session.id) : dialpad.muteCall(session.id)),
      on: session.isMuted,
      hint: session.isMuted ? 'Unmute your microphone' : 'Mute your microphone',
    },
    {
      key: 'hold',
      label: session.isOnHold ? 'Resume' : 'Hold',
      icon: session.isOnHold ? <Play /> : <Pause />,
      onClick: () => (session.isOnHold ? dialpad.unholdCall(session.id) : dialpad.holdCall(session.id)),
      on: session.isOnHold,
      disabled: !connected,
      hint: session.isOnHold ? 'Take the caller off hold' : 'Put the caller on hold',
    },
    {
      key: 'transfer',
      label: 'Transfer',
      icon: <PhoneForwarded />,
      onClick: () => togglePanel('transfer'),
      on: panel === 'transfer',
      disabled: !connected,
      hint: 'Transfer this call',
    },
    {
      key: 'record',
      label: recording ? 'Recording' : 'Record',
      icon: <Circle className={recording ? 'fill' : ''} />,
      onClick: () => dialpad.toggleRecordingCall(session.id),
      on: recording,
      tone: 'rec',
      disabled: !connected || recordBusy,
      hint: session.recordingLocked
        ? 'Recording is set by your company and cannot be changed'
        : recording
          ? 'Stop recording'
          : 'Start recording',
    },
    {
      key: 'keypad',
      label: 'Keypad',
      icon: <Grid3x3 />,
      onClick: () => togglePanel('keypad'),
      on: panel === 'keypad',
      disabled: !connected,
      hint: 'Send keypad tones',
    },
    {
      key: 'add',
      label: 'Add',
      icon: <UserPlus />,
      onClick: () => togglePanel('add'),
      on: panel === 'add',
      disabled: !connected,
      hint: 'Call someone else while this caller holds',
    },
    {
      key: 'share',
      label: 'Share',
      icon: <Share2 />,
      onClick: share,
      hint: "Share the caller's name and number",
    },
  ];

  return (
    <div className="on-call-bar-dock" role="region" aria-label="Call in progress">
      <div className="on-call-bar" ref={barRef}>
        {panel ? (
          <div className="ocb-panel" role="dialog" aria-label={panel}>
            <button type="button" className="ocb-panel-close" aria-label="Close" onClick={() => setPanel(null)}>
              <X />
            </button>
            {panel === 'keypad' ? (
              <>
                <p className="ocb-panel-title">Keypad</p>
                <div className="ocb-keys">
                  {KEYS.map((key) => (
                    <button key={key} type="button" onClick={() => dialpad.sendDtmf(session.id, key)}>
                      {key}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (panel === 'transfer') doTransfer();
                  else doAdd();
                }}
              >
                <p className="ocb-panel-title">{panel === 'transfer' ? 'Transfer to' : 'Add a call'}</p>
                <input
                  autoFocus
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                  placeholder="Extension or phone number"
                  inputMode="tel"
                  autoComplete="off"
                />
                <button type="submit" className="ocb-panel-go" aria-disabled={!target.trim() || undefined}>
                  {panel === 'transfer' ? 'Transfer now' : 'Call'}
                </button>
                {panel === 'transfer' ? (
                  <button type="button" className="ocb-panel-link" onClick={openPhone}>
                    Talk to them first — open Phone
                  </button>
                ) : null}
              </form>
            )}
          </div>
        ) : null}

        <button
          type="button"
          className="ocb-who"
          onClick={openCallScreen}
          title={opensCampaignScreen ? 'Open the campaign screen' : 'Open Phone'}
        >
          <span className="ocb-avatar" aria-hidden="true">{initialsOf(name, rawNumber)}</span>
          <span className="ocb-who-text">
            <strong>{title}</strong>
            <span className="ocb-meta">
              {number && number !== title ? <span className="ocb-number">{number}</span> : null}
              {number && number !== title ? <span aria-hidden="true">•</span> : null}
              <span className="ocb-time">{elapsed ?? 'Calling…'}</span>
              {connected ? (
                <span className="ocb-signal" aria-label="Connected">
                  <i />
                  <i />
                  <i />
                </span>
              ) : null}
              {liveCount > 1 ? <span className="ocb-count">{liveCount} calls</span> : null}
            </span>
          </span>
        </button>

        <div className="ocb-controls">
          {buttons.map((button) => (
            <button
              key={button.key}
              type="button"
              className={`ocb-btn${button.on ? ' is-on' : ''}${button.tone ? ` is-${button.tone}` : ''}`}
              /* aria-disabled, not disabled: the app styles every disabled
                 button grey-on-white with !important, which turned a dark
                 bar's Record button into a white tile. */
              onClick={button.disabled ? undefined : button.onClick}
              aria-disabled={button.disabled || undefined}
              aria-pressed={button.on}
              aria-label={button.hint}
              title={button.hint}
            >
              {button.icon}
              <span>{button.label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          className="ocb-end"
          onClick={() => dialpad.endCall(session.id)}
          aria-label="End call"
        >
          <PhoneOff />
          <span>End</span>
        </button>
      </div>
    </div>
  );
};

export default OnCallBar;
