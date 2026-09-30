import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Live floor chart (sheet 3 "Live floor board — chart", sheet 4 hover/zoom).
 *
 * Plain SVG, no chart library. Two modes:
 *  - live: a reading every 5 s of calls in progress (A) and callers waiting (B),
 *    taken from the live feed the stats row shows. History starts when the
 *    page opens and is never back-filled.
 *  - days: one point per day for the 7 / 30 day range, from the call log rows
 *    (calls per day, missed per day).
 *
 * Curves are cubic Béziers with control points clamped to each segment's own
 * min/max, so a line never overshoots a reading or dips below zero.
 */

export type ChartPoint = { t: number; a: number; b: number; label?: string };

const W = 600;
const H = 200;
const TOP = 16;
const BASE = 192;
const GRID = [16, 62, 108, 154];
const SAMPLE_MS = 5000;
const MIN_ZOOM = 8;
const MAX_ZOOM = 120;
const MAX_HISTORY = 120;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const niceMax = (v: number) => {
  const top = Math.max(4, Math.ceil(v));
  return top % 2 ? top + 1 : top;
};

const secondsText = (secs: number) => {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}m ${r}s` : `${m}m`;
};

/* Monotone-clamped cubic path through points. */
const curve = (pts: { x: number; y: number }[], tension = 0.2) => {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const lo = Math.min(p1.y, p2.y);
    const hi = Math.max(p1.y, p2.y);
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = clamp(p1.y + (p2.y - p0.y) * tension, lo, hi);
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = clamp(p2.y - (p3.y - p1.y) * tension, lo, hi);
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
};

export const useLiveSamples = (a: number, b: number) => {
  const latest = useRef({ a, b });
  latest.current = { a, b };
  const [samples, setSamples] = useState<ChartPoint[]>(() => [{ t: Date.now(), a, b }]);
  useEffect(() => {
    const id = window.setInterval(() => {
      setSamples((current) =>
        [...current, { t: Date.now(), ...latest.current }].slice(-MAX_HISTORY),
      );
    }, SAMPLE_MS);
    return () => window.clearInterval(id);
  }, []);
  return samples;
};

type Props = {
  mode: 'live' | 'days';
  points: ChartPoint[];
  aLabel: string;
  bLabel: string;
  zoom: number;
  onZoom: (next: number) => void;
  /** Series switched off from the legend. */
  hidden?: { a?: boolean; b?: boolean };
  /** false: a fixed window with no wheel zoom. */
  zoomable?: boolean;
};

const FloorChart = ({ mode, points, aLabel, bLabel, zoom, onZoom, hidden = {}, zoomable = true }: Props) => {
  const showA = !hidden.a;
  const showB = !hidden.b;
  const plotRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  /* While hovering the reading holds still: the points on screen are frozen at
     the moment the pointer arrived, and resume when it leaves. */
  const [frozen, setFrozen] = useState<ChartPoint[] | null>(null);
  const shown = frozen || points;

  const view = useMemo(
    () => (mode === 'live' ? shown.slice(-zoom) : shown),
    [mode, shown, zoom],
  );
  const slots = mode === 'live' ? Math.max(zoom, 2) : Math.max(view.length, 2);
  const step = W / (slots - 1);
  const offset = slots - view.length;
  const yMax = niceMax(Math.max(0, ...view.map((p) => Math.max(showA ? p.a : 0, showB ? p.b : 0))));
  const yOf = (v: number) => BASE - (Math.max(0, v) / yMax) * (BASE - TOP);
  const xOf = (i: number) => (offset + i) * step;

  const aPts = view.map((p, i) => ({ x: xOf(i), y: yOf(p.a) }));
  const bOf = (p: ChartPoint) => (showA ? Math.min(p.b, p.a) : p.b);
  const bPts = view.map((p, i) => ({ x: xOf(i), y: yOf(bOf(p)) }));
  const aPath = curve(aPts);
  const bPath = curve(bPts);
  const area = aPts.length
    ? `${aPath} L${aPts[aPts.length - 1].x.toFixed(1)},${BASE} L${aPts[0].x.toFixed(1)},${BASE} Z`
    : '';

  /* Wheel zoom must be non-passive so the page does not scroll. */
  useEffect(() => {
    const el = plotRef.current;
    if (!el || mode !== 'live' || !zoomable) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const next = Math.round(zoom * (event.deltaY > 0 ? 1.25 : 0.8));
      onZoom(clamp(next, MIN_ZOOM, MAX_ZOOM));
      setHover(null);
      setFrozen(null);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mode, zoom, onZoom, zoomable]);

  const onMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!view.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    const index = clamp(Math.round(x / step) - offset, 0, view.length - 1);
    if (!frozen) setFrozen(points);
    setHover(index);
  };
  const onLeave = () => {
    setHover(null);
    setFrozen(null);
  };

  const hovered = hover !== null ? view[hover] : null;
  const hoverX = hover !== null ? xOf(hover) : 0;
  const hoverPct = (hoverX / W) * 100;
  const last = view[view.length - 1];

  const windowSecs = (zoom - 1) * (SAMPLE_MS / 1000);
  const xLabels =
    mode === 'live'
      ? [
          `-${secondsText(windowSecs)}`,
          `-${secondsText(Math.round((windowSecs * 2) / 3 / 5) * 5)}`,
          `-${secondsText(Math.round(windowSecs / 3 / 5) * 5)}`,
          'now',
        ]
      : view.length
        ? [0, Math.floor((view.length - 1) / 3), Math.floor(((view.length - 1) * 2) / 3), view.length - 1].map(
            (i) => view[i]?.label || '',
          )
        : ['', '', '', ''];

  const stamp = (i: number) =>
    mode === 'live'
      ? view.length - 1 - i === 0
        ? 'now'
        : `-${secondsText((view.length - 1 - i) * (SAMPLE_MS / 1000))}`
      : view[i]?.label || '';

  return (
    <div className="ops-chart">
      <div className={`ops-sweep${mode === 'live' && hover === null ? ' is-live' : ''}`} aria-hidden="true">
        <i />
      </div>
      <div
        ref={plotRef}
        className="ops-plot"
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        role="img"
        aria-label={`${aLabel} ${last ? last.a : 0}, ${bLabel} ${last ? last.b : 0}`}
      >
        <span className="ops-ylabel" style={{ top: 10 }}>
          {yMax}
        </span>
        <span className="ops-ylabel" style={{ top: 102 }}>
          {yMax / 2}
        </span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" height={H} aria-hidden="true">
          <defs>
            <linearGradient id="opsArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2b59f5" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#2b59f5" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {GRID.map((y) => (
            <line key={y} x1="0" x2={W} y1={y} y2={y} className="grid" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2={W} y1={BASE} y2={BASE} className="base" vectorEffect="non-scaling-stroke" />
          {area && showA ? <path d={area} fill="url(#opsArea)" /> : null}
          {bPath && showB ? <path d={bPath} className="wait" vectorEffect="non-scaling-stroke" /> : null}
          {aPath && showA ? <path d={aPath} className="line" vectorEffect="non-scaling-stroke" /> : null}
          {hovered ? (
            <line x1={hoverX} x2={hoverX} y1={0} y2={BASE} className="cross" vectorEffect="non-scaling-stroke" />
          ) : null}
        </svg>
        {/* Dots are HTML so they stay round on a stretched SVG. */}
        {last && hover === null ? (
          <>
            {showA ? <span className="ops-now a" style={{ left: '100%', top: yOf(last.a) }} /> : null}
            {showB ? <span className="ops-now b" style={{ left: '100%', top: yOf(bOf(last)) }} /> : null}
          </>
        ) : null}
        {hovered ? (
          <>
            {showA ? <span className="ops-hdot a" style={{ left: `${hoverPct}%`, top: yOf(hovered.a) }} /> : null}
            {showB ? <span className="ops-hdot b" style={{ left: `${hoverPct}%`, top: yOf(bOf(hovered)) }} /> : null}
            <div
              className="ops-tip"
              style={{
                left: `${hoverPct}%`,
                transform:
                  hoverPct < 18 ? 'translate(0,0)' : hoverPct > 82 ? 'translate(-100%,0)' : 'translate(-50%,0)',
              }}
            >
              <div className="ops-tip-head">
                <span>{stamp(hover as number)}</span>
                <span>{view.length} pts in view</span>
              </div>
              {showA ? (
                <div className="ops-tip-row">
                  <i className="a" />
                  {aLabel}
                  <b>{hovered.a}</b>
                </div>
              ) : null}
              {showB ? (
                <div className="ops-tip-row">
                  <i className="b" />
                  {bLabel}
                  <b>{hovered.b}</b>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
      <div className="ops-xlabels">
        {xLabels.map((label, i) => (
          <span key={`${label}-${i}`}>{label}</span>
        ))}
      </div>
    </div>
  );
};

export const ZOOM_DEFAULT = 14;
export const zoomBy = (zoom: number, factor: number) => clamp(Math.round(zoom * factor), MIN_ZOOM, MAX_ZOOM);
export const zoomReadout = (zoom: number) => secondsText((zoom - 1) * (SAMPLE_MS / 1000));
export const ZOOM_LIMITS = { MIN_ZOOM, MAX_ZOOM };

export default FloorChart;
