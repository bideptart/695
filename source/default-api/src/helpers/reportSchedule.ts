/* When a scheduled report next runs, what period it covers, and how its rows
 * become a CSV. Pure: no database, no express, no imports - the same reason
 * permissionTree.ts is pure, so it can be proven rather than watched.
 *
 * Two services depend on these answers agreeing. default-api's cron uses them to
 * decide what is due; the same service's proxy uses computeNextRun when somebody
 * saves a schedule, so the time the screen stores is the time the cron will act
 * on. tenant-api deliberately holds no copy.
 *
 * Proven in mycountrymobile-web/tests/report-schedule-test.cjs.
 */

export interface IReportSchedule {
    /* MCM_WEBHOOK: optional https address the result is posted to. */
    webhook_url?: string | null;
    id: number;
    uuid: string;
    name: string;
    report_type: string;
    filters: any;
    frequency: "daily" | "weekly" | "monthly";
    send_hour: number;
    send_day: number | null;
    timezone: string;
    recipients: any;
    format: string;
}

/* What a wall-clock hour in the company's timezone is in UTC. Done with Intl
   rather than a date library because moment-timezone is only present here
   transitively - it is not a declared dependency, so relying on it would break
   the day somebody prunes node_modules. */
const tzOffsetMinutes = (timezone: string, at: Date): number => {
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: timezone,
            hour12: false,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        }).formatToParts(at);
        const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
        const asUtc = Date.UTC(
            get("year"),
            get("month") - 1,
            get("day"),
            get("hour"),
            get("minute"),
            get("second"),
        );
        return Math.round((asUtc - at.getTime()) / 60000);
    } catch {
        /* An unknown timezone must not stop the report going out. */
        return 0;
    }
};

/* A wall-clock time in a named zone, as a real instant.
   `localWall` carries the wanted wall-clock fields in its UTC slots. The offset
   to subtract depends on the instant, and the instant is what is being solved
   for, so measure, correct, and measure again: two passes settle every real
   zone, including a week that crosses a clock change. Measuring once - at "now"
   - is what made a 09:00 report arrive at 08:00 the Monday after the clocks
   went back.

   On the one hour a year that a spring-forward deletes, no instant has those
   wall-clock fields and the result lands on the hour either side. That is the
   right answer to an impossible question, and it self-corrects the next run. */
const wallClockToUtc = (localWall: Date, timezone: string): Date => {
    let instant = new Date(localWall.getTime() - tzOffsetMinutes(timezone, localWall) * 60000);
    for (let pass = 0; pass < 2; pass += 1) {
        const corrected = new Date(
            localWall.getTime() - tzOffsetMinutes(timezone, instant) * 60000,
        );
        if (corrected.getTime() === instant.getTime()) break;
        instant = corrected;
    }
    return instant;
};

/* The next time this schedule should run, as UTC.
   Deliberately computed forward from "now", never from the previous run: if the
   service was down for two days, a schedule catches up to the next real slot
   instead of firing twice to settle a backlog nobody wants. */
export const computeNextRun = (schedule: IReportSchedule, from: Date = new Date()): Date => {
    const timezone = schedule.timezone || "UTC";
    const local = new Date(from.getTime() + tzOffsetMinutes(timezone, from) * 60000);

    const next = new Date(local);
    next.setUTCHours(schedule.send_hour ?? 7, 0, 0, 0);
    if (next <= local) next.setUTCDate(next.getUTCDate() + 1);

    if (schedule.frequency === "weekly") {
        const target = Math.min(Math.max(Number(schedule.send_day ?? 1), 1), 7) % 7; // 7=Sunday -> 0
        while (next.getUTCDay() !== target) next.setUTCDate(next.getUTCDate() + 1);
    } else if (schedule.frequency === "monthly") {
        const target = Math.min(Math.max(Number(schedule.send_day ?? 1), 1), 28); // 28: every month has one
        while (next.getUTCDate() !== target) next.setUTCDate(next.getUTCDate() + 1);
    }

    return wallClockToUtc(next, timezone);
};

/* The period the report covers, derived from the frequency. Never stored, so a
   schedule cannot keep re-sending the same fixed week for ever. */
export const periodFor = (frequency: string, now: Date = new Date()): { from: string; to: string } => {
    const end = new Date(now);
    const start = new Date(now);
    if (frequency === "weekly") start.setUTCDate(start.getUTCDate() - 7);
    else if (frequency === "monthly") start.setUTCMonth(start.getUTCMonth() - 1);
    else start.setUTCDate(start.getUTCDate() - 1);
    const iso = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
    return { from: iso(start), to: iso(end) };
};

/* A correct CSV writer. csv-stringify is not a dependency and this needs to be
   right rather than clever: quote anything containing a comma, quote or newline,
   and double an embedded quote. */
export const toCsv = (rows: any[]): string => {
    if (!rows?.length) return "";
    const columns = Array.from(
        rows.reduce((set: Set<string>, row: any) => {
            Object.keys(row || {}).forEach((k) => set.add(k));
            return set;
        }, new Set<string>()),
    );
    const cell = (value: any): string => {
        if (value === null || value === undefined) return "";
        const text = typeof value === "object" ? JSON.stringify(value) : String(value);
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    return [
        columns.join(","),
        ...rows.map((row) => columns.map((c) => cell(row?.[c])).join(",")),
    ].join("\n");
};
