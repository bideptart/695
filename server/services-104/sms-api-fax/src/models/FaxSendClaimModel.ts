import { Schema, model } from "mongoose";

/**
 * "This company is sending the fax with this key" - written BEFORE the carrier
 * is called, so that pressing Send twice, or retrying after a lost answer,
 * sends one fax.
 *
 * The claim is unique on (company, key), and the `_id` IS that pair. It is not
 * a separate unique index on purpose: mongoose builds a schema's indexes in the
 * background after the service has connected, and tells nobody if that fails.
 * A send in that gap, or after such a failure, would not be deduplicated. The
 * `_id` index is made by MongoDB with the collection, so it is always there.
 *
 * The carrier credentials are never stored here.
 */
const faxSendClaimSchema = new Schema(
    {
        /* `<company uuid>:<key>`. A key has no ":" in it, so two different
           pairs can never make the same id. */
        _id: { type: String, required: true },
        companyId: { type: String, required: true },
        key: { type: String, required: true },
        userUuid: { type: String, default: null },
        /* Which fax the key was used for. The portal keeps a key only while
           these stay the same. */
        from: { type: String, required: true },
        to: { type: String, required: true },
        /* Which request holds the claim. A request only ever finishes or
           removes its own: if it was slow enough to be taken over, the claim
           is somebody else's by then. */
        token: { type: String, required: true },
        claimedAt: { type: Date, required: true },
        /* The carrier's id, once the fax is with the carrier. Until then the
           send is in flight - or, after two minutes, abandoned. */
        faxId: { type: String, default: null },
    },
    { versionKey: false },
);

/* Claims are dropped a day after they were made. Only housekeeping depends on
   this index: the age is checked in claimVerdict as well. */
faxSendClaimSchema.index({ claimedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export const sendClaimId = (companyId: string, key: string): string => `${companyId}:${key}`;

export const FaxSendClaimModel = model("fax_send_claim", faxSendClaimSchema);

/* mongoose builds that index in the background once the service has connected,
   and tells nobody if it cannot. Nothing waits for it or needs it to send a
   fax once; but without it old claims pile up, so say so in the log. */
FaxSendClaimModel.init().catch((error: any) => {
    console.error("FaxSendClaimModel ~ the index that drops old claims could not be built:", error?.message);
});
