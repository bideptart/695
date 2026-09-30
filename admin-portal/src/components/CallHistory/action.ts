//@ts-nocheck
import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const callList = (data) => {
  return apiClient({
    method: ROUTE.CALL_HISTORY.METHOD,
    url: ROUTE.CALL_HISTORY.URL,
    data,
  });
};
