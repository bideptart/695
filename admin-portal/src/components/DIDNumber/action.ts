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

export const getReleasedList = (data) => {
  return apiClient({
    method: ROUTE.RELEASED_LIST.METHOD,
    url: ROUTE.RELEASED_LIST.URL,
    data,
  });
};

export const deleteBilling = (id = null) => {
  return apiClient({
    method: ROUTE.DELETE_BILLING.METHOD,
    url: `${ROUTE.DELETE_BILLING.URL}/${id}`,
  });
};
export const deleteDIDNumber = (id = null) => {
  return apiClient({
    method: ROUTE.DELETE_DID.METHOD,
    url: `${ROUTE.DELETE_DID.URL}/${id}`,
  });
};
export const activateDeactivateUserCompany = (data) => {
  return apiClient({
    method: ROUTE.DEACTIVATE_ACTIVATE.METHOD,
    url: `${ROUTE.DEACTIVATE_ACTIVATE.URL}`,
    data,
  });
};
export const activateDeactivateDID = (data) => {
  return apiClient({
    method: ROUTE.ACTIVATE_DEACTIVATE_DID.METHOD,
    url: `${ROUTE.ACTIVATE_DEACTIVATE_DID.URL}`,
    data,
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

export const isPackageExists = (data) => {
  return apiClient({
    method: ROUTE.IS_PACKAGE_EXISTS.METHOD,
    url: ROUTE.IS_PACKAGE_EXISTS.URL,
    data,
  });
};

export const LoginUser = (uuid) => {
  return apiClient({
    method: ROUTE.LOGIN_USER.METHOD,
    url: `${ROUTE.LOGIN_USER.URL}/${uuid}`,
  });
};

//NEW DID COUNTRY APIS
export const createDIDCountry = (data) => {
  return apiClient({
    method: ROUTE.ADD_COUNTRY_DID.METHOD,
    url: ROUTE.ADD_COUNTRY_DID.URL,
    data,
  });
};

export const GetAllCountryJson = () => {
  return apiClientDup({
    method: ROUTE.GET_ALL_COUNTRY_JSON.METHOD,
    url: ROUTE.GET_ALL_COUNTRY_JSON.URL,
  });
};

export const getDIDCountryList = (data) => {
  const requestData = {
    ...data,
    sort_dir: 'ASC',
    sort_col: 'country_name'
  };

  return apiClient({
    method: ROUTE.DID_COUNTRY_LIST.METHOD,
    url: ROUTE.DID_COUNTRY_LIST.URL,
    data: requestData
  });
};
export const updateDidCountryStatus = (data) => {
  return apiClient({
    method: ROUTE.UPDATE_DID_COUNTRY_STATUS.METHOD,
    url: ROUTE.UPDATE_DID_COUNTRY_STATUS.URL,
    data
  });
};

export const deleteDIDCountry = (data) => {
  return apiClient({
    method: ROUTE.DELETE_DID_COUNTRY.METHOD,
    url: ROUTE.DELETE_DID_COUNTRY.URL + `/${data}`,
  });
};

//new apis for DID cost

export const createDIDPackage = (data) => {
  return apiClient({
    method: ROUTE.CREATE_DID_PACKAGE.METHOD,
    url: ROUTE.CREATE_DID_PACKAGE.URL,
    data,
  });
};
export const updateDIDPackage = (data) => {
  const { uuid, ...rest } = data;
  return apiClient({
    method: ROUTE.UPDATE_DID_PACKAGE.METHOD,
    url: `${ROUTE.UPDATE_DID_PACKAGE.URL}/${uuid}`,
    data: { ...rest },
  });
};
export const DIDPackageList = (data) => {
  return apiClient({
    method: ROUTE.DID_PACKAGE_LIST.METHOD,
    url: ROUTE.DID_PACKAGE_LIST.URL,
    data,
  });
};

export const activateDIDPackage = (data) => {
  const { uuid, status } = data;
  return apiClient({
    method: ROUTE.ACTIVATE_DID_PACKAGE.METHOD,
    url: `${ROUTE.ACTIVATE_DID_PACKAGE.URL}/${uuid}`,
    data: { status },
  });
};

export const validatePackageAgainestCountry = (iso: string) => {
  return apiClientDup({
    method: ROUTE.VALIDATE_DID_TYPE_WITH_COUNTRY.METHOD,
    url: `${ROUTE.VALIDATE_DID_TYPE_WITH_COUNTRY.URL}?country_iso=${iso}`,
  });
};

export const buyDIDNumber = (data: any) => {
  return apiClient({
    method: ROUTE.BUY_DID_NUMBER.METHOD,
    url: ROUTE.BUY_DID_NUMBER.URL,
    data,
  });
};

export const getCompanyList = (data: any) => {
  return apiClient({
    method: ROUTE.COMPANY_LIST.METHOD,
    url: ROUTE.COMPANY_LIST.URL,
    data,
  });
};

export const assignDIDToUser = (data: any) => {
  return apiClient({
    method: ROUTE.ASSIGN_DID.METHOD,
    url: ROUTE.ASSIGN_DID.URL,
    data,
  });
};
