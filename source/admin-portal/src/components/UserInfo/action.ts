//@ts-nocheck
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const getCompanyInfo = (companyUUID = null) => {
  return apiClient({
    method: ROUTE.COMPANY_INFO.METHOD,
    url: `${ROUTE.COMPANY_INFO.URL}/${companyUUID}`,
  });
};
export const companyUpsert = (data) => {
  return apiClient({
    method: ROUTE.COMPANY_UPSERT.METHOD,
    url: ROUTE.COMPANY_UPSERT.URL,
    data,
  });
};
export const companyMemberList = (data) => {
  return apiClient({
    method: ROUTE.COMPANY_MEMBER_LIST.METHOD,
    url: ROUTE.COMPANY_MEMBER_LIST.URL,
    data,
  });
};
export const customerUpsert = (data) => {
  return apiClient({
    method: ROUTE.CUSTOMER_UPSERT.METHOD,
    url: ROUTE.CUSTOMER_UPSERT.URL,
    data,
  });
};
export const callHistoryList = (data) => {
  return apiClient({
    method: ROUTE.CALL_HISTORY_LIST.METHOD,
    url: ROUTE.CALL_HISTORY_LIST.URL,
    data,
  });
};

export const getMeetings = (data) => {
  return apiClient({
    method: ROUTE.MEETINGS.METHOD,
    url: `${ROUTE.MEETINGS.URL}`,
    data,
  });
};
export const getVirtualNumbers = (data) => {
  return apiClient({
    method: ROUTE.VIRTUAL_NUMBERS.METHOD,
    url: ROUTE.VIRTUAL_NUMBERS.URL,
    data,
  });
};
export const deleteVirtualNumber = (id) => {
  return apiClient({
    method: ROUTE.VIRTUAL_NUMBER_DELETE.METHOD,
    url: `${ROUTE.VIRTUAL_NUMBER_DELETE.URL}/${id}`,
  });
};
export const getBillingInfo = (data) => {
  return apiClient({
    method: ROUTE.BILLING_INFO.METHOD,
    url: ROUTE.BILLING_INFO.URL,
    data,
  });
};
export const upsertSettings = (data) => {
  return apiClient({
    method: ROUTE.COMPANY_SETTINGS.METHOD,
    url: ROUTE.COMPANY_SETTINGS.URL,
    data,
  });
};
export const getCompaniesSites = (data) => {
  return apiClient({
    method: ROUTE.COMPANY_SITES.METHOD,
    url: ROUTE.COMPANY_SITES.URL,
    data,
  });
};
export const getAllDID = (data) => {
  return apiClient({
    method: ROUTE.GET_ALL_DID.METHOD,
    url: ROUTE.GET_ALL_DID.URL,
    data,
  });
};

export const deleteSite = (id) => {
  return apiClient({
    method: ROUTE.SITE_DELETE.METHOD,
    url: `${ROUTE.SITE_DELETE.URL}/${id}`,
  });
};
