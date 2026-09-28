import { DncRepository } from "@/repositories/DncRepository";
import { LeadRepository } from "@/repositories/LeadRepository";
import { CampaignRepository } from "@/repositories/CampaignRepository";
import { isRedisEnabled } from "@/config/redis";
import { createWorker } from "./createWorker";
import { NatsController } from "@/nats/NatsController";

// workers/index.ts
const workers: any[] = [];

export async function startWorkers(initializeNats = false) {
    if (!isRedisEnabled) {
        console.log("Workers not created because REDIS_ENABLED=false");
        return;
    }

    if (workers.length) {
        return workers;
    }

    if (initializeNats) {
        await NatsController.init(false);
    }

    workers.push(
        createWorker("DncQueue", (job) =>
            DncRepository.processDncFile(job.data), 3)
    );

    workers.push(
        createWorker("LeadQueue", (job) =>
            LeadRepository.processLeadFile(job.data), 5)
    );

    workers.push(
        createWorker("CampaignLeadAssignmentQueue", (job) =>
            CampaignRepository.processCampaignLeadAssignmentJob(job.data), 2)
    );

    workers.push(
        createWorker("CampaignAnalyticsSyncQueue", (job) =>
            CampaignRepository.processCampaignAnalyticsSyncJob(job.data), 2)
    );

    workers.push(
        createWorker("CampaignDeleteCleanupQueue", (job) =>
            CampaignRepository.processCampaignDeleteCleanupJob(job.data), 1)
    );
}

export async function stopWorkers() {
    console.log("Shutting down workers...");
    await Promise.all(workers.map(w => w.close()));
}

if (require.main === module) {
    startWorkers(true).catch((error) => {
        console.error("Failed to start workers", error);
        process.exit(1);
    });

    process.on("SIGTERM", async () => {
        await stopWorkers();
        process.exit(0);
    });
}
