import { useMemo, useState } from 'react';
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

/**
 * Add somebody to the call you are already on.
 *
 * Built 21 September 2026. The owner's report was that adding a person is "not
 * proper", and it was right for one specific reason:
 *
 *   From a one-to-one call, Add did NOT add anybody. It placed a SECOND,
 *   separate call and closed itself. The two people could not hear each other,
 *   nothing on screen said so, and the agent had to go and find Merge.
 *   Only when you were ALREADY in a conference did Add actually add.
 *
 * The reference platform has one behaviour for both cases: "begin to type a
 * name and, from the list of suggestions, click the person that you want to add
 * to call and press Enter" - they are dialled and they join when they answer.
 * It also, more recently, lets you "privately consult with another participant
 * before adding them to a multiparty call", which is the Ask first option here.
 *
 * HOW THE ONE-ACTION VERSION IS DONE WITHOUT WAITING FOR THE SWITCH
 *
 * Two mechanisms already existed and were never joined up:
 *
 *   already in a conference -> `add-call-conf` with the conference id and the
 *                              number. The switch dials and joins. One action.
 *   not in one yet          -> place a second call, then merge the two legs
 *                              with `add-call-conf` and a pair of leg ids.
 *
 * So this screen does the second one FOR the agent: it places the call, waits
 * for the person to answer, and then merges automatically. What was two steps
 * with an invisible join in the middle is now one button and a progress line.
 *
 * WHERE THAT NOW LIVES. The place-wait-merge job moved to use-join-calls.ts
 * the same day, because held in this component it never completed: the stage
 * swaps to its dialing screen while the new call rings, this panel unmounted,
 * and the pending add went with it. This panel now only picks who; the stage
 * owns the job and closes the panel as soon as the call is placed.
 *
 * WHAT IS DELIBERATELY NOT OFFERED. The reference lets you add a QUEUE to a
 * conference. Ours does not, and should not yet: our participant ceiling is 5,
 * the server does not enforce it, and dialling a queue into a live conference
 * would ring a whole team into a call with room for two more. When the ceiling
 * is enforced server-side - item V14 - revisit this.
 */

type Candidate = {
  uuid: string;
  name: string;
  extension: string;
  meta: string;
};

/* Matches the browser-side ceiling the merge screen enforces. */
const MAX_CONFERENCE_MEMBERS = 5;
const normalize = (v?: string | null) => String(v || '').replace(/\s+/g, '').trim();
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
  const [query, setQuery] = useState('');
  /* Open by default. The owner's report was that it was not obvious where to
     type a number or how to place the call - a keypad you can see answers both
     before anybody has to ask. It can be folded away for name searches. */
  const [keypadOpen, setKeypadOpen] = useState(true);
  /* The saved contact book, matched by name or by number - the same matcher
     the idle dialler uses, so a stored +919004583988 answers a typed
     90045 83988. That is how a typed number turns into a name on screen. */
  const { matches: contactHits } = useContactSuggestions(query);
  const [failed, setFailed] = useState<string | null>(null);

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

  const typed = sanitizeNumber(query.trim());
  const typedIsNumber = /^[+0-9*#]{3,}$/.test(typed);

  const add = (target: string, name: string) => {
    const t = normalize(target);
    if (!t || isFull) return;
    setFailed(null);

    /* Already a conference: the switch dials and joins in one step. This path
       always worked - it is the other one that did not. */
    if (inConference) {
      socketEventsManager?.emit('add-call-conf', {
        data: { confId: conferenceId, sipUser: conferenceOwner, newcall: t, domain },
      });
      toast.info(`Calling ${name}. They will join when they answer.`);
      onClose();
      return;
    }

    /* Not a conference yet: the stage places the call and closes this panel.
       The agent presses Merge once they have spoken to them. */
    onDialAndJoin(t, name);
  };

  const askFirst = (target: string, name: string) => {
    const t = normalize(target);
    if (!t) return;
    setFailed(null);
    /* Places the consult call and hands over to the consult bar on the stage,
       which offers complete / to voicemail / cancel. */
    dialpad.handleTransfer('speak_first', t);
    toast.info(`Calling ${name}. The caller is on hold while you speak.`);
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
        <button type="button" className="thumb" onClick={onClose} aria-label="Close">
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
          disabled={isFull}
          aria-label="Name or number"
          autoComplete="off"
        />
        {query ? (
          <button
            type="button"
            className="thumb"
            onClick={backspace}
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
              disabled={isFull}
            >
              <b>{d}</b>
              <i>{l}</i>
            </button>
          ))}
        </div>
      ) : null}

      {/* The call button. Green, with a handset on it, and it does one thing:
          dial this number into this call. Ask first sits beside it, quieter. */}
      <div className="console-add-dial-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={!typedIsNumber || isFull}
          title={
            typedIsNumber
              ? `Speak to ${matchedContact?.name || typed} privately first, then decide`
              : 'Enter a number first'
          }
          onClick={() => askFirst(typed, matchedContact?.name || typed)}
        >
          <Ic n="headset" />
          Ask first
        </button>
        <button
          type="button"
          className="btn console-add-call"
          disabled={!typedIsNumber || isFull}
          title={
            typedIsNumber
              ? `Add ${matchedContact?.name || typed} to this call`
              : 'Enter a number first'
          }
          onClick={() => add(typed, matchedContact?.name || typed)}
        >
          <Ic n="phone" size={18} fill />
          Add to call
        </button>
      </div>

      {/* Suggestions, grouped and named: saved contacts first, because a name
          the company chose to save outranks a directory entry, then people. */}
      {contactRows.length || candidates.length ? (
        <div className="dres console-add-results">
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
                        className="btn ghost console-add-btn"
                        disabled={isFull}
                        title={`Speak to ${c.name || phone} privately first, then decide`}
                        onClick={() => askFirst(phone, c.name || phone)}
                      >
                        <Ic n="headset" size={13} />
                        Ask first
                      </button>
                      <button
                        type="button"
                        className="btn primary console-add-btn"
                        disabled={isFull}
                        title={`Dial ${c.name || phone} and join them to this call`}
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
                      className="btn ghost console-add-btn"
                      disabled={isFull}
                      title={`Speak to ${c.name} privately first, then decide`}
                      onClick={() => askFirst(c.extension, c.name)}
                    >
                      <Ic n="headset" size={13} />
                      Ask first
                    </button>
                    <button
                      type="button"
                      className="btn primary console-add-btn"
                      disabled={isFull}
                      title={`Dial ${c.name} and join them to this call`}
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
        <b>Add to call</b> dials them and joins them when they answer. <b>Ask first</b> puts your
        caller on hold so you can speak privately before deciding.
      </p>
    </div>
  );
};

export default AddParticipant;
