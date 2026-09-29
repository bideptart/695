{
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachAdherence = exports.ADHERENCE_SOURCE = void 0;
/* Adherence for the agent-day summary (People module stage 5, 11 Sep 2026).
   A day gets a number only when the person has a PUBLISHED schedule for it;
   otherwise the row keeps "needs schedules". The comparison is minute by
   minute against the same duty history the report is built from. Bounded:
   one history query per scheduled person-day, and only for the rows the
   reply already carries. */
const agentDay_1 = __webpack_require__(/*! @/services/agentDay */ "./src/services/agentDay.ts");
const workforce_1 = __webpack_require__(/*! @/services/workforce */ "./src/services/workforce.ts");
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SCHEDULED_DAYS = 2000;
const toSlice = (bucket) => (bucket === "on_duty" || bucket === "on_break" ? bucket : "off_duty");
exports.ADHERENCE_SOURCE = "published schedules, compared minute by minute with the duty history";
const attachAdherence = async (mainDB, companyId, timezone, rows, nowMs, categories = {}) => {
    const Schedule = mainDB?.models?.agent_schedule;
    const History = mainDB?.models?.agent_status_history;
    if (!Schedule || !History || !rows.length)
        return { scheduled_days: 0, source: "needs schedules" };
    const users = Array.from(new Set(rows.map((r) => String(r.user_uuid))));
    const dates = Array.from(new Set(rows.map((r) => String(r.date))));
    const schedules = await Schedule.find({ company_uuid: companyId, published: true, user_uuid: { $in: users }, date: { $in: dates } })
        .select("user_uuid date blocks")
        .limit(MAX_SCHEDULED_DAYS)
        .lean();
    if (!schedules.length)
        return { scheduled_days: 0, source: "needs schedules" };
    const byKey = new Map(schedules.map((s) => [`${s.user_uuid}|${s.date}`, s]));
    let scheduled = 0;
    for (const row of rows) {
        const schedule = byKey.get(`${row.user_uuid}|${row.date}`);
        if (!schedule)
            continue;
        const window = (0, agentDay_1.dayWindows)(String(row.date), String(row.date), timezone)[0];
        if (!window)
            continue;
        const history = await History.find({ user_uuid: String(row.user_uuid), at: { $gte: new Date(window.start - DAY_MS), $lt: new Date(window.end) } })
            .sort({ at: 1 })
            .select("agent user_uuid status reason reason_id source at ended_at")
            .lean();
        const intervals = (0, agentDay_1.chainIntervals)(history, nowMs)
            .filter((i) => i.end > window.start && i.start < window.end)
            .map((i) => ({ bucket: toSlice(i.bucket), start: Math.max(i.start, window.start), end: Math.min(i.end, window.end), reason_id: i.reason_id }));
        const result = (0, workforce_1.adherenceForDay)((0, workforce_1.normaliseBlocks)(schedule.blocks), intervals, window.start, nowMs, categories);
        row.adherence = result.adherence_pct;
        row.adherence_reason = result.adherence_pct !== null ? "" : nowMs < window.end && result.scheduled_s === 0 ? "scheduled time has not started yet" : "nothing scheduled that day";
        row.conformance_pct = result.conformance_pct;
        row.scheduled_s = result.scheduled_s;
        row.in_adherence_s = result.in_adherence_s;
        row.exceptions = result.exceptions;
        scheduled += 1;
    }
    return { scheduled_days: scheduled, source: scheduled ? exports.ADHERENCE_SOURCE : "needs schedules" };
};
exports.attachAdherence = attachAdherence;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/workforceAdherence.ts?
}