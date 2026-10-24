import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { fmtN } from './format';
import { axisTicks } from './scale';
import { Legend } from './ui';

/* Charts for Analytics, drawn as plain SVG to the approved prototype's
   measurements: four even gridlines on a rounded scale, an axis line under
   the bars, bars at most 34px wide with a rounded top and a 2px gap between
   stacked parts, a straight line with its last point marked, a dashed goal
   line, and one tooltip that follows the pointer.

   Series colours are the three validated categorical slots (blue, orange,
   aqua), defined once in analytics.css for light and dark; a fourth series
   never appears on one chart. Status colours (good, warning, critical) are
   kept for state and never used as a series colour. */

export const SERIES = ['var(--ab-s1)', 'var(--ab-s2)', 'var(--ab-s3)'] as const;

export interface SeriesKey {
  key: string;
  label: string;
}

/* Plot margins: room for the y labels on the left and the x labels below. */
const L = 40;
const R = 8;
const T = 10;
const B = 26;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Set by a box that sizes its charts itself (a dashboard tile a person can
 * resize): the chart then fills the height left under its legend instead of
 * its own fixed height, and may be narrower than a report page allows.
 */
export const ChartFit = createContext(false);

/** Size of the box the chart sits in, kept current as the page or its tile resizes. */
const useBox = (ref: RefObject<HTMLDivElement | null>, fit: boolean) => {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () =>
      setBox((prev) => {
        const w = Math.max(fit ? 160 : 240, Math.floor(el.clientWidth));
        const h = fit ? Math.floor(el.clientHeight) : 0;
        return prev.w === w && prev.h === h ? prev : { w, h };
      });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, fit]);
  return box;
};

/** The chart's width, and its height: its own, or the room its tile leaves when it fits a tile. */
const useChartSize = (ref: RefObject<HTMLDivElement | null>, height: number) => {
  const fit = useContext(ChartFit);
  const box = useBox(ref, fit);
  const h = fit && box.h > 0 ? Math.max(100, box.h) : height;
  return { W: box.w, h, fit, hostStyle: fit ? undefined : { height } };
};

/** One hover tooltip per chart, placed beside the pointer inside the chart box. */
const useTip = (host: RefObject<HTMLDivElement | null>) => {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const on = (text: string) => ({
    onMouseMove: (e: React.MouseEvent) => {
      const box = host.current?.getBoundingClientRect();
      if (box) setTip({ x: e.clientX - box.left, y: e.clientY - box.top, text });
    },
    onMouseLeave: () => setTip(null),
  });
  const width = host.current?.clientWidth || 0;
  const node = tip ? (
    <div
      className="ab-tip"
      role="tooltip"
      style={{ left: tip.x + 214 > width ? Math.max(0, tip.x - 214) : tip.x + 14, top: Math.max(0, tip.y - 12) }}
    >
      {tip.text}
    </div>
  ) : null;
  return { on, node };
};

/** Gridlines with their values down the left. */
const Grid = ({ W, h, ticks, yFmt }: { W: number; h: number; ticks: number[]; yFmt: (v: number) => string }) => {
  const ih = h - T - B;
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  return (
    <>
      {ticks.map((v) => {
        const y = T + ih - (ih * (v - lo)) / (hi - lo || 1);
        return (
          <g key={v}>
            <line className="ab-grid" x1={L} x2={W - R} y1={y} y2={y} />
            <text x={L - 6} y={y + 4} textAnchor="end">
              {yFmt(v)}
            </text>
          </g>
        );
      })}
    </>
  );
};

/** Show every nth x label so labels never collide (about one per 54px). */
const labelStep = (n: number, iw: number) => Math.ceil(n / Math.max(2, Math.floor(iw / 54)));

/** A bar whose top corners are rounded by r. */
const topRounded = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x},${y + h} V${y + r} q0,-${r} ${r},-${r} H${x + w - r} q${r},0 ${r},${r} V${y + h} Z`;

export const StackBars = ({
  data,
  xKey = 'label',
  keys,
  height = 220,
  format = fmtN,
  grouped,
  whole = true,
}: {
  data: Record<string, any>[];
  xKey?: string;
  keys: SeriesKey[];
  height?: number;
  format?: (v: number) => string;
  grouped?: boolean;
  /** The values are counts: the axis steps by whole numbers. Pass false for money or hours. */
  whole?: boolean;
}) => {
  const host = useRef<HTMLDivElement>(null);
  const { W, h, fit, hostStyle } = useChartSize(host, height);
  const { on, node } = useTip(host);
  const iw = W - L - R;
  const ih = h - T - B;
  const n = Math.max(1, data.length);
  const bw = iw / n;
  const peak = grouped
    ? Math.max(1, ...data.flatMap((r) => keys.map((k) => num(r[k.key]))))
    : Math.max(1, ...data.map((r) => keys.reduce((s, k) => s + num(r[k.key]), 0)));
  const ticks = axisTicks(peak, { whole, format });
  const max = ticks[ticks.length - 1];
  const step = labelStep(n, iw);
  const base = T + ih;

  const bars = (r: Record<string, any>, i: number) => {
    const out: ReactNode[] = [];
    if (grouped) {
      const gw = Math.min(40, bw * 0.7);
      const bwi = Math.max(1, (gw - 2 * (keys.length - 1)) / keys.length);
      const x0 = L + bw * i + (bw - gw) / 2;
      keys.forEach((k, ki) => {
        const hh = (ih * num(r[k.key])) / max;
        if (hh <= 0) return;
        const x = x0 + ki * (bwi + 2);
        out.push(
          hh > 4 ? (
            <path key={k.key} d={topRounded(x, base - hh, bwi, hh, 3)} fill={SERIES[ki]} />
          ) : (
            <rect key={k.key} x={x} y={base - hh} width={bwi} height={hh} fill={SERIES[ki]} />
          ),
        );
      });
      return out;
    }
    const barW = Math.max(4, Math.min(34, bw * 0.62));
    const x = L + bw * i + (bw - barW) / 2;
    let y = base;
    const segs = keys
      .map((k, ki) => ({ ki, hh: (ih * num(r[k.key])) / max }))
      .filter((s) => s.hh > 0)
      .map((s) => {
        y -= s.hh;
        return { ...s, y };
      });
    segs.forEach((s, si) => {
      const hh = Math.max(0, s.hh - (si > 0 ? 2 : 0));
      out.push(
        si === segs.length - 1 && hh > 4 ? (
          <path key={s.ki} d={topRounded(x, s.y, barW, hh, 4)} fill={SERIES[s.ki]} />
        ) : (
          <rect key={s.ki} x={x} y={s.y} width={barW} height={hh} fill={SERIES[s.ki]} />
        ),
      );
    });
    return out;
  };

  return (
    <div className="ab-chart">
      <Legend items={keys.map((k, i) => ({ label: k.label, color: SERIES[i] }))} />
      <div className={`ab-chart-host${fit ? ' fit' : ''}`} ref={host} style={hostStyle}>
        {W ? (
          <svg className="ab-svg" width={W} height={h} viewBox={`0 0 ${W} ${h}`} role="img" aria-label={grouped ? 'Grouped bar chart' : 'Stacked bar chart'}>
            <Grid W={W} h={h} ticks={ticks} yFmt={format} />
            <line className="ab-axis" x1={L} x2={W - R} y1={base} y2={base} />
            {data.map((r, i) => (
              <g key={i}>
                {bars(r, i)}
                <rect
                  className="ab-hit"
                  x={L + bw * i}
                  y={T}
                  width={bw}
                  height={ih}
                  {...on(`${r[xKey] ?? ''}\n${keys.map((k) => `${k.label}: ${format(num(r[k.key]))}`).join('\n')}`)}
                />
                {i % step === 0 ? (
                  <text x={L + bw * i + bw / 2} y={h - 8} textAnchor="middle">
                    {String(r[xKey] ?? '')}
                  </text>
                ) : null}
              </g>
            ))}
          </svg>
        ) : null}
        {node}
      </div>
    </div>
  );
};

export const LineGoal = ({
  data,
  xKey = 'label',
  yKey,
  label,
  goal,
  min = 0,
  max: top = 100,
  height = 200,
  format = (v: number) => `${Math.round(v)}%`,
  more = [],
  whole = true,
}: {
  data: Record<string, any>[];
  xKey?: string;
  yKey: string;
  label: string;
  goal?: number | null;
  min?: number;
  max?: number;
  height?: number;
  format?: (v: number) => string;
  /** Further lines on the same scale, in the next series colours (at most two). */
  more?: SeriesKey[];
  /** The axis labels are whole numbers (counts, whole percentages). */
  whole?: boolean;
}) => {
  const host = useRef<HTMLDivElement>(null);
  const { W, h, fit, hostStyle } = useChartSize(host, height);
  const { on, node } = useTip(host);
  const iw = W - L - R;
  const ih = h - T - B;
  const n = data.length;
  const X = (i: number) => L + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));
  const Y = (v: number) => T + ih - (ih * (v - min)) / (max - min || 1);
  /* Quarters when they are round (0, 25, 50, 75, 100%), otherwise round steps up from min. */
  const quarters = [0, 1, 2, 3, 4].map((i) => min + ((top - min) * i) / 4);
  const yLabel = (v: number) => format(whole ? Math.round(v) : v);
  const quarterLabels = quarters.map(yLabel);
  const ticks =
    (!whole || quarters.every((v) => Number.isInteger(v))) && new Set(quarterLabels).size === quarterLabels.length
      ? quarters
      : axisTicks(top, { lo: min, whole, format: yLabel });
  const max = ticks[ticks.length - 1];
  const has = (v: unknown) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const pts = data
    .map((r, i) => (has(r[yKey]) ? ([X(i), Y(Math.max(min, Math.min(max, Number(r[yKey]))))] as const) : null))
    .filter((p): p is readonly [number, number] => !!p);
  const last = pts[pts.length - 1];
  const extra = more.slice(0, 2).map((k, i) => ({
    ...k,
    color: SERIES[i + 1],
    pts: data
      .map((r, j) => (has(r[k.key]) ? ([X(j), Y(Math.max(min, Math.min(max, Number(r[k.key]))))] as const) : null))
      .filter((p): p is readonly [number, number] => !!p),
  }));
  const stepW = n > 1 ? iw / (n - 1) : iw;
  const step = labelStep(Math.max(1, n), iw);

  return (
    <div className="ab-chart">
      <Legend
        items={[
          { label, color: SERIES[0] },
          ...extra.map((k) => ({ label: k.label, color: k.color })),
          ...(goal != null ? [{ label: 'Goal', color: '', dashed: true }] : []),
        ]}
      />
      <div className={`ab-chart-host${fit ? ' fit' : ''}`} ref={host} style={hostStyle}>
        {W ? (
          <svg className="ab-svg" width={W} height={h} viewBox={`0 0 ${W} ${h}`} role="img" aria-label="Line chart">
            <Grid W={W} h={h} ticks={ticks} yFmt={yLabel} />
            {goal != null ? <line className="ab-goal" x1={L} x2={W - R} y1={Y(goal)} y2={Y(goal)} /> : null}
            {pts.length > 1 ? (
              <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinejoin="round" />
            ) : null}
            {last ? <circle className="ab-lastpt" cx={last[0]} cy={last[1]} r={4} fill={SERIES[0]} strokeWidth={2} /> : null}
            {extra.map((k) =>
              k.pts.length > 1 ? (
                <polyline key={k.key} points={k.pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={k.color} strokeWidth={2} strokeLinejoin="round" />
              ) : null,
            )}
            {data.map((r, i) => (
              <g key={i}>
                <rect
                  className="ab-hit"
                  x={X(i) - stepW / 2}
                  y={T}
                  width={stepW}
                  height={ih}
                  {...on(
                    `${r[xKey] ?? ''}\n${label}: ${has(r[yKey]) ? format(Number(r[yKey])) : 'No calls'}${extra
                      .map((k) => `\n${k.label}: ${has(r[k.key]) ? format(Number(r[k.key])) : 'None'}`)
                      .join('')}${
                      goal != null ? `\nGoal: ${format(goal)}` : ''
                    }`,
                  )}
                />
                {i % step === 0 ? (
                  <text x={X(i)} y={h - 8} textAnchor="middle">
                    {String(r[xKey] ?? '')}
                  </text>
                ) : null}
              </g>
            ))}
          </svg>
        ) : null}
        {node}
      </div>
    </div>
  );
};

/** A ring split by share, starting at the top, with the total in the middle. */
export const Donut = ({
  parts,
  centre,
  sub,
  size = 150,
}: {
  parts: { label: string; value: number; color: string }[];
  centre?: ReactNode;
  sub?: string;
  size?: number;
}) => {
  const host = useRef<HTMLDivElement>(null);
  const { on, node } = useTip(host);
  const total = parts.reduce((s, p) => s + num(p.value), 0) || 1;
  const mid = size / 2;
  const r = mid - 12;
  const c = 2 * Math.PI * r;
  let off = 0;
  return (
    <div className="ab-donut" ref={host} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Donut chart">
        <circle className="ab-donut-track" cx={mid} cy={mid} r={r} fill="none" strokeWidth={18} />
        {parts.map((p) => {
          const len = (c * num(p.value)) / total;
          const seg = (
            <circle
              key={p.label}
              cx={mid}
              cy={mid}
              r={r}
              fill="none"
              stroke={p.color}
              strokeWidth={18}
              strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
              strokeDashoffset={-off}
              transform={`rotate(-90 ${mid} ${mid})`}
              {...on(`${p.label}: ${fmtN(p.value)} (${((num(p.value) / total) * 100).toFixed(0)}%)`)}
            />
          );
          off += len;
          return seg;
        })}
      </svg>
      <div className="ab-donut-c">
        <b>{centre}</b>
        {sub ? <span>{sub}</span> : null}
      </div>
      {node}
    </div>
  );
};

/** Horizontal bars with a value on the right; good for top-N lists. */
export const HBars = ({
  items,
  format = fmtN,
  color = 'var(--ab-s1)',
}: {
  items: { label: string; value: number; tip?: string }[];
  format?: (v: number) => string;
  color?: string;
}) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="ab-hbars">
      {items.map((i) => (
        <div className="ab-hbar" key={i.label} title={i.tip || `${i.label}: ${format(i.value)}`}>
          <span>{i.label}</span>
          <span className="ab-hbar-tr">
            <span style={{ width: `${(i.value / max) * 100}%`, background: color }} />
          </span>
          <b>{format(i.value)}</b>
        </div>
      ))}
    </div>
  );
};

const heatTone = (share: number) => `color-mix(in oklab, var(--ab-s1) ${share}%, var(--surface-2))`;

/** Day × hour heat map: darker = more. Sequential, one hue, with its key below. */
export const Heatmap = ({ rows, cols, values }: { rows: string[]; cols: string[]; values: number[][] }) => {
  const max = Math.max(1, ...values.flat());
  return (
    <div className="ab-tw">
      <div className="ab-heat" style={{ gridTemplateColumns: `76px repeat(${cols.length}, minmax(26px, 1fr))` }}>
        <span />
        {cols.map((c) => (
          <span key={c} className="ab-heat-cl">
            {c}
          </span>
        ))}
        {rows.map((r, ri) => (
          <div key={r} style={{ display: 'contents' }}>
            <span className="ab-heat-rl">{r}</span>
            {cols.map((c, ci) => {
              const v = values[ri]?.[ci] || 0;
              return (
                <span
                  key={c}
                  className="ab-heat-c"
                  title={`${r} ${c}:00\n${v} calls`}
                  style={{ background: heatTone(v ? Math.round(12 + (v / max) * 88) : 0) }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="ab-legend ab-heat-key">
        <span>Fewer</span>
        {[12, 35, 60, 85, 100].map((p) => (
          <span key={p} className="ab-heat-sw" style={{ background: heatTone(p) }} />
        ))}
        <span>More calls</span>
      </div>
    </div>
  );
};
