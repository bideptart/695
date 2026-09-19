"use strict";

// Read existing transactional evidence; never create, repair or rewrite history.
const { redactAuditValue } = require("../helpers/auditRedaction");
const SOURCES = ["company_profile", "office_policy", "user_profile"];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail = (message, status) => Object.assign(new Error(message), { status });
const parseSnapshot = (value) => {
    if (typeof value === "string") {
        try { value = JSON.parse(value); }
        catch (_) { throw fail("Central history contains an unreadable snapshot; no complete result is claimed.", 503); }
    }
    if (value === null) return {};
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw fail("Central history contains an unreadable snapshot; no complete result is claimed.", 503);
    }
    return value;
};
const cursorFor = (row) => Buffer.from(JSON.stringify({ at: row.sort_at, source: row.source_key, event: row.event_id })).toString("base64url");
const readCursor = (input) => {
    if (input === undefined || input === "") return null;
    if (typeof input !== "string" || input.length > 512 || !/^[\w-]+$/.test(input)) throw fail("Invalid history cursor.", 400);
    let cursor;
    try { cursor = JSON.parse(Buffer.from(input, "base64url").toString("utf8")); }
    catch (_) { throw fail("Invalid history cursor.", 400); }
    if (!cursor || typeof cursor.at !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/.test(cursor.at)
        || !Number.isFinite(Date.parse(cursor.at.replace(" ", "T").slice(0, 23) + "Z"))
        || !SOURCES.includes(cursor.source) || !UUID.test(String(cursor.event || ""))) throw fail("Invalid history cursor.", 400);
    return cursor;
};
const normalize = (row) => {
    const before = parseSnapshot(row.before_state);
    const after = parseSnapshot(row.after_state);
    const office = row.source_key === "office_policy";
    const fields = office ? null : row.source_key === "company_profile"
        ? ["name", "address", "city", "state", "country", "postal_code"]
        : ["first_name", "last_name", "job_title", "pronouns", "interface_language"];
    const a = office ? parseSnapshot(before.settings ?? {}) : before;
    const b = office ? parseSnapshot(after.settings ?? {}) : after;
    const changes = {};
    for (const key of fields || [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        if (["__proto__", "prototype", "constructor"].includes(key)) continue;
        const from = a[key] ?? null, to = b[key] ?? null;
        if (JSON.stringify(from) !== JSON.stringify(to)) changes[key] = { from, to };
    }
    return {
        uuid: row.event_id, action: `${row.source_key}.updated`,
        entity_type: office ? "office" : row.source_key === "company_profile" ? "company" : "person",
        entity_uuid: row.entity_uuid,
        summary: office ? `Office policy · ${row.section}` : row.source_key === "company_profile" ? "Company profile" : "User profile",
        changes: redactAuditValue(changes), actor_uuid: row.actor_uuid || null,
        actor_name: row.actor_name || null, actor_type: row.actor_type || null,
        created_at: `${String(row.sort_at).replace(" ", "T").slice(0, 23)}Z`,
        version: String(row.version), correlation_id: row.correlation_id,
        before_recorded: true, evidence: "transactional_history", outcome: "committed",
        source: "central", section: row.section || null,
    };
};

function createCentralAuditHistoryService(sequelize) {
    return {
        async list(companyUuid, query = {}) {
            if (typeof companyUuid !== "string" || !UUID.test(companyUuid)) throw fail("Authenticated company is required.", 401);
            const requested = Number(query.limit ?? 100);
            if (!Number.isInteger(requested) || requested < 1 || requested > 200) throw fail("History limit must be an integer from 1 to 200.", 400);
            const cursor = readCursor(query.cursor);
            const replacements = { companyUuid, take: requested + 1 };
            // Stable keyset pagination preserves microseconds and resolves equal timestamps.
            const older = cursor ? ` AND (created_at < :at OR (created_at = :at AND event_id < :event))` : "";
            // Each source has its own tenant predicate. Cursors can only narrow that scope.
            const parts = [
                { source: "company_profile", table: "company_profile_history", tenant: "company_uuid", entity: "company_uuid", version: "company_profile_version", actor: "actor_type", name: "NULL", section: "NULL" },
                { source: "office_policy", table: "site_policy_history", tenant: "company_uuid", entity: "site_uuid", version: "version", actor: "'user'", name: "actor_name", section: "section" },
                { source: "user_profile", table: "identity_profile_history", tenant: "tenant_id", entity: "user_uuid", version: "profile_version", actor: "actor_type", name: "NULL", section: "NULL" },
            ].map((item) => {
                // These histories were introduced separately and do not share a
                // collation. Normalize only this read projection, not stored data.
                const text = (expression) => `CONVERT(${expression} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;
                // When source ordering differs, equal-time rows are wholly included/excluded.
                const predicate = !cursor ? "" : item.source === cursor.source ? older
                    : item.source < cursor.source ? " AND created_at <= :at" : " AND created_at < :at";
                return `(SELECT ${text(`'${item.source}'`)} AS source_key, ${text('event_id')} AS event_id, ${text(item.entity)} AS entity_uuid,
                    CAST(${item.version} AS CHAR) AS version, ${text('actor_uuid')} AS actor_uuid, ${text(item.actor)} AS actor_type, ${text(item.name)} AS actor_name,
                    ${text('correlation_id')} AS correlation_id, ${text(item.section)} AS section, ${text('before_state')} AS before_state, ${text('after_state')} AS after_state,
                    ${text("DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f')")} AS sort_at
                    FROM ${item.table} WHERE ${item.tenant} = :companyUuid${predicate}
                    ORDER BY created_at DESC, event_id DESC LIMIT :take)`;
            });
            if (cursor) Object.assign(replacements, { at: cursor.at, event: cursor.event });
            let rows;
            try {
                rows = await sequelize.query(`${parts.join(" UNION ALL ")} ORDER BY sort_at DESC, source_key DESC, event_id DESC LIMIT :take`, {
                    replacements, type: "SELECT", logging: false,
                });
            } catch (_) {
                // Never turn a missing table or failed database read into "no changes".
                throw fail("Central history is unavailable; no complete result is claimed.", 503);
            }
            const page = rows.slice(0, requested);
            return {
                rows: page.map(normalize), sources: SOURCES, limit: requested,
                next_cursor: rows.length > requested ? cursorFor(page[page.length - 1]) : null,
                coverage: "Committed user/company profiles and office policies only; not all application actions.",
                values: "Redacted and size-limited excerpts. No secrets are returned.",
            };
        },
    };
}
module.exports = { createCentralAuditHistoryService, normalize, readCursor, cursorFor };
