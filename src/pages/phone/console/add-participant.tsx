import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useDialpad } from '@/hooks/use-dialpad';
import { buildConferenceMergePayload } from '@/components/dialpad/utils/merge-payload';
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
 * WHY IT RETRIES. The switch reports leg ids asynchronously, and the merge
 * cannot be built until both have arrived - the shared builder returns a reason
 * rather than a failure when they have not. The original merge screen handled
 * this with a flat two-second wait. This polls instead, because a fixed wait is
 * either too short on a slow call or wasted on a fast one. If the ids never
 * arrive, it says so and leaves the two calls up, where the stage's own "Merge
 * into one call" prompt can still finish the job by hand. It does NOT hang up
 * anything: an automatic recovery that drops a live call is worse than a
 * message asking someone to press one more button.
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
/* Poll for the leg ids for about ten seconds after the person answers. Long
   enough for a slow switch, short enough that a stuck add is reported rather
   than spinning forever. */
const MERGE_POLL_MS = 900;
const MERGE_MAX_TRIES = 11;

const normalize = (v?: string | null) => String(v || '').replace(/\s+/g, '').trim();
const sanitizeNumber = (v: string) => String(v || '').replace(/[^0-9*#+]/g, '').slice(0, 20);

const matchesTarget = (s: DialpadSession, target: string) => {
  const t = normalize(target);
  if (!t) return false;
  return normalize(s.remoteNumber) === t || normalize(s.extension) === t;
};

const AddParticipant = ({
  session,
  onClose,
}: {
  session: DialpadSession | null;
  onClose: () => void;
}) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const { users } = useUsersDirectory();
  const dialpad = useDialpad();
  const [query, setQuery] = useState('');
  /* The person being brought in, while it is happening. Null means the screen
     is idle and showing the picker. */
  const [pending, setPending] = useState<null | { target: string; name: string }>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const triesRef = useRef(0);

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

  /* ---- the part that makes Add one action ------------------------------- */

  /* Once the new person answers, join the two calls. Retried because the switch
     reports the leg ids after the answer, not with it. */
  useEffect(() => {
    if (!pending || !socketEventsManager) return;

    const live = Object.values(dialpad.sessions || {}).filter(
      (s: any) => !isTerminalSession(s),
    ) as DialpadSession[];
    const target = live.find((s) => matchesTarget(s, pending.target));

    /* They rejected it, or it never connected. Say so and go back to the
       picker rather than leaving a progress line spinning. */
    if (!target && triesRef.current > 0) {
      setPending(null);
      setFailed(`${pending.name} did not join. Nothing on your call changed.`);
      triesRef.current = 0;
      return;
    }
    if (!target || !target.hasAnswered) return;

    const anchor = live.find((s) => s.id !== target.id) || session || null;

    const attempt = () => {
      triesRef.current += 1;
      /* The reason is not surfaced per attempt: "the ids have not arrived yet"
         is the normal state while polling, and showing it each time would read
         as a repeating error. It is reported once, below, if the tries run out. */
      const { payload } = buildConferenceMergePayload({
        anchorSession: anchor,
        currentSession: anchor,
        targetSession: target,
        conferenceId,
        conferenceOwner,
      });

      if (payload) {
        socketEventsManager.emit('add-call-conf', { data: payload });
        toast.success(`${pending.name} is joining the call.`);
        setPending(null);
        triesRef.current = 0;
        onClose();
        return;
      }

      if (triesRef.current >= MERGE_MAX_TRIES) {
        /* Deliberately does not hang anything up. Both calls are live and the
           stage still offers "Merge into one call" by hand. */
        setPending(null);
        setFailed(
          `${pending.name} answered, but the switch has not reported the call ids, so they could not be joined automatically. Both calls are still up — use "Merge into one call" on the call screen.`,
        );
        triesRef.current = 0;
      }
    };

    const id = window.setTimeout(attempt, MERGE_POLL_MS);
    return () => window.clearTimeout(id);
  }, [
    pending,
    dialpad.sessions,
    socketEventsManager,
    conferenceId,
    conferenceOwner,
    session,
    onClose,
  ]);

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

    /* Not a conference yet: place the call, then join them automatically once
       they answer - the effect above. */
    triesRef.current = 0;
    setPending({ target: t, name });
    dialpad.handleTransfer('speak_first', t);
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

  /* ---- render ----------------------------------------------------------- */

  if (pending) {
    return (
      <div className="card card-pad console-add">
        <div className="console-add-head">
          <span className="sect-title">
            <Ic n="plus" size={13} /> Adding {pending.name}
          </span>
        </div>
        <div className="console-add-progress">
          <span className="dot amber pulsing" />
          <span>
            Calling <b>{pending.name}</b>. They will be joined to this call as soon as they answer.
          </span>
        </div>
        <button
          type="button"
          className="btn ghost"
          style={{ width: '100%' }}
          onClick={() => {
            const live = Object.values(dialpad.sessions || {}).filter(
              (s: any) => !isTerminalSession(s),
            ) as DialpadSession[];
            const target = live.find((s) => matchesTarget(s, pending.target));
            if (target) dialpad.endCall(target.id);
            setPending(null);
            triesRef.current = 0;
          }}
        >
          <Ic n="x" />
          Stop calling them
        </button>
      </div>
    );
  }

  return (
    <div className="card card-pad console-add">
      <div className="console-add-head">
        <span className="sect-title">
          <Ic n="plus" size={13} /> Add someone to this call
        </span>
        <span className="console-add-count">
          {presentCount} of {MAX_CONFERENCE_MEMBERS}
        </span>
        <button type="button" className="thumb" onClick={onClose}>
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

      <div className="search-mini">
        <Ic n="search" size={13} />
        <input
          placeholder="Enter a name or a number…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={isFull}
        />
      </div>

      <div className="dres">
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

        {typedIsNumber ? (
          <div className="console-add-row">
            <span className="dres-av">
              <Ic n="phone" size={13} />
            </span>
            <span className="console-add-id">
              <span className="dres-n num">{typed}</span>
              <span className="dres-m">Outside number</span>
            </span>
            <span className="console-add-actions">
              <button
                type="button"
                className="btn ghost console-add-btn"
                disabled={isFull}
                onClick={() => askFirst(typed, typed)}
              >
                <Ic n="headset" size={13} />
                Ask first
              </button>
              <button
                type="button"
                className="btn primary console-add-btn"
                disabled={isFull}
                onClick={() => add(typed, typed)}
              >
                <Ic n="plus" size={13} />
                Add
              </button>
            </span>
          </div>
        ) : null}

        {!candidates.length && !typedIsNumber ? (
          <div className="console-add-empty">
            {query.trim()
              ? 'Nobody matches. Type a full number to add someone outside the company.'
              : 'Start typing a name, or type a number.'}
          </div>
        ) : null}
      </div>

      <p className="console-add-note">
        <b>Add</b> dials them and joins them to this call when they answer. <b>Ask first</b> puts
        your caller on hold so you can speak to them privately before deciding.
      </p>
    </div>
  );
};

export default AddParticipant;
