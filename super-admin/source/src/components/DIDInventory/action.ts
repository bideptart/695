//@ts-nocheck
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

/** Stock counts per country, type and state. */
export const getInventoryLevels = () =>
  apiClient({ method: ROUTE.LEVELS.METHOD, url: ROUTE.LEVELS.URL });

/** The numbers themselves, paged and filterable. */
export const getInventoryList = (params) =>
  apiClient({ method: ROUTE.LIST.METHOD, url: ROUTE.LIST.URL, params });
