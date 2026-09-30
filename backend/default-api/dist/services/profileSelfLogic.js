"use strict";
/* The rules for what a person may change about themselves, with no database
   and no imports so they can be unit-tested and shared word for word with the
   screen.

   Five fields, nothing else. Role, email, extension, site: not here, on
   purpose. `/api/user/update` takes a whole record and lets a body carry a
   role; this endpoint takes five named strings and drops everything else on
   the floor. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.missingColumns = exports.SELF_PROFILE_NEW_COLUMNS = exports.sanitiseSelfProfile = exports.SELF_PROFILE_FIELDS = exports.INTERFACE_LANGUAGE_MAX = exports.PRONOUNS_MAX = exports.JOB_TITLE_MAX = exports.LAST_NAME_MAX = exports.FIRST_NAME_MAX = void 0;
exports.FIRST_NAME_MAX = 50;
exports.LAST_NAME_MAX = 50;
/* users.job_title is varchar(30) and the database is strict. */
exports.JOB_TITLE_MAX = 30;
exports.PRONOUNS_MAX = 40;
exports.INTERFACE_LANGUAGE_MAX = 10;
exports.SELF_PROFILE_FIELDS = ["first_name", "last_name", "job_title", "pronouns", "interface_language"];
/* Language tags like "en", "en-US", "pt-BR": letters, an optional region. */
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const cleanText = (value) => String(value !== null && value !== void 0 ? value : "").replace(/\s+/g, " ").trim();
/* Only the keys that were sent are returned, so a screen that saves two fields
   does not blank the other three. `null` (or an empty string) on an optional
   field means "clear it". */
const sanitiseSelfProfile = (body) => {
    const raw = (body && typeof body === "object" ? body : {});
    const values = {};
    if ("first_name" in raw) {
        const v = cleanText(raw.first_name);
        if (v.length < 2)
            return { ok: false, message: "First name needs at least 2 characters." };
        if (v.length > exports.FIRST_NAME_MAX)
            return { ok: false, message: `First name can be at most ${exports.FIRST_NAME_MAX} characters.` };
        values.first_name = v;
    }
    if ("last_name" in raw) {
        const v = cleanText(raw.last_name);
        if (v.length < 2)
            return { ok: false, message: "Last name needs at least 2 characters." };
        if (v.length > exports.LAST_NAME_MAX)
            return { ok: false, message: `Last name can be at most ${exports.LAST_NAME_MAX} characters.` };
        values.last_name = v;
    }
    if ("job_title" in raw) {
        const v = cleanText(raw.job_title);
        if (v.length > exports.JOB_TITLE_MAX)
            return { ok: false, message: `Job title can be at most ${exports.JOB_TITLE_MAX} characters.` };
        values.job_title = v || null;
    }
    if ("pronouns" in raw) {
        const v = cleanText(raw.pronouns);
        if (v.length > exports.PRONOUNS_MAX)
            return { ok: false, message: `Pronouns can be at most ${exports.PRONOUNS_MAX} characters.` };
        values.pronouns = v || null;
    }
    if ("interface_language" in raw) {
        const v = cleanText(raw.interface_language);
        if (v && (v.length > exports.INTERFACE_LANGUAGE_MAX || !LANGUAGE_TAG.test(v))) {
            return { ok: false, message: "Interface language must be a short code like en or en-US." };
        }
        values.interface_language = v || null;
    }
    if (!Object.keys(values).length) {
        return { ok: false, message: "Nothing to save. Send at least one of: " + exports.SELF_PROFILE_FIELDS.join(", ") + "." };
    }
    return { ok: true, values };
};
exports.sanitiseSelfProfile = sanitiseSelfProfile;
/* The two new columns, as the guard and the migration both need them. One
   definition so they cannot drift. */
exports.SELF_PROFILE_NEW_COLUMNS = [
    { name: "pronouns", sql: "VARCHAR(40) NULL" },
    { name: "interface_language", sql: "VARCHAR(10) NULL" },
];
const missingColumns = (present) => {
    const have = new Set(Array.from(present, (c) => String(c).toLowerCase()));
    return exports.SELF_PROFILE_NEW_COLUMNS.filter((c) => !have.has(c.name)).map((c) => c.name);
};
exports.missingColumns = missingColumns;
