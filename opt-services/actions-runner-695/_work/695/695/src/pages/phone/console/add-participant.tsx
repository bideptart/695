import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useDialpad } from '@/hooks/use-dialpad';
import { useContactSuggestions } from '@/hooks/use-contact-suggestions';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { KEYPAD_KEYS } from './keypad-keys';
import { isTerminalSession } from './use-console-call';
import { initialsOf } from './copilot-adapter';
import { Ic } from './icons';
import { useRecentCallNumbers } from './recent-call-numbers';

/**
 * Add a number to the current call. A second leg stays separate until the
 * agent explicitly chooses Merge calls. In an existing conference, the switch
 * can invite the new participant directly into that conference.
 */

type Candidate = {
  uuid: string;
  name: string;
  extension: string;
  meta: string;
};

/* Matches the browser-side ceiling the merge screen enforces. */
const MAX_CONFERENCE_MEMBERS = 5;
const CONFERENCE_INVITE_TIMEOUT_MS = 15000;
const normalize = (v?: string | null) => String(v || '').replace(/\s+/g, '').trim();
const participantKey = (v?: string | null) => {
  const userPart = normalize(v).replace(/^sip:/i, '').split('@')[0];
  return /^\+?[0-9().-]+$/.test(userPart)
    ? userPart.replace(/\D/g, '')
    : userPart.toLowerCase();
};
const sanitizeNumber = (v: string) => String(v || '').replace(/[^0-9*#+]/g, '').slice(0, 20);

const AddParticipant = ({
  session,
  onClose,
  onDialAndJoin,
}: {
  session: DialpadSession | null;
  onClose: () => void;
  /* Place the call and join them when they answer. Owned by the stage, not by
     this panel: the stage shows its dialing screen while the new call rings,
     which unmounts this component, so a pending add held here was lost every
     time and the person was never joined - see use-join-calls.ts. */
  onDialAndJoin: (target: string, name: string) => void;
}) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const { users } = useUsersDirectory();
  const dialpad = useDialpad();
  // Callers pass this, but the panel still dials directly below; not wired yet.
  void onDialAndJoin;
  const [query, setQuery] = useState('');
  /* Keep number entry beside the call, but do not cover the live call controls
     with a full keypad. Agents can open it explicitly if they need the keys. */
  const [keypadOpen, setKeypadOpen] = useState(false);
  /* The saved contact book, matched by name or by number - the same matcher
     the idle dialler uses, so a stored +919004583988 answers a typed
     90045 83988. That is how a typed number turns into a name on screen. */
  const { matches: contactHits } = useContactSuggestions(query);
  const [failed, setFailed] = useState<string | null>(null);
  const [pendingInvite, setPendingInvite] = useState<{
    targetKey: string;
    name: string;
    expiresAt: number;
  } | null>(null);
  const restoreOriginal = useCallback((id: string) => {
    const original = dialpad.sessions?.[id];
    if (original && !isTerminalSession(original)) dialpad.switchActiveSession(id);
  }, [dialpad]);

  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const inConference = Boolean(conferenceId);

  const presentCount = useMemo(() => {
    const members = Array.isArray(session?.conferenceData?.conference_members)
      ? session!.conferenceData.conference_members
      : [];
    const present = members.filter((m: any) => !m?.left).length;
    /* Before a conference exists the call is still two people. */
    return present || 2;
  }, [session?.conferenceData?.conference_members]);
  const isFull = presentCount >= MAX_CONFERENCE_MEMBERS;

  const presentParticipantKeys = useMemo(() => {
    const set = new Set<string>();
    const members = Array.isArray(session?.conferenceData?.conference_members)
      ? session!.conferenceData.conference_members
      : [];
    members.forEach((member: any) => {
      if (member?.left) return;
      [member?.number, member?.extension, member?.username]
        .map(participantKey)
        .filter(Boolean)
        .forEach((value) => set.add(value));
    });
    return set;
  }, [session?.conferenceData?.conference_members]);

  // An invite is only complete when the authoritative roster contains the
  // person. Until then the panel stays open and the action remains retryable
  // after a bounded timeout.
  useEffect(() => {
    if (!pendingInvite) return;
    if (presentParticipantKeys.has(pendingInvite.targetKey)) {
      toast.success(`${pendingInvite.name} joined the conference.`);
      setPendingInvite(null);
      onClose();
      return;
    }
    const remaining = Math.max(0, pendingInvite.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      setFailed(`The call service did not confirm ${pendingInvite.name}. Check the call and try again.`);
      setPendingInvite(null);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [onClose, pendingInvite, presentParticipantKeys]);

  const conferenceOwner = String(
    user?.user_info?.extension || (user as any)?.sip_credentials?.extension || '',
  ).trim();
  const domain = String(
    (user as any)?.sip_credentials?.domain || (user as any)?.user_info?.domain || '',
  ).trim();

  /* Everyone already on the call, so the picker never offers somebody who is
     on it - offering them produces a duplicate-target error the agent cannot
     act on. */
  const alreadyOn = useMemo(() => {
    const set = new Set<string>();
    const members = Array.isArray(session?.conferenceData?.conference_members)
      ? session!.conferenceData.conference_members
      : [];
    members.forEach((m: any) => {
      if (m?.left) return;
      [m?.number, m?.extension].map(normalize).filter(Boolean).forEach((v) => set.add(v));
    });
    Object.values(dialpad.sessions || {})
      .filter((s: any) => !isTerminalSession(s))
      .forEach((s: any) => {
        [s.remoteNumber, s.extension].map(normalize).filter(Boolean).forEach((v) => set.add(v));
      });
    return set;
  }, [session?.conferenceData?.conference_members, dialpad.sessions]);

  const candidates = useMemo<Candidate[]>(() => {
    const q = query.trim().toLowerCase();
    return (users || [])
      .map((u: any) => ({
        uuid: String(u?.uuid || ''),
        name: `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'User',
        extension: String(u?.extension || u?.user_info?.extension || '').trim(),
        meta: String(u?.role || u?.department_name || ''),
      }))
      .filter((c: Candidate) => c.extension && !alreadyOn.has(normalize(c.extension)))
      .filter((c: Candidate) =>
        q ? `${c.name} ${c.extension} ${c.meta}`.toLowerCase().includes(q) : true,
      )
      .slice(0, q ? 8 : 5);
  }, [users, query, alreadyOn]);

  const { numbers: recentNumbers, isPending: recentPending, isError: recentError, refetch: retryRecents } =
    useRecentCallNumbers(query, Array.from(alreadyOn));

  const typed = sanitizeNumber(query.trim());
  const typedIsNumber = /^[+0-9*#]{3,}$/.test(typed);

  const add = (target: string, name: string) => {
    const t = normalize(target);
    if (!t || isFull || pendingInvite) return;
    setFailed(null);
    if (!inConference && Object.values(dialpad.sessions || {}).filter((leg) => !isTerminalSession(leg)).length > 1) {
      setFailed('Manage or merge the two calls before adding another person.');
      return;
    }
    if (alreadyOn.has(t)) {
      setFailed(`${name} is already on a call. Manage the existing call above.`);
      return;
    }

    if (inConference) {
      if (!socketEventsManager?.connected) {
        setFailed('The call service is unavailable. Try again when it reconnects.');
        return;
      }
      const targetKey = participantKey(t);
      /* The page's own stand-in for a conference the call service never
         described to it: there is no conference id the switch would know. */
      if (conferenceId.startsWith('local:')) {
        setFailed('Nobody can be added yet: the call service has not sent this conference’s details to this page.');
        return;
      }
      if (!conferenceId || !conferenceOwner || !targetKey) {
        setFailed('This conference is missing the information needed to add someone.');
        return;
      }
      socketEventsManager.emit('add-call-conf', {
        data: { confId: conferenceId, sipUser: conferenceOwner, newcall: t, domain },
      });
      setPendingInvite({
        targetKey,
        name,
        expiresAt: Date.now() + CONFERENCE_INVITE_TIMEOUT_MS,
      });
      toast.info(`Calling ${name}. Waiting for them to join the conference.`);
      return;
    }

    const originalId = dialpad.activeSessionId || session?.id || '';
    if (!dialpad.makeCall(t)) {
      restoreOriginal(originalId);
      setFailed(`Could not call ${name}. Your current call is still available.`);
      return;
    }
    toast.info(`Calling ${name}. Keep the calls separate or choose Merge when they answer.`);
    onClose();
  };

  const pressKey = (key: string) => {
    setFailed(null);
    setQuery((q) => sanitizeNumber(q + key));
  };
  const backspace = () => setQuery((q) => q.slice(0, -1));

  /* When the typed value is a number that belongs to a saved contact, the
     contact is what gets shown - "detect directly from contact" - so the agent
     sees a name, not a string of digits, before they add them. */
  const matchedContact = useMemo(
    () =>
      typedIsNumber
        ? contactHits.find((c) => c.phones.some((ph) => normalize(ph).endsWith(typed.slice(-10))))
        : undefined,
    [typedIsNumber, contactHits, typed],
  );
  const contactRows = useMemo(
    () =>
      contactHits
        .filter((c) => c.phones.some((ph) => !alreadyOn.has(normalize(ph))))
        .slice(0, 5),
    [contactHits, alreadyOn],
  );

  /* ---- render ----------------------------------------------------------- */

  return (
    <div className="card card-pad console-add">
      <div className="console-add-head">
        <span className="sect-title">
          <Ic n="plus" size={13} /> Add someone to this call
        </span>
        <span className="console-add-count">
          {presentCount} of {MAX_CONFERENCE_MEMBERS}
        </span>
        <button
          type="button"
          className="thumb"
          onClick={onClose}
          aria-label="Close"
          disabled={Boolean(pendingInvite)}
          title={pendingInvite ? 'Wait for the conference invite to finish' : 'Close'}
        >
          <Ic n="x" size={13} />
        </button>
      </div>

      {isFull ? (
        <p className="console-add-note">
          This call is full at {MAX_CONFERENCE_MEMBERS} people. Somebody has to leave before another
          can join.
        </p>
      ) : null}

      {failed ? <p className="console-add-fail">{failed}</p> : null}

      {/* The number field, in the same shape as the idle dialler: a flag when
          it is a number, the big display, and the keypad toggle beside it. */}
      <div className="console-add-entry">
        <span className="dial-flag-slot">
          {typedIsNumber ? <NumberWithFlag number={typed} isFlagOnly /> : null}
        </span>
        <input
          className="dial-display num console-add-display"
          placeholder="Name or number"
          value={query}
          onChange={(e) => {
            setFailed(null);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && typedIsNumber && !isFull) {
              add(typed, matchedContact?.name || typed);
            }
          }}
          disabled={isFull || Boolean(pendingInvite)}
          aria-label="Name or number"
          autoComplete="off"
        />
        {query ? (
          <button
            type="button"
            className="thumb"
            onClick={backspace}
            disabled={Boolean(pendingInvite)}
            aria-label="Delete last character"
            title="Delete last character"
          >
            <Ic n="x" size={13} />
          </button>
        ) : (
          <span className="dial-flag-slot" aria-hidden="true" />
        )}
        <button
          type="button"
          className={`thumb console-add-keypad-toggle${keypadOpen ? ' on' : ''}`}
          onClick={() => setKeypadOpen((v) => !v)}
          disabled={Boolean(pendingInvite)}
          aria-label={keypadOpen ? 'Hide keypad' : 'Show keypad'}
          title={keypadOpen ? 'Hide keypad' : 'Show keypad'}
        >
          <Ic n="grid" size={15} />
        </button>
      </div>

      {/* A typed number that belongs to a saved contact says who it is, right
          under the digits, before the agent commits. */}
      {matchedContact ? (
        <p className="console-add-match">
          <Ic n="user" size={12} /> {matchedContact.name}
          {matchedContact.company ? ` · ${matchedContact.company}` : ''}
        </p>
      ) : null}

      {keypadOpen ? (
        <div className="keypad console-add-keypad">
          {KEYPAD_KEYS.map(([d, l]) => (
            <button
              type="button"
              className="key"
              key={d}
              onClick={() => pressKey(d)}
              disabled={isFull || Boolean(pendingInvite)}
            >
              <b>{d}</b>
              <i>{l}</i>
            </button>
          ))}
        </div>
      ) : null}

      {/* Start the second leg. It remains separate until Merge is chosen. */}
      <div className="console-add-dial-actions">
        <button
          type="button"
          className="btn console-add-call"
          disabled={!typedIsNumber || isFull || Boolean(pendingInvite)}
          title={
            typedIsNumber
              ? inConference
                ? `Invite ${matchedContact?.name || typed} to this conference`
                : `Call ${matchedContact?.name || typed}; merge the calls when they answer`
              : 'Enter a number first'
          }
          onClick={() => add(typed, matchedContact?.name || typed)}
        >
          <Ic n="phone" size={18} fill />
          {pendingInvite ? 'Calling…' : 'Call to add'}
        </button>
      </div>

      {/* Recent numbers above saved contacts and extensions, so agents can
          quickly redial a recent person without searching the directory. */}
      {recentNumbers.length || contactRows.length || candidates.length || !query.trim() ? (
        <div className="dres console-add-results">
          {recentNumbers.length || !query.trim() ? (
            <>
              <div className="console-add-group">Recent numbers</div>
              {recentNumbers.map((recent) => (
                <div className="console-add-row" key={`recent-${recent.number}`}>
                  <span className="dres-av">{initialsOf(recent.name)}</span>
                  <span className="console-add-id">
                    <span className="dres-n">{recent.name}</span>
                    <span className="dres-m"><span className="num">{recent.number}</span> · {recent.time}</span>
                  </span>
                  <span className="console-add-actions">
                    <button type="button" className="btn ghost console-add-btn" disabled={isFull || Boolean(pendingInvite)}
                      onClick={() => setQuery(recent.number)} title={`Select ${recent.number} to add to this call`}>
                      Use number
                    </button>
                  </span>
                </div>
              ))}
              {recentPending && !recentNumbers.length ? <p className="console-add-note">Loading recent numbers…</p> : null}
              {!recentPending && !recentError && !recentNumbers.length && !query.trim() ? <p className="console-add-note">No recent numbers yet.</p> : null}
              {recentError ? <button type="button" className="btn ghost console-add-btn" disabled={Boolean(pendingInvite)} onClick={() => void retryRecents()}>Recent numbers unavailable · Retry</button> : null}
            </>
          ) : null}
          {contactRows.length ? (
            <>
              <div className="console-add-group">Contacts</div>
              {contactRows.map((c) => {
                const phone = c.phones.find((ph) => !alreadyOn.has(normalize(ph))) || c.phone;
                return (
                  <div className="console-add-row" key={`c-${c.id}`}>
                    <span className="dres-av">{initialsOf(c.name || phone)}</span>
                    <span className="console-add-id">
                      <span className="dres-n">{c.name || phone}</span>
                      <span className="dres-m">
                        {c.company ? `${c.company} · ` : ''}
                        <span className="num">{phone}</span>
                      </span>
                    </span>
                    <span className="console-add-actions">
                      <button
                        type="button"
                        className="btn primary console-add-btn"
                        disabled={isFull || Boolean(pendingInvite)}
                        title={inConference ? `Invite ${c.name || phone} to this conference` : `Call ${c.name || phone}; merge the calls when they answer`}
                        onClick={() => add(phone, c.name || phone)}
                      >
                        <Ic n="plus" size={13} />
                        Add
                      </button>
                    </span>
                  </div>
                );
              })}
            </>
          ) : null}
          {candidates.length ? (
            <>
              <div className="console-add-group">People</div>
              {candidates.map((c) => (
                <div className="console-add-row" key={c.uuid || c.extension}>
                  <span className="dres-av">{initialsOf(c.name)}</span>
                  <span className="console-add-id">
                    <span className="dres-n">{c.name}</span>
                    <span className="dres-m">
                      {c.meta ? `${c.meta} · ` : ''}
                      <span className="num">ext {c.extension}</span>
                    </span>
                  </span>
                  <span className="console-add-actions">
                      <button
                      type="button"
                      className="btn primary console-add-btn"
                      disabled={isFull || Boolean(pendingInvite)}
                      title={inConference ? `Invite ${c.name} to this conference` : `Call ${c.name}; merge the calls when they answer`}
                      onClick={() => add(c.extension, c.name)}
                    >
                      <Ic n="plus" size={13} />
                      Add
                    </button>
                  </span>
                </div>
              ))}
            </>
          ) : null}
        </div>
      ) : query.trim() && !typedIsNumber ? (
        <div className="console-add-empty">
          Nobody matches. Type a full number on the keypad to add someone outside the company.
        </div>
      ) : null}

      <p className="console-add-note">
        {inConference ? (
          <>The person joins this conference when they answer.</>
        ) : (
          <>Your caller is held while you call this person. The calls stay separate until you choose <b>Merge calls</b>.</>
        )}
      </p>
    </div>
  );
};

export default AddParticipant;
