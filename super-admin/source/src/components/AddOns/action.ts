//@ts-nocheck
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const addonList = (data) => {
  return apiClient({ method: ROUTE.LIST.METHOD, url: ROUTE.LIST.URL, data });
};

export const upsertAddon = (data) => {
  return apiClient({ method: ROUTE.UPSERT.METHOD, url: ROUTE.UPSERT.URL, data });
};

export const deleteAddon = (uuid = null) => {
  return apiClient({ method: ROUTE.DELETE.METHOD, url: `${ROUTE.DELETE.URL}/${uuid}` });
};

export const changeAddonStatus = ({ uuid = null, status = "" }) => {
  return apiClient({
    method: ROUTE.CHANGE_STATUS.METHOD,
    url: `${ROUTE.CHANGE_STATUS.URL}/${uuid}/${status}`,
  });
};
