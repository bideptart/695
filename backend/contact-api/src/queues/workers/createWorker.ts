import { Worker } from "bullmq";
import { redisConnection } from "@/config/redis";
import { Job } from "bullmq";


export function createWorker(
    queueName: string,
    processor: (job: Job<any>) => Promise<any>,
    concurrency = 1
) {
    const worker = new Worker(
        queueName,
        async (job) => {
            return processor(job);
        },
        {
            connection: redisConnection,
            limiter: {
                max: 10,
                duration: 1000,
            },
            concurrency,
        }
    );

    worker.on("failed", (job, err) =>
        console.error(`[${queueName}] Job ${job?.id} failed`, err)
    );

    return worker;
}
