/* One company's overview.
 *
 * The same four measures as the platform dashboard, scoped to a single company,
 * and built from the same primitives so the two read alike - an operator moving
 * from the platform view into a company should not have to relearn the page.
 *
 * The old version was four CanvasJS charts in grey boxes with no numbers, and it
 * drew a full year of flat zeroes for any company that signed up in July. The
 * rules in lib/series.ts fix that here for the same reason they fix it there.
 */

import { useMemo } from "react";
import { useOutletContext } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, PhoneCall, Users, Video } from "lucide-react";
import { getDashboardStats } from "../../../Dashboard/action";
import StatCard from "../../../ui/StatCard";
import ChartCard from "../../../ui/ChartCard";
import { AreaSeries, BarSeries } from "../../../ui/Charts";
import { compact, count, money, moneyCompact } from "../../../../lib/format";
import {
    activeSeries,
    isEmpty,
    movement,
    spark,
    total,
    trimLeadingEmpty,
    type MonthRow,
    type SeriesSpec,
} from "../../../../lib/series";

const rowsOf = (graph: any): MonthRow[] => {
    if (Array.isArray(graph)) return graph as MonthRow[];
    if (Array.isArray(graph?.data)) return graph.data as MonthRow[];
    return [];
};

const MEMBER_SERIES: SeriesSpec[] = [
    { key: "total", name: "Added", tone: 2 },
    { key: "active", name: "Active", tone: 4 },
    { key: "inactive", name: "Inactive", tone: 8 },
    { key: "expired", name: "Expired", tone: 5 },
];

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

const CALL_SERIES: SeriesSpec[] = [
    { key: "inbound", name: "Inbound", tone: 1 },
    { key: "outbound", name: "Outbound", tone: 3 },
];

const Dashboard = () => {
    const { companyUUID } = useOutletContext<{ companyUUID: string }>();

    const { data, isLoading } = useQuery({
        /* Keyed on the company, or opening a second one shows the first one's
           figures until the request lands. */
        queryKey: ["getDashboardStats", companyUUID],
        queryFn: () => getDashboardStats({ company_uuid: companyUUID }),
    });

    const result = (data as any)?.data?.result;

    const graphs = useMemo(
        () => ({
            user: rowsOf(result?.userGraph),
            billing: rowsOf(result?.billingGraph),
            meeting: rowsOf(result?.meetingGraph),
            call: rowsOf(result?.callGraph),
        }),
        [result],
    );

    const revenueSeries = useMemo(
        () => activeSeries(graphs.billing, REVENUE_SERIES),
        [graphs.billing],
    );

    return (
        <section className="flex h-full w-[calc(100%_-_13rem)] flex-col gap-4 overflow-y-auto rounded-lg bg-canvas p-3">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <StatCard
                    label="People"
                    value={total(graphs.user, "total")}
                    format={count}
                    movement={movement(graphs.user, "total")}
                    spark={spark(graphs.user, "total")}
                    icon={<Users className="h-4 w-4" />}
                    tone={2}
                    caption={`${count(total(graphs.user, "active"))} active`}
                    loading={isLoading}
                />
                <StatCard
                    label="Billed"
                    value={total(graphs.billing, "total")}
                    format={(n) => money(n)}
                    movement={movement(graphs.billing, "total")}
                    spark={spark(graphs.billing, "total")}
                    icon={<CreditCard className="h-4 w-4" />}
                    tone={4}
                    caption="This year"
                    loading={isLoading}
                    delay={60}
                />
                <StatCard
                    label="Calls"
                    value={total(graphs.call, "total")}
                    format={count}
                    movement={movement(graphs.call, "total")}
                    spark={spark(graphs.call, "total")}
                    icon={<PhoneCall className="h-4 w-4" />}
                    tone={1}
                    caption="Inbound and outbound"
                    loading={isLoading}
                    delay={120}
                />
                <StatCard
                    label="Meetings"
                    value={total(graphs.meeting, "total")}
                    format={count}
                    movement={movement(graphs.meeting, "total")}
                    spark={spark(graphs.meeting, "total")}
                    icon={<Video className="h-4 w-4" />}
                    tone={7}
                    caption="Video meetings held"
                    loading={isLoading}
                    delay={180}
                />
            </div>

            <div className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
                <ChartCard
                    title="People"
                    subtitle="Members added to this company"
                    height={250}
                    loading={isLoading}
                    empty={isEmpty(graphs.user, ["total"])}
                    emptyTitle="Nobody added yet"
                >
                    <AreaSeries
                        rows={trimLeadingEmpty(graphs.user, ["total"])}
                        series={activeSeries(graphs.user, MEMBER_SERIES)}
                        formatValue={count}
                        formatAxis={compact}
                    />
                </ChartCard>

                <ChartCard
                    title="Revenue"
                    subtitle={`${money(total(graphs.billing, "total"))} billed this year`}
                    height={250}
                    loading={isLoading}
                    empty={isEmpty(graphs.billing, ["total"])}
                    emptyTitle="Nothing billed yet"
                    emptyHint="Charges appear here as soon as this company is billed."
                    delay={70}
                >
                    <BarSeries
                        rows={trimLeadingEmpty(graphs.billing, ["total"])}
                        series={revenueSeries}
                        stacked
                        formatValue={(n) => money(n)}
                        formatAxis={(n) => moneyCompact(n)}
                    />
                </ChartCard>

                <ChartCard
                    title="Calls"
                    subtitle="Inbound and outbound"
                    height={250}
                    loading={isLoading}
                    empty={isEmpty(graphs.call, ["inbound", "outbound", "total"])}
                    emptyTitle="No calls recorded"
                    delay={140}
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
                    height={250}
                    loading={isLoading}
                    empty={isEmpty(graphs.meeting, ["total"])}
                    emptyTitle="No meetings recorded"
                    delay={210}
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
        </section>
    );
};

export default Dashboard;
