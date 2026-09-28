import mongoose, { Connection } from "mongoose";
//import { tenantConnections, tenantLRU } from "./tenantStore";
import { loadMainModels, loadTenantModels } from "./ModelLoader";
import { seedTenantDefaults } from "./seedTenantDefaultForDisposition";
import { tenantLRU } from "./tenantStore";
import secret from "./secret";
interface CachedConnection {
  conn: Connection;
  lastUsed: number;
  closing: boolean;
  isPinned?: boolean;
  seeded?: boolean;
}

class DatabaseManager {
  private static instance: DatabaseManager;
  private readonly MAIN_DB_KEY = "GLOBAL_MAIN_CONNECTION";

  /** Prevent duplicate parallel connections */
  private pendingConnections = new Map<string, Promise<Connection>>();

  private constructor() { }

  public static getInstance(): DatabaseManager {
    if (!DatabaseManager.instance) {
      DatabaseManager.instance = new DatabaseManager();
    }
    return DatabaseManager.instance;
  }

  /* ================= MAIN DB ================= */

  public async connectMainDB(): Promise<Connection> {
    const cached = tenantLRU.get(this.MAIN_DB_KEY) as CachedConnection | undefined;

    if (cached && cached.conn.readyState === 1 && !cached.closing) {
      cached.lastUsed = Date.now();
      return cached.conn;
    }

    if (this.pendingConnections.has(this.MAIN_DB_KEY)) {
      return this.pendingConnections.get(this.MAIN_DB_KEY)!;
    }

    const mainDbUri = secret.DB_CONNECTION_STR;
    if (!mainDbUri) {
      throw new Error(
        "Missing DB_CONNECTION_STR environment variable. Check your .env configuration."
      );
    }

    const mainDbName = secret.DB_NAME;
    if (!mainDbName) {
      throw new Error(
        "Missing DB_NAME environment variable. Check your .env configuration."
      );
    }

    const connectPromise = (async () => {
      try {
        const conn = await mongoose
          .createConnection(mainDbUri, {
            dbName: mainDbName,
            maxPoolSize: 20,
            minPoolSize: 5,
          })
          .asPromise();

        loadMainModels(conn);

        tenantLRU.set(this.MAIN_DB_KEY,
          {
            conn,
            lastUsed: Date.now(),
            closing: false,
            isPinned: true,
          },
          {
            ttl: 0,
            noDisposeOnSet: true,
          }
        );

        console.log(`Main DB connected`);
        return conn;
      } finally {
        this.pendingConnections.delete(this.MAIN_DB_KEY);
      }
    })();

    this.pendingConnections.set(this.MAIN_DB_KEY, connectPromise);
    return connectPromise;
  }

  public async getMainDB(): Promise<Connection> {
    const cached = tenantLRU.get(this.MAIN_DB_KEY) as CachedConnection | undefined;

    if (cached && cached.conn.readyState === 1 && !cached.closing) {
      cached.lastUsed = Date.now();
      return cached.conn;
    }

    console.warn("Main DB missing, reconnecting...");
    return this.connectMainDB();
  }

  public async closeMainDB(): Promise<void> {
    const cached = tenantLRU.get(this.MAIN_DB_KEY) as CachedConnection | undefined;
    if (!cached) return;

    cached.closing = true;
    await cached.conn.close(false);
    tenantLRU.delete(this.MAIN_DB_KEY);

    console.log("Main DB closed");
  }

  public async forceCloseMainDB(): Promise<void> {
    const cached = tenantLRU.get(this.MAIN_DB_KEY) as CachedConnection | undefined;
    if (!cached) return;

    cached.closing = true;
    await cached.conn.close(true);
    tenantLRU.delete(this.MAIN_DB_KEY);

    console.log("Main DB force closed");
  }

  /* ================= TENANT DB ================= */

  public async getTenantConnection(tenantDbName: string, username = secret.TENANT_DB_USERNAME, password = secret.TENANT_DB_PASSWORD): Promise<Connection> {
    if (!tenantDbName) {
      throw new Error("Tenant DB name is required");
    }

    const cached = tenantLRU.get(tenantDbName) as CachedConnection | undefined;

    if (cached && cached.conn.readyState === 1 && !cached.closing) {
      cached.lastUsed = Date.now();
      return cached.conn;
    }

    if (this.pendingConnections.has(tenantDbName)) {
      return this.pendingConnections.get(tenantDbName)!;
    }

    const connectPromise = (async () => {
      try {
        const dbProtocol = secret.TENANT_DB_HOST?.endsWith(":27017") ? "mongodb" : "mongodb+srv";
        const dbUri = `${dbProtocol}://${username}:${password}@${secret.TENANT_DB_HOST}/${tenantDbName}${secret.TENANT_DB_AUTH_SOURCE}`;
        
        const conn = await mongoose
          .createConnection(dbUri, {
            maxPoolSize: 5,
            minPoolSize: 0,
            connectTimeoutMS: 10000,
            serverSelectionTimeoutMS: 10000,
          })
          .asPromise();

        conn.on("disconnected", () => {
          const entry = tenantLRU.get(tenantDbName) as
            | CachedConnection
            | undefined;
          if (entry) entry.closing = true;
        });

        loadTenantModels(conn);
        await this.seedTenantOnce(tenantDbName, conn);

        tenantLRU.set(tenantDbName, {
          conn,
          lastUsed: Date.now(),
          closing: false,
        });

        console.log(`Tenant DB connected`);
        return conn;
      } finally {
        this.pendingConnections.delete(tenantDbName);
      }
    })();

    this.pendingConnections.set(tenantDbName, connectPromise);
    return connectPromise;
  }

  /* ================= CLOSE TENANT ================= */

  public async closeTenantConnection(tenantSlug: string): Promise<void> {
    const cached = tenantLRU.get(tenantSlug) as CachedConnection | undefined;
    if (!cached) return;

    cached.closing = true;
    await cached.conn.close(false);
    tenantLRU.delete(tenantSlug);

    console.log(`🔌 Tenant DB closed: ${tenantSlug}`);
  }

  public async closeAllConnections(): Promise<void> {
    for (const key of tenantLRU.keys()) {
      const entry = tenantLRU.get(key) as CachedConnection;
      await entry.conn.close(false);
    }
    tenantLRU.clear();
    console.log("All DB connections closed");
  }

  public async closeAllTenantsOnly(): Promise<void> {
    for (const key of tenantLRU.keys()) {
      const entry = tenantLRU.get(key) as CachedConnection;
      if (!entry.isPinned) {
        await entry.conn.close(false);
        tenantLRU.delete(key);
      }
    }
  }

  /* ================= HELPERS ================= */

  private async seedTenantOnce(
    tenantDbName: string,
    conn: Connection
  ): Promise<void> {
    const cached = tenantLRU.get(tenantDbName) as CachedConnection | undefined;
    if (cached?.seeded) return;

    await seedTenantDefaults(conn);
    if (cached) cached.seeded = true;
  }

  /* ================= STATS ================= */

  public getStats() {
    const keys = [...tenantLRU.keys()];
    return {
      mainDBInCache: tenantLRU.has(this.MAIN_DB_KEY),
      activeTenants: keys.filter(k => k !== this.MAIN_DB_KEY),
      cacheSize: tenantLRU.size,
      maxLimit: tenantLRU.max,
    };
  }
}

export default DatabaseManager;