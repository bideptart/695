import { Worker } from "bullmq";
import { Job } from "bullmq";
export declare function createWorker(queueName: string, processor: (job: Job<any>) => Promise<any>, concurrency?: number): Worker<any, any, string>;
