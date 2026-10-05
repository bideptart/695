//@ts-nocheck

import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const getCarrier = (data) => {
  return apiClient({
    method: ROUTE.GET.METHOD,
    url: ROUTE.GET.URL,
    data,
  });
};

export const deleteCarrier = (id = null) => {
  return apiClient({
    method: ROUTE.DELETE.METHOD,
    url: `${ROUTE.DELETE.URL}/${id}`,
  });
};

export const upsertCarrier = (data) => {
  return apiClient({
    method: ROUTE.UPSERT.METHOD,
    url: ROUTE.UPSERT.URL,
    data,
  });
};

export const insertCarrier = (data) => {
  return apiClient({
    method: ROUTE.CREATE.METHOD,
    url: ROUTE.CREATE.URL,
    data,
  });
};
export const updateCarrier = (data) => {
  return apiClient({
    method: ROUTE.UPDATE.METHOD,
    url: ROUTE.UPDATE.URL,
    data,
  });
};
