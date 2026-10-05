//@ts-nocheck
import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const PlanList = (data) => {
  return apiClient({
    method: ROUTE.PLAN_LIST.METHOD,
    url: ROUTE.PLAN_LIST.URL,
    data,
  });
};
export const settingsPlanList = (data) => {
  return apiClient({
    method: ROUTE.PLAN_LIST.METHOD,
    url: ROUTE.PLAN_LIST.URL,
    data,
  });
};
export const updatePlanStatus = ({ id = null, status = "" }) => {
  return apiClient({
    method: ROUTE.UPDATE_PLAN_STATUS.METHOD,
    url: `${ROUTE.UPDATE_PLAN_STATUS.URL}/${id}/${status}`,
  });
};

// export const deletePlan = (id = null) => {
//   return apiClient({
//     method: ROUTE.DELETE_PLAN.METHOD,
//     url: `${ROUTE.DELETE_PLAN.URL}/${id}`,
//   });
// };
export const deletePlan = (id = null) => {
  return apiClient({
    method: ROUTE.DELETE_PLAN.METHOD,
    url: `${ROUTE.DELETE_PLAN.URL}/${id}`,
  });
};

export const createPlan = (data) => {
  return apiClient({
    method: ROUTE.CREATE_PLAN.METHOD,
    url: ROUTE.CREATE_PLAN.URL,
    data,
  });
};
export const updatePlan = (data) => {
  return apiClient({
    method: ROUTE.UPDATE_PLAN.METHOD,
    url: ROUTE.UPDATE_PLAN.URL,
    data,
  });
};
export const upsertPlan = (data) => {
  return apiClient({
    method: ROUTE.UPSERT_PLAN.METHOD,
    url: ROUTE.UPSERT_PLAN.URL,
    data,
  });
};

export const countryList = () => {
  return apiClient({
    method: ROUTE.COUNTRY_LIST.METHOD,
    url: ROUTE.COUNTRY_LIST.URL,
  });
};
export const addFeatures = (data) => {
  return apiClient({
    // baseURL: "https://qa.mycountrymobile.com:8443/api",
    method: ROUTE.ADD_FEATURES.METHOD,
    url: ROUTE.ADD_FEATURES.URL,
    data,
  });
};


export const updateRoleAccessFeatures = (data) => {
  return apiClient({
    method: ROUTE.UPDATE_ROLE_FEATURES.METHOD,
    url: ROUTE.UPDATE_ROLE_FEATURES.URL,
    data,
  });
};


export const checkRates = (data) => {
  return apiClient({
    method: ROUTE.CHECK_RATES.METHOD,
    url: ROUTE.CHECK_RATES.URL,
    data,
  });
};

