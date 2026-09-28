// queues/index.ts
import { Queue } from "bullmq";
import { redisConnection } from "@/config/redis";
import secret from "@/config/secret";

type QueueAdd = Queue["add"];

const disabledQueue = {
  add: (async () => {
    throw new Error(
      "Redis queue is disabled. Set REDIS_ENABLED=true to enable background jobs."
    );
  }) as QueueAdd,
};

export const Queues = {
  CONTACT: secret.REDIS_ENABLED
    ? new Queue("ContactQueue", { connection: redisConnection })
    : disabledQueue,
};
