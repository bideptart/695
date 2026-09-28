/* What the company list says about the business.
 *
 * The dashboard API returns six monthly graphs and nothing else - no plan mix,
 * no renewals, no idea which customers are about to lapse. All of that is
 * already in `admin/company/list`, which the Companies page calls anyway, so
 * this derives it on the client rather than waiting on a new endpoint.
 *
 * Pure and tested (tests/company-stats-test.cjs). Every function takes the rows
 * as given and tolerates missing fields, because this list has grown organically
 * and half its columns are nullable.
 */

export interface CompanyRow {
    uuid?: string;
    name?: string;
    plan_status?: string | null;
    is_trial?: string | null;
    payment_status?: number | string | null;
    country?: string | null;
    licenses?: number | string | null;
    plan_expiration_date?: string | null;
    plan?: { plan_name?: string; cost?: number | string } | null;
}

export interface PlanBreakdownRow {
    plan_uuid?: string;
    company_count?: number | string;
    plan?: { plan_name?: string; cost?: number | string } | null;
}

const text = (value: unknown): string => String(value ?? "").trim();
const num = (value: unknown): number => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/* Everything the top of the console should be shouting about, in one pass.
   These are the numbers an operator acts on, as opposed to the numbers that
   describe the past. */
export interface Attention {
    active: number;
    expired: number;
    trial: number;
    /* Payment status is stored as 1 = settled, 0 = not. Anything else is
       treated as settled rather than raised as an alarm, because a null here
       means "never charged", not "failed". */
    paymentIssues: number;
    expiringSoon: number;
    total: number;
}

export const attention = (rows: CompanyRow[], now: Date = new Date()): Attention => {
    const horizon = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
    const result: Attention = {
        active: 0,
        expired: 0,
        trial: 0,
        paymentIssues: 0,
        expiringSoon: 0,
        total: (rows || []).length,
    };

    (rows || []).forEach((row) => {
        const status = text(row?.plan_status).toUpperCase();
        if (status === "ACTIVE") result.active += 1;
        if (status === "EXPIRED") result.expired += 1;
        if (text(row?.is_trial).toUpperCase() === "Y") result.trial += 1;
        if (text(row?.payment_status) === "0") result.paymentIssues += 1;

        const expiry = row?.plan_expiration_date ? new Date(row.plan_expiration_date) : null;
        /* Already lapsed is a different problem from about to lapse, and is
           counted as `expired`; this is the window an operator can still act in. */
        if (expiry && !Number.isNaN(expiry.getTime()) && expiry >= now && expiry <= horizon) {
            result.expiringSoon += 1;
        }
    });

    return result;
};

export interface Slice {
    name: string;
    value: number;
    tone: number;
}

/* Counting into named buckets, biggest first, with a tone assigned by rank so
   the largest slice always gets the first brand colour. `limit` folds a long
   tail into "Other" - eight slices is the most a donut can carry before the
   labels stop being readable. */
const tally = (
    pairs: { key: string; amount: number }[],
    limit: number = 8,
): Slice[] => {
    const totals = new Map<string, number>();
    pairs.forEach(({ key, amount }) => {
        totals.set(key, (totals.get(key) ?? 0) + amount);
    });

    const sorted = [...totals.entries()]
        .map(([name, value]) => ({ name, value }))
        .filter((slice) => slice.value > 0)
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

    if (sorted.length <= limit) {
        return sorted.map((slice, index) => ({ ...slice, tone: index + 1 }));
    }

    const head = sorted.slice(0, limit - 1);
    const tail = sorted.slice(limit - 1).reduce((sum, slice) => sum + slice.value, 0);
    return [...head, { name: "Other", value: tail }].map((slice, index) => ({
        ...slice,
        tone: index + 1,
    }));
};

/** How many companies are on each plan. */
export const planMix = (rows: CompanyRow[]): Slice[] =>
    tally(
        (rows || []).map((row) => ({
            key: text(row?.plan?.plan_name) || "No plan",
            amount: 1,
        })),
    );

/** Where the customers are. */
export const countryMix = (rows: CompanyRow[]): Slice[] =>
    tally(
        (rows || []).map((row) => ({
            key: text(row?.country).toUpperCase() || "Not recorded",
            amount: 1,
        })),
    );

/* Committed monthly revenue, from the server's own plan breakdown: it counts
   only ACTIVE, non-trial companies, which is the right basis - a trial pays
   nothing and an expired plan is not committed to anything.

   It is what the plans are worth per the price list, NOT what was invoiced.
   Discounts, part-months and failed charges all move the real figure, which is
   why the card that shows this says "committed" and the revenue chart beside it
   still shows what was actually billed. */
export const monthlyCommitted = (breakdown: PlanBreakdownRow[]): number =>
    (breakdown || []).reduce(
        (sum, row) => sum + num(row?.company_count) * num(row?.plan?.cost),
        0,
    );

/** Plan mix by what it is worth rather than by how many, which is a different
    and usually more interesting ranking. */
export const revenueByPlan = (breakdown: PlanBreakdownRow[]): Slice[] =>
    tally(
        (breakdown || []).map((row) => ({
            key: text(row?.plan?.plan_name) || "No plan",
            amount: num(row?.company_count) * num(row?.plan?.cost),
        })),
    );

/** Total seats sold across the platform. */
export const totalLicences = (rows: CompanyRow[]): number =>
    (rows || []).reduce((sum, row) => sum + num(row?.licenses), 0);

export interface Renewal {
    name: string;
    uuid: string;
    date: string;
    daysLeft: number;
    plan: string;
}

/* The renewals an operator should chase, soonest first. Anything already past
   is left out - that is a lapsed account, a different conversation. */
export const upcomingRenewals = (
    rows: CompanyRow[],
    withinDays: number = 30,
    now: Date = new Date(),
): Renewal[] =>
    (rows || [])
        .map((row) => {
            const expiry = row?.plan_expiration_date ? new Date(row.plan_expiration_date) : null;
            if (!expiry || Number.isNaN(expiry.getTime())) return null;
            const daysLeft = Math.ceil((expiry.getTime() - now.getTime()) / (24 * 3600 * 1000));
            if (daysLeft < 0 || daysLeft > withinDays) return null;
            return {
                name: text(row?.name) || "Unnamed company",
                uuid: text(row?.uuid),
                date: expiry.toISOString().slice(0, 10),
                daysLeft,
                plan: text(row?.plan?.plan_name) || "No plan",
            };
        })
        .filter((row): row is Renewal => row !== null)
        .sort((a, b) => a.daysLeft - b.daysLeft);
