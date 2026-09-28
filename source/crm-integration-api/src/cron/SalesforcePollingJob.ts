import cron from "node-cron";
import secret from "@/config/secret";
import { SalesforceRepository } from "@/repositories/SalesforceRepository";
import { Logger } from "@/utils/logger";

let isRunning = false;

function getCronExpression(): string {
  const minutes = Number(secret.SALESFORCE_POLL_INTERVAL_MINUTES);
  const validMinutes = Number.isFinite(minutes) && minutes >= 1 ? Math.floor(minutes) : 2;
  return `*/${validMinutes} * * * *`;
}

export function startSalesforcePollingJob(): void {
  const expression = getCronExpression();

  cron.schedule(expression, async () => {
    if (isRunning) {
      Logger.warn(
        "SalesforcePollingJob",
        "Previous poll cycle is still running; skipping this tick.",
      );
      return;
    }

    isRunning = true;
    try {
      await SalesforceRepository.pollAllOrgs();
    } catch (error: any) {
      Logger.error(
        "SalesforcePollingJob",
        `Poll cycle failed unexpectedly: ${error?.message || error}`,
      );
    } finally {
      isRunning = false;
    }
  });

  Logger.info(
    "SalesforcePollingJob",
    `Scheduled Salesforce contact polling with cron expression "${expression}".`,
  );
}
