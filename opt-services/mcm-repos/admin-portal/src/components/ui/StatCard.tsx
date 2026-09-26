/* The headline figure.
 *
 * A console's top row should answer "how is the platform doing" before anybody
 * reads a chart. Each card carries one number, how it moved, and a sparkline for
 * the shape of the last few months - the shape is what turns "£1,532" into
 * "£1,532, and climbing".
 *
 * The movement chip is the part worth being careful with. Growth from a base of
 * zero is not a percentage, so the card says "first month" rather than inventing
 * "+100%", and a fall is not automatically bad - `goodDirection` lets a card say
 * that fewer failed payments is an improvement.
 */

import type { ReactNode } from "react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { CountUp, Reveal, Skeleton } from "./Motion";
import { percent } from "../../lib/format";
import type { Movement } from "../../lib/series";

export interface StatCardProps {
    label: string;
    value: number;
    format: (n: number) => string;
    /** How it moved against the previous period. */
    movement?: Movement | null;
    /** Points for the sparkline; fewer than two and it is not drawn. */
    spark?: { i: number; v: number }[];
    icon?: ReactNode;
    /** Which chart colour, 1-8. */
    tone?: number;
    /** Which way is good news. "down" suits failures and churn. */
    goodDirection?: "up" | "down";
    /** A short line under the value: what the number covers. */
    caption?: string;
    loading?: boolean;
    delay?: number;
    /** Wash the card in its own colour. Used on the top row, where four tinted
        cards read as a summary band rather than as four unrelated boxes. */
    tinted?: boolean;
    onClick?: () => void;
}

const StatCard = ({
    label,
    value,
    format,
    movement,
    spark = [],
    icon,
    tone = 1,
    goodDirection = "up",
    caption,
    loading = false,
    delay = 0,
    tinted = false,
    onClick,
}: StatCardProps) => {
    const colour = `var(--color-chart-${tone})`;

    if (loading) {
        return (
            <div className="rounded-2xl border border-hairline bg-white p-4 shadow-[var(--shadow-card)]">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="mt-3 h-8 w-32" />
                <Skeleton className="mt-3 h-8 w-full" />
            </div>
        );
    }

    const moved = movement && movement.percent !== null;
    const rising = movement?.direction === "up";
    const falling = movement?.direction === "down";
    /* Good or bad is the card's business, not the arrow's. */
    const good = goodDirection === "up" ? rising : falling;
    const chipTone = good
        ? "bg-green-500 text-green-900 border-green-600"
        : "bg-red-800 text-red border-red-100";

    const Arrow = rising ? ArrowUpRight : ArrowDownRight;

    return (
        <Reveal delay={delay}>
            <div
                className={`group relative h-full overflow-hidden rounded-2xl border border-hairline p-4 shadow-[var(--shadow-card)] mcm-lift ${onClick ? "cursor-pointer" : ""}`}
                style={
                    tinted
                        ? {
                              background: `linear-gradient(160deg, color-mix(in srgb, ${colour} 9%, white) 0%, #fff 62%)`,
                          }
                        : { background: "#fff" }
                }
                onClick={onClick}
                role={onClick ? "button" : undefined}
                tabIndex={onClick ? 0 : undefined}
                onKeyDown={
                    onClick
                        ? (event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  onClick();
                              }
                          }
                        : undefined
                }
            >
                {/* A hairline of the card's own colour along the top edge, so a
                    row of cards is scannable by colour as well as by label. */}
                <span
                    className="absolute inset-x-0 top-0 h-[3px] origin-left"
                    style={{ background: colour, animation: "mcm-sweep 520ms var(--ease-out-soft) both", animationDelay: `${delay + 80}ms` }}
                />

                <div className="flex items-start justify-between gap-3">
                    <p className="text-[13px] font-medium text-grey-700">{label}</p>
                    {icon && (
                        <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-transform duration-200 group-hover:scale-110"
                            style={{ background: `color-mix(in srgb, ${colour} 12%, white)`, color: colour }}
                        >
                            {icon}
                        </span>
                    )}
                </div>

                <div className="mt-1.5 flex items-end gap-2">
                    <CountUp
                        value={value}
                        format={format}
                        className="text-[28px] font-semibold leading-none tracking-tight text-secondary"
                    />
                </div>

                {/* No comparison is not the same as no movement. A card with
                    nothing to compare against used to render the same bordered
                    chip as a real delta, complete with a dash for an arrow,
                    which reads at a glance as a broken measurement. It now says
                    so in plain muted text and keeps the chip for real numbers. */}
                <div className="mt-2 flex items-center gap-2">
                    {moved ? (
                        <span
                            className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold ${chipTone}`}
                        >
                            <Arrow className="h-3 w-3" />
                            {percent(movement!.percent)}
                        </span>
                    ) : (
                        <span className="text-[11px] font-medium text-grey-600">First month</span>
                    )}
                    {caption && (
                        <span className="truncate text-[11px] text-grey-600" title={caption}>
                            {moved && "· "}
                            {caption}
                        </span>
                    )}
                </div>

                {spark.length > 1 && (
                    <div className="pointer-events-none mt-3 h-11">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={spark} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                                <defs>
                                    <linearGradient id={`spark-${tone}`} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor={colour} stopOpacity={0.38} />
                                        <stop offset="100%" stopColor={colour} stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <Area
                                    type="monotone"
                                    dataKey="v"
                                    stroke={colour}
                                    strokeWidth={2.25}
                                    fill={`url(#spark-${tone})`}
                                    isAnimationActive
                                    animationDuration={700}
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </div>
        </Reveal>
    );
};

export default StatCard;
