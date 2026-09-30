import { Schema, Document } from "mongoose";
export interface ITimeOffRequest extends Document {
    company_uuid: string;
    user_uuid: string;
    code: string;
    date_from: string;
    date_to: string;
    note?: string;
    status: "pending" | "approved" | "declined";
    decided_by?: string;
    decided_at?: Date | null;
    decision_note?: string;
    created_at?: Date;
    updated_at?: Date;
}
export declare const TimeOffRequestSchema: Schema<ITimeOffRequest>;
