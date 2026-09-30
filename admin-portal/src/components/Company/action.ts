//@ts-nocheck

import conf from "../../conf";
import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const getList = (data) => {
  return apiClient({
    method: ROUTE.LIST.METHOD,
    url: ROUTE.LIST.URL,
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
export const BillingList = () => {
  return apiClient({
    method: ROUTE.BILLING_INFO.METHOD,
    url: ROUTE.BILLING_INFO.URL,
  });
};
export const createCompany = (data) => {
  return apiClient({
    method: ROUTE.CREATE_COMPANY.METHOD,
    url: ROUTE.CREATE_COMPANY.URL,
    data,
  });
};

export const assignDIDNumber = (data) => {
  return apiClient({
    method: ROUTE.ASSIGN_DID_NUMBER.METHOD,
    url: ROUTE.ASSIGN_DID_NUMBER.URL,
    data,
  });
};
export const LoginUser = ({ baseURL, uuid }) => {
  return apiClient({
    method: ROUTE.LOGIN_USER.METHOD,
    url: `${ROUTE.LOGIN_USER.URL}/${uuid}`,
    baseURL
  });
};

export const calculateTax = (data) => {
  return apiClient({
    method: ROUTE.CALCULATE_TAX.METHOD,
    url: ROUTE.CALCULATE_TAX.URL,
    data,
  });
};
