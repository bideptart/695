import { apiClient } from "@/services/axios/apiInstance";
import { ask } from "../BackOffice/quietClient";
import { ROUTE } from "./route";

export const PlanInfo = (uuid: string = "") => {
  return apiClient({
    method: ROUTE.PLAN_INFO.METHOD,
    url: `${ROUTE.PLAN_INFO.URL}${uuid}`,
  });
};

/* The two below go through the quiet client: on a company's Plan Details a
   server that lacks the overview, or refuses it, is a state of the page and
   not a toast over it. */

export const getCompanyOverview = (companyUuid: string) =>
  ask({ method: ROUTE.COMPANY_OVERVIEW.METHOD, url: ROUTE.COMPANY_OVERVIEW.URL, data: { company_uuid: companyUuid } });

export const getCompanyHistory = (companyUuid: string) =>
  ask({ method: ROUTE.COMPANY_HISTORY.METHOD, url: `${ROUTE.COMPANY_HISTORY.URL}/${encodeURIComponent(companyUuid)}` });
