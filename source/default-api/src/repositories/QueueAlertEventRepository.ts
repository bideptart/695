/* Reads and writes of queue_alert_events. Every read is scoped by company. */
import QueueAlertEventModel, { IQueueAlertEvent } from "@/models/QueueAlertEventModel";

export interface QueueAlertEventInput {
    company_uuid: string;
    rule_id: string;
    rule_name: string;
    metric: string;
    operator: string;
    threshold: number;
    window_minutes: number;
    queue_uuids: string[];
    queue_names: string[];
    status: "breached" | "recovered";
    value: number | null;
    value_text: string;
    offered: number;
    window_from: Date | null;
    window_to: Date | null;
    evaluated_at: Date;
    recipients: string[];
    channel: { email: boolean; sms: boolean };
    email_sent: number;
    sms_sent: number;
    delivery_error: string | null;
    message: string;
}

export class QueueAlertEventRepository {
    /* The newest row per rule for one company: one query, not one per rule. */
    public static async latestByRule(companyUuid: string): Promise<Record<string, { status: "breached" | "recovered"; evaluated_at: Date }>> {
        const rows: any[] = await QueueAlertEventModel.aggregate([
            { $match: { company_uuid: String(companyUuid) } },
            { $sort: { evaluated_at: -1 } },
            { $group: { _id: "$rule_id", status: { $first: "$status" }, evaluated_at: { $first: "$evaluated_at" } } },
        ]);
        const out: Record<string, { status: "breached" | "recovered"; evaluated_at: Date }> = {};
        for (const row of rows || []) {
            out[String(row._id)] = { status: row.status, evaluated_at: row.evaluated_at };
        }
        return out;
    }

    public static async record(input: QueueAlertEventInput): Promise<IQueueAlertEvent> {
        return QueueAlertEventModel.create(input as any);
    }

    public static async recent(companyUuid: string, limit = 50, ruleId?: string | null): Promise<any[]> {
        const where: Record<string, any> = { company_uuid: String(companyUuid) };
        if (ruleId) where.rule_id = String(ruleId);
        return QueueAlertEventModel.find(where)
            .sort({ evaluated_at: -1 })
            .limit(Math.max(1, Math.min(200, Number(limit) || 50)))
            .lean();
    }
}
