import { useQuery } from '@tanstack/react-query';
import { siteList } from '@/services/api';

export type InviteSite = { uuid: string; name: string; country?: string; [key: string]: unknown };

/* The server pages /api/site/list 25 at a time by default (and reads `length`
   and `page` with parseInt(x, 25)), so the shared useGetSite only ever saw the
   first 25 locations. One wide page, then any further pages the answer reports;
   pages stop at 9 because "10" in base 25 reads as 25. */
const PAGE_LENGTH = '1000';
const MAX_PAGES = 9;

export const fetchAllSites = async (): Promise<InviteSite[]> => {
  const collected: InviteSite[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const res: any = await siteList({ length: PAGE_LENGTH, page: String(page) });
    const result = res?.data?.data?.result || {};
    const rows: InviteSite[] = Array.isArray(result?.rows) ? result.rows : [];
    collected.push(...rows);
    const total = Number(result?.total);
    if (!rows.length || !Number.isFinite(total) || collected.length >= total) break;
  }
  const seen = new Set<string>();
  return collected.filter((site) => {
    const id = String(site?.uuid || '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

export const useInviteSites = () =>
  useQuery({
    queryKey: ['addPeopleSites'],
    queryFn: fetchAllSites,
    staleTime: 60 * 1000,
  });
