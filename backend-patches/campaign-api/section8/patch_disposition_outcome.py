#!/usr/bin/env python3
"""D19 - a disposition that does something.

Dist patch for the live campaign-api bundle. A disposition carried a name, a
description and a parent, and no meaning: an agent marking "do not call again"
changed nothing. This adds two outcomes and acts on them the moment the
disposition is saved against a call:

    outcome.endsLead    the person is finished - every campaign row for that
                        number in the company goes to COMPLETED
    outcome.addsToDnc   the number goes on the company do-not-call list

Both default to false, so every existing disposition behaves exactly as before.
Five anchors: the schema, the Joi validation (which would otherwise reject the
new key), the two writes in upsert, and the save-against-a-call flow. Every
action is best effort and never breaks saving the note.

    python3 patch_disposition_outcome.py --check <bundle>
    python3 patch_disposition_outcome.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_DISPOSITION_OUTCOME"

MODEL_ANCHOR = '''    dispositionType: {
        type: String,
        enum: ["SYSTEM", "AGENT"],
        default: null,
    },
}, {
    timestamps: true,
});
'''
MODEL_REPLACEMENT = '''    dispositionType: {
        type: String,
        enum: ["SYSTEM", "AGENT"],
        default: null,
    },
    /* MCM_DISPOSITION_OUTCOME: what picking this outcome DOES. Both off unless
       an admin turns them on, so a disposition from before this behaves as it did. */
    outcome: {
        endsLead: { type: Boolean, default: false },
        addsToDnc: { type: Boolean, default: false },
    },
}, {
    timestamps: true,
});
'''
JOI_ANCHOR = '''    uuid: joi_1.default.string().allow(null, ""),
    client_uuid: joi_1.default.string().trim().optional().allow(null, ""),
    userDetail: userDetailSchema
});
exports.dispositionUuidValidation = '''
JOI_REPLACEMENT = '''    uuid: joi_1.default.string().allow(null, ""),
    client_uuid: joi_1.default.string().trim().optional().allow(null, ""),
    /* MCM_DISPOSITION_OUTCOME */
    outcome: joi_1.default.object({
        endsLead: joi_1.default.boolean().optional(),
        addsToDnc: joi_1.default.boolean().optional(),
    }).optional(),
    userDetail: userDetailSchema
});
exports.dispositionUuidValidation = '''
SET_ANCHOR = '''                    $set: {
                        disposition: requestData?.disposition || null,
                        dispositionType: requestData?.dispositionType || null,
'''
SET_REPLACEMENT = '''                    $set: {
                        disposition: requestData?.disposition || null,
                        dispositionType: requestData?.dispositionType || null,
                        /* Only when the caller SENT an outcome. A client that saves a
                           disposition without one must not switch both flags back off. */
                        ...(requestData?.outcome && typeof requestData.outcome === "object" ? { outcome: { endsLead: requestData.outcome.endsLead === true, addsToDnc: requestData.outcome.addsToDnc === true } } : {}),
'''
CREATE_ANCHOR = '''                    disposition: requestData?.disposition,
                    dispositionType: requestData?.dispositionType || null,
                    client_uuid: requestData?.client_uuid || null,
                });
'''
CREATE_REPLACEMENT = '''                    disposition: requestData?.disposition,
                    dispositionType: requestData?.dispositionType || null,
                    outcome: { endsLead: requestData?.outcome?.endsLead === true, addsToDnc: requestData?.outcome?.addsToDnc === true },
                    client_uuid: requestData?.client_uuid || null,
                });
'''
SAVE_ANCHOR = '''            await CallNotesWithDispositionModel.findOneAndUpdate(filter, update, options);
'''
SAVE_INSERT = '''            /* MCM_DISPOSITION_OUTCOME: the word and the consequence are one action.
               Resolved by name, because that is what the dialpad sends. Best
               effort throughout - a failed consequence never loses the note. */
            try {
                const outcomeName = String(requestData?.disposition?.disposition || requestData?.disposition?.name || "").trim();
                const phoneDigits = String(requestData?.contactPhone || "").replace(/\\D/g, "");
                if (outcomeName && phoneDigits) {
                    const DispositionModel = tenantDB.models.Disposition;
                    /* The same three-way scope the picker lists with - on 181 only 6
                       of 799 dispositions carry a company_uuid at all, so a strict
                       match found almost nothing (audit, 21 Sep). And by the _id the
                       dialpad sends, falling back to the name only without one. */
                    const outcomeScope = { $or: [{ company_uuid: String(userData?.company_uuid || "") }, { company_uuid: null }, { company_uuid: { $exists: false } }] };
                    const outcomeId = String(requestData?.disposition?._id || "").trim();
                    const outcomeMatch = mongoose_1.Types.ObjectId.isValid(outcomeId) ? { _id: outcomeId } : { "disposition.name": outcomeName };
                    const outcomeDoc = DispositionModel
                        ? await DispositionModel.findOne({ ...outcomeMatch, ...outcomeScope }).select({ outcome: 1 }).lean()
                        : null;
                    const outcome = outcomeDoc?.outcome || {};
                    if (outcome.addsToDnc === true) {
                        try {
                            const DncRepository_1 = __webpack_require__(/*! ./DncRepository */ "./src/repositories/DncRepository.ts");
                            await DncRepository_1.DncRepository.addNumberToDnc({ name: String(requestData?.contactName || requestData?.contactPhone || "").trim() || String(requestData?.contactPhone), phone: String(requestData?.contactPhone), source: `disposition: ${outcomeName}` }, userData);
                            console.log(`[disposition] ${outcomeName}: ${requestData?.contactPhone} added to the do-not-call list`);
                        }
                        catch (dncError) {
                            /* 409 = already on the list, which is the state we wanted. */
                            if (Number(dncError?.status) !== 409)
                                console.log(`[disposition] ${outcomeName}: do-not-call add failed: ${dncError?.message || dncError}`);
                        }
                    }
                    if (outcome.endsLead === true) {
                        const CampaignNumberModelForOutcome = tenantDB.models.campaign_number;
                        if (CampaignNumberModelForOutcome) {
                            const digits10 = phoneDigits.slice(-10);
                            const ended = await CampaignNumberModelForOutcome.updateMany({ company_uuid: String(userData?.company_uuid || ""), contactNumber: { $regex: new RegExp(`${digits10}$`) }, requestStatus: { $ne: "COMPLETED" } }, { $set: { requestStatus: "COMPLETED", dialerHeldReason: `Ended by outcome: ${outcomeName}` } });
                            console.log(`[disposition] ${outcomeName}: ${ended?.modifiedCount ?? 0} campaign row(s) for ${requestData?.contactPhone} ended across all campaigns`);
                        }
                    }
                }
            }
            catch (outcomeError) {
                console.log(`[disposition] outcome not applied: ${outcomeError?.message || outcomeError}`);
            }
'''


def esc(text):
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


EDITS = [
    ("model", MODEL_ANCHOR, MODEL_REPLACEMENT),
    ("joi", JOI_ANCHOR, JOI_REPLACEMENT),
    ("set", SET_ANCHOR, SET_REPLACEMENT),
    ("create", CREATE_ANCHOR, CREATE_REPLACEMENT),
    ("save", SAVE_ANCHOR, SAVE_ANCHOR + SAVE_INSERT),
]


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, path = argv[1], argv[2]
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    for name, a, _ in EDITS:
        n = s.count(esc(a))
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s
    for _, a, b in EDITS:
        out = out.replace(esc(a), esc(b))
    if mode == "--check":
        print("check ok: all five anchors found once; nothing written"); return 0
    bak = f"{path}.bak-disposition-outcome-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
