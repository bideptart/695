/* A year, month by month: bars (stacked when there are several) and lines.
 *
 * Drawn as SVG at the width its box really has, so text stays crisp and the
 * same size at every width; the box's height is fixed by the caller, so the
 * page does not move when the figures arrive or the window is resized.
 *
 * - A month that has not happened yet has no bar and no point - its label is
 *   drawn faint - rather than a fall to nothing.
 * - Pointing at a month, or moving through the months with the arrow keys once
 *   the chart has focus, shows that month's figures. The figures are also in a
 *   table for screen readers.
 * - The bars grow in once, unless the system asks for reduced motion.
 */
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { useBoxWidth } from "../../BackOffice/useBoxWidth";
import { MONTH_NAMES, niceTicks } from "../dashboard";

export interface ChartSeries {
  key: string;
  name: string;
  color: string;
  kind: "bar" | "line";
  values: (number | null)[];
}

interface TrendChartProps {
  label: string;
  months: readonly string[];
  happened: boolean[];
  /** The current month's index, marked on the axis; null for another year. */
  current: number | null;
  year: number;
  series: ChartSeries[];
  /** A figure in the tooltip and the table. */
  format: (value: number) => string;
  /** A figure on the axis: shorter. */
  axisFormat?: (value: number) => string;
  height: number;
  testId?: string;
}

const PAD_TOP = 12;
const PAD_BOTTOM = 28;
const PAD_RIGHT = 4;

/** A bar with its top corners rounded. */
const barPath = (x: number, y: number, width: number, height: number, radius: number): string => {
  if (height <= 0 || width <= 0) return "";
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
};

const reducedMotion = (): boolean => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

const TrendChart = ({ label, months, happened, current, year, series, format, axisFormat = format, height, testId }: TrendChartProps) => {
  const [boxRef, width] = useBoxWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const [grown, setGrown] = useState(reducedMotion);
  const tableId = useId();

  useEffect(() => {
    if (grown) return undefined;
    const frame = window.requestAnimationFrame(() => setGrown(true));
    return () => window.cancelAnimationFrame(frame);
  }, [grown]);

  const bars = series.filter((entry) => entry.kind === "bar");
  const lines = series.filter((entry) => entry.kind === "line");

  let max = 0;
  months.forEach((_, index) => {
    if (!happened[index]) return;
    const stacked = bars.reduce((sum, entry) => sum + Math.max(0, entry.values[index] ?? 0), 0);
    max = Math.max(max, stacked, ...lines.map((entry) => entry.values[index] ?? 0));
  });
  const ticks = niceTicks(max, 4);
  const scale = { ticks, top: ticks[ticks.length - 1] || 1 };

  const axisWidth = Math.max(28, ...scale.ticks.map((tick) => axisFormat(tick).length * 6.4 + 10));
  const plotLeft = axisWidth;
  const plotWidth = Math.max(0, (width ?? 0) - plotLeft - PAD_RIGHT);
  const plotHeight = Math.max(0, height - PAD_TOP - PAD_BOTTOM);
  const band = plotWidth / months.length;
  const barWidth = Math.max(4, Math.min(band * 0.58, 30));
  const y = (value: number) => PAD_TOP + plotHeight * (1 - value / scale.top);
  const centre = (index: number) => plotLeft + band * index + band / 2;
  const baseline = PAD_TOP + plotHeight;
  /* Every month's name when there is room for it, else every other one - counted from the current month, so it is always named. */
  const everyOther = band < 26;
  const anchor = current ?? 0;

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = months.length - 1;
    const from = active ?? current ?? last;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = Math.min(last, from + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, from - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key === "Escape") {
      setActive(null);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  };

  const tip = active === null || width === null ? null : (() => {
    const x = centre(active);
    const tipWidth = 196;
    const left = x > (width ?? 0) / 2 ? Math.max(4, x - tipWidth - 14) : Math.min((width ?? 0) - tipWidth - 4, x + 14);
    return { left, width: tipWidth };
  })();

  return (
    <div
      ref={boxRef}
      className="relative w-full min-w-0 select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      style={{ height }}
      tabIndex={0}
      role="group"
      aria-label={`${label}. Use the left and right arrow keys to read each month.`}
      aria-describedby={tableId}
      onKeyDown={move}
      onFocus={() => setActive((was) => was ?? current ?? months.length - 1)}
      onBlur={() => setActive(null)}
      onPointerLeave={() => setActive(null)}
      data-testid={testId}
    >
      {width !== null && width > 0 ? (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="block overflow-visible">
          {/* The grid and its figures. */}
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line x1={plotLeft} x2={plotLeft + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "#d0d5dd" : "#eef1f5"} strokeDasharray={tick === 0 ? undefined : "3 4"} />
              <text x={plotLeft - 8} y={y(tick)} dy="0.32em" textAnchor="end" fontSize="11" fill="#667085" className="tabular-nums">
                {axisFormat(tick)}
              </text>
            </g>
          ))}

          {/* The month in focus. */}
          {active !== null ? <rect x={plotLeft + band * active + 2} y={PAD_TOP - 4} width={Math.max(0, band - 4)} height={plotHeight + 4} rx={8} fill="#eff8ff" /> : null}

          {/* Bars, stacked in the order given; the top one rounded. */}
          <g
            style={{
              transformOrigin: `0px ${baseline}px`,
              transform: grown ? "scaleY(1)" : "scaleY(0)",
              transition: "transform 700ms cubic-bezier(0.2, 0.7, 0.2, 1)",
            }}
          >
            {months.map((_, index) => {
              if (!happened[index]) return null;
              let stackTop = baseline;
              const parts = bars
                .map((entry) => ({ entry, value: Math.max(0, entry.values[index] ?? 0) }))
                .filter((part) => part.value > 0);
              return (
                <g key={index} opacity={active === null || active === index ? 1 : 0.55} style={{ transition: "opacity 150ms" }}>
                  {parts.map((part, order) => {
                    const top = y(part.value) - (baseline - stackTop);
                    const segmentHeight = stackTop - top;
                    const isTop = order === parts.length - 1;
                    const x = centre(index) - barWidth / 2;
                    const d = isTop ? barPath(x, top, barWidth, segmentHeight, 4) : `M${x},${stackTop}V${top}H${x + barWidth}V${stackTop}Z`;
                    stackTop = top;
                    return <path key={part.entry.key} d={d} fill={part.entry.color} />;
                  })}
                </g>
              );
            })}
          </g>

          {/* Lines, through the months that have happened. */}
          {lines.map((entry) => {
            const points = months
              .map((_, index) => (happened[index] && entry.values[index] !== null ? { x: centre(index), y: y(entry.values[index] as number), index } : null))
              .filter((point): point is { x: number; y: number; index: number } => point !== null);
            if (!points.length) return null;
            return (
              <g key={entry.key}>
                <path d={points.map((point, order) => `${order ? "L" : "M"}${point.x},${point.y}`).join("")} fill="none" stroke={entry.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {points.map((point) => (
                  <circle key={point.index} cx={point.x} cy={point.y} r={active === point.index ? 4.5 : 2.75} fill="#fff" stroke={entry.color} strokeWidth={2} />
                ))}
              </g>
            );
          })}

          {/* The months. */}
          {months.map((month, index) => {
            const isCurrent = index === current;
            if (everyOther && Math.abs(index - anchor) % 2 === 1 && index !== active) return null;
            return (
              <g key={month}>
                {isCurrent ? <rect x={centre(index) - 17} y={baseline + 7} width={34} height={18} rx={9} fill="#eff8ff" /> : null}
                <text
                  x={centre(index)}
                  y={baseline + 16}
                  dy="0.32em"
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isCurrent || index === active ? 600 : 400}
                  fill={isCurrent ? "#005f80" : happened[index] ? "#475467" : "#b4bcc8"}
                >
                  {month}
                </text>
              </g>
            );
          })}

          {/* Where the pointer lands: one band per month. */}
          {months.map((month, index) => (
            <rect key={`hit-${month}`} x={plotLeft + band * index} y={0} width={band} height={height} fill="transparent" onPointerEnter={() => setActive(index)} onPointerDown={() => setActive(index)} />
          ))}
        </svg>
      ) : null}

      {tip && active !== null ? (
        <div
          role="status"
          className="pointer-events-none absolute top-1 z-10 rounded-xl border border-[#e4e9f1] bg-white/95 px-3 py-2.5 text-[12.5px] shadow-[0_12px_32px_rgba(15,23,42,0.12)] backdrop-blur-sm"
          style={{ left: tip.left, width: tip.width }}
          data-testid={testId ? `${testId}-tip` : undefined}
        >
          <div className="mb-1.5 text-[12px] font-semibold text-secondary">
            {MONTH_NAMES[active]} {year}
          </div>
          {happened[active] ? (
            <ul className="flex flex-col gap-1">
              {series.map((entry) => {
                const value = entry.values[active];
                return (
                  <li key={entry.key} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-1.5 text-grey-800">
                      <i aria-hidden="true" className={`h-2 w-2 shrink-0 ${entry.kind === "line" ? "rounded-full" : "rounded-[3px]"}`} style={{ background: entry.color }} />
                      <span className="truncate">{entry.name}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-secondary">{value === null ? "Not sent" : format(value)}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="text-grey-700">Not yet - this month has not happened.</div>
          )}
        </div>
      ) : null}

      <table id={tableId} className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            {series.map((entry) => (
              <th key={entry.key} scope="col">
                {entry.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((month, index) => (
            <tr key={month}>
              <th scope="row">{MONTH_NAMES[index]}</th>
              {series.map((entry) => (
                <td key={entry.key}>{!happened[index] ? "not yet" : entry.values[index] === null ? "not sent" : format(entry.values[index] as number)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default TrendChart;

/** The names and colours of a chart's series, above it. */
export const ChartLegend = ({ series, totals }: { series: Pick<ChartSeries, "key" | "name" | "color" | "kind">[]; totals?: Record<string, string | null> }) => (
  <ul className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-grey-800" aria-label="Legend">
    {series.map((entry) => (
      <li key={entry.key} className="flex min-w-0 items-center gap-1.5">
        {entry.kind === "line" ? (
          <i aria-hidden="true" className="relative h-[2px] w-3.5 shrink-0 rounded-full" style={{ background: entry.color }} />
        ) : (
          <i aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: entry.color }} />
        )}
        <span className="truncate">{entry.name}</span>
        {totals && totals[entry.key] ? <span className="font-semibold tabular-nums text-secondary">{totals[entry.key]}</span> : null}
      </li>
    ))}
  </ul>
);
