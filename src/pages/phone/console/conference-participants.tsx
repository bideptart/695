import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useDialpad } from '@/hooks/use-dialpad';
import { normalizeDialTargetUserPart } from '@/lib/extension-utility';
import { conferenceMemberIdentity } from '@/lib/conference-member-identity';
import { initialsOf, realNameOrEmpty } from './copilot-adapter';
import { useCallerName } from './use-caller-name';
import { Ic } from './icons';
import { mmss, sessionSeconds } from './use-console-call';

type ConferenceMember = {
  name?: string;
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
  is_muted?: boolean | string | null;
  muted?: boolean | string | null;
  is_held?: boolean | string | null;
  held?: boolean | string | null;
  /** Extension of whoever brought this person in (from the call manager). */
  added_by?: string | null;
};

type MemberAction = 'mute' | 'unmute' | 'hold' | 'unhold' | 'drop';
type PendingAction = { action: MemberAction; expiresAt: number };

const identifierOf = (value: unknown): string => {
  const v = normalizeDialTargetUserPart(value).toLowerCase();
  if (!v) return '';
  return /^\+?\d+$/.test(v) ? v.replace(/^\+/, '') : v;
};

const booleanStateOf = (raw: unknown): boolean | null => {
  if (typeof raw === 'boolean') return raw;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return null;
};
const mutedOf = (member: ConferenceMember) => booleanStateOf(member.is_muted ?? member.muted);
const heldOf = (member: ConferenceMember) => booleanStateOf(member.is_held ?? member.held);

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

const ConferenceParticipants = ({
  session,
  recording = false,
}: {
  session: DialpadSession | null;
  /** effective recording state of the call (company rule included) */
  recording?: boolean;
}) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const dialpad = useDialpad();
  const { callerName, resolveName } = useCallerName();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pending, setPending] = useState<Record<string, PendingAction>>({});
  /* "People in this call" starts open; the agent can fold it to one line. */
  const [peopleOpen, setPeopleOpen] = useState(true);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const members = useMemo<ConferenceMember[]>(
    () => Array.isArray(session?.conferenceData?.conference_members)
      ? session!.conferenceData.conference_members
      : [],
    [session?.conferenceData?.conference_members],
  );
  const present = useMemo(() => members.filter((m) => !m?.left), [members]);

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

  /* Each browser call by its switch leg ids, so a member can be matched to the
     call it was before the merge - that call still knows who was dialled. */
  const callByLeg = useMemo(() => {
    const map = new Map<string, { name: string; number: string }>();
    Object.values(dialpad.sessions || {}).forEach((leg: any) => {
      const live = leg?.liveCallData || {};
      const identity = { name: callerName(leg), number: String(leg?.remoteNumber || '').trim() };
      [live.b_leg_uuid, live.leg_uuid, live.member_uuid, live.call_uuid]
        .map((id) => String(id || '').trim())
        .filter(Boolean)
        .forEach((id) => { if (!map.has(id)) map.set(id, identity); });
    });
    return map;
  }, [dialpad.sessions, callerName]);
  const identityOf = (member: ConferenceMember) =>
    conferenceMemberIdentity(member, {
      resolveName,
      realName: realNameOrEmpty,
      callForLeg: (id) => callByLeg.get(id) || null,
    });

  const isMe = (m: ConferenceMember) =>
    [m?.extension, m?.number, m?.username, m?.uniqueId]
      .map(identifierOf)
      .filter(Boolean)
      .some((v) => myIdentifiers.has(v));
  /* Who brought a person in, for everyone on the conference to see. */
  const addedByLabel = (member: ConferenceMember) => {
    const extension = String(member?.added_by || '').trim();
    if (!extension) return '';
    if (myIdentifiers.has(identifierOf(extension))) return 'Added by you';
    return `Added by ${realNameOrEmpty(resolveName(extension)) || `ext ${extension}`}`;
  };
  /* Only the page's own stand-in (stage-column: the switch's conference never
     reached this page), so nobody here has the id the call service needs to
     mute, hold or hang up one person. */
  const isPlaceholder = Boolean(session?.conferenceData?.local);
  const iAmHost = present.some((m) => m.is_owner === true && isMe(m));
  const canManageOthers = !isPlaceholder && iAmHost;
  /* The agent owns the workspace controls above. This list is the people on
     the other end of the call, so a two-caller conference stays two equal
     caller cards after Merge instead of collapsing into one generic call. */
  const callers = present.filter((member) => !isMe(member));

  // Socket commands are requests. Only a fresh conference update can confirm
  // their effect; a timeout leaves the button retryable and tells the agent.
  useEffect(() => {
    const completed: string[] = [];
    const expired: string[] = [];
    Object.entries(pending).forEach(([id, request]) => {
      const member = members.find((m) => String(m.uniqueId || '').trim() === id);
      const confirmed = request.action === 'drop'
        ? !member || Boolean(member.left)
        : request.action === 'mute' || request.action === 'unmute'
          ? member && mutedOf(member) === (request.action === 'mute')
          : member && heldOf(member) === (request.action === 'hold');
      if (confirmed) completed.push(id);
      else if (nowMs >= request.expiresAt) expired.push(id);
    });
    if (!completed.length && !expired.length) return;
    if (expired.length) toast.error('The conference did not confirm that action. Check the call and try again.');
    setPending((current) => {
      const next = { ...current };
      [...completed, ...expired].forEach((id) => delete next[id]);
      return next;
    });
  }, [members, nowMs, pending]);

  if (!session?.conferenceData) return null;

  const controlMember = (member: ConferenceMember, action: MemberAction) => {
    const uniqueId = String(member.uniqueId || '').trim();
    if (!conferenceId || !uniqueId || !canManageOthers || isMe(member) || !socketEventsManager?.connected || pending[uniqueId]) return;
    setPending((current) => ({ ...current, [uniqueId]: { action, expiresAt: Date.now() + 10000 } }));
    socketEventsManager.emit('conf-member-control', {
      data: { confId: conferenceId, uniqueId, action },
    });
  };

  const host = present.find((m) => m.is_owner === true);
  const hostLine = iAmHost
    ? 'You are the host'
    : host
      ? `${identityOf(host).name} is the host`
      : 'Conference';
  const held = Boolean(session?.isOnHold);

  return (
    <section
      className="card card-pad console-live-calls console-participants"
      aria-label="Conference callers"
    >
      {/* The conference itself, like the single-call card: what it is, how
          long, and whether it is being recorded. */}
      <div className="pc-conf-head">
        <span className="pc-conf-av" aria-hidden="true">
          <Ic n="users" size={20} />
          <span className={`pc-av-dot ${held ? 'is-held' : 'is-live'}`} />
        </span>
        <span className="pc-conf-title">
          <strong>Conference call</strong>
          <small>
            {present.length} {present.length === 1 ? 'person' : 'people'} · {hostLine}
          </small>
        </span>
        <span className="pc-solo-time">
          <b className="num">{mmss(sessionSeconds(session))}</b>
          <span className={`pc-pill ${held ? 'held' : 'live'}`}>
            <i />
            {held ? 'On hold' : 'Connected'}
          </span>
        </span>
      </div>
      {recording ? (
        <span className="pc-conf-rec">
          <i aria-hidden="true" />
          This conference is being recorded
        </span>
      ) : null}

      <details
        className="pc-conf-people"
        open={peopleOpen}
        onToggle={(event) => setPeopleOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
      <summary className="console-live-calls-head pc-conf-label">
        <strong>People in this call ({callers.length})</strong>
        <span className="pc-conf-names">
          {callers.map((member) => identityOf(member).name).join(', ')}
        </span>
        <Ic n="chev" size={14} className="pc-conf-chev" />
      </summary>

      {isPlaceholder && callers.length ? (
        <p className="console-participants-note pc-conf-wait">
          The call service has not sent this conference’s details to this page, so one person cannot be
          muted, held or hung up on their own, and nobody new can be added. Mute, Hold and End call above
          still work for the whole call.
        </p>
      ) : null}

      {/* Only the host may mute, hold or hang up another caller, so nobody else
         is shown buttons they cannot use - just this one line saying why. */}
      {callers.length > 0 && !canManageOthers && !isPlaceholder ? (
        <p className="console-participants-note">Only the host can mute, hold or hang up callers.</p>
      ) : null}

      {!callers.length ? (
        <p className="console-participants-note" role="status">Connecting callers…</p>
      ) : callers.map((member, index) => {
        const uniqueId = String(member.uniqueId || '').trim();
        const { name, number } = identityOf(member);
        const muted = mutedOf(member);
        const held = heldOf(member);
        const activeAction = pending[uniqueId]?.action;
        const joinedMs = toMs(member.joined ?? member.joined_at ?? member.joinedAt ?? member.start_time);
        const since = elapsed(joinedMs, nowMs);
        const controlsAvailable = Boolean(uniqueId && conferenceId && canManageOthers && socketEventsManager?.connected);
        return (
          <article className="console-live-leg" key={uniqueId || `${name}-${index}`}>
            {/* One line per person: who, how long, who added them, and the
                host's three controls as icons (their names stay for screen
                readers and in the tooltip). */}
            <div className="console-live-leg-identity pc-conf-row">
              <span className="console-live-leg-avatar">{initialsOf(name) || <Ic n="user" size={14} />}</span>
              <span className="console-live-leg-name">
                <strong>{name}</strong>
                <small>
                  {number && number !== name ? <span className="num">{number}</span> : number ? 'Not in contacts' : 'Caller'}
                  {since ? <span className="num"> · {since}</span> : null}
                  {addedByLabel(member) ? <span> · {addedByLabel(member)}</span> : index === 0 ? <span> · First caller</span> : null}
                  {member.is_owner === true ? <span> · Host</span> : null}
                </small>
              </span>
              <span className={`console-live-leg-status${held ? ' held' : ''}${muted === true && !held ? ' muted' : ''}`}>
                {held === true ? 'On hold' : muted === true ? 'Muted' : 'In call'}
              </span>
              {canManageOthers ? (
                <span className="console-live-leg-actions pc-conf-acts">
                  <button
                    type="button"
                    className={`${muted ? 'muted' : ''}${activeAction === 'mute' || activeAction === 'unmute' ? ' busy' : ''}`}
                    /* A held caller is muted by the hold itself; unmuting them would let
                       the room hear them while they listen to the hold music. */
                    disabled={!controlsAvailable || muted === null || held === true || Boolean(activeAction)}
                    aria-label={`${muted ? 'Unmute' : 'Mute'} ${name}`}
                    aria-pressed={muted === true}
                    title={muted === null ? 'Waiting for mute status from the call service' : held ? `Resume ${name} first` : `${muted ? 'Unmute' : 'Mute'} ${name}`}
                    onClick={() => controlMember(member, muted ? 'unmute' : 'mute')}
                  >
                    <Ic n={muted ? 'micoff' : 'mic'} size={15} />
                    <span className="pc-sr">{activeAction === 'mute' ? 'Muting…' : activeAction === 'unmute' ? 'Unmuting…' : muted ? 'Unmute' : 'Mute'}</span>
                  </button>
                  <button
                    type="button"
                    className={`${held ? 'muted' : ''}${activeAction === 'hold' || activeAction === 'unhold' ? ' busy' : ''}`}
                    disabled={!controlsAvailable || held === null || Boolean(activeAction)}
                    aria-label={`${held ? 'Resume' : 'Hold'} ${name}`}
                    aria-pressed={held === true}
                    title={held === null ? 'Waiting for hold status from the call service' : `${held ? 'Resume' : 'Hold'} ${name}`}
                    onClick={() => controlMember(member, held ? 'unhold' : 'hold')}
                  >
                    <Ic n={held ? 'play' : 'pause'} size={15} />
                    <span className="pc-sr">{activeAction === 'hold' ? 'Holding…' : activeAction === 'unhold' ? 'Resuming…' : held ? 'Resume' : 'Hold'}</span>
                  </button>
                  <button
                    type="button"
                    className={`danger${activeAction === 'drop' ? ' busy' : ''}`}
                    disabled={!controlsAvailable || Boolean(activeAction)}
                    aria-label={`Hang up ${name}`}
                    title={`Hang up ${name} from this conference`}
                    onClick={() => controlMember(member, 'drop')}
                  >
                    <Ic n="hangup" size={16} fill />
                    <span className="pc-sr">{activeAction === 'drop' ? 'Hanging up…' : 'Hang up this call'}</span>
                  </button>
                </span>
              ) : null}
            </div>
          </article>
        );
      })}
      </details>
    </section>
  );
};

export default ConferenceParticipants;
