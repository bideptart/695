import { useState } from 'react';

/**
 * Small trend line for a KPI card. Every point is a real bucket of calls
 * (an hour today, a day for 7 / 30 days). Hover or focus reads a point out.
 * No chart library: a stretched SVG with non-scaling strokes and HTML dots
 * so they stay round.
 */

const W = 240;
const H = 56;
const TOP = 6;
const BASE = 52;

type Props = {
  values: number[];
  labels: string[];
  format: (n: number) => string;
  tone: 'blue' | 'green' | 'violet' | 'amber';
  note?: string;
};

const pathOf = (pts: { x: number; y: number }[]) => {
  if (!pts.length) return '';
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = (b.x - a.x) / 3;
    /* Flat tangents at every sample: smooth, and it can never overshoot a
       real value or dip under zero. */
    d += ` C${(a.x + dx).toFixed(1)},${a.y.toFixed(1)} ${(b.x - dx).toFixed(1)},${b.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
  }
  return d;
};

const Spark = ({ values, labels, format, tone, note }: Props) => {
  const [hover, setHover] = useState<number | null>(null);
  const series = values.length === 1 ? [values[0], values[0]] : values;
  const n = series.length;
  const max = Math.max(1, ...series);
  const xOf = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const yOf = (v: number) => BASE - (Math.max(0, v) / max) * (BASE - TOP);
  const pts = series.map((v, i) => ({ x: xOf(i), y: yOf(v) }));
  const line = pathOf(pts);
  const area = pts.length ? `${line} L${W},${BASE} L0,${BASE} Z` : '';
  const signature = `${n}-${series.join(',')}`;
  const allZero = series.every((v) => !v);

  const pick = (clientX: number, rect: DOMRect) => {
    if (!values.length) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setHover(Math.round(ratio * (values.length - 1)));
  };

  const hi = hover !== null ? hover : null;
  const hiValue = hi !== null ? values[hi] : null;
  const hiPct = hi !== null ? (values.length <= 1 ? 100 : (hi / (values.length - 1)) * 100) : 0;
  const lastPct = 100;

  return (
    <div
      /* Nothing to plot yet: the line goes dotted and the end point hollow,
         so a flat run of zeros reads as "no calls" rather than as a measured
         trend that happens to be flat. */
      className={`ops-spark tone-${tone}${allZero ? ' is-flat' : ''}`}
      onMouseMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setHover(null)}
      role="img"
      aria-label={`Trend: ${values.map((v, i) => `${labels[i]} ${format(v)}`).join(', ')}`}
    >
      <svg key={signature} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`opsSpark-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="0" x2={W} y1={BASE} y2={BASE} className="base" vectorEffect="non-scaling-stroke" />
        {area && !allZero ? <path d={area} fill={`url(#opsSpark-${tone})`} /> : null}
        {line ? <path d={line} className="ln" vectorEffect="non-scaling-stroke" /> : null}
        {hi !== null ? (
          <line
            x1={(hiPct / 100) * W}
            x2={(hiPct / 100) * W}
            y1={0}
            y2={BASE}
            className="guide"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      {hi === null && pts.length ? (
        <span className="dot is-last" style={{ left: `${lastPct}%`, top: pts[pts.length - 1].y }} />
      ) : null}
      {hi !== null && hiValue !== null ? (
        <>
          <span className="dot" style={{ left: `${hiPct}%`, top: yOf(hiValue) }} />
          <span
            className="tip"
            style={{
              left: `${hiPct}%`,
              transform: hiPct < 20 ? 'translate(0,-100%)' : hiPct > 80 ? 'translate(-100%,-100%)' : 'translate(-50%,-100%)',
            }}
          >
            <b>{format(hiValue)}</b>
            <span>{labels[hi]}</span>
            {note ? <em>{note}</em> : null}
          </span>
        </>
      ) : null}
    </div>
  );
};

export default Spark;
