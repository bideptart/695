import { config } from '../config/env';

export interface PlatformAlert {
  kind: 'break_glass_used' | 'break_glass_granted' | 'impersonation_started' | 'audit_chain_break';
  message: string;
  actorUuid: string | null;
  actorEmail: string | null;
  details: Record<string, unknown>;
  at: string;
}

export type AlertSink = (alert: PlatformAlert) => Promise<void>;

const sinks: AlertSink[] = [];

export function addAlertSink(sink: AlertSink): void {
  sinks.push(sink);
}

export function clearAlertSinks(): void {
  sinks.length = 0;
}

async function webhookSink(alert: PlatformAlert): Promise<void> {
  const url = config().alertWebhookUrl;
  if (!url) return;
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(alert),
  });
}

/** Never throws: a failed alert must not turn into a failed request. */
export async function raiseAlert(alert: Omit<PlatformAlert, 'at'>): Promise<void> {
  const full: PlatformAlert = { ...alert, at: new Date().toISOString() };
  const targets = [...sinks, webhookSink];
  await Promise.all(
    targets.map(async (sink) => {
      try {
        await sink(full);
      } catch (err) {
        process.stderr.write(
          `alert sink failed: ${err instanceof Error ? err.message : String(err)}\n`,
        );
      }
    }),
  );
}
