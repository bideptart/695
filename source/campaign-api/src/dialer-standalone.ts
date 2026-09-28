/**
 * Soak-test entry: runs only the dialer engine (no HTTP, no NATS request
 * handlers) against the real database and event bus, in dry-run mode, for a
 * bounded time. Used to prove the engine reads agents, leads and switch
 * events and pushes live boards, without placing a single call.
 *
 *   SOAK_MS=60000 node dialer-standalone.js   (from /var/www/prod/campaign-api so .env loads)
 */
import DatabaseManager from "@/config/DatabaseManager";
import { NatsController } from "@/nats/NatsController";
import { DialerEngine } from "@/services/dialer/DialerEngine";

process.env.DIALER_DRY_RUN = "true";
process.env.DIALER_ENGINE_ENABLED = "true";

(async () => {
    await DatabaseManager.getInstance().getMainDB();
    await NatsController.init(false);
    await DialerEngine.start();
    const soakMs = Number(process.env.SOAK_MS) || 60000;
    console.log(`[soak] dry-run engine up for ${soakMs} ms`);
    setTimeout(() => {
        for (const board of DialerEngine.snapshotsForCompany("*")) console.log(JSON.stringify(board));
        console.log("[soak] done");
        process.exit(0);
    }, soakMs);
})().catch((error) => {
    console.error("[soak] failed", error);
    process.exit(1);
});
