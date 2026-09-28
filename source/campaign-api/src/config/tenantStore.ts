import { LRUCache } from 'lru-cache'; 
import { Connection } from "mongoose";

export type TenantConn = {
  conn: Connection;
  lastUsed: number;
  closing?: boolean;
  isPinned?: boolean;
};

// 2. Instantiate using new LRUCache instead of new LRU
export const tenantLRU = new LRUCache<string, TenantConn>({
  max: 100,
  ttl: 1000 * 60 * 60,
  updateAgeOnGet: true,

  dispose: (value, key, reason) => {
    console.log(`Disposing connection for ${key}. Reason: ${reason}`);

    if (value.isPinned) {
      console.warn(`Warning: Pinned connection ${key} is being disposed!`);
    }

    value.closing = true;
    value.conn.close(false)
      .then(() => {
        console.log(`Connection ${key} closed successfully.`);
      })
      .catch((err) => {
        console.error(`Error closing connection ${key}:`, err);
      });
  },
});

export const tenantConnections: Map<string, TenantConn> = new Map();
