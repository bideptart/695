{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkforceRepository = void 0;
/* Workforce (People module stage 5, 11 Sep 2026): schedules, time off,
   coverage. Main Mongo for the rows the agent-day report joins on; the
   tenant call log for the need in coverage. Reach: an AGENT reads and asks
   only for themselves; anybody with duty.others (supervisor and up) reads
   everyone and writes. The role STRING decides, as everywhere else. */
const mongoose_1 = __importDefault(__webpack_require__(/*! mongoose */ "mongoose"));
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const BaseTenantRepository_1 = __webpack_require__(/*! @/repositories/BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const workdayPermissions_1 = __webpack_require__(/*! @/constants/workdayPermissions */ "./src/constants/workdayPermissions.ts");
const workforce_1 = __webpack_require__(/*! @/services/workforce */ "./src/services/workforce.ts");
const DAY_MS = 24 * 60 * 60 * 1000;
const dateRange = (from, to) => {
    const out = [];
    const a = new Date(`${from}T00:00:00Z`).getTime(), b = new Date(`${to}T00:00:00Z`).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a)
        throw new HttpException_1.HttpException(422, "date_from must be on or before date_to (YYYY-MM-DD).");
    if ((b - a) / DAY_MS > 62)
        throw new HttpException_1.HttpException(422, "Pick at most 62 days at a time.");
    for (let t = a; t <= b; t += DAY_MS)
        out.push(new Date(t).toISOString().slice(0, 10));
    return out;
};
const isAgentOnly = (auth) => (0, workdayPermissions_1.workdayColumnForRole)(String(auth?.role || "")) === "AGENT";
class WorkforceRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static async models() {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        return { Schedule: mainDB.models.agent_schedule, TimeOff: mainDB.models.time_off_request, Agent: mainDB.models.Agent };
    }
    /** Which people the caller may see: themselves when AGENT, else the asked-for list (or everyone). */
    static scopeUsers(auth, asked) {
        if (isAgentOnly(auth))
            return [String(auth.user_uuid)];
        const list = Array.isArray(asked) ? asked.map((u) => String(u)).filter(Boolean) : [];
        return list.length ? list : null;
    }
    static async listSchedules(auth, body) {
        const { Schedule } = await this.models();
        const dates = dateRange(body.date_from, body.date_to);
        const users = this.scopeUsers(auth, body.user_uuids);
        const where = { company_uuid: auth.company_uuid, date: { $in: dates } };
        if (users)
            where.user_uuid = { $in: users };
        const rows = await Schedule.find(where).lean();
        return { rows: rows.map((r) => ({ user_uuid: r.user_uuid, date: r.date, timezone: r.timezone, blocks: r.blocks || [], published: !!r.published, published_at: r.published_at, updated_at: r.updated_at })), range: { date_from: body.date_from, date_to: body.date_to, days: dates.length } };
    }
    static async saveSchedules(auth, body) {
        if (isAgentOnly(auth))
            throw new HttpException_1.HttpException(403, "Your role does not allow this.");
        const { Schedule } = await this.models();
        const now = new Date();
        let written = 0;
        for (const row of body.rows) {
            const blocks = (0, workforce_1.normaliseBlocks)(row.blocks);
            await Schedule.updateOne({ company_uuid: auth.company_uuid, user_uuid: String(row.user_uuid), date: row.date }, 
            /* A save without publish makes the day a draft again, even if it was published:
               what people see never differs from what adherence measures. */
            { $set: { domain: String(auth.domain || ""), timezone: body.timezone, blocks, updated_by: String(auth.user_uuid || ""), published: !!body.publish, ...(body.publish ? { published_at: now } : {}) } }, { upsert: true });
            written += 1;
        }
        return { written, published: !!body.publish };
    }
    static async publishSchedules(auth, body) {
        if (isAgentOnly(auth))
            throw new HttpException_1.HttpException(403, "Your role does not allow this.");
        const { Schedule } = await this.models();
        const dates = dateRange(body.date_from, body.date_to);
        const where = { company_uuid: auth.company_uuid, date: { $in: dates }, published: { $ne: true } };
        if (Array.isArray(body.user_uuids) && body.user_uuids.length)
            where.user_uuid = { $in: body.user_uuids.map(String) };
        const result = await Schedule.updateMany(where, { $set: { published: true, published_at: new Date(), updated_by: String(auth.user_uuid || "") } });
        return { published: result.modifiedCount ?? 0 };
    }
    static async listTimeOff(auth, body) {
        const { TimeOff } = await this.models();
        const where = { company_uuid: auth.company_uuid };
        if (isAgentOnly(auth))
            where.user_uuid = String(auth.user_uuid);
        else if (body.user_uuid)
            where.user_uuid = String(body.user_uuid);
        if (body.status)
            where.status = body.status;
        const rows = await TimeOff.find(where).sort({ created_at: -1 }).limit(500).lean();
        return { rows: rows.map((r) => ({ id: String(r._id), user_uuid: r.user_uuid, code: r.code, date_from: r.date_from, date_to: r.date_to, note: r.note, status: r.status, decided_by: r.decided_by, decided_at: r.decided_at, decision_note: r.decision_note, created_at: r.created_at })) };
    }
    static async requestTimeOff(auth, body) {
        const { TimeOff } = await this.models();
        const target = !isAgentOnly(auth) && body.user_uuid ? String(body.user_uuid) : String(auth.user_uuid);
        dateRange(body.date_from, body.date_to);
        const doc = await TimeOff.create({ company_uuid: auth.company_uuid, user_uuid: target, code: String(body.code).toLowerCase(), date_from: body.date_from, date_to: body.date_to, note: String(body.note || ""), status: "pending" });
        return { id: String(doc._id), status: "pending" };
    }
    static async decideTimeOff(auth, body) {
        if (isAgentOnly(auth))
            throw new HttpException_1.HttpException(403, "Your role does not allow this.");
        const { TimeOff, Schedule } = await this.models();
        if (!mongoose_1.default.Types.ObjectId.isValid(body.id))
            throw new HttpException_1.HttpException(422, "Unknown request.");
        const req = await TimeOff.findOne({ _id: body.id, company_uuid: auth.company_uuid });
        if (!req)
            throw new HttpException_1.HttpException(404, "Request not found.");
        if (req.status !== "pending")
            throw new HttpException_1.HttpException(409, `Already ${req.status}.`);
        req.status = body.decision;
        req.decided_by = String(auth.user_uuid || "");
        req.decided_at = new Date();
        req.decision_note = String(body.note || "");
        await req.save();
        let days = 0;
        if (body.decision === "approved") {
            /* A whole-day block of the code on every day: the schedule now says "off" and adherence expects off duty. */
            for (const date of dateRange(req.date_from, req.date_to)) {
                await Schedule.updateOne({ company_uuid: auth.company_uuid, user_uuid: req.user_uuid, date }, { $set: { domain: String(auth.domain || ""), timezone: String(body.timezone || "UTC"), blocks: [{ start: "00:00", end: "24:00", code: req.code, label: "Time off" }], published: true, published_at: new Date(), updated_by: String(auth.user_uuid || "") } }, { upsert: true });
                days += 1;
            }
        }
        return { id: String(req._id), status: req.status, days };
    }
    /** Coverage for one day: scheduled on-queue heads per half hour against the need from the last four same weekdays of campaign calls. */
    static async coverage(auth, body) {
        const { Schedule } = await this.models();
        const rows = await Schedule.find({ company_uuid: auth.company_uuid, date: body.date }).lean();
        const schedules = rows.map((r) => (0, workforce_1.normaliseBlocks)(r.blocks));
        const calls = new Array(48).fill(0);
        let handle = Number(body.handle_seconds) || 0;
        let weeksSeen = 0;
        try {
            const tenantDB = await this.getTenantDBFromUser(auth);
            const CallLog = tenantDB?.models?.campaign_call_logs;
            if (CallLog) {
                const target = new Date(`${body.date}T00:00:00Z`);
                const tzOffsetMin = 0;
                let handleSum = 0, handleN = 0;
                for (let w = 1; w <= 4; w += 1) {
                    const day = new Date(target.getTime() - w * 7 * DAY_MS);
                    const from = new Date(day.getTime() - tzOffsetMin * 60000), to = new Date(from.getTime() + DAY_MS);
                    const logs = await CallLog.find({ createdAt: { $gte: from, $lt: to } }, { createdAt: 1, duration: 1, billsec: 1, talk_time: 1 }).lean();
                    if (logs.length)
                        weeksSeen += 1;
                    for (const l of logs) {
                        const at = new Date(l.createdAt).getTime() - from.getTime();
                        const bucket = Math.max(0, Math.min(47, Math.floor(at / (30 * 60000))));
                        calls[bucket] += 1;
                        const secs = Number(l.billsec ?? l.talk_time ?? l.duration) || 0;
                        if (secs > 0) {
                            handleSum += secs;
                            handleN += 1;
                        }
                    }
                }
                if (weeksSeen)
                    for (let i = 0; i < 48; i += 1)
                        calls[i] = calls[i] / weeksSeen;
                if (!handle && handleN)
                    handle = Math.round(handleSum / handleN);
            }
        }
        catch (error) {
            console.warn("[workforce] coverage: call history unavailable, need shown as 0:", error?.message || error);
        }
        return { date: body.date, timezone: body.timezone, weeks_used: weeksSeen, handle_seconds: handle || 300, occupancy: body.occupancy || 0.85, scheduled_people: rows.length, buckets: (0, workforce_1.coverageForDay)(schedules, calls, handle || 300, body.occupancy || 0.85), note: weeksSeen ? "Need = average calls of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target." : "No call history for that weekday yet; need reads 0 until campaigns have run." };
    }
}
exports.WorkforceRepository = WorkforceRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/WorkforceRepository.ts?
}