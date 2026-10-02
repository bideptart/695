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
        /* The carrier's own account of the failure (`internal_failure_reason`),
           cleaned: what the carrier asks for when a failed fax is taken up
           with it. */
        failureDetail: { type: String, default: null },

        /* What was billed for, and what the carrier says actually went. They can
           differ: the first comes from the sender's browser. */
        pageCount: { type: Number, default: 0 },
        carrierPageCount: { type: Number, default: null },
        /* How many pages went in the end and what the customer paid for them,
           once the fax has finished and the two counts above have been
           reconciled. null until then, and for a fax that was neither charged
           nor counted against the line's allowance. The cost is money only: a
           fax wholly inside the allowance settles at its pages and a cost of 0. */
        settledPages: { type: Number, default: null },
        settledCost: { type: Number, default: null },
        /* Of settledPages, the ones money was taken for. */
        settledChargedPages: { type: Number, default: null },

        /* How many of pageCount default-api claimed from the line's monthly
           allowance - they were not charged for - and the month (`YYYY-MM`,
           UTC) it claimed them in. Settlement gives pages back to that month. */
        allowancePages: { type: Number, default: 0 },
        allowancePeriod: { type: String, default: null },
        /* Allowance pages given back when the fax was settled. */
        allowanceReturned: { type: Number, default: 0 },

        /* What to call the document when it is shown: the name of the file
           somebody attached, cleaned, or the name in its address when none was
           sent. A label only - the document is found by the addresses below,
           never by this. */
        fileName: { type: String, default: null },
        mediaUrl: { type: String, default: null },
        storedMediaUrl: { type: String, default: null },
        originalMediaUrl: { type: String, default: null },
        previewUrl: { type: String, default: null },
        /* The send asked the carrier to keep a preview. Only then is a preview
           link on a carrier event kept for a fax we sent. */
        previewRequested: { type: Boolean, default: false },

        faxRate: { type: Number, default: null },
        faxCost: { type: Number, default: null },
        usageChargeDeducted: { type: Boolean, default: false },
        /* True once the fax is settled - its charge kept, returned in full or
           in part, or added to, and its allowance pages kept or given back.
           Claimed atomically, so a repeated or concurrent final webhook can
           refund, charge or give pages back at most once. */
        usageWebhookFulfilled: { type: Boolean, default: false },
        usageCreditsDeducted: { type: Number, default: 0 },
        usageWalletDeducted: { type: Number, default: 0 },
        /* The whole charge went back, because the fax failed. False for a
           failed fax nothing was charged for: there was no charge to go back. */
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
/* For a line's usage in a month. Only speed depends on it. */
faxMessageSchema.index({ companyId: 1, localNumber: 1, createdAt: -1 });
/* For a company's history across all its lines. Only speed depends on it. */
faxMessageSchema.index({ companyId: 1, createdAt: -1 });

export const FaxMessageModel = model("fax_message", faxMessageSchema);
