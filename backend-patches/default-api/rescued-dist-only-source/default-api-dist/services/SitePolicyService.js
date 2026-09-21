"use strict";
/* Versioned office policy sections in the main database.
 * Every save, history row and propagation event commits in one transaction. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeSectionSettings = exports.SitePolicyError = void 0;
const sequelize_1 = require("sequelize");
const uuid_1 = require("uuid");
const database_1 = require("../config/database");
const companyRuleFlags_1 = require("../helpers/companyRuleFlags");
const policyRegistry_1 = require("./policyRegistry");
const sitePolicyEvent_1 = require("./sitePolicyEvent");
const ROW_COLUMNS = "uuid, company_uuid, site_uuid, section, settings, version, updated_by, updated_by_name, updated_at";
const QUALIFIED_ROW_COLUMNS = "p.uuid, p.company_uuid, p.site_uuid, p.section, p.settings, p.version, p.updated_by, p.updated_by_name, p.updated_at";
class SitePolicyError extends Error {
    constructor(message, status, data) {
        super(message);
        this.status = status;
        this.name = "SitePolicyError";
        this.data = data;
    }
}
exports.SitePolicyError = SitePolicyError;
/* Office voicemail policy governs voicemail-to-text only. A person's PIN and
   shared-mailbox recipients are private user data and must never be copied into
   an office row or returned by the company management endpoint. */
const sanitizeSectionSettings = (section, settings) => {
    if (section !== "voicemail_pin")
        return settings;
    const node = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
    const safe = {};
    ["voicemail_to_text", "apply", "locked", "override"].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(node, key))
            safe[key] = node[key];
    });
    return safe;
};
exports.sanitizeSectionSettings = sanitizeSectionSettings;
const toRow = (raw) => {
    var _b, _c;
    const snapshot = (0, sitePolicyEvent_1.toSitePolicySnapshot)(raw);
    return Object.assign(Object.assign({}, snapshot), { settings: (0, exports.sanitizeSectionSettings)(snapshot.section, snapshot.settings), updated_by: (_b = raw === null || raw === void 0 ? void 0 : raw.updated_by) !== null && _b !== void 0 ? _b : null, updated_by_name: (_c = raw === null || raw === void 0 ? void 0 : raw.updated_by_name) !== null && _c !== void 0 ? _c : null });
};
const requireSection = (section) => {
    if (!(0, sitePolicyEvent_1.isOfficePolicySection)(section)) {
        throw new SitePolicyError("Office policy section is not allowed. Company-only security, roles, permissions and billing settings cannot be set at office level.", 400);
    }
    return section;
};
const assertSite = (companyUuid_1, siteUuid_1, transaction_1, ...args_1) => __awaiter(void 0, [companyUuid_1, siteUuid_1, transaction_1, ...args_1], void 0, function* (companyUuid, siteUuid, transaction, forUpdate = false) {
    const rows = yield database_1.sequelize.query(`select uuid from sites where uuid = ? and company_uuid = ? and deleted_at is null limit 1${forUpdate ? " for update" : ""}`, { replacements: [siteUuid, companyUuid], type: sequelize_1.QueryTypes.SELECT, transaction });
    if (!rows[0])
        throw new SitePolicyError("Office could not be found in your company.", 404);
});
const selectOne = (companyUuid_1, siteUuid_1, section_1, transaction_1, ...args_1) => __awaiter(void 0, [companyUuid_1, siteUuid_1, section_1, transaction_1, ...args_1], void 0, function* (companyUuid, siteUuid, section, transaction, forUpdate = false) {
    const rows = yield database_1.sequelize.query(`select ${ROW_COLUMNS} from site_policy_sections where company_uuid = ? and site_uuid = ? and section = ?${forUpdate ? " for update" : ""}`, {
        replacements: [companyUuid, siteUuid, section],
        type: sequelize_1.QueryTypes.SELECT,
        transaction,
    });
    return rows[0] ? toRow(rows[0]) : null;
});
class SitePolicyService {
}
_a = SitePolicyService;
SitePolicyService.listCompany = (companyUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield database_1.sequelize.query(`select ${QUALIFIED_ROW_COLUMNS}
               from site_policy_sections p
               join sites s on s.uuid = p.site_uuid and s.company_uuid = p.company_uuid
              where p.company_uuid = ? and s.deleted_at is null
              order by p.site_uuid, p.section`, { replacements: [companyUuid], type: sequelize_1.QueryTypes.SELECT });
    const sites = {};
    rows.forEach((raw) => {
        const row = toRow(raw);
        if (!sites[row.site_uuid])
            sites[row.site_uuid] = {};
        sites[row.site_uuid][row.section] = row;
    });
    return sites;
});
SitePolicyService.list = (companyUuid, siteUuid) => __awaiter(void 0, void 0, void 0, function* () {
    yield assertSite(companyUuid, siteUuid);
    const rows = yield database_1.sequelize.query(`select ${ROW_COLUMNS} from site_policy_sections where company_uuid = ? and site_uuid = ? order by section`, { replacements: [companyUuid, siteUuid], type: sequelize_1.QueryTypes.SELECT });
    const sections = {};
    rows.forEach((raw) => {
        const row = toRow(raw);
        sections[row.section] = row;
    });
    return sections;
});
SitePolicyService.get = (companyUuid, siteUuid, section) => __awaiter(void 0, void 0, void 0, function* () {
    const safeSection = requireSection(section);
    yield assertSite(companyUuid, siteUuid);
    return selectOne(companyUuid, siteUuid, safeSection);
});
SitePolicyService.effective = (companyUuid, siteUuid) => __awaiter(void 0, void 0, void 0, function* () {
    if (!companyUuid || !siteUuid)
        return { source: "none", settings: {}, versions: {} };
    const rows = yield database_1.sequelize.query(`select ${ROW_COLUMNS} from site_policy_sections where company_uuid = ? and site_uuid = ? order by section`, { replacements: [companyUuid, siteUuid], type: sequelize_1.QueryTypes.SELECT });
    if (!rows.length)
        return { source: "none", settings: {}, versions: {} };
    const settings = {};
    const versions = {};
    rows.forEach((raw) => {
        const row = toRow(raw);
        settings[row.section] = row.settings;
        versions[row.section] = row.version;
    });
    return { source: "site_policy_sections", settings, versions };
});
SitePolicyService.lockedViolations = (companyUuid, siteUuid, storedSettings, incomingSettings) => __awaiter(void 0, void 0, void 0, function* () {
    const policy = yield _a.effective(companyUuid, siteUuid);
    if (policy.source === "none")
        return [];
    return (0, companyRuleFlags_1.lockedFieldViolations)(policy.settings, storedSettings, incomingSettings);
});
SitePolicyService.history = (companyUuid_1, siteUuid_1, section_1, ...args_1) => __awaiter(void 0, [companyUuid_1, siteUuid_1, section_1, ...args_1], void 0, function* (companyUuid, siteUuid, section, limit = 50) {
    const safeSection = requireSection(section);
    yield assertSite(companyUuid, siteUuid);
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const rows = yield database_1.sequelize.query(`select event_id, section_uuid, company_uuid, site_uuid, section, version,
                    actor_uuid, actor_name, correlation_id, before_state, after_state, created_at
               from site_policy_history
              where company_uuid = ? and site_uuid = ? and section = ?
              order by id desc limit ${safeLimit}`, { replacements: [companyUuid, siteUuid, safeSection], type: sequelize_1.QueryTypes.SELECT });
    return rows.map((row) => (Object.assign(Object.assign({}, row), { version: Number(row.version || 0), before_state: (0, sitePolicyEvent_1.parsePolicyJson)(row.before_state), after_state: (0, sitePolicyEvent_1.parsePolicyJson)(row.after_state) })));
});
SitePolicyService.save = (input) => __awaiter(void 0, void 0, void 0, function* () {
    const section = requireSection(input.section);
    if (!(0, sitePolicyEvent_1.isSectionSettings)(input.settings)) {
        throw new SitePolicyError("settings must be a JSON object.", 400);
    }
    const validationErrors = (0, policyRegistry_1.validateOfficePolicySettings)(section, input.settings);
    if (validationErrors.length) {
        throw new SitePolicyError("Office policy settings are not valid.", 400, {
            validation_errors: validationErrors,
        });
    }
    const sectionSettings = (0, exports.sanitizeSectionSettings)(section, input.settings);
    const expectedVersion = Number(input.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
        throw new SitePolicyError("version is required and must be a non-negative integer.", 400);
    }
    /* A valid caller-supplied correlation UUID is the idempotency key. The
       generated fallback keeps ordinary one-off saves unchanged. */
    const correlationId = (0, sitePolicyEvent_1.acceptedSitePolicyCorrelationId)(input.correlationId, (0, uuid_1.v4)());
    return database_1.sequelize.transaction((transaction) => __awaiter(void 0, void 0, void 0, function* () {
        var _b;
        yield assertSite(input.companyUuid, input.siteUuid, transaction, true);
        const current = yield selectOne(input.companyUuid, input.siteUuid, section, transaction, true);
        const priorRows = yield database_1.sequelize.query(`select event_id, after_state from site_policy_history
                  where company_uuid = ? and site_uuid = ? and section = ? and correlation_id = ?
                  order by id desc limit 1`, {
            replacements: [input.companyUuid, input.siteUuid, section, correlationId],
            type: sequelize_1.QueryTypes.SELECT,
            transaction,
        });
        if (priorRows[0]) {
            const priorState = (0, sitePolicyEvent_1.parsePolicyJson)(priorRows[0].after_state);
            const prior = priorState ? toRow(priorState) : null;
            if (!prior || (0, sitePolicyEvent_1.canonicalPolicyJson)(prior.settings) !== (0, sitePolicyEvent_1.canonicalPolicyJson)(sectionSettings)) {
                throw new SitePolicyError("This correlation ID was already used for a different office policy value.", 409, { idempotency_conflict: true, current });
            }
            return {
                row: prior,
                changed: false,
                event_id: String(priorRows[0].event_id),
                correlation_id: correlationId,
                replayed: true,
            };
        }
        const currentVersion = (_b = current === null || current === void 0 ? void 0 : current.version) !== null && _b !== void 0 ? _b : 0;
        if (expectedVersion !== currentVersion) {
            throw new SitePolicyError(`This office policy was changed by someone else (you have version ${expectedVersion}, the server has ${currentVersion}). Reload and try again.`, 409, { conflict: true, current });
        }
        if (current && (0, sitePolicyEvent_1.canonicalPolicyJson)(current.settings) === (0, sitePolicyEvent_1.canonicalPolicyJson)(sectionSettings)) {
            return { row: current, changed: false, event_id: null, correlation_id: null };
        }
        const sectionUuid = (current === null || current === void 0 ? void 0 : current.uuid) || (0, uuid_1.v4)();
        const version = currentVersion + 1;
        const actorUuid = String(input.actorUuid || "").slice(0, 36) || null;
        const actorName = String(input.actorName || "").trim().slice(0, 120) || null;
        const json = JSON.stringify(sectionSettings);
        if (current) {
            yield database_1.sequelize.query(`update site_policy_sections set settings = ?, version = ?, updated_by = ?,
                            updated_by_name = ?, updated_at = now()
                      where uuid = ? and company_uuid = ? and site_uuid = ?`, {
                replacements: [json, version, actorUuid, actorName, sectionUuid, input.companyUuid, input.siteUuid],
                transaction,
            });
        }
        else {
            yield database_1.sequelize.query(`insert into site_policy_sections
                        (uuid, company_uuid, site_uuid, section, settings, version,
                         updated_by, updated_by_name, created_at, updated_at)
                     values (?, ?, ?, ?, ?, ?, ?, ?, now(), now())`, {
                replacements: [sectionUuid, input.companyUuid, input.siteUuid, section, json, version, actorUuid, actorName],
                transaction,
            });
        }
        const saved = yield selectOne(input.companyUuid, input.siteUuid, section, transaction);
        if (!saved)
            throw new SitePolicyError("Saved office policy could not be read back.", 500);
        const eventId = (0, uuid_1.v4)();
        const occurredAt = new Date().toISOString();
        /* MySQL DATETIME does not accept the ISO `T`/`Z` form in strict mode.
           Keep ISO-8601 in the event contract, but bind the same UTC instant
           in the database's accepted millisecond DATETIME representation. */
        const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
        const event = (0, sitePolicyEvent_1.buildSitePolicyEvent)({
            eventId,
            correlationId,
            actorId: actorUuid,
            actorName,
            before: current,
            after: saved,
            occurredAt,
        });
        yield database_1.sequelize.query(`insert into site_policy_history
                    (event_id, section_uuid, company_uuid, site_uuid, section, version,
                     actor_uuid, actor_name, correlation_id, before_state, after_state, created_at)
                 values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, {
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
        });
        yield database_1.sequelize.query(`insert into domain_outbox
                    (event_id, event_type, tenant_id, aggregate_type, aggregate_id,
                     aggregate_version, correlation_id, payload, status, attempts,
                     available_at, created_at, updated_at)
                 values (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, now(), now(), now())`, {
            replacements: [
                eventId,
                sitePolicyEvent_1.SITE_POLICY_EVENT_TYPE,
                input.companyUuid,
                sitePolicyEvent_1.SITE_POLICY_AGGREGATE_TYPE,
                sectionUuid,
                version,
                correlationId,
                JSON.stringify(event),
            ],
            transaction,
        });
        return { row: saved, changed: true, event_id: eventId, correlation_id: correlationId };
    }));
});
/* Read-only validation for a bulk command. It performs the same section,
   schema, tenant and optimistic-version checks as save, but creates no
   policy row, history row or outbox event. */
SitePolicyService.bulkPreview = (input) => __awaiter(void 0, void 0, void 0, function* () {
    var _b, _c, _d;
    if (!Array.isArray(input.changes) || input.changes.length < 1) {
        throw new SitePolicyError("changes must contain at least one office policy update.", 400);
    }
    if (input.changes.length > 300) {
        throw new SitePolicyError("A bulk office policy command may contain at most 300 section updates.", 400);
    }
    const changes = input.changes;
    const seen = new Set();
    const correlationId = (0, sitePolicyEvent_1.acceptedSitePolicyCorrelationId)(input.correlationId, (0, uuid_1.v4)());
    const results = [];
    for (const change of changes) {
        const siteUuid = String((change === null || change === void 0 ? void 0 : change.site_uuid) || "").trim();
        const requestedSection = String((change === null || change === void 0 ? void 0 : change.section) || "");
        try {
            const section = requireSection(change === null || change === void 0 ? void 0 : change.section);
            if (!siteUuid)
                throw new SitePolicyError("Every bulk update requires site_uuid.", 400);
            const key = `${siteUuid}:${section}`;
            if (seen.has(key))
                throw new SitePolicyError(`Duplicate office policy update for ${key}.`, 400);
            seen.add(key);
            if (!(0, sitePolicyEvent_1.isSectionSettings)(change.settings)) {
                throw new SitePolicyError("settings must be a JSON object.", 400);
            }
            const validationErrors = (0, policyRegistry_1.validateOfficePolicySettings)(section, change.settings);
            if (validationErrors.length) {
                throw new SitePolicyError("Office policy settings are not valid.", 400, {
                    validation_errors: validationErrors,
                });
            }
            yield assertSite(input.companyUuid, siteUuid);
            const current = yield selectOne(input.companyUuid, siteUuid, section);
            const expectedVersion = Number(change.version);
            if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
                throw new SitePolicyError("version is required and must be a non-negative integer.", 400);
            }
            const currentVersion = (_b = current === null || current === void 0 ? void 0 : current.version) !== null && _b !== void 0 ? _b : 0;
            const proposed = (0, exports.sanitizeSectionSettings)(section, change.settings);
            const conflict = expectedVersion !== currentVersion;
            results.push(Object.assign({ site_uuid: siteUuid, section, ok: !conflict, changed: !conflict && (!current || (0, sitePolicyEvent_1.canonicalPolicyJson)(current.settings) !== (0, sitePolicyEvent_1.canonicalPolicyJson)(proposed)), proposed_settings: proposed, current,
                conflict }, (conflict ? {
                status: 409,
                message: `This office policy is at version ${currentVersion}, not ${expectedVersion}.`,
            } : {})));
        }
        catch (error) {
            const policyError = error instanceof SitePolicyError ? error : null;
            results.push({
                site_uuid: siteUuid,
                section: requestedSection,
                ok: false,
                status: (policyError === null || policyError === void 0 ? void 0 : policyError.status) || 500,
                message: (policyError === null || policyError === void 0 ? void 0 : policyError.message) || "Office policy could not be previewed.",
                conflict: Boolean((_c = policyError === null || policyError === void 0 ? void 0 : policyError.data) === null || _c === void 0 ? void 0 : _c.conflict),
                current: ((_d = policyError === null || policyError === void 0 ? void 0 : policyError.data) === null || _d === void 0 ? void 0 : _d.current) || null,
            });
        }
    }
    return { correlation_id: correlationId, preview: true, results };
});
/* One HTTP command may update several offices, while every office section
   retains its own optimistic version, immutable history row and outbox event.
   Results are returned per target so one stale office cannot hide successful
   changes to the others. All events from the command share one correlation ID. */
SitePolicyService.bulkSave = (input) => __awaiter(void 0, void 0, void 0, function* () {
    var _b, _c;
    if (!Array.isArray(input.changes) || input.changes.length < 1) {
        throw new SitePolicyError("changes must contain at least one office policy update.", 400);
    }
    if (input.changes.length > 300) {
        throw new SitePolicyError("A bulk office policy command may contain at most 300 section updates.", 400);
    }
    const changes = input.changes;
    const seen = new Set();
    changes.forEach((change) => {
        const siteUuid = String((change === null || change === void 0 ? void 0 : change.site_uuid) || "").trim();
        const section = requireSection(change === null || change === void 0 ? void 0 : change.section);
        if (!siteUuid)
            throw new SitePolicyError("Every bulk update requires site_uuid.", 400);
        const key = `${siteUuid}:${section}`;
        if (seen.has(key)) {
            throw new SitePolicyError(`Duplicate office policy update for ${key}.`, 400);
        }
        seen.add(key);
    });
    const correlationId = (0, sitePolicyEvent_1.acceptedSitePolicyCorrelationId)(input.correlationId, (0, uuid_1.v4)());
    const results = [];
    for (const change of changes) {
        const siteUuid = String(change.site_uuid || "").trim();
        const section = requireSection(change.section);
        try {
            const saved = yield _a.save({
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
        }
        catch (error) {
            const policyError = error instanceof SitePolicyError ? error : null;
            results.push({
                site_uuid: siteUuid,
                section,
                ok: false,
                status: (policyError === null || policyError === void 0 ? void 0 : policyError.status) || 500,
                message: (policyError === null || policyError === void 0 ? void 0 : policyError.message) || "Office policy could not be saved.",
                conflict: Boolean((_b = policyError === null || policyError === void 0 ? void 0 : policyError.data) === null || _b === void 0 ? void 0 : _b.conflict),
                current: ((_c = policyError === null || policyError === void 0 ? void 0 : policyError.data) === null || _c === void 0 ? void 0 : _c.current) || null,
            });
        }
    }
    return { correlation_id: correlationId, results };
});
exports.default = SitePolicyService;
