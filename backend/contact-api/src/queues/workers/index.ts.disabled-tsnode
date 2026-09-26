import { ContactRepository } from "@/repositories/ContactRepository";
import { createWorker } from "./createWorker";
import { NatsController } from "@/controllers/NatsController";
import secret from "@/config/secret";

// workers/index.ts
const workers: any[] = [];

async function bootstrapWorker() {
    if (!secret.REDIS_ENABLED) {
        console.log("Redis is disabled. Skipping worker bootstrap.");
        return;
    }

    if (secret.NATS_ENABLED) {
        await NatsController.connect();
    } else {
        console.log("NATS is disabled. Worker will start without NATS connection.");
    }

    workers.push(
        createWorker("ContactQueue", (job) => {
            if (job.name === "process_bulk_upsert") {
                return ContactRepository.processBulkUpsertContacts(job.data);
            }

            if (job.name === "process_v2") {
                return ContactRepository.processContactFileOptimized(job.data);
            }

            return ContactRepository.processContactFile(job.data);
        }, 3)
    );
}

bootstrapWorker();


