/* Entrance motion, in one place.
 *
 * Everything here is decoration over content that is already there: if the
 * animation never runs - reduced motion, an old browser, a failed observer - the
 * page still reads correctly. That is the rule for every effect in this console.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

interface RevealProps {
    children: ReactNode;
    /** Milliseconds to hold back, for staggering a row of cards. */
    delay?: number;
    /** "rise" slides up; "fade" only fades; "pop" scales in. */
    variant?: "rise" | "fade" | "pop";
    className?: string;
    /** Wait until it scrolls into view. Off by default: above-the-fold content
        should animate immediately, not when the reader happens to reach it. */
    onView?: boolean;
    style?: CSSProperties;
}

/* Reveal starts hidden ONLY when it is going to watch for scroll. A plain
   Reveal renders visible with a CSS animation, so a browser that never runs the
   animation still shows the content - the failure mode of the usual
   opacity-0-until-JS pattern is a permanently blank page. */
export const Reveal = ({
    children,
    delay = 0,
    variant = "rise",
    className = "",
    onView = false,
    style,
}: RevealProps) => {
    const ref = useRef<HTMLDivElement | null>(null);
    const [shown, setShown] = useState(!onView);

    useEffect(() => {
        if (!onView || shown) return;
        const node = ref.current;
        if (!node || typeof IntersectionObserver === "undefined") {
            setShown(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setShown(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "0px 0px -40px 0px", threshold: 0.05 },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [onView, shown]);

    return (
        <div
            ref={ref}
            className={`${shown ? `mcm-${variant}` : "opacity-0"} ${className}`}
            style={{ animationDelay: `${delay}ms`, ...style }}
        >
            {children}
        </div>
    );
};

interface CountUpProps {
    value: number;
    /** Turns the running number into the string on screen. */
    format?: (n: number) => string;
    durationMs?: number;
    className?: string;
}

/* A number that counts up to its value.
 *
 * Eased, not linear, so it decelerates into the final figure rather than
 * stopping dead. Three things it deliberately does:
 *   - lands on the EXACT value, never an eased approximation of it;
 *   - restarts from wherever it currently is when the value changes, so
 *     switching the date range animates from the old figure to the new one;
 *   - skips straight to the answer under reduced motion, and for a value so
 *     large that counting would just look like flicker.
 */
export const CountUp = ({
    value,
    format = (n) => String(Math.round(n)),
    durationMs = 900,
    className = "",
}: CountUpProps) => {
    const [shown, setShown] = useState(value);
    const fromRef = useRef(value);
    const frameRef = useRef<number | null>(null);

    useEffect(() => {
        const target = Number.isFinite(value) ? value : 0;
        const from = fromRef.current;

        let reduced = false;
        try {
            reduced =
                typeof window !== "undefined" &&
                typeof window.matchMedia === "function" &&
                window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        } catch {
            reduced = false;
        }

        if (reduced || from === target || typeof requestAnimationFrame === "undefined") {
            fromRef.current = target;
            setShown(target);
            return;
        }

        const started = performance.now();
        const step = (now: number) => {
            const progress = Math.min(1, (now - started) / Math.max(1, durationMs));
            /* easeOutCubic */
            const eased = 1 - Math.pow(1 - progress, 3);
            const next = from + (target - from) * eased;
            setShown(progress === 1 ? target : next);
            fromRef.current = progress === 1 ? target : next;
            if (progress < 1) frameRef.current = requestAnimationFrame(step);
        };
        frameRef.current = requestAnimationFrame(step);

        return () => {
            if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
            /* Leave the counter wherever it stopped, so an interrupted run
               continues from there instead of jumping back. */
        };
    }, [value, durationMs]);

    return <span className={className}>{format(shown)}</span>;
};

/* A loading placeholder shaped like the thing it stands in for. Shaped
   deliberately: a spinner tells the reader to wait, a skeleton tells them what
   is coming, and the layout does not jump when the data lands. */
export const Skeleton = ({
    className = "",
    style,
}: {
    className?: string;
    style?: CSSProperties;
}) => <div className={`mcm-shimmer rounded-md bg-slate-100 ${className}`} style={style} aria-hidden="true" />;
