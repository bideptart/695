// Notifications for the dunning ladder.
//
// NOTHING HERE SENDS MAIL. A message is written to notification_outbox and
// logged, and that is all that happens. A later lane, or the existing
// notification-api, can drain the outbox deliberately. Silence here is
// honest; a half-built sender would not be.

import { randomUUID } from 'node:crypto';
import type { Executor } from '../../db/query';
import { exec } from '../../db/query';
import { control } from '../../db/pool';

export interface NotificationInput {
  channel: string;
  templateKey: string;
  companyUuid: string | null;
  subject: string;
  body: string;
  refType: string;
  refUuid: string;
  /** Shadow mode writes the row as suppressed, so it is visible but inert. */
  suppressedReason?: string | null;
}

export interface Notifier {
  readonly name: string;
  send(input: NotificationInput): Promise<{ uuid: string; status: 'queued' | 'suppressed' }>;
}

export class OutboxNotifier implements Notifier {
  readonly name = 'outbox';

  // The pool is resolved when a message is sent, not when this is constructed:
  // resolving it earlier would read the configuration before it is loaded.
  constructor(private readonly ex: Executor | null = null) {}

  async send(input: NotificationInput): Promise<{ uuid: string; status: 'queued' | 'suppressed' }> {
    const uuid = randomUUID();
    const suppressed = input.suppressedReason != null && input.suppressedReason !== '';
    await exec(
      this.ex ?? control(),
      `INSERT INTO notification_outbox
         (uuid, channel, template_key, company_uuid, subject, body, ref_type, ref_uuid, status, suppressed_reason)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        uuid,
        input.channel,
        input.templateKey,
        input.companyUuid,
        input.subject.slice(0, 255),
        input.body,
        input.refType,
        input.refUuid,
        suppressed ? 'suppressed' : 'queued',
        input.suppressedReason ?? null,
      ],
    );
    return { uuid, status: suppressed ? 'suppressed' : 'queued' };
  }
}

let notifier: Notifier = new OutboxNotifier();

export function currentNotifier(): Notifier {
  return notifier;
}

export function setNotifier(next: Notifier): void {
  notifier = next;
}
