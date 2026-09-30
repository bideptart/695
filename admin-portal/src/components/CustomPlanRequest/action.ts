//@ts-nocheck

import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const CustomePlanList = (data) => {
  return apiClient({
    method: ROUTE.CUSTUME_PLAN_LIST.METHOD,
    url: ROUTE.CUSTUME_PLAN_LIST.URL,
    data,
  });
};

export const sendReply = (data) => {
  return apiClient({
    method: ROUTE.SEND_REPLY.METHOD,
    url: ROUTE.SEND_REPLY.URL,
    data,
  });
};

