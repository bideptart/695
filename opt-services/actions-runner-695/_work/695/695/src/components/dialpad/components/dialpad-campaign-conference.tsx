import { useEffect, useMemo, useState } from 'react';
import { Mic, MicOff, X } from 'lucide-react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useContactBook } from '@/hooks/use-contact-suggestions';
import {
  getUserDisplayName,
  getUserExtension,
} from '@/lib/extension-utility';
import { ownNameOf, UNKNOWN_CALLER } from '@/lib/call-party-name';
import {
  conferenceRoster,
  isOutsideNumber,
  rosterInitials,
  type RosterCall,
  type RosterMember,
  type RosterRow,
} from '@/lib/conference-roster';
import { getHeaderFirstValue } from '../session-display';
import { useCallPartyName } from './use-call-party-name';

/* ---------------------------------------------------------------------------
 * "N on this call" - the campaign call screen's conference block, drawn
 * inline above the customer card as the owner's prototype has it (20 Oct
 * 2026). It replaces the "People on this call" sheet that covered the card.
 *
 * Each row but yours has Mute / Unmute - the same conf-member-control
 * request /phone's conference card sends, confirmed only by the member's
 * `is_muted` in a later conference update (a toast when none comes) - and
 * the remove-call-conf request the old roster's "Hangup" sent. The call
 * service obeys only the host, so a non-host sees Mute disabled and why
 * (owner, 20 Oct 2026: "why is the mute option not showing for added
 * users"). Who is You / Customer / Colleague is lib/conference-roster.ts.
 * ------------------------------------------------------------------------- */

type Props = {
  /** The call on the stage; it carries the conference. */
  session: DialpadSession;
  /** The stage's name and number for the customer of this call. */
  customerName: string;
  customerNumber: string;
};

const toMs = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  const raw = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    return n < 1e12 ? n * 1000 : n;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
};
const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${pad(h)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};
const last10 = (v: string) => v.replace(/\D/g, '').slice(-10);

/* The call service's word on a member's mute (null until it says). */
const mutedOf = (member: RosterMember): boolean | null => {
  const raw = (member as any)?.is_muted ?? (member as any)?.muted;
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  return null;
};
type MuteAction = 'mute' | 'unmute';
const CONTROL_TIMEOUT_MS = 10_000;

/* A saved contact's name the call's own contact lookup found (an exact
   number lookup on the server - the same one the header reads). */
const contactInfoName = (s: DialpadSession | null): string => {
  const info: any = s?.contactInfo || {};
  const merged = [info?.first_name || info?.firstName || info?.name?.first, info?.last_name || info?.lastName || info?.name?.last]
    .filter(Boolean)
    .join(' ')
    .trim();
  return merged || (typeof info?.name === 'string' ? info.name.trim() : '');
};

/* The number a browser call was with: the switch's X-ContactNumber for an
   inbound campaign caller, else the remote party. */
const callNumberOf = (s: DialpadSession) => {
  const options = [
    getHeaderFirstValue(s.headers, 'x-contactnumber'),
    getHeaderFirstValue(s.headers, 'x-displaynumber'),
    String(s.remoteNumber || ''),
  ].map((v) => String(v || '').trim());
  return options.find((v) => isOutsideNumber(v)) || options[2];
};

const Row = ({
  row,
  call,
  stageName,
  nowMs,
  canRemove,
  onRemove,
  muteState,
  onMute,
  myName,
  myExtension,
}: {
  row: RosterRow;
  call: DialpadSession | null;
  stageName: string;
  nowMs: number;
  canRemove: boolean;
  onRemove: () => void;
  /** null for you; else whether / why Mute can be pressed. */
  muteState: { disabledReason: string; pending: MuteAction | null } | null;
  onMute: (action: MuteAction) => void;
  myName: string;
  myExtension: string;
}) => {
  /* A customer by the call they were before the merge (their lead record
     first), else a saved contact whose number is exactly theirs. Hook always
     called. */
  const fromCall = useCallPartyName(
    row.role === 'Customer' ? call : null,
    row.fallbackName || (row.role === 'Customer' ? contactInfoName(call) : ''),
  );
  const name =
    row.role === 'You'
      ? 'You'
      : row.role === 'Colleague'
        ? row.fallbackName || `Ext ${row.number}`
        : stageName || fromCall || row.fallbackName || UNKNOWN_CALLER;
  const joinedAt = toMs(row.member.joined ?? row.member.joined_at ?? row.member.joinedAt ?? row.member.start_time);
  const muted = mutedOf(row.member) === true;
  const who = name === UNKNOWN_CALLER ? 'this caller' : name;
  const busy = muteState?.pending || null;
  const detail = [
    row.role === 'You' ? (myExtension ? `ext ${myExtension}` : '') : row.role,
    row.role === 'Colleague' && row.number ? `ext ${row.number}` : row.role === 'Customer' ? row.number : '',
    muted ? 'muted' : '',
  ].filter(Boolean);
  return (
    <li className="cx-dial-crow" data-role={row.role.toLowerCase()}>
      <span className="cx-dial-tav" aria-hidden="true">
        {rosterInitials(row.role === 'You' ? myName : name === UNKNOWN_CALLER ? '' : name)}
      </span>
      <div className="cx-dial-cwho">
        <b>{name}</b>
        <small>
          {detail.map((part, i) => (
            <span key={i} className={i === 1 && row.role === 'Customer' ? 'cx-dial-mono' : undefined}>
              {i ? ' · ' : ''}
              {part}
            </span>
          ))}
        </small>
      </div>
      {joinedAt ? <span className="cx-dial-ctime cx-dial-mono">{mmss(nowMs - joinedAt)}</span> : null}
      {muteState ? (
        <button
          type="button"
          className={`cx-dial-ib cx-dial-mute${muted ? ' is-muted' : ''}${busy ? ' is-busy' : ''}`}
          aria-label={busy === 'mute' ? 'Muting' : busy === 'unmute' ? 'Unmuting' : muted ? `Unmute ${who}` : `Mute ${who}`}
          aria-pressed={muted}
          aria-busy={busy ? true : undefined}
          disabled={Boolean(muteState.disabledReason || busy)}
          title={muteState.disabledReason || (busy ? (busy === 'mute' ? 'Muting…' : 'Unmuting…') : `${muted ? 'Unmute' : 'Mute'} ${who}`)}
          onClick={() => onMute(muted ? 'unmute' : 'mute')}
        >
          {muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
        </button>
      ) : null}
      {row.role !== 'You' && canRemove ? (
        <button
          type="button"
          className="cx-dial-ib cx-dial-rm"
          aria-label="Remove from call"
          title={`Remove ${name === UNKNOWN_CALLER ? 'this caller' : name} from the call`}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
};

const DialpadCampaignConference = ({ session, customerName, customerNumber }: Props) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const { sessions } = useDialpad();
  const { users } = useUsersDirectory();
  const { contacts } = useContactBook();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pending, setPending] = useState<Record<string, { action: MuteAction; expiresAt: number }>>({});
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const members = (
    Array.isArray(session?.conferenceData?.conference_members) ? session.conferenceData.conference_members : []
  ) as RosterMember[];

  const directory = useMemo(() => {
    const map = new Map<string, string>();
    (users || []).forEach((u: any) => {
      const ext = getUserExtension(u);
      const name = getUserDisplayName(u);
      if (ext && name && name !== 'Unknown User' && !map.has(ext)) map.set(ext, name);
    });
    return map;
  }, [users]);

  /* This browser's calls in the same conference (each was one person before
     the merge). */
  const confCalls = useMemo(
    () =>
      Object.values(sessions || {}).filter(
        (s) => s?.id && conferenceId && String(s.conferenceData?.conference_id || '').trim() === conferenceId,
      ),
    [conferenceId, sessions],
  );
  const toRosterCall = (s: DialpadSession): RosterCall => {
    const live: any = s.liveCallData || {};
    return {
      id: s.id,
      legIds: [live.b_leg_uuid, live.leg_uuid, live.member_uuid, live.call_uuid, live.uuid]
        .map((v) => String(v || '').trim())
        .filter(Boolean),
      number: callNumberOf(s),
    };
  };
  const calls: RosterCall[] = confCalls.map(toRosterCall);
  /* A call of ours that ended into this conference: the pre-merge call of an
     on-net caller is often already in wrap-up when the conference's members
     arrive, so it never carried the conference (owner, 20 Oct 2026: the USA
     Number caller's row lost its +12135103420). Ended since the conference
     began (a minute's grace), in no other conference; latest ended first. */
  const confStart = Math.min(
    ...members.map((m) => toMs(m.joined ?? m.joined_at ?? m.joinedAt ?? m.start_time) ?? Infinity),
  );
  const recentCalls: RosterCall[] = Object.values(sessions || {})
    .filter((s) => {
      if (!s?.id || confCalls.includes(s)) return false;
      const otherConf = String(s.conferenceData?.conference_id || '').trim();
      if (otherConf && otherConf !== conferenceId) return false;
      const endedAt = toMs(s.endedAt);
      if (String(s.status || '') !== 'ended' || !endedAt) return false;
      return Number.isFinite(confStart) ? endedAt >= confStart - 60_000 : true;
    })
    .sort((a, b) => (toMs(b.endedAt) || 0) - (toMs(a.endedAt) || 0))
    .map(toRosterCall);

  const myIdentifiers = [
    user?.user_info?.extension,
    (user as any)?.sip_credentials?.extension,
    (user as any)?.extension,
    (user as any)?.user_info?.username,
    (user as any)?.sip_credentials?.username,
  ];
  const rows = conferenceRoster(members, {
    myIdentifiers,
    myName: ownNameOf(user),
    directoryName: (ext) => directory.get(ext) || '',
    phoneBook: contacts,
    calls,
    recentCalls,
  });
  /* Host: the member the roster picked as You is the conference's owner.
     Not "any owner carrying your ext" - an on-net caller from another
     company can carry ext 1000 too and own the conference, and the call
     service would refuse every request (20 Oct 2026). */
  const iAmHost = rows.some((r) => r.role === 'You' && r.member?.is_owner === true);
  const hasColleague = rows.some((r) => r.role === 'Colleague');
  /* Only the page's own stand-in: nobody here has the ids the call service
     needs. */
  const isPlaceholder = Boolean(session?.conferenceData?.local);

  /* A mute request is only a request: a later conference update showing the
     member's is_muted settles it, else after 10 s the button is free again
     and the agent is told (as /phone does). */
  useEffect(() => {
    const done: string[] = [];
    let expired = false;
    Object.entries(pending).forEach(([id, request]) => {
      const member = members.find((m) => String(m?.uniqueId || '').trim() === id);
      if (!member || member.left || mutedOf(member) === (request.action === 'mute')) done.push(id);
      else if (nowMs >= request.expiresAt) {
        done.push(id);
        expired = true;
      }
    });
    if (!done.length) return;
    if (expired) toast.error('The conference did not confirm that action. Check the call and try again.');
    setPending((current) => {
      const next = { ...current };
      done.forEach((id) => delete next[id]);
      return next;
    });
  }, [members, nowMs, pending]);

  const muteStateOf = (row: RosterRow) => {
    if (row.role === 'You') return null;
    const uniqueId = String(row.member?.uniqueId || '').trim();
    const disabledReason = !iAmHost
      ? 'Only the host can mute others'
      : isPlaceholder || !uniqueId || !conferenceId
        ? 'Waiting for the call service'
        : !socketEventsManager?.connected
          ? 'Not connected to the call service'
          : mutedOf(row.member) === null
            ? 'Waiting for mute status from the call service'
            : '';
    return { disabledReason, pending: pending[uniqueId]?.action || null };
  };
  const mute = (row: RosterRow, action: MuteAction) => {
    const uniqueId = String(row.member?.uniqueId || '').trim();
    const state = muteStateOf(row);
    if (!state || state.disabledReason || state.pending) return;
    setPending((current) => ({ ...current, [uniqueId]: { action, expiresAt: Date.now() + CONTROL_TIMEOUT_MS } }));
    socketEventsManager?.emit('conf-member-control', { data: { confId: conferenceId, uniqueId, action } });
  };

  const remove = (member: RosterMember) => {
    socketEventsManager?.emit('remove-call-conf', {
      data: {
        confId: conferenceId,
        uniqueId: String(member?.uniqueId || '').trim(),
        fsServer: member?.fsServer,
        type: 'remove-call-conf',
      },
    });
  };

  const isStageCustomer = (row: RosterRow) =>
    row.role === 'Customer' &&
    ((row.callId && row.callId === session.id) ||
      (Boolean(row.number) && last10(row.number) === last10(customerNumber) && last10(customerNumber).length >= 7));
  const first = customerName && customerName !== UNKNOWN_CALLER ? customerName.split(/\s+/)[0] : 'the customer';

  return (
    <section className="cx-dial-conf" aria-label="People on this call" data-conference-people>
      <div className="cx-dial-confh">
        <b>{rows.length ? `${rows.length} on this call` : 'Conference'}</b>
        <span>
          {!rows.length
            ? 'Waiting for the call service to say who is on the call.'
            : hasColleague
              ? `If you leave, ${first} stays with your colleague.`
              : ''}
        </span>
      </div>
      {rows.length ? (
        <ul className="cx-dial-crows">
          {rows.map((row) => (
            <Row
              key={row.key}
              row={row}
              call={confCalls.find((s) => s.id === row.callId) || null}
              stageName={isStageCustomer(row) && customerName !== UNKNOWN_CALLER ? customerName : ''}
              nowMs={nowMs}
              canRemove={iAmHost}
              onRemove={() => remove(row.member)}
              muteState={muteStateOf(row)}
              onMute={(action) => mute(row, action)}
              myName={ownNameOf(user)}
              myExtension={String(user?.user_info?.extension || '').trim()}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
};

export default DialpadCampaignConference;
