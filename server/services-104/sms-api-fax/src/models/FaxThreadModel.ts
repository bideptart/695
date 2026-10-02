import { Schema, model } from "mongoose";

/**
 * One row per pair of numbers, for the list down the side of the Fax tab.
 * `from` is always OUR number and `to` the other party, whichever way the last
 * fax went - the portal works out "the other number" by comparing `from` with
 * the fax line it is showing.
 */
const faxThreadSchema = new Schema(
    {
        faxMessageId: { type: String, required: true },
        companyId: { type: String, required: true },
        from: { type: String, required: true },
        to: { type: String, required: true },
        users: { type: [String], default: [] },
        metaData: {
            /* The last fax's status word; the list prints it as the preview. */
            lastMessage: { type: String, default: null },
            direction: { type: String, default: null },
            timestamp: { type: Date, default: null },
            /* Received faxes nobody has looked at yet. Threads from before this
               field existed have none, which reads as 0. */
            unread: { type: Number, default: 0 },
        },
    },
    { timestamps: true },
);

faxThreadSchema.index({ companyId: 1, faxMessageId: 1 }, { unique: true });
faxThreadSchema.index({ companyId: 1, from: 1, "metaData.timestamp": -1 });

export const FaxThreadModel = model("fax_thread", faxThreadSchema);
