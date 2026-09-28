import secret from "@/config/secret";

export const isRedisEnabled = secret.REDIS_ENABLED;

export const redisConnection: {
  host: string;
  port: number;
  password?: string;
} = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: Number(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
};

if (isRedisEnabled) {
  console.log("Redis Connection Debug:");
  console.log("Host:", redisConnection.host);
  console.log("Port:", redisConnection.port);
  console.log("Password provided?", !!redisConnection.password);
} else {
  console.log("Redis is disabled via REDIS_ENABLED=false");
}
