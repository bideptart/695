// import Redis from 'ioredis';


// const redisHelper = new Redis({
//     host: process.env.REDIS_HOST || '127.0.0.1',
//     port: Number(process.env.REDIS_PORT) || 6379,
//     password: process.env.REDIS_PASSWORD,
//     lazyConnect: true,
//     enableOfflineQueue: false,
// });

// // For example, connect to Redis and log connection events
// redisHelper.on('connect', () => {
// });

// redisHelper.on('error', (error) => {
//     console.error('Redis connection error:', error);
// });


// let redisConnectionPromise: Promise<void> | null = null;

// export const setCache = async (key: string, value: string, expireTime?: number): Promise<object | null | string> => {
//     await redisHelper.set(key, value);

//     if (expireTime) {
//         await redisHelper.expire(key, expireTime); // Set expiration if specified
//     }
//     return value;
// }

// // TypeScript function to retrieve data from Redis
// export const getCachedData = async (key: string): Promise<string | null> => {
//     const data = await redisHelper.get(key);
//     return data;
// }

// export const setGetCache = async (key: string, cb: Function, expiry: number): Promise<object | null | string> => {
//     try {
//         const result = await redisHelper.exists(key);
//         if (result) {
//             return await getCachedData(key);
//         } else {
//             let getValue = await cb();
//             return setCache(key, getValue, expiry);
//         }
//     } catch (error) {
//         console.error('Error checking if key exists:', error);
//         return null;
//     }
// }

// export const delCache = async (keys: string[]): Promise<number | null> => {
//   try {
//     if (!keys || keys.length === 0) {
//       return 0;
//     }

//     const deletedCount = await redisHelper.del(...keys);
//     return deletedCount; // number of keys deleted
//   } catch (error) {
//     console.error("Error deleting cache keys:", error);
//     return null;
//   }
// };

// export const ensureRedisConnection = async (): Promise<void> => {
//     if (redisHelper.status === "ready" || redisHelper.status === "connect") {
//         return;
//     }

//     if (redisHelper.status === "connecting" && redisConnectionPromise) {
//         await redisConnectionPromise;
//         return;
//     }

//     if (!redisConnectionPromise) {
//         redisConnectionPromise = redisHelper.connect().finally(() => {
//             redisConnectionPromise = null;
//         });
//     }

//     await redisConnectionPromise;
// };
