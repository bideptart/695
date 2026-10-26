"use strict";
/* MCM_TENANT_AGENT_CALLS_V1 (24 Oct 2026, Analytics fix package P19) - internal, read-only:
 *   POST /api/v1/internal/agent-calls   (PrivateCallAuth: Bearer PRIVATE_CALL_SECRET, like internal/live-call-today-summary)
 *   body { tenantDbName, from: ISO, to: ISO (at most 93 days apart), extensions: [..] (1..2000) }
 * The connected calls (billsec > 0) of call_history that start in [from, to), are not voicemail, not deleted and
 * not campaign calls (campaign_type empty - campaign-api has those in its own log), and that touch one of the
 * extensions (extension / destination_number / forward_value). campaign-api's agent-day figures (AHT,
 * occupancy, on-call time) add them to the campaign calls (campaign-api kit apply-campaign-duty-reports.sh).
 * Times come back as epoch milliseconds read in UTC (call_history stores UTC DATETIMEs). At most 50,000 rows.
 * Nothing is written.
 */
var __importDefault = (this && this.__importDefault) || function (mod) { return (mod && mod.__esModule) ? mod : { "default": mod }; };
Object.defineProperty(exports, "__esModule", { value: true });
exports.agentCalls = exports.MAX_ROWS = void 0;
const database_1 = __importDefault(require("../config/database"));
const sequelize_1 = require("sequelize");
exports.MAX_ROWS = 50000;
const DB = /^[A-Za-z0-9_]{1,64}$/;
const EXT = /^[0-9A-Za-z*#+_.-]{1,32}$/;
const sqlTime = (d) => d.toISOString().slice(0, 19).replace("T", " ");
const agentCalls = async (req, res) => {
    try {
        const body = req.body || {};
        const tenantDbName = String(body.tenantDbName || "").trim();
        if (!DB.test(tenantDbName))
            return res.status(400).json({ message: "tenantDbName is required" });
        const from = new Date(String(body.from || "")), to = new Date(String(body.to || ""));
        if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from)
            return res.status(422).json({ message: "from / to must be ISO times, from before to" });
        if (to.getTime() - from.getTime() > 93 * 86400000)
            return res.status(422).json({ message: "at most 93 days" });
        const extensions = Array.from(new Set((Array.isArray(body.extensions) ? body.extensions : []).map((e) => String(e == null ? "" : e).trim()).filter((e) => EXT.test(e)))).slice(0, 2000);
        if (!extensions.length)
            return res.status(422).json({ message: "extensions is required" });
        const sequelize = (0, database_1.default)(tenantDbName);
        const rows = await sequelize.query(`
            SELECT id, sipcall_id, LOWER(COALESCE(direction, '')) AS direction, extension, destination_number,
                   forward_type, forward_value, billsec,
                   TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', start_stamp) * 1000 AS start_ms,
                   TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', answer_stamp) * 1000 AS answer_ms
              FROM call_history
             WHERE start_stamp >= :from AND start_stamp < :to
               AND COALESCE(billsec, 0) > 0
               AND COALESCE(is_voicemail, 0) = 0
               AND COALESCE(is_deleted, 'N') <> 'Y'
               AND COALESCE(campaign_type, '') = ''
               AND (extension IN (:exts) OR destination_number IN (:exts) OR forward_value IN (:exts))
             ORDER BY start_stamp
             LIMIT ${exports.MAX_ROWS + 1}`, {
            replacements: { from: sqlTime(from), to: sqlTime(to), exts: extensions },
            type: sequelize_1.QueryTypes.SELECT,
        });
        const truncated = rows.length > exports.MAX_ROWS;
        const out = (truncated ? rows.slice(0, exports.MAX_ROWS) : rows).map((r) => ({
            id: Number(r.id), sipcall_id: r.sipcall_id || "", direction: r.direction || "", extension: r.extension || "",
            destination_number: r.destination_number || "", forward_type: r.forward_type || "", forward_value: r.forward_value || "",
            billsec: Number(r.billsec) || 0, start_ms: r.start_ms == null ? null : Number(r.start_ms), answer_ms: r.answer_ms == null ? null : Number(r.answer_ms),
        }));
        return res.status(200).send({ success: true, data: { message: "Success", result: { marker: "MCM_TENANT_AGENT_CALLS_V1", rows: out, truncated } } });
    }
    catch (error) {
        console.error("MCM_TENANT_AGENT_CALLS_V1 internal/agent-calls failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return res.status(500).json({ message: "agent calls could not be read" });
    }
};
exports.agentCalls = agentCalls;
