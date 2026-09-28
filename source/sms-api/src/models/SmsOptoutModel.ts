import mongoose, { Schema, model } from "mongoose";

/**
 * A customer's opt-out from texts on one of our numbers.
 *
 * US carriers require STOP to work on every A2P message, and the FCC's revocation
 * rule (in force 11 Apr 2026) makes it mandatory that a STOP takes effect and no
 * further messages go out. Nothing in the platform reacted to STOP before this;
 * every campaign was even registered declaring subscriberOptout:false. This
 * collection is the list a send now checks and an inbound STOP now writes.
 *
 * Keyed by the pair (our_number, customer_number): a customer opts out from the
 * specific number they texted, which is exactly the scope carriers enforce, so a
 * STOP to the support line does not silence the billing line and vice versa.
 */
export interface ISmsOptoutAttributes {
    our_number: string;
    customer_number: string;
    company_uuid: string | null;
    opted_out: boolean;
    source: string | null;
    last_keyword: string | null;
}

const SmsOptoutSchema: Schema<ISmsOptoutAttributes> = new Schema(
    {
        // Our number the customer texted (their opt-out is scoped to it).
        our_number: { type: String, required: true },
        // The customer's number.
        customer_number: { type: String, required: true },
        company_uuid: { type: String, default: null },
        // True = do not send. A START flips it back to false rather than deleting
        // the row, so the history of the choice survives.
        opted_out: { type: Boolean, default: true },
        source: { type: String, default: "inbound-keyword" },
        last_keyword: { type: String, default: null },
    },
    // Explicit snake_case name so default-api (which writes this list from the
    // inbound webhook) and sms-api read the same collection.
    { timestamps: true, collection: "sms_optouts" },
);

// One row per (our number, customer number); an upsert updates it in place.
SmsOptoutSchema.index({ our_number: 1, customer_number: 1 }, { unique: true });

export const SmsOptoutModel = mongoose.models.SmsOptout || model<ISmsOptoutAttributes>("SmsOptout", SmsOptoutSchema);
export default SmsOptoutModel;
