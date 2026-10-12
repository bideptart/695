import type { DialpadSession } from '@/context/dialpad-context';
import CustomAvatar from '@/components/custom/custom-avatar';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useTransferPermissions } from '@/hooks/use-transfer-permissions';
import { useUser } from '@/hooks/use-user';
import { fetchAllPages, PEOPLE_MAX_PAGES } from '@/lib/fetch-all-pages';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import { handleAlert } from '@/lib/utils';
import {
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForMember,
} from '@/pages/monitoring/live-call-helpers';
import { getUserList } from '@/services/api';
import { apiClient, type CustomAxiosRequestConfig } from '@/services/api/axios';
import { routes } from '@/services/api/routes';
import { useQuery } from '@tanstack/react-query';
import { AsYouType, parsePhoneNumber } from 'libphonenumber-js/max';
import {
  ArrowRightLeft,
  Check,
  Headset,
  History,
  Keyboard,
  MergeIcon,
  Phone,
  Search,
  BookUser,
  UserPlus,
  Users,
  Voicemail,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { MAX_DIAL_LENGTH } from '../constants';
import { useContactSuggestions } from '@/hooks/use-contact-suggestions';
import { useRecentCallNumbers } from '@/pages/phone/console/recent-call-numbers';
import {
  participantKey,
  startAutoMerge,
  startConferenceInviteWatch,
} from '../utils/campaign-auto-merge';
import DialpadConferenceMembersList from './dialpad-conference-members-list';
import DialpadMergeList from './dialpad-merge-list';

/**
 * The campaign call screen's Transfer / Add sheet, drawn as the owner's
 * campaigns-role prototype draws it (12 Oct 2026): a white card floating over
 * the middle column, above the dock, with the customer card left at full size
 * behind it. The owner's report was that Transfer and Add squeezed the old
 * phone panels into half a column under the card, and Transfer had no proper
 * way back.
 *
 * Nothing about what a transfer or an add DOES is new. The same calls the old
 * panels made are made here:
 *   Transfer now      handleTransfer('transfer_now', target)
 *   Ask first         handleTransfer('speak_first', target)
 *   To their voicemail handleTransfer('transfer_now', '*99' + extension) - the
 *                     switch's own "drop into that person's mailbox" code
 *                     (fs-xml-api dialplan_service.py, the same one the /phone
 *                     console's voicemail button sends)
 *   Talk to them first makeCall(target), the calls stay separate
 *   Add straight in   makeCall(target), then the Merge panel's merge when they
 *                     answer (utils/campaign-auto-merge.ts)
 * and, in a conference, both Add buttons invite the person straight in with
 * add-call-conf, as the console's add screen does.
 *
 * The company's transfer rules (use-transfer-permissions) are checked when a
 * row is drawn - the reason is printed on the row - and again at the press.
 */

export type CampaignCallSheetMode = 'transfer' | 'add-user' | 'merge' | 'conference-members';

type Props = {
  mode: CampaignCallSheetMode;
  session: DialpadSession | null;
  onClose: () => void;
};

type DirectoryUser = {
  uuid: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  extension?: string;
  profile?: string | null;
  role?: string;
};

type Target = {
  key: string;
  kind: 'person' | 'queue' | 'number' | 'recent' | 'contact';
  /* The heading the row sits under, as the old Add panel grouped them. */
  group?: string;
  name: string;
  dial: string;
  status: string;
  /* Why this row cannot be used; it is shown as the row's second line. */
  blocked?: string;
  profile?: string;
  showPresence?: boolean;
};

/* The browser-side ceiling the Merge panel and the console enforce. */
const MAX_CONFERENCE_MEMBERS = 5;

/* ---- the transfer list's number helpers (dialpad-transfer-list.tsx) ---- */
const normalizeTarget = (value?: string | null) => String(value || '').replace(/\s+/g, '').trim();
const isFeatureCode = (value: string) => value.startsWith('*') || value.startsWith('#');
const sanitizeNumber = (value: string): string =>
  String(value || '')
    .replace(/[^0-9*#+]/g, '')
    .slice(0, MAX_DIAL_LENGTH);
const formatNumber = (value: string): string => {
  const trimmedValue = value.trim();
  const typedDigits = value.replace(/\D/g, '');
  if (!trimmedValue || typedDigits.length <= 4 || isFeatureCode(trimmedValue)) return value;
  const candidates = trimmedValue.startsWith('+')
    ? [`+${typedDigits}`]
    : [`+${typedDigits}`, `+1${typedDigits}`];
  for (const candidate of candidates) {
    try {
      const parsed = parsePhoneNumber(candidate);
      if (parsed?.country) return parsed.formatInternational();
    } catch {
      // not a number this country table knows
    }
  }
  for (const candidate of candidates) {
    try {
      const asYouType = new AsYouType().input(candidate);
      if (asYouType) return asYouType;
    } catch {
      // as typed
    }
  }
  return value;
};
const matchKey = (value?: string | null) => {
  const normalized = normalizeTarget(value).toLowerCase();
  if (!normalized) return '';
  const userPart = (normalized.startsWith('sip:') ? normalized.slice(4) : normalized).split('@')[0] || '';
  return /^\+?\d+$/.test(userPart) ? userPart.replace(/^\+/, '') : userPart;
};
const isTerminal = (leg?: DialpadSession | null) =>
  !leg || ['ended', 'failed'].includes(String(leg.status || '').toLowerCase());
const nameOf = (user: DirectoryUser) =>
  `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email || 'Unknown user';

/* The words for the presence dot CustomAvatar draws, from the same two
   sources it reads: the presence broadcast and the live calls. */
const PRESENCE_WORDS: Record<string, string> = {
  call: 'On a call',
  online: 'Available',
  busy: 'Busy',
  dnd: 'Do not disturb',
  offline: 'Offline',
};

const SHEET_TOP_GAP = 84;

const SheetFrame = ({
  title,
  icon,
  label,
  onClose,
  className = '',
  children,
}: {
  title: string;
  icon: ReactNode;
  label: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [maxHeight, setMaxHeight] = useState<number | null>(null);

  /* The prototype's sheet is as tall as the middle column allows, less a strip
     at the top so the customer's name stays in sight. The sheet hangs above
     the dock, so that room is measured rather than guessed: the column above
     the dock differs with a second call, a banner or a 1366x615 laptop. */
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const anchor = element.offsetParent as HTMLElement | null;
    const column = element.closest('.cx-dial-cols') as HTMLElement | null;
    if (!anchor || !column) return;
    const measure = () => {
      const room = anchor.getBoundingClientRect().top - column.getBoundingClientRect().top - 8;
      const preferred = room - SHEET_TOP_GAP;
      setMaxHeight(Math.max(Math.min(room - 8, 220), preferred));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(column);
    observer?.observe(anchor);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`cx-dial-sheet cx-dial-xsheet ${className}`}
      role="dialog"
      aria-label={label}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <div className="cx-dial-shh">
        {icon}
        <b>{title}</b>
        <button type="button" className="cx-dial-ib" aria-label="Close" title="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      {children}
    </div>
  );
};

const PickSheet = ({ mode, session, onClose }: { mode: 'transfer' | 'add-user'; session: DialpadSession | null; onClose: () => void }) => {
  const isAdd = mode === 'add-user';
  const dialpad = useDialpad();
  const { sessions, activeSessionId, activeSpeakFirstTarget, handleTransfer } = dialpad;
  const { user } = useUser();
  const { usersOnlineStatus, liveCalls, eventLiveCallsData, socketEventsManager } = useSocketEvents();
  const transferPermissions = useTransferPermissions();
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  /* The old panels' keypad, for a number typed key by key. */
  const [keypadOpen, setKeypadOpen] = useState(false);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  /* The transfer list's query, so the two share one cached directory. */
  const { data: users = [], isLoading } = useQuery({
    queryKey: ['dialpadTransferUserList'],
    queryFn: () => fetchAllPages(getUserList, { displayType: 'dropdown' }, { maxPages: PEOPLE_MAX_PAGES }),
    select: (rows: any) => (rows || []) as DirectoryUser[],
  });

  /* Queues (contact centres) as transfer destinations: the console's transfer
     panel already sends calls to a queue's extension with the same REFER.
     Quiet - an agent who may not list queues just sees people. Not offered for
     Add: dialling a queue into a call rings a whole team into it. */
  const { data: queues = [] } = useQuery({
    queryKey: ['campaignCallSheetQueues'],
    enabled: !isAdd,
    staleTime: 60_000,
    retry: false,
    queryFn: () =>
      apiClient({
        method: routes.CALL_QUEUE_LIST.METHOD,
        url: routes.CALL_QUEUE_LIST.URL,
        data: { page: 1, limit: 200, filters: [] },
        hideToastOnError: true,
      } as CustomAxiosRequestConfig),
    select: (response: any) =>
      (Array.isArray(response?.data?.data?.result?.rows) ? response.data.data.result.rows : []) as any[],
  });

  const callDirection = activeSessionId ? sessions?.[activeSessionId]?.direction : session?.direction;
  const ownExtension = normalizeTarget(
    user?.user_info?.extension || (user as any)?.sip_credentials?.extension || (user as any)?.extension,
  );
  const conferenceOwner = String(
    user?.user_info?.extension || (user as any)?.sip_credentials?.extension || (user as any)?.extension || '',
  ).trim();
  const domain = String(
    (user as any)?.sip_credentials?.domain || (user as any)?.user_info?.domain || '',
  ).trim();

  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const inConference = Boolean(conferenceId);
  const conferenceMembers = useMemo(
    () =>
      (Array.isArray(session?.conferenceData?.conference_members)
        ? session!.conferenceData.conference_members
        : []
      ).filter((member: any) => !member?.left),
    [session?.conferenceData?.conference_members],
  );
  const presentCount = conferenceMembers.length || 2;
  const isFull = isAdd && presentCount >= MAX_CONFERENCE_MEMBERS;

  const liveLegs = useMemo(
    () => Object.values(sessions || {}).filter((leg) => !isTerminal(leg)),
    [sessions],
  );
  /* Everybody already on a call with this agent (and, for Add, everybody in
     the conference), so a row never offers them. */
  const onCallKeys = useMemo(() => {
    const keys = new Set<string>();
    liveLegs.forEach((leg) => {
      [leg.remoteNumber, leg.extension].map(matchKey).filter(Boolean).forEach((key) => keys.add(key));
    });
    if (isAdd) {
      conferenceMembers.forEach((member: any) => {
        [member?.number, member?.extension].map(matchKey).filter(Boolean).forEach((key) => keys.add(key));
      });
    }
    return keys;
  }, [conferenceMembers, isAdd, liveLegs]);
  const speakFirstKey = matchKey(activeSpeakFirstTarget);

  const liveCallRows = useMemo(
    () => getMonitoringLiveCalls(liveCalls, eventLiveCallsData),
    [eventLiveCallsData, liveCalls],
  );
  const presenceOf = useCallback(
    (extension: string) => {
      const record = Array.isArray(usersOnlineStatus)
        ? usersOnlineStatus.find((row: any) => String(row?.userId ?? '').trim() === extension)
        : null;
      const onCall =
        Boolean(record?.onCall) ||
        liveCallRows.some(
          (call: any) => isActiveMonitoringCall(call) && isMonitoringCallForMember(call, extension),
        );
      const status = onCall
        ? 'call'
        : record?.online
          ? String(record?.status || '').toLowerCase() || 'online'
          : 'offline';
      const words = PRESENCE_WORDS[status] || status.charAt(0).toUpperCase() + status.slice(1);
      return `${words} · Ext. ${extension}`;
    },
    [liveCallRows, usersOnlineStatus],
  );

  const typed = sanitizeNumber(query.trim());
  const typedIsNumber = !/[a-z]/i.test(query) && /^[+0-9*#]{3,}$/.test(typed);
  const search = query.trim().toLowerCase();
  const searchDigits = search.replace(/\D/g, '');
  /* The old panels' other places to find someone: the numbers this agent
     called or was called from lately, and the saved contact book (matched as
     the agent types, by name or by number). */
  const onCallList = useMemo(() => Array.from(onCallKeys), [onCallKeys]);
  const { numbers: recentNumbers } = useRecentCallNumbers(query, onCallList);
  const { matches: contactHits } = useContactSuggestions(query);

  const targets = useMemo<Target[]>(() => {
    const firstUserByExtension = new Map<string, string>();
    const people: Target[] = users
      .filter((row) => row?.uuid && normalizeTarget(row.extension) && normalizeTarget(row.extension) !== ownExtension)
      .map((row) => {
        const extension = normalizeTarget(row.extension);
        const key = matchKey(extension);
        const firstName = firstUserByExtension.get(key);
        if (!firstName) firstUserByExtension.set(key, nameOf(row));
        const name = nameOf(row);
        const blocked = firstName
          ? `Shares extension ${extension} with ${firstName}`
          : onCallKeys.has(key)
            ? 'Already on a call with you'
            : '';
        return {
          key: `person-${row.uuid}`,
          kind: 'person' as const,
          group: 'People',
          name,
          dial: extension,
          status: presenceOf(extension),
          blocked,
          profile: row.profile || '',
          showPresence: true,
          haystack: `${name} ${extension} ${row.email || ''}`.toLowerCase(),
        };
      })
      .filter((row) => (search ? row.haystack.includes(search) || (searchDigits.length > 1 && row.dial.includes(searchDigits)) : true))
      .map(({ haystack: _haystack, ...row }) => row);

    const teamRows: Target[] = isAdd
      ? []
      : queues
          .map((row: any) => ({
            key: `queue-${String(row?.uuid || row?.id || row?.extension || '')}`,
            kind: 'queue' as const,
            group: 'Queues',
            name: String(row?.name || '').trim(),
            dial: normalizeTarget(String(row?.extension ?? '')),
            status: `Queue · Ext. ${String(row?.extension ?? '').trim()}`,
          }))
          .filter((row: Target) => row.name && row.dial)
          .filter((row: Target) =>
            search ? `${row.name} ${row.dial}`.toLowerCase().includes(search) : true,
          );

    const recentRows: Target[] = recentNumbers
      .filter((recent) => recent?.number && !onCallKeys.has(matchKey(recent.number)))
      .slice(0, search ? 5 : 4)
      .map((recent) => ({
        key: `recent-${recent.number}`,
        kind: 'recent' as const,
        group: 'Recent numbers',
        name:
          String(recent.name || '').trim() && recent.name !== recent.number
            ? String(recent.name).trim()
            : formatNumber(recent.number),
        dial: normalizeTarget(recent.number),
        /* The number again only when the title is a name. */
        status: [
          String(recent.name || '').trim() && recent.name !== recent.number ? formatNumber(recent.number) : '',
          recent.time,
        ]
          .filter(Boolean)
          .join(' · '),
      }));
    const seenContact = new Set<string>();
    const contactRows: Target[] = contactHits
      .map((contact) => {
        const phone = (contact.phones || []).find((ph) => !onCallKeys.has(matchKey(ph))) || contact.phone;
        return { contact, phone: normalizeTarget(phone) };
      })
      .filter(({ phone }) => phone && !seenContact.has(matchKey(phone)) && seenContact.add(matchKey(phone)))
      .slice(0, 5)
      .map(({ contact, phone }) => ({
        key: `contact-${contact.id}-${phone}`,
        kind: 'contact' as const,
        group: 'Contacts',
        name: contact.name || formatNumber(phone),
        dial: phone,
        status: [contact.company, formatNumber(phone)].filter(Boolean).join(' · '),
      }));

    const rows = [...recentRows, ...contactRows, ...people, ...teamRows];
    const typedKey = matchKey(typed);
    if (typedIsNumber && !rows.some((row) => matchKey(row.dial) === typedKey)) {
      const external = !isExtensionDialTarget(typed) && !isFeatureCode(typed);
      rows.unshift({
        key: `number-${typed}`,
        kind: 'number',
        group: 'The number you typed',
        name: `Call ${formatNumber(typed)}`,
        dial: typed,
        status: external ? 'A number outside the company' : 'An extension',
        blocked: onCallKeys.has(typedKey) ? 'Already on a call with you' : '',
      });
    }

    if (isAdd) return rows;
    /* The company's transfer rules, said on the row itself. */
    return rows.map((row) => {
      if (row.blocked) return row;
      const check = transferPermissions.canTransferTo(row.dial, { direction: callDirection });
      return check.allowed ? row : { ...row, blocked: check.reason || 'This transfer is not allowed.' };
    });
  }, [
    callDirection,
    contactHits,
    isAdd,
    onCallKeys,
    recentNumbers,
    ownExtension,
    presenceOf,
    queues,
    search,
    searchDigits,
    transferPermissions,
    typed,
    typedIsNumber,
    users,
  ]);

  const selected = targets.find((row) => row.key === selectedKey && !row.blocked) || null;

  /* ---- Transfer -------------------------------------------------------- */
  const transfer = (type: 'transfer_now' | 'speak_first') => {
    if (!selected) return;
    const target = selected.dial;
    /* Re-checked at the moment of the press, not only when the row was drawn. */
    const check = transferPermissions.canTransferTo(target, { direction: callDirection });
    if (!check.allowed) {
      setFailed(check.reason || 'This transfer is not allowed.');
      return;
    }
    const key = matchKey(target);
    if (onCallKeys.has(key) || (speakFirstKey && key === speakFirstKey)) {
      handleAlert({
        text: 'This extension or number already exists in the list or was already added.',
        type: 'error',
      });
      return;
    }
    if (handleTransfer(type, target)) onClose();
  };

  const canVoicemail = Boolean(selected && selected.kind === 'person' && /^\d{2,5}$/.test(selected.dial));
  const toVoicemail = () => {
    if (!selected || !canVoicemail) return;
    if (handleTransfer('transfer_now', `*99${selected.dial}`)) {
      handleAlert({ text: `Sending the caller to ${selected.name}’s voicemail.`, type: 'info' });
      onClose();
    }
  };

  /* ---- Add ------------------------------------------------------------- */
  const restoreOriginal = (id: string) => {
    const original = id ? sessions?.[id] : null;
    if (original && !isTerminal(original)) dialpad.switchActiveSession(id);
  };
  const add = (how: 'join' | 'talk') => {
    if (!selected) return;
    const target = normalizeTarget(selected.dial);
    const name = selected.kind === 'number' ? formatNumber(selected.dial) : selected.name;
    if (!target || isFull) return;
    setFailed(null);
    if (!inConference && liveLegs.length > 1) {
      setFailed('Manage or merge the two calls before adding another person.');
      return;
    }
    if (onCallKeys.has(matchKey(target))) {
      setFailed(`${name} is already on a call. Manage the existing call first.`);
      return;
    }

    if (inConference) {
      if (!socketEventsManager?.connected) {
        setFailed('The call service is unavailable. Try again when it reconnects.');
        return;
      }
      if (conferenceId.startsWith('local:')) {
        setFailed('Nobody can be added yet: the call service has not sent this conference’s details to this page.');
        return;
      }
      if (!conferenceOwner || !participantKey(target)) {
        setFailed('This conference is missing the information needed to add someone.');
        return;
      }
      socketEventsManager.emit('add-call-conf', {
        data: { confId: conferenceId, sipUser: conferenceOwner, newcall: target, domain },
      });
      startConferenceInviteWatch({ name, target, sessionId: session?.id || activeSessionId || '' });
      handleAlert({ text: `Calling ${name}. They join this call when they answer.`, type: 'info' });
      onClose();
      return;
    }

    const originalId = activeSessionId || session?.id || '';
    const knownIds = liveLegs.map((leg) => leg.id);
    if (!dialpad.makeCall(target)) {
      restoreOriginal(originalId);
      setFailed(`Could not call ${name}. Your current call is still available.`);
      return;
    }
    if (how === 'join') {
      startAutoMerge({ name, target, originalId, knownIds });
      handleAlert({ text: `Calling ${name}. They join this call when they answer.`, type: 'info' });
    } else {
      handleAlert({
        text: `Calling ${name}. Keep the calls separate, or press Merge when you are ready.`,
        type: 'info',
      });
    }
    onClose();
  };

  const notPerson = selected && selected.kind === 'queue';
  return (
    <SheetFrame
      title={isAdd ? 'Add someone to this call' : 'Transfer this call'}
      icon={isAdd ? <Users aria-hidden="true" /> : <ArrowRightLeft aria-hidden="true" />}
      label={isAdd ? 'Add someone to this call' : 'Transfer this call'}
      onClose={onClose}
    >
      <label className="cx-dial-sbox">
        <Search aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          placeholder={isAdd ? 'Name or number' : 'Name, queue or number'}
          aria-label="Search"
          inputMode="search"
          autoComplete="off"
          onChange={(event) => {
            setFailed(null);
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && typedIsNumber) setSelectedKey(`number-${typed}`);
          }}
        />
        <button
          type="button"
          className="cx-dial-sbox-kp"
          aria-pressed={keypadOpen}
          aria-label={keypadOpen ? 'Hide keypad' : 'Show keypad'}
          title={keypadOpen ? 'Hide keypad' : 'Show keypad'}
          onClick={(event) => {
            event.preventDefault();
            setKeypadOpen((open) => !open);
          }}
        >
          <Keyboard aria-hidden="true" />
        </button>
      </label>
      {keypadOpen ? (
        <div className="cx-dial-sh-kpad" aria-label="Keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setFailed(null);
                setQuery((current) => sanitizeNumber(`${current}${key}`).slice(0, MAX_DIAL_LENGTH));
              }}
            >
              {key}
            </button>
          ))}
          <button
            type="button"
            className="cx-dial-sh-kpdel"
            aria-label="Delete the last digit"
            onClick={() => setQuery((current) => current.slice(0, -1))}
          >
            ⌫
          </button>
        </div>
      ) : null}
      {isFull ? (
        <p className="cx-dial-xerr" style={{ margin: '0 0 8px' }}>
          This call is full at {MAX_CONFERENCE_MEMBERS} people. Somebody has to leave before another can join.
        </p>
      ) : null}
      <div className="cx-dial-tlist" role="listbox" aria-label={isAdd ? 'People to add' : 'Where to transfer'}>
        {targets.map((row, index) => {
          const isSelected = row.key === selected?.key;
          const heading =
            row.group && row.group !== targets[index - 1]?.group ? (
              <p className="cx-dial-tgrp" key={`g-${row.group}`}>
                {row.group}
              </p>
            ) : null;
          return [
            heading,
            <button
              key={row.key}
              type="button"
              className="cx-dial-trow"
              role="option"
              aria-selected={isSelected}
              aria-pressed={isSelected}
              disabled={Boolean(row.blocked) || isFull}
              title={row.blocked || undefined}
              onClick={() => {
                setFailed(null);
                setSelectedKey(isSelected ? null : row.key);
              }}
            >
              <span className="cx-dial-tav">
                {row.kind === 'person' ? (
                  <CustomAvatar
                    name={row.name}
                    image={row.profile || ''}
                    size="32"
                    extension={row.dial}
                    showPresence={Boolean(row.showPresence)}
                    isActivityInfo={false}
                    disablePreview
                  />
                ) : row.kind === 'queue' ? (
                  <Headset aria-hidden="true" />
                ) : row.kind === 'recent' ? (
                  <History aria-hidden="true" />
                ) : row.kind === 'contact' ? (
                  <BookUser aria-hidden="true" />
                ) : (
                  <Phone aria-hidden="true" />
                )}
              </span>
              <span className="cx-dial-trowtx">
                <b>{row.name}</b>
                <small className={row.blocked ? 'is-blocked' : undefined}>{row.blocked || row.status}</small>
              </span>
              {isSelected ? <Check className="cx-dial-tchk" aria-hidden="true" /> : null}
            </button>,
          ];
        })}
        {!targets.length ? (
          <p className="cx-dial-tempty">
            {isLoading
              ? 'Loading people…'
              : query.trim()
                ? 'Nobody matches. Type a number of three digits or more to call it.'
                : 'No colleagues to show.'}
          </p>
        ) : null}
      </div>
      {failed ? (
        <p className="cx-dial-xerr" role="alert">
          {failed}
        </p>
      ) : null}
      <div className="cx-dial-shf">
        {isAdd ? (
          <>
            <button
              type="button"
              className="cx-dial-btn primary"
              disabled={!selected || isFull}
              title={inConference ? 'Ring them; they join this call when they answer' : 'Ring them and join them to this call as soon as they answer'}
              onClick={() => add('join')}
            >
              <UserPlus aria-hidden="true" />
              Add straight in
            </button>
            <button
              type="button"
              className="cx-dial-btn"
              disabled={!selected || isFull}
              title={inConference ? 'In a conference they are invited straight in' : 'Ring them as a separate call; press Merge when you are ready'}
              onClick={() => add('talk')}
            >
              Talk to them first
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="cx-dial-btn primary"
              disabled={!selected}
              title="Hand the call over now"
              onClick={() => transfer('transfer_now')}
            >
              <ArrowRightLeft aria-hidden="true" />
              Transfer now
            </button>
            <button
              type="button"
              className="cx-dial-btn"
              disabled={!selected || Boolean(notPerson)}
              title={notPerson ? 'Ask first works with a person or a number, not a queue' : 'Put the customer on hold and talk to them first'}
              onClick={() => transfer('speak_first')}
            >
              Ask first
            </button>
            <button
              type="button"
              className="cx-dial-btn"
              disabled={!canVoicemail}
              title={
                canVoicemail
                  ? `Send the caller straight to ${selected?.name}’s voicemail, without ringing`
                  : 'Pick a person: only a person has a voicemail box'
              }
              onClick={toVoicemail}
            >
              <Voicemail aria-hidden="true" />
              To their voicemail
            </button>
          </>
        )}
      </div>
      <p className="cx-dial-shn">
        {isAdd
          ? inConference
            ? `${presentCount} of ${MAX_CONFERENCE_MEMBERS} on this call. They are rung and join this call when they answer.`
            : 'Add straight in joins them to this call when they answer. Talk to them first keeps the calls separate until you press Merge.'
          : 'Transfer now ends your part and starts your wrap-up. If a transfer is refused, the customer stays with you.'}
      </p>
    </SheetFrame>
  );
};

const DialpadCampaignCallSheet = ({ mode, session, onClose }: Props) => {
  /* Escape closes, as the × and a second press of the dock key do. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (mode === 'transfer' || mode === 'add-user') {
    return <PickSheet key={mode} mode={mode} session={session} onClose={onClose} />;
  }
  /* Merge and the conference roster keep their own lists and actions; the
     sheet only gives them the prototype's frame and its ×. */
  return (
    <SheetFrame
      title={mode === 'merge' ? 'Merge calls' : 'People on this call'}
      icon={mode === 'merge' ? <MergeIcon aria-hidden="true" /> : <Users aria-hidden="true" />}
      label={mode === 'merge' ? 'Merge calls' : 'People on this call'}
      onClose={onClose}
      className="cx-dial-xembed"
    >
      <div className="cx-dial-xembody">
        {mode === 'merge' ? (
          <DialpadMergeList session={session} onBack={onClose} />
        ) : (
          <DialpadConferenceMembersList session={session} onBack={onClose} />
        )}
      </div>
    </SheetFrame>
  );
};

export default DialpadCampaignCallSheet;
