import axios from "axios";
import { QueryTypes, Transaction } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import { sequelize } from "../config/database";
import {
    IdentityOutboxConsumer,
    parseIdentityOutboxConsumers,
    retryDelaySeconds,
    safeDeliveryError,
    signIdentityEvent,
} from "../services/identityOutboxLogic";

interface ClaimedDelivery {
    id: number;
    event_id: string;
    event_type: string;
    consumer_key: string;
    tenant_id: string;
    aggregate_type: string;
    aggregate_id: string;
    aggregate_version: number;
    correlation_id: string;
    payload: unknown;
    attempts: number;
    lock_token: string;
}

const EVENT_TYPE = "office.policy.updated.v1";
const BATCH_SIZE = Math.max(1, Math.min(100, Number(process.env.OFFICE_POLICY_OUTBOX_BATCH_SIZE || 20)));
const MAX_ATTEMPTS = Math.max(1, Number(process.env.OFFICE_POLICY_OUTBOX_MAX_ATTEMPTS || 10));
const POLL_MS = Math.max(1000, Number(process.env.OFFICE_POLICY_OUTBOX_POLL_MS || 5000));
const STALE_LOCK_SECONDS = Math.max(30, Number(process.env.OFFICE_POLICY_OUTBOX_STALE_LOCK_SECONDS || 300));

const consumers = parseIdentityOutboxConsumers(process.env.OFFICE_POLICY_OUTBOX_CONSUMERS_JSON);
const consumerByKey = new Map(consumers.map((consumer) => [consumer.key, consumer]));

const registerConsumers = async (): Promise<void> => {
    for (const consumer of consumers) {
        await sequelize.query(
            `insert into domain_outbox_consumer_registry
                (event_type, consumer_key, last_seen_at, created_at, updated_at)
             values (?, ?, now(), now(), now())
             on duplicate key update last_seen_at = now(), updated_at = now()`,
            { replacements: [EVENT_TYPE, consumer.key] },
        );
    }
};

const bootstrapDeliveries = async (): Promise<void> => {
    for (const consumer of consumers) {
        await sequelize.query(
            `insert ignore into domain_outbox_deliveries
                (event_id, consumer_key, status, attempts, available_at, created_at, updated_at)
             select event_id, ?, 'pending', 0, now(), now(), now()
               from domain_outbox
              where event_type = ?`,
            { replacements: [consumer.key, EVENT_TYPE] },
        );
    }
};

const recoverStaleClaims = async (): Promise<void> => {
    await sequelize.query(
        `update domain_outbox_deliveries
            set status = 'retry', lock_token = null, locked_at = null,
                available_at = now(), last_error = 'stale dispatcher claim recovered', updated_at = now()
          where status = 'processing'
            and locked_at < date_sub(now(), interval ? second)`,
        { replacements: [STALE_LOCK_SECONDS] },
    );
};

const claimBatch = async (): Promise<ClaimedDelivery[]> =>
    sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
        const rows: any[] = await sequelize.query(
            `select d.id, d.event_id, d.consumer_key, d.attempts,
                    o.event_type, o.tenant_id, o.aggregate_type, o.aggregate_id,
                    o.aggregate_version, o.correlation_id, o.payload
               from domain_outbox_deliveries d
               join domain_outbox o on o.event_id = d.event_id
              where d.status in ('pending', 'retry') and d.available_at <= now()
                and o.event_type = ?
              order by o.id, d.id
              limit ${BATCH_SIZE}
              for update skip locked`,
            { replacements: [EVENT_TYPE], type: QueryTypes.SELECT, transaction },
        );
        const claimed: ClaimedDelivery[] = [];
        for (const row of rows) {
            const lockToken = uuidv4();
            await sequelize.query(
                `update domain_outbox_deliveries
                    set status = 'processing', attempts = attempts + 1,
                        lock_token = ?, locked_at = now(), updated_at = now()
                  where id = ?`,
                { replacements: [lockToken, row.id], transaction },
            );
            claimed.push({ ...row, attempts: Number(row.attempts) + 1, lock_token: lockToken });
        }
        return claimed;
    });

const refreshOutboxStatus = async (eventId: string): Promise<void> => {
    const counts: any[] = await sequelize.query(
        `select count(*) total,
                sum(status = 'published') published,
                sum(status = 'dead_letter') dead_letters,
                max(attempts) attempts
           from domain_outbox_deliveries where event_id = ?`,
        { replacements: [eventId], type: QueryTypes.SELECT },
    );
    const row = counts[0] || {};
    const total = Number(row.total || 0);
    const published = Number(row.published || 0);
    const deadLetters = Number(row.dead_letters || 0);
    const status = deadLetters ? "dead_letter" : total > 0 && published === total ? "published" : "retry";
    await sequelize.query(
        `update domain_outbox
            set status = ?, attempts = ?, published_at = if(? = 'published', now(), null), updated_at = now()
          where event_id = ?`,
        { replacements: [status, Number(row.attempts || 0), status, eventId] },
    );
};

const deliver = async (delivery: ClaimedDelivery, consumer: IdentityOutboxConsumer): Promise<void> => {
    const payload = typeof delivery.payload === "string" ? JSON.parse(delivery.payload) : delivery.payload;
    const body = JSON.stringify(payload);
    try {
        const response = await axios.post(consumer.url, body, {
            timeout: 10000,
            headers: {
                "content-type": "application/json",
                "x-unified-event-id": delivery.event_id,
                "x-unified-event-type": delivery.event_type,
                "x-unified-delivery-consumer": delivery.consumer_key,
                "x-unified-signature": signIdentityEvent(body, consumer.secret),
            },
            validateStatus: (status) => status >= 200 && status < 300,
        });
        await sequelize.query(
            `update domain_outbox_deliveries
                set status = 'published', delivered_at = now(), response_code = ?,
                    lock_token = null, locked_at = null, last_error = null, updated_at = now()
              where id = ? and status = 'processing' and lock_token = ?`,
            { replacements: [response.status, delivery.id, delivery.lock_token] },
        );
    } catch (error: any) {
        const dead = delivery.attempts >= MAX_ATTEMPTS;
        await sequelize.query(
            `update domain_outbox_deliveries
                set status = ?, available_at = date_add(now(), interval ? second),
                    response_code = ?, last_error = ?, lock_token = null, locked_at = null, updated_at = now()
              where id = ? and status = 'processing' and lock_token = ?`,
            {
                replacements: [
                    dead ? "dead_letter" : "retry",
                    retryDelaySeconds(delivery.attempts),
                    Number(error?.response?.status || 0) || null,
                    safeDeliveryError(error),
                    delivery.id,
                    delivery.lock_token,
                ],
            },
        );
    }
    await refreshOutboxStatus(delivery.event_id);
};

export const dispatchOfficePolicyOutboxOnce = async (): Promise<number> => {
    if (!consumers.length) return 0;
    await registerConsumers();
    await bootstrapDeliveries();
    await recoverStaleClaims();
    const batch = await claimBatch();
    await Promise.all(
        batch.map((delivery) => {
            const consumer = consumerByKey.get(delivery.consumer_key);
            if (!consumer) throw new Error(`identity consumer not configured: ${delivery.consumer_key}`);
            return deliver(delivery, consumer);
        }),
    );
    return batch.length;
};

export const runOfficePolicyOutboxDispatcher = async (): Promise<void> => {
    if (!consumers.length) {
        console.log("[office-policy-outbox] no consumers configured; dispatcher is idle");
        return;
    }
    console.log(`[office-policy-outbox] started with consumers: ${consumers.map((c) => c.key).join(", ")}`);
    for (;;) {
        try {
            const delivered = await dispatchOfficePolicyOutboxOnce();
            if (delivered >= BATCH_SIZE) continue;
        } catch (error) {
            console.error("[office-policy-outbox] cycle failed", error);
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
};

if (require.main === module) {
    runOfficePolicyOutboxDispatcher()
        .then(() => sequelize.close())
        .catch(async (error) => {
            console.error("[office-policy-outbox] fatal", error);
            await sequelize.close().catch(() => undefined);
            process.exit(1);
        });
}
