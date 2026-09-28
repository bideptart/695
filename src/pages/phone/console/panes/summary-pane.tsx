import { useEffect, useState } from 'react';
import type { DialpadSession } from '@/context/dialpad-context';
import { useUser } from '@/hooks/use-user';
import { fetchAuthenticatedMedia } from '@/hooks/use-authenticated-media';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import { MEDIA_URL } from '@/lib/utils';
import {
  dialogueFromTranscript,
  usableSentimentScores,
  usableTranscriptSummary,
} from '../../transcript-summary';
import { Ic } from '../icons';
import { sentimentColor, type ConsoleTurn } from '../copilot-adapter';
import type { ConsoleCallState } from '../use-console-call';
import {
  sipCallIdFromCallRow,
  storedTranscriptFileOf,
  type ConsoleCallRow,
} from '../call-list-column';
import { DEMO_ENABLED, demoRecap } from '../demo-data';
import { sipCallIdOf, useCopilotRecap } from '../copilot-client';
import DemoChip from './demo-chip';

const normalizeKeywords = (rawKeywords: unknown): string[] => {
  const keywordValues = Array.isArray(rawKeywords) ? rawKeywords : [rawKeywords];
  const uniqueKeywords = new Map<string, string>();

  keywordValues.forEach((keywordValue) => {
    if (typeof keywordValue !== 'string') return;

    keywordValue.split(/[,;|]/).forEach((keyword) => {
      const trimmedKeyword = keyword.trim();
      if (!trimmedKeyword) return;
      uniqueKeywords.set(trimmedKeyword.toLowerCase(), trimmedKeyword);
    });
  });

  return Array.from(uniqueKeywords.values());
};

const EMPTY_STORED = {
  summary: '',
  keywords: [] as string[],
  sentimentScores: null as { positive: number; neutral: number; negative: number } | null,
  turnsCount: 0,
  generatedSummary: '',
  isLoading: false,
};

const generatedSummaryCache = new Map<string, Promise<string>>();

const loadGeneratedSummary = (url: string, dialogue: string): Promise<string> => {
  const cached = generatedSummaryCache.get(url);
  if (cached) return cached;

  const pending = captainFetch(`${CAPTAIN_API_BASE}/copilot/summarize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript: dialogue }),
  })
    .then(async (response) => {
      if (!response.ok) {
        generatedSummaryCache.delete(url);
        return '';
      }
      const payload = await response.json();
      const summary = usableTranscriptSummary(payload?.summary);
      if (!summary) generatedSummaryCache.delete(url);
      return summary;
    })
    .catch(() => {
      generatedSummaryCache.delete(url);
      return '';
    });

  generatedSummaryCache.set(url, pending);
  return pending;
};

/**
 * Summary — the post-call recap, laid out as in the artifact.
 *
 * Three sources feed this, and they are labelled apart rather than blended:
 *
 *   Speech service   summary turns the transcription service itself produced
 *                    (live streaming or parsed from stored transcript JSON).
 *   Copilot          captain-api's recap: reason / what happened / outcome /
 *                    action items, written by a model from the stored
 *                    transcript, plus stats measured from it.
 *   Demo             the same shape filled with placeholder content, shown
 *                    only when DEMO_ENABLED is true and neither of the above has
 *                    anything, for layout review.
 */
const SummaryPane = ({
  state,
  session,
  turns,
  sentiment,
  talk,
  checklist,
  selectedCall,
}: {
  state: ConsoleCallState;
  session: DialpadSession | null;
  turns: ConsoleTurn[];
  sentiment: number;
  talk: number;
  checklist: boolean[];
  selectedCall?: ConsoleCallRow | null;
}) => {
  const { user } = useUser();
  const companyUuid = String(user?.company_info?.uuid || '').trim();

  const summaries = turns.filter((t) => t.isSummary);
  const number = session?.remoteNumber || selectedCall?.number || '';

  /* The recap is stored against the SIP call id. Check session first, then
     the call row (including nested acc_logs legs), falling back to raw row id. */
  const sipCallId =
    sipCallIdOf(session) ||
    sipCallIdFromCallRow(selectedCall) ||
    String(selectedCall?.raw?.sip_call_id || selectedCall?.id || '').trim();

  // Nothing to summarise mid-call; the recap is fetched once it can be one.
  const { recap: liveRecap, isLoading: isRecapLoading } = useCopilotRecap(
    sipCallId,
    state !== 'active' && Boolean(sipCallId),
  );

  const transcriptFile = !session ? storedTranscriptFileOf(selectedCall) : '';
  const transcriptUrl =
    transcriptFile && companyUuid ? `${MEDIA_URL}/${companyUuid}/recording/${transcriptFile}` : '';

  const [storedData, setStoredData] = useState(EMPTY_STORED);

  const liveDialogue = turns
    .filter((turn) => !turn.isSummary && turn.text.trim())
    .map((turn) => `${turn.who || 'Speaker'}: ${turn.text.trim()}`)
    .join('\n');

  useEffect(() => {
    if (!transcriptUrl) {
      const wordCount = liveDialogue.split(/\s+/).filter(Boolean).length;
      if (state === 'active' || wordCount < 8) {
        setStoredData(EMPTY_STORED);
        return;
      }

      let cancelled = false;
      const cacheKey = `live:${sipCallId || session?.id || number}`;
      setStoredData({ ...EMPTY_STORED, turnsCount: turns.length, isLoading: true });
      loadGeneratedSummary(cacheKey, liveDialogue).then((generatedSummary) => {
        if (cancelled) return;
        setStoredData({
          ...EMPTY_STORED,
          turnsCount: turns.length,
          generatedSummary,
          isLoading: false,
        });
      });
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    setStoredData({ ...EMPTY_STORED, isLoading: true });

    fetchAuthenticatedMedia(transcriptUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`transcript_${res.status}`);
        return res.json();
      })
      .then(async (data) => {
        if (cancelled) return;
        const summary = usableTranscriptSummary(data?.summary);
        const keywords = normalizeKeywords(data?.keywords);
        const sentimentScores = usableSentimentScores(data?.sentiment_scores);
        const turnsCount = Array.isArray(data?.speaker) ? data.speaker.length : 0;
        const dialogue = dialogueFromTranscript(data);
        const wordCount = dialogue.split(/\s+/).filter(Boolean).length;

        if (summary || wordCount < 8) {
          setStoredData({
            summary,
            keywords,
            sentimentScores,
            turnsCount,
            generatedSummary: '',
            isLoading: false,
          });
          return;
        }

        const generatedSummary = await loadGeneratedSummary(transcriptUrl, dialogue);
        if (cancelled) return;
        setStoredData({
          summary: '',
          keywords,
          sentimentScores,
          turnsCount,
          generatedSummary,
          isLoading: false,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setStoredData(EMPTY_STORED);
      });

    return () => {
      cancelled = true;
    };
  }, [transcriptUrl, liveDialogue, state, sipCallId, session?.id, number, turns.length]);

  if (state === 'active') {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="clock" size={32} />
          <p>
            The recap appears when the call ends. Everything it will use is streaming into the{' '}
            <strong style={{ color: 'var(--ai-ink)' }}>Copilot</strong> tab now.
          </p>
        </div>
      </div>
    );
  }

  if (!number) {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="spark" size={30} fill />
          <p>Pick a call on the left, or finish one, to read its recap.</p>
        </div>
      </div>
    );
  }

  const storedSummary = storedData.summary;
  const generatedSummary = storedData.generatedSummary;
  const hasSpeechSummary = Boolean(summaries.length || storedSummary);
  const hasProse = Boolean(liveRecap?.reason || liveRecap?.happened);
  const recap = hasProse ? liveRecap : DEMO_ENABLED ? demoRecap(number) : null;
  const isLiveRecap = hasProse;
  const measured = turns.length > 0;
  const hasAnySummary = hasSpeechSummary || Boolean(generatedSummary) || Boolean(recap);
  const isFetching = (isRecapLoading || storedData.isLoading) && !hasAnySummary;

  /* Measured by the backend from the stored turns. Only the rows this pane does
     not already compute in the browser are taken from it, so the two can never
     disagree on screen. */
  const backendStats: { k: string; v: string }[] = Array.isArray(liveRecap?.stats)
    ? liveRecap.stats.filter((row: any) => row?.k === 'Duration')
    : [];

  /** Where a recap section came from, for the chip beside its heading. */
  const RecapChip = () =>
    isLiveRecap ? (
      <span className="tag ai">
        <Ic n="spark" size={9} fill /> Copilot
      </span>
    ) : DEMO_ENABLED ? (
      <DemoChip />
    ) : null;

  return (
    <div className="pscroll">
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <span className="eyebrow">Call recap</span>
        {hasSpeechSummary ? (
          <span className="tag ai">
            <Ic n="spark" size={9} fill /> Speech service
          </span>
        ) : generatedSummary ? (
          <span className="tag ai">
            <Ic n="spark" size={9} fill /> Copilot
          </span>
        ) : (
          <RecapChip />
        )}
      </div>

      {/* Real live recap, when the speech service produced one on an active session */}
      {summaries.length
        ? summaries.map((s) => (
            <div className="aicard" key={s.id}>
              <div className="ac-head">
                <span className="ac-kind">
                  <Ic n="spark" size={12} fill /> Summary
                </span>
                <span className="src ai" style={{ marginLeft: 'auto' }}>
                  Speech service · live
                </span>
              </div>
              <div className="ac-body">{s.text}</div>
            </div>
          ))
        : null}

      {/* Real stored recap, parsed from the recorded call's transcript JSON */}
      {!summaries.length && storedSummary ? (
        <div className="aicard">
          <div className="ac-head">
            <span className="ac-kind">
              <Ic n="spark" size={12} fill /> Summary
            </span>
            <span className="src ai" style={{ marginLeft: 'auto' }}>
              Speech service
            </span>
          </div>
          <div className="ac-body">{storedSummary}</div>
          {storedData.keywords.length > 0 ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
              {storedData.keywords.map((kw) => (
                <span className="tag neu" key={kw}>
                  #{kw}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {!summaries.length && !storedSummary && generatedSummary ? (
        <div className="aicard">
          <div className="ac-head">
            <span className="ac-kind">
              <Ic n="spark" size={12} fill /> Summary
            </span>
            <span className="src ai" style={{ marginLeft: 'auto' }}>
              Copilot
            </span>
          </div>
          <div className="ac-body">{generatedSummary}</div>
        </div>
      ) : null}

      {/* Model recap: Copilot (or demo only if DEMO_ENABLED) */}
      {recap ? (
        <>
          <div className="aicard">
            <div className="ac-head">
              <span className="ac-kind">
                <Ic n="spark" size={12} fill /> Reason for contact
              </span>
              <span style={{ marginLeft: 'auto' }}>
                <RecapChip />
              </span>
            </div>
            <div className="ac-body">{recap.reason}</div>
          </div>

          {recap.happened ? (
            <div className="aicard">
              <div className="ac-head">
                <span className="ac-kind">
                  <Ic n="spark" size={12} fill /> What happened
                </span>
              </div>
              <div className="ac-body">{recap.happened}</div>
            </div>
          ) : null}

          {recap.outcome?.length || recap.outcomeNote ? (
            <div className="aicard">
              <div className="ac-head">
                <span className="ac-kind">
                  <Ic n="spark" size={12} fill /> Outcome
                </span>
              </div>
              <div className="ac-body">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                  {(recap.outcome || []).map((o: { label: string; tone: string }) => (
                    <span className={`tag ${o.tone}`} key={o.label}>
                      {o.label}
                    </span>
                  ))}
                </div>
                {recap.outcomeNote}
              </div>
            </div>
          ) : null}

          {recap.actions?.length ? (
            <div className="aicard">
              <div className="ac-head">
                <span className="ac-kind">
                  <Ic n="spark" size={12} fill /> Action items
                </span>
              </div>
              <div className="ac-body">
                {recap.actions.map((a: { text: string; owner: string }) => (
                  <div className="action-row" key={a.text}>
                    <span className="action-box" />
                    <span style={{ flex: 1, fontSize: 12.5 }}>{a.text}</span>
                    <span className="tag acc">{a.owner}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* Loading state while fetching recap/transcript */}
      {isFetching ? (
        <div className="empty" style={{ margin: '24px 0' }}>
          <Ic n="clock" size={28} />
          <p>Loading call summary…</p>
        </div>
      ) : null}

      {/* Honest empty state when no summary is available */}
      {!isFetching && !hasAnySummary ? (
        <div className="empty" style={{ margin: '24px 0' }}>
          <Ic n="spark" size={28} />
          <p>No summary is available for this call.</p>
          <span style={{ fontSize: 12, color: 'var(--sub)' }}>
            {measured
              ? 'Copilot could not write a recap from the turns captured on this call.'
              : transcriptFile
                ? 'The recording transcript did not generate a summary.'
                : 'Calls without a recorded transcript have no summary to display.'}
          </span>
        </div>
      ) : null}

      {/* Measured vs modelled stats, kept apart on purpose */}
      <div className="panel-card">
        <div className="pc-head" style={{ padding: '11px 14px' }}>
          <h3>Call measures</h3>
        </div>
        <div className="pc-body" style={{ padding: '10px 14px 14px' }}>
          <div className="kv">
            <span className="k">
              Sentiment{' '}
              <span className="src">
                {measured ? 'derived' : storedData.sentimentScores ? 'transcript' : '—'}
              </span>
            </span>
            <span
              className="v"
              style={{
                color: measured
                  ? sentimentColor(sentiment)
                  : storedData.sentimentScores
                    ? storedData.sentimentScores.positive > storedData.sentimentScores.negative
                      ? 'var(--live)'
                      : storedData.sentimentScores.negative > storedData.sentimentScores.positive
                        ? 'var(--crit)'
                        : undefined
                    : undefined,
              }}
            >
              {measured
                ? `${sentiment > 0 ? '+' : ''}${sentiment}`
                : storedData.sentimentScores
                  ? storedData.sentimentScores.positive > storedData.sentimentScores.negative
                    ? '+ positive'
                    : storedData.sentimentScores.negative > storedData.sentimentScores.positive
                      ? '− negative'
                      : 'neutral'
                  : '—'}
            </span>
          </div>
          <div className="kv">
            <span className="k">
              Talk ratio <span className="src">measured</span>
            </span>
            <span className="v">{measured ? `You ${talk}% · Customer ${100 - talk}%` : '—'}</span>
          </div>
          <div className="kv">
            <span className="k">
              Checklist <span className="src">derived</span>
            </span>
            <span className="v">
              {measured ? `${checklist.filter(Boolean).length} / ${checklist.length}` : '—'}
            </span>
          </div>
          <div className="kv">
            <span className="k">
              Transcript turns <span className="src live">{measured ? 'live' : 'recorded'}</span>
            </span>
            <span className="v num">{measured ? turns.length : storedData.turnsCount || '—'}</span>
          </div>
          {backendStats.map((row) => (
            <div className="kv" key={row.k}>
              <span className="k">
                {row.k} <span className="src live">measured</span>
              </span>
              <span className="v num">{row.v}</span>
            </div>
          ))}
          {!backendStats.some((s) => s.k === 'Duration') &&
          selectedCall?.duration &&
          selectedCall.duration !== '—' ? (
            <div className="kv">
              <span className="k">
                Duration <span className="src">call log</span>
              </span>
              <span className="v num">{selectedCall.duration}</span>
            </div>
          ) : null}

          {/* Only shown alongside the demo recap if DEMO_ENABLED */}
          {recap && !isLiveRecap
            ? (recap.stats || [])
                .filter(
                  (s: { k: string }) =>
                    s.k === 'Inferred CSAT' || s.k === 'Auto-QA score',
                )
                .map((s: { k: string; v: string; tone?: string }) => (
                  <div className="kv" key={s.k}>
                    <span className="k">
                      {s.k} <DemoChip label="demo" />
                    </span>
                    <span
                      className="v"
                      style={{
                        color: s.tone
                          ? `var(--${s.tone === 'warn' ? 'warn' : s.tone === 'neg' ? 'crit' : 'live'})`
                          : undefined,
                      }}
                    >
                      {s.v}
                    </span>
                  </div>
                ))
            : null}
        </div>
      </div>

      {DEMO_ENABLED && !measured && !isLiveRecap ? (
        <div className="demo-foot">
          No transcript was captured for this call, so the measured rows read “—”. The recap above
          is placeholder content for layout review.
        </div>
      ) : null}
    </div>
  );
};

export default SummaryPane;
