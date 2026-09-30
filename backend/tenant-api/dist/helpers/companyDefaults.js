"use strict";
/* The company's own rules, read from the company's own database.
 *
 * WHERE THE RULES LIVE
 *
 * There was never a table for "the rule for everyone". Rather than add one, the
 * website keeps company-wide settings on a reserved row of the existing
 * `user_template` table, named exactly "Company Default". Its `settings` column
 * is a free-form JSON blob and each screen writes its own named section into it:
 * `company_policies`, `company_security`, `admin_scopes`, `cost_centres` and so
 * on. Nothing here invents a column or an endpoint; it reads that row.
 *
 * THE BUG THIS FIXES, WHICH IS NOT THEORETICAL
 *
 * The list this row is fetched through only ever returns rows the person asking
 * created. So a second admin opening Company info saw nothing, was told "nothing
 * saved yet", and saved a second "Company Default" row of their own. The
 * company's rules then sat split across two records, neither admin able to see
 * the other's, and nothing able to say which was the real one.
 *
 * On 30 August 2026 that had already happened to two of the nineteen live
 * companies. On one of them the call-recording and voicemail rules were on one
 * row and the holiday and policy rules were on the other.
 *
 * So this file does two things:
 *
 *   it reads every row called "Company Default", not just one, and
 *   it folds them into a single answer, most recently saved wins.
 *
 * Nothing is deleted and nothing is written. The older copy simply stops being
 * consulted, because it always loses the fold. Once an admin saves again from any
 * screen, the folded answer is written back to one row and the split heals
 * itself. A human can tidy the leftover row afterwards, at their leisure.
 *
 * WHY IT NEVER THROWS
 *
 * This is read on the request path. A company record that cannot be read must
 * mean "no rules have been set", which is how the platform behaves today — never
 * an error, and never a refusal. Every function below returns a safe empty answer
 * rather than raising.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.withCompanyDefaultRow = exports.invalidateCompanyDefaults = exports.readCompanyDefaults = exports.fetchCompanyDefaults = exports.fetchCompanyTemplateRow = exports.mergeCompanyDefaultRows = exports.COMPANY_DEFAULT_TEMPLATE_NAME = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const companySettingsSections_1 = require("./companySettingsSections");
/** The reserved row name. The website uses this exact string. */
exports.COMPANY_DEFAULT_TEMPLATE_NAME = "Company Default";
/* How long a company's rules are held before being read again. They change
   perhaps twice a year and are consulted on every call-log request, so a minute
   of staleness costs nothing and saves a query per request. Saving from any
   screen clears this straight away, so an admin never sees their own change
   arrive late. */
const CACHE_TTL_MS = 60 * 1000;
/* When the database will not answer, the empty result is held only briefly. Long
   enough to stop a broken database being asked once per request, short enough
   that the real rules come back almost as soon as it recovers. */
const FAILURE_CACHE_TTL_MS = 10 * 1000;
const cache = {};
/* The column is declared as JSON but has been written as a JSON string in places,
   so both shapes turn up. Anything unreadable becomes an empty object, which
   every reader already treats as "nothing set". */
const toObject = (value) => {
    if (!value)
        return {};
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        }
        catch (error) {
            return {};
        }
    }
    if (typeof value === "object" && !Array.isArray(value))
        return value;
    return {};
};
/* Oldest first, so a plain left-to-right merge leaves the newest value on top.
   A row with no date sorts oldest, because a row nobody can date is the one least
   safe to let win. */
const byUpdatedAtAscending = (left, right) => {
    const leftTime = new Date((left === null || left === void 0 ? void 0 : left.updated_at) || 0).getTime() || 0;
    const rightTime = new Date((right === null || right === void 0 ? void 0 : right.updated_at) || 0).getTime() || 0;
    return leftTime - rightTime;
};
/**
 * Fold however many "Company Default" rows were found into one answer.
 *
 * Pure — no database, no clock, no surprises — so the folding rule can be tested
 * on its own.
 *
 * The fold is by top-level section: `company_policies` from the newest row that
 * has one, `company_security` from the newest row that has one, and so on. It is
 * deliberately not a deep merge. Each screen owns its whole section and writes it
 * whole, so mixing two versions of one section field by field would produce a
 * setting nobody ever chose.
 */
const mergeCompanyDefaultRows = (rows) => {
    if (!Array.isArray(rows) || !rows.length)
        return null;
    const ordered = rows.slice().sort(byUpdatedAtAscending);
    const newest = ordered[ordered.length - 1];
    const settings = {};
    const greetings = {};
    ordered.forEach((row) => {
        Object.assign(settings, toObject(row === null || row === void 0 ? void 0 : row.settings));
        Object.assign(greetings, toObject(row === null || row === void 0 ? void 0 : row.greetings));
    });
    return {
        uuid: String((newest === null || newest === void 0 ? void 0 : newest.uuid) || ""),
        name: exports.COMPANY_DEFAULT_TEMPLATE_NAME,
        settings,
        greetings,
        created_by: (newest === null || newest === void 0 ? void 0 : newest.created_by) ? String(newest.created_by) : null,
        updated_at: (newest === null || newest === void 0 ? void 0 : newest.updated_at) || null,
        sourceRowCount: ordered.length,
    };
};
exports.mergeCompanyDefaultRows = mergeCompanyDefaultRows;
/**
 * Read the company's rules straight from its database, skipping the cache.
 *
 * Used where an admin must see what they just saved. Returns null when there is
 * no company record, and also when the database could not be reached — the
 * caller cannot tell the two apart on purpose, because both mean the same thing
 * to it: carry on exactly as before.
 */
/* The per-section store, folded into the same shape as the template row.
 *
 * Since 3 Sep 2026 the website writes company settings one row per section into
 * `company_settings` (see CompanySettingsRepository), and only falls back to the
 * template row on a server without that table. Until 9 Sep this helper read the
 * template row alone, so RecordingAccessFilter judged "who may listen" on a
 * record that could be months stale - Policies saved through the new store never
 * reached the gate. Sections win when any exist; a missing table or an empty one
 * means "read the old place", exactly as the switch's company_section() does.
 *
 * Returned with an empty uuid on purpose: there is no template row to send a
 * save back to, and withCompanyDefaultRow reads that as "nothing to inject". */
const fetchFromSections = async (sequelize, tenantDbName) => {
    let rows;
    try {
        rows = (await sequelize.query("SELECT section, settings, version, updated_by, updated_at FROM company_settings", { type: sequelize_1.QueryTypes.SELECT }));
    }
    catch (error) {
        const message = String((error === null || error === void 0 ? void 0 : error.message) || error);
        if (/doesn't exist|ER_NO_SUCH_TABLE|no such table/i.test(message))
            return null;
        throw error;
    }
    if (!Array.isArray(rows) || !rows.length)
        return null;
    const folded = (0, companySettingsSections_1.foldSectionsIntoTemplate)(rows);
    const ordered = rows.slice().sort(byUpdatedAtAscending);
    const newest = ordered[ordered.length - 1];
    void tenantDbName;
    return {
        uuid: "",
        name: exports.COMPANY_DEFAULT_TEMPLATE_NAME,
        settings: folded.settings,
        greetings: folded.greetings,
        created_by: (newest === null || newest === void 0 ? void 0 : newest.updated_by) ? String(newest.updated_by) : null,
        updated_at: (newest === null || newest === void 0 ? void 0 : newest.updated_at) || null,
        sourceRowCount: rows.length,
    };
};
/* The old store only: the folded "Company Default" template row(s). This is
   what the template list injects, because that list is the old store's door
   and a record with no row to save back to has no business in it. */
const fetchCompanyTemplateRow = async (tenantDbName) => {
    if (!tenantDbName)
        return null;
    try {
        const sequelize = (0, database_1.default)(tenantDbName);
        /* A plain query rather than the Sequelize model on purpose. The model
           class in this service is shared and re-pointed at whichever company's
           database was used last, which is safe enough inside one request but not
           worth the risk from a helper that many requests reach. */
        const rows = (await sequelize.query("SELECT uuid, name, settings, greetings, created_by, updated_at " +
            "FROM user_template WHERE name = :name", {
            replacements: { name: exports.COMPANY_DEFAULT_TEMPLATE_NAME },
            type: sequelize_1.QueryTypes.SELECT,
        }));
        return (0, exports.mergeCompanyDefaultRows)(rows);
    }
    catch (error) {
        console.error(`companyDefaults: could not read the company template row for ${tenantDbName}.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return null;
    }
};
exports.fetchCompanyTemplateRow = fetchCompanyTemplateRow;
const fetchCompanyDefaults = async (tenantDbName) => {
    if (!tenantDbName)
        return null;
    try {
        const sequelize = (0, database_1.default)(tenantDbName);
        const fromSections = await fetchFromSections(sequelize, tenantDbName);
        if (fromSections)
            return fromSections;
        return await (0, exports.fetchCompanyTemplateRow)(tenantDbName);
    }
    catch (error) {
        /* Logged, never raised. A company whose rules cannot be read is treated
           as a company that has not set any, which is today's behaviour. */
        console.error(`companyDefaults: could not read the company record for ${tenantDbName}.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return null;
    }
};
exports.fetchCompanyDefaults = fetchCompanyDefaults;
/**
 * The same read, held for a minute.
 *
 * This is the one the request path uses.
 */
const readCompanyDefaults = async (tenantDbName) => {
    if (!tenantDbName)
        return null;
    const cached = cache[tenantDbName];
    const now = Date.now();
    if (cached && cached.expiresAt > now)
        return cached.value;
    const value = await (0, exports.fetchCompanyDefaults)(tenantDbName);
    cache[tenantDbName] = {
        value,
        expiresAt: now + (value ? CACHE_TTL_MS : FAILURE_CACHE_TTL_MS),
    };
    return value;
};
exports.readCompanyDefaults = readCompanyDefaults;
/**
 * Forget what was read, so the next read goes to the database.
 *
 * Called after anything saves a template, so an admin who changes a rule sees it
 * take effect on their very next request rather than up to a minute later.
 * Passing no name forgets every company, which is what a bulk change would want.
 */
const invalidateCompanyDefaults = (tenantDbName) => {
    if (tenantDbName) {
        delete cache[tenantDbName];
        return;
    }
    Object.keys(cache).forEach((key) => delete cache[key]);
};
exports.invalidateCompanyDefaults = invalidateCompanyDefaults;
/**
 * Put the one true "Company Default" row into a template list.
 *
 * The list query this joins onto only returns rows the person asking created,
 * which is right for the presets people make for themselves and wrong for the
 * company's own rules. This adds the folded company row so every admin sees the
 * same one, and so the next save updates it instead of making another copy.
 *
 * It only ever adds or replaces. It never removes anything and never raises, so
 * if the extra read fails the list comes back exactly as it would have.
 *
 * `nameFilter` is whatever the caller asked to filter names by, so a search for
 * something else does not get the company row pushed into it.
 */
const withCompanyDefaultRow = async (tenantDbName, rows, page, nameFilter) => {
    const safeRows = Array.isArray(rows) ? rows : [];
    try {
        /* Only ever on the first page. Injecting a row into page four would push
           everything after it along and hand back a duplicate. */
        if (Number(page || 1) !== 1)
            return { rows: safeRows, added: 0 };
        /* Respect a name search. The list matches names loosely, so this does too. */
        const filter = String(nameFilter || "").trim().toLowerCase();
        if (filter && exports.COMPANY_DEFAULT_TEMPLATE_NAME.toLowerCase().indexOf(filter) === -1) {
            return { rows: safeRows, added: 0 };
        }
        const merged = await (0, exports.fetchCompanyTemplateRow)(tenantDbName);
        if (!merged || !merged.uuid)
            return { rows: safeRows, added: 0 };
        /* If this admin's own copy is already in the list, swap it for the folded
           one so they edit the shared record rather than their private half. */
        const existingIndex = safeRows.findIndex((row) => String((row === null || row === void 0 ? void 0 : row.name) || "") === exports.COMPANY_DEFAULT_TEMPLATE_NAME);
        if (existingIndex !== -1) {
            const next = safeRows.slice();
            next[existingIndex] = merged;
            return { rows: next, added: 0 };
        }
        return { rows: [merged].concat(safeRows), added: 1 };
    }
    catch (error) {
        console.error(`companyDefaults: could not add the company record to the template list for ${tenantDbName}.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return { rows: safeRows, added: 0 };
    }
};
exports.withCompanyDefaultRow = withCompanyDefaultRow;
//# sourceMappingURL=companyDefaults.js.map