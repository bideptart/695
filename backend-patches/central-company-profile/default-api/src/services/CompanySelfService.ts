/* Authoritative company-profile read/write with version, immutable history and
 * transactional outbox. A real change and its event commit together. */

import { QueryTypes, Transaction } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import { sequelize } from "../config/database";
import {
    COMPANY_SELF_FIELDS,
    CompanySelfInput,
    changedCompanyFields,
} from "./companySelfLogic";
import {
    CentralCompanyProfileField,
    CentralCompanyProfileSnapshot,
    COMPANY_PROFILE_AGGREGATE_TYPE,
    COMPANY_PROFILE_EVENT_TYPE,
    acceptedCompanyCorrelationId,
    buildCompanyProfileEvent,
    toCompanyProfileSnapshot,
} from "./companyProfileEvent";

const SELECT_PROFILE = `select uuid, name, address, city, state, country, postal_code,
                                company_profile_version, updated_at
                           from companies
                          where uuid = ? and deleted_at is null
                          limit 1`;

export type CompanySelfRow = CentralCompanyProfileSnapshot & { updated_at: string | Date | null };

const toRow = (row: any): CompanySelfRow => ({
    ...toCompanyProfileSnapshot(row),
    updated_at: row?.updated_at ?? null,
});

export class CompanyProfileVersionConflict extends Error {
    constructor(public expected: number, public current: number) {
        super(`Company profile changed since it was loaded (expected version ${expected}, current version ${current}).`);
        this.name = "CompanyProfileVersionConflict";
    }
}

export const readSelfCompany = async (companyUuid: string): Promise<CompanySelfRow | null> => {
    const rows: any[] = await sequelize.query(SELECT_PROFILE, {
        replacements: [companyUuid],
        type: QueryTypes.SELECT,
    });
    return rows[0] ? toRow(rows[0]) : null;
};

export interface InitialCompanyProfileContext {
    companyUuid: string;
    actor: CompanySelfActor;
    correlationId?: string | null;
    transaction?: Transaction | null;
}

/* Company creation is the first authoritative profile version. Register it
   from the Company model's afterCreate hook, using the create transaction when
   one exists, so every future tenant starts with the same history/outbox
   contract as a later edit. The unique company/version history key makes the
   operation idempotent if a caller retries the hook. */
export const recordInitialCompanyProfile = async (
    input: InitialCompanyProfileContext,
): Promise<WriteSelfCompanyResult> => {
    const record = async (transaction: Transaction): Promise<WriteSelfCompanyResult> => {
        const locked: any[] = await sequelize.query(`${SELECT_PROFILE} for update`, {
            replacements: [input.companyUuid],
            type: QueryTypes.SELECT,
            transaction,
        });
        if (!locked[0]) return { row: null, changed: [], event_id: null, correlation_id: null };
        const after = toRow(locked[0]);
        const existing: any[] = await sequelize.query(
            `select event_id, correlation_id
               from company_profile_history
              where company_uuid = ? and company_profile_version = ?
              limit 1`,
            {
                replacements: [input.companyUuid, after.company_profile_version],
                type: QueryTypes.SELECT,
                transaction,
            },
        );
        if (existing[0]) {
            return {
                row: after,
                changed: [],
                event_id: String(existing[0].event_id),
                correlation_id: String(existing[0].correlation_id),
            };
        }

        const changed = [...COMPANY_SELF_FIELDS] as CentralCompanyProfileField[];
        const eventId = uuidv4();
        const correlationId = acceptedCompanyCorrelationId(input.correlationId, uuidv4());
        const occurredAt = new Date().toISOString();
        const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
        const event = buildCompanyProfileEvent({
            eventId,
            tenantId: input.companyUuid,
            actorType: input.actor.type,
            actorId: input.actor.uuid,
            correlationId,
            changedFields: changed,
            after,
            occurredAt,
        });

        await sequelize.query(
            `insert into company_profile_history
                (event_id, company_uuid, company_profile_version, actor_type, actor_uuid,
                 correlation_id, changed_fields, before_state, after_state, created_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            {
                replacements: [
                    eventId,
                    input.companyUuid,
                    after.company_profile_version,
                    input.actor.type ?? "service",
                    input.actor.uuid,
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
                    COMPANY_PROFILE_EVENT_TYPE,
                    input.companyUuid,
                    COMPANY_PROFILE_AGGREGATE_TYPE,
                    input.companyUuid,
                    after.company_profile_version,
                    correlationId,
                    JSON.stringify(event),
                ],
                transaction,
            },
        );
        return { row: after, changed, event_id: eventId, correlation_id: correlationId };
    };

    return input.transaction
        ? record(input.transaction)
        : sequelize.transaction((transaction) => record(transaction));
};

export interface CompanySelfActor {
    uuid: string;
    type?: "user" | "service";
}

export interface CompanyWriteContext {
    companyUuid: string;
    values: Partial<CompanySelfInput>;
    actor: CompanySelfActor;
    correlationId?: string | null;
    expectedVersion?: number | null;
}

export interface WriteSelfCompanyResult {
    row: CompanySelfRow | null;
    changed: CentralCompanyProfileField[];
    event_id: string | null;
    correlation_id: string | null;
}

export const writeSelfCompany = async (
    input: CompanyWriteContext,
): Promise<WriteSelfCompanyResult> =>
    sequelize.transaction(async (transaction) => {
        const locked: any[] = await sequelize.query(`${SELECT_PROFILE} for update`, {
            replacements: [input.companyUuid],
            type: QueryTypes.SELECT,
            transaction,
        });
        if (!locked[0]) return { row: null, changed: [], event_id: null, correlation_id: null };

        const before = toRow(locked[0]);
        if (
            input.expectedVersion !== undefined &&
            input.expectedVersion !== null &&
            input.expectedVersion !== before.company_profile_version
        ) {
            throw new CompanyProfileVersionConflict(
                input.expectedVersion,
                before.company_profile_version,
            );
        }

        const diff = changedCompanyFields(before, input.values);
        const changed = diff.map((item) => item.field) as CentralCompanyProfileField[];
        if (!changed.length) return { row: before, changed, event_id: null, correlation_id: null };

        const sets: string[] = [];
        const replacements: unknown[] = [];
        for (const field of COMPANY_SELF_FIELDS) {
            if (changed.indexOf(field) === -1) continue;
            sets.push(`\`${field}\` = ?`);
            replacements.push((input.values as any)[field] ?? null);
        }
        sets.push("`company_profile_version` = `company_profile_version` + 1", "`updated_at` = now()");
        replacements.push(input.companyUuid);
        await sequelize.query(
            `update companies set ${sets.join(", ")} where uuid = ? and deleted_at is null`,
            { replacements, transaction },
        );

        const updated: any[] = await sequelize.query(SELECT_PROFILE, {
            replacements: [input.companyUuid],
            type: QueryTypes.SELECT,
            transaction,
        });
        const after = toRow(updated[0]);
        const eventId = uuidv4();
        const correlationId = acceptedCompanyCorrelationId(input.correlationId, uuidv4());
        const occurredAt = new Date().toISOString();
        const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
        const event = buildCompanyProfileEvent({
            eventId,
            tenantId: input.companyUuid,
            actorType: input.actor.type,
            actorId: input.actor.uuid,
            correlationId,
            changedFields: changed,
            after,
            occurredAt,
        });

        await sequelize.query(
            `insert into company_profile_history
                (event_id, company_uuid, company_profile_version, actor_type, actor_uuid,
                 correlation_id, changed_fields, before_state, after_state, created_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            {
                replacements: [
                    eventId,
                    input.companyUuid,
                    after.company_profile_version,
                    input.actor.type ?? "user",
                    input.actor.uuid,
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
                    COMPANY_PROFILE_EVENT_TYPE,
                    input.companyUuid,
                    COMPANY_PROFILE_AGGREGATE_TYPE,
                    input.companyUuid,
                    after.company_profile_version,
                    correlationId,
                    JSON.stringify(event),
                ],
                transaction,
            },
        );

        return { row: after, changed, event_id: eventId, correlation_id: correlationId };
    });
