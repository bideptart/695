/* The back office's dashboard: the platform at a glance, for the operator.
 *
 * Headline figures, the year month by month (billing, growth, activity), the
 * plan mix, the number stock, what needs attention, and the way into the
 * screens behind them. Every figure comes from an answer of the admin API
 * (useDashboardData); one that was not sent says so in words.
 *
 * Laid out by the room the page has - the navigation beside it may be open or
 * folded - not by the width of the window:
 *   under 48rem   one column
 *   48-72rem      two: the charts across, the plan mix beside the stock
 *   72rem up      three: each chart with a card beside it, as tall as it
 */
import { useMemo } from "react";
import { Building2, Boxes, CircleDollarSign, Printer, RefreshCw, UsersRound } from "lucide-react";
import { useAccess } from "../BackOffice/useAccess";
import { Kpi } from "./parts/Kpi";
import { ActivityCard, BillingCard, GrowthCard } from "./sections/ChartCards";
import { AttentionCard, PlanMixCard, QuickLinks, StockCard } from "./sections/SideCards";
import { COMPANY_PERMISSION, FAX_PERMISSION, STOCK_PERMISSION, useDashboardData } from "./useDashboardData";
import { MONTH_NAMES, attentionItems, countText, fieldOf, moneyText, thisMonthOf, yearSoFarOf, NOT_AVAILABLE } from "./dashboard";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const timeWords = (stamp: number): string => {
  const at = new Date(stamp);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
};

/* A card beside a chart is as tall as the chart's card, and scrolls inside
   itself if it holds more: it does not make its row taller. */
const BESIDE = "@min-[72rem]/dash:h-0 @min-[72rem]/dash:min-h-full";
const CHART = "@min-[48rem]/dash:col-span-2";
/* The five headline figures: one column, then two (the last across both),
   then three over two, then five in a row. */
const THIRD = "@min-[48rem]/dash:col-span-2 @min-[80rem]/dash:col-span-1";
const HALF = "@min-[48rem]/dash:col-span-3 @min-[80rem]/dash:col-span-1";
const LAST = "@min-[30rem]/dash:col-span-2 @min-[48rem]/dash:col-span-3 @min-[80rem]/dash:col-span-1";

const Dashboard = () => {
  const data = useDashboardData();
  const { can } = useAccess();
  const { now, series, companies, plans, stock, fax } = data;
  const month = MONTH_NAMES[now.getMonth()];

  const ready = series.phase === "ready" ? series.data : null;
  const counts = companies.phase === "ready" ? companies.data : null;
  const levels = stock.phase === "ready" ? stock.data : null;

  const billingMonth = ready ? thisMonthOf(ready.billing, "total", now) : null;
  const billingYear = ready ? yearSoFarOf(ready.billing, "total") : null;
  const usersYear = ready ? yearSoFarOf(ready.users, "total") : null;
  const usersMonth = ready ? thisMonthOf(ready.users, "total", now) : null;

  const attention = useMemo(
    () =>
      attentionItems({
        companies: counts,
        runDry: levels ? levels.runDry : null,
        billing: ready ? ready.billing : null,
        now,
        money: (value) => moneyText(value),
      }),
    [counts, levels, ready, now],
  );
  const checking = [series, companies, stock].some((section) => section.phase === "loading");
  const unchecked = [
    companies.phase !== "ready" && companies.phase !== "loading" ? "companies" : null,
    series.phase !== "ready" && series.phase !== "loading" ? "payments" : null,
    stock.phase !== "ready" && stock.phase !== "loading" ? "number stock" : null,
  ].filter((what): what is string => what !== null);

  const visible = (to: string) =>
    to === "/companies" ? can(COMPANY_PERMISSION) : to === "/did-inventory" ? can(STOCK_PERMISSION) : to === "/fax-lines" ? can(FAX_PERMISSION) : true;

  /* Why a headline figure is missing, in words. */
  const why = (section: { phase: string; failure: { kind: string } | null }, what: string) => {
    if (section.phase === "loading") return "";
    if (section.phase === "refused-here" || section.failure?.kind === "refused") return `You do not have access to ${what}.`;
    if (section.failure?.kind === "needs-update") return `This server cannot send ${what} yet.`;
    if (section.phase === "failed") return `${what[0].toUpperCase()}${what.slice(1)} could not be loaded.`;
    return `The server did not send ${what}.`;
  };
  /* An empty stock list is a real nought: there are no numbers. */
  const inUse = levels ? (levels.levels.length === 0 ? 0 : levels.totals.inUse) : null;

  return (
    <section className="@container/dash min-h-full w-full min-w-0 bg-[#f4f7fb]" data-testid="dashboard">
      <div className="mx-auto flex w-full max-w-[1680px] min-w-0 flex-col gap-4 px-3 py-4 sm:gap-5 sm:px-5 sm:py-6 lg:px-6">
        {/* The heading: what this is, today, and when the figures were read. */}
        <header className="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium leading-5 text-primary-500">
              {WEEKDAYS[now.getDay()]}, {now.getDate()} {month} {now.getFullYear()}
            </div>
            <h1 className="text-[24px]! font-semibold leading-8 tracking-[-0.02em] text-secondary">Platform overview</h1>
            <div className="mt-0.5 max-w-[640px] text-[13px] leading-5 text-grey-700">
              Companies, billing, numbers and activity across every company, as the server reports them.
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {counts ? (
              <ul className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Today" data-testid="dash-today">
                {[
                  { value: counts.todayNew, words: (n: number) => `${countText(n)} new ${n === 1 ? "company" : "companies"} today` },
                  { value: counts.todayTrial, words: (n: number) => `${countText(n)} ${n === 1 ? "trial" : "trials"} started today` },
                ]
                  .filter((chip) => chip.value !== null)
                  .map((chip) => (
                    <li key={chip.words(0)} className="whitespace-nowrap rounded-full border border-[#dfe7f0] bg-white px-2.5 py-1 text-[12px] font-medium leading-4 text-grey-800">
                      {chip.words(chip.value as number)}
                    </li>
                  ))}
              </ul>
            ) : null}
            <span className="whitespace-nowrap text-[12px] text-grey-700" aria-live="polite" data-testid="dash-updated">
              {data.updatedAt ? `Updated ${timeWords(data.updatedAt)}` : "Reading…"}
            </span>
            <button
              type="button"
              onClick={data.refresh}
              disabled={data.refreshing}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#dfe7f0] bg-white px-3 text-[13px] font-medium text-secondary shadow-[0_1px_2px_rgba(16,24,40,0.05)] outline-none transition-colors hover:border-primary hover:text-primary-500 focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-wait disabled:opacity-70 motion-reduce:transition-none"
            >
              <RefreshCw className={`h-4 w-4 ${data.refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </header>

        {/* The headline figures. */}
        <div
          className="grid grid-cols-1 gap-3 @min-[30rem]/dash:grid-cols-2 @min-[48rem]/dash:grid-cols-6 @min-[80rem]/dash:grid-cols-5 sm:gap-4"
          data-testid="dash-kpis"
        >
          <Kpi
            id="companies"
            className={THIRD}
            icon={Building2}
            label="Companies"
            loading={companies.phase === "loading"}
            value={counts && counts.total !== null ? countText(counts.total) : null}
            missing={why(companies, "the company counts")}
            note={
              counts
                ? [counts.active !== null ? `${countText(counts.active)} active` : null, counts.trial !== null ? `${countText(counts.trial)} on trial` : null]
                    .filter(Boolean)
                    .join(" · ")
                : null
            }
            split={
              counts
                ? [
                    { label: "Active", value: counts.active ?? 0, colour: "#009fc9" },
                    { label: "Trial", value: counts.trial ?? 0, colour: "#9ad8ea" },
                    { label: "Expired", value: counts.expired ?? 0, colour: "#ff9500" },
                    { label: "Inactive", value: counts.inactive ?? 0, colour: "#d0d5dd" },
                  ]
                : null
            }
            to="/companies"
            linkLabel="Open Companies"
          />
          <Kpi
            id="billing"
            className={THIRD}
            icon={CircleDollarSign}
            label={`Billing in ${month}`}
            loading={series.phase === "loading"}
            value={billingMonth === null ? null : moneyText(billingMonth, true)}
            exact={billingMonth === null ? null : moneyText(billingMonth)}
            missing={why(series, "the billing figures")}
            note={billingYear === null ? null : `${moneyText(billingYear, true)} in ${now.getFullYear()} so far`}
            spark={ready && ready.billing.state === "ready" ? fieldOf(ready.billing, "total") : null}
            to="/billing"
            linkLabel="Open Payments"
          />
          <Kpi
            id="users"
            className={THIRD}
            icon={UsersRound}
            label={`New users in ${now.getFullYear()}`}
            loading={series.phase === "loading"}
            value={usersYear === null ? null : countText(usersYear)}
            missing={why(series, "the user figures")}
            note={usersMonth === null ? null : `${countText(usersMonth)} in ${month}`}
            spark={ready && ready.users.state === "ready" ? fieldOf(ready.users, "total") : null}
            to="/companies"
            linkLabel="Open Companies"
          />
          <Kpi
            id="numbers"
            className={HALF}
            icon={Boxes}
            label="Numbers in use"
            loading={stock.phase === "loading"}
            value={inUse === null ? null : countText(inUse)}
            missing={why(stock, "the number stock")}
            note={levels ? (levels.levels.length === 0 ? "No numbers in stock" : levels.totals.notInUse !== null ? `${countText(levels.totals.notInUse)} not in use` : null) : null}
            split={
              levels && levels.totals.inUse !== null && levels.totals.notInUse !== null
                ? [
                    { label: "In use", value: levels.totals.inUse, colour: "#009fc9" },
                    { label: "Free", value: levels.totals.notInUse, colour: "#9ad8ea" },
                  ]
                : null
            }
            to="/did-inventory"
            linkLabel="Open Number stock"
          />
          <Kpi
            id="fax"
            className={LAST}
            icon={Printer}
            label="Live fax lines"
            loading={fax.phase === "loading"}
            value={fax.phase === "ready" && fax.data !== null ? countText(fax.data) : null}
            missing={why(fax, "the fax lines")}
            note="Across every company"
            to="/fax-lines"
            linkLabel="Open Fax lines"
          />
        </div>

        {/* The year, and what stands beside it. */}
        <div className="grid grid-cols-1 gap-4 @min-[48rem]/dash:grid-flow-row-dense @min-[48rem]/dash:grid-cols-2 @min-[72rem]/dash:grid-cols-3 sm:gap-5" data-testid="dash-grid">
          <BillingCard section={series} now={now} className={CHART} />
          <AttentionCard items={attention} loading={checking} unchecked={unchecked} className={`@min-[48rem]/dash:col-span-2 @min-[72rem]/dash:col-span-1 ${BESIDE}`} />
          <GrowthCard section={series} now={now} className={CHART} />
          <PlanMixCard section={plans} className={BESIDE} />
          <ActivityCard section={series} now={now} className={CHART} />
          <StockCard section={stock} className={BESIDE} />
          <QuickLinks visible={visible} className="@min-[48rem]/dash:col-span-2 @min-[72rem]/dash:col-span-3" />
        </div>

        <p className="sr-only">{NOT_AVAILABLE} means the server did not send that figure; it is never shown as a nought.</p>
      </div>
    </section>
  );
};

export default Dashboard;
