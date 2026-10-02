/* Every plan, read once and shared by the screens that describe plans: the
 * Plans list, the Pricing page view, the plan picker in the Add-ons form and
 * in a company's plan change.
 *
 * EVERY plan, not a page of them: the Pricing page view has to lay all of
 * them out, and the Add-ons form's table is only safe to save when it knows
 * every plan. The server's list is paged, so the pages are read until the
 * total it reports has arrived.
 *
 * The query key starts with "planList", so the invalidation every plan save,
 * status change and delete already does refreshes this too.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlanList } from "../Plans/action";
import { idOf, planState, type PlanState } from "@/lib/planState";

const PAGE = 200;
/* A stop for a server that keeps answering full pages: 200 x 25 plans. */
const MOST_PAGES = 25;

/** `{ rows, total }` out of one answer of `POST admin/plan/list`. */
export const readPlanPage = (answer: unknown): { rows: Record<string, unknown>[]; total: number | null } => {
  const result = (answer as { data?: { result?: { rows?: unknown; total?: unknown } } } | null | undefined)?.data?.result;
  const rows = Array.isArray(result?.rows) ? (result.rows as Record<string, unknown>[]) : [];
  const total = typeof result?.total === "number" && Number.isFinite(result.total) ? result.total : null;
  return { rows, total };
};

export const fetchAllPlans = async (): Promise<Record<string, unknown>[]> => {
  const all: Record<string, unknown>[] = [];
  for (let page = 1; page <= MOST_PAGES; page += 1) {
    const { rows, total } = readPlanPage(await PlanList({ page, limit: PAGE }));
    all.push(...rows);
    if (!rows.length || rows.length < PAGE || (total !== null && all.length >= total)) break;
  }
  /* A plan answered on two pages (the list is ordered by creation time, and
     one may be created between two requests) is one plan. */
  const seen = new Set<string>();
  return all.filter((row) => {
    /* An id is an opaque key: compared as the exact string it came as. */
    const uuid = idOf(row?.uuid);
    if (!uuid || seen.has(uuid)) return false;
    seen.add(uuid);
    return true;
  });
};

export const ALL_PLANS_KEY = ["planList", "all"] as const;

export interface AllPlans {
  /* The rows as the server sent them. */
  rows: Record<string, unknown>[];
  /* The same, described: see lib/planState. */
  plans: PlanState[];
  /* "loading" until the first answer, "failed" when there is none to show. */
  status: "ready" | "loading" | "failed";
  error: unknown;
  isFetching: boolean;
  refetch: () => void;
}

export const useAllPlans = (): AllPlans => {
  const query = useQuery({ queryKey: ALL_PLANS_KEY, queryFn: fetchAllPlans, retry: false });
  const rows = useMemo(() => (Array.isArray(query.data) ? query.data : []), [query.data]);
  const plans = useMemo(() => rows.map(planState), [rows]);
  const status: AllPlans["status"] = query.data ? "ready" : query.isError ? "failed" : "loading";
  return { rows, plans, status, error: query.error, isFetching: query.isFetching, refetch: () => void query.refetch() };
};
