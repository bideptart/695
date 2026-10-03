/* A headline figure: what it is, the figure, a line of what else is known, and
 * - when the server sent a month-by-month series behind it - the shape of the
 * year so far. A figure that was not sent says so in words; it is never a 0.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Bone, CARD } from "./Card";
import { NOT_AVAILABLE } from "../dashboard";

/** The months that have happened, as a small line. Nothing is drawn for fewer than two. */
export const Sparkline = ({ values, color = "#009fc9" }: { values: (number | null)[]; color?: string }) => {
  const known = values.map((value, index) => ({ value, index })).filter((point): point is { value: number; index: number } => point.value !== null);
  if (known.length < 2) return null;
  const width = 96;
  const height = 32;
  const max = Math.max(...known.map((point) => point.value));
  const min = Math.min(0, ...known.map((point) => point.value));
  const span = max - min || 1;
  const step = width / Math.max(1, values.length - 1);
  const points = known.map((point) => [point.index * step, height - 3 - ((point.value - min) / span) * (height - 6)] as const);
  const line = points.map(([x, y], order) => `${order ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const area = `${line}L${points[points.length - 1][0].toFixed(1)},${height}L${points[0][0].toFixed(1)},${height}Z`;
  const [lastX, lastY] = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true" className="block shrink-0 overflow-visible">
      <path d={area} fill={color} opacity={0.1} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastX} cy={lastY} r={2.75} fill="#fff" stroke={color} strokeWidth={1.75} />
    </svg>
  );
};

/** How a figure splits, as one short bar - the parts in proportion, their words in the tooltip. */
export const SplitBar = ({ parts }: { parts: { label: string; value: number; colour: string }[] }) => {
  const total = parts.reduce((sum, part) => sum + Math.max(0, part.value), 0);
  return (
    <div className="hidden w-24 shrink-0 flex-col gap-1.5 @min-[15rem]/kpi:flex" title={parts.map((part) => `${part.label}: ${part.value.toLocaleString("en-US")}`).join(" · ")} aria-hidden="true">
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#eef3f8]">
        {parts.map((part) => (part.value > 0 ? <span key={part.label} className="h-full" style={{ width: `${(part.value / total) * 100}%`, background: part.colour }} /> : null))}
      </div>
      <div className="flex justify-between gap-1 text-[10.5px] leading-3 text-grey-700">
        {parts.slice(0, 2).map((part) => (
          <span key={part.label} className="flex min-w-0 items-center gap-1 truncate">
            <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: part.colour }} />
            {part.label}
          </span>
        ))}
      </div>
    </div>
  );
};

export interface KpiProps {
  id: string;
  icon: LucideIcon;
  label: string;
  /** The figure, already in words; null when the server did not send it. */
  value: string | null;
  /** The exact figure, for the tooltip, when `value` is shortened. */
  exact?: string | null;
  /** Why there is no figure, when there is none. */
  missing?: string;
  note?: ReactNode;
  spark?: (number | null)[] | null;
  /** In place of a spark: how the figure splits, as a bar. Only parts the server sent. */
  split?: { label: string; value: number; colour: string }[] | null;
  loading: boolean;
  to: string;
  linkLabel: string;
  className?: string;
}

export const Kpi = ({ id, icon: Icon, label, value, exact, missing, note, spark, split, loading, to, linkLabel, className = "" }: KpiProps) => (
  <Link
    to={to}
    aria-label={`${label}: ${loading ? "loading" : value ?? NOT_AVAILABLE}. ${linkLabel}`}
    className={`${CARD} @container/kpi group relative h-[136px] justify-between gap-2 p-4 outline-none transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-[#c9e6f0] hover:shadow-[0_1px_2px_rgba(16,24,40,0.04),0_16px_36px_rgba(0,95,128,0.08)] focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-[18px] ${className}`}
    data-testid={`kpi-${id}`}
    data-dash-card
  >
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-primary-600 text-primary ring-1 ring-inset ring-[#d7eef6]">
        <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      </span>
      <span className="min-w-0 truncate text-[12px] font-semibold uppercase tracking-[0.06em] text-grey-700" title={label}>
        {label}
      </span>
    </div>
    <div className="flex min-w-0 items-end justify-between gap-3">
      <div className="min-w-0">
        {loading ? (
          <>
            <Bone className="mb-2 h-7 w-24" />
            <Bone className="h-3 w-32" />
          </>
        ) : (
          <>
            <div
              className={`truncate leading-8 tabular-nums ${value === null ? "text-[15px] font-semibold text-grey-700" : "text-[26px] font-semibold tracking-[-0.02em] text-secondary"}`}
              title={value === null ? missing : `${exact ?? value}${typeof note === "string" && note ? ` - ${note}` : ""}`}
              data-testid={`kpi-${id}-value`}
            >
              {value ?? NOT_AVAILABLE}
            </div>
            <div className="truncate text-[12.5px] leading-[18px] text-grey-700" data-testid={`kpi-${id}-note`}>
              {value === null ? missing : note}
            </div>
          </>
        )}
      </div>
      {!loading && spark ? (
        <div className="hidden @min-[15rem]/kpi:block">
          <Sparkline values={spark} />
        </div>
      ) : null}
      {!loading && !spark && split && split.some((part) => part.value > 0) ? <SplitBar parts={split} /> : null}
    </div>
  </Link>
);
