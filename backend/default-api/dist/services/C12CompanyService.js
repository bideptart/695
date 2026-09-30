"use strict";
/* The company's caller-ID name, a number's override of it, and the default
 * office.
 *
 * THE STORE IS A COLUMN, NOT A SETTINGS SECTION, AND THAT IS A CORRECTION
 *
 * The C12 screens save the company caller-ID name into a `company_settings`
 * section called `company_caller_id_name`, in the COMPANY'S OWN tenant
 * database. They say on screen that they do, and why: no endpoint existed.
 *
 * The switch reads something else. backend-patches/fs-xml-api/c12-caller-id-name/
 * `company_caller_id_name()` runs
 *
 *     SELECT caller_id_name FROM companies WHERE uuid = %s
 *
 * against the CENTRAL database, and `number_caller_id_name()` runs
 *
 *     SELECT caller_id_name FROM did_numbers
 *      WHERE company_uuid = %s AND did_number IN (%s, %s) AND deleted_at IS NULL
 *
 * Those two columns are what migration 20260921100100-c12-manager-and-caller-id-name
 * adds. So the switch side is right and the screen's store is the wrong one:
 * a name saved into a tenant section would never be found by a call.
 *
 * This service writes the two columns the switch reads. It also reads the old
 * tenant section once, as a fallback, so a name an admin already typed is not
 * silently lost - and it never writes back there.
 *
 * VALIDATION IS THE SAME ON BOTH SIDES. lib/c12/callerIdName.ts is a
 * byte-identical twin of the frontend module, and its rules were written to
 * match `is_usable_caller_id_name()` in the Python: 15 characters, the
 * character set the dialplan will not strip, `&` refused, digits-only refused.
 * A name is validated here as well as on the screen, because a name written
 * straight into the database must not be able to put a stray character into
 * dialplan XML.
 *
 * THE DEFAULT OFFICE. sites.is_default already exists and every company on 181
 * has exactly one. What was missing is the rule: the default cannot be deleted
 * or un-flagged without naming its successor IN THE SAME TRANSACTION, and the
 * first office a company gets becomes the default. Both are here, and the
 * database guard added by 20260921100200 is the backstop underneath them.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.companyCallerIdName = companyCallerIdName;
exports.setCompanyCallerIdName = setCompanyCallerIdName;
exports.setNumberCallerIdName = setNumberCallerIdName;
exports.resolveForNumber = resolveForNumber;
exports.officesOf = officesOf;
exports.makeDefault = makeDefault;
exports.deleteOffice = deleteOffice;
exports.clearDefault = clearDefault;
exports.ensureDefaultOffice = ensureDefaultOffice;
const database_1 = require("../config/database");
const Company_1 = __importDefault(require("../models/Company"));
const Site_1 = __importDefault(require("../models/Site"));
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const callerIdName_1 = require("../lib/c12/callerIdName");
const defaultOffice_1 = require("../lib/c12/defaultOffice");
const SAFE_DB = /^[A-Za-z0-9_]+$/;
/* ---- The company default -------------------------------------------------- */
/** `companies.caller_id_name`, with the old tenant section as a fallback. */
function companyCallerIdName(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const company = yield Company_1.default.findOne({
            where: { uuid: company_uuid },
            attributes: ["uuid", "caller_id_name", "db_name"],
            raw: true,
        });
        const fromColumn = (0, callerIdName_1.normaliseCallerIdName)(company === null || company === void 0 ? void 0 : company.caller_id_name);
        if (fromColumn)
            return { name: fromColumn, source: "column" };
        /* One read of what the screens saved before this endpoint existed. It is
           never written back: the column is the store now. */
        const db = String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "").trim();
        if (db && SAFE_DB.test(db)) {
            try {
                const [rows] = yield database_1.sequelize.query(`SELECT settings FROM \`${db}\`.\`company_settings\` WHERE section = ? LIMIT 1`, { replacements: [callerIdName_1.CALLER_ID_NAME_SECTION] });
                const row = Array.isArray(rows) ? rows[0] : null;
                const raw = typeof (row === null || row === void 0 ? void 0 : row.settings) === "string" ? JSON.parse(row.settings) : row === null || row === void 0 ? void 0 : row.settings;
                const legacy = (0, callerIdName_1.normaliseCallerIdName)(raw === null || raw === void 0 ? void 0 : raw.name);
                if (legacy && (0, callerIdName_1.checkCallerIdName)(legacy).ok)
                    return { name: legacy, source: "legacy_section" };
            }
            catch (error) {
                /* A tenant with no such table is the ordinary case, not a fault. */
            }
        }
        return { name: null, source: "none" };
    });
}
/** Write the company default onto the column the switch reads. */
function setCompanyCallerIdName(company_uuid, value) {
    return __awaiter(this, void 0, void 0, function* () {
        const name = (0, callerIdName_1.normaliseCallerIdName)(value);
        const verdict = (0, callerIdName_1.checkCallerIdName)(name);
        if (!verdict.ok)
            return { ok: false, code: verdict.code, message: verdict.message };
        yield Company_1.default.update({ caller_id_name: name || null }, { where: { uuid: company_uuid } });
        return { ok: true, name: name || null };
    });
}
/* ---- The per-number override ---------------------------------------------- */
/** Write one number's own name. The company is in the WHERE, so a number that
    is not this company's cannot be renamed. */
function setNumberCallerIdName(company_uuid, number_uuid, value) {
    return __awaiter(this, void 0, void 0, function* () {
        const name = (0, callerIdName_1.normaliseCallerIdName)(value);
        const verdict = (0, callerIdName_1.checkCallerIdName)(name);
        if (!verdict.ok)
            return { ok: false, code: verdict.code, message: verdict.message };
        const number = yield DIDNumber_1.default.findOne({
            where: { uuid: number_uuid, company_uuid },
            attributes: ["uuid"],
            raw: true,
        });
        if (!number)
            return { ok: false, code: "NOT_FOUND", message: "That number is not on this account." };
        yield DIDNumber_1.default.update({ caller_id_name: name || null }, { where: { uuid: number_uuid, company_uuid } });
        return { ok: true, name: name || null };
    });
}
/**
 * Which name a call on this number would carry today.
 *
 * The same precedence the switch applies - number, then company - so the screen
 * can say where the name in force comes from without guessing. It does NOT
 * model the location rule: CUSTOM and BLANK still win on the switch, and the
 * screens say so rather than this pretending to know the office.
 */
function resolveForNumber(company_uuid, number_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const [number, company] = yield Promise.all([
            DIDNumber_1.default.findOne({ where: { uuid: number_uuid, company_uuid }, attributes: ["caller_id_name"], raw: true }),
            companyCallerIdName(company_uuid),
        ]);
        return (0, callerIdName_1.resolveCallerIdName)({ number_name: (_a = number === null || number === void 0 ? void 0 : number.caller_id_name) !== null && _a !== void 0 ? _a : null, company_name: company.name });
    });
}
/* ---- The default office --------------------------------------------------- */
function officesOf(company_uuid, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield Site_1.default.findAll({
            where: { company_uuid },
            attributes: ["uuid", "name", "is_default", "created_at", "deleted_at"],
            raw: true,
            paranoid: false,
            transaction,
        });
        return rows.map((row) => ({
            uuid: row.uuid,
            name: row.name,
            is_default: row.is_default,
            created_at: row.created_at ? String(row.created_at) : null,
            deleted_at: row.deleted_at ? String(row.deleted_at) : null,
        }));
    });
}
/**
 * Hand the default from one office to another inside ONE transaction.
 *
 * Clear first, then set. The other order would put two defaults in the table
 * for the width of a statement, and the unique guard added by
 * 20260921100200 refuses exactly that - so the wrong order does not corrupt
 * anything, it just fails. This order does not fail.
 */
function makeDefault(company_uuid, site_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
            const offices = yield officesOf(company_uuid, transaction);
            const plan = (0, defaultOffice_1.planDefaultChange)(offices, site_uuid);
            if (!plan.set) {
                return { ok: false, code: "NOT_FOUND", message: "That location is not in this company." };
            }
            for (const uuid of plan.clear) {
                yield Site_1.default.update({ is_default: "0" }, { where: { uuid, company_uuid }, transaction });
            }
            yield Site_1.default.update({ is_default: "1" }, { where: { uuid: plan.set, company_uuid }, transaction });
            return { ok: true, default_uuid: plan.set };
        }));
    });
}
/**
 * Delete an office, naming the successor when the one going is the default.
 *
 * Both writes are in the same transaction, because "un-flag it, then delete
 * it" leaves the company with no default in between, and anything that falls
 * back to the default has nowhere to go for as long as that lasts.
 */
function deleteOffice(company_uuid, site_uuid, successor_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
            const offices = yield officesOf(company_uuid, transaction);
            const verdict = (0, defaultOffice_1.checkDeleteOffice)(site_uuid, offices, successor_uuid !== null && successor_uuid !== void 0 ? successor_uuid : null);
            if (!verdict.ok)
                return verdict;
            const target = offices.find((office) => office.uuid === site_uuid);
            const handingOver = !!target && !!successor_uuid && !!(0, defaultOffice_1.defaultOffice)(offices)
                && (0, defaultOffice_1.defaultOffice)(offices).uuid === site_uuid;
            if (handingOver) {
                yield Site_1.default.update({ is_default: "0" }, { where: { uuid: site_uuid, company_uuid }, transaction });
                yield Site_1.default.update({ is_default: "1" }, { where: { uuid: successor_uuid, company_uuid }, transaction });
            }
            yield Site_1.default.destroy({ where: { uuid: site_uuid, company_uuid }, transaction });
            return { ok: true, new_default_uuid: handingOver ? successor_uuid : null };
        }));
    });
}
/** May this office stop being the default? Only by another taking over. */
function clearDefault(company_uuid, site_uuid, successor_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const offices = yield officesOf(company_uuid);
        const verdict = (0, defaultOffice_1.checkClearDefault)(site_uuid, offices, successor_uuid !== null && successor_uuid !== void 0 ? successor_uuid : null);
        if (!verdict.ok)
            return verdict;
        return makeDefault(company_uuid, successor_uuid);
    });
}
/**
 * Called after an office is created: the first one a company ever gets is its
 * default, and so is the first one a company that somehow has none gets.
 *
 * It reads the offices INCLUDING the new one, so a company whose only office
 * is the one just made gets it flagged. Returns whether it flagged anything.
 */
function ensureDefaultOffice(company_uuid, new_site_uuid, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const offices = yield officesOf(company_uuid, transaction);
        if (!(0, defaultOffice_1.shouldBecomeDefault)(offices))
            return false;
        yield Site_1.default.update({ is_default: "1" }, { where: { uuid: new_site_uuid, company_uuid }, transaction });
        return true;
    });
}
exports.default = {
    companyCallerIdName,
    setCompanyCallerIdName,
    setNumberCallerIdName,
    resolveForNumber,
    officesOf,
    makeDefault,
    deleteOffice,
    clearDefault,
    ensureDefaultOffice,
};
