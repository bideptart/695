import type { DialpadSession } from '@/context/dialpad-context';
import { useCallerName } from './use-caller-name';
import { initialsOf } from './copilot-adapter';
import { Ic } from './icons';

/**
 * Your separate calls, each with its own controls, and ONE button that joins
 * them.
 *
 * Built 21 September 2026. Before a merge the agent holds two independent
 * calls, and the only sign of it was a row of chips and a prompt whose button
 * opened a second panel with a second Merge button. The owner's report was
 * that merging asked three times, and that both calls should be on screen with
 * drop and mute on each.
 *
 * Every control here is REAL, because before the merge each call is its own
 * leg on this phone: Mute, Hold and Drop act on that leg and nothing else.
 * (After the merge the people are rows in ConferenceParticipants instead,
 * where Drop is real and per-person Mute still needs the switch.)
 */
const CallLegs = ({
  sessions,
  activeId,
  dialpad,
  joining,
  onMerge,
}: {
  sessions: DialpadSession[];
  activeId: string | null;
  dialpad: any;
  /* A join is in progress: the button becomes a progress line. */
  joining: string | null;
  onMerge: () => void;
}) => {
  const { callerName } = useCallerName();
  const allAnswered = sessions.every((s) => s.hasAnswered);

  return (
    <div className="card card-pad console-participants console-legs">
      <div className="console-participants-head">
        <span className="sect-title">
          <Ic n="users" size={13} /> {sessions.length} separate calls
        </span>
        <span className="console-participants-count">not joined yet</span>
      </div>

      {sessions.map((s) => {
        const name = callerName(s);
        const ringing = !s.hasAnswered;
        return (
          <div className="console-participant" key={s.id}>
            <span className="console-participant-av">{initialsOf(name)}</span>
            <button
              type="button"
              className="console-participant-id console-leg-switch"
              title={activeId === s.id ? 'The call you are on' : `Switch to ${name}`}
              onClick={() => activeId !== s.id && dialpad.switchActiveSession(s.id)}
            >
              <span className="console-participant-name">
                {name}
                {activeId === s.id ? <span className="console-participant-tag">Talking</span> : null}
              </span>
              <span className="console-participant-meta">
                <span className="num">{s.remoteNumber || s.extension || ''}</span>
                <span> · {ringing ? 'calling' : s.isOnHold ? 'on hold' : 'live'}</span>
              </span>
            </button>
            <span className="console-participant-actions">
              <button
                type="button"
                className={`console-participant-btn${s.isMuted ? ' on' : ''}`}
                disabled={ringing}
                title={s.isMuted ? `Unmute yourself to ${name}` : `Mute yourself to ${name}`}
                onClick={() => (s.isMuted ? dialpad.unmuteCall(s.id) : dialpad.muteCall(s.id))}
              >
                <Ic n={s.isMuted ? 'micoff' : 'mic'} size={13} />
              </button>
              <button
                type="button"
                className={`console-participant-btn${s.isOnHold ? ' on' : ''}`}
                disabled={ringing}
                title={s.isOnHold ? `Take ${name} off hold` : `Put ${name} on hold`}
                onClick={() => (s.isOnHold ? dialpad.unholdCall(s.id) : dialpad.holdCall(s.id))}
              >
                <Ic n={s.isOnHold ? 'play' : 'pause'} size={13} />
              </button>
              <button
                type="button"
                className="console-participant-btn danger"
                title={`End the call with ${name}`}
                onClick={() => dialpad.endCall(s.id)}
              >
                <Ic n="hangup" size={13} />
                Drop
              </button>
            </span>
          </div>
        );
      })}

      {joining ? (
        <div className="console-add-progress" style={{ marginTop: 8 }}>
          <span className="dot amber pulsing" />
          <span>{joining}</span>
        </div>
      ) : (
        <button
          type="button"
          className="btn primary"
          style={{ width: '100%', marginTop: 8 }}
          disabled={!allAnswered}
          title={
            allAnswered
              ? 'Joins these calls so everyone hears each other'
              : 'Available once every call has been answered'
          }
          onClick={onMerge}
        >
          <Ic n="merge" />
          Merge into one call
        </button>
      )}
    </div>
  );
};

export default CallLegs;
