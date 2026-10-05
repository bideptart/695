import { ask } from "../BackOffice/quietClient";
import { ROUTE } from "./route";
import { inventoryListParams, type InventoryListFilters } from "./stock";

/* Asked through the quiet client: a refusal or a server that lacks a route is
   a state the screen draws where the list would be, not a toast over it. */

/** Stock counts per country, type and region. */
export const getInventoryLevels = () => ask({ method: ROUTE.LEVELS.METHOD, url: ROUTE.LEVELS.URL });

/** The numbers themselves, paged and filterable. */
export const getInventoryList = (filters: InventoryListFilters) =>
  ask({ method: ROUTE.LIST.METHOD, url: ROUTE.LIST.URL, params: inventoryListParams(filters) });
