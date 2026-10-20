import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useNameForNumber } from '@/hooks/use-contact-suggestions';
import {
  getUserDisplayName,
  getUserExtension,
  normalizeDialTargetUserPart,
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
 * Presentation only: the one action a row has is the same remove-call-conf
 * request the old roster's "Hangup" sent, offered on the same rule (you host
 * the conference, the row is not you). Who is You / Customer / Colleague is
 * lib/conference-roster.ts.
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
/* As the old roster matched you (dialpad-conference-members-list). */
const idOf = (value: unknown): string => {
  const v = normalizeDialTargetUserPart(value).toLowerCase();
  if (!v) return '';
  return /^\+?\d+$/.test(v) ? v.replace(/^\+/, '') : v;
};
const last10 = (v: string) => v.replace(/\D/g, '').slice(-10);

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
  myName,
  myExtension,
}: {
  row: RosterRow;
  call: DialpadSession | null;
  stageName: string;
  nowMs: number;
  canRemove: boolean;
  onRemove: () => void;
  myName: string;
  myExtension: string;
}) => {
  /* A customer by the call they were before the merge (their lead record
     first), else what the roster could vouch for. Hook always called. */
  const fromCall = useCallPartyName(row.role === 'Customer' ? call : null, row.fallbackName);
  const name =
    row.role === 'You'
      ? 'You'
      : row.role === 'Colleague'
        ? row.fallbackName || `Ext ${row.number}`
        : stageName || fromCall || row.fallbackName || UNKNOWN_CALLER;
  const joinedAt = toMs(row.member.joined ?? row.member.joined_at ?? row.member.joinedAt ?? row.member.start_time);
  const muted = (row.member as any)?.is_muted === true || (row.member as any)?.is_muted === 'true';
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
      {row.role === 'Customer' ? <span className="cx-dial-ctag">can&rsquo;t be muted</span> : null}
      {row.role !== 'You' && canRemove ? (
        <button
          type="button"
          className="cx-dial-ib"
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
  const nameForNumber = useNameForNumber();
  const [nowMs, setNowMs] = useState(() => Date.now());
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
  const calls: RosterCall[] = confCalls.map((s) => {
    const live: any = s.liveCallData || {};
    return {
      id: s.id,
      legIds: [live.b_leg_uuid, live.leg_uuid, live.member_uuid, live.call_uuid, live.uuid]
        .map((v) => String(v || '').trim())
        .filter(Boolean),
      number: callNumberOf(s),
    };
  });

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
    phoneBookName: (n) => nameForNumber(n),
    calls,
  });
  /* Today's rule for the roster's hang-up, unchanged: a present member
     carrying your extension / username is the conference's owner. */
  const mine = new Set(
    myIdentifiers
      .map((v) => idOf(v))
      .filter(Boolean),
  );
  const iAmHost = members.some(
    (m) =>
      !m?.left &&
      m?.is_owner === true &&
      [m.extension, m.number, m.username, m.uniqueId]
        .map((v) => idOf(v))
        .some((v) => v && mine.has(v)),
  );
  const hasColleague = rows.some((r) => r.role === 'Colleague');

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
