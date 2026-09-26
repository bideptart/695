import secret from "../config/secret";

export const redisConnection: { host: string; port: number; password?: string } = {
    host: secret.REDIS_HOST || "127.0.0.1",
    port: Number(secret.REDIS_PORT) || 6379,
    password: secret.REDIS_PASSWORD || undefined
};

