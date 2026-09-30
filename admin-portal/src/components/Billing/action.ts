//@ts-nocheck

import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const BillingList = (data) => {
  return apiClient({
    method: ROUTE.BILLING_LIST.METHOD,
    url: ROUTE.BILLING_LIST.URL,
    data,
  });
};

export const deleteBilling = (id = null) => {
    return apiClient({
      method: ROUTE.DELETE_BILLING.METHOD,
      url: `${ROUTE.DELETE_BILLING.URL}/${id}`,
    });
  };

export const BillingInfo = () => {
    return apiClient({
      method: ROUTE.BILLING_INFO.METHOD,
      url: ROUTE.BILLING_INFO.URL,
    });
  };
  