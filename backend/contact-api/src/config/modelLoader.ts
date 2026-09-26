import { Connection } from "mongoose";
import { registerMainModels } from "./mainModelRegistry";
import { registerTenantModels } from "./tenantModelRegistry";

export const loadMainModels = (conn: Connection): void => {
  registerMainModels(conn);
};

export const loadTenantModels = (conn: Connection): void => {
  registerTenantModels(conn);
};

export const ensureMainModels = loadMainModels;
export const ensureTenantModels = loadTenantModels;
