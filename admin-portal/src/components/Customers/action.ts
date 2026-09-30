//@ts-nocheck

import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const CustomersList = (data) => {
  return apiClient({
    method: ROUTE.CUSTOMERS_LIST.METHOD,
    url: ROUTE.CUSTOMERS_LIST.URL,
    data,
  });
};
export const customerDelete = (uuid = null) => {
  return apiClient({
    method: ROUTE.DELETE_CUSTOMER.METHOD,
    url: `${ROUTE.DELETE_CUSTOMER.URL}/${uuid}`,
  });
};

export const invitedCustomerDelete = (uuid = null) => {
  return apiClient({
    method: ROUTE.INVITED_CUSTOMER_DELETE.METHOD,
    url: `${ROUTE.INVITED_CUSTOMER_DELETE.URL}/${uuid}`,
  });
};
export const invitedCustomerUpdate = (data) => {
  return apiClient({
    method: ROUTE.INVITED_CUSTOMER_UPDATE.METHOD,
    url: ROUTE.INVITED_CUSTOMER_UPDATE.URL,
    data,
  });
};
export const customerUpdate = (data) => {
  return apiClient({
    method: ROUTE.UPDATE_CUSTOMER.METHOD,
    url: ROUTE.UPDATE_CUSTOMER.URL,
    data,
  });
};

export const InvitedList = (data) => {
  return apiClient({
    method: ROUTE.INVITED_LIST.METHOD,
    url: ROUTE.INVITED_LIST.URL,
    data,
  });
};

export const upsertCustomer = (data) => {
  return apiClient({
    method: ROUTE.UPSERT_CUSTOMER.METHOD,
    url: ROUTE.UPSERT_CUSTOMER.URL,
    data,
  });
};
export const insertRate = (data) => {
  return apiClient({
    method: ROUTE.INSERT_RATE.METHOD,
    url: ROUTE.INSERT_RATE.URL,
    data,
  });
};
export const customerInfo = (id) => {
  return apiClient({
    method: ROUTE.CUSTOMER_INFO.METHOD,
    url: `${ROUTE.CUSTOMER_INFO.URL}/${id}`,
  });
};
