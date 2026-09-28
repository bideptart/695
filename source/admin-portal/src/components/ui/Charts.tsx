/* The charts themselves.
 *
 * Recharts, under MIT. The previous library was CanvasJS, which is a commercial
 * product: without a purchased licence it is evaluation-only for thirty days, or
 * free for non-commercial use with a credit link that has to stay on the chart.
 * Neither fits a commercial console, so the whole surface moved.
 *
 * The house style, applied once here rather than re-argued per chart:
 *   - a horizontal grid only, in a grey that sits behind the data;
 *   - the axis line itself removed, because the grid already implies it;
 *   - one shared tooltip, dark, with every series and a total;
 *   - area fills as a gradient to nothing, so overlapping series stay readable;
 *   - animation on, and switched off when the reader has asked for less motion.
 */

import type { ReactNode } from "react";
import {
    Area,
    AreaChart,
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Label,
    Legend,
    Line,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { prefersReducedMotion, type MonthRow, type SeriesSpec } from "../../lib/series";

export const tone = (n: number): string => `var(--color-chart-${((n - 1) % 8) + 1})`;

const AXIS = { fontSize: 11, fill: "#7b8794" } as const;
const GRID = "#eef2f7";

const animation = () => {
    const off = prefersReducedMotion();
    return { isAnimationActive: !off, animationDuration: off ? 0 : 750 };
};

interface TooltipProps {
    active?: boolean;
    payload?: any[];
    label?: string;
    formatValue: (n: number) => string;
    showTotal?: boolean;
}

/* One tooltip for every chart. Sorted largest first, because with six series a
   reader is looking for the big one, and carrying a total when the series are
   parts of a whole. */
const HouseTooltip = ({ active, payload, label, formatValue, showTotal }: TooltipProps) => {
    if (!active || !payload?.length) return null;
    const rows = [...payload]
        .filter((row) => row?.value !== undefined && row?.value !== null)
        .sort((a, b) => Number(b.value) - Number(a.value));
    if (!rows.length) return null;
    const sum = rows.reduce((acc, row) => acc + Number(row.value || 0), 0);

    return (
        <div className="mcm-pop min-w-[168px] rounded-xl border border-white/10 bg-[#111827] px-3 py-2 text-white shadow-[var(--shadow-pop)]">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/60">{label}</p>
            <div className="flex flex-col gap-1">
                {rows.map((row) => (
                    <div key={row.dataKey ?? row.name} className="flex items-center gap-2 text-xs">
                        <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ background: row.color || row.fill }}
                        />
                        <span className="mr-auto text-white/75">{row.name}</span>
                        <span className="font-semibold tabular-nums">{formatValue(Number(row.value))}</span>
                    </div>
                ))}
                {showTotal && rows.length > 1 && (
                    <div className="mt-1 flex items-center gap-2 border-t border-white/15 pt-1 text-xs">
                        <span className="mr-auto text-white/75">Total</span>
                        <span className="font-semibold tabular-nums">{formatValue(sum)}</span>
                    </div>
                )}
            </div>
        </div>
    );
};

const legend = (
    <Legend
        verticalAlign="top"
        align="left"
        height={30}
        iconType="circle"
        iconSize={8}
        wrapperStyle={{ fontSize: 12, color: "#5b6673", paddingBottom: 8 }}
    />
);

interface SeriesChartProps {
    rows: MonthRow[];
    series: SeriesSpec[];
    formatValue: (n: number) => string;
    /** Compact form for the vertical axis. */
    formatAxis?: (n: number) => string;
    showLegend?: boolean;
    showTotal?: boolean;
    xKey?: string;
}

/** Layered areas. The default for anything cumulative or money-shaped. */
export const AreaSeries = ({
    rows,
    series,
    formatValue,
    formatAxis = formatValue,
    showLegend = true,
    showTotal = true,
    xKey = "label",
}: SeriesChartProps) => (
    <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <defs>
                {series.map((spec) => (
                    <linearGradient key={spec.key} id={`fill-${spec.key}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={tone(spec.tone)} stopOpacity={0.28} />
                        <stop offset="100%" stopColor={tone(spec.tone)} stopOpacity={0.02} />
                    </linearGradient>
                ))}
            </defs>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey={xKey} tick={AXIS} tickLine={false} axisLine={false} dy={6} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={64} tickFormatter={formatAxis} />
            <Tooltip
                cursor={{ stroke: "#cbd5e1", strokeWidth: 1, strokeDasharray: "4 4" }}
                content={<HouseTooltip formatValue={formatValue} showTotal={showTotal} />}
            />
            {showLegend && legend}
            {series.map((spec) => (
                <Area
                    key={spec.key}
                    type="monotone"
                    dataKey={spec.key}
                    name={spec.name}
                    stroke={tone(spec.tone)}
                    strokeWidth={2}
                    fill={`url(#fill-${spec.key})`}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }}
                    {...animation()}
                />
            ))}
        </AreaChart>
    </ResponsiveContainer>
);

/** Bars, optionally stacked. For counts and for parts of a whole. */
export const BarSeries = ({
    rows,
    series,
    formatValue,
    formatAxis = formatValue,
    showLegend = true,
    showTotal = true,
    stacked = false,
    xKey = "label",
}: SeriesChartProps & { stacked?: boolean }) => (
    <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 8, left: -18, bottom: 0 }} barGap={4}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey={xKey} tick={AXIS} tickLine={false} axisLine={false} dy={6} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={64} tickFormatter={formatAxis} />
            <Tooltip
                cursor={{ fill: "rgba(148,163,184,0.10)" }}
                content={<HouseTooltip formatValue={formatValue} showTotal={showTotal} />}
            />
            {showLegend && legend}
            {series.map((spec, index) => (
                <Bar
                    key={spec.key}
                    dataKey={spec.key}
                    name={spec.name}
                    stackId={stacked ? "one" : undefined}
                    fill={tone(spec.tone)}
                    /* Round only the top bar of a stack, or the whole bar when
                       they stand side by side. */
                    radius={stacked && index !== series.length - 1 ? [0, 0, 0, 0] : [5, 5, 0, 0]}
                    maxBarSize={38}
                    {...animation()}
                />
            ))}
        </BarChart>
    </ResponsiveContainer>
);

/** Bars with a line over them - counts against a rate, say. */
export const ComboSeries = ({
    rows,
    series,
    lineSeries,
    formatValue,
    formatAxis = formatValue,
    xKey = "label",
}: SeriesChartProps & { lineSeries: SeriesSpec[] }) => (
    <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey={xKey} tick={AXIS} tickLine={false} axisLine={false} dy={6} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={64} tickFormatter={formatAxis} />
            <Tooltip
                cursor={{ fill: "rgba(148,163,184,0.10)" }}
                content={<HouseTooltip formatValue={formatValue} showTotal={false} />}
            />
            {legend}
            {series.map((spec) => (
                <Bar
                    key={spec.key}
                    dataKey={spec.key}
                    name={spec.name}
                    fill={tone(spec.tone)}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={38}
                    {...animation()}
                />
            ))}
            {lineSeries.map((spec) => (
                <Line
                    key={spec.key}
                    type="monotone"
                    dataKey={spec.key}
                    name={spec.name}
                    stroke={tone(spec.tone)}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }}
                    {...animation()}
                />
            ))}
        </BarChart>
    </ResponsiveContainer>
);

/** A donut, for a breakdown at one moment. Capped at eight slices by the
    caller - beyond that a bar chart reads better and this one would not. */
/* The figure in the hole of the donut.
   Drawn as part of the chart rather than as an absolutely-positioned overlay.
   The ring's centre moves with the legend and with the card's height, so the
   old fixed `top-[38%]` guess landed the text on top of the ring itself on any
   card that was not exactly the height it was tuned against. Recharts hands the
   real centre down in `viewBox`, so this cannot drift. */
const CentreLabel = ({ viewBox, value, label }: any) => {
    const { cx, cy } = viewBox ?? {};
    if (cx == null || cy == null) return null;
    return (
        <g style={{ pointerEvents: "none" }}>
            <text
                x={cx}
                y={label ? cy - 2 : cy + 6}
                textAnchor="middle"
                style={{ fontSize: 20, fontWeight: 600, fill: "#101828", letterSpacing: "-0.01em" }}
            >
                {value}
            </text>
            {label && (
                <text x={cx} y={cy + 15} textAnchor="middle" style={{ fontSize: 11, fill: "#7b8794" }}>
                    {label}
                </text>
            )}
        </g>
    );
};

export const DonutSeries = ({
    slices,
    formatValue,
    centreLabel,
    centreValue,
}: {
    slices: { name: string; value: number; tone: number }[];
    formatValue: (n: number) => string;
    centreLabel?: string;
    centreValue?: string;
}) => (
    <div className="h-full w-full">
        <ResponsiveContainer width="100%" height="100%">
            <PieChart margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                <Tooltip content={<HouseTooltip formatValue={formatValue} showTotal={false} />} />
                <Pie
                    data={slices}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="62%"
                    outerRadius="88%"
                    /* A padding angle on a single slice draws a gap in a ring
                       that has nothing to be separated from. */
                    paddingAngle={slices.length > 1 ? 2 : 0}
                    stroke="#fff"
                    strokeWidth={2}
                    {...animation()}
                >
                    {slices.map((slice) => (
                        <Cell key={slice.name} fill={tone(slice.tone)} />
                    ))}
                    {(centreValue || centreLabel) && (
                        <Label
                            position="center"
                            content={<CentreLabel value={centreValue} label={centreLabel} />}
                        />
                    )}
                </Pie>
                <Legend
                    verticalAlign="bottom"
                    height={28}
                    iconType="circle"
                    iconSize={8}
                    wrapperStyle={{ fontSize: 12, color: "#5b6673", lineHeight: "18px" }}
                />
            </PieChart>
        </ResponsiveContainer>
    </div>
);

/** Ranked bars, lying down. For "which plan", "which country", "which customer"
    - a category axis with real words on it, which a vertical chart cannot fit
    without turning the labels on their side and making them unreadable. */
export const RankedBars = ({
    slices,
    formatValue,
}: {
    slices: { name: string; value: number; tone: number }[];
    formatValue: (n: number) => string;
}) => {
    const largest = Math.max(1, ...slices.map((slice) => slice.value));
    return (
        <div className="flex h-full flex-col justify-center gap-2.5 overflow-y-auto pr-1">
            {slices.map((slice, index) => (
                <div key={slice.name} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 truncate text-xs font-medium text-grey-800" title={slice.name}>
                        {slice.name}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-grey-100">
                        {/* Width is set inline because it is data, and the sweep
                            is a transform so the browser does not re-lay-out the
                            row on every frame. */}
                        <div
                            className="h-full rounded-full"
                            style={{
                                width: `${Math.max(2, (slice.value / largest) * 100)}%`,
                                background: tone(slice.tone),
                                transformOrigin: "left",
                                animation: prefersReducedMotion()
                                    ? undefined
                                    : `mcm-sweep 620ms var(--ease-out-soft) both`,
                                animationDelay: `${index * 55}ms`,
                            }}
                        />
                    </div>
                    <span className="w-14 shrink-0 text-right text-xs font-semibold tabular-nums text-secondary">
                        {formatValue(slice.value)}
                    </span>
                </div>
            ))}
        </div>
    );
};

/** A small segmented control, for switching a chart's range or measure. */
export const Segmented = <T extends string>({
    options,
    value,
    onChange,
}: {
    options: { value: T; label: ReactNode }[];
    value: T;
    onChange: (next: T) => void;
}) => (
    <div className="inline-flex rounded-lg border border-hairline bg-grey-100 p-0.5">
        {options.map((option) => {
            const active = option.value === value;
            return (
                <button
                    key={option.value}
                    type="button"
                    onClick={() => onChange(option.value)}
                    className={`rounded-[6px] px-2.5 py-1 text-xs font-medium transition-all duration-200 ${
                        active
                            ? "bg-white text-secondary shadow-sm"
                            : "text-grey-700 hover:text-secondary"
                    }`}
                >
                    {option.label}
                </button>
            );
        })}
    </div>
);
