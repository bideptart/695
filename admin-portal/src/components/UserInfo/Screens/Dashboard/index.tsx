/* One company's year, month by month: what it was billed, how its users and
 * numbers grew, and its meetings and calls - drawn with the main Dashboard's
 * own cards, from the same request the page always made (POST
 * admin/dashboard with this company's uuid).
 *
 * The answer is kept per company, so another company's figures are never
 * shown while this one's are asked. A failure is said in the card, in words.
 * A month that has not come yet is not drawn as a nought.
 */
import { useMemo } from "react";
import { useOutletContext } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ask } from "../../../BackOffice/quietClient";
import { idInPath } from "../../../BackOffice/words";
import { readDashboardSeries } from "../../../Dashboard/dashboard";
import { ROUTE } from "../../../Dashboard/route";
import { sectionOf } from "../../../Dashboard/useDashboardData";
import { CardLink } from "../../../Dashboard/parts/Card";
import { ActivityCard, BillingCard, GrowthCard } from "../../../Dashboard/sections/ChartCards";

const KEPT = { staleTime: 60_000, gcTime: 10 * 60_000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false } as const;

const Dashboard = () => {
  const { companyUUID } = useOutletContext<{ companyUUID: string }>();
  const now = useMemo(() => new Date(), []);
  const query = useQuery({
    queryKey: ["companyDashboard", companyUUID],
    queryFn: () => ask({ method: ROUTE.METHOD, url: ROUTE.URL, data: { company_uuid: companyUUID } }),
    select: (body: unknown) => readDashboardSeries(body, now),
    enabled: Boolean(companyUUID),
    ...KEPT,
  });
  const series = sectionOf(query);

  return (
    <section className="@container/cdash flex min-h-0 min-w-0 flex-col overflow-y-auto border-0 bg-transparent" data-testid="company-dashboard">
      <div className="grid min-w-0 grid-cols-1 gap-3 @min-[56rem]/cdash:grid-cols-2 sm:gap-4">
        <BillingCard
          section={series}
          now={now}
          className="@min-[56rem]/cdash:col-span-2"
          action={<CardLink to={`/company-info/${idInPath(companyUUID)}/top-up-billing`}>Bills</CardLink>}
        />
        <GrowthCard section={series} now={now} only={["users", "numbers"]} />
        <ActivityCard section={series} now={now} />
      </div>
    </section>
  );
};

export default Dashboard;
