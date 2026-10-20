"use strict";
/*MCM_GATEWAY_ANALYTICS_V4 (20 Oct 2026) - POST /api/tenant/report/sms/by-person (CONTRACT-backend-gaps.md 4).
 *
 *   body   { from, to (YYYY-MM-DD, days in tz), tz (IANA, default UTC), user_uuids? }
 *   result { range, scope, rows: [{ user_uuid, extension, name, sent, delivered, failed, pending, received, cost }],
 *            totals: { sent, delivered, failed, pending, received, cost, received_unassigned } }
 *
 * WHERE THE FIGURES COME FROM. Texts live in sms-api's Mongo collection
 * did_message_lists (one document per message; default-api is connected to the
 * same database). In the caller's company (companyId) and range (createdAt):
 *   sent       direction "Outbound", counted on the person who sent it (userUuid)
 *   delivered  ...whose dlrStatus is "Delivered"
 *   failed     ...whose dlrStatus is set and is not Delivered / Success / Pending / Reset
 *              (the website's rule, src/pages/analytics/data/sms-figures.ts)
 *   pending    sent - delivered - failed (no final receipt yet: Success, Pending, Reset, none)
 *   cost       sum of messageCost of the person's sent texts
 *   received   direction "Inbound", counted on the person the company number belongs to
 *              (main MySQL did_numbers: owner_type "person" -> owner_uuid; a row from before
 *              owner_type -> user_uuid). The number is the one of the two numbers in the
 *              message's chatId ("<number>_<number>_<user>") that is the company's.
 *              Texts to numbers no person owns (a queue's, a menu's) are in
 *              totals.received_unassigned, company scope only.
 * WHO IS IN IT. The reach of the call reports (services/ai/AiAccessScope.js, the
 * port of tenant-api reportScope: ADMIN company, MANAGER sites, SUB-ADMIN managed
 * groups, SUPERVISOR member groups, else own). user_uuids narrows, never widens.
 * A row per person in reach with any text in the range. Reads only.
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
exports.smsByPerson = exports.planSmsRange = exports.SmsInputError = exports.SMS_OK = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const AiAccessScope_1 = require("../ai/AiAccessScope");
exports.SMS_OK = ["Delivered", "Success", "Pending", "Reset"];
const COLLECTION = "did_message_lists";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;
class SmsInputError extends Error {
    constructor(message) {
        super(message);
        this.status = 422;
    }
}
exports.SmsInputError = SmsInputError;
/* The UTC offset of a zone at an instant, from Intl (no date library). */
const offsetMinutes = (tz, at) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
    const get = (t) => Number((parts.find((p) => p.type === t) || {}).value || 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
    return Math.round((asUtc - at.getTime()) / 60000);
};
/* Local midnight of a calendar day in tz, as an instant (two passes settle a clock change). */
const localMidnight = (day, tz) => {
    const wall = new Date(`${day}T00:00:00.000Z`);
    let instant = new Date(wall.getTime() - offsetMinutes(tz, wall) * 60000);
    for (let i = 0; i < 2; i++)
        instant = new Date(wall.getTime() - offsetMinutes(tz, instant) * 60000);
    return instant;
};
const planSmsRange = (body) => {
    let tz = String((body === null || body === void 0 ? void 0 : body.tz) || (body === null || body === void 0 ? void 0 : body.timezone) || "UTC").trim();
    if (tz === "Asia/Calcutta")
        tz = "Asia/Kolkata";
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
    }
    catch (_e) {
        throw new SmsInputError("tz must be a known IANA zone");
    }
    const from = String((body === null || body === void 0 ? void 0 : body.from) || "").slice(0, 10), to = String((body === null || body === void 0 ? void 0 : body.to) || "").slice(0, 10);
    if (!DAY.test(from) || !DAY.test(to) || isNaN(Date.parse(`${from}T00:00:00Z`)) || isNaN(Date.parse(`${to}T00:00:00Z`)))
        throw new SmsInputError("from and to are required as YYYY-MM-DD");
    const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1;
    if (days < 1)
        throw new SmsInputError("to must not be before from");
    if (days > MAX_DAYS)
        throw new SmsInputError(`a report covers at most ${MAX_DAYS} days`);
    const next = new Date(Date.parse(`${to}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
    return { from, to, tz, start: localMidnight(from, tz), end: localMidnight(next, tz) }; /* [start, end) */
};
exports.planSmsRange = planSmsRange;
const digits = (v) => String(v !== null && v !== void 0 ? v : "").replace(/\D/g, "");
const money = (v) => Math.round(Number(v || 0) * 10000) / 10000;
const q = (sql, replacements) => database_1.sequelize.query(sql, { replacements, type: sequelize_1.QueryTypes.SELECT });
const smsByPerson = (auth, body) => __awaiter(void 0, void 0, void 0, function* () {
    const range = (0, exports.planSmsRange)(body);
    const company = String((auth === null || auth === void 0 ? void 0 : auth.company_uuid) || "").trim();
    if (!company)
        throw new SmsInputError("no company");
    const scope = yield (0, AiAccessScope_1.resolveAiScope)(auth);
    const asked = Array.isArray(body === null || body === void 0 ? void 0 : body.user_uuids) && body.user_uuids.length
        ? new Set(body.user_uuids.map((u) => String(u !== null && u !== void 0 ? u : "").trim()).filter((u) => UUID.test(u)))
        : null;
    const people = yield q("SELECT uuid, extension, first_name, last_name FROM users WHERE company_uuid = :c ORDER BY (deleted_at IS NULL) ASC, id ASC", { c: company });
    const byUuid = new Map();
    people.forEach((p) => byUuid.set(String(p.uuid), p));
    const reach = scope.level === "company" ? null : new Set(scope.user_uuids || []);
    const wanted = (uuid) => byUuid.has(uuid) && (!reach || reach.has(uuid)) && (!asked || asked.has(uuid));
    /* The company's numbers and who each belongs to. */
    const numbers = yield q("SELECT did_number, owner_type, owner_uuid, user_uuid, deleted_at FROM did_numbers WHERE company_uuid = :c ORDER BY (deleted_at IS NULL) ASC, id ASC", { c: company });
    const ownerOf = new Map(); /* digits -> person uuid | null; current rows last, so they win */
    numbers.forEach((n) => {
        const type = String(n.owner_type || "").toLowerCase();
        const owner = type === "person" ? String(n.owner_uuid || "") : !type && n.user_uuid ? String(n.user_uuid) : "";
        ownerOf.set(digits(n.did_number), owner || null);
    });
    const db = mongoose_1.default.connection && mongoose_1.default.connection.db;
    if (!db)
        throw new Error("the message store is not connected");
    const coll = db.collection(COLLECTION);
    const when = { $gte: range.start, $lt: range.end };
    const [outbound, inbound] = yield Promise.all([
        coll.aggregate([
            { $match: { companyId: company, direction: "Outbound", createdAt: when } },
            { $group: {
                    _id: "$userUuid",
                    sent: { $sum: 1 },
                    delivered: { $sum: { $cond: [{ $eq: ["$dlrStatus", "Delivered"] }, 1, 0] } },
                    failed: { $sum: { $cond: [{ $and: [{ $gt: [{ $strLenCP: { $ifNull: [{ $toString: "$dlrStatus" }, ""] } }, 0] }, { $not: [{ $in: ["$dlrStatus", exports.SMS_OK] }] }] }, 1, 0] } },
                    cost: { $sum: { $convert: { input: "$messageCost", to: "double", onError: 0, onNull: 0 } } },
                } },
        ], { allowDiskUse: false, maxTimeMS: 20000 }).toArray(),
        coll.aggregate([
            { $match: { companyId: company, direction: "Inbound", createdAt: when } },
            { $project: { parts: { $split: [{ $ifNull: ["$chatId", ""] }, "_"] } } },
            { $group: { _id: { a: { $arrayElemAt: ["$parts", 0] }, b: { $arrayElemAt: ["$parts", 1] } }, n: { $sum: 1 } } },
        ], { allowDiskUse: false, maxTimeMS: 20000 }).toArray(),
    ]);
    const rows = new Map();
    const rowOf = (uuid) => {
        if (!rows.has(uuid)) {
            const p = byUuid.get(uuid);
            rows.set(uuid, { user_uuid: uuid, extension: p && p.extension ? String(p.extension) : null, name: p ? `${p.first_name || ""} ${p.last_name || ""}`.trim() || null : null,
                sent: 0, delivered: 0, failed: 0, pending: 0, received: 0, cost: 0 });
        }
        return rows.get(uuid);
    };
    outbound.forEach((o) => {
        const uuid = String(o._id || "");
        if (!wanted(uuid))
            return;
        const r = rowOf(uuid);
        r.sent += Number(o.sent) || 0;
        r.delivered += Number(o.delivered) || 0;
        r.failed += Number(o.failed) || 0;
        r.cost += Number(o.cost) || 0;
    });
    let unassigned = 0;
    inbound.forEach((g) => {
        const a = digits(g._id && g._id.a), b = digits(g._id && g._id.b);
        const did = ownerOf.has(a) ? a : ownerOf.has(b) ? b : null;
        const owner = did ? ownerOf.get(did) : null;
        if (!owner) {
            unassigned += Number(g.n) || 0;
            return;
        }
        if (!wanted(owner))
            return;
        rowOf(owner).received += Number(g.n) || 0;
    });
    const out = Array.from(rows.values()).map((r) => (Object.assign(Object.assign({}, r), { pending: r.sent - r.delivered - r.failed, cost: money(r.cost) })))
        .sort((x, y) => (y.sent + y.received) - (x.sent + x.received) || String(x.extension).localeCompare(String(y.extension)));
    const totals = { sent: 0, delivered: 0, failed: 0, pending: 0, received: 0, cost: 0 };
    out.forEach((r) => { Object.keys(totals).forEach((k) => { totals[k] += r[k]; }); });
    totals.cost = money(totals.cost);
    totals.received_unassigned = scope.level === "company" && !asked ? unassigned : null;
    return {
        range: { from: range.from, to: range.to, tz: range.tz },
        scope: { level: scope.level, role: scope.role },
        rows: out,
        totals,
    };
});
exports.smsByPerson = smsByPerson;
