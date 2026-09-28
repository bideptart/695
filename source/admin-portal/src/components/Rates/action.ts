//@ts-nocheck
import { apiClient, apiClientDup } from "@/services/axios/apiInstance";
import { ADMIN_RATE } from "./route";

export const insertRates = (data) => {
  return apiClient({
    method: ADMIN_RATE.INSERT.METHOD,
    url: ADMIN_RATE.INSERT.URL,
    data,
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
};
export const updateRates = (data) => {
  return apiClient({
    method: ADMIN_RATE.UPDATE.METHOD,
    url: `${ADMIN_RATE.UPDATE.URL}/${data.uuid}`,
    data,
  });
};

export const ratesList = (data) => {
  return apiClient({
    method: ADMIN_RATE.LIST.METHOD,
    url: ADMIN_RATE.LIST.URL,
    data,
  });
};
export const carrierList = (data) => {
  return apiClientDup({
    method: ADMIN_RATE.CAREER_LIST.METHOD,
    url: ADMIN_RATE.CAREER_LIST.URL,
    data,
  });
};

export const didRatesList = () => {
  return apiClient({
    method: ADMIN_RATE.DID_LIST.METHOD,
    url: ADMIN_RATE.DID_LIST.URL,
  });
};

export const deleteRate = (data = null) => {
  return apiClient({
    method: ADMIN_RATE.DELETE_RATE.METHOD,
    url: `${ADMIN_RATE.DELETE_RATE.URL}/${data}`,
  });
};
export const deleteDid = (uuid = null) => {
  return apiClient({
    method: ADMIN_RATE.DELETE_DID.METHOD,
    url: `${ADMIN_RATE.DELETE_DID.URL}/${uuid}`,
  });
};
export const countriesList = (payload = {}) => {
  return apiClient({
    method: ADMIN_RATE.COUNTRY_LIST.METH0D,
    url: `${ADMIN_RATE.COUNTRY_LIST.URL}?search=${payload?.search ?? ""}&uuid=${
      payload?.uuid ?? ""
    }`,
  });
};
export const networkList = (data) => {
  return apiClient({
    method: ADMIN_RATE.NETWORK_LIST.METHOD,
    url: ADMIN_RATE.NETWORK_LIST.URL,
    data,
  });
};

export const destinationList = (data) => {
  return apiClient({
    method: ADMIN_RATE.DESTINATION_LIST.METHOD,
    url: ADMIN_RATE.DESTINATION_LIST.URL,
    data,
  });
};

export const insertDIDRate = (data) => {
  return apiClient({
    method: ADMIN_RATE.DID_RATE_INSERT.METHOD,
    url: ADMIN_RATE.DID_RATE_INSERT.URL,
    data,
  });
};
export const editDIDRate = (data) => {
  return apiClient({
    method: ADMIN_RATE.DID_RATE_EDIT.METHOD,
    url: ADMIN_RATE.DID_RATE_EDIT.URL,
    data,
  });
};
export const deleteDIDRateDetails = (data) => {
  return apiClient({
    method: ADMIN_RATE.DID_RATE_DETAILS_DELETE.METHOD,
    url: ADMIN_RATE.DID_RATE_DETAILS_DELETE.URL,
    data,
  });
};
export const deleteCallRateDetails = (data) => {
  return apiClient({
    method: ADMIN_RATE.DID_RATE_DETAILS_DELETE.METHOD,
    url: ADMIN_RATE.DID_RATE_DETAILS_DELETE.URL,
    data,
  });
};
export const deleteCallRateDestination = ({id,service}) => {
  
  return apiClient({
    method: ADMIN_RATE.DID_CALL_RATE_DETAILS_DELETE.METHOD,
    url: ADMIN_RATE.DID_CALL_RATE_DETAILS_DELETE.URL+"/"+id+"?service="+service,
  });
};

export const DIDRateDetails = (data) => {
  return apiClient({
    method: ADMIN_RATE.DID_RATE_DETAIL.METHOD,
    url: ADMIN_RATE.DID_RATE_DETAIL.URL,
    data,
  });
};


export const updateRatesMultiple = (data) => {
  return apiClient({
    method: ADMIN_RATE.UPDATE_RATES.METHOD,
    url: ADMIN_RATE.UPDATE_RATES.URL,
    data,
  });
};
