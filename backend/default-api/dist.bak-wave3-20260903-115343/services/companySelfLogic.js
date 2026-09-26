"use strict";
/* The rules for what a company admin may change about their own company.
   No database, no imports, so the rules can be unit-tested on their own.

   Six columns of the `companies` row, and nothing else:
   name, address, city, state, country, postal_code.

   Everything else on that row - plan, billing, Stripe, allowed countries,
   plan features, db_name - is not on this list, so a body that sends it is
   simply ignored. Compare `/api/admin/company/upsert`, which is for platform
   staff and takes plan_features and allow_country too.

   Sizes come from the columns themselves (src/models/Company.ts), because the
   database is strict and a value one character too long fails the whole
   save: name VARCHAR(100), address VARCHAR(100), city/state/country
   VARCHAR(35), postal_code VARCHAR(10).

   Country and state are stored as ISO codes, because that is what signup
   writes ("IN", "MH") and what the website's selects send. Country must be a
   two-letter ISO 3166-1 code. State is the subdivision part of an ISO 3166-2
   code as the website's country/state list gives it: usually letters ("MH",
   "CA"), sometimes digits ("13" for a Japanese prefecture, "05"), up to ten
   characters. Both are upper-cased before checking so "in" and "IN" are the
   same thing. Cities have no code and are stored by name. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.pickCompanySelf = exports.changedCompanyFields = exports.sanitiseCompanySelf = exports.COMPANY_SELF_READ_COLUMNS = exports.COMPANY_SELF_FIELDS = exports.COMPANY_POSTAL_CODE_MAX = exports.COMPANY_CITY_MAX = exports.COMPANY_ADDRESS_MAX = exports.COMPANY_NAME_MAX = exports.COMPANY_NAME_MIN = void 0;
exports.COMPANY_NAME_MIN = 2;
exports.COMPANY_NAME_MAX = 100;
exports.COMPANY_ADDRESS_MAX = 100;
exports.COMPANY_CITY_MAX = 35;
exports.COMPANY_POSTAL_CODE_MAX = 10;
exports.COMPANY_SELF_FIELDS = ["name", "address", "city", "state", "country", "postal_code"];
/* What `/api/company/self` returns. `uuid` and `updated_at` are read-only. */
exports.COMPANY_SELF_READ_COLUMNS = ["uuid", "name", "address", "city", "state", "country", "postal_code", "updated_at"];
const COUNTRY_CODE = /^[A-Z]{2}$/;
const STATE_CODE = /^[A-Z0-9]{1,10}$/;
/* Letters, digits, spaces and a dash cover every postal format in use
   ("400001", "SW1A 1AA", "12345-6789"). */
const POSTAL_CODE = /^[A-Za-z0-9][A-Za-z0-9 -]{0,9}$/;
const cleanText = (value) => String(value !== null && value !== void 0 ? value : "").replace(/\s+/g, " ").trim();
/* Only the keys that were sent come back, so a screen saving one field does
   not blank the other five. On the optional fields, an empty string or null
   means "clear it"; the name can never be cleared. Unknown keys are dropped. */
const sanitiseCompanySelf = (body) => {
    const raw = (body && typeof body === "object" ? body : {});
    const values = {};
    if ("name" in raw) {
        const v = cleanText(raw.name);
        if (v.length < exports.COMPANY_NAME_MIN)
            return { ok: false, message: `Company name needs at least ${exports.COMPANY_NAME_MIN} characters.` };
        if (v.length > exports.COMPANY_NAME_MAX)
            return { ok: false, message: `Company name can be at most ${exports.COMPANY_NAME_MAX} characters.` };
        values.name = v;
    }
    if ("address" in raw) {
        const v = cleanText(raw.address);
        if (v.length > exports.COMPANY_ADDRESS_MAX)
            return { ok: false, message: `Street address can be at most ${exports.COMPANY_ADDRESS_MAX} characters.` };
        values.address = v || null;
    }
    if ("city" in raw) {
        const v = cleanText(raw.city);
        if (v.length > exports.COMPANY_CITY_MAX)
            return { ok: false, message: `City can be at most ${exports.COMPANY_CITY_MAX} characters.` };
        values.city = v || null;
    }
    if ("state" in raw) {
        const v = cleanText(raw.state).toUpperCase();
        if (v && !STATE_CODE.test(v))
            return { ok: false, message: "State must be a short code like MH or CA." };
        values.state = v || null;
    }
    if ("country" in raw) {
        const v = cleanText(raw.country).toUpperCase();
        if (v && !COUNTRY_CODE.test(v))
            return { ok: false, message: "Country must be a two-letter code like IN or US." };
        values.country = v || null;
    }
    if ("postal_code" in raw) {
        const v = cleanText(raw.postal_code);
        if (v && !POSTAL_CODE.test(v)) {
            return { ok: false, message: `Postal code can be at most ${exports.COMPANY_POSTAL_CODE_MAX} letters, digits, spaces or dashes.` };
        }
        values.postal_code = v || null;
    }
    if (!Object.keys(values).length) {
        return { ok: false, message: "Nothing to save. Send at least one of: " + exports.COMPANY_SELF_FIELDS.join(", ") + "." };
    }
    return { ok: true, values };
};
exports.sanitiseCompanySelf = sanitiseCompanySelf;
/* Which of the accepted values actually differ from the row as it is now.
   Used for the change log line and for the `changed` list in the response,
   so saving the same value twice is recorded as no change. Compares as
   strings with empty and null treated alike, because that is how the
   columns hold them. */
const changedCompanyFields = (before, values) => {
    const norm = (v) => {
        const s = String(v !== null && v !== void 0 ? v : "").trim();
        return s ? s : null;
    };
    const out = [];
    for (const field of exports.COMPANY_SELF_FIELDS) {
        if (!(field in values))
            continue;
        const from = norm(before === null || before === void 0 ? void 0 : before[field]);
        const to = norm(values[field]);
        if (from !== to)
            out.push({ field, from, to });
    }
    return out;
};
exports.changedCompanyFields = changedCompanyFields;
/* Only the read-safe columns, whatever the row object carries. */
const pickCompanySelf = (row) => {
    var _a;
    if (!row || typeof row !== "object")
        return null;
    const out = {};
    for (const col of exports.COMPANY_SELF_READ_COLUMNS)
        out[col] = (_a = row[col]) !== null && _a !== void 0 ? _a : null;
    return out;
};
exports.pickCompanySelf = pickCompanySelf;
