import { Connection } from "mongoose";
declare class DatabaseManager {
    private static instance;
    private readonly MAIN_DB_KEY;
    /** Prevent duplicate parallel connections */
    private pendingConnections;
    private constructor();
    static getInstance(): DatabaseManager;
    connectMainDB(): Promise<Connection>;
    getMainDB(): Promise<Connection>;
    closeMainDB(): Promise<void>;
    forceCloseMainDB(): Promise<void>;
    getTenantConnection(tenantDbName: string, username?: string, password?: string): Promise<Connection>;
    closeTenantConnection(tenantSlug: string): Promise<void>;
    closeAllConnections(): Promise<void>;
    closeAllTenantsOnly(): Promise<void>;
    private seedTenantOnce;
    getStats(): {
        mainDBInCache: boolean;
        activeTenants: string[];
        cacheSize: number;
        maxLimit: number;
    };
}
export default DatabaseManager;
