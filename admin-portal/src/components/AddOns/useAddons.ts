/* Every add-on of the catalogue, with its stored per-plan settings: read once
 * and shared by the Add-ons list and the form.
 *
 * The form reads it again when it opens, and Save waits for that answer - the
 * server replaces an add-on's whole set of per-plan settings with what it is
 * sent, so the form must start from what is stored now, not from a row the
 * list fetched some time ago.
 *
 * The query key starts with "addonList", so the invalidation every save and
 * status change already does refreshes this too.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { addonList } from "../PlanPicker/typed";

/* The catalogue is a short list (the validator allows a position up to 999). */
const MOST = 1000;

export const readAddonRows = (answer: unknown): Record<string, unknown>[] => {
  const rows = (answer as { data?: { result?: { rows?: unknown } } } | null | undefined)?.data?.result?.rows;
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
};

export const ALL_ADDONS_KEY = ["addonList", "all"] as const;

export interface AllAddons {
  rows: Record<string, unknown>[];
  status: "ready" | "loading" | "failed";
  error: unknown;
  isFetching: boolean;
  /* When the rows in hand were answered (ms), and whether the latest read
     failed - which it can with older rows still in hand. */
  updatedAt: number;
  lastReadFailed: boolean;
  refetch: () => void;
}

/** Every add-on, as stored now. */
export const fetchAllAddons = async (): Promise<Record<string, unknown>[]> => readAddonRows(await addonList({ page: 1, limit: MOST }));

export const useAllAddons = (options: { freshOnMount?: boolean } = {}): AllAddons => {
  const query = useQuery({
    queryKey: ALL_ADDONS_KEY,
    queryFn: fetchAllAddons,
    retry: false,
    /* The form asks for a fresh read every time it opens. */
    ...(options.freshOnMount ? { refetchOnMount: "always" as const, staleTime: 0 } : {}),
  });
  const rows = useMemo(() => (Array.isArray(query.data) ? query.data : []), [query.data]);
  const status: AllAddons["status"] = query.data ? "ready" : query.isError ? "failed" : "loading";
  return { rows, status, error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, lastReadFailed: query.isError, refetch: () => void query.refetch() };
};
