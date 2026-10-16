import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fmtN } from './format';
import { Legend } from './ui';

/* Charts for Analytics. Series colours are the three validated categorical
   slots (blue, orange, aqua), defined once in analytics.css for light and
   dark; a fourth series never appears on one chart. Status colours (good,
   warning, critical) are kept for state and never used as a series colour. */

export const SERIES = ['var(--ab-s1)', 'var(--ab-s2)', 'var(--ab-s3)'] as const;

export interface SeriesKey {
  key: string;
  label: string;
}

const axis = { stroke: 'var(--line)', tick: { fill: 'var(--ink-3)', fontSize: 11 } };
const tip = {
  contentStyle: {
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: 8,
    color: 'var(--ink)',
    fontSize: 12,
  },
  cursor: { fill: 'color-mix(in srgb, var(--ink) 5%, transparent)' },
};

export const StackBars = ({
  data,
  xKey = 'label',
  keys,
  height = 220,
  format = fmtN,
  grouped,
}: {
  data: Record<string, any>[];
  xKey?: string;
  keys: SeriesKey[];
  height?: number;
  format?: (v: number) => string;
  grouped?: boolean;
}) => (
  <div className="ab-chart">
    <Legend items={keys.map((k, i) => ({ label: k.label, color: SERIES[i] }))} />
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke="var(--line-2)" />
        <XAxis dataKey={xKey} {...axis} tickLine={false} />
        <YAxis {...axis} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => format(v)} allowDecimals={false} />
        <Tooltip {...tip} formatter={(v: any) => format(Number(v))} />
        {keys.map((k, i) => (
          <Bar
            key={k.key}
            dataKey={k.key}
            name={k.label}
            stackId={grouped ? undefined : 'a'}
            fill={SERIES[i]}
            radius={grouped || i === keys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
            maxBarSize={36}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  </div>
);

export const LineGoal = ({
  data,
  xKey = 'label',
  yKey,
  label,
  goal,
  min = 0,
  max = 100,
  height = 210,
  format = (v: number) => `${Math.round(v)}%`,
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
}) => (
  <div className="ab-chart">
    <Legend
      items={[
        { label, color: SERIES[0] },
        ...(goal != null ? [{ label: 'Goal', color: '', dashed: true }] : []),
      ]}
    />
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line-2)" />
        <XAxis dataKey={xKey} {...axis} tickLine={false} />
        <YAxis {...axis} tickLine={false} axisLine={false} width={44} domain={[min, max]} tickFormatter={(v) => format(v)} />
        <Tooltip {...tip} formatter={(v: any) => (v == null ? 'No calls' : format(Number(v)))} />
        {goal != null ? <ReferenceLine y={goal} stroke="var(--ink-2)" strokeDasharray="5 4" /> : null}
        <Line type="monotone" dataKey={yKey} name={label} stroke={SERIES[0]} strokeWidth={2} dot={false} connectNulls activeDot={{ r: 4 }} />
      </LineChart>
    </ResponsiveContainer>
  </div>
);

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
}) => (
  <div className="ab-donut" style={{ width: size, height: size }}>
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={parts} dataKey="value" nameKey="label" innerRadius="66%" outerRadius="96%" paddingAngle={1} stroke="none" isAnimationActive={false}>
          {parts.map((p) => (
            <Cell key={p.label} fill={p.color} />
          ))}
        </Pie>
        <Tooltip {...tip} />
      </PieChart>
    </ResponsiveContainer>
    <div className="ab-donut-c">
      <b>{centre}</b>
      {sub ? <span>{sub}</span> : null}
    </div>
  </div>
);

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

/** Day × hour heat map: darker = more. Sequential, one hue. */
export const Heatmap = ({
  rows,
  cols,
  values,
}: {
  rows: string[];
  cols: string[];
  values: number[][];
}) => {
  const max = Math.max(1, ...values.flat());
  return (
    <div className="ab-tw">
      <div className="ab-heat" style={{ gridTemplateColumns: `86px repeat(${cols.length}, minmax(24px, 1fr))` }}>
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
                  title={`${r} ${c}: ${v} calls`}
                  style={{ background: `color-mix(in oklab, var(--ab-s1) ${v ? Math.round(12 + (v / max) * 88) : 0}%, var(--surface-2))` }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};
