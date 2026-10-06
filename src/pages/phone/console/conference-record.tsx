import NumberWithFlag from '@/components/custom/number-with-flag';
import { Ic } from './icons';
import { formatDuration, initialsOf, isNumberLike } from './copilot-adapter';
import { useConsoleDialer } from './dial-number';
import type { ConsoleCallRow } from './call-list-column';

/**
 * A merged call from the call history, as one conference.
 *
 * Built from the legs the list already holds (call-list-column:
 * groupConferenceRows): when it ran, how long, who hosted, and for each person
 * who added them, when they joined and left, how long they were on and how it
 * ended. Each person's own calls - recordings, transcripts, notes - open from
 * their row, in the same record view as any other number.
 */
const ConferenceRecord = ({
  row,
  onBack,
  onOpenPerson,
}: {
  row: ConsoleCallRow;
  onBack: () => void;
  onOpenPerson: (row: ConsoleCallRow) => void;
}) => {
  const { dial } = useConsoleDialer();
  const conference = row.conference;
  if (!conference) return null;
  const { parts } = conference;

  return (
    <>
      <div className="card record-head conf-record-head">
        <div className="caller-av record-av conf-record-av" aria-hidden="true">
          <Ic n="users" size={20} />
        </div>
        <div className="record-id">
          <div className="record-name">
            Conference call
            <span className="tag acc">
              {parts.length} {parts.length === 1 ? 'person' : 'people'}
            </span>
          </div>
          <div className="record-sub">
            {conference.startedAt || row.time}
            {conference.hostName ? ` · Hosted by ${conference.hostName}` : ''}
          </div>
        </div>
        <button
          type="button"
          className="btn ghost sm record-close"
          onClick={onBack}
          aria-label="Close details"
          title="Close details"
        >
          <Ic n="x" size={14} />
        </button>
      </div>

      <dl className="card conf-record-facts">
        <div>
          <dt>Started</dt>
          <dd className="num">{conference.startedAt || '—'}</dd>
        </div>
        <div>
          <dt>Ended</dt>
          <dd className="num">{conference.endedAt || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd className="num">
            {conference.lengthSeconds > 0 ? formatDuration(conference.lengthSeconds) : 'Not recorded'}
          </dd>
        </div>
      </dl>

      <section className="card conf-record-people" aria-label="People on this call">
        <div className="conf-record-label">People on this call ({parts.length})</div>
        {parts.map((part, index) => (
          <article className="conf-person" key={`${part.number}-${index}`}>
            <span className="conf-person-av" aria-hidden="true">
              {(isNumberLike(part.name) ? '' : initialsOf(part.name)) || <Ic n="user" size={15} />}
            </span>
            <div className="conf-person-main">
              <div className="conf-person-top">
                <strong>
                  {/* An unsaved number is its own title; it is not printed twice. */}
                  {isNumberLike(part.name) ? <NumberWithFlag number={part.number || part.name} /> : part.name}
                </strong>
                <span className={`tag ${part.outcomeTone}`}>{part.outcomeLabel}</span>
                {part.hasRecording ? <span className="tag acc">Recorded</span> : null}
                {part.hasTranscript ? <span className="tag ai">Transcript</span> : null}
              </div>
              <div className="conf-person-sub">
                {part.number && part.number !== part.name && !isNumberLike(part.name) ? (
                  <NumberWithFlag number={part.number} className="num" />
                ) : null}
                <span>
                  {part.how === 'added'
                    ? part.byName
                      ? `Added by ${part.byName} during the call`
                      : 'Added during the call'
                    : part.direction === 'in'
                      ? `Called in${part.byName ? `, answered by ${part.byName}` : ''}`
                      : index === 0
                        ? `Called by ${part.byName || 'your team'}`
                        : `Added by ${part.byName || 'your team'}`}
                </span>
              </div>
              <dl className="conf-person-facts">
                <div>
                  <dt>Joined</dt>
                  <dd className="num">{part.joinedAt || '—'}</dd>
                </div>
                <div>
                  <dt>Left</dt>
                  <dd className="num">{part.leftAt || '—'}</dd>
                </div>
                <div>
                  <dt>On the call</dt>
                  <dd className="num">{part.talkSeconds > 0 ? formatDuration(part.talkSeconds) : 'Not answered'}</dd>
                </div>
              </dl>
            </div>
            <div className="conf-person-acts">
              <button
                type="button"
                className="legbtn"
                title={`${part.name}'s calls, recordings and transcripts`}
                aria-label={`Open ${part.name}'s calls`}
                onClick={() => onOpenPerson(part.row)}
              >
                <Ic n="clock" size={14} />
              </button>
              {part.number ? (
                <button
                  type="button"
                  className="legbtn call"
                  title={`Call ${part.name}`}
                  aria-label={`Call ${part.name}`}
                  onClick={() => dial(part.number)}
                >
                  <Ic n="phone" size={14} />
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </section>
    </>
  );
};

export default ConferenceRecord;
