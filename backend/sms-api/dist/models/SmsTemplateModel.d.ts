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
    variables: string[];
    created_by: string | null;
    updated_by: string | null;
}
export declare const SmsTemplateModel: import("mongoose").Model<ISmsTemplateAttributes, {}, {}, {}, import("mongoose").Document<unknown, {}, ISmsTemplateAttributes, {}, {}> & ISmsTemplateAttributes & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, any>;
export default SmsTemplateModel;
