/* Turning the dashboard API's monthly rows into something worth drawing.
 *
 * Pure on purpose - no React, no imports - because these are the decisions that
 * were getting made wrongly and invisibly, and a pure module can be proven.
 * See admin-portal/tests/series-test.cjs.
 *
 * THE PROBLEM THIS SOLVES
 *
 * The server returns twelve months every time, and a series for every billing
 * type it knows about. Most of those types have never been used: the old billing
 * chart drew seven lines, of which five sat flat on zero for the whole year, over
 * a year in which only three months had any activity at all. A reader cannot tell
 * that apart from a broken chart, and there is no way to tell which of the five
 * flat lines matters.
 *
 * So: a series with nothing in it is not drawn, and a stretch of months before
 * the business had any data is not drawn either. What is left is the part that
 * carries information.
 */

export interface MonthRow {
    label: string;
    [key: string]: string | number;
}

export interface SeriesSpec {
    /** The key on the row. */
    key: string;
    /** What a person should read on the legend. */
    name: string;
    /** Which chart colour, 1-8. Assigned by the caller so a given measure keeps
        its colour across every chart on the page. */
    tone: number;
}

const value = (row: MonthRow | undefined, key: string): number => {
    const raw = row?.[key];
    const parsed = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
};

/** Every row's value for one key. */
export const column = (rows: MonthRow[], key: string): number[] =>
    (rows || []).map((row) => value(row, key));

/** What a series adds up to over the period. */
export const total = (rows: MonthRow[], key: string): number =>
    column(rows, key).reduce((sum, n) => sum + n, 0);

/** A series that never leaves zero tells the reader nothing, and it costs a
    colour, a legend entry and a line through the middle of the chart. Note the
    test is "any non-zero", not "sum is non-zero": a series that went +5 then -5
    has genuinely happened and must still be drawn. */
export const hasData = (rows: MonthRow[], key: string): boolean =>
    column(rows, key).some((n) => n !== 0);

/** The series worth drawing, in the order given. */
export const activeSeries = (rows: MonthRow[], specs: SeriesSpec[]): SeriesSpec[] =>
    (specs || []).filter((spec) => hasData(rows, spec.key));

/** First and last month with any activity across the given keys, or null when
    there is none at all. */
export const activeRange = (
    rows: MonthRow[],
    keys: string[],
): { first: number; last: number } | null => {
    let first = -1;
    let last = -1;
    (rows || []).forEach((row, index) => {
        const live = (keys || []).some((key) => value(row, key) !== 0);
        if (!live) return;
        if (first === -1) first = index;
        last = index;
    });
    return first === -1 ? null : { first, last };
};

/* Months before a company existed are not information, and nine empty months
   squash the three real ones into the right-hand quarter of the chart.
   Deliberately keeps the months AFTER the last activity: the current month
   being quiet so far is worth seeing, whereas last January being empty is not.
   `minPoints` stops a single busy month becoming a chart with one bar. */
export const trimLeadingEmpty = (
    rows: MonthRow[],
    keys: string[],
    minPoints: number = 3,
): MonthRow[] => {
    const range = activeRange(rows, keys);
    if (!range) return rows || [];
    const room = Math.max(0, (rows || []).length - minPoints);
    return (rows || []).slice(Math.min(range.first, room));
};

/** Change from one number to another, as a percentage.
    Returns null rather than Infinity when there is nothing to compare against -
    "up 100%" from a base of zero is a sentence that reads as fact and is not
    one, so the screen says "no earlier figure" instead. */
export const deltaPercent = (current: number, previous: number): number | null => {
    if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
    if (previous === 0) return null;
    return ((current - previous) / Math.abs(previous)) * 100;
};

export interface Movement {
    current: number;
    previous: number;
    percent: number | null;
    direction: "up" | "down" | "flat";
}

/* The last complete-enough pair: this month against the one before it. Used for
   the arrow on a stat card. */
export const movement = (rows: MonthRow[], key: string): Movement => {
    const values = column(rows, key);
    const current = values.length ? values[values.length - 1] : 0;
    const previous = values.length > 1 ? values[values.length - 2] : 0;
    const percent = deltaPercent(current, previous);
    return {
        current,
        previous,
        percent,
        direction: current > previous ? "up" : current < previous ? "down" : "flat",
    };
};

/** A stat card's sparkline: the series as plain points, so the card does not
    have to know the row shape. */
export const spark = (rows: MonthRow[], key: string): { i: number; v: number }[] =>
    column(rows, key).map((v, i) => ({ i, v }));

/** Whether a chart has anything at all to say. */
export const isEmpty = (rows: MonthRow[], keys: string[]): boolean =>
    !(rows || []).length || !(keys || []).some((key) => hasData(rows, key));

/* The browser knows who finds movement unpleasant. The CSS honours it through a
   media block; the chart library has to be told in JavaScript, which is what
   this is for. Guarded because it also runs where matchMedia does not exist. */
export const prefersReducedMotion = (): boolean => {
    try {
        return typeof window !== "undefined" &&
            typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
        return false;
    }
};
