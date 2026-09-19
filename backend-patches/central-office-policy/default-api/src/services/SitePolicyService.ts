/* Versioned office policy sections in the main database.
 * Every save, history row and propagation event commits in one transaction. */

import { QueryTypes, Transaction } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import { sequelize } from "../config/database";
import { lockedFieldViolations, PolicyField } from "../helpers/companyRuleFlags";
import {
    OfficePolicySection,
    validateOfficePolicySettings,
} from "./policyRegistry";
import {
    SITE_POLICY_AGGREGATE_TYPE,
    SITE_POLICY_EVENT_TYPE,
    SitePolicySnapshot,
    acceptedSitePolicyCorrelationId,
    buildSitePolicyEvent,
    canonicalPolicyJson,
    isOfficePolicySection,
    isSectionSettings,
    parsePolicyJson,
    toSitePolicySnapshot,
} from "./sitePolicyEvent";

const ROW_COLUMNS = "uuid, company_uuid, site_uuid, section, settings, version, updated_by, updated_by_name, updated_at";
const QUALIFIED_ROW_COLUMNS = "p.uuid, p.company_uuid, p.site_uuid, p.section, p.settings, p.version, p.updated_by, p.updated_by_name, p.updated_at";

export class SitePolicyError extends Error {
    public data?: any;

    constructor(message: string, public status: number, data?: any) {
        super(message);
        this.name = "SitePolicyError";
        this.data = data;
    }
}

export interface SitePolicyRow extends SitePolicySnapshot {
    updated_by: string | null;
    updated_by_name: string | null;
}

/* Office voicemail policy governs voicemail-to-text only. A person's PIN and
   shared-mailbox recipients are private user data and must never be copied into
   an office row or returned by the company management endpoint. */
export const sanitizeSectionSettings = (
    section: OfficePolicySection,
    settings: any,
): any => {
    if (section !== "voicemail_pin") return settings;
    const node = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
    const safe: Record<string, any> = {};
    ["voicemail_to_text", "apply", "locked", "override"].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(node, key)) safe[key] = node[key];
    });
    return safe;
};

export interface BulkSitePolicyChange {
    site_uuid: string;
    section: unknown;
    settings: any;
    version: unknown;
}

export interface BulkSitePolicyResult {
    site_uuid: string;
    section: OfficePolicySection | string;
    ok: boolean;
    changed?: boolean;
    row?: SitePolicyRow;
    event_id?: string | null;
    replayed?: boolean;
    proposed_settings?: any;
    status?: number;
    message?: string;
    conflict?: boolean;
    current?: SitePolicyRow | null;
}

const toRow = (raw: any): SitePolicyRow => {
    const snapshot = toSitePolicySnapshot(raw);
    return {
        ...snapshot,
        settings: sanitizeSectionSettings(snapshot.section, snapshot.settings),
        updated_by: raw?.updated_by ?? null,
        updated_by_name: raw?.updated_by_name ?? null,
    };
};

const requireSection = (section: unknown): OfficePolicySection => {
    if (!isOfficePolicySection(section)) {
        throw new SitePolicyError(
            "Office policy section is not allowed. Company-only security, roles, permissions and billing settings cannot be set at office level.",
            400,
        );
    }
    return section;
};

const assertSite = async (
    companyUuid: string,
    siteUuid: string,
    transaction?: Transaction,
    forUpdate: boolean = false,
): Promise<void> => {
    const rows: any[] = await sequelize.query(
        `select uuid from sites where uuid = ? and company_uuid = ? and deleted_at is null limit 1${forUpdate ? " for update" : ""}`,
        { replacements: [siteUuid, companyUuid], type: QueryTypes.SELECT, transaction },
    );
    if (!rows[0]) throw new SitePolicyError("Office could not be found in your company.", 404);
};

const selectOne = async (
    companyUuid: string,
    siteUuid: string,
    section: OfficePolicySection,
    transaction?: Transaction,
    forUpdate: boolean = false,
): Promise<SitePolicyRow | null> => {
    const rows: any[] = await sequelize.query(
        `select ${ROW_COLUMNS} from site_policy_sections where company_uuid = ? and site_uuid = ? and section = ?${forUpdate ? " for update" : ""}`,
        {
            replacements: [companyUuid, siteUuid, section],
            type: QueryTypes.SELECT,
            transaction,
        },
    );
    return rows[0] ? toRow(rows[0]) : null;
};

export interface EffectiveSitePolicy {
    source: "site_policy_sections" | "none";
    settings: Record<string, any>;
    versions: Record<string, number>;
}

export default class SitePolicyService {
    static listCompany = async (companyUuid: string): Promise<Record<string, Record<string, SitePolicyRow>>> => {
        const rows: any[] = await sequelize.query(
            `select ${QUALIFIED_ROW_COLUMNS}
               from site_policy_sections p
               join sites s on s.uuid = p.site_uuid and s.company_uuid = p.company_uuid
              where p.company_uuid = ? and s.deleted_at is null
              order by p.site_uuid, p.section`,
            { replacements: [companyUuid], type: QueryTypes.SELECT },
        );
        const sites: Record<string, Record<string, SitePolicyRow>> = {};
        rows.forEach((raw) => {
            const row = toRow(raw);
            if (!sites[row.site_uuid]) sites[row.site_uuid] = {};
            sites[row.site_uuid][row.section] = row;
        });
        return sites;
    };

    static list = async (companyUuid: string, siteUuid: string): Promise<Record<string, SitePolicyRow>> => {
        await assertSite(companyUuid, siteUuid);
        const rows: any[] = await sequelize.query(
            `select ${ROW_COLUMNS} from site_policy_sections where company_uuid = ? and site_uuid = ? order by section`,
            { replacements: [companyUuid, siteUuid], type: QueryTypes.SELECT },
        );
        const sections: Record<string, SitePolicyRow> = {};
        rows.forEach((raw) => {
            const row = toRow(raw);
            sections[row.section] = row;
        });
        return sections;
    };

    static get = async (
        companyUuid: string,
        siteUuid: string,
        section: unknown,
    ): Promise<SitePolicyRow | null> => {
        const safeSection = requireSection(section);
        await assertSite(companyUuid, siteUuid);
        return selectOne(companyUuid, siteUuid, safeSection);
    };

    static effective = async (companyUuid: string, siteUuid?: string | null): Promise<EffectiveSitePolicy> => {
        if (!companyUuid || !siteUuid) return { source: "none", settings: {}, versions: {} };
        const rows: any[] = await sequelize.query(
            `select ${ROW_COLUMNS} from site_policy_sections where company_uuid = ? and site_uuid = ? order by section`,
            { replacements: [companyUuid, siteUuid], type: QueryTypes.SELECT },
        );
        if (!rows.length) return { source: "none", settings: {}, versions: {} };
        const settings: Record<string, any> = {};
        const versions: Record<string, number> = {};
        rows.forEach((raw) => {
            const row = toRow(raw);
            settings[row.section] = row.settings;
            versions[row.section] = row.version;
        });
        return { source: "site_policy_sections", settings, versions };
    };

    static lockedViolations = async (
        companyUuid: string,
        siteUuid: string | null | undefined,
        storedSettings: any,
        incomingSettings: any,
    ): Promise<PolicyField[]> => {
        const policy = await SitePolicyService.effective(companyUuid, siteUuid);
        if (policy.source === "none") return [];
        return lockedFieldViolations(policy.settings, storedSettings, incomingSettings);
    };

    static history = async (
        companyUuid: string,
        siteUuid: string,
        section: unknown,
        limit: unknown = 50,
    ): Promise<any[]> => {
        const safeSection = requireSection(section);
        await assertSite(companyUuid, siteUuid);
        const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
        const rows: any[] = await sequelize.query(
            `select event_id, section_uuid, company_uuid, site_uuid, section, version,
                    actor_uuid, actor_name, correlation_id, before_state, after_state, created_at
               from site_policy_history
              where company_uuid = ? and site_uuid = ? and section = ?
              order by id desc limit ${safeLimit}`,
            { replacements: [companyUuid, siteUuid, safeSection], type: QueryTypes.SELECT },
        );
        return rows.map((row) => ({
            ...row,
            version: Number(row.version || 0),
            before_state: parsePolicyJson(row.before_state),
            after_state: parsePolicyJson(row.after_state),
        }));
    };

    static save = async (input: {
        companyUuid: string;
        siteUuid: string;
        section: unknown;
        settings: any;
        expectedVersion: unknown;
        actorUuid: string;
        actorName?: string | null;
        correlationId?: string | null;
    }): Promise<{ row: SitePolicyRow; changed: boolean; event_id: string | null; correlation_id: string | null; replayed?: boolean }> => {
        const section = requireSection(input.section);
        if (!isSectionSettings(input.settings)) {
            throw new SitePolicyError("settings must be a JSON object.", 400);
        }
        const validationErrors = validateOfficePolicySettings(section, input.settings);
        if (validationErrors.length) {
            throw new SitePolicyError("Office policy settings are not valid.", 400, {
                validation_errors: validationErrors,
            });
        }
        const sectionSettings = sanitizeSectionSettings(section, input.settings);
        const expectedVersion = Number(input.expectedVersion);
        if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
            throw new SitePolicyError("version is required and must be a non-negative integer.", 400);
        }

        /* A valid caller-supplied correlation UUID is the idempotency key. The
           generated fallback keeps ordinary one-off saves unchanged. */
        const correlationId = acceptedSitePolicyCorrelationId(input.correlationId, uuidv4());

        return sequelize.transaction(async (transaction) => {
            await assertSite(input.companyUuid, input.siteUuid, transaction, true);
            const current = await selectOne(input.companyUuid, input.siteUuid, section, transaction, true);

            const priorRows: any[] = await sequelize.query(
                `select event_id, after_state from site_policy_history
                  where company_uuid = ? and site_uuid = ? and section = ? and correlation_id = ?
                  order by id desc limit 1`,
                {
                    replacements: [input.companyUuid, input.siteUuid, section, correlationId],
                    type: QueryTypes.SELECT,
                    transaction,
                },
            );
            if (priorRows[0]) {
                const priorState = parsePolicyJson(priorRows[0].after_state);
                const prior = priorState ? toRow(priorState) : null;
                if (!prior || canonicalPolicyJson(prior.settings) !== canonicalPolicyJson(sectionSettings)) {
                    throw new SitePolicyError(
                        "This correlation ID was already used for a different office policy value.",
                        409,
                        { idempotency_conflict: true, current },
                    );
                }
                return {
                    row: prior,
                    changed: false,
                    event_id: String(priorRows[0].event_id),
                    correlation_id: correlationId,
                    replayed: true,
                };
            }

            const currentVersion = current?.version ?? 0;
            if (expectedVersion !== currentVersion) {
                throw new SitePolicyError(
                    `This office policy was changed by someone else (you have version ${expectedVersion}, the server has ${currentVersion}). Reload and try again.`,
                    409,
                    { conflict: true, current },
                );
            }

            if (current && canonicalPolicyJson(current.settings) === canonicalPolicyJson(sectionSettings)) {
                return { row: current, changed: false, event_id: null, correlation_id: null };
            }

            const sectionUuid = current?.uuid || uuidv4();
            const version = currentVersion + 1;
            const actorUuid = String(input.actorUuid || "").slice(0, 36) || null;
            const actorName = String(input.actorName || "").trim().slice(0, 120) || null;
            const json = JSON.stringify(sectionSettings);

            if (current) {
                await sequelize.query(
                    `update site_policy_sections set settings = ?, version = ?, updated_by = ?,
                            updated_by_name = ?, updated_at = now()
                      where uuid = ? and company_uuid = ? and site_uuid = ?`,
                    {
                        replacements: [json, version, actorUuid, actorName, sectionUuid, input.companyUuid, input.siteUuid],
                        transaction,
                    },
                );
            } else {
                await sequelize.query(
                    `insert into site_policy_sections
                        (uuid, company_uuid, site_uuid, section, settings, version,
                         updated_by, updated_by_name, created_at, updated_at)
                     values (?, ?, ?, ?, ?, ?, ?, ?, now(), now())`,
                    {
                        replacements: [sectionUuid, input.companyUuid, input.siteUuid, section, json, version, actorUuid, actorName],
                        transaction,
                    },
                );
            }

            const saved = await selectOne(input.companyUuid, input.siteUuid, section, transaction);
            if (!saved) throw new SitePolicyError("Saved office policy could not be read back.", 500);
            const eventId = uuidv4();
            const occurredAt = new Date().toISOString();
            /* MySQL DATETIME does not accept the ISO `T`/`Z` form in strict mode.
               Keep ISO-8601 in the event contract, but bind the same UTC instant
               in the database's accepted millisecond DATETIME representation. */
            const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
            const event = buildSitePolicyEvent({
                eventId,
                correlationId,
                actorId: actorUuid,
                actorName,
                before: current,
                after: saved,
                occurredAt,
            });

            await sequelize.query(
                `insert into site_policy_history
                    (event_id, section_uuid, company_uuid, site_uuid, section, version,
                     actor_uuid, actor_name, correlation_id, before_state, after_state, created_at)
                 values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                {
                    replacements: [
                        eventId,
                        sectionUuid,
                        input.companyUuid,
                        input.siteUuid,
                        section,
                        version,
                        actorUuid,
                        actorName,
                        correlationId,
                        current ? JSON.stringify(current) : null,
                        JSON.stringify(saved),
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
                        SITE_POLICY_EVENT_TYPE,
                        input.companyUuid,
                        SITE_POLICY_AGGREGATE_TYPE,
                        sectionUuid,
                        version,
                        correlationId,
                        JSON.stringify(event),
                    ],
                    transaction,
                },
            );

            return { row: saved, changed: true, event_id: eventId, correlation_id: correlationId };
        });
    };

    /* Read-only validation for a bulk command. It performs the same section,
       schema, tenant and optimistic-version checks as save, but creates no
       policy row, history row or outbox event. */
    static bulkPreview = async (input: {
        companyUuid: string;
        changes: unknown;
        correlationId?: string | null;
    }): Promise<{ correlation_id: string; preview: true; results: BulkSitePolicyResult[] }> => {
        if (!Array.isArray(input.changes) || input.changes.length < 1) {
            throw new SitePolicyError("changes must contain at least one office policy update.", 400);
        }
        if (input.changes.length > 300) {
            throw new SitePolicyError("A bulk office policy command may contain at most 300 section updates.", 400);
        }

        const changes = input.changes as BulkSitePolicyChange[];
        const seen = new Set<string>();
        const correlationId = acceptedSitePolicyCorrelationId(input.correlationId, uuidv4());
        const results: BulkSitePolicyResult[] = [];

        for (const change of changes) {
            const siteUuid = String(change?.site_uuid || "").trim();
            const requestedSection = String(change?.section || "");
            try {
                const section = requireSection(change?.section);
                if (!siteUuid) throw new SitePolicyError("Every bulk update requires site_uuid.", 400);
                const key = `${siteUuid}:${section}`;
                if (seen.has(key)) throw new SitePolicyError(`Duplicate office policy update for ${key}.`, 400);
                seen.add(key);
                if (!isSectionSettings(change.settings)) {
                    throw new SitePolicyError("settings must be a JSON object.", 400);
                }
                const validationErrors = validateOfficePolicySettings(section, change.settings);
                if (validationErrors.length) {
                    throw new SitePolicyError("Office policy settings are not valid.", 400, {
                        validation_errors: validationErrors,
                    });
                }
                await assertSite(input.companyUuid, siteUuid);
                const current = await selectOne(input.companyUuid, siteUuid, section);
                const expectedVersion = Number(change.version);
                if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
                    throw new SitePolicyError("version is required and must be a non-negative integer.", 400);
                }
                const currentVersion = current?.version ?? 0;
                const proposed = sanitizeSectionSettings(section, change.settings);
                const conflict = expectedVersion !== currentVersion;
                results.push({
                    site_uuid: siteUuid,
                    section,
                    ok: !conflict,
                    changed: !conflict && (!current || canonicalPolicyJson(current.settings) !== canonicalPolicyJson(proposed)),
                    proposed_settings: proposed,
                    current,
                    conflict,
                    ...(conflict ? {
                        status: 409,
                        message: `This office policy is at version ${currentVersion}, not ${expectedVersion}.`,
                    } : {}),
                });
            } catch (error: any) {
                const policyError = error instanceof SitePolicyError ? error : null;
                results.push({
                    site_uuid: siteUuid,
                    section: requestedSection,
                    ok: false,
                    status: policyError?.status || 500,
                    message: policyError?.message || "Office policy could not be previewed.",
                    conflict: Boolean(policyError?.data?.conflict),
                    current: policyError?.data?.current || null,
                });
            }
        }
        return { correlation_id: correlationId, preview: true, results };
    };

    /* One HTTP command may update several offices, while every office section
       retains its own optimistic version, immutable history row and outbox event.
       Results are returned per target so one stale office cannot hide successful
       changes to the others. All events from the command share one correlation ID. */
    static bulkSave = async (input: {
        companyUuid: string;
        changes: unknown;
        actorUuid: string;
        actorName?: string | null;
        correlationId?: string | null;
    }): Promise<{ correlation_id: string; results: BulkSitePolicyResult[] }> => {
        if (!Array.isArray(input.changes) || input.changes.length < 1) {
            throw new SitePolicyError("changes must contain at least one office policy update.", 400);
        }
        if (input.changes.length > 300) {
            throw new SitePolicyError("A bulk office policy command may contain at most 300 section updates.", 400);
        }

        const changes = input.changes as BulkSitePolicyChange[];
        const seen = new Set<string>();
        changes.forEach((change) => {
            const siteUuid = String(change?.site_uuid || "").trim();
            const section = requireSection(change?.section);
            if (!siteUuid) throw new SitePolicyError("Every bulk update requires site_uuid.", 400);
            const key = `${siteUuid}:${section}`;
            if (seen.has(key)) {
                throw new SitePolicyError(`Duplicate office policy update for ${key}.`, 400);
            }
            seen.add(key);
        });

        const correlationId = acceptedSitePolicyCorrelationId(input.correlationId, uuidv4());
        const results: BulkSitePolicyResult[] = [];

        for (const change of changes) {
            const siteUuid = String(change.site_uuid || "").trim();
            const section = requireSection(change.section);
            try {
                const saved = await SitePolicyService.save({
                    companyUuid: input.companyUuid,
                    siteUuid,
                    section,
                    settings: change.settings,
                    expectedVersion: change.version,
                    actorUuid: input.actorUuid,
                    actorName: input.actorName,
                    correlationId,
                });
                results.push({
                    site_uuid: siteUuid,
                    section,
                    ok: true,
                    changed: saved.changed,
                    row: saved.row,
                    event_id: saved.event_id,
                    replayed: saved.replayed,
                });
            } catch (error: any) {
                const policyError = error instanceof SitePolicyError ? error : null;
                results.push({
                    site_uuid: siteUuid,
                    section,
                    ok: false,
                    status: policyError?.status || 500,
                    message: policyError?.message || "Office policy could not be saved.",
                    conflict: Boolean(policyError?.data?.conflict),
                    current: policyError?.data?.current || null,
                });
            }
        }

        return { correlation_id: correlationId, results };
    };
}
