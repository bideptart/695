import { Connection, Schema } from "mongoose";
import { IBlockedNumber } from "../request/tenant/IBlockedNumber";

export const BlockedNumberSchema: Schema<IBlockedNumber> = new Schema(
    {
        companyId: { type: String, required: true, index: true },
        number: { type: String, default: "" },
        digits: { type: String, default: "" },
        tail: { type: String, default: "" },
        kind: { type: String, enum: ["number", "prefix", "anonymous"], default: "number" },
        scope: { type: String, enum: ["calls", "messages", "both"], default: "both" },
        treatment: { type: String, enum: ["reject", "voicemail", "spam"], default: "reject" },
        line: { type: String, enum: ["company", "personal", "shared"], default: "personal" },
        user_uuid: { type: String, default: "" },
        dids: { type: [String], default: [] },
        did_digits: { type: [String], default: [] },
        line_key: { type: String, default: "" },
        label: { type: String, default: "" },
        reason: { type: String, default: "" },
        note: { type: String, default: "" },
        source: { type: String, default: "directory" },
        created_by: {
            uuid: { type: String, default: "" },
            name: { type: String, default: "" },
        },
        hits: { type: Number, default: 0 },
        last_hit_at: { type: Date, default: null },
    },
    { timestamps: true, collection: "blocked_numbers" }
);

/* The same number may be blocked once for the company and once per person,
   never twice for the same line. The switch looks entries up by company and
   digits, so that pair is the read index too. */
BlockedNumberSchema.index({ companyId: 1, kind: 1, digits: 1, line: 1, line_key: 1 }, { unique: true });
BlockedNumberSchema.index({ companyId: 1, tail: 1 });

export const ensureBlockedNumberIndexes = (conn: Connection): void => {
    const model = conn.models.blocked_number;
    if (!model) return;
    /* syncIndexes also drops the first version of the unique index (keyed on
       user_uuid), which a shared block would otherwise collide with. */
    model.syncIndexes().catch((error: any) => {
        console.warn("blocked_numbers indexes:", error?.message || error);
    });
};
