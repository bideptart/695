import { Connection } from "mongoose";
declare class DatabaseManager {
    private static instance;
    private readonly TENANT_IDLE_TTL_MS;
    private readonly TENANT_CLEANUP_INTERVAL_MS;
    private mainBaseConnection?;
    private tenantBaseConnection?;
    private pendingMainBaseConnection?;
    private pendingTenantBaseConnection?;
    private tenantLastAccess;
    private tenantCleanupTimer?;
    private tenantCleanupRunning;
    private constructor();
    static getInstance(): DatabaseManager;
    connectDB(): Promise<Connection>;
    getMainDB(): Promise<Connection>;
    getTenantDB(tenantDbName: string): Promise<Connection>;
    closeAllConnections(): Promise<void>;
    private connectMainBaseDB;
    private connectTenantBaseDB;
    private getMainConnectionString;
    private getTenantConnectionString;
    private resolveMainDbName;
    private startTenantCleanupLoop;
    private cleanupIdleTenantDbs;
}
export default DatabaseManager;
