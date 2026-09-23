import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { normalizeDialTargetUserPart } from '@/lib/extension-utility';
import { Ic } from './icons';
import { initialsOf } from './copilot-adapter';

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
};

type MemberAction = 'mute' | 'unmute' | 'hold' | 'unhold' | 'drop';
type PendingAction = { action: MemberAction; expiresAt: number };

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

const ConferenceParticipants = ({ session }: { session: DialpadSession | null }) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pending, setPending] = useState<Record<string, PendingAction>>({});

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

  const isMe = (m: ConferenceMember) =>
    [m?.extension, m?.number, m?.username, m?.uniqueId]
      .map(identifierOf)
      .filter(Boolean)
      .some((v) => myIdentifiers.has(v));
  const canManageOthers = present.some((m) => m.is_owner === true && isMe(m));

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

  return (
    <section className="card card-pad console-participants" aria-label="Conference participants">
      <div className="console-participants-head">
        <span className="sect-title"><Ic n="users" size={13} /> On this call</span>
        <span className="console-participants-count">{present.length} of {MAX_CONFERENCE_MEMBERS}</span>
      </div>

      {!present.length ? (
        <p className="console-participants-note" role="status">Connecting participants…</p>
      ) : present.map((member, index) => {
        const uniqueId = String(member.uniqueId || '').trim();
        const name = displayName(member);
        const mine = isMe(member);
        const muted = mutedOf(member);
        const held = heldOf(member);
        const activeAction = pending[uniqueId]?.action;
        const joinedMs = toMs(member.joined ?? member.joined_at ?? member.joinedAt ?? member.start_time);
        const since = elapsed(joinedMs, nowMs);
        const controlsAvailable = Boolean(uniqueId && conferenceId && canManageOthers && socketEventsManager?.connected);
        return (
          <div className="console-participant" key={uniqueId || `${name}-${index}`}>
            <span className="console-participant-av">{initialsOf(name)}</span>
            <span className="console-participant-id">
              <span className="console-participant-name">
                {name}
                {mine ? <span className="console-participant-tag">You</span> : null}
                {member.is_owner ? <span className="console-participant-tag">Host</span> : null}
              </span>
              <span className="console-participant-meta">
                {member.number || member.extension ? <span className="num">{member.number || member.extension}</span> : null}
                {since ? <span> · {since}</span> : null}
                {muted === true ? <span> · Muted</span> : null}
                {held === true ? <span> · On hold</span> : null}
              </span>
            </span>
            {!mine ? (
              <span className="console-participant-actions">
                <button
                  type="button"
                  className={`console-participant-btn${muted ? ' muted' : ''}`}
                  disabled={!controlsAvailable || muted === null || Boolean(activeAction)}
                  aria-label={`${muted ? 'Unmute' : 'Mute'} ${name}`}
                  aria-pressed={muted === true}
                  title={!canManageOthers ? 'Only the conference host can control another person' : muted === null ? 'Waiting for mute status from the call service' : `${muted ? 'Unmute' : 'Mute'} ${name}`}
                  onClick={() => controlMember(member, muted ? 'unmute' : 'mute')}
                >
                  <Ic n="micoff" size={13} />
                  {activeAction === 'mute' ? 'Muting…' : activeAction === 'unmute' ? 'Unmuting…' : muted ? 'Unmute' : 'Mute'}
                </button>
                <button
                  type="button"
                  className={`console-participant-btn${held ? ' held' : ''}`}
                  disabled={!controlsAvailable || held === null || Boolean(activeAction)}
                  aria-label={`${held ? 'Resume' : 'Hold'} ${name}`}
                  aria-pressed={held === true}
                  title={!canManageOthers ? 'Only the conference host can control another person' : held === null ? 'Waiting for hold status from the call service' : `${held ? 'Resume' : 'Hold'} ${name}`}
                  onClick={() => controlMember(member, held ? 'unhold' : 'hold')}
                >
                  <Ic n="pause" size={13} />
                  {activeAction === 'hold' ? 'Holding…' : activeAction === 'unhold' ? 'Resuming…' : held ? 'Resume' : 'Hold'}
                </button>
                <button
                  type="button"
                  className="console-participant-btn danger"
                  disabled={!controlsAvailable || Boolean(activeAction)}
                  aria-label={`Hang up ${name}`}
                  title={!canManageOthers ? 'Only the conference host can hang up another person' : `Hang up ${name} from this call`}
                  onClick={() => controlMember(member, 'drop')}
                >
                  <Ic n="hangup" size={13} />
                  {activeAction === 'drop' ? 'Hanging up…' : 'Hang up'}
                </button>
              </span>
            ) : null}
          </div>
        );
      })}
    </section>
  );
};

export default ConferenceParticipants;
