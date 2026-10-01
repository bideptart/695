import { Schema, model } from "mongoose";

/**
 * One fax, sent or received.
 *
 * `faxId` is the carrier's id and is unique: every webhook about a fax, and the
 * send that created it, meet on that one row whichever arrives first.
 *
 * The carrier credentials used to send it are never stored here.
 */
const faxMessageSchema = new Schema(
    {
        faxId: { type: String, required: true },
        /* `<our digits>_<their digits>` - the thread this fax belongs to. */
        faxMessageId: { type: String, required: true },
        companyId: { type: String, required: true },
        userUuid: { type: String, default: null },
        direction: { type: String, enum: ["outbound", "inbound"], required: true },
        from: { type: String, default: null },
        to: { type: String, default: null },
        localNumber: { type: String, default: null },
        remoteNumber: { type: String, default: null },

        status: { type: String, default: "queued" },
        failureReason: { type: String, default: null },

        /* What was billed for, and what the carrier says actually went. They can
           differ: the first comes from the sender's browser. */
        pageCount: { type: Number, default: 0 },
        carrierPageCount: { type: Number, default: null },
        /* What the customer ended up paying for, once the fax has finished and
           the two counts above have been reconciled. null until then, and for
           a fax nobody was charged for. */
        settledPages: { type: Number, default: null },
        settledCost: { type: Number, default: null },

        fileName: { type: String, default: null },
        mediaUrl: { type: String, default: null },
        storedMediaUrl: { type: String, default: null },
        originalMediaUrl: { type: String, default: null },
        previewUrl: { type: String, default: null },

        faxRate: { type: Number, default: null },
        faxCost: { type: Number, default: null },
        usageChargeDeducted: { type: Boolean, default: false },
        /* True once the charge is settled - kept, returned in full or in part,
           or added to. Claimed atomically, so a repeated or concurrent final
           webhook can refund or charge at most once. */
        usageWebhookFulfilled: { type: Boolean, default: false },
        usageCreditsDeducted: { type: Number, default: 0 },
        usageWalletDeducted: { type: Number, default: 0 },
        /* The whole charge went back, because the fax failed. */
        usageRefunded: { type: Boolean, default: false },

        /* True once a received fax has been added to its thread's unread count.
           Claimed atomically like the settlement, so it is added once. */
        unreadCounted: { type: Boolean, default: false },

        /* The other party, when they are also on this platform. */
        remoteUserUuid: { type: String, default: null },
        remoteCompanyId: { type: String, default: null },
        remoteName: { type: String, default: null },

        /* Carrier event ids already applied, so a replay is recognised. */
        eventIds: { type: [String], default: [] },
        lastEventAt: { type: Date, default: null },
        finishedAt: { type: Date, default: null },
    },
    { timestamps: true },
);

faxMessageSchema.index({ faxId: 1 }, { unique: true });
faxMessageSchema.index({ companyId: 1, faxMessageId: 1, createdAt: -1 });

export const FaxMessageModel = model("fax_message", faxMessageSchema);
