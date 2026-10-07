"use strict";
/* Reads and writes one company's own record - name and postal address.
 *
 * The company is always the one on the caller's session. Nothing here takes
 * a uuid from a request body, so a company admin cannot reach another
 * company's row through this service.
 *
 * Writes go through `Company.update` with only the keys the validator
 * accepted. Sequelize strips `undefined` before writing, and the validator
 * never produces `undefined` for a sent key, so an omitted field stays as it
 * was and a sent field is written exactly.
 *
 * Change log
 * ----------
 * The main database has no audit table for companies (the per-section
 * `company_settings_history` lives in each tenant database, reached through
 * tenant-api, and records settings sections, not the companies row). Rather
 * than invent a table for six columns, every real change writes one JSON
 * line to the service log, prefixed `[company-self]`, with who, which
 * company, and each field's old and new value. `pm2 logs default-api` or
 * `grep '\[company-self\]'` finds them. A save that changes nothing is
 * logged as such and does not touch the row. */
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
exports.writeSelfCompany = exports.readSelfCompany = void 0;
/* Relative on purpose: a compiled copy of this file works even if it is
   dropped into dist by hand without tsc-alias. */
const Company_1 = __importDefault(require("../models/Company"));
const companySelfLogic_1 = require("./companySelfLogic");
const readSelfCompany = (companyUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const row = yield Company_1.default.findOne({
        where: { uuid: companyUuid },
        attributes: [...companySelfLogic_1.COMPANY_SELF_READ_COLUMNS],
        raw: true,
    });
    return (0, companySelfLogic_1.pickCompanySelf)(row) || null;
});
exports.readSelfCompany = readSelfCompany;
const writeSelfCompany = (companyUuid, values, actor) => __awaiter(void 0, void 0, void 0, function* () {
    const before = yield (0, exports.readSelfCompany)(companyUuid);
    if (!before)
        return null;
    const diff = (0, companySelfLogic_1.changedCompanyFields)(before, values);
    if (!diff.length) {
        console.info(`[company-self] ${JSON.stringify({ at: new Date().toISOString(), company_uuid: companyUuid, by: actor.uuid, email: /*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(actor.email), ip: actor.ip, changed: [] })}`);
        return { row: before, changed: [] };
    }
    /* Only the keys the validator accepted, and only those that differ. */
    const data = {};
    for (const { field, to } of diff)
        data[field] = to;
    const [count] = yield Company_1.default.update(data, { where: { uuid: companyUuid } });
    if (count === 0)
        return null;
    console.info(`[company-self] ${JSON.stringify({
        at: new Date().toISOString(),
        company_uuid: companyUuid,
        by: actor.uuid,
        /*MCM_LOG_REDACTION_V1*/ email: ((value) => { try { const mask = require("../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(actor.email),
        ip: actor.ip,
        changed: diff,
    })}`);
    const after = yield (0, exports.readSelfCompany)(companyUuid);
    return after ? { row: after, changed: diff.map((d) => d.field) } : null;
});
exports.writeSelfCompany = writeSelfCompany;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
