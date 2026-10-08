import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import NumberWithFlag from '@/components/custom/number-with-flag';
import ReadyAudio from '@/components/custom/ready-audio';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { callTimeText } from '@/lib/call-log-outcome';
import { handleDownloadFile, MEDIA_URL } from '@/lib/utils';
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
  const { user } = useUser();
  const { features } = useCompanyFeatures();
  const { timeZone } = useCompanyTimeZone();
  /* The same signed player, address and permission as a single call's record
     (call-record.tsx): <MEDIA_URL>/<company>/recording/<recording_file_url>,
     listening needs reports.action.call_recording_listen. */
  const companyUuid = String(user?.company_info?.uuid || '').trim();
  const canListen = Boolean(features?.plan_features?.reports?.action?.call_recording_listen);
  const [playing, setPlaying] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<Record<string, boolean>>({});
  const conference = row.conference;
  if (!conference) return null;
  const { parts } = conference;

  const urlOf = (leg: any) => {
    const file = String(leg?.recording_file_url ?? '').trim();
    return file && companyUuid ? `${MEDIA_URL}/${companyUuid}/recording/${file}` : '';
  };
  const conferenceRecordings = (conference.hostLegs || []).filter((leg) => urlOf(leg));

  /* Play and download for one recorded leg; the player opens under its row. */
  const recordingButtons = (key: string, leg: any, name: string) => {
    const url = urlOf(leg);
    return (
      <>
        <button
          type="button"
          className={`legbtn play ${playing === key ? 'on' : ''}`}
          title={!url ? 'No recording' : !canListen ? 'Your plan does not allow listening' : playing === key ? 'Hide player' : 'Play recording'}
          aria-label={playing === key ? `Hide ${name}'s recording` : `Play ${name}'s recording`}
          disabled={!url || !canListen}
          onClick={() => setPlaying(playing === key ? null : key)}
        >
          <Ic n={playing === key ? 'pause' : 'play'} size={14} />
        </button>
        <button
          type="button"
          className="legbtn dl"
          title={downloading[key] ? 'Preparing download…' : url ? 'Download recording' : 'No recording'}
          aria-label={`Download ${name}'s recording`}
          disabled={!url || downloading[key]}
          onClick={() =>
            handleDownloadFile({
              fileUrl: url,
              name: `${name}-${conference.startedAt || row.time}`,
              setLoading: (value: any) =>
                setDownloading((prev) => ({
                  ...prev,
                  [key]: typeof value === 'function' ? value(prev[key]) : value,
                })),
            })
          }
        >
          {downloading[key] ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Ic n="dl" size={14} />
          )}
        </button>
      </>
    );
  };
  const player = (key: string, leg: any) =>
    playing === key && urlOf(leg) ? (
      <div className="leg-audio conf-audio">
        <ReadyAudio authenticated src={urlOf(leg)} controls autoPlay />
      </div>
    ) : null;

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

      {conferenceRecordings.length ? (
        <section className="card conf-record-people" aria-label="Conference recording">
          <div className="conf-record-label">Conference recording</div>
          {conferenceRecordings.map((leg, i) => (
            <div className="conf-rec" key={`host-${i}`}>
              <div className="conf-rec-row">
                <span className="conf-person-av" aria-hidden="true">
                  <Ic n="rec" size={15} />
                </span>
                <div className="conf-person-main">
                  <strong>
                    {conference.hostName ? `${conference.hostName}’s line` : 'Host’s line'}
                  </strong>
                  <div className="conf-person-sub">
                    <span className="num">
                      {leg?.start_stamp ? callTimeText(leg.start_stamp, timeZone) : ''}
                      {Number(leg?.billsec) > 0 ? ` · ${formatDuration(Number(leg.billsec))}` : ''}
                    </span>
                  </div>
                </div>
                <div className="conf-person-acts">{recordingButtons(`host-${i}`, leg, 'Conference')}</div>
              </div>
              {player(`host-${i}`, leg)}
            </div>
          ))}
        </section>
      ) : null}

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
              {player(`part-${index}`, part.leg)}
            </div>
            <div className="conf-person-acts">
              {part.hasRecording || urlOf(part.leg) ? recordingButtons(`part-${index}`, part.leg, part.name) : null}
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
