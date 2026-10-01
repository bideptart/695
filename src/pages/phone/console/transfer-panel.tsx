import { useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useTransferPermissions } from '@/hooks/use-transfer-permissions';
import { useContactSuggestions } from '@/hooks/use-contact-suggestions';
import { useGetDepartment, useGetIVR, useGetQueueList } from '@/hooks/common';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { initialsOf } from './copilot-adapter';
import { Ic } from './icons';
import { KEYPAD_KEYS } from './keypad-keys';
import { useRecentCallNumbers } from './recent-call-numbers';

/**
 * Hand this call to somebody else.
 *
 * Rebuilt 21 September 2026 in the same shape as the add-a-person screen, so
 * the two things an agent does most during a call look and work the same:
 * a keypad available on demand, one field for a name or a number, the country flag, a
 * matched contact's name under the digits, and one green button.
 *
 * The reference platform's transfer window, from its own help centre: "begin
 * to type a name and [it] dynamically displays users, queues, and external
 * contacts that match" - and two explicit buttons, Blind and Consult. Blind
 * "transfers the call ... and sends you to after call work"; Consult lets you
 * "connect with a person or queue before transferring". Both are here, with
 * plain-English labels and the reference term in the tooltip.
 *
 * Destinations, grouped and named so "Sales" the person, "Sales" the department
 * and "Sales" the contact centre can be told apart before a live customer is
 * sent to one of them: Contacts (the saved book) · People · Departments ·
 * Contact centres · Menus · a typed outside number. Departments, contact
 * centres and menus each carry an extension of their own, so sending a call to
 * a team is the same REFER that already works for a person.
 *
 * PERMISSIONS - read the header of use-transfer-permissions.ts before trusting
 * this for anything. It runs in the browser; the REFER leaves over SIP whatever
 * it decides; the gate that stops toll fraud has to live in the switch and does
 * not yet. What this does is stop honest mistakes and make the admin's setting
 * visible: the reason is shown under the buttons, and re-checked at the moment
 * of the press, not only when the button was drawn.
 *
 * TO VOICEMAIL is offered only when the destination is a person. A department,
 * a queue or a menu has no mailbox of its own on this platform yet (item V16),
 * so it is not offered rather than silently sending the caller somewhere else.
 */

type Kind = 'contact' | 'person' | 'department' | 'queue' | 'menu';

const KIND_LABEL: Record<Kind, string> = {
  contact: 'Contact',
  person: 'Person',
  department: 'Department',
  queue: 'Contact centre',
  menu: 'Menu',
};
/* Contacts first: a name the company chose to save outranks a directory row.
   Menus last: dropping a live caller back into a recorded menu is rare and
   usually a mistake. */
const KIND_ORDER: Kind[] = ['contact', 'person', 'department', 'queue', 'menu'];

type Target = { kind: Kind; key: string; name: string; dial: string; meta: string };

const normalize = (v?: string | null) => String(v || '').replace(/\s+/g, '').trim();
const sanitizeNumber = (v: string) => String(v || '').replace(/[^0-9*#+]/g, '').slice(0, 20);

const rowsToTargets = (
  rows: any[],
  kind: Kind,
  nameOf: (r: any) => string,
  metaOf: (r: any) => string,
): Target[] =>
  (Array.isArray(rows) ? rows : [])
    .map((r) => ({
      kind,
      key: `${kind}-${String(r?.uuid || r?.id || r?.extension || '')}`,
      name: (nameOf(r) || '').trim(),
      dial: String(r?.extension ?? '').trim(),
      meta: metaOf(r) || '',
    }))
    /* A row with nothing to dial is dropped rather than offered and then
       failing - an offered destination that fails is worse than one absent. */
    .filter((t) => t.dial && t.name);

export type TransferPanelProps = {
  /* True when this is "add to conference" rather than a hand-over: teams are
     not offered, because dialling a queue into a live conference rings a whole
     team into it. */
  conference?: boolean;
  /* 'inbound' | 'outbound' - the company can permit handing on a call that
     came in while refusing to hand on one we dialled out. */
  direction?: string;
  currentNumber?: string;
  onClose: () => void;
  /** True means the consult call or REFER request was accepted for processing. */
  onTransfer: (target: string, type: 'speak_first' | 'transfer_now') => boolean;
};

const TransferPanel = ({ conference = false, direction, currentNumber, onClose, onTransfer }: TransferPanelProps) => {
  const { users } = useUsersDirectory();
  const permissions = useTransferPermissions();
  const [query, setQuery] = useState('');
  /* Keep recent destinations and the live call in view. The full keypad is optional. */
  const [keypadOpen, setKeypadOpen] = useState(false);
  const { matches: contactHits } = useContactSuggestions(query);
  const { numbers: recentNumbers, isPending: recentPending, isError: recentError, refetch: retryRecents } =
    useRecentCallNumbers(query, [currentNumber || '']);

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

  const typed = sanitizeNumber(query.trim());
  const typedIsNumber = /^[+0-9*#]{3,}$/.test(typed);
  /* An extension is internal and never leaves the company, so the external
     rules do not apply to it. Anything longer is treated as outside and checked. */
  const typedIsExtension = /^\d{3,6}$/.test(typed);

  const targets = useMemo<Target[]>(() => {
    const people = rowsToTargets(
      (users || []).map((u: any) => ({ ...u, extension: u?.extension || u?.user_info?.extension })),
      'person',
      (u) => `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'User',
      (u) => u?.role || u?.department_name || '',
    );
    const contacts: Target[] = contactHits.map((c) => ({
      kind: 'contact',
      key: `contact-${c.id}`,
      name: c.name || c.phone,
      dial: c.phone,
      meta: c.company,
    }));
    if (!teamsEnabled) return [...contacts, ...people];
    return [
      ...contacts,
      ...people,
      ...rowsToTargets(departments, 'department', (d) => d?.name, () => ''),
      ...rowsToTargets(queues, 'queue', (q) => q?.name, () => ''),
      ...rowsToTargets(menus, 'menu', (m) => m?.name, () => ''),
    ];
  }, [users, contactHits, departments, queues, menus, teamsEnabled]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = q
      ? targets.filter(
          (t) => t.kind === 'contact' || `${t.name} ${t.dial} ${t.meta}`.toLowerCase().includes(q),
        )
      : targets;
    return KIND_ORDER.map((kind) => ({
      kind,
      /* Capped per group so people can never push every department off the
         end of the list. */
      items: matched.filter((t) => t.kind === kind).slice(0, q ? 6 : 3),
    })).filter((g) => g.items.length);
  }, [targets, query]);

  /* A typed number that belongs to a saved contact says who it is. */
  const matchedContact = useMemo(
    () =>
      typedIsNumber
        ? contactHits.find((c) => c.phones.some((ph) => normalize(ph).endsWith(typed.slice(-10))))
        : undefined,
    [typedIsNumber, contactHits, typed],
  );
  const typedName = matchedContact?.name || typed;

  /* Re-read every render rather than cached: the answer depends on what is
     typed right now, and a stale "allowed" is the dangerous one. */
  const check =
    typedIsNumber && !typedIsExtension ? permissions.canTransferTo(typed, { direction }) : null;
  const blockedReason = check && !check.allowed ? check.reason : null;

  const send = (dial: string, type: 'speak_first' | 'transfer_now', name: string) => {
    const t = normalize(dial);
    if (!t) return false;
    /* Checked again at the moment of the press. */
    if (!/^\d{3,6}$/.test(t)) {
      const c = permissions.canTransferTo(t, { direction });
      if (!c.allowed) {
        toast.error(c.reason || 'This transfer is not allowed.');
        return false;
      }
    }
    const started = onTransfer(t, type);
    if (!started) return false;
    toast.info(
      type === 'transfer_now'
        ? `Transferring to ${name}.`
        : `Calling ${name}. The caller is on hold while you speak.`,
    );
    return true;
  };

  const pressKey = (k: string) => setQuery((q) => sanitizeNumber(q + k));
  const backspace = () => setQuery((q) => q.slice(0, -1));

  const RowActions = ({ t }: { t: Target }) => (
    <span className="console-add-actions">
      <button
        type="button"
        className="btn ghost console-add-btn"
        title={`Consult: speak to ${t.name} first, then decide (${conference ? 'add' : 'transfer'})`}
        onClick={() => send(t.dial, 'speak_first', t.name)}
      >
        <Ic n="headset" size={13} />
        {conference ? 'Ask first' : 'Ask-first transfer'}
      </button>
      <button
        type="button"
        className="btn primary console-add-btn"
        title={
          conference
            ? `Add ${t.name} to the call now`
            : `Blind transfer: hand the call to ${t.name} now`
        }
        onClick={() => send(t.dial, 'transfer_now', t.name)}
      >
        <Ic n={conference ? 'plus' : 'transfer'} size={13} />
        {conference ? 'Add now' : 'Blind transfer'}
      </button>
      {!conference && t.kind === 'person' ? (
        <button
          type="button"
          className="btn ghost console-add-btn"
          title={`Send the caller straight to ${t.name}'s voicemail, without ringing`}
          onClick={() => {
            if (onTransfer('*99' + t.dial, 'transfer_now')) {
              toast.info(`Sending the caller to ${t.name}'s voicemail.`);
            }
          }}
        >
          <Ic n="vm" size={13} />
        </button>
      ) : null}
    </span>
  );

  return (
    <div className="card card-pad console-add console-transfer">
      <div className="console-add-head">
        <span className="sect-title">
          <Ic n={conference ? 'merge' : 'transfer'} size={13} />{' '}
          {conference ? 'Add to call' : 'Transfer this call'}
        </span>
        <button
          type="button"
          className="thumb"
          style={{ marginLeft: 'auto' }}
          onClick={onClose}
          aria-label="Close"
        >
          <Ic n="x" size={13} />
        </button>
      </div>

      <div className="console-add-entry">
        <span className="dial-flag-slot">
          {typedIsNumber ? <NumberWithFlag number={typed} isFlagOnly /> : null}
        </span>
        <input
          className="dial-display num console-add-display"
          placeholder="Name or number"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && typedIsNumber && !blockedReason) {
              send(typed, 'transfer_now', typedName);
            }
          }}
          aria-label="Name or number"
          autoComplete="off"
        />
        {query ? (
          <button type="button" className="thumb" onClick={backspace} aria-label="Delete last character">
            <Ic n="x" size={13} />
          </button>
        ) : (
          <span className="dial-flag-slot" aria-hidden="true" />
        )}
        <button
          type="button"
          className={`thumb console-add-keypad-toggle${keypadOpen ? ' on' : ''}`}
          onClick={() => setKeypadOpen((v) => !v)}
          aria-label={keypadOpen ? 'Hide keypad' : 'Show keypad'}
          title={keypadOpen ? 'Hide keypad' : 'Show keypad'}
        >
          <Ic n="grid" size={15} />
        </button>
      </div>

      {matchedContact ? (
        <p className="console-add-match">
          <Ic n="user" size={12} /> {matchedContact.name}
          {matchedContact.company ? ` · ${matchedContact.company}` : ''}
        </p>
      ) : null}

      {keypadOpen ? (
        <div className="keypad console-add-keypad">
          {KEYPAD_KEYS.map(([d, l]) => (
            <button type="button" className="key" key={d} onClick={() => pressKey(d)}>
              <b>{d}</b>
              <i>{l}</i>
            </button>
          ))}
        </div>
      ) : null}

      {/* Under the buttons rather than only greying them: an agent who is not
          allowed to make this transfer needs to know why, mid-call. */}
      {blockedReason ? <p className="console-add-fail">{blockedReason}</p> : null}

      <div className="console-add-dial-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={!typedIsNumber || Boolean(blockedReason)}
          title={
            typedIsNumber
              ? `Consult: speak to ${typedName} first, then decide`
              : 'Enter a number first'
          }
          onClick={() => send(typed, 'speak_first', typedName)}
        >
          <Ic n="headset" />
          {conference ? 'Ask first' : 'Ask-first transfer'}
        </button>
        <button
          type="button"
          className="btn console-add-call"
          disabled={!typedIsNumber || Boolean(blockedReason)}
          title={
            typedIsNumber
              ? conference
                ? `Add ${typedName} to the call now`
                : `Blind transfer: hand the call to ${typedName} now`
              : 'Enter a number first'
          }
          onClick={() => send(typed, 'transfer_now', typedName)}
        >
          <Ic n={conference ? 'plus' : 'transfer'} size={18} fill />
          {conference ? 'Add now' : 'Blind transfer'}
        </button>
      </div>

      {recentNumbers.length || grouped.length || !query.trim() ? (
        <div className="dres console-add-results">
          {recentNumbers.length || !query.trim() ? (
            <div>
              <div className="console-add-group">Recent numbers</div>
              {recentNumbers.map((recent) => (
                <div className="console-add-row" key={`recent-${recent.number}`}>
                  <span className="dres-av">{initialsOf(recent.name)}</span>
                  <span className="console-add-id">
                    <span className="dres-n">{recent.name}</span>
                    <span className="dres-m"><span className="num">{recent.number}</span> · {recent.time}</span>
                  </span>
                  <span className="console-add-actions">
                    <button type="button" className="btn ghost console-add-btn"
                      onClick={() => setQuery(recent.number)} title={`Select ${recent.number} as transfer destination`}>
                      Use number
                    </button>
                  </span>
                </div>
              ))}
              {recentPending && !recentNumbers.length ? <p className="console-add-note">Loading recent numbers…</p> : null}
              {!recentPending && !recentError && !recentNumbers.length && !query.trim() ? <p className="console-add-note">No recent numbers yet.</p> : null}
              {recentError ? <button type="button" className="btn ghost console-add-btn" onClick={() => void retryRecents()}>Recent numbers unavailable · Retry</button> : null}
            </div>
          ) : null}
          {grouped.map((g) => (
            <div key={g.kind}>
              <div className="console-add-group">{KIND_LABEL[g.kind]}s</div>
              {g.items.map((t) => (
                <div className="console-add-row" key={t.key}>
                  <span className="dres-av">{initialsOf(t.name)}</span>
                  <span className="console-add-id">
                    <span className="dres-n">{t.name}</span>
                    <span className="dres-m">
                      {t.meta ? `${t.meta} · ` : ''}
                      {KIND_LABEL[t.kind]} · <span className="num">{t.kind === 'contact' ? t.dial : `ext ${t.dial}`}</span>
                    </span>
                  </span>
                  <RowActions t={t} />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : query.trim() && !typedIsNumber ? (
        <div className="console-add-empty">
          Nothing matches. Type a full number on the keypad to transfer outside the company.
        </div>
      ) : null}

      <p className="console-add-note">
        <b>Blind transfer</b> hands the call over and you drop out. <b>Ask-first transfer</b> puts the caller
        on hold so you can speak to them before deciding.
        {!conference ? (
          <>
            {' '}
            The <Ic n="vm" size={11} /> button sends the caller straight to that person's voicemail.
          </>
        ) : null}
      </p>
    </div>
  );
};

export default TransferPanel;
