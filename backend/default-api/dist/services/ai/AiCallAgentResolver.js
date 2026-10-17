"use strict";
/*MCM_GATEWAY_ANALYTICS_V1 (17 Oct 2026): whose call it was.
 *
 * The AI quality scorecard used to name whoever pressed "Generate recap" as
 * the call's agent, so a supervisor reviewing ten people's calls became the
 * agent on all ten. The call record knows better. This reads the company's
 * own call_history for the call (by any of the ids a recap may carry:
 * xml_cdr_uuid, sipcall_id, bridge_uuid, b_leg_uuid - the call's own row
 * first), takes the extensions it names - extension, then members, then
 * destination_number, then vm_target_extension, answered rows first - then
 * the other legs of the same call, and returns the first one that
 * is a person in the same company. Outside numbers, DIDs and queue extensions
 * match nobody and are passed over.
 *
 * Read-only. Returns null when nothing matches or anything fails, and the
 * caller falls back to the person who opened the recap.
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
exports.resolveCallAgent = exports.candidateExtensions = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const User_1 = __importDefault(require("../../models/User"));
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const EXT_RE = /^[0-9A-Za-z_+*#-]{1,32}$/;
/** Extensions a call's rows name, most likely agent first. Pure. */
const candidateExtensions = (rows) => {
    const answered = (r) => Number((r === null || r === void 0 ? void 0 : r.billsec) || 0) > 0 || Boolean(String((r === null || r === void 0 ? void 0 : r.bridge_uuid) || "").trim());
    const ordered = [...(rows || [])].sort((a, b) => Number(answered(b)) - Number(answered(a)));
    const out = [];
    const add = (v) => {
        const ext = String(v !== null && v !== void 0 ? v : "").trim();
        if (ext && EXT_RE.test(ext) && !out.includes(ext))
            out.push(ext);
    };
    ordered.forEach((r) => {
        add(r === null || r === void 0 ? void 0 : r.extension);
        String((r === null || r === void 0 ? void 0 : r.members) || "").split(",").forEach(add);
        add(r === null || r === void 0 ? void 0 : r.destination_number);
        add(r === null || r === void 0 ? void 0 : r.vm_target_extension);
    });
    return out.slice(0, 40);
};
exports.candidateExtensions = candidateExtensions;
const resolveCallAgent = (companyUuid, callUuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const company_uuid = String(companyUuid || "").trim();
    const id = String(callUuid || "").trim();
    if (!company_uuid || !ID_RE.test(id))
        return null;
    let connection = null;
    try {
        const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["db_name"], raw: true });
        const dbName = String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "").trim();
        if (!dbName)
            return null;
        connection = (0, database_1.tenantDb)(dbName);
        const cols = "id, sipcall_id, direction, extension, members, destination_number, vm_target_extension, billsec, bridge_uuid";
        /* The row that IS the call (its own xml_cdr_uuid) leads, then rows of
           the same SIP call, and only then the leg it was bridged to - on a
           click-to-call the bridged leg is the other party's. */
        const direct = yield connection.query(`SELECT ${cols},
                 CASE WHEN xml_cdr_uuid = :id THEN 0 WHEN sipcall_id = :id THEN 1 ELSE 2 END AS match_rank
             FROM call_history
             WHERE (xml_cdr_uuid = :id OR sipcall_id = :id OR bridge_uuid = :id OR b_leg_uuid = :id) AND is_deleted = 'N'
             ORDER BY match_rank, id LIMIT 10`, { replacements: { id }, type: sequelize_1.QueryTypes.SELECT });
        if (!direct.length)
            return null;
        const bestRank = Math.min(...direct.map((r) => Number(r.match_rank)));
        const own = direct.filter((r) => Number(r.match_rank) === bestRank);
        const legs = Array.from(new Set(own.map((r) => String(r.sipcall_id || "").trim()).filter(Boolean)));
        const siblings = legs.length
            ? yield connection.query(`SELECT ${cols} FROM call_history WHERE sipcall_id IN (:legs) AND is_deleted = 'N' ORDER BY id LIMIT 20`, { replacements: { legs }, type: sequelize_1.QueryTypes.SELECT })
            : [];
        const seen = new Set(direct.map((r) => String(r.id)));
        const rows = [...direct, ...siblings.filter((r) => !seen.has(String(r.id)))];
        /* The rows matched by the call's own id lead; other legs of the same
           call only break a tie. */
        const candidates = [...(0, exports.candidateExtensions)(own), ...(0, exports.candidateExtensions)(rows)].filter((v, i, a) => a.indexOf(v) === i);
        if (!candidates.length)
            return null;
        const people = yield User_1.default.findAll({
            where: { company_uuid, extension: { [sequelize_1.Op.in]: candidates } },
            attributes: ["uuid", "first_name", "last_name", "extension"],
            raw: true,
        });
        const byExt = new Map();
        (people || []).forEach((p) => { if (!byExt.has(String(p.extension)))
            byExt.set(String(p.extension), p); });
        for (const ext of candidates) {
            const p = byExt.get(ext);
            if (p) {
                return {
                    agentUuid: String(p.uuid),
                    agentName: [p.first_name, p.last_name].map((v) => String(v || "").trim()).filter(Boolean).join(" "),
                    extension: ext,
                };
            }
        }
        return null;
    }
    catch (error) {
        console.error("[AiQuality] call agent lookup failed:", error === null || error === void 0 ? void 0 : error.message);
        return null;
    }
    finally {
        if (connection) {
            try {
                yield connection.close();
            }
            catch (e) { /* closing is best effort */ }
        }
    }
});
exports.resolveCallAgent = resolveCallAgent;
