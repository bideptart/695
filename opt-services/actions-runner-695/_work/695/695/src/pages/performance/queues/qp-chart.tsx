import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { focusManager } from '@tanstack/react-query';
import type { Granularity, Sample } from './qp-utils';
import { clampZoom, spanText } from './qp-utils';

/**
 * "Service level & volume" (sheet 2). Plain SVG: offered and answered on a
 * shared count scale, service level dashed on a fixed 0-100 scale. Line, bar
 * and area modes; hover crosshair with a dot per series and a dark tooltip;
 * wheel zoom 8-96 samples. While the pointer is on the plot the samples on
 * screen hold still and background polling pauses, so the reading you are
 * looking at does not move under you.
 */

export type ChartMode = 'line' | 'bar' | 'area';

const W = 600;
const H = 212;
const TOP = 16;
const BASE = 204;
const GRID = [16, 65, 114, 163];

const niceMax = (v: number) => {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
};

type Pt = { x: number; y: number };

/* Cubic Bezier, tension 0.2, control points clamped to each segment's own
   min/max y so a curve never overshoots a sample or dips below the baseline. */
const curve = (pts: Pt[]) => {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  const t = 0.2;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const lo = Math.min(p1.y, p2.y);
    const hi = Math.max(p1.y, p2.y);
    const c1x = p1.x + (p2.x - p0.x) * t;
    const c1y = Math.min(hi, Math.max(lo, p1.y + (p2.y - p0.y) * t));
    const c2x = p2.x - (p3.x - p1.x) * t;
    const c2y = Math.min(hi, Math.max(lo, p2.y - (p3.y - p1.y) * t));
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
};

/* A dashed line broken wherever a sample has no service level. */
const segmentedCurve = (pts: (Pt | null)[]) => {
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  pts.forEach((p) => {
    if (p) run.push(p);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) runs.push(run);
  return runs.map((r) => curve(r)).join(' ');
};

type Props = {
  samples: Sample[];
  granularity: Granularity;
  isLive: boolean;
  goalText: string;
  mode: ChartMode;
  onMode: (mode: ChartMode) => void;
  /** One explainer inside the plot instead of an empty chart. */
  empty?: { title: string; text: string; action?: ReactNode } | null;
  sampledNote?: string;
};

const ModeIcon = ({ mode }: { mode: ChartMode }) =>
  mode === 'line' ? (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path d="M2 11.5 6 7.5l3 2.5 5-5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : mode === 'bar' ? (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path d="M3 13V8M6.3 13V4.5M9.7 13V6.5M13 13V9.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path d="M2 13.5V10l4-3.5 3 2.5 5-5v9.5Z" fill="currentColor" opacity="0.28" />
      <path d="M2 10l4-3.5 3 2.5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );

const QueueChart = ({ samples, granularity, isLive, goalText, mode, onMode, empty, sampledNote }: Props) => {
  const plotRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(ZOOM_START);
  const [hover, setHover] = useState<number | null>(null);
  const [frozen, setFrozen] = useState<Sample[] | null>(null);
  const shown = frozen || samples;
  const available = shown.length;
  const windowSize = clampZoom(zoom, available);

  const view = useMemo(() => shown.slice(-windowSize), [shown, windowSize]);
  const n = view.length;
  const slot = W / Math.max(n, 1);
  const xOf = (i: number) => (i + 0.5) * slot;
  const yMax = niceMax(Math.max(0, ...view.map((s) => s.offered)));
  const yOf = (v: number) => BASE - (Math.max(0, v) / yMax) * (BASE - TOP);
  const ySl = (v: number) => BASE - (Math.min(100, Math.max(0, v)) / 100) * (BASE - TOP);

  const offeredPts = view.map((s, i) => ({ x: xOf(i), y: yOf(s.offered) }));
  const answeredPts = view.map((s, i) => ({ x: xOf(i), y: yOf(Math.min(s.answered, s.offered)) }));
  const servicePts = view.map((s, i) => (s.service === null ? null : { x: xOf(i), y: ySl(s.service) }));
  const offeredPath = curve(offeredPts);
  const answeredPath = curve(answeredPts);
  const servicePath = segmentedCurve(servicePts);
  const areaPath = offeredPts.length
    ? `${offeredPath} L${offeredPts[offeredPts.length - 1].x.toFixed(1)},${BASE} L${offeredPts[0].x.toFixed(1)},${BASE} Z`
    : '';

  /* Hovering pauses every polling query in the app (TanStack only runs an
     interval refetch while the window counts as focused) and resumes it on
     leave. Live socket updates keep flowing; the chart itself is frozen. */
  const pause = () => focusManager.setFocused(false);
  const resume = () => focusManager.setFocused(undefined);
  useEffect(() => () => focusManager.setFocused(undefined), []);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return undefined;
    const onWheel = (event: WheelEvent) => {
      if (empty) return;
      event.preventDefault();
      setZoom((z) => clampZoom(z * (event.deltaY > 0 ? 1.25 : 0.8), available));
      setHover(null);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [available, empty]);

  const onMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!n || empty) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    const index = Math.min(n - 1, Math.max(0, Math.floor(x / slot)));
    if (!frozen) {
      setFrozen(samples);
      pause();
    }
    setHover(index);
  };
  const onLeave = () => {
    setHover(null);
    setFrozen(null);
    resume();
  };

  const hovered = hover !== null ? view[hover] : null;
  const hoverPct = hover !== null ? (xOf(hover) / W) * 100 : 0;
  const last = view[n - 1];
  const xLabels = n
    ? [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1].map((i, k) =>
        k === 3 && isLive ? 'now' : view[i]?.label || '',
      )
    : ['', '', '', ''];
  const stamp = (i: number) => (isLive && i === n - 1 ? `${view[i]?.label} · now` : view[i]?.label || '');

  return (
    <>
      <div className="qp-chart-head">
        <div className="qp-chart-title">
          <h2>Service level &amp; volume</h2>
          <div className="qp-chart-sub">
            <span>
              Goal {goalText} · hover for detail, scroll to zoom
              {sampledNote ? ` · ${sampledNote}` : ''}
            </span>
            <span className="qp-zoom" aria-label="Zoom">
              <button
                type="button"
                aria-label="Show fewer samples"
                aria-disabled={Boolean(empty) || windowSize <= Math.min(8, available)}
                onClick={() => {
                  if (empty || windowSize <= Math.min(8, available)) return;
                  setZoom(clampZoom(windowSize * 0.7, available));
                  setHover(null);
                }}
              >
                −
              </button>
              <span className="qp-mono" title={`${windowSize} samples of ${granularity.label}`}>
                {spanText(windowSize, granularity)}
              </span>
              <button
                type="button"
                aria-label="Show more samples"
                aria-disabled={Boolean(empty) || windowSize >= Math.min(96, available)}
                onClick={() => {
                  if (empty || windowSize >= Math.min(96, available)) return;
                  setZoom(clampZoom(windowSize * 1.4, available));
                  setHover(null);
                }}
              >
                +
              </button>
            </span>
          </div>
        </div>
      </div>

      <div className="qp-chart-tools">
        <div className="qp-modes" role="radiogroup" aria-label="Chart type">
          {(['line', 'bar', 'area'] as ChartMode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              aria-label={`${m[0].toUpperCase()}${m.slice(1)} chart`}
              title={`${m[0].toUpperCase()}${m.slice(1)} chart`}
              className={mode === m ? 'is-on' : ''}
              onClick={() => onMode(m)}
            >
              <ModeIcon mode={m} />
            </button>
          ))}
        </div>
        <div className="qp-legend">
          <span>
            <i className="offered" /> Offered
          </span>
          <span>
            <i className="answered" /> Answered
          </span>
          <span>
            <i className="service" /> Service level
          </span>
        </div>
      </div>

      <div className={`qp-plot-wrap mode-${mode}`}>
        <div className={`qp-sweep${isLive && hover === null && !empty ? ' is-live' : ''}`} aria-hidden="true">
          <i />
        </div>
        <div
          ref={plotRef}
          className="qp-plot"
          onMouseMove={onMove}
          onMouseLeave={onLeave}
          role="img"
          aria-label={
            last
              ? `Latest ${last.label}: ${last.offered} offered, ${last.answered} answered, service level ${
                  last.service === null ? 'not measured' : `${Math.round(last.service)}%`
                }`
              : 'No samples'
          }
        >
          {!empty ? (
            <>
              <span className="qp-ylabel" style={{ top: TOP - 6 }}>
                {yMax}
              </span>
              <span className="qp-ylabel" style={{ top: 114 - 6 }}>
                {yMax / 2}
              </span>
            </>
          ) : null}
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" height={H} aria-hidden="true">
            <defs>
              <linearGradient id="qpArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2b59f5" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#2b59f5" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="qpBarOffered" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4f77ff" />
                <stop offset="100%" stopColor="#2b59f5" />
              </linearGradient>
              <linearGradient id="qpBarAnswered" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2fc77f" />
                <stop offset="100%" stopColor="#17b26a" />
              </linearGradient>
            </defs>
            {GRID.map((y) => (
              <line key={y} x1="0" x2={W} y1={y} y2={y} className="grid" vectorEffect="non-scaling-stroke" />
            ))}
            <line x1="0" x2={W} y1={BASE} y2={BASE} className="base" vectorEffect="non-scaling-stroke" />
            {!empty ? (
              <>
                {mode === 'area' && areaPath ? <path d={areaPath} fill="url(#qpArea)" /> : null}
                {mode === 'bar'
                  ? view.map((s, i) => {
                      const barW = slot * 0.34;
                      const cx = xOf(i);
                      return (
                        <g key={s.t}>
                          <rect
                            x={cx - barW - 0.75}
                            y={yOf(s.offered)}
                            width={barW}
                            height={Math.max(0, BASE - yOf(s.offered))}
                            fill="url(#qpBarOffered)"
                            rx="1.5"
                          />
                          <rect
                            x={cx + 0.75}
                            y={yOf(Math.min(s.answered, s.offered))}
                            width={barW}
                            height={Math.max(0, BASE - yOf(Math.min(s.answered, s.offered)))}
                            fill="url(#qpBarAnswered)"
                            rx="1.5"
                          />
                        </g>
                      );
                    })
                  : null}
                <path d={offeredPath} className="ln offered" vectorEffect="non-scaling-stroke" />
                <path d={answeredPath} className="ln answered" vectorEffect="non-scaling-stroke" />
                {servicePath ? <path d={servicePath} className="ln service" vectorEffect="non-scaling-stroke" /> : null}
                {hovered ? (
                  <line
                    x1={xOf(hover as number)}
                    x2={xOf(hover as number)}
                    y1={0}
                    y2={BASE}
                    className="cross"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null}
              </>
            ) : null}
          </svg>

          {empty ? (
            <div className="qp-plot-empty">
              <p className="t">{empty.title}</p>
              <p className="d">{empty.text}</p>
              {empty.action}
            </div>
          ) : null}

          {!empty && hovered ? (
            <>
              <span className="qp-hdot offered" style={{ left: `${hoverPct}%`, top: yOf(hovered.offered) }} />
              <span
                className="qp-hdot answered"
                style={{ left: `${hoverPct}%`, top: yOf(Math.min(hovered.answered, hovered.offered)) }}
              />
              {hovered.service !== null ? (
                <span className="qp-hdot service" style={{ left: `${hoverPct}%`, top: ySl(hovered.service) }} />
              ) : null}
              <div
                className="qp-tip"
                style={{
                  left: `${hoverPct}%`,
                  transform:
                    hoverPct < 20 ? 'translate(8px,0)' : hoverPct > 80 ? 'translate(calc(-100% - 8px),0)' : 'translate(-50%,0)',
                }}
              >
                <div className="qp-tip-head">
                  <span>{stamp(hover as number)}</span>
                  <span>{n} pts in view</span>
                </div>
                <div className="qp-tip-row">
                  <i className="offered" />
                  Offered
                  <b>{hovered.offered}</b>
                </div>
                <div className="qp-tip-row">
                  <i className="answered" />
                  Answered
                  <b>{Math.min(hovered.answered, hovered.offered)}</b>
                </div>
                <div className="qp-tip-row">
                  <i className="service" />
                  Service level
                  <b>{hovered.service === null ? (hovered.offered ? 'Not measured' : 'No calls') : `${Math.round(hovered.service)}%`}</b>
                </div>
              </div>
            </>
          ) : null}
        </div>
        <div className="qp-xlabels">
          {xLabels.map((label, i) => (
            <span key={`${label}-${i}`}>{label}</span>
          ))}
        </div>
      </div>
    </>
  );
};

const ZOOM_START = 96;

export default QueueChart;
