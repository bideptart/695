import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { USER_QUERY_KEYS } from '@/constants/user-query-keys';
import { getMonitorDepartmentList, getUserList } from '@/services/api';

/*
 * What Calls & presence reads besides the socket feeds: the people in scope
 * and the departments. Kept here, apart from the page, so the Analytics menu
 * can ask for them on hover without loading the page's code.
 */

/* The same request, cache entry and cap for the KPI row and the table.
   (The request layer clamps any limit above 200 to 200.) */
const LIVE_PEOPLE = 500;

export const livePeopleQuery = {
  queryKey: ['analyticsLivePeople'] as const,
  queryFn: () => getUserList({ page: 1, limit: LIVE_PEOPLE }),
  staleTime: 60 * 1000,
};

export const phoneDepartmentsQuery = {
  queryKey: ['analyticsPhoneDepartments'] as const,
  queryFn: () => getMonitorDepartmentList(),
  staleTime: 5 * 60 * 1000,
};

const selectPeople = (res: any) => {
  const result = res?.data?.data?.result || {};
  const rows = (Array.isArray(result.rows) ? result.rows : []) as any[];
  return { rows, total: Number(result.totalItems ?? result.total ?? result.count ?? rows.length) || rows.length };
};

/**
 * The people list. When the app's people directory is already in memory (the
 * same user list, first page, same server scope) it stands in until this
 * page's own answer arrives, so the tiles and table draw at once; the
 * figures are then counted again over the page's own answer.
 */
export const useLivePeople = () => {
  const client = useQueryClient();
  return useQuery({
    ...livePeopleQuery,
    select: selectPeople,
    placeholderData: () => client.getQueryData(USER_QUERY_KEYS.directoryAll) as any,
  });
};

export const usePhoneDepartments = () =>
  useQuery({
    ...phoneDepartmentsQuery,
    select: (res: any) => (res?.data?.data?.result || []) as any[],
  });

/** Asked for from the menu, on hover or focus, before the page opens. */
export const prefetchLiveSources = (client: QueryClient) => {
  void client.prefetchQuery(livePeopleQuery);
  void client.prefetchQuery(phoneDepartmentsQuery);
};
