import { LRUCache } from 'lru-cache';
import { Connection } from "mongoose";
export type TenantConn = {
    conn: Connection;
    lastUsed: number;
    closing?: boolean;
    isPinned?: boolean;
};
export declare const tenantLRU: LRUCache<string, TenantConn, unknown>;
export declare const tenantConnections: Map<string, TenantConn>;
