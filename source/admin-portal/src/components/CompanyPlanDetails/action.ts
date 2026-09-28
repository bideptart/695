import { apiClient, apiClientDup } from "@/services/axios/apiInstance";
import { ROUTE } from "./route";

export const PlanInfo = (uuid: string = "") => {
  return apiClient({
    method: ROUTE.PLAN_INFO.METHOD,
    url: `${ROUTE.PLAN_INFO.URL}${uuid}`,
  });
};
