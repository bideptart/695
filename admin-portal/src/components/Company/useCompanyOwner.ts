/* Who holds the account: the company's earliest user, asked once and kept a
 * minute - the Manage drawer (CompanyIdentity) and the company's own pages
 * (UserInfo/Layout/CompanyHeader) share this one answer.
 */
import { useQuery } from "@tanstack/react-query";
import { ask } from "../BackOffice/quietClient";
import { ROUTE as INFO_ROUTE } from "../UserInfo/route";
import { earliestUserAsk, readOwner } from "./companyIdentity";

const KEPT = { staleTime: 60_000, gcTime: 5 * 60_000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false } as const;

export const useCompanyOwner = (uuid: string | null) =>
  useQuery({
    queryKey: ["companyIdentity", "owner", uuid],
    queryFn: () => ask({ method: INFO_ROUTE.COMPANY_MEMBER_LIST.METHOD, url: INFO_ROUTE.COMPANY_MEMBER_LIST.URL, data: earliestUserAsk(uuid as string) }),
    select: readOwner,
    enabled: uuid !== null && uuid !== "",
    ...KEPT,
  });
