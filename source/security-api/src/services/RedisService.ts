import { createClient } from "redis";
import secret from "@/config/secret";

type RedisJsonValue = Record<string, any> | null;

export class RedisService {
  private static client: ReturnType<typeof createClient> | null = null;
  private static initialized = false;

  public static isEnabled(): boolean {
    return secret.REDIS_ENABLED;
  }

  public static isRequired(): boolean {
    return secret.REDIS_REQUIRED;
  }

  public static getKeyPrefix(): string {
    return secret.REDIS_KEY_PREFIX || "security_alerts:";
  }

  public static buildKey(...parts: Array<string | number | null | undefined>): string {
    const normalizedParts = parts
      .map((item) => String(item ?? "").trim())
      .filter(Boolean)
      .map((item) => item.replace(/\s+/g, "_"));

    return `${this.getKeyPrefix()}${normalizedParts.join(":")}`;
  }

  public static async initialize() {
    if (!this.isEnabled() || this.initialized) {
      return;
    }

    try {
      const client = createClient(this.getClientOptions());
      client.on("error", (error) => {
        console.error("[RedisService] redis error", error);
      });

      await client.connect();
      this.client = client;
      this.initialized = true;
      console.info("[RedisService] connected");
    } catch (error) {
      this.client = null;
      this.initialized = false;
      console.error("[RedisService] failed to connect", error);

      if (this.isRequired()) {
        throw error;
      }
    }
  }

  public static async disconnect() {
    if (!this.client) {
      return;
    }

    await this.client.quit().catch(() => undefined);
    this.client = null;
    this.initialized = false;
  }

  public static async incrementCounter(key: string, ttlSeconds: number, incrementBy = 1) {
    const client = this.getClient();
    if (!client) {
      return incrementBy;
    }

    const nextValue = await client.incrBy(key, incrementBy);
    if (nextValue === incrementBy) {
      await client.expire(key, ttlSeconds);
    }

    return nextValue;
  }

  public static async setJson(
    key: string,
    value: Record<string, any>,
    ttlSeconds?: number,
  ) {
    const client = this.getClient();
    if (!client) {
      return;
    }

    const serializedValue = JSON.stringify(value);
    if (ttlSeconds && ttlSeconds > 0) {
      await client.set(key, serializedValue, { EX: ttlSeconds });
      return;
    }

    await client.set(key, serializedValue);
  }

  public static async getJson<T extends RedisJsonValue>(key: string): Promise<T> {
    const client = this.getClient();
    if (!client) {
      return null as T;
    }

    const value = await client.get(key);
    if (!value) {
      return null as T;
    }

    try {
      return JSON.parse(value) as T;
    } catch (_error) {
      return null as T;
    }
  }

  public static async deleteKey(key: string) {
    const client = this.getClient();
    if (!client) {
      return;
    }

    await client.del(key);
  }

  private static getClient() {
    if (!this.isEnabled()) {
      return null;
    }

    if (!this.client && this.isRequired()) {
      throw new Error("Redis client is not connected");
    }

    return this.client;
  }

  private static getClientOptions() {
    if (secret.REDIS_URL) {
      const redisUrl = new URL(secret.REDIS_URL);
      const hasUrlCredentials = Boolean(redisUrl.username || redisUrl.password);

      return {
        url: secret.REDIS_URL,
        username: hasUrlCredentials ? undefined : secret.REDIS_USERNAME || undefined,
        password: hasUrlCredentials ? undefined : secret.REDIS_PASSWORD || undefined,
        socket: secret.REDIS_TLS
          ? {
              tls: true,
              rejectUnauthorized: false,
            }
          : undefined,
      };
    }

    return {
      socket: {
        host: secret.REDIS_HOST || "127.0.0.1",
        port: secret.REDIS_PORT || 6379,
        tls: secret.REDIS_TLS
          ? true
          : undefined,
        rejectUnauthorized: false,
      },
      username: secret.REDIS_USERNAME || undefined,
      password: secret.REDIS_PASSWORD || undefined,
      database: secret.REDIS_DB || 0,
    };
  }
}
