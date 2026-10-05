/* What the dashboard asks, and how often.
 *
 * Five requests, one per endpoint, each cached on its own: a section whose
 * answer fails says so in its own card and the rest of the page carries on.
 * They are asked through the quiet client, so a failure is drawn where the
 * figures would be - never a toast, and never a sign-out.
 *
 * A figure is kept for a minute: opening the dashboard again inside that
 * minute asks nothing, and the page never asks on its own while it is open.
 * "Refresh" asks all five again.
 *
 * A section the administrator may not see (company.view, did.view, fax.view)
 * is not asked at all.
 */
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { ask } from "../BackOffice/quietClient";
import { useAccess } from "../BackOffice/useAccess";
import { readFailure, type Failure } from "../BackOffice/failure";
import { getInventoryLevels } from "../DIDInventory/action";
import { readStockLevels, type StockLevels } from "../DIDInventory/stock";
import { getFaxLines } from "../FaxLines/action";
import { ROUTE } from "./route";
import { readCompanyCounts, readDashboardSeries, readFaxTotal, readPlanMix, type CompanyCounts, type DashboardSeries, type PlanMix } from "./dashboard";

export const DASHBOARD_KEY = "dashboard";

const KEPT = { staleTime: 60_000, gcTime: 10 * 60_000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false } as const;

export type Phase = "loading" | "ready" | "failed" | "refused-here" | "unreadable";

export interface Section<T> {
  phase: Phase;
  data: T | null;
  failure: Failure | null;
  /** Being asked again with the old figures still shown. */
  updating: boolean;
  retry: () => void;
}

export const sectionOf = <T,>(query: UseQueryResult<T | null>, allowed = true): Section<T> => {
  const retry = () => void query.refetch();
  if (!allowed) return { phase: "refused-here", data: null, failure: null, updating: false, retry };
  if (query.isPending) return { phase: "loading", data: null, failure: null, updating: false, retry };
  if (query.isError) return { phase: "failed", data: null, failure: readFailure(query.error), updating: query.isFetching, retry };
  /* An answer this screen could not find its figures in. */
  if (query.data === null || query.data === undefined) return { phase: "unreadable", data: null, failure: null, updating: query.isFetching, retry };
  return { phase: "ready", data: query.data, failure: null, updating: query.isFetching, retry };
};

export const COMPANY_PERMISSION = "company.view";
export const STOCK_PERMISSION = "did.view";
export const FAX_PERMISSION = "fax.view";

export interface DashboardData {
  now: Date;
  series: Section<DashboardSeries>;
  companies: Section<CompanyCounts>;
  plans: Section<PlanMix>;
  stock: Section<StockLevels>;
  fax: Section<number>;
  /** When the newest answer arrived (ms), or null before any. */
  updatedAt: number | null;
  refreshing: boolean;
  refresh: () => void;
}

export const useDashboardData = (): DashboardData => {
  const { can } = useAccess();
  const client = useQueryClient();
  /* One "now" per visit: every section agrees on which month it is. */
  const now = useMemo(() => new Date(), []);
  const seeCompanies = can(COMPANY_PERMISSION);
  const seeStock = can(STOCK_PERMISSION);
  const seeFax = can(FAX_PERMISSION);

  const series = useQuery({
    queryKey: [DASHBOARD_KEY, "series"],
    queryFn: () => ask({ method: ROUTE.METHOD, url: ROUTE.URL, data: { company_uuid: null } }),
    select: (body: unknown) => readDashboardSeries(body, now),
    ...KEPT,
  });
  const companies = useQuery({
    queryKey: [DASHBOARD_KEY, "companies"],
    queryFn: () => ask({ method: ROUTE.COMPANIES.METHOD, url: ROUTE.COMPANIES.URL, data: { page: 1, limit: 1 } }),
    select: readCompanyCounts,
    enabled: seeCompanies,
    ...KEPT,
  });
  const plans = useQuery({
    queryKey: [DASHBOARD_KEY, "plans"],
    queryFn: () => ask({ method: ROUTE.PLANS.METHOD, url: ROUTE.PLANS.URL, data: { page: 1, limit: 500 } }),
    select: readPlanMix,
    ...KEPT,
  });
  const stock = useQuery({
    queryKey: [DASHBOARD_KEY, "stock"],
    queryFn: getInventoryLevels,
    select: readStockLevels,
    enabled: seeStock,
    ...KEPT,
  });
  const fax = useQuery({
    queryKey: [DASHBOARD_KEY, "fax"],
    queryFn: () => getFaxLines({ state: "live", page: 1, limit: 1 }),
    select: readFaxTotal,
    enabled: seeFax,
    ...KEPT,
  });

  const refresh = useCallback(() => {
    void client.refetchQueries({ queryKey: [DASHBOARD_KEY], type: "active" });
  }, [client]);

  const stamps = [series, companies, plans, stock, fax].map((query) => query.dataUpdatedAt).filter((stamp) => stamp > 0);

  return {
    now,
    series: sectionOf(series),
    companies: sectionOf(companies, seeCompanies),
    plans: sectionOf(plans),
    stock: sectionOf(stock, seeStock),
    fax: sectionOf(fax, seeFax),
    updatedAt: stamps.length ? Math.max(...stamps) : null,
    refreshing: [series, companies, plans, stock, fax].some((query) => query.isFetching && !query.isPending),
    refresh,
  };
};
