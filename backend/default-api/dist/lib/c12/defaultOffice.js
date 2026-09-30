"use strict";
/* Exactly one default office per company, and what falls back to it.
 *
 * WHAT IS ALREADY THERE — and the spec is wrong about this
 *
 * The handover pack lists the default-office flag as MISSING, measured against
 * the FRONTEND. The service and the live database disagree. Verified on 181
 * (live, read-only, 21 Sep 2026):
 *   - `sites.is_default` EXISTS. Model: default-api src/models/Site.ts:121.
 *   - It is populated: 83 sites flagged 1, 28 flagged 0.
 *   - Every company with sites has EXACTLY ONE default today — the
 *     `SELECT n, COUNT(*) FROM (... SUM(is_default=1) n ... GROUP BY
 *     company_uuid)` roll-up returns a single row, n=1, 83 companies.
 * So there is nothing to backfill and nothing to add. What is missing is the
 * ENFORCEMENT — nothing stops a second default, nothing stops the only default
 * being deleted — and any way for an admin to see or change it.
 *
 * WHY A "PARTIAL UNIQUE INDEX" IS NOT WHAT SHIPS HERE
 *
 * MySQL has no partial index, so `UNIQUE (company_uuid, is_default)` would also
 * forbid a company having two NON-default offices. The enforcement is therefore
 * a transaction: clear the old default and set the new one in one statement
 * pair inside one transaction, with the row locked. This module is the decision
 * half of that; the service does the locking.
 *
 * No React, no I/O. tests/default-office-test.cjs proves it.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.tooManyDefaults = exports.proposeDefaults = exports.resolveOffice = exports.planDefaultChange = exports.checkClearDefault = exports.checkDeleteOffice = exports.shouldBecomeDefault = exports.defaultOffice = exports.isDefaultOffice = void 0;
/** `sites.is_default` is BOOLEAN in the model and varchar(50) in the live
    table, so 1, "1", true and "true" all have to read as yes. */
const isDefaultOffice = (office) => {
    const value = office === null || office === void 0 ? void 0 : office.is_default;
    if (value === true || value === 1)
        return true;
    const text = String(value !== null && value !== void 0 ? value : '').trim().toLowerCase();
    return text === '1' || text === 'true' || text === 'y' || text === 'yes';
};
exports.isDefaultOffice = isDefaultOffice;
const live = (offices) => offices.filter((office) => !office.deleted_at);
const defaultOffice = (offices) => live(offices).find(exports.isDefaultOffice);
exports.defaultOffice = defaultOffice;
/**
 * The first office a company ever gets is its default. Called at sign-up and
 * whenever an office is added, so a company that somehow has none acquires one
 * rather than staying broken.
 */
const shouldBecomeDefault = (existing) => !(0, exports.defaultOffice)(existing);
exports.shouldBecomeDefault = shouldBecomeDefault;
/**
 * May this office be deleted?
 *
 * The default may go, but only in the same action that names its replacement.
 * "Un-flag it first, then delete it" is not offered, because between those two
 * clicks the company has no default and anything unassigned has nowhere to go.
 */
const checkDeleteOffice = (uuid, offices, successorUuid) => {
    const remaining = live(offices).filter((office) => office.uuid !== uuid);
    const target = live(offices).find((office) => office.uuid === uuid);
    if (!target)
        return { ok: false, code: 'NOT_FOUND', message: 'That location no longer exists.' };
    if (!(0, exports.isDefaultOffice)(target))
        return { ok: true };
    if (!remaining.length) {
        return {
            ok: false,
            code: 'LAST_OFFICE',
            message: 'This is the only location. A company always has one, because numbers, '
                + 'people and phones that belong to no location fall back to it.',
        };
    }
    if (!successorUuid) {
        return {
            ok: false,
            code: 'NO_SUCCESSOR',
            message: `${target.name} is the default location. Choose which location takes over before deleting it.`,
        };
    }
    if (!remaining.some((office) => office.uuid === successorUuid)) {
        return { ok: false, code: 'NOT_FOUND', message: 'The location you chose to take over does not exist.' };
    }
    return { ok: true };
};
exports.checkDeleteOffice = checkDeleteOffice;
/** May this office stop being the default? Only by another taking over. */
const checkClearDefault = (uuid, offices, successorUuid) => {
    const target = live(offices).find((office) => office.uuid === uuid);
    if (!target)
        return { ok: false, code: 'NOT_FOUND', message: 'That location no longer exists.' };
    if (!(0, exports.isDefaultOffice)(target))
        return { ok: true };
    if (!successorUuid || successorUuid === uuid) {
        return {
            ok: false,
            code: 'NO_SUCCESSOR',
            message: 'Choose the location that becomes the default instead.',
        };
    }
    if (!live(offices).some((office) => office.uuid === successorUuid)) {
        return { ok: false, code: 'NOT_FOUND', message: 'The location you chose does not exist.' };
    }
    return { ok: true };
};
exports.checkClearDefault = checkClearDefault;
const planDefaultChange = (offices, newDefaultUuid) => ({
    clear: live(offices)
        .filter((office) => (0, exports.isDefaultOffice)(office) && office.uuid !== newDefaultUuid)
        .map((office) => office.uuid),
    set: live(offices).some((office) => office.uuid === newDefaultUuid) ? newDefaultUuid : null,
});
exports.planDefaultChange = planDefaultChange;
/* ---- What falls back to it ----------------------------------------------- */
/**
 * The office a number, person or device belongs to when its own is unset.
 *
 * Returns null rather than guessing when a company has no default at all. A
 * caller that silently picks the first office in a list is how a handset in
 * Mumbai ends up sending Delhi's street address to the emergency services.
 */
const resolveOffice = (ownSiteUuid, offices) => {
    const own = ownSiteUuid ? live(offices).find((office) => office.uuid === ownSiteUuid) : undefined;
    if (own)
        return own;
    return (0, exports.defaultOffice)(offices) || null;
};
exports.resolveOffice = resolveOffice;
/**
 * Companies with no default, and the office a repair WOULD pick — the oldest.
 *
 * It only reports. The script that runs it is SELECT-only on purpose: 181 has
 * exactly one default per company today, so a backfill that "fixed" anything
 * would be a backfill acting on a misreading.
 */
const proposeDefaults = (byCompany) => byCompany
    .filter((entry) => live(entry.offices).length > 0 && !(0, exports.defaultOffice)(entry.offices))
    .map((entry) => {
    const oldest = live(entry.offices)
        .slice()
        .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))[0];
    return {
        company_uuid: entry.company_uuid,
        propose_uuid: oldest.uuid,
        propose_name: oldest.name,
        office_count: live(entry.offices).length,
    };
});
exports.proposeDefaults = proposeDefaults;
/** Companies with more than one default — the other half of the report. */
const tooManyDefaults = (byCompany) => byCompany
    .map((entry) => ({ company_uuid: entry.company_uuid, offices: live(entry.offices).filter(exports.isDefaultOffice) }))
    .filter((entry) => entry.offices.length > 1);
exports.tooManyDefaults = tooManyDefaults;
