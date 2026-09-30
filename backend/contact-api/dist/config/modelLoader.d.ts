import { Connection } from "mongoose";
export declare const loadMainModels: (conn: Connection) => void;
export declare const loadTenantModels: (conn: Connection) => void;
export declare const ensureMainModels: (conn: Connection) => void;
export declare const ensureTenantModels: (conn: Connection) => void;
