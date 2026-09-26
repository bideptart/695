/* The frame every chart sits in.
 *
 * One shell means one answer to the questions each chart would otherwise answer
 * for itself: where the title goes, what loading looks like, and - the one that
 * was missing - what to show when there is no data.
 *
 * That last one matters more than it sounds. The old charts drew flat zero lines
 * across an empty year, which is indistinguishable from a chart that has broken.
 * A chart with nothing to say should say so in words.
 */

import type { ReactNode } from "react";
import { Reveal, Skeleton } from "./Motion";

interface ChartCardProps {
    title: string;
    subtitle?: string;
    /** Range pickers, legends, a link - anything aligned to the title row. */
    actions?: ReactNode;
    children: ReactNode;
    loading?: boolean;
    /** True when there is genuinely nothing to plot. */
    empty?: boolean;
    /** What to say when empty. Should explain, not apologise. */
    emptyTitle?: string;
    emptyHint?: string;
    className?: string;
    /** Chart height in pixels. */
    height?: number;
    delay?: number;
}

const ChartCard = ({
    title,
    subtitle,
    actions,
    children,
    loading = false,
    empty = false,
    emptyTitle = "Nothing to show yet",
    emptyHint,
    className = "",
    height = 280,
    delay = 0,
}: ChartCardProps) => (
    <Reveal delay={delay} onView>
        <section
            className={`flex h-full flex-col rounded-2xl border border-hairline bg-white p-4 shadow-[var(--shadow-card)] ${className}`}
        >
            <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-semibold text-secondary">{title}</h2>
                    {subtitle && <p className="mt-0.5 text-xs text-grey-700">{subtitle}</p>}
                </div>
                {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
            </header>

            {/* An empty card does not need the height a full chart needs.
                Reserving the chart's height for a sentence left the page a
                column of mostly-blank boxes whenever a service had nothing to
                report - which, on a young platform, is most of them. */}
            <div
                className="mt-4 min-w-0 flex-1"
                style={{ height: empty && !loading ? 88 : height }}
            >
                {loading ? (
                    /* Bars of uneven height, so it reads as a chart arriving
                       rather than as a grey box. */
                    <div className="flex h-full items-end gap-2 px-1 pb-6">
                        {[52, 74, 43, 88, 61, 96, 70, 55, 80, 46, 67, 90].map((height, index) => (
                            <Skeleton
                                key={index}
                                className="flex-1 rounded-t-md"
                                style={{ height: `${height}%` }}
                            />
                        ))}
                    </div>
                ) : empty ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
                        {/* Quiet, and deliberately not a picture of a chart.
                            The old placeholder drew a dashed baseline with dots
                            on it, which reads at a glance as a chart that has
                            failed to load rather than as one with nothing to
                            draw yet. */}
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-grey-100 text-grey-600">
                            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <rect x="2" y="9" width="3" height="5" rx="1" fill="currentColor" opacity="0.55" />
                                <rect x="6.5" y="6" width="3" height="8" rx="1" fill="currentColor" opacity="0.4" />
                                <rect x="11" y="3" width="3" height="11" rx="1" fill="currentColor" opacity="0.25" />
                            </svg>
                        </span>
                        <p className="text-[13px] font-medium text-grey-900">{emptyTitle}</p>
                        {emptyHint && <p className="max-w-xs text-[11px] leading-snug text-grey-700">{emptyHint}</p>}
                    </div>
                ) : (
                    children
                )}
            </div>
        </section>
    </Reveal>
);

export default ChartCard;
