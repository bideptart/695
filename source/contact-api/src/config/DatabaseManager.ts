import mongoose, { Connection } from "mongoose";
import { ensureMainModels, ensureTenantModels } from "./modelLoader";
import secret from "./secret";

class DatabaseManager {
    private static instance: DatabaseManager;
    private readonly TENANT_IDLE_TTL_MS = 30 * 60 * 1000;
    private readonly TENANT_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

    private mainBaseConnection?: Connection;
    private tenantBaseConnection?: Connection;
    private pendingMainBaseConnection?: Promise<Connection>;
    private pendingTenantBaseConnection?: Promise<Connection>;
    private tenantLastAccess = new Map<string, number>();
    private tenantCleanupTimer?: NodeJS.Timeout;
    private tenantCleanupRunning = false;

    private constructor() { }

    public static getInstance(): DatabaseManager {
        if (!DatabaseManager.instance) {
            DatabaseManager.instance = new DatabaseManager();
        }
        return DatabaseManager.instance;
    }

    public async connectDB(): Promise<Connection> {
        return this.connectMainBaseDB();
    }

    public async getMainDB(): Promise<Connection> {
        const mainBaseConn = await this.connectMainBaseDB();
        const mainDbName = this.resolveMainDbName(mainBaseConn);
        const mainConn = mainBaseConn.useDb(mainDbName, { useCache: true });

        ensureMainModels(mainConn);

        return mainConn;
    }

    public async getTenantDB(tenantDbName: string): Promise<Connection> {
        if (!tenantDbName?.trim()) {
            throw new Error("Tenant DB name is required");
        }

        const tenantBaseConn = await this.connectTenantBaseDB();
        this.startTenantCleanupLoop();

        const normalizedTenantDbName = tenantDbName.trim();

        const tenantConn = tenantBaseConn.useDb(normalizedTenantDbName, {
            useCache: true,
        });

        this.tenantLastAccess.set(normalizedTenantDbName, Date.now());
        ensureTenantModels(tenantConn);

        return tenantConn;
    }

    public async closeAllConnections(): Promise<void> {
        if (this.tenantCleanupTimer) {
            clearInterval(this.tenantCleanupTimer);
            this.tenantCleanupTimer = undefined;
        }

        this.tenantLastAccess.clear();

        const uniqueConnections = new Set<Connection>();
        if (this.mainBaseConnection) uniqueConnections.add(this.mainBaseConnection);
        if (this.tenantBaseConnection) uniqueConnections.add(this.tenantBaseConnection);

        const connectionsToClose = [...uniqueConnections];

        this.mainBaseConnection = undefined;
        this.tenantBaseConnection = undefined;
        this.pendingMainBaseConnection = undefined;
        this.pendingTenantBaseConnection = undefined;

        const closeResults = await Promise.allSettled(
            connectionsToClose.map((conn) => conn.close(false)),
        );

        closeResults.forEach((result, index) => {
            if (result.status === "rejected") {
                const failedConnName = connectionsToClose[index]?.name || "unknown";
                console.error(
                    `Failed to close MongoDB connection (${failedConnName}):`,
                    result.reason,
                );
            }
        });

        console.log("MongoDB connections closed");
    }

    private async connectMainBaseDB(): Promise<Connection> {
        if (this.mainBaseConnection?.readyState === 1) {
            return this.mainBaseConnection;
        }

        if (this.pendingMainBaseConnection) {
            return this.pendingMainBaseConnection;
        }

        const mainConnectionString = this.getMainConnectionString();

        this.pendingMainBaseConnection = mongoose
            .createConnection(mainConnectionString, {
                maxPoolSize: 100,
                minPoolSize: 5,
            })
            .asPromise()
            .then((conn) => {
                this.mainBaseConnection = conn;
                console.log("MongoDB main base connection established");
                return conn;
            })
            .finally(() => {
                this.pendingMainBaseConnection = undefined;
            });

        return this.pendingMainBaseConnection;
    }

    private async connectTenantBaseDB(): Promise<Connection> {
        const mainConnectionString = this.getMainConnectionString();
        const tenantConnectionString = this.getTenantConnectionString();

        if (tenantConnectionString === mainConnectionString) {
            return this.connectMainBaseDB();
        }

        if (this.tenantBaseConnection?.readyState === 1) {
            return this.tenantBaseConnection;
        }

        if (this.pendingTenantBaseConnection) {
            return this.pendingTenantBaseConnection;
        }

        const tenantBaseConnection = mongoose.createConnection(tenantConnectionString, {
            maxPoolSize: 100,
            minPoolSize: 5,
            connectTimeoutMS: 10000,
            serverSelectionTimeoutMS: 10000,
        });

        tenantBaseConnection.on("connected", () => {
            console.log("MongoDB tenant base connection established");
        });

        tenantBaseConnection.on("error", (err) => {
            console.error("MongoDB tenant base connection error:", err);
        });

        this.pendingTenantBaseConnection = tenantBaseConnection
            .asPromise()
            .then((conn) => {
                this.tenantBaseConnection = conn;
                return conn;
            })
            .finally(() => {
                this.pendingTenantBaseConnection = undefined;
            });

        return this.pendingTenantBaseConnection;
    }

    private getMainConnectionString(): string {
        const mainConnectionString = secret.DB_CONNECTION_STR?.trim() || secret.MAIN_DB_URI?.trim();
        if (!mainConnectionString) {
            throw new Error("DB_CONNECTION_STR or MAIN_DB_URI is required");
        }

        return mainConnectionString;
    }

    private getTenantConnectionString(): string {
        const tenantDbHost = secret.TENANT_DB_HOST?.trim();
        const tenantDbUsername = secret.TENANT_DB_USERNAME?.trim();
        const tenantDbPassword = secret.TENANT_DB_PASSWORD?.trim();

        if (tenantDbHost) {
            if (!tenantDbUsername || !tenantDbPassword) {
                throw new Error("TENANT_DB_USERNAME and TENANT_DB_PASSWORD are required when TENANT_DB_HOST is set");
            }

            const uriScheme = tenantDbHost.endsWith(":27017") ? "mongodb" : "mongodb+srv";
            const encodedUsername = encodeURIComponent(tenantDbUsername);
            const encodedPassword = encodeURIComponent(tenantDbPassword);

            // Use admin as base DB and switch per-tenant via useDb(...).
            return `${uriScheme}://${encodedUsername}:${encodedPassword}@${tenantDbHost}/admin?authSource=admin`;
        }

        return secret.TENANT_DB_CONNECTION_STR?.trim() || this.getMainConnectionString();
    }

    private resolveMainDbName(baseConn: Connection): string {
        const envDbName = secret.DB_NAME?.trim();
        return envDbName || baseConn.name;
    }

    private startTenantCleanupLoop(): void {
        if (this.tenantCleanupTimer) return;

        this.tenantCleanupTimer = setInterval(() => {
            void this.cleanupIdleTenantDbs();
        }, this.TENANT_CLEANUP_INTERVAL_MS);

        this.tenantCleanupTimer.unref?.();
    }

    private async cleanupIdleTenantDbs(): Promise<void> {
        if (this.tenantCleanupRunning) return;
        this.tenantCleanupRunning = true;

        try {
            const baseConn = this.tenantBaseConnection || this.mainBaseConnection;
            if (!baseConn || baseConn.readyState !== 1) return;

            const removableConn = baseConn as Connection & {
                removeDb?: (name: string) => void;
                otherDbs?: Array<{ name?: string }>;
            };

            if (typeof removableConn.removeDb !== "function") {
                return;
            }

            const now = Date.now();

            for (const [tenantDbName, lastAccess] of this.tenantLastAccess.entries()) {
                if (now - lastAccess < this.TENANT_IDLE_TTL_MS) {
                    continue;
                }

                const tenantConnectionExists = removableConn.otherDbs?.some(
                    (connection) => connection.name === tenantDbName,
                );

                if (!tenantConnectionExists) {
                    this.tenantLastAccess.delete(tenantDbName);
                    continue;
                }

                try {
                    removableConn.removeDb(tenantDbName);
                    this.tenantLastAccess.delete(tenantDbName);
                } catch (error) {
                    const stillExists = removableConn.otherDbs?.some(
                        (connection) => connection.name === tenantDbName,
                    );

                    if (!stillExists) {
                        this.tenantLastAccess.delete(tenantDbName);
                        continue;
                    }

                    console.error(`🚀 ~ DatabaseManager ~ cleanupIdleTenantDbs ~ error ${tenantDbName}: `, error);
                }
            }
        } finally {
            this.tenantCleanupRunning = false;
        }
    }
}

export default DatabaseManager;
