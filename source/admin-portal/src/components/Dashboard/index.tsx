/* The platform overview.
 *
 * WHAT CHANGED, AND WHY
 *
 * The old dashboard was three stacked charts and no numbers. It drew twelve
 * months whether or not twelve months existed, and it drew every billing series
 * the API knows about whether or not any money had ever moved through it - seven
 * lines, five of them flat on zero, across a year with three live months. It
 * also threw away half of what the server sent: the API returns six graphs and
 * only three reached the screen, so calls, meetings and user growth were being
 * computed on every request and discarded.
 *
 * This version answers the platform's health in the top row, then explains it
 * underneath. The rules that keep it honest live in lib/series.ts and are
 * tested: a series with no data is not drawn, months before the business existed
 * are not drawn, and growth from a base of zero is reported as "first month"
 * rather than as a percentage.
 */

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    AlertTriangle,
    Building2,
    CalendarClock,
    CreditCard,
    Hash,
    Sparkles,
    Users,
} from "lucide-react";
import { useNavigate } from "react-router";
import { getDashboardStats } from "./action";
import { getList } from "../Company/action";
import StatCard from "../ui/StatCard";
import ChartCard from "../ui/ChartCard";
import AttentionStrip from "../ui/AttentionStrip";
import { AreaSeries, BarSeries, DonutSeries, RankedBars, Segmented } from "../ui/Charts";
import { Reveal } from "../ui/Motion";
import { compact, count, money, moneyCompact } from "../../lib/format";
import {
    attention,
    countryMix,
    monthlyCommitted,
    planMix,
    revenueByPlan,
    totalLicences,
    upcomingRenewals,
} from "../../lib/company-stats";
import {
    activeSeries,
    isEmpty,
    movement,
    spark,
    total,
    trimLeadingEmpty,
    type MonthRow,
    type SeriesSpec,
} from "../../lib/series";

type Range = "3" | "6" | "12";

const RANGES: { value: Range; label: string }[] = [
    { value: "3", label: "3m" },
    { value: "6", label: "6m" },
    { value: "12", label: "12m" },
];

/* The API wraps each graph as { title, data }, except where a downstream service
   answers with a bare array. Both are accepted rather than assumed. */
const rowsOf = (graph: any): MonthRow[] => {
    if (Array.isArray(graph)) return graph as MonthRow[];
    if (Array.isArray(graph?.data)) return graph.data as MonthRow[];
    return [];
};

/* Money, by where it came from. Ordered biggest-earning first so the legend
   reads in the order the reader cares about; the ones that have never been used
   are dropped before they reach the chart. */
const REVENUE_SERIES: SeriesSpec[] = [
    { key: "plan_purchase", name: "Plans", tone: 1 },
    { key: "plan_renew", name: "Plan renewals", tone: 2 },
    { key: "account_refill", name: "Account top-ups", tone: 3 },
    { key: "license", name: "Licences", tone: 4 },
    { key: "did", name: "Number charges", tone: 5 },
    { key: "did_renew", name: "Number renewals", tone: 6 },
    { key: "monthly_charges", name: "Monthly charges", tone: 7 },
    { key: "topup", name: "Top-ups", tone: 8 },
    { key: "storage_purchase", name: "Storage", tone: 2 },
];

const COMPANY_SERIES: SeriesSpec[] = [
    { key: "total", name: "Signed up", tone: 1 },
    { key: "active", name: "Active", tone: 4 },
    { key: "expired", name: "Expired", tone: 5 },
];

const USER_SERIES: SeriesSpec[] = [
    { key: "total", name: "Added", tone: 2 },
    { key: "active", name: "Active", tone: 4 },
    { key: "inactive", name: "Inactive", tone: 8 },
    { key: "expired", name: "Expired", tone: 5 },
];

const CALL_SERIES: SeriesSpec[] = [
    { key: "inbound", name: "Inbound", tone: 1 },
    { key: "outbound", name: "Outbound", tone: 3 },
];

/* The numbers side deliberately leaves out "deactivate": the server derives it
   from exactly the same condition as "release", so plotting both draws one line
   twice and invites the reader to compare a series with itself. */
const DID_SERIES: SeriesSpec[] = [
    { key: "total", name: "Added", tone: 1 },
    { key: "purchase", name: "Assigned", tone: 4 },
    { key: "release", name: "Released", tone: 5 },
];

/* A quiet rule between groups of cards. Five rows of identically-styled cards
   is a wall; the same five rows under "Money", "Customers", "Usage" is a page
   somebody can skim to the part they came for. */
const SectionHeading = ({ title, hint }: { title: string; hint?: string }) => (
    <div className="mt-2 flex items-baseline gap-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-grey-800">{title}</h2>
        {hint && <span className="truncate text-[11px] text-grey-600">{hint}</span>}
        <span className="h-px flex-1 bg-hairline" />
    </div>
);

const Dashboard = () => {
    const [range, setRange] = useState<Range>("12");
    const [revenueView, setRevenueView] = useState<"type" | "total">("type");

    const navigate = useNavigate();

    const { data, isLoading, isError } = useQuery({
        queryKey: ["getDashboardStats"],
        queryFn: () => getDashboardStats({ company_uuid: null }),
    });

    /* The dashboard endpoint returns monthly graphs and nothing about the state
       of the business - no plan mix, no renewals, no idea who has not paid. All
       of that is in the company list, which is one call away, so the standing of
       every account is derived here rather than waiting on a new endpoint.
       `limit` is high enough to cover the whole platform; `partial` below is
       honest about it if it ever is not. */
    const { data: companyData, isLoading: companiesLoading } = useQuery({
        queryKey: ["dashboardCompanies"],
        queryFn: () => getList({ page: 1, limit: 500 }),
    });

    const result = (data as any)?.data?.result;
    const companyResult = (companyData as any)?.data?.result;
    const companyRows = useMemo(() => companyResult?.rows ?? [], [companyResult]);
    const planBreakdown = useMemo(() => companyResult?.planBreakdown ?? [], [companyResult]);
    const partial = Number(companyResult?.count ?? 0) > companyRows.length;

    const standing = useMemo(() => attention(companyRows), [companyRows]);
    const plans = useMemo(() => planMix(companyRows), [companyRows]);
    const countries = useMemo(() => countryMix(companyRows), [companyRows]);
    const planValue = useMemo(() => revenueByPlan(planBreakdown), [planBreakdown]);
    const committed = useMemo(() => monthlyCommitted(planBreakdown), [planBreakdown]);
    const renewals = useMemo(() => upcomingRenewals(companyRows), [companyRows]);
    const seats = useMemo(() => totalLicences(companyRows), [companyRows]);

    const graphs = useMemo(() => {
        const months = Number(range);
        /* One range control for the page. Applied last, so trimming empty months
           and choosing series both still see the full year. */
        const clip = (rows: MonthRow[]) => (rows.length > months ? rows.slice(-months) : rows);
        return {
            billing: clip(rowsOf(result?.billingGraph)),
            company: clip(rowsOf(result?.companyGraph)),
            user: clip(rowsOf(result?.userGraph)),
            did: clip(rowsOf(result?.didNumberGraph)),
            call: clip(rowsOf(result?.callGraph)),
            meeting: clip(rowsOf(result?.meetingGraph)),
        };
    }, [result, range]);

    const revenueSeries = useMemo(
        () => activeSeries(graphs.billing, REVENUE_SERIES),
        [graphs.billing],
    );
    const revenueRows = useMemo(
        () => trimLeadingEmpty(graphs.billing, ["total"]),
        [graphs.billing],
    );

    /* The donut is the same money as the chart above it, so it uses the same
       series list - a slice that is not on the chart would be unexplainable. */
    const revenueSlices = useMemo(
        () =>
            revenueSeries
                .map((spec) => ({
                    name: spec.name,
                    value: Math.round(total(graphs.billing, spec.key) * 100) / 100,
                    tone: spec.tone,
                }))
                .filter((slice) => slice.value > 0)
                .sort((a, b) => b.value - a.value),
        [graphs.billing, revenueSeries],
    );

    const revenueTotal = total(graphs.billing, "total");
    const periodLabel = range === "12" ? "this year" : `last ${range} months`;

    if (isError) {
        return (
            <section className="flex min-h-full w-full items-center justify-center bg-canvas p-6">
                <div className="rounded-2xl border border-hairline bg-white p-8 text-center shadow-[var(--shadow-card)]">
                    <p className="text-sm font-semibold text-secondary">The overview could not be loaded</p>
                    <p className="mt-1 text-xs text-grey-700">
                        The dashboard service did not answer. Everything else in the console still works.
                    </p>
                </div>
            </section>
        );
    }

    return (
        <section className="min-h-full w-full bg-canvas">
            <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 py-5 sm:px-6">
                <Reveal>
                    {/* Built from the MyCountryMobile blue (--color-primary,
                        #009fc9) rather than a teal of its own. A near-miss of the
                        brand colour on the first thing an operator sees reads as
                        somebody else's product. */}
                    <header className="relative overflow-hidden rounded-2xl border border-primary-900 px-5 py-5 text-white shadow-[var(--shadow-card)]"
                        style={{ background: "linear-gradient(112deg, #005f80 0%, #0086a8 46%, #009fc9 100%)" }}
                    >
                        {/* A soft highlight, so the band has depth rather than
                            being a flat rectangle of brand colour. */}
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full opacity-30"
                            style={{ background: "radial-gradient(circle, #baf1ff 0%, transparent 66%)" }}
                        />
                        <div className="relative flex flex-wrap items-end justify-between gap-4">
                            <div className="min-w-0">
                                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">
                                    Overview
                                </p>
                                <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
                                    Platform overview
                                </h1>
                                {/* Three separate figures rather than one
                                    dot-separated sentence. The old line read as
                                    a caption; these read as facts, which is what
                                    they are. */}
                                <dl className="mt-3 flex flex-wrap items-baseline gap-x-7 gap-y-2">
                                    {[
                                        { label: "Companies", value: count(standing.total) },
                                        { label: "Seats", value: count(seats) },
                                        { label: "Committed monthly", value: money(committed) },
                                    ].map((fact) => (
                                        <div key={fact.label}>
                                            <dd className="text-[17px] font-semibold leading-none tracking-tight">
                                                {fact.value}
                                            </dd>
                                            <dt className="mt-1 text-[11px] text-white/60">{fact.label}</dt>
                                        </div>
                                    ))}
                                </dl>
                                {partial && (
                                    <p className="mt-2 text-[11px] text-white/55">
                                        Showing the first 500 companies.
                                    </p>
                                )}
                            </div>
                            <Segmented options={RANGES} value={range} onChange={setRange} />
                        </div>
                    </header>
                </Reveal>

                {/* The health of the platform, before any chart. */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <StatCard
                        label="Companies"
                        value={total(graphs.company, "total")}
                        format={count}
                        movement={movement(graphs.company, "total")}
                        spark={spark(graphs.company, "total")}
                        icon={<Building2 className="h-4 w-4" />}
                        tone={1}
                        caption={`${count(total(graphs.company, "active"))} active`}
                        loading={isLoading}
                        delay={0}
                        tinted
                    />
                    <StatCard
                        label="People"
                        value={total(graphs.user, "total")}
                        format={count}
                        movement={movement(graphs.user, "total")}
                        spark={spark(graphs.user, "total")}
                        icon={<Users className="h-4 w-4" />}
                        tone={2}
                        caption="Added across all companies"
                        loading={isLoading}
                        delay={60}
                        tinted
                    />
                    <StatCard
                        label="Revenue"
                        value={revenueTotal}
                        format={(n) => money(n)}
                        movement={movement(graphs.billing, "total")}
                        spark={spark(graphs.billing, "total")}
                        icon={<CreditCard className="h-4 w-4" />}
                        tone={4}
                        caption={`Billed ${periodLabel}`}
                        loading={isLoading}
                        delay={120}
                        tinted
                    />
                    <StatCard
                        label="Numbers"
                        value={total(graphs.did, "total")}
                        format={count}
                        movement={movement(graphs.did, "total")}
                        spark={spark(graphs.did, "total")}
                        icon={<Hash className="h-4 w-4" />}
                        tone={3}
                        caption={`${count(total(graphs.did, "purchase"))} assigned`}
                        loading={isLoading}
                        delay={180}
                        tinted
                    />
                </div>

                {/* What somebody should do something about today. */}
                <AttentionStrip
                    items={[
                        {
                            label: "Renewals due",
                            value: standing.expiringSoon,
                            icon: CalendarClock,
                            severity: "warn",
                            hint: "In the next 30 days",
                            to: "/companies",
                        },
                        {
                            label: "Expired plans",
                            value: standing.expired,
                            icon: AlertTriangle,
                            severity: "urgent",
                            hint: "Already lapsed",
                            to: "/companies",
                        },
                        {
                            label: "Payment not settled",
                            value: standing.paymentIssues,
                            icon: CreditCard,
                            severity: "urgent",
                            hint: "Needs chasing",
                            to: "/companies",
                        },
                        {
                            label: "On trial",
                            value: standing.trial,
                            icon: Sparkles,
                            severity: "good",
                            hint: "Yet to convert",
                            to: "/companies",
                        },
                    ]}
                />

                {/* Money: the shape over time, and the split. */}
                <SectionHeading title="Money" hint={`Billed ${periodLabel}`} />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                    <div className="xl:col-span-2">
                        <ChartCard
                            title="Revenue"
                            subtitle={`${money(revenueTotal)} billed ${periodLabel}`}
                            height={300}
                            loading={isLoading}
                            empty={isEmpty(graphs.billing, ["total"])}
                            emptyTitle="No payments in this period"
                            emptyHint="Once a company is billed, the monthly shape appears here."
                            actions={
                                <Segmented
                                    options={[
                                        { value: "type", label: "By type" },
                                        { value: "total", label: "Total" },
                                    ]}
                                    value={revenueView}
                                    onChange={setRevenueView}
                                />
                            }
                        >
                            {revenueView === "type" ? (
                                <BarSeries
                                    rows={revenueRows}
                                    series={revenueSeries}
                                    stacked
                                    formatValue={(n) => money(n)}
                                    formatAxis={(n) => moneyCompact(n)}
                                />
                            ) : (
                                <AreaSeries
                                    rows={revenueRows}
                                    series={[{ key: "total", name: "Total billed", tone: 1 }]}
                                    formatValue={(n) => money(n)}
                                    formatAxis={(n) => moneyCompact(n)}
                                    showLegend={false}
                                    showTotal={false}
                                />
                            )}
                        </ChartCard>
                    </div>

                    <ChartCard
                        title="Where revenue comes from"
                        subtitle={periodLabel}
                        height={300}
                        loading={isLoading}
                        empty={!revenueSlices.length}
                        emptyTitle="No revenue to break down"
                        emptyHint="This fills in as soon as money moves."
                        delay={80}
                    >
                        <DonutSeries
                            slices={revenueSlices}
                            formatValue={(n) => money(n)}
                            centreValue={money(revenueTotal)}
                            centreLabel="total"
                        />
                    </ChartCard>
                </div>

                {/* The shape of the customer base. None of this was on any
                    screen before - it comes from the company list, which the
                    Companies page already fetches. */}
                <SectionHeading title="Customers" hint="Who is on the platform" />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                    <ChartCard
                        title="Plan mix"
                        subtitle="How many companies on each plan"
                        height={280}
                        loading={companiesLoading}
                        empty={!plans.length}
                        emptyTitle="No companies yet"
                    >
                        <DonutSeries
                            slices={plans}
                            formatValue={count}
                            centreValue={count(standing.total)}
                            centreLabel="companies"
                        />
                    </ChartCard>

                    <ChartCard
                        title="What each plan is worth"
                        subtitle={`${money(committed)} committed each month`}
                        height={280}
                        loading={companiesLoading}
                        empty={!planValue.length}
                        emptyTitle="Nothing committed yet"
                        emptyHint="Counts active, paying companies at list price."
                        delay={70}
                    >
                        <RankedBars slices={planValue} formatValue={(n) => money(n)} />
                    </ChartCard>

                    <ChartCard
                        title="Where customers are"
                        subtitle="Companies by country"
                        height={280}
                        loading={companiesLoading}
                        /* A single bar reading "Not recorded" at full width is
                           not a distribution - it is the absence of one, and it
                           should say so instead of being drawn as data. */
                        empty={
                            !countries.length ||
                            (countries.length === 1 && countries[0].name === "Not recorded")
                        }
                        emptyTitle="No countries recorded"
                        emptyHint="Company records do not carry a country yet."
                        delay={140}
                    >
                        <RankedBars slices={countries} formatValue={count} />
                    </ChartCard>
                </div>

                {/* Usage. Both of these were being computed by the server and
                    thrown away by the old dashboard. */}
                <SectionHeading title="Usage" hint="What the platform is being used for" />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                    <ChartCard
                        title="Calls"
                        subtitle="Inbound and outbound across the platform"
                        height={260}
                        loading={isLoading}
                        empty={isEmpty(graphs.call, ["inbound", "outbound", "total"])}
                        emptyTitle="No call activity recorded"
                        emptyHint="Calls appear here once the switch has reported them."
                    >
                        <AreaSeries
                            rows={graphs.call}
                            series={activeSeries(graphs.call, CALL_SERIES)}
                            formatValue={count}
                            formatAxis={compact}
                        />
                    </ChartCard>

                    <ChartCard
                        title="Video meetings"
                        subtitle="Meetings held per month"
                        height={260}
                        loading={isLoading}
                        empty={isEmpty(graphs.meeting, ["total"])}
                        emptyTitle="No meetings recorded"
                        emptyHint="This reads from the video service."
                        delay={80}
                    >
                        <BarSeries
                            rows={graphs.meeting}
                            series={[{ key: "total", name: "Meetings", tone: 7 }]}
                            formatValue={count}
                            formatAxis={compact}
                            showLegend={false}
                            showTotal={false}
                        />
                    </ChartCard>
                </div>

                {/* The detail behind "renewals due": which accounts, and when.
                    A count tells an operator there is work; this tells them what
                    the work is. */}
                <SectionHeading title="Needs attention" hint="Accounts to act on" />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                    <div className="xl:col-span-1">
                        <ChartCard
                            title="Renewals to chase"
                            subtitle="Plans lapsing in the next 30 days"
                            height={250}
                            loading={companiesLoading}
                            empty={!renewals.length}
                            emptyTitle="Nothing lapsing this month"
                            emptyHint="Every active plan runs past the next 30 days."
                        >
                            <div className="mcm-stagger flex h-full flex-col gap-1 overflow-y-auto pr-1">
                                {renewals.map((renewal) => (
                                    <button
                                        key={renewal.uuid + renewal.date}
                                        type="button"
                                        onClick={() => navigate("/companies")}
                                        className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-grey-100"
                                    >
                                        <span
                                            className={`flex h-7 w-11 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                                                renewal.daysLeft <= 7
                                                    ? "bg-red-100 text-red"
                                                    : "bg-[#fdf0d5] text-[#a86a12]"
                                            }`}
                                        >
                                            {renewal.daysLeft}d
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-[13px] font-medium text-secondary">
                                                {renewal.name}
                                            </span>
                                            <span className="block truncate text-[11px] text-grey-600">
                                                {renewal.plan} · {renewal.date}
                                            </span>
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </ChartCard>
                    </div>

                    <div className="xl:col-span-2">
                        <ChartCard
                            title="Account standing"
                            subtitle="Every company on the platform, by plan state"
                            height={250}
                            loading={companiesLoading}
                            empty={!standing.total}
                            emptyTitle="No companies yet"
                            delay={70}
                        >
                            <RankedBars
                                slices={[
                                    { name: "Active", value: standing.active, tone: 4 },
                                    { name: "Expired", value: standing.expired, tone: 5 },
                                    { name: "On trial", value: standing.trial, tone: 3 },
                                    { name: "Renewing soon", value: standing.expiringSoon, tone: 2 },
                                    { name: "Unsettled", value: standing.paymentIssues, tone: 6 },
                                ].filter((slice) => slice.value > 0)}
                                formatValue={count}
                            />
                        </ChartCard>
                    </div>
                </div>

                {/* Growth. */}
                <SectionHeading title="Growth" hint={`Month by month, ${periodLabel}`} />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                    <ChartCard
                        title="Companies"
                        subtitle="New sign-ups and how they stand"
                        height={250}
                        loading={isLoading}
                        empty={isEmpty(graphs.company, ["total"])}
                        emptyTitle="No companies in this period"
                    >
                        <BarSeries
                            rows={trimLeadingEmpty(graphs.company, ["total"])}
                            series={activeSeries(graphs.company, COMPANY_SERIES)}
                            formatValue={count}
                            formatAxis={compact}
                        />
                    </ChartCard>

                    <ChartCard
                        title="People"
                        subtitle="Users added across all companies"
                        height={250}
                        loading={isLoading}
                        empty={isEmpty(graphs.user, ["total"])}
                        emptyTitle="No people added in this period"
                        delay={70}
                    >
                        <AreaSeries
                            rows={trimLeadingEmpty(graphs.user, ["total"])}
                            series={activeSeries(graphs.user, USER_SERIES)}
                            formatValue={count}
                            formatAxis={compact}
                        />
                    </ChartCard>

                    <ChartCard
                        title="Numbers"
                        subtitle="Added, assigned and released"
                        height={250}
                        loading={isLoading}
                        empty={isEmpty(graphs.did, ["total"])}
                        emptyTitle="No number activity in this period"
                        delay={140}
                    >
                        <BarSeries
                            rows={trimLeadingEmpty(graphs.did, ["total"])}
                            series={activeSeries(graphs.did, DID_SERIES)}
                            formatValue={count}
                            formatAxis={compact}
                        />
                    </ChartCard>
                </div>
            </div>
        </section>
    );
};

export default Dashboard;
