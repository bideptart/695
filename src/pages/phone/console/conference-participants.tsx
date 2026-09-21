import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { normalizeDialTargetUserPart } from '@/lib/extension-utility';
import { Ic } from './icons';
import { initialsOf } from './copilot-adapter';

/**
 * Who is on this call, shown where the call is — not behind a menu.
 *
 * Built 21 September 2026. Dropping a participant already worked: the platform
 * has carried a `remove-call-conf` socket event since conferencing was built,
 * and the members list has always called it. The problem was that the list sat
 * three clicks away behind More > Members, as a sub-panel with a back button,
 * so during a merged call nobody could see who was actually on it. The owner's
 * report was "when calls are merged, both calls should show up and we can drop
 * anyone" — the second half existed, the first half did not.
 *
 * The reference platform's behaviour, which this follows:
 *
 *   - Every participant is a row, with per-participant controls.
 *   - Those controls are mute, hold and disconnect.
 *   - "As long as more than one party remains in the conference, the conference
 *     call persists ... When one party remains, the conference ends." So
 *     dropping down to one person is a real end-of-call, and the row says so
 *     before it happens rather than surprising the agent.
 *   - Their ceiling is 20 participants. Ours is 5 and the server does not know
 *     it — see MAX_CONFERENCE_CONNECTED_MEMBERS in dialpad-merge-list.tsx. The
 *     count is shown here so at least the ceiling is visible while that is true.
 *
 * WHAT IS HONEST AND WHAT IS NOT:
 *
 *   Drop        REAL. Emits `remove-call-conf` with the conference id and the
 *               participant's uniqueId, which is what the existing members list
 *               has always sent.
 *   Mute, Hold  NOT BUILT. There is no per-participant socket event on this
 *               platform — the only mute and hold we have act on your own leg,
 *               not on somebody else's. They are rendered disabled and say so,
 *               rather than being hidden (an admin who cannot see the control
 *               assumes we will never have it) and rather than being wired to
 *               something that looks right and does nothing. When the switch
 *               gains the events, delete the `disabledReason` and wire them.
 */

type ConferenceMember = {
  name?: string;
  fsServer?: string;
  username?: string;
  number?: string;
  extension?: string;
  uniqueId?: string;
  joined?: string | number | null;
  joined_at?: string | number | null;
  joinedAt?: string | number | null;
  start_time?: string | number | null;
  left?: string | null;
  is_owner?: boolean;
  /* Present ONLY once esl-manager carries the conference-controls patch - it
     adds both keys to every member of the roster payload. Their presence is how
     this screen knows the switch can act on a mute or a hold. */
  muted?: boolean;
  held?: boolean;
};

/* Matches the browser-side ceiling the merge list enforces. Shown rather than
   silently applied, because a limit nobody can see is a limit that looks like
   a bug the first time it stops somebody. */
const MAX_CONFERENCE_MEMBERS = 5;

const displayName = (m: ConferenceMember) =>
  `${m?.name || m?.username || ''}`.trim() ||
  `${m?.number || m?.extension || ''}`.trim() ||
  'Unknown';

const identifierOf = (value: unknown): string => {
  const v = normalizeDialTargetUserPart(value).toLowerCase();
  if (!v) return '';
  return /^\+?\d+$/.test(v) ? v.replace(/^\+/, '') : v;
};

/* Timestamps arrive as seconds, milliseconds or an ISO string depending on which
   leg wrote them. Anything unreadable returns null and the row simply omits the
   duration rather than showing "NaN". */
const toMs = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const asNumber = Number(value);
  if (Number.isFinite(asNumber) && String(value).trim() !== '') {
    return asNumber < 1_000_000_000_000 ? asNumber * 1000 : asNumber;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
};

const elapsed = (fromMs: number | null, nowMs: number): string => {
  if (!fromMs) return '';
  const seconds = Math.max(0, Math.floor((nowMs - fromMs) / 1000));
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

const ConferenceParticipants = ({ session }: { session: DialpadSession | null }) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dropping, setDropping] = useState<Record<string, boolean>>({});

  /* One tick a second so the per-person timers move. Cheap, and it stops on
     unmount, which matters because this card is mounted for whole calls. */
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const members = useMemo<ConferenceMember[]>(
    () =>
      Array.isArray(session?.conferenceData?.conference_members)
        ? session!.conferenceData.conference_members
        : [],
    [session?.conferenceData?.conference_members],
  );
  const present = useMemo(() => members.filter((m) => !m?.left), [members]);

  /* Every id this account is known by, because the membership blob names people
     inconsistently depending on which leg wrote the entry. */
  const myIdentifiers = useMemo(() => {
    const set = new Set<string>();
    [
      (user as any)?.sip_credentials?.extension,
      (user as any)?.sip_credentials?.username,
      user?.user_info?.extension,
      (user as any)?.user_info?.username,
    ]
      .map(identifierOf)
      .filter(Boolean)
      .forEach((v) => set.add(v));
    return set;
  }, [user]);

  const isMe = (m: ConferenceMember) =>
    [m?.extension, m?.number, m?.username, m?.uniqueId]
      .map(identifierOf)
      .filter(Boolean)
      .some((v) => myIdentifiers.has(v));

  if (!session?.conferenceData || !present.length) return null;

  /* SELF-ACTIVATING. Mute and hold for one person need two backend patches
     (backend-patches/conference-controls). Until they are installed, pressing
     these would send an event nothing listens for - a control that looks live
     and does nothing. So they stay greyed, with the reason, until the roster
     itself proves the backend is there: the patched esl-manager stamps `muted`
     on every member, and an unpatched one never does. No flag to flip, no second
     frontend deploy, and no moment where the screen lies. */
  const controlsLive = present.some((m) => Object.prototype.hasOwnProperty.call(m || {}, 'muted'));

  const control = (m: ConferenceMember, action: 'mute' | 'unmute' | 'hold' | 'unhold') => {
    const uniqueId = String(m?.uniqueId || '').trim();
    if (!uniqueId || !socketEventsManager || !controlsLive) return;
    /* Tenant and requester are NOT sent: socket-api stamps both from the
       verified token and overwrites anything put here. */
    socketEventsManager.emit('conf-member-control', {
      data: { confId: conferenceId, uniqueId, action, type: 'conf-member-control' },
    });
  };

  const drop = (m: ConferenceMember) => {
    const uniqueId = String(m?.uniqueId || '').trim();
    if (!uniqueId || !socketEventsManager) return;
    setDropping((prev) => ({ ...prev, [uniqueId]: true }));
    socketEventsManager.emit('remove-call-conf', {
      data: {
        confId: conferenceId,
        uniqueId,
        fsServer: m?.fsServer,
        type: 'remove-call-conf',
      },
    });
    toast.info(`Dropping ${displayName(m)} from the call.`);
    /* Cleared on a timer rather than on an acknowledgement: the switch removes
       the leg and the next conference update reflects it, and there is no
       per-request reply to wait for. Long enough to stop a double press. */
    window.setTimeout(() => {
      setDropping((prev) => {
        const next = { ...prev };
        delete next[uniqueId];
        return next;
      });
    }, 4000);
  };

  return (
    <div className="card card-pad console-participants">
      <div className="console-participants-head">
        <span className="sect-title">
          <Ic n="users" size={13} /> On this call
        </span>
        <span className="console-participants-count">
          {present.length} of {MAX_CONFERENCE_MEMBERS}
        </span>
      </div>

      {present.map((m, index) => {
        const uniqueId = String(m?.uniqueId || '').trim();
        const name = displayName(m);
        const mine = isMe(m);
        const joinedMs = toMs(m?.joined ?? m?.joined_at ?? m?.joinedAt ?? m?.start_time);
        const since = elapsed(joinedMs, nowMs);
        /* Dropping the second-to-last person ends the call for everyone, because
           a conference with one party in it is not a conference. Said on the
           button before it is pressed. */
        const lastTwo = present.length <= 2;
        return (
          <div className="console-participant" key={uniqueId || `${name}-${index}`}>
            <span className="console-participant-av">{initialsOf(name)}</span>
            <span className="console-participant-id">
              <span className="console-participant-name">
                {name}
                {mine ? <span className="console-participant-tag">You</span> : null}
                {m?.is_owner ? <span className="console-participant-tag">Host</span> : null}
              </span>
              <span className="console-participant-meta">
                {m?.number || m?.extension ? (
                  <span className="num">{m.number || m.extension}</span>
                ) : null}
                {since ? <span> · {since}</span> : null}
              </span>
            </span>
            <span className="console-participant-actions">
              <button
                type="button"
                className={`console-participant-btn${m?.muted ? ' on' : ''}`}
                disabled={!controlsLive || mine || Boolean(m?.held)}
                title={
                  !controlsLive
                    ? 'Muting one person is not installed on the switch yet. Mute on the bar mutes you, not them.'
                    : mine
                      ? 'Use Mute on the bar for your own microphone'
                      : m?.held
                        ? `${name} is on hold, which already mutes them`
                        : m?.muted
                          ? `Unmute ${name}`
                          : `Mute ${name} - nobody on the call will hear them`
                }
                onClick={() => control(m, m?.muted ? 'unmute' : 'mute')}
              >
                <Ic n={m?.muted ? 'micoff' : 'mic'} size={13} />
              </button>
              <button
                type="button"
                className={`console-participant-btn${m?.held ? ' on' : ''}`}
                disabled={!controlsLive || mine}
                title={
                  !controlsLive
                    ? 'Holding one person is not installed on the switch yet. Hold on the bar holds your own call.'
                    : mine
                      ? 'Use Hold on the bar for your own call'
                      : m?.held
                        ? `Bring ${name} back into the call`
                        : `Hold ${name} - they hear SILENCE, not music, and cannot be heard`
                }
                onClick={() => control(m, m?.held ? 'unhold' : 'hold')}
              >
                <Ic n={m?.held ? 'play' : 'pause'} size={13} />
              </button>
              {mine ? null : (
                <button
                  type="button"
                  className="console-participant-btn danger"
                  disabled={!uniqueId || Boolean(dropping[uniqueId]) || !socketEventsManager}
                  title={
                    !uniqueId
                      ? 'This participant cannot be identified, so they cannot be dropped'
                      : lastTwo
                        ? `Drop ${name}. Only one person would be left, so the call ends.`
                        : `Drop ${name} from the call`
                  }
                  onClick={() => drop(m)}
                >
                  <Ic n="hangup" size={13} />
                  {dropping[uniqueId] ? 'Dropping' : 'Drop'}
                </button>
              )}
            </span>
          </div>
        );
      })}

      <p className="console-participants-note">
        {controlsLive
          ? 'Hold puts one person in silence: they hear nothing and cannot be heard. There is no hold music for a single participant yet.'
          : 'Mute and hold for one person are waiting on the switch — the buttons switch themselves on once it is installed. Drop works now.'}
      </p>
    </div>
  );
};

export default ConferenceParticipants;
