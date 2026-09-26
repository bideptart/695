import { Connection } from "mongoose";
type TenantRegistryItem = {
    modelName: string;
    register: (conn: Connection) => void;
};
export declare const tenantModelRegistry: TenantRegistryItem[];
export declare const registerTenantModels: (conn: Connection) => boolean;
export {};
