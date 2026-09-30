/* Authoritative self-profile read/write with version, audit and outbox.
 *
 * A real change, its new version, immutable history and publishable event are
 * committed in ONE transaction. Consumers may project this data, but the users
 * row is the owner and aggregate_version is the ordering contract. */

import { QueryTypes, Transaction } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import { sequelize } from "../config/database";
import { SELF_PROFILE_NEW_COLUMNS, SelfProfileInput, missingColumns } from "./profileSelfLogic";
import {
    CentralProfileField,
    CentralProfileSnapshot,
    CENTRAL_PROFILE_FIELDS,
    PROFILE_AGGREGATE_TYPE,
    PROFILE_EVENT_TYPE,
    acceptedCorrelationId,
    buildIdentityProfileEvent,
    changedProfileFields,
    toProfileSnapshot,
} from "./identityProfileEvent";

let ensured: Promise<void> | null = null;

const columnsOfUsers = async (): Promise<string[]> => {
    const described: any = await sequelize.getQueryInterface().describeTable("users");
    return Object.keys(described || {});
};

export const ensureSelfProfileColumns = (): Promise<void> => {
    if (!ensured) {
        ensured = (async () => {
            const missing = missingColumns(await columnsOfUsers());
            for (const name of missing) {
                const def = SELF_PROFILE_NEW_COLUMNS.find((c) => c.name === name);
                if (!def) continue;
                try {
                    await sequelize.query(`ALTER TABLE \`users\` ADD COLUMN \`${def.name}\` ${def.sql}`);
                    console.warn(`[profile-self] added users.${def.name} (the migration had not been run)`);
                } catch (err: any) {
                    if (!/duplicate column/i.test(String(err?.message || err))) throw err;
                }
            }
            const still = missingColumns(await columnsOfUsers());
            if (still.length) throw new Error(`users.${still.join(", users.")} missing and could not be added; run the migration.`);
        })().catch((err) => {
            ensured = null;
            throw err;
        });
    }
    return ensured;
};

export const resetSelfProfileColumnsCheck = (): void => {
    ensured = null;
};

export type SelfProfileRow = CentralProfileSnapshot;

const SELECT_PROFILE = `select uuid, first_name, last_name, job_title, pronouns, interface_language,
                                profile_version
                           from users
                          where uuid = ? and deleted_at is null
                          limit 1`;

const SELECT_TENANT_PROFILE = `select uuid, first_name, last_name, job_title, pronouns, interface_language,
                                      profile_version
                                 from users
                                where uuid = ? and company_uuid = ? and deleted_at is null
                                limit 1`;

export const readSelfProfile = async (userUuid: string): Promise<SelfProfileRow | null> => {
    await ensureSelfProfileColumns();
    const rows: any[] = await sequelize.query(SELECT_PROFILE, {
        replacements: [userUuid],
        type: QueryTypes.SELECT,
    });
    return rows[0] ? toProfileSnapshot(rows[0]) : null;
};

export interface InitialProfileContext {
    userUuid: string;
    tenantId: string;
    actorUuid: string;
    actorType?: "user" | "service" | "scim";
    correlationId?: string | null;
    transaction?: Transaction | null;
}

/* Register version one from the User model's afterCreate hook. When creation
   already has a transaction, initial history and its event use that same
   transaction. The unique tenant/user/version key makes retries idempotent. */
export const recordInitialProfile = async (
    input: InitialProfileContext,
): Promise<ProfileWriteResult> => {
    await ensureSelfProfileColumns();
    const record = async (transaction: Transaction): Promise<ProfileWriteResult> => {
        const locked: any[] = await sequelize.query(`${SELECT_TENANT_PROFILE} for update`, {
            replacements: [input.userUuid, input.tenantId],
            type: QueryTypes.SELECT,
            transaction,
        });
        if (!locked[0]) return { profile: null, changed: [], event_id: null, correlation_id: null };
        const after = toProfileSnapshot(locked[0]);
        const existing: any[] = await sequelize.query(
            `select event_id, correlation_id
               from identity_profile_history
              where tenant_id = ? and user_uuid = ? and profile_version = ?
              limit 1`,
            {
                replacements: [input.tenantId, input.userUuid, after.profile_version],
                type: QueryTypes.SELECT,
                transaction,
            },
        );
        if (existing[0]) {
            return {
                profile: after,
                changed: [],
                event_id: String(existing[0].event_id),
                correlation_id: String(existing[0].correlation_id),
            };
        }

        const changed = [...CENTRAL_PROFILE_FIELDS] as CentralProfileField[];
        const eventId = uuidv4();
        const correlationId = acceptedCorrelationId(input.correlationId, uuidv4());
        const occurredAt = new Date().toISOString();
        const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
        const event = buildIdentityProfileEvent({
            eventId,
            tenantId: input.tenantId,
            actorType: input.actorType,
            actorId: input.actorUuid,
            correlationId,
            changedFields: changed,
            after,
            occurredAt,
        });

        await sequelize.query(
            `insert into identity_profile_history
                (event_id, tenant_id, user_uuid, profile_version, actor_type, actor_uuid,
                 correlation_id, changed_fields, before_state, after_state, created_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            {
                replacements: [
                    eventId,
                    input.tenantId,
                    input.userUuid,
                    after.profile_version,
                    input.actorType ?? "service",
                    input.actorUuid,
                    correlationId,
                    JSON.stringify(changed),
                    JSON.stringify({}),
                    JSON.stringify(after),
                    occurredAtSql,
                ],
                transaction,
            },
        );
        await sequelize.query(
            `insert into domain_outbox
                (event_id, event_type, tenant_id, aggregate_type, aggregate_id,
                 aggregate_version, correlation_id, payload, status, attempts,
                 available_at, created_at, updated_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, now(), now(), now())`,
            {
                replacements: [
                    eventId,
                    PROFILE_EVENT_TYPE,
                    input.tenantId,
                    PROFILE_AGGREGATE_TYPE,
                    input.userUuid,
                    after.profile_version,
                    correlationId,
                    JSON.stringify(event),
                ],
                transaction,
            },
        );
        return { profile: after, changed, event_id: eventId, correlation_id: correlationId };
    };

    return input.transaction
        ? record(input.transaction)
        : sequelize.transaction((transaction) => record(transaction));
};

export interface ProfileWriteContext {
    userUuid: string;
    tenantId: string;
    actorUuid: string;
    actorType?: "user" | "service" | "scim";
    correlationId?: string | null;
    values: Partial<SelfProfileInput>;
}

export interface ProfileWriteResult {
    profile: SelfProfileRow | null;
    changed: CentralProfileField[];
    event_id: string | null;
    correlation_id: string | null;
}

export const writeSelfProfile = async (input: ProfileWriteContext): Promise<ProfileWriteResult> => {
    await ensureSelfProfileColumns();
    return sequelize.transaction(async (transaction) => {
        const locked: any[] = await sequelize.query(`${SELECT_TENANT_PROFILE} for update`, {
            replacements: [input.userUuid, input.tenantId],
            type: QueryTypes.SELECT,
            transaction,
        });
        if (!locked[0]) return { profile: null, changed: [], event_id: null, correlation_id: null };

        const before = toProfileSnapshot(locked[0]);
        const changed = changedProfileFields(before, input.values as Partial<Record<CentralProfileField, unknown>>);
        if (!changed.length) return { profile: before, changed, event_id: null, correlation_id: null };

        const sets: string[] = [];
        const replacements: unknown[] = [];
        for (const field of changed) {
            sets.push(`\`${field}\` = ?`);
            replacements.push((input.values as any)[field] ?? null);
        }
        sets.push("`profile_version` = `profile_version` + 1", "`updated_at` = now()");
        replacements.push(input.userUuid);
        replacements.push(input.tenantId);
        await sequelize.query(`update users set ${sets.join(", ")} where uuid = ? and company_uuid = ? and deleted_at is null`, {
            replacements,
            transaction,
        });

        const updated: any[] = await sequelize.query(SELECT_TENANT_PROFILE, {
            replacements: [input.userUuid, input.tenantId],
            type: QueryTypes.SELECT,
            transaction,
        });
        const after = toProfileSnapshot(updated[0]);
        const eventId = uuidv4();
        const fallbackCorrelationId = uuidv4();
        const correlationId = acceptedCorrelationId(input.correlationId, fallbackCorrelationId);
        const occurredAt = new Date().toISOString();
        const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
        const event = buildIdentityProfileEvent({
            eventId,
            tenantId: input.tenantId,
            actorType: input.actorType,
            actorId: input.actorUuid,
            correlationId,
            changedFields: changed,
            after,
            occurredAt,
        });

        await sequelize.query(
            `insert into identity_profile_history
                (event_id, tenant_id, user_uuid, profile_version, actor_type, actor_uuid,
                 correlation_id, changed_fields, before_state, after_state, created_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            {
                replacements: [
                    eventId,
                    input.tenantId,
                    input.userUuid,
                    after.profile_version,
                    input.actorType ?? "user",
                    input.actorUuid,
                    correlationId,
                    JSON.stringify(changed),
                    JSON.stringify(before),
                    JSON.stringify(after),
                    occurredAtSql,
                ],
                transaction,
            },
        );

        await sequelize.query(
            `insert into domain_outbox
                (event_id, event_type, tenant_id, aggregate_type, aggregate_id,
                 aggregate_version, correlation_id, payload, status, attempts,
                 available_at, created_at, updated_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, now(), now(), now())`,
            {
                replacements: [
                    eventId,
                    PROFILE_EVENT_TYPE,
                    input.tenantId,
                    PROFILE_AGGREGATE_TYPE,
                    input.userUuid,
                    after.profile_version,
                    correlationId,
                    JSON.stringify(event),
                ],
                transaction,
            },
        );

        return { profile: after, changed, event_id: eventId, correlation_id: correlationId };
    });
};
