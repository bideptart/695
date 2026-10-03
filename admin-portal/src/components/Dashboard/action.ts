import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

/* The yearly series, for one company (the company's own dashboard) or, with
   `company_uuid: null`, for the platform. */
export const getDashboardStats = (data: { company_uuid: string | null }) => {
  return apiClient({
    method: ROUTE.METHOD,
    url: ROUTE.URL,
    data,
  });
};
