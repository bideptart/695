import { Schema, model } from "mongoose";

/**
 * A reusable SMS body an agent can drop into a message.
 *
 * Unlike a WhatsApp template, nobody has to approve this one: a carrier does not
 * review SMS wording in advance, so there is no submit-and-wait state here. It is
 * simply text the company keeps so the same sentence is not retyped, and typed
 * differently, by five different people.
 *
 * Scoped by company_uuid. A name is unique within a company so a list stays
 * readable and an agent picking "shipping_delay" gets one answer.
 */
export interface ISmsTemplateAttributes {
    company_uuid: string;
    name: string;
    body: string;
    /* Placeholders the body uses, worked out on save so the picker can prompt for
       them without re-parsing the text every time it is listed. */
    variables: string[];
    created_by: string | null;
    updated_by: string | null;
}

const SmsTemplateSchema: Schema<ISmsTemplateAttributes> = new Schema(
    {
        company_uuid: { type: String, required: true },
        name: { type: String, required: true, trim: true },
        body: { type: String, required: true },
        variables: { type: [String], default: () => [] },
        created_by: { type: String, default: null },
        updated_by: { type: String, default: null },
    },
    { timestamps: true, collection: "sms_templates" },
);

SmsTemplateSchema.index({ company_uuid: 1, name: 1 }, { unique: true });
SmsTemplateSchema.index({ company_uuid: 1, updatedAt: -1 });

export const SmsTemplateModel = model<ISmsTemplateAttributes>(
    "SmsTemplate",
    SmsTemplateSchema,
);

export default SmsTemplateModel;
