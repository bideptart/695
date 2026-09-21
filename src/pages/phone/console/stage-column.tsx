import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import DialpadMaxiTabDispositions from '@/components/dialpad/components/dialpad-maxi-tab-dispositions';
import DialpadEndedScreen from '@/components/dialpad/components/dialpad-ended-screen';
import DialpadMergeList from '@/components/dialpad/components/dialpad-merge-list';
import DialpadConferenceMembersList from '@/components/dialpad/components/dialpad-conference-members-list';
import DialpadMaxiScriptSidebar from '@/components/dialpad/components/dialpad-maxi-script-sidebar';
import { useDialpadCallerIdOptions } from '@/hooks/use-dialpad-caller-id-options';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useTransferPermissions } from '@/hooks/use-transfer-permissions';
import { useGetDepartment, useGetIVR, useGetQueueList } from '@/hooks/common';
import { useContactSuggestions } from '@/hooks/use-contact-suggestions';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { willThisCallRecord } from '@/lib/recording-policy';
import { getHeaderFirstValue } from '@/components/dialpad/session-display';
import { getDialpadSessionState } from '@/components/dialpad/session-status';
import NumberWithFlag from '@/components/custom/number-with-flag';
import type { DialpadSession } from '@/context/dialpad-context';
import type { ConsoleCallRow } from './call-list-column';
import { Ic } from './icons';
import { KEYPAD_KEYS } from './keypad-keys';
import type { ConsoleIconName } from './icons';
import { useConsoleDialer } from './dial-number';
import { useCallerName } from './use-caller-name';
import CallRecord from './call-record';
import ParkedCallsStrip from './parked-calls-strip';
import ConferenceParticipants from './conference-participants';
import AddParticipant from './add-participant';
import CallLegs from './call-legs';
import { useJoinCalls } from './use-join-calls';
import { isTerminalSession, mmss, type ConsoleCallState } from './use-console-call';
import {
  buildEnrichment,
  CHECKLIST,
  initialsOf,
  lineHealth,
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

type StageProps = {
  state: ConsoleCallState;
  session: DialpadSession | null;
  secs: number;
  dialpad: ReturnType<typeof import('@/hooks/use-dialpad').useDialpad>;
  turns: ConsoleTurn[];
  checklist: boolean[];
  onEndWrapup: () => void;
  /** a past call picked in the left column — shown in the stage while idle */
  selectedCall: ConsoleCallRow | null;
  onBackToDialer: () => void;
  onOpenTranscript: (leg: any) => void;
  onSelectLeg?: (leg: any) => void;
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
        <div className="caller-av">{initialsOf(name)}</div>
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
            style={{ color: recordingState.recording ? 'var(--crit)' : undefined }}
            title={recordingState.reason}
          >
            {recordingState.recording ? 'On' : 'Off'}
            {recordingState.recording && recordingState.locked ? (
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

/* ---------------------------------------------------------------- transfer ----
   One picker over every place a live call can be sent.

   Until 21 Sep 2026 this offered people with an extension (capped at six) and a
   typed number, which meant the most ordinary transfer in any phone system -
   "putting you through to sales" - could not be done at all. Departments, call
   queues and menus each carry an `extension` of their own, so sending a call to
   a team is the same REFER that already works for a person; only the picker was
   missing.

   Permissions: the overlay dialler has always checked the company's transfer
   rules here and this screen never did, so the same agent was warned on one
   screen and not on the other. It checks now. Read the header of
   use-transfer-permissions.ts before trusting it for anything: it runs in the
   browser, the REFER leaves over SIP whatever it decides, and the gate that
   actually stops toll fraud has to live in the switch. This stops honest
   mistakes and makes the admin's setting visible. It is not enforcement. */

type TransferTargetKind = 'person' | 'department' | 'queue' | 'menu';

const TRANSFER_KIND_LABEL: Record<TransferTargetKind, string> = {
  person: 'Person',
  department: 'Department',
  queue: 'Contact centre',
  menu: 'Menu',
};

/* People first, because they are the common case. Menus last: dropping a live
   caller back into a recorded menu is rare and usually a mistake. */
const TRANSFER_KIND_ORDER: TransferTargetKind[] = ['person', 'department', 'queue', 'menu'];

type TransferTarget = {
  kind: TransferTargetKind;
  name: string;
  extension: string;
  meta: string;
};

/* A row is only a usable target if it has an extension to send the call to.
   Rows without one are dropped rather than shown as something that cannot be
   pressed - an offered destination that fails is worse than one that is absent. */
const toTransferTargets = (
  rows: any[],
  kind: TransferTargetKind,
  nameOf: (row: any) => string,
  metaOf: (row: any) => string,
): TransferTarget[] =>
  (Array.isArray(rows) ? rows : [])
    .map((row: any) => ({
      kind,
      name: (nameOf(row) || '').trim(),
      extension: String(row?.extension ?? '').trim(),
      meta: metaOf(row) || '',
    }))
    .filter((target) => target.extension && target.name);

// Live status per extension, as the avatars read it: the switch sends a transfer to an offline person's voicemail.
type TransferPresence = 'available' | 'call' | 'offline' | string;
const PRESENCE_RANK: Record<string, number> = { available: 0, call: 1, offline: 3 };
const presenceLabel = (p: TransferPresence) =>
  p === 'available' ? 'Available' : p === 'call' ? 'On a call' : p === 'offline' ? 'Offline' : p.charAt(0).toUpperCase() + p.slice(1);
const presenceColour = (p: TransferPresence) =>
  p === 'available' ? 'var(--pos, #12b76a)' : p === 'offline' ? 'var(--ink-4, #98a2b3)' : 'var(--warn, #f79009)';

const TransferPanel = ({
  conference,
  direction,
  onClose,
  onTransfer,
}: {
  conference: boolean;
  /* 'inbound' | 'outbound' - the company can permit transferring a call that
     came in while refusing to hand on one we dialled out, so the check needs to
     know which this is. */
  direction?: string;
  onClose: () => void;
  onTransfer: (target: string, type: 'speak_first' | 'transfer_now') => void;
}) => {
  const { users } = useUsersDirectory();
  const transferPermissions = useTransferPermissions();
  const [query, setQuery] = useState('');
  const { usersOnlineStatus } = useSocketEvents();
  const presenceOf = (extension: string): TransferPresence => {
    const u = Array.isArray(usersOnlineStatus)
      ? usersOnlineStatus.find((x: any) => String(x?.userId ?? '').trim() === extension)
      : null;
    if (!u?.online) return 'offline';
    if (u.onCall) return 'call';
    const st = String(u.status || '').toLowerCase();
    return st && st !== 'online' && st !== 'available' ? st : 'available';
  };

  /* Only fetched while this panel is open, and served from the same react-query
     keys the admin screens use, so an open panel costs no extra request when
     those pages have already loaded. Teams are never offered in conference mode:
     dialling a queue into a live conference rings a whole team into it. */
  const teamsEnabled = !conference;
  const { data: departments = [] } = useGetDepartment({
    page: 1,
    limit: 200,
    filters: [],
    search: '',
    isEnabled: teamsEnabled,
  });
  const { data: queues = [] } = useGetQueueList({ filters: [], search: '' });
  const { data: menus = [] } = useGetIVR();

  const allTargets = useMemo<TransferTarget[]>(() => {
    const people = toTransferTargets(
      (users || []).map((u: any) => ({
        ...u,
        extension: u?.extension || u?.user_info?.extension,
      })),
      'person',
      (u: any) => `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'User',
      (u: any) => u?.role || u?.department_name || '',
    );
    if (!teamsEnabled) return people;
    return [
      ...people,
      ...toTransferTargets(departments, 'department', (d: any) => d?.name, () => ''),
      ...toTransferTargets(queues, 'queue', (q: any) => q?.name, () => ''),
      ...toTransferTargets(menus, 'menu', (m: any) => m?.name, () => ''),
    ];
  }, [users, departments, queues, menus, teamsEnabled]);

  const trimmedQuery = query.trim();

  /* Grouped rather than one flat list, because "Sales" can be a person, a
     department and a queue at once and the agent has to be able to tell which
     one they are about to send a live caller to. */
  const grouped = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    const matched = q
      ? allTargets.filter((t) =>
          `${t.name} ${t.extension} ${t.meta}`.toLowerCase().includes(q),
        )
      : allTargets;
    const rank = (t: TransferTarget) =>
      t.kind === 'person' ? (PRESENCE_RANK[presenceOf(t.extension)] ?? 2) : 0;
    return TRANSFER_KIND_ORDER.map((kind) => ({
      kind,
      /* Capped per group, not overall, so eight people can never push every
         department off the end of the list. */
      items: matched
        .filter((t) => t.kind === kind)
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, q ? 8 : 4),
    })).filter((group) => group.items.length);
  }, [allTargets, trimmedQuery, usersOnlineStatus]);

  const target = trimmedQuery;
  const isRawNumber = /^[+0-9*#]{2,}$/.test(target);
  /* An extension is internal and never leaves the company, so the external
     transfer rules do not apply to it. Anything longer is treated as external
     and checked. */
  const isInternalExtension = /^\d{3,6}$/.test(target);
  const selectedTarget = useMemo(
    () => allTargets.find((t) => t.extension === target) || null,
    [allTargets, target],
  );

  /* Re-read on every render rather than cached in state: the answer depends on
     the number currently typed, and a stale "allowed" is the dangerous one. */
  const permissionCheck =
    target && !isInternalExtension && isRawNumber
      ? transferPermissions.canTransferTo(target, { direction })
      : null;
  const blockedReason = permissionCheck && !permissionCheck.allowed ? permissionCheck.reason : null;
  const canSend = Boolean(target) && !blockedReason;
  const targetOffline =
    isInternalExtension &&
    (!selectedTarget || selectedTarget.kind === 'person') &&
    Boolean(users?.length) &&
    presenceOf(target) === 'offline';

  /* Offered when we know the destination is a person: a department, a queue or a
     menu has no personal mailbox to leave the caller in - that is the team
     mailbox this platform does not have yet, so it is not offered rather than
     silently sending the caller somewhere else. */
  const canSendToVoicemail =
    !conference &&
    Boolean(target) &&
    isInternalExtension &&
    (!selectedTarget || selectedTarget.kind === 'person');

  const send = (type: 'speak_first' | 'transfer_now') => {
    if (!target) return;
    /* Checked again at the moment of the press, not only when the button
       rendered - the typed number can change under a rendered button. */
    if (!isInternalExtension && isRawNumber) {
      const check = transferPermissions.canTransferTo(target, { direction });
      if (!check.allowed) {
        toast.error(check.reason || 'This transfer is not allowed.');
        return;
      }
    }
    onTransfer(target, type);
  };

  return (
    <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="sect-title">
          <Ic n={conference ? 'merge' : 'transfer'} size={13} />{' '}
          {conference ? 'Add to call' : 'Transfer'}
        </span>
        <button type="button" className="thumb" style={{ marginLeft: 'auto' }} onClick={onClose}>
          <Ic n="x" size={13} />
        </button>
      </div>
      <div className="search-mini">
        <Ic n="search" size={13} />
        <input
          placeholder={
            conference
              ? 'Search people, or type a number…'
              : 'Search people, departments, contact centres, or type a number…'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="dres">
        {grouped.map((group) => (
          <div key={group.kind}>
            <div
              style={{
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: '.06em',
                color: 'var(--ink-4)',
                padding: '6px 10px 2px',
              }}
            >
              {TRANSFER_KIND_LABEL[group.kind]}
            </div>
            {group.items.map((item) => (
              <button
                type="button"
                className="dres-row"
                key={`${item.kind}-${item.extension}`}
                onClick={() => setQuery(item.extension)}
              >
                <span className="dres-av">{initialsOf(item.name)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="dres-n" style={{ display: 'block' }}>
                    {item.name}
                  </span>
                  <span className="dres-m">
                    {item.kind === 'person' ? (
                      <span style={{ color: presenceColour(presenceOf(item.extension)) }}>
                        ● {presenceLabel(presenceOf(item.extension))} ·{' '}
                      </span>
                    ) : null}
                    {item.meta ? `${item.meta} · ` : ''}
                    {TRANSFER_KIND_LABEL[item.kind]} ·{' '}
                    <span className="num">ext {item.extension}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        ))}
        {!grouped.length && !isRawNumber ? (
          <div style={{ fontSize: 12, color: 'var(--ink-4)', padding: '6px 10px' }}>
            Nothing matches. Type a full number to transfer outside the company.
          </div>
        ) : null}
      </div>

      {/* Under the buttons rather than only disabling them: an agent who is not
          allowed to make this transfer needs to know why, mid-call, without
          having to ask anyone. */}
      {blockedReason ? (
        <div
          style={{
            fontSize: 12,
            color: 'var(--danger, #b42318)',
            background: 'var(--danger-bg, #fef3f2)',
            borderRadius: 8,
            padding: '6px 10px',
          }}
        >
          {blockedReason}
        </div>
      ) : null}

      {targetOffline ? (
        <div
          style={{
            fontSize: 12,
            color: 'var(--warn-ink, #b54708)',
            background: 'var(--warn-bg, #fffaeb)',
            borderRadius: 8,
            padding: '6px 10px',
          }}
        >
          {selectedTarget?.name || `Ext ${target}`} is offline — their phone is not connected.{' '}
          {conference ? 'They cannot be added until they sign in.' : 'Transfer now will send the caller to their voicemail.'}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="btn ghost"
          style={{ flex: 1 }}
          disabled={!canSend || (conference && targetOffline)}
          title={blockedReason || undefined}
          onClick={() => send('transfer_now')}
        >
          <Ic n="transfer" />
          {conference ? 'Add now' : targetOffline ? 'Transfer to voicemail' : 'Transfer now'}
        </button>
        <button
          type="button"
          className="btn primary"
          style={{ flex: 1 }}
          disabled={!canSend || targetOffline}
          title={blockedReason || undefined}
          onClick={() => send('speak_first')}
        >
          <Ic n="headset" />
          Ask first
        </button>
      </div>
      {canSendToVoicemail ? (
        <button
          type="button"
          className="btn ghost"
          style={{ width: '100%' }}
          onClick={() => onTransfer('*99' + target, 'transfer_now')}
        >
          <Ic n="transfer" />
          To voicemail
        </button>
      ) : null}
    </div>
  );
};

/* ------------------------------------------------------------------ stage ---- */

const StageColumn = ({
  state,
  session,
  secs,
  dialpad,
  turns,
  checklist,
  onEndWrapup,
  selectedCall,
  onBackToDialer,
  onOpenTranscript,
  onSelectLeg,
}: StageProps) => {
  const [dial, setDial] = useState('');
  const [transfer, setTransfer] = useState<null | { conference: boolean }>(null);
  const [dtmfOpen, setDtmfOpen] = useState(false);
  const [panel, setPanel] = useState<
    null | 'add-user' | 'merge' | 'members' | 'script' | 'more'
  >(null);
  /* Add (for a merge) and "Ask first" (for a transfer) share the same consult
     mechanism underneath; only the transfer wants the Complete / Cancel bar. */
  const [consultOrigin, setConsultOrigin] = useState<null | 'transfer' | 'add'>(null);
  useEffect(() => {
    if (!dialpad.activeSpeakFirstTarget) setConsultOrigin(null);
  }, [dialpad.activeSpeakFirstTarget]);
  const {
    callerIdOptions,
    defaultCallerIdOption,
    isCallerIdFallback,
    hasAssignedNumber,
    isCallerIdUpdating,
    updateCallerIdSelection,
  } = useDialpadCallerIdOptions();
  const [callerIdOpen, setCallerIdOpen] = useState(false);
  const { users } = useUsersDirectory();
  const { dial: dial2 } = useConsoleDialer();
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();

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
  /* One definition for the whole control bar, so every control agrees about
     what "connected" means. A control that is live on one button and dead on
     the next is how a bar stops being trustworthy. */
  const isCallConnected = Boolean(session) && state === 'active';
  const mergeNow = () => {
    const others = liveSessions.filter((s) => s.id !== session?.id);
    if (others.length === 1) {
      setPanel(null);
      joinCalls.startMerge(others[0], others[0].remoteNumber || 'the other call');
      return;
    }
    setPanel('merge');
  };
  const sessionStrip = (
    <SessionStrip
      sessions={liveSessions}
      activeId={dialpad.activeSessionId}
      onSwitch={dialpad.switchActiveSession}
    />
  );

  /* Saved contacts, from the contact book — not the call log. The two groups
     share one scroller below so a long list cannot push the keypad off-card. */
  const { matches: contactHits } = useContactSuggestions(dial);

  const directoryHits = useMemo(() => {
    const q = dial.trim().toLowerCase();
    if (!q) return [];
    return (users || [])
      .map((u: any) => ({
        name: `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'User',
        extension: String(u?.extension || u?.user_info?.extension || '').trim(),
        role: u?.role || u?.department_name || 'Extension',
      }))
      .filter((u: any) => u.extension && `${u.name} ${u.extension}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [users, dial]);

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

  /* --------------------------------------------------- idle · call record ---- */
  // A past call picked from the left column takes the stage while nothing is
  // live. `LogContent` is the platform's own call-record view — every leg,
  // authenticated recording playback, download, call-back and the call
  // intelligence / transcript view, with its plan gating intact.
  if (state === 'idle' && selectedCall) {
    return (
      <div className="col stage">
        <div className="stage-inner">
          <CallRecord
            row={selectedCall}
            onBack={onBackToDialer}
            onOpenTranscript={onOpenTranscript}
            onSelectLeg={onSelectLeg}
          />
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------------- idle ---- */
  if (state === 'idle') {
    return (
      <div className="col stage">
        <div className="stage-inner">
          <div
            className="card card-pad"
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

              {/* Nothing chose this number — it is simply first in the assigned
                  list. Saying so before the call beats finding out from whoever
                  answered it. */}
              {isCallerIdFallback ? (
                <span
                  className="chip"
                  title={
                    hasAssignedNumber
                      ? 'No caller ID is saved for you, so the first assigned number is being used. Pick one to save it.'
                      : 'You have no number of your own, so a company number is being used for this call. An admin can assign you one under Admin › Numbers.'
                  }
                  style={{ height: 26, fontSize: 11, color: 'var(--warn, #c2670a)' }}
                >
                  default
                </span>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <span className="dial-flag-slot">
                {dial ? <NumberWithFlag number={dial} isFlagOnly /> : null}
              </span>
              <input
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
              <span className="dial-flag-slot" aria-hidden="true" />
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
                <button type="button" className="key" key={d} onClick={() => pressKey(d)}>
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

          <div
            className="card card-pad"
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
          <CallerBlock session={session} state={state} secs={secs} />
          {joiningLine ? (
            <div className="console-add-progress">
              <span className="dot amber pulsing" />
              <span>{joiningLine}</span>
            </div>
          ) : null}
          <EnrichmentTicker
            title={
              state === 'incoming' ? 'Enriching before you answer' : 'Resolving who you are calling'
            }
            session={session}
          />
          {state === 'incoming' ? (
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn answer"
                style={{ flex: 1, height: 46 }}
                onClick={() => session && dialpad.answerCall(session.id)}
              >
                <Ic n="phone" />
                Answer
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ height: 46 }}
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
        </div>
      </div>
    );
  }

  /* -------------------------------------------------------------- wrap-up ---- */
  if (state === 'wrapup') {
    return (
      <div className="col stage">
        <div className="stage-inner">
          <CallerBlock session={session} state={state} secs={secs} />
          <div
            className="card card-pad"
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div className="sect-title">
              <Ic n="check" size={13} /> Disposition &amp; wrap-up
            </div>
            {/* The platform's own wrap-up panel: it owns the queue/campaign
                disposition payloads, the wrap-up timer and going back to
                Available. Reused rather than reimplemented so the console
                writes exactly what the rest of the app writes. */}
            <DialpadMaxiTabDispositions activeSession={session} />
          </div>

          <div className="card card-pad console-embed-panel">
            <div className="sect-title" style={{ marginBottom: 8 }}>
              <Ic n="cal" size={13} /> After the call
            </div>
            {/* schedule callback (createEventAndTask), session summary and call
                again — the platform's own ended screen, payloads unchanged */}
            <DialpadEndedScreen
              session={session}
              onAddNotes={() => undefined}
              onCallAgain={() => session?.remoteNumber && placeCall(session.remoteNumber)}
              onClose={onEndWrapup}
            />
          </div>
          {/* CC-11, 19 Sep 2026. This closes the PANEL, nothing more:
              `endWrapup` (use-console-call.ts) calls dialpad.clearSession and
              tells nobody. The agent picker on the switch keeps the person in
              wrap-up until the queue's timer runs out (or, on the Required
              rule, until they actually label the call), so hiding this panel
              does not put them back in the queue.

              That is why the queue setting "Optional - the agent may skip it"
              behaves as the plain timer: the skip control exists and is inert.
              Making it real means calling the same pair the disposition save
              already calls - makeCallQueueAvailable, and campaign-api's relay
              of wrapup-end to the picker - and only when the queue's wrap-up
              rule permits skipping. Sized in docs/BUILD-SWITCH-FIXES.md.
              REMOVE the "you are still in wrap-up" line below when that lands. */}
          <button
            type="button"
            className="btn ghost"
            style={{ width: '100%' }}
            onClick={onEndWrapup}
          >
            <Ic n="x" />
            Close wrap-up
          </button>
          <p style={{ margin: '6px 2px 0', fontSize: 11, opacity: 0.7 }}>
            Closing this panel hides it. You stay in wrap-up until the timer ends or you
            save a disposition.
          </p>
        </div>
      </div>
    );
  }

  /* --------------------------------------------------------------- active ---- */
  return (
    <div className="col stage">
      <div className="stage-inner">
        {/* The chips are replaced by the call-legs card below when that is
            showing - the same calls listed twice read as four calls. */}
        {liveSessions.length >= 2 && !session?.conferenceData ? null : sessionStrip}
        <CallerBlock session={session} state={state} secs={secs} />

        <div
          className="card card-pad"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          {/* Parked calls in the company lot, with a pick-up button, so nobody
              has to be told a slot number by voice (built 14 Sep 2026). */}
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
          />
          {/* Who is on this call. Only appears for a conference, and it sits
              ABOVE the controls rather than behind More > Members, because
              during a merged call "who is on this" is the main question. */}
          <ConferenceParticipants session={session} />

          {/* Two separate calls and no conference yet. Both are listed with
              their own mute, hold and drop, and ONE button joins them - it used
              to open a second panel with a second Merge button. With three or
              more calls the list still opens, because then "which" is a real
              question. */}
          {liveSessions.length >= 2 && !session?.conferenceData ? (
            <CallLegs
              sessions={liveSessions}
              activeId={dialpad.activeSessionId}
              dialpad={dialpad}
              joining={joiningLine}
              onMerge={mergeNow}
            />
          ) : null}

          {/* ------------------------------------------------------- controls ----
              The in-call bar. Rebuilt 21 Sep 2026 because it was eleven
              equal-weight tiles in a four-column grid, so it wrapped to three
              rows and rearranged itself as the call changed - the owner's
              report was that it "is not user friendly", and this was why.

              The shape the reference platforms use, and now this:

                * SIX controls, always the same six, always in the same place.
                  Mute, Hold, Transfer, Add, Keypad, More.
                * ONE Transfer control with its modes INSIDE the panel it opens
                  (transfer now / ask first / to voicemail) rather than three
                  controls on the bar.
                * ONE Add control that picks its own mode - join an existing
                  conference, or start one - instead of "Add Call" and
                  "Add User" meaning different things at different moments.
                * Everything occasional behind More: record, park, speaker,
                  merge, members, script.
                * Nothing is ever hidden. What does not apply is disabled and
                  says why on hover, so the bar never moves under the agent.
                * End call is not in this grid at all. It is full width, below,
                  and it is the only red thing on the screen.

              What is NOT fixed here, and needs the server: Add still places a
              second call that then has to be merged, where the reference dials
              the new party straight into the live call. That is item V14. Until
              it is built, the two-call state is at least announced rather than
              left for the agent to work out - see the merge prompt below. */}
          <div className="controls controls-primary">
            <button
              type="button"
              className={`ctl ${session?.isMuted ? 'on danger' : ''}`}
              disabled={!isCallConnected}
              title={isCallConnected ? 'Mute your microphone' : 'Available once the call connects'}
              onClick={() =>
                session &&
                (session.isMuted ? dialpad.unmuteCall(session.id) : dialpad.muteCall(session.id))
              }
            >
              <Ic n={session?.isMuted ? 'micoff' : 'mic'} />
              {session?.isMuted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              className={`ctl ${session?.isOnHold ? 'on hold' : ''}`}
              disabled={!isCallConnected}
              title={
                isCallConnected
                  ? 'Put the caller on hold. They hear hold music.'
                  : 'Available once the call connects'
              }
              onClick={() =>
                session &&
                (session.isOnHold ? dialpad.unholdCall(session.id) : dialpad.holdCall(session.id))
              }
            >
              <Ic n={session?.isOnHold ? 'play' : 'pause'} />
              {session?.isOnHold ? 'Resume' : 'Hold'}
            </button>
            <button
              type="button"
              className={`ctl ${transfer && !transfer.conference ? 'on' : ''}`}
              disabled={!isCallConnected}
              title={
                isCallConnected
                  ? 'Hand this call to a person, a department, a contact centre or a number'
                  : 'Available once the call connects'
              }
              onClick={() => setTransfer(transfer && !transfer.conference ? null : { conference: false })}
            >
              <Ic n="transfer" />
              Transfer
            </button>
            <button
              type="button"
              className={`ctl ${panel === 'add-user' ? 'on' : ''}`}
              disabled={!isCallConnected}
              title={
                isCallConnected
                  ? 'Bring somebody else into this call'
                  : 'Available once the call connects'
              }
              onClick={() => {
                if (panel !== 'add-user') setConsultOrigin('add');
                setPanel(panel === 'add-user' ? null : 'add-user');
              }}
            >
              <Ic n="plus" />
              Add
            </button>
            <button
              type="button"
              className={`ctl ${dtmfOpen ? 'on' : ''}`}
              disabled={!isCallConnected}
              title={
                isCallConnected
                  ? 'Send keypad tones, for menus and PINs'
                  : 'Available once the call connects'
              }
              onClick={() => setDtmfOpen((v) => !v)}
            >
              <Ic n="grid" />
              Keypad
            </button>
            <button
              type="button"
              className={`ctl ${panel === 'more' ? 'on' : ''}`}
              title="Record, park, speaker and the rest"
              onClick={() => setPanel(panel === 'more' ? null : 'more')}
            >
              <Ic n="sliders" />
              More
            </button>
          </div>

          {/* Adding somebody. Rendered on the stage, not inside the titled
              sub-panel below: adding a person to a live call is a primary act
              and it needs to sit beside the call it is changing. */}
          {panel === 'add-user' ? (
            <AddParticipant
              session={session}
              onClose={() => setPanel(null)}
              onDialAndJoin={(target, name) => {
                /* The panel closes the moment the call is placed: a keypad left
                   open under a ringing call pushed the merge off the screen. */
                setPanel(null);
                joinCalls.startAdd(target, name);
              }}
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
                onClick={() => {
                  if (!session || !socketEventsManager) return;
                  socketEventsManager.emit('park-call', {
                    data: {
                      type: 'park-call',
                      sipCallId: getSessionSipCallId(session),
                      conferenceOwner: String(user?.user_info?.extension || '').trim(),
                    },
                  });
                  setPanel(null);
                  toast.info(
                    'Parking. The slot shows in the Parked calls bar; a colleague presses Pick up there, or dials * and the slot number (for example *71).',
                  );
                }}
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
            <div className="keypad">
              {KEYS.map(([d, l]) => (
                <button type="button" className="key" key={d} onClick={() => pressKey(d)}>
                  <b>{d}</b>
                  <i>{l}</i>
                </button>
              ))}
            </div>
          ) : null}

          {dialpad.activeSpeakFirstTarget && consultOrigin !== 'add' ? (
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
                className="btn primary"
                onClick={() =>
                  dialpad.activeSpeakFirstTarget &&
                  dialpad.handleTransfer('transfer_now', dialpad.activeSpeakFirstTarget)
                }
              >
                <Ic n="transfer" />
                Complete transfer
              </button>
              {/* The third way out of a consult. The reference platforms all
                  offer exactly three - complete it, put the caller in the
                  recipient's voicemail, or drop back to the caller - and this
                  screen offered only the first and the last until 21 Sep 2026.

                  Order matters and is the whole difficulty. handleTransfer acts
                  on whichever session is ACTIVE, and during a consult that is
                  the colleague's leg, not the caller's. So the consult is ended
                  and the caller taken off hold first, and only then is the
                  caller sent to the mailbox. The wait is for the session states
                  to settle between those two steps.

                  UNVERIFIED on a real call at the time of writing. It must be
                  proven on 181 before anyone relies on it: the failure mode of
                  getting this wrong is a dropped caller, not an error message. */}
              <button
                type="button"
                className="btn ghost"
                disabled={!/^\d{3,6}$/.test(dialpad.activeSpeakFirstTarget || '')}
                title={
                  /^\d{3,6}$/.test(dialpad.activeSpeakFirstTarget || '')
                    ? "Put the caller into this person's voicemail"
                    : 'Only an internal extension has a mailbox to leave the caller in'
                }
                onClick={() => {
                  const target = dialpad.activeSpeakFirstTarget || '';
                  if (!/^\d{3,6}$/.test(target)) return;
                  const live = Object.values(dialpad.sessions || {}).filter(
                    (s) => !isTerminalSession(s),
                  );
                  const consult = live.find(
                    (s) => s.remoteNumber === target || (s.extension || '') === target,
                  );
                  const held = live.find((s) => s !== consult && s.isOnHold);
                  if (consult) dialpad.endCall(consult.id);
                  if (held) dialpad.unholdCall(held.id);
                  window.setTimeout(() => {
                    dialpad.handleTransfer('transfer_now', '*99' + target);
                  }, 600);
                  toast.info('Sending the caller to voicemail.');
                }}
              >
                <Ic n="transfer" />
                Caller to voicemail
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  const target = dialpad.activeSpeakFirstTarget || '';
                  const live = Object.values(dialpad.sessions || {}).filter(
                    (s) => !isTerminalSession(s),
                  );
                  const consult = live.find(
                    (s) => s.remoteNumber === target || (s.extension || '') === target,
                  );
                  const held = live.find((s) => s !== consult && s.isOnHold);
                  if (consult) dialpad.endCall(consult.id);
                  if (held) dialpad.unholdCall(held.id);
                }}
              >
                <Ic n="x" />
                Cancel, back to caller
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className="btn danger"
            style={{ width: '100%', height: 46 }}
            onClick={() => session && dialpad.endCall(session.id)}
          >
            <Ic n="hangup" size={18} fill />
            End call
          </button>
        </div>

        {panel && panel !== 'more' ? (
          <div className="card card-pad console-embed-panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span className="sect-title">
                <Ic
                  n={
                    panel === 'script'
                      ? 'list'
                      : panel === 'merge'
                        ? 'merge'
                        : panel === 'members'
                          ? 'users'
                          : 'plus'
                  }
                  size={13}
                />
                {panel === 'script'
                  ? 'Call script'
                  : panel === 'merge'
                    ? 'Merge calls'
                    : panel === 'members'
                      ? 'Conference members'
                      : 'Call'}
              </span>
              <button
                type="button"
                className="thumb"
                style={{ marginLeft: 'auto' }}
                onClick={() => setPanel(null)}
              >
                <Ic n="x" size={13} />
              </button>
            </div>
            {/* the platform's own in-call panels: they carry the conference and
                merge socket protocol and the call-script fetch */}
            {panel === 'merge' ? (
              <DialpadMergeList session={session} onBack={() => setPanel(null)} />
            ) : null}
            {panel === 'members' ? (
              <DialpadConferenceMembersList session={session} onBack={() => setPanel(null)} />
            ) : null}
            {panel === 'script' ? (
              <DialpadMaxiScriptSidebar scriptId={scriptId} sessionId={session?.id} />
            ) : null}
          </div>
        ) : null}

        {transfer ? (
          <TransferPanel
            direction={(session as any)?.direction}
            conference={transfer.conference}
            onClose={() => setTransfer(null)}
            onTransfer={(target, type) => {
              if (type === 'speak_first') setConsultOrigin('transfer');
              dialpad.handleTransfer(type, target);
              setTransfer(null);
            }}
          />
        ) : null}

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
            {lineHealth(session).map((m) => (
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
            MOS and jitter need WebRTC stats piped through the SIP layer — not wired yet, so they
            read <strong>n/a</strong> rather than showing a made-up score.
          </div>
        </div>
      </div>
    </div>
  );
};

export default StageColumn;
