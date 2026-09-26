"use strict";
/* The shape of the `company_settings` table, and how the old record maps onto it.
 *
 * WHAT CHANGES
 *
 * Every company-wide setting used to live in one row of `user_template` named
 * "Company Default": a `settings` JSON blob with one top-level key per admin screen
 * (`operational_hours`, `recording`, `company_security`, ...) and a `greetings` blob
 * beside it. Ten screens rewrote the whole blob, so two admins saving different
 * screens at the same time overwrote each other, and nothing recorded who changed
 * what.
 *
 * `company_settings` is one row per section instead: the `settings` key becomes the
 * section name, the value becomes that row's JSON. `greetings` is a section like any
 * other. Each row carries a version and every save writes a history row.
 *
 * WHAT THIS FILE IS
 *
 * The pure part: the section-name rule, the split of an old record into rows, and the
 * fold of rows back into the object shape the rest of the platform already reads.
 * No database, no clock, so it can be tested with plain objects.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.foldSectionsIntoTemplate = exports.splitTemplateIntoSections = exports.isValidSectionSettings = exports.toObject = exports.isValidSectionName = exports.GREETINGS_SECTION = exports.SECTION_NAME_RE = void 0;
/* Lower-case, starts with a letter, underscores and digits allowed, 2 to 64
   characters. Every existing top-level key in the blob already fits this. */
exports.SECTION_NAME_RE = /^[a-z][a-z0-9_]{1,63}$/;
exports.GREETINGS_SECTION = "greetings";
const isValidSectionName = (section) => typeof section === "string" && exports.SECTION_NAME_RE.test(section);
exports.isValidSectionName = isValidSectionName;
/* The column is declared as JSON but has been written as a JSON string in places,
   so both shapes turn up. Anything unreadable becomes an empty object. */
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
exports.toObject = toObject;
/* A section's value must be JSON that is an object or an array. Scalars and null are
   refused: a section is a screen's whole record, never a single value. */
const isValidSectionSettings = (value) => value !== null && typeof value === "object";
exports.isValidSectionSettings = isValidSectionSettings;
/**
 * Split one "Company Default" record into rows.
 *
 * One row per top-level key of `settings`, plus one `greetings` row when the
 * greetings blob has anything in it. A `settings` key literally named `greetings`
 * would collide with that row; the greetings blob wins, because that is what the
 * platform has always read greetings from, and the collision is reported in
 * `skipped`.
 */
const splitTemplateIntoSections = (settings, greetings) => {
    const rows = [];
    const skipped = [];
    const settingsObject = (0, exports.toObject)(settings);
    const greetingsObject = (0, exports.toObject)(greetings);
    const hasGreetings = Object.keys(greetingsObject).length > 0;
    Object.keys(settingsObject).forEach((key) => {
        const value = settingsObject[key];
        if (!(0, exports.isValidSectionName)(key) || (key === exports.GREETINGS_SECTION && hasGreetings)) {
            skipped.push(key);
            return;
        }
        if (!(0, exports.isValidSectionSettings)(value)) {
            skipped.push(key);
            return;
        }
        rows.push({ section: key, settings: value });
    });
    if (hasGreetings) {
        rows.push({ section: exports.GREETINGS_SECTION, settings: greetingsObject });
    }
    return { rows, skipped };
};
exports.splitTemplateIntoSections = splitTemplateIntoSections;
/**
 * The reverse: rows back into the `{ settings, greetings }` pair every existing
 * reader of the company record expects. Used so the policy code can read
 * `company_settings` and the old template row through one shape.
 */
const foldSectionsIntoTemplate = (rows) => {
    const settings = {};
    let greetings = {};
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        if (!row || !(0, exports.isValidSectionName)(row.section))
            return;
        const value = typeof row.settings === "string" ? safeParse(row.settings) : row.settings;
        if (row.section === exports.GREETINGS_SECTION) {
            greetings = (0, exports.toObject)(value);
            return;
        }
        settings[row.section] = value;
    });
    return { settings, greetings };
};
exports.foldSectionsIntoTemplate = foldSectionsIntoTemplate;
const safeParse = (value) => {
    try {
        return JSON.parse(value);
    }
    catch (error) {
        return value;
    }
};
//# sourceMappingURL=companySettingsSections.js.map