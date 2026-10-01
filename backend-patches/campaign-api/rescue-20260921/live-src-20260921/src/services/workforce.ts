{
/* Workforce (People module stage 5, 11 Sep 2026): the pure arithmetic.
 *
 * A schedule is a list of blocks for one person on one date, in the
 * company's time zone: { start: "09:00", end: "12:30", code }, where code is
 * "on_queue" or an activity code id (lunch, break, training ...). Adherence
 * compares those blocks with what the duty history says the person really
 * did, minute by minute:
 *
 *   scheduled on_queue   ↔ actually on duty (or on a call)
 *   scheduled <break id> ↔ actually on break (any reason counts; the id is
 *                          reported so the exception can say "early lunch")
 *   scheduled time off / unavailable / nothing ↔ off duty
 *
 * Adherence % = minutes in adherence / scheduled minutes. Conformance % =
 * minutes on duty / scheduled on-queue minutes (how much of the required
 * time was worked, whenever). Both are what the enterprise reference
 * publishes per management unit; nothing here is a guess.
 *
 * Coverage: for each half-hour bucket, how many people are scheduled on
 * queue against how many the queues needed, from last weeks' calls. The
 * need is the Erlang-free approximation every workforce tool starts with:
 * ceil(calls × handle_seconds / 1800 / occupancy_target). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.workPlanBlocks = exports.coverageForDay = exports.scheduledNow = exports.adherenceForDay = exports.expectedBucket = exports.normaliseBlocks = exports.hhmmOf = exports.minutesOf = void 0;
const HHMM = /^([01]\d|2[0-3]|24):([0-5]\d)$/;
/** "09:30" → minutes since midnight; null when malformed. "24:00" is allowed as an end. */
const minutesOf = (hhmm) => {
    const m = HHMM.exec(String(hhmm ?? "").trim());
    if (!m)
        return null;
    const v = Number(m[1]) * 60 + Number(m[2]);
    return v > 24 * 60 ? null : v;
};
exports.minutesOf = minutesOf;
const hhmmOf = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
exports.hhmmOf = hhmmOf;
/** Sane, ordered, non-overlapping blocks; anything malformed is dropped. */
const normaliseBlocks = (blocks) => {
    const list = Array.isArray(blocks) ? blocks : [];
    const out = [];
    for (const raw of list) {
        const b = raw || {};
        const s = (0, exports.minutesOf)(b.start), e = (0, exports.minutesOf)(b.end);
        const code = String(b.code ?? "").trim().toLowerCase().slice(0, 40);
        if (s === null || e === null || e <= s || !code)
            continue;
        out.push({ start: (0, exports.hhmmOf)(s), end: (0, exports.hhmmOf)(e), code, ...(b.label ? { label: String(b.label).slice(0, 50) } : {}) });
    }
    out.sort((a, b) => (0, exports.minutesOf)(a.start) - (0, exports.minutesOf)(b.start));
    const clean = [];
    let cursor = 0;
    for (const b of out) {
        const s = (0, exports.minutesOf)(b.start), e = (0, exports.minutesOf)(b.end);
        if (s < cursor)
            continue;
        clean.push(b);
        cursor = e;
    }
    return clean;
};
exports.normaliseBlocks = normaliseBlocks;
const BREAK_CODES = new Set(["break", "meal", "lunch"]);
const OFF_CODES = new Set(["time_off", "unavailable", "off"]);
/** Which actual bucket a scheduled code expects. */
const expectedBucket = (code, categories = {}) => {
    if (code === "on_queue")
        return "on_duty";
    const cat = (categories[code] || "").toLowerCase();
    if (OFF_CODES.has(cat) || OFF_CODES.has(code))
        return "off_duty";
    if (BREAK_CODES.has(cat) || BREAK_CODES.has(code))
        return "on_break";
    /* meeting, training, off-queue work: the person is not on the queues but is at work — we count that as on_break (away from queue) for adherence */
    return "on_break";
};
exports.expectedBucket = expectedBucket;
const actualBucket = (b) => b === "on_call" || b === "wrapup" || b === "on_duty" ? "on_duty" : b === "on_break" ? "on_break" : "off_duty";
/** Minute-by-minute comparison of one day. `dayStartMs` is local midnight in
    the company zone; intervals are epoch ms. Minutes after `nowMs` are not
    judged (the day is still going). */
const adherenceForDay = (blocks, intervals, dayStartMs, nowMs, categories = {}) => {
    const minuteExpected = new Array(24 * 60).fill(null);
    for (const b of blocks) {
        const s = (0, exports.minutesOf)(b.start), e = (0, exports.minutesOf)(b.end);
        for (let m = s; m < e; m += 1)
            minuteExpected[m] = b.code;
    }
    const minuteActual = new Array(24 * 60).fill("off_duty");
    for (const i of intervals) {
        const s = Math.max(0, Math.floor((i.start - dayStartMs) / 60000)), e = Math.min(24 * 60, Math.ceil((i.end - dayStartMs) / 60000));
        for (let m = s; m < e; m += 1)
            minuteActual[m] = actualBucket(i.bucket);
    }
    const lastJudged = Math.min(24 * 60, Math.max(0, Math.floor((nowMs - dayStartMs) / 60000)));
    let scheduled = 0, inAdh = 0, schedQueue = 0, workedQueue = 0;
    const exceptions = [];
    let open = null;
    for (let m = 0; m < lastJudged; m += 1) {
        const code = minuteExpected[m];
        if (code === "on_queue")
            schedQueue += 1;
        if (minuteActual[m] === "on_duty")
            workedQueue += 1;
        if (!code) {
            if (open) {
                exceptions.push({ start: (0, exports.hhmmOf)(open.start), end: (0, exports.hhmmOf)(m), expected: open.expected, actual: open.actual, seconds: (m - open.start) * 60 });
                open = null;
            }
            continue;
        }
        scheduled += 1;
        const expected = (0, exports.expectedBucket)(code, categories), actual = minuteActual[m];
        if (expected === actual) {
            inAdh += 1;
            if (open) {
                exceptions.push({ start: (0, exports.hhmmOf)(open.start), end: (0, exports.hhmmOf)(m), expected: open.expected, actual: open.actual, seconds: (m - open.start) * 60 });
                open = null;
            }
        }
        else if (!open || open.expected !== code || open.actual !== actual) {
            if (open)
                exceptions.push({ start: (0, exports.hhmmOf)(open.start), end: (0, exports.hhmmOf)(m), expected: open.expected, actual: open.actual, seconds: (m - open.start) * 60 });
            open = { start: m, expected: code, actual };
        }
    }
    if (open)
        exceptions.push({ start: (0, exports.hhmmOf)(open.start), end: (0, exports.hhmmOf)(lastJudged), expected: open.expected, actual: open.actual, seconds: (lastJudged - open.start) * 60 });
    return {
        scheduled_s: scheduled * 60,
        in_adherence_s: inAdh * 60,
        adherence_pct: scheduled ? Math.round((inAdh / scheduled) * 1000) / 10 : null,
        conformance_pct: schedQueue ? Math.round((Math.min(workedQueue, schedQueue) / schedQueue) * 1000) / 10 : null,
        scheduled_on_queue_s: schedQueue * 60,
        worked_on_queue_s: workedQueue * 60,
        exceptions: exceptions.filter((x) => x.seconds >= 60),
    };
};
exports.adherenceForDay = adherenceForDay;
/** What the schedule says a person should be doing at `minutesNow` (company zone). */
const scheduledNow = (blocks, minutesNow) => blocks.find((b) => (0, exports.minutesOf)(b.start) <= minutesNow && minutesNow < (0, exports.minutesOf)(b.end)) || null;
exports.scheduledNow = scheduledNow;
/** 48 half-hour buckets: scheduled on-queue headcount vs need from call history.
    `callsByBucket` = average calls per bucket for that weekday, `handleSeconds`
    the average handle time, `occupancy` the target (0.85 by default). */
const coverageForDay = (schedules, callsByBucket, handleSeconds, occupancy = 0.85) => {
    const out = [];
    for (let i = 0; i < 48; i += 1) {
        const s = i * 30, e = s + 30;
        let scheduled = 0;
        for (const blocks of schedules) {
            if (blocks.some((b) => b.code === "on_queue" && (0, exports.minutesOf)(b.start) < e && (0, exports.minutesOf)(b.end) > s))
                scheduled += 1;
        }
        const calls = Math.max(0, Number(callsByBucket[i]) || 0);
        const need = calls > 0 ? Math.ceil((calls * Math.max(1, handleSeconds)) / 1800 / Math.max(0.1, Math.min(1, occupancy))) : 0;
        out.push({ start: (0, exports.hhmmOf)(s), scheduled, need, gap: scheduled - need, calls: Math.round(calls * 10) / 10 });
    }
    return out;
};
exports.coverageForDay = coverageForDay;
/** A default work plan: the same day for every weekday. */
const workPlanBlocks = (start = "09:00", end = "17:30", lunchAt = "12:30", lunchMinutes = 30) => {
    const s = (0, exports.minutesOf)(start), e = (0, exports.minutesOf)(end), l = (0, exports.minutesOf)(lunchAt);
    if (l <= s || l + lunchMinutes >= e)
        return (0, exports.normaliseBlocks)([{ start, end, code: "on_queue" }]);
    return (0, exports.normaliseBlocks)([
        { start, end: (0, exports.hhmmOf)(l), code: "on_queue" },
        { start: (0, exports.hhmmOf)(l), end: (0, exports.hhmmOf)(l + lunchMinutes), code: "lunch" },
        { start: (0, exports.hhmmOf)(l + lunchMinutes), end, code: "on_queue" },
    ]);
};
exports.workPlanBlocks = workPlanBlocks;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/workforce.ts?
}