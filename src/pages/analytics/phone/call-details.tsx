import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import ReadyAudio from '@/components/custom/ready-audio';
import AiCallRecap from '@/components/custom/ai-call-recap';
import TranscriptInfo from '@/pages/phone/transcript-info';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { useRecordingAccess } from '@/hooks/use-recording-access';
import { callTalkSeconds } from '@/hooks/use-call-stats';
import { BAND_LABEL, bandForMos } from '@/lib/call-quality';
import { MEDIA_URL, convertDateFormateApis } from '@/lib/utils';
import { callLegsById } from '@/services/api/analytics-api';
import { useAnalyticsTargets } from '../data/targets';
import { mmss } from '../kit/format';
import { EmptyState, Pill } from '../kit/ui';
import { PersonLink, usePersonHref } from '../people/person-link';
import { callHistoryHref } from './history-link';
import { DIR, Who, fromListRow, historyTabFor, partiesOf, partyText, routeOf, useNameOfExt, type CallView } from './calls-model';

/* Analytics › Calls & numbers › All calls › one call.

   A side panel built only from what the app already reads:
   - the call's legs: POST /api/tenant/report/history/:sipcall_id, the route
     Call history expands a row with (scope-checked on the server; a call
     outside the viewer's reach answers "Call not found", as a missing one);
   - recordings: the same file URL, plan permission
     (reports.action.call_recording_listen) and use-recording-access rule as
     Call history's Play button;
   - AI recap and transcript: the same components Call history opens, gated
     the same way (TRANSCRIPTION on the plan, the call was answered). The
     recap is read back for free; it is only generated when the person presses
     the button inside it, exactly as there.
   Opened from a row or by ?call=<sipcall_id> in the address. */

interface Leg {
  key: string;
  start: string;
  dir: CallView['dir'];
  from: { name: string; number: string };
  to: { name: string; number: string };
  agent: { name: string; number: string };
  route: { type: string; name: string } | null;
  status: { label: string; tone: string };
  talk: number;
  beforeAnswer: number | null;
  mos: number | null;
  jitter: number | null;
  loss: number | null;
  recording: string;
  raw: any;
}

const STATUS: Record<string, { label: string; tone: string }> = {
  SUCCESS: { label: 'Answered', tone: 'good' },
  ANSWERED: { label: 'Answered', tone: 'good' },
  NO_ANSWER: { label: 'No answer', tone: 'warn' },
  CANCEL: { label: 'Cancelled', tone: 'warn' },
  BUSY: { label: 'Busy', tone: 'warn' },
  USER_BUSY: { label: 'Busy', tone: 'warn' },
  UNAVAILABLE: { label: 'Unavailable', tone: 'crit' },
  USER_INVALID_DESTINATION: { label: 'Invalid destination', tone: 'crit' },
  TRANSFER: { label: 'Transferred', tone: 'info' },
  VOICEMAIL: { label: 'Voicemail', tone: 'info' },
  BLOCKED: { label: 'Blocked', tone: 'crit' },
  SPAM: { label: 'Spam', tone: 'mute' },
  FAILURE: { label: 'Failed', tone: 'crit' },
  FAILED: { label: 'Failed', tone: 'crit' },
};
const statusOf = (r: any, talk: number) => {
  const s = String(r?.status || '').toUpperCase();
  if (Number(r?.is_voicemail) === 1) return STATUS.VOICEMAIL;
  if (STATUS[s]) return STATUS[s];
  if (s) return { label: s.toLowerCase().replace(/_/g, ' '), tone: 'mute' };
  return talk > 0 ? STATUS.SUCCESS : { label: 'Not answered', tone: 'warn' };
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const at = (r: any) => {
  const t = new Date(r?.start_stamp).getTime();
  return Number.isFinite(t) ? t : 0;
};

/** The call as a whole, worked out from its legs, for a panel opened from the address alone. */
const aggregate = (legs: any[]) => {
  const first = legs[0];
  const answered = legs.find((l) => callTalkSeconds(l) > 0);
  const talk = legs.reduce((s, l) => s + callTalkSeconds(l), 0);
  const charge = legs.reduce((s, l) => s + (Number(l?.charge) || 0), 0);
  const moses = legs.map((l) => num(l?.mos)).filter((m): m is number => m !== null && m > 0);
  const direction = String(first?.direction || '') === 'Missed' && answered ? 'Inbound' : first?.direction;
  return {
    ...first,
    direction,
    extension: answered?.extension || first?.extension,
    billsectotal: talk,
    chargeTotal: charge,
    mos: moses.length ? Math.min(...moses) : null,
    recording_file: legs.find((l) => l?.recording_file)?.recording_file || null,
    count: legs.length,
  };
};

const useFocusTrap = (onClose: () => void) => {
  const box = useRef<HTMLElement | null>(null);
  const closeBtn = useRef<HTMLButtonElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (before && before !== document.body && document.contains(before)) before.focus();
    };
  }, []);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return;
    const items = Array.from(
      box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,textarea,audio[controls],[tabindex]:not([tabindex="-1"])'),
    ).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const firstEl = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      firstEl.focus();
    }
  };
  return { box, closeBtn, onKeyDown };
};

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="ab-cd-kv">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const Section = ({ title, children, id }: { title: string; children: ReactNode; id?: string }) => (
  <section className="ab-cd-sec" aria-labelledby={id}>
    <h3 id={id}>{title}</h3>
    {children}
  </section>
);

const CallDetails = ({ id, seed, showCost, onClose }: { id: string; seed: CallView | null; showCost: boolean; onClose: () => void }) => {
  const { box, closeBtn, onKeyDown } = useFocusTrap(onClose);
  const location = useLocation();
  const nameOfExt = useNameOfExt();
  const hrefFor = usePersonHref();
  const { targets } = useAnalyticsTargets();
  const { features } = useCompanyFeatures();
  const { user } = useUser() as any;
  const { canPlayRecording } = useRecordingAccess();
  const mayListen = Boolean(features?.plan_features?.reports?.action?.call_recording_listen);
  const transcription = Boolean(features?.plan_features?.advance_call_management?.access?.TRANSCRIPTION);
  const company = String(user?.company_info?.uuid || '');
  const fileUrl = (file: string) => (file ? `${MEDIA_URL}/${company}/recording/${file}` : '');

  const q = useQuery({
    queryKey: ['analyticsCallLegs', id],
    queryFn: async () => {
      const res: any = await callLegsById(id);
      const body = res?.data;
      const rows = body?.data?.result?.data;
      if (body?.success === false || body?.data?.result?.success === false) throw Object.assign(new Error('not found'), { notFound: true });
      return Array.isArray(rows) ? rows : [];
    },
    staleTime: 60 * 1000,
    retry: false,
  });
  const notFound =
    (q.isError && ((q.error as any)?.notFound || (q.error as any)?.response?.status === 400 || (q.error as any)?.response?.status === 404)) ||
    (q.isSuccess && q.data.length === 0);

  const sorted = useMemo(() => [...(q.data || [])].sort((a, b) => at(a) - at(b)), [q.data]);
  const call: CallView | null = useMemo(() => seed || (sorted.length ? fromListRow(aggregate(sorted), nameOfExt) : null), [seed, sorted, nameOfExt]);

  const legs: Leg[] = useMemo(
    () =>
      sorted.map((r, i) => {
        const p = partiesOf(r, nameOfExt);
        const talk = callTalkSeconds(r);
        const dur = num(r?.duration);
        return {
          key: String(r?.xml_cdr_uuid || i),
          start: r?.start_stamp,
          dir: fromListRow(r, nameOfExt).dir,
          from: p.from,
          to: p.to,
          agent: p.agent,
          route: routeOf(r),
          status: statusOf(r, talk),
          talk,
          beforeAnswer: dur !== null && dur >= talk ? dur - talk : null,
          mos: num(r?.mos) && Number(r.mos) > 0 ? Number(r.mos) : null,
          jitter: num(r?.jitter_ms),
          loss: num(r?.packet_loss_pct),
          recording: String(r?.recording_file || ''),
          raw: r,
        };
      }),
    [sorted, nameOfExt],
  );

  /* The route the call took, in order, without repeats. */
  const path = useMemo(() => {
    if (!call) return [];
    const steps: { label: string; value: string }[] = [];
    const push = (label: string, value: string) => {
      if (value && !steps.some((s) => s.label === label && s.value === value)) steps.push({ label, value });
    };
    if (call.dir === 'out') push('Made by', partyText(call.from));
    else if (call.dir === 'internal') push('From', partyText(call.from));
    else {
      push('Caller', partyText(call.from));
      const didName = String(sorted[0]?.did_name || '');
      if (call.did) push('Dialled', didName && didName !== call.did ? `${call.did} (${didName})` : call.did);
    }
    if (call.route && !sorted.length) push(call.route.type, call.route.name);
    sorted.forEach((r) => {
      const route = routeOf(r);
      if (route) push(route.type, route.name);
      if (String(r?.forward_type || '').toUpperCase() === 'VOICEMAIL') push('Voicemail', nameOfExt(r?.forward_value) || String(r?.forward_value || ''));
    });
    if (call.dir === 'out') {
      if (call.did) push('Caller ID', call.did);
      push('To', partyText(call.to));
    } else if (call.dir === 'internal') push('To', partyText(call.to));
    legs.filter((l) => l.talk > 0 && l.agent.number && l.dir !== 'out' && l.dir !== 'internal').forEach((l) => push('Answered by', partyText(l.agent)));
    if (!sorted.length && call.agent.number && call.dir !== 'out' && call.dir !== 'internal') push('Answered by', partyText(call.agent));
    /* Talked to, but by no one on an extension (a message, an AI or an outside leg): said so, not left as the caller. */
    if (call.dir === 'in' && call.talk > 0 && !steps.some((st) => st.label === 'Answered by'))
      push('Answered', 'Not answered by a person');
    return steps;
  }, [call, sorted, legs, nameOfExt]);

  const recordings = legs.filter((l, i) => l.recording && legs.findIndex((x) => x.recording === l.recording) === i);
  const [playing, setPlaying] = useState('');
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  useEffect(() => {
    setPlaying('');
    setTranscriptOpen(false);
  }, [id]);

  /* The leg Call history's grouped row would name: recaps are stored by its xml_cdr_uuid. */
  const recapLeg = sorted.find((l) => l?.transcript_file) || sorted.find((l) => l?.recording_file) || sorted.find((l) => callTalkSeconds(l) > 0) || sorted[0];
  const recapUuid = String(seed?.cdr || recapLeg?.xml_cdr_uuid || '').trim();
  const transcriptFile = String(recapLeg?.transcript_file || '').trim();
  const firstPlayable = recordings.find((l) => canPlayRecording(l.raw).allowed);

  const band = call?.mos ? bandForMos(call.mos, targets.mosGood, targets.mosPoor) : null;
  const legJitter = legs.map((l) => l.jitter).filter((v): v is number => v !== null);
  const legLoss = legs.map((l) => l.loss).filter((v): v is number => v !== null);

  const title = call ? `${DIR[call.kind].label} call` : 'Call details';
  /* On dates that hold this call: the page's range, or the call's own day when it is older. */
  const historyTo = callHistoryHref(`/analytics/phone/history?tab=${call ? historyTabFor(call.dir) : 'all'}`, location.search, call?.start);

  return (
    <>
      <div className="ab-cd-back" onClick={onClose} aria-hidden="true" />
      <aside
        ref={box as any}
        className="ab-cd"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ab-cd-title"
        data-testid="call-details"
        onKeyDown={onKeyDown}
      >
        <header className="ab-cd-h">
          <div className="ab-cd-ht">
            <h2 id="ab-cd-title">{title}</h2>
            {call ? <small>{convertDateFormateApis(call.start, 'ddd D MMM YYYY, HH:mm:ss')}</small> : null}
          </div>
          <button ref={closeBtn} type="button" className="ab-btn ghost sm" aria-label="Close call details" onClick={onClose}>
            <Ic n="x" size={14} />
          </button>
        </header>

        <div className="ab-cd-b">
          {!call && q.isPending ? (
            <div aria-busy="true" aria-label="Loading the call" className="ab-cd-sk">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="ab-ct-sk" style={{ width: `${90 - i * 8}%` }} />
              ))}
            </div>
          ) : !call && notFound ? (
            <EmptyState title="This call is not available" icon="phone">
              It is outside the calls you can see, or it has been removed from the call log.
            </EmptyState>
          ) : !call ? (
            <EmptyState title="Could not load this call" icon="alert">
              <button type="button" className="ab-chip" onClick={() => q.refetch()}>
                Try again
              </button>
            </EmptyState>
          ) : (
            <>
              <div className="ab-cd-pills">
                <Pill tone={call.outcome.tone}>{call.outcome.label}</Pill>
                {call.route ? <Pill tone="info">{`${call.route.type}: ${call.route.name}`}</Pill> : null}
                {band ? <Pill tone={band === 'good' ? 'good' : band === 'fair' ? 'warn' : 'crit'}>{`Quality ${BAND_LABEL[band].toLowerCase()}`}</Pill> : null}
              </div>

              <dl className="ab-cd-grid">
                <Row label="From">
                  <Who p={call.from} />
                </Row>
                <Row label="To">
                  <Who p={call.to} />
                </Row>
                <Row label="Number">{call.did || <span className="ab-muted">None</span>}</Row>
                <Row label="Agent">
                  {call.agent.name || call.agent.number ? (
                    <PersonLink to={hrefFor({ extension: call.agent.number })} label={call.agent.name}>
                      <Who p={call.agent} />
                    </PersonLink>
                  ) : (
                    <span className="ab-muted">Nobody</span>
                  )}
                </Row>
                <Row label="Talk time">{call.talk ? mmss(call.talk) : <span className="ab-muted">No talk</span>}</Row>
                <Row label="Wait">
                  {call.wait === null ? <span className="ab-muted">Not applicable</span> : call.wait === undefined ? <span className="ab-muted">Not measured</span> : mmss(call.wait)}
                </Row>
                <Row label="Legs">{legs.length || call.legs || <span className="ab-muted">Not known</span>}</Row>
                {showCost ? <Row label="Cost">{call.charge === null ? <span className="ab-muted">None</span> : call.charge.toFixed(2)}</Row> : null}
              </dl>

              <Section title="Route" id="ab-cd-route">
                {path.length ? (
                  <ol className="ab-cd-path" data-testid="call-route">
                    {path.map((s, i) => (
                      <li key={`${s.label}-${i}`}>
                        <small>{s.label}</small>
                        <span>{s.value}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="ab-muted ab-small">Direct, no queue, IVR or ring group on the way.</p>
                )}
              </Section>

              <Section title="Legs" id="ab-cd-legs">
                {q.isPending ? (
                  <div className="ab-cd-sk" aria-busy="true" aria-label="Loading the legs">
                    <div className="ab-ct-sk" style={{ width: '80%' }} />
                    <div className="ab-ct-sk" style={{ width: '60%' }} />
                  </div>
                ) : q.isError && !notFound ? (
                  <p className="ab-small">
                    The legs could not be loaded.{' '}
                    <button type="button" className="ab-chip" onClick={() => q.refetch()}>
                      Try again
                    </button>
                  </p>
                ) : !legs.length ? (
                  <p className="ab-muted ab-small">No legs are recorded for this call.</p>
                ) : (
                  <ol className="ab-cd-legs" data-testid="call-legs">
                    {legs.map((l) => (
                      <li key={l.key}>
                        <div className="ab-cd-leg-h">
                          <time>{convertDateFormateApis(l.start, 'HH:mm:ss')}</time>
                          <span className="ab-cd-leg-who">
                            {partyText(l.from) || 'Not recorded'} <span aria-hidden="true">→</span> {partyText(l.to) || 'Not recorded'}
                          </span>
                          <Pill tone={l.status.tone}>{l.status.label}</Pill>
                        </div>
                        <div className="ab-cd-leg-d">
                          {l.route ? <span>{`via ${l.route.type} ${l.route.name}`}</span> : null}
                          {l.talk > 0 && l.agent.number && l.dir !== 'out' ? <span>{`answered by ${partyText(l.agent)}`}</span> : null}
                          {l.beforeAnswer !== null && l.beforeAnswer > 0 ? <span>{`${mmss(l.beforeAnswer)} before answer`}</span> : null}
                          <span>{l.talk ? `${mmss(l.talk)} talk` : 'no talk'}</span>
                          {l.mos !== null ? <span>{`MOS ${l.mos.toFixed(2)}`}</span> : null}
                          {l.recording ? <span>recorded</span> : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Section>

              <Section title="Quality" id="ab-cd-quality">
                {call.mos === null ? (
                  <p className="ab-muted ab-small">Not measured. The switch measures a call once audio flows; calls that never connected have no figure.</p>
                ) : (
                  <p className="ab-small">
                    <Pill tone={band === 'good' ? 'good' : band === 'fair' ? 'warn' : 'crit'}>{call.mos.toFixed(2)}</Pill>{' '}
                    {`MOS, ${BAND_LABEL[band!].toLowerCase()} against your targets (good above ${targets.mosGood.toFixed(1)}, poor below ${targets.mosPoor.toFixed(1)})`}
                    {legJitter.length ? `. Jitter up to ${Math.max(...legJitter).toFixed(0)} ms` : ''}
                    {legLoss.length ? `, packet loss up to ${Math.max(...legLoss).toFixed(1)}%` : ''}
                  </p>
                )}
              </Section>

              <Section title="Recording" id="ab-cd-rec">
                {q.isPending ? (
                  <p className="ab-muted ab-small">Looking for a recording</p>
                ) : !recordings.length ? (
                  <p className="ab-muted ab-small">{call.hasRecording ? 'The recording is listed but its file is not in the call log yet.' : 'This call was not recorded.'}</p>
                ) : !mayListen ? (
                  <p className="ab-muted ab-small">Your role does not include listening to call recordings.</p>
                ) : (
                  <div className="ab-cd-recs" data-testid="call-recordings">
                    {recordings.map((l, i) => {
                      const access = canPlayRecording(l.raw);
                      const label = recordings.length > 1 ? `Recording ${i + 1}, ${convertDateFormateApis(l.start, 'HH:mm:ss')}` : 'Recording';
                      if (!access.allowed) {
                        return (
                          <p key={l.key} className="ab-muted ab-small">
                            {access.message || 'You cannot play this recording.'}
                          </p>
                        );
                      }
                      return playing === l.recording ? (
                        <div key={l.key} className="ab-cd-player">
                          {recordings.length > 1 ? <small>{label}</small> : null}
                          <ReadyAudio authenticated controls autoPlay src={fileUrl(l.recording)} errorLabel="Unable to load this recording." />
                        </div>
                      ) : (
                        <button key={l.key} type="button" className="ab-btn sm" onClick={() => setPlaying(l.recording)}>
                          <Ic n="play" size={12} />
                          {`Play ${label.toLowerCase()}`}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Section>

              {transcription && call.talk > 0 && recapUuid ? (
                <Section title="AI recap" id="ab-cd-recap">
                  <div className="ab-cd-recap" data-testid="call-recap">
                    <AiCallRecap callUuid={recapUuid} transcriptFile={transcriptFile} />
                  </div>
                  {transcriptOpen ? (
                    <div className="ab-cd-transcript" data-testid="call-transcript">
                      <TranscriptInfo
                        initialData={firstPlayable && mayListen ? fileUrl(firstPlayable.recording) : ''}
                        transcriptSrcURL={`${MEDIA_URL}/${company}/recording/${recapLeg?.transcript_file}`}
                        callUuid={recapUuid}
                        setTranscriptionState={() => undefined}
                      />
                    </div>
                  ) : (
                    <button type="button" className="ab-btn sm" onClick={() => setTranscriptOpen(true)}>
                      <Ic n="note" size={12} />
                      Show transcript
                    </button>
                  )}
                </Section>
              ) : null}
            </>
          )}
        </div>

        <footer className="ab-cd-f">
          <Link className="ab-btn sm" to={historyTo}>
            <Ic n="list" size={12} />
            Open in Call history
          </Link>
          <button type="button" className="ab-btn sm" onClick={onClose}>
            Close
          </button>
        </footer>
      </aside>
    </>
  );
};

export default CallDetails;
