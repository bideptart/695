/* The three cards drawn from the yearly series: billing, growth (companies,
 * users, numbers) and activity (meetings, calls). Each is the same height in
 * every state, so a row of cards never jumps.
 */
import { useState, type ReactNode } from "react";
import { Activity, BadgeDollarSign, TrendingUp } from "lucide-react";
import { StateNotice } from "../../BackOffice/Notice";
import { Bone, CardLink, DashCard } from "../parts/Card";
import { sectionState } from "../parts/sectionState";
import Segmented from "../parts/Segmented";
import TrendChart, { ChartLegend, type ChartSeries } from "../parts/TrendChart";
import {
  CALLS_STAND_IN,
  MONTHS,
  MONTH_NAMES,
  SERIES_NOT_SENT,
  billingGroups,
  countText,
  fieldOf,
  moneyText,
  thisMonthOf,
  yearSoFarOf,
  type DashboardSeries,
  type Series,
  type SeriesKey,
} from "../dashboard";
import type { Section } from "../useDashboardData";

export const CHART_HEIGHT = 228;

/* Our palette only (src/index.css): primary #009fc9, primary-900 #005f80,
   primary-800 #00b8e1, blue-800 #4e5ba6, blue-900 #363f72, green-300, red. */
const COLOUR = {
  primary: "#009fc9",
  deep: "#005f80",
  indigo: "#4e5ba6",
  navy: "#363f72",
  green: "#17b26a",
  red: "#d92d20",
  grey: "#d0d5dd",
};

const count = (value: number) => countText(value);
const shortCount = (value: number) => countText(value, true);
const money = (value: number) => moneyText(value);
const shortMoney = (value: number) => moneyText(value, true);

/* ---- the frame every chart sits in ------------------------------------------------ */

const Figure = ({ label, value, testId }: { label: string; value: string | null; testId?: string }) => (
  <div className="min-w-0">
    <div className="truncate text-[11.5px] font-medium uppercase tracking-[0.06em] text-grey-700">{label}</div>
    <div className={`truncate tabular-nums ${value === null ? "text-[14px] font-medium leading-7 text-grey-700" : "text-[20px] font-semibold leading-7 tracking-[-0.01em] text-secondary"}`} data-testid={testId}>
      {value ?? "Not available"}
    </div>
  </div>
);

const ChartSkeleton = () => (
  <div className="flex min-h-0 flex-1 flex-col gap-3">
    <div className="flex gap-8">
      <div>
        <Bone className="mb-2 h-2.5 w-20" />
        <Bone className="h-6 w-28" />
      </div>
      <div>
        <Bone className="mb-2 h-2.5 w-16" />
        <Bone className="h-6 w-20" />
      </div>
    </div>
    <Bone className="h-3 w-48" />
    <div className="flex flex-1 items-end gap-[3%] px-8 pb-7" style={{ minHeight: CHART_HEIGHT }} aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <span key={index} className="block flex-1 animate-pulse rounded-t-md bg-[#eef1f5] motion-reduce:animate-none" style={{ height: `${28 + ((index * 37) % 55)}%` }} />
      ))}
    </div>
  </div>
);

/** A card's body for one series: its figures, its legend and its chart - or why there are none. */
const SeriesBody = ({
  section,
  pick,
  figures,
  chart,
  label,
  testId,
  now,
}: {
  section: Section<DashboardSeries>;
  now: Date;
  pick: SeriesKey;
  figures: (series: Series) => { label: string; value: string | null }[];
  chart: (series: Series) => { series: ChartSeries[]; format: (value: number) => string; axis: (value: number) => string };
  label: (series: Series) => string;
  testId: string;
}) => {
  const waiting = sectionState(section, { what: "the yearly figures", skeleton: <ChartSkeleton /> });
  if (waiting) return <div className="flex min-h-0 flex-1 flex-col justify-center">{waiting}</div>;
  const series = section.data![pick];
  if (series.state !== "ready") {
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-center" data-testid={`${testId}-missing`}>
        <StateNotice tone={series.state === "stand-in" ? "update" : "empty"} title="Not available" compact>
          {series.state === "stand-in" ? CALLS_STAND_IN : SERIES_NOT_SENT}
        </StateNotice>
      </div>
    );
  }
  const drawn = chart(series);
  const happened = series.months.map((month) => month.happened);
  const current = series.year === now.getFullYear() ? now.getMonth() : null;
  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 ${section.updating ? "opacity-70" : ""}`}>
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <div className="flex min-w-0 flex-wrap gap-x-8 gap-y-2">
          {figures(series).map((figure, index) => (
            <Figure key={figure.label} label={figure.label} value={figure.value} testId={`${testId}-figure-${index}`} />
          ))}
        </div>
      </div>
      <ChartLegend series={drawn.series} />
      <TrendChart
        label={label(series)}
        months={MONTHS}
        happened={happened}
        current={current}
        year={series.year}
        series={drawn.series}
        format={drawn.format}
        axisFormat={drawn.axis}
        height={CHART_HEIGHT}
        testId={`${testId}-chart`}
      />
    </div>
  );
};

const monthName = (now: Date) => MONTH_NAMES[now.getMonth()];

/* ---- billing ------------------------------------------------------------------------ */

/* `action` replaces the link to Payments (a company's own dashboard links to its own bills). */
export const BillingCard = ({ section, now, className = "", action }: { section: Section<DashboardSeries>; now: Date; className?: string; action?: ReactNode }) => {
  const year = section.data?.billing.year ?? now.getFullYear();
  return (
    <DashCard
      id="billing"
      icon={BadgeDollarSign}
      title="Billing"
      subtitle={`${year}, month by month · every billing record, whatever its status`}
      action={action ?? <CardLink to="/billing">Payments</CardLink>}
      className={className}
    >
      <SeriesBody
        section={section}
        now={now}
        pick="billing"
        testId="billing"
        label={(series) => `Billing by month in ${series.year}, by type`}
        figures={(series) => {
          const year = yearSoFarOf(series, "total");
          const month = thisMonthOf(series, "total", now);
          const failed = yearSoFarOf(series, "failed_payment");
          return [
            { label: `${series.year} so far`, value: year === null ? null : money(year) },
            { label: `In ${monthName(now)}`, value: month === null ? null : money(month) },
            { label: "Failed this year", value: failed === null ? null : money(failed) },
          ];
        }}
        chart={(series) => {
          const groups = billingGroups(series);
          const colours: Record<string, string> = { plans: COLOUR.deep, numbers: COLOUR.primary, topups: COLOUR.indigo, storage: COLOUR.navy, other: COLOUR.grey };
          return {
            series: [
              ...groups.map((group) => ({ key: group.key, name: group.name, color: colours[group.key], kind: "bar" as const, values: group.values })),
              { key: "failed", name: "Failed", color: COLOUR.red, kind: "line" as const, values: fieldOf(series, "failed_payment") },
            ],
            format: money,
            axis: shortMoney,
          };
        }}
      />
    </DashCard>
  );
};

/* ---- growth ------------------------------------------------------------------------- */

export type GrowthKey = "companies" | "users" | "numbers";

const GROWTH: Record<GrowthKey, { tab: string; figures: (series: Series, now: Date) => { label: string; value: string | null }[]; chart: (series: Series) => ChartSeries[]; label: string }> = {
  companies: {
    tab: "Companies",
    label: "New companies by month, and where they stand now",
    figures: (series, now) => {
      const year = yearSoFarOf(series, "total");
      const month = thisMonthOf(series, "total", now);
      return [
        { label: `Signed up in ${series.year}`, value: year === null ? null : count(year) },
        { label: `In ${monthName(now)}`, value: month === null ? null : count(month) },
      ];
    },
    chart: (series) => [
      { key: "total", name: "Signed up", color: COLOUR.primary, kind: "bar", values: fieldOf(series, "total") },
      { key: "active", name: "Active now", color: COLOUR.green, kind: "line", values: fieldOf(series, "active") },
      { key: "expired", name: "Expired now", color: COLOUR.red, kind: "line", values: fieldOf(series, "expired") },
    ],
  },
  users: {
    tab: "Users",
    label: "New users by month, and how many of them are active now",
    figures: (series, now) => {
      const year = yearSoFarOf(series, "total");
      const month = thisMonthOf(series, "total", now);
      return [
        { label: `Added in ${series.year}`, value: year === null ? null : count(year) },
        { label: `In ${monthName(now)}`, value: month === null ? null : count(month) },
      ];
    },
    chart: (series) => [
      { key: "total", name: "Added", color: COLOUR.primary, kind: "bar", values: fieldOf(series, "total") },
      { key: "active", name: "Active now", color: COLOUR.green, kind: "line", values: fieldOf(series, "active") },
    ],
  },
  numbers: {
    tab: "Numbers",
    label: "Numbers added to accounts by month",
    figures: (series, now) => {
      const year = yearSoFarOf(series, "total");
      const month = thisMonthOf(series, "total", now);
      return [
        { label: `Added in ${series.year}`, value: year === null ? null : count(year) },
        { label: `In ${monthName(now)}`, value: month === null ? null : count(month) },
      ];
    },
    chart: (series) => [
      { key: "total", name: "Added", color: COLOUR.primary, kind: "bar", values: fieldOf(series, "total") },
      { key: "purchase", name: "On a user", color: COLOUR.deep, kind: "line", values: fieldOf(series, "purchase") },
      { key: "release", name: "Released since", color: COLOUR.indigo, kind: "line", values: fieldOf(series, "release") },
    ],
  },
};

/* `only` limits the tabs (one company has no companies to grow); the first is shown first. */
export const GrowthCard = ({ section, now, className = "", only }: { section: Section<DashboardSeries>; now: Date; className?: string; only?: GrowthKey[] }) => {
  const keys = only && only.length ? only : (Object.keys(GROWTH) as GrowthKey[]);
  const [pick, setPick] = useState<GrowthKey>(keys[0]);
  const panel = "dash-growth-panel";
  const shown = GROWTH[pick];
  return (
    <DashCard
      id="growth"
      icon={TrendingUp}
      title="Growth"
      subtitle={`${section.data?.companies.year ?? now.getFullYear()}, month by month`}
      action={
        <Segmented
          label="What the growth chart shows"
          panelId={panel}
          value={pick}
          onChange={setPick}
          options={keys.map((key) => ({ key, label: GROWTH[key].tab }))}
        />
      }
      className={className}
    >
      <div id={panel} role="tabpanel" aria-labelledby={`${panel}-tab-${pick}`} className="flex min-h-0 flex-1 flex-col">
        <SeriesBody
          section={section}
          now={now}
          pick={pick}
          testId={`growth-${pick}`}
          label={() => shown.label}
          figures={(series) => shown.figures(series, now)}
          chart={(series) => ({ series: shown.chart(series), format: count, axis: shortCount })}
        />
      </div>
    </DashCard>
  );
};

/* ---- activity ----------------------------------------------------------------------- */

type ActivityKey = "meetings" | "calls";

export const ActivityCard = ({ section, now, className = "" }: { section: Section<DashboardSeries>; now: Date; className?: string }) => {
  const [pick, setPick] = useState<ActivityKey>("meetings");
  const panel = "dash-activity-panel";
  const words: Record<ActivityKey, { tab: string; noun: string; chart: (series: Series) => ChartSeries[] }> = {
    meetings: {
      tab: "Meetings",
      noun: "Meetings",
      chart: (series) => [
        { key: "total", name: "Meetings", color: COLOUR.primary, kind: "bar", values: fieldOf(series, "total") },
        { key: "scheduled", name: "Scheduled", color: COLOUR.deep, kind: "line", values: fieldOf(series, "scheduled") },
        { key: "instants", name: "Instant", color: COLOUR.indigo, kind: "line", values: fieldOf(series, "instants") },
      ],
    },
    calls: {
      tab: "Calls",
      noun: "Calls",
      chart: (series) => [
        { key: "total", name: "Calls", color: COLOUR.primary, kind: "bar", values: fieldOf(series, "total") },
        { key: "inbound", name: "Inbound", color: COLOUR.deep, kind: "line", values: fieldOf(series, "inbound") },
        { key: "outbound", name: "Outbound", color: COLOUR.indigo, kind: "line", values: fieldOf(series, "outbound") },
      ],
    },
  };
  const shown = words[pick];
  return (
    <DashCard
      id="activity"
      icon={Activity}
      title="Activity"
      subtitle={`${section.data?.meetings.year ?? now.getFullYear()}, month by month`}
      action={
        <Segmented
          label="What the activity chart shows"
          panelId={panel}
          value={pick}
          onChange={setPick}
          options={(Object.keys(words) as ActivityKey[]).map((key) => ({ key, label: words[key].tab }))}
        />
      }
      className={className}
    >
      <div id={panel} role="tabpanel" aria-labelledby={`${panel}-tab-${pick}`} className="flex min-h-0 flex-1 flex-col">
        <SeriesBody
          section={section}
          now={now}
          pick={pick}
          testId={`activity-${pick}`}
          label={(series) => `${shown.noun} by month in ${series.year}`}
          figures={(series) => {
            const year = yearSoFarOf(series, "total");
            const month = thisMonthOf(series, "total", now);
            return [
              { label: `${series.year} so far`, value: year === null ? null : count(year) },
              { label: `In ${monthName(now)}`, value: month === null ? null : count(month) },
            ];
          }}
          chart={(series) => ({ series: shown.chart(series), format: count, axis: shortCount })}
        />
      </div>
    </DashCard>
  );
};

