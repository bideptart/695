//@ts-nocheck
import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const smsHistoryList = (data) => {
  return apiClient({
    method: ROUTE.SMS_HISTORY.METHOD,
    url: ROUTE.SMS_HISTORY.URL,
    data,
  });
};

export const smsCompanyList = () => {
  return apiClient({
    method: ROUTE.SMS_COMPANY_LIST.METHOD,
    url: ROUTE.SMS_COMPANY_LIST.URL,
  });
};

export const videoCompanyList = () => {
  return apiClient({
    method: ROUTE.VIDEO_COMPANY_LIST.METHOD,
    url: ROUTE.VIDEO_COMPANY_LIST.URL,
  });
};