import { useMemo } from 'react';
import { Ic } from './icons';
import { buildSayNext, scoreSentiment, type ConsoleTurn } from './copilot-adapter';

/**
 * Customer sentiment + Live summary — the two reading surfaces the owner's
 * "MCM Phone Workspace22" prototype keeps on the call itself, so the agent
 * never has to leave the stage to know how it is going.
 *
 * Real sources only: the sentiment score and trend are derived from the live
 * transcript (same scorer as the panel's meters), and the summary bullets are
 * the ASR service's own summary turns. When neither has anything yet the card
 * says so instead of inventing content.
 */

const sentimentBand = (v: number): { label: string; cls: string } =>
  v <= -50
    ? { label: 'Very negative', cls: 's-2' }
    : v <= -15
      ? { label: 'Negative', cls: 's-1' }
      : v < 15
        ? { label: 'Neutral', cls: 's0' }
        : v < 50
          ? { label: 'Positive', cls: 's1' }
          : { label: 'Very positive', cls: 's2' };

/** Sentiment after each customer turn, capped so the spark stays cheap.
    Shared with the Summary pane's "how the call felt" chart. */
export const sentimentSeries = (spoken: ConsoleTurn[]): number[] => {
  const points: number[] = [];
  const customerIdx = spoken
    .map((t, i) => (t.speaker === 'customer' ? i : -1))
    .filter((i) => i >= 0);
  const sampled = customerIdx.length > 24 ? customerIdx.slice(customerIdx.length - 24) : customerIdx;
  sampled.forEach((idx) => {
    points.push(scoreSentiment(spoken.slice(0, idx + 1)));
  });
  return points;
};

const Spark = ({ points }: { points: number[] }) => {
  if (points.length < 2) return null;
  const w = 92;
  const h = 22;
  const step = w / (points.length - 1);
  const y = (v: number) => h / 2 - (v / 100) * (h / 2 - 2);
  const path = points.map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <svg className="iax-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} className="iax-spark-base" />
      <path d={path} className={last < -15 ? 'neg' : last > 15 ? 'pos' : 'neu'} />
      <circle cx={w - 1.5} cy={y(last)} r="2.2" className={last < -15 ? 'neg' : last > 15 ? 'pos' : 'neu'} />
    </svg>
  );
};

const LiveSummaryCard = ({
  spoken,
  allTurns,
  sentiment,
  checklist,
}: {
  spoken: ConsoleTurn[];
  allTurns: ConsoleTurn[];
  sentiment: number;
  checklist: boolean[];
}) => {
  const band = sentimentBand(sentiment);
  const series = useMemo(() => sentimentSeries(spoken), [spoken]);
  const prev = series.length > 1 ? series[series.length - 2] : sentiment;
  const arrow = sentiment > prev ? '↑' : sentiment < prev ? '↓' : '→';

  const summaries = useMemo(() => allTurns.filter((t) => t.isSummary), [allTurns]);
  const bullets = useMemo(() => {
    const latest = summaries[summaries.length - 1]?.text || '';
    return latest
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
  }, [summaries]);

  const sayNext = useMemo(() => buildSayNext(spoken, checklist), [spoken, checklist]);

  return (
    <section className="card card-pad iax-card" aria-label="Customer sentiment and live summary">
      <div className="iax-sentrow">
        <span className="iax-k">Customer sentiment</span>
        {spoken.some((t) => t.speaker === 'customer') ? (
          <>
            <span className={`iax-sentchip ${band.cls}`}>
              {band.label} {arrow}
            </span>
            <Spark points={series} />
          </>
        ) : (
          <span className="iax-k">reads from the live transcript</span>
        )}
      </div>

      <div className="iax-head" style={{ marginTop: 10 }}>
        <span className="sect-title">
          <Ic n="spark" size={13} fill /> Live summary
        </span>
        <span className="tag ai">AI</span>
        <span className="src" style={{ marginLeft: 'auto' }}>
          updates as you talk
        </span>
      </div>

      {bullets.length ? (
        <ul className="iax-sum">
          {bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      ) : (
        <p className="iax-hint">
          {spoken.length
            ? 'The summary appears as the call goes on.'
            : 'The live summary starts once transcription is streaming.'}
        </p>
      )}

      {sayNext ? (
        <div className="iax-next">
          <span className="iax-next-pill">Next step</span>
          <span>{sayNext.text}</span>
          <span className="src" title={sayNext.src}>
            {sayNext.src}
          </span>
        </div>
      ) : null}

      <p className="iax-foot">
        At the end of the call, the wrap-up screen builds the full summary and saves it with the
        call.
      </p>
    </section>
  );
};

export default LiveSummaryCard;
