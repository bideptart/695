import dayjs from "dayjs";
import mongoose, { PipelineStage } from "mongoose";
import DatabaseManager from "@/config/DatabaseManager";
import { IUser } from "@/RequestWithUser";
import { HttpException } from "@/utils/HttpException";
import { BaseTenantRepository } from "./BaseTenantRepository";

/**
 * The figures a regulator asks for, straight from the campaign call log:
 * per campaign per day (abandon rate against the cap) and per outgoing
 * number per day (calls, answers, callbacks). Nothing is stored; every
 * request reads the log for the window asked for, so the numbers always
 * match the calls.
 */

export interface IComplianceReportRequest {
    from?: string;        // YYYY-MM-DD, in `timezone`
    to?: string;          // YYYY-MM-DD, inclusive
    timezone?: string;    // IANA name; the day boundaries
    campaignId?: string;  // one campaign, or every campaign when empty
    abandonCapPercent?: number;
}

/* How the log's `status` values group. The log is written by three hands
   (the switch's outcome poster, the dialer engine, the browser CDR) and they
   do not all use the same words. */
const ANSWERED = ["COMPLETED", "COMPLETE", "ANSWERED", "ANSWER", "SUCCESS"];
const ABANDONED = ["ABANDONED", "AGENT_ABANDONED"];
const MACHINE = ["ANSWERING_MACHINE", "VOICEMAIL_LEFT", "MACHINE"];
const BUSY = ["USER_BUSY", "BUSY", "CALL_REJECTED", "NORMAL_CIRCUIT_CONGESTION"];
const NO_ANSWER = ["NO_ANSWER", "NO ANSWER", "NO_USER_RESPONSE", "ORIGINATOR_CANCEL", "ALLOTTED_TIMEOUT", "CANCEL", "PROGRESS_TIMEOUT", "NORMAL_CLEARING", "UNALLOCATED_NUMBER"];

const flag = (field: string, values: string[]) => ({ $cond: [{ $in: [{ $toUpper: { $ifNull: [field, ""] } }, values] }, 1, 0] });

/* A handful of old IANA zone names are still returned by the country/timezone
   pickers callers use (e.g. India as "Asia/Calcutta") and dayjs' own tz
   plugin still resolves them, so the 422 check below never catches them.
   MongoDB's aggregation optimizer is stricter: it only knows the *current*
   IANA identifier and fails the whole pipeline with "Failed to optimize
   pipeline :: caused by :: unrecognized time zone identifier" for the old
   name. Canonicalize before either check, not just before the query. */
const LEGACY_TIMEZONE_ALIASES: Record<string, string> = {
    "Asia/Calcutta": "Asia/Kolkata",
    "Asia/Saigon": "Asia/Ho_Chi_Minh",
    "Asia/Rangoon": "Asia/Yangon",
    "Asia/Katmandu": "Asia/Kathmandu",
    "Europe/Kiev": "Europe/Kyiv",
    "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
};
const canonicalTimezone = (tz: string): string => LEGACY_TIMEZONE_ALIASES[tz] || tz;

export class ComplianceRepository extends BaseTenantRepository {
    public static async complianceReport(request: IComplianceReportRequest, userData: IUser): Promise<object> {
        const timezone = canonicalTimezone(String(request?.timezone || "UTC").trim() || "UTC");
        try {
            dayjs().tz?.(timezone);
        } catch {
            throw new HttpException(422, `Unknown timezone ${timezone}`);
        }
        const to = request?.to ? dayjs(request.to) : dayjs();
        const from = request?.from ? dayjs(request.from) : to.subtract(29, "day");
        if (!from.isValid() || !to.isValid()) throw new HttpException(422, "from/to must be YYYY-MM-DD");
        if (to.diff(from, "day") > 92) throw new HttpException(422, "The window cannot exceed 93 days");
        const cap = Number(request?.abandonCapPercent ?? 3) || 3;

        const tenantDB = await this.getTenantDBFromUser(userData);
        const CallLogModel = tenantDB.models.campaign_call_logs;
        const CampaignModel = (await DatabaseManager.getInstance().getMainDB()).models.campaign;
        if (!CallLogModel) throw new HttpException(500, "campaign_call_logs model is not registered");

        // The window in the company's own day boundaries. `time` is stored in UTC.
        const startUtc = new Date(from.format("YYYY-MM-DD") + "T00:00:00.000Z");
        const endUtc = new Date(to.add(1, "day").format("YYYY-MM-DD") + "T00:00:00.000Z");
        // Shift by the zone's offset so the match covers the local days. A day
        // is at most 14 h either side of UTC.
        const pad = 14 * 3600 * 1000;
        const match: Record<string, any> = {
            time: { $gte: new Date(startUtc.getTime() - pad), $lt: new Date(endUtc.getTime() + pad) },
            type: { $in: ["CAMPAIGN", null] },
        };
        if (request?.campaignId && mongoose.Types.ObjectId.isValid(request.campaignId)) {
            match.campaignId = String(request.campaignId);
        }

        const dayExpr = { $dateToString: { format: "%Y-%m-%d", date: "$time", timezone } };
        const perCall = {
            $project: {
                day: dayExpr,
                campaignId: { $ifNull: ["$campaignId", ""] },
                didNumber: { $ifNull: ["$didNumber", ""] },
                callback: { $cond: [{ $eq: [{ $toUpper: { $ifNull: ["$category", ""] } }, "CALLBACK"] }, 1, 0] },
                answered: flag("$status", ANSWERED),
                abandoned: flag("$status", ABANDONED),
                machine: flag("$status", MACHINE),
                busy: flag("$status", BUSY),
                noAnswer: flag("$status", NO_ANSWER),
                billsec: { $ifNull: ["$billsec", 0] },
            },
        };
        const sums = {
            calls: { $sum: 1 },
            answered: { $sum: "$answered" },
            abandoned: { $sum: "$abandoned" },
            machine: { $sum: "$machine" },
            busy: { $sum: "$busy" },
            noAnswer: { $sum: "$noAnswer" },
            callbacks: { $sum: "$callback" },
            talkSeconds: { $sum: "$billsec" },
        };
        const inWindow = { $match: { day: { $gte: from.format("YYYY-MM-DD"), $lte: to.format("YYYY-MM-DD") } } };

        const byDayPipeline: PipelineStage[] = [
            { $match: match }, perCall, inWindow,
            { $group: { _id: { day: "$day", campaignId: "$campaignId" }, ...sums } },
            { $sort: { "_id.day": -1, "_id.campaignId": 1 } },
        ];
        const byNumberPipeline: PipelineStage[] = [
            { $match: match }, perCall, inWindow,
            { $group: { _id: { day: "$day", didNumber: "$didNumber" }, ...sums } },
            { $sort: { "_id.day": -1, "_id.didNumber": 1 } },
        ];
        const [dayRows, numberRows] = await Promise.all([
            CallLogModel.aggregate(byDayPipeline),
            CallLogModel.aggregate(byNumberPipeline),
        ]);

        const campaignIds = Array.from(new Set(dayRows.map((r: any) => String(r._id.campaignId || "")).filter((id) => mongoose.Types.ObjectId.isValid(id))));
        const campaigns = campaignIds.length && CampaignModel
            ? await CampaignModel.find({ _id: { $in: campaignIds.map((id) => new mongoose.Types.ObjectId(id)) } }, { name: 1, dialMethod: 1 }).lean()
            : [];
        const nameOf = new Map<string, any>(campaigns.map((c: any) => [String(c._id), c]));

        const shape = (r: any) => {
            // The abandon rate the rule measures: abandoned calls over calls a
            // person answered (answered + abandoned). Machines and no-answers
            // are outside it.
            const live = Number(r.answered) + Number(r.abandoned);
            const rate = live > 0 ? (Number(r.abandoned) / live) * 100 : 0;
            return {
                calls: Number(r.calls) || 0,
                answered: Number(r.answered) || 0,
                abandoned: Number(r.abandoned) || 0,
                machine: Number(r.machine) || 0,
                busy: Number(r.busy) || 0,
                noAnswer: Number(r.noAnswer) || 0,
                callbacks: Number(r.callbacks) || 0,
                talkSeconds: Number(r.talkSeconds) || 0,
                answeredLive: live,
                abandonRatePercent: Math.round(rate * 100) / 100,
                overCap: live > 0 && rate > cap,
            };
        };

        const byDay = dayRows.map((r: any) => ({
            day: r._id.day,
            campaignId: r._id.campaignId || null,
            campaignName: nameOf.get(String(r._id.campaignId))?.name || null,
            dialMethod: nameOf.get(String(r._id.campaignId))?.dialMethod || null,
            ...shape(r),
        }));
        const byNumber = numberRows.map((r: any) => ({
            day: r._id.day,
            didNumber: r._id.didNumber || null,
            ...shape(r),
        }));

        const totals = shape(byDay.reduce((acc: any, r: any) => {
            for (const k of ["calls", "answered", "abandoned", "machine", "busy", "noAnswer", "callbacks", "talkSeconds"]) acc[k] = (acc[k] || 0) + r[k];
            return acc;
        }, {}));

        return {
            window: { from: from.format("YYYY-MM-DD"), to: to.format("YYYY-MM-DD"), timezone, abandonCapPercent: cap },
            totals,
            byDay,
            byNumber,
            daysOverCap: byDay.filter((r: any) => r.overCap).length,
        };
    }
}
