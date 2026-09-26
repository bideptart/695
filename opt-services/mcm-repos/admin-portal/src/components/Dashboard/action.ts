//@ts-nocheck

import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const getDashboardStats = (data) => {
  return apiClient({
    method: ROUTE.METHOD,
    url: ROUTE.URL,
    data
  });
};
