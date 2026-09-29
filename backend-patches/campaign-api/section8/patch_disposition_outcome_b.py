#!/usr/bin/env python3
"""D19, second half - the other two disposition outcomes: a callback is owed, and try again after.

Dist patch for the live campaign-api bundle. REQUIRES patch_disposition_outcome.py
(deployed to 181 on 21 Sep) - every anchor here is text that patch wrote.

    outcome.schedulesCallback   this outcome means "ring them back". The dialpad
                                asks the agent when; here the flag is only stored
                                and returned, so the screen can insist on a time.
    outcome.retryAfter          { period, unit: min|hr|day } - overrides the retry
                                ladder for this outcome. Applied when the
                                disposition is saved: the lead's next attempt
                                moves to now + period, but only while it is still
                                waiting its turn (SCHEDULED) - never a lead that is
                                finished, booked for a callback, or mid-call.

    python3 patch_disposition_outcome_b.py --check <bundle>
    python3 patch_disposition_outcome_b.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_DISPOSITION_OUTCOME_B"
REQUIRES = "MCM_DISPOSITION_OUTCOME"

MODEL_ANCHOR = '''        addsToDnc: { type: Boolean, default: false },
    },
'''
MODEL_REPLACEMENT = '''        addsToDnc: { type: Boolean, default: false },
        /* MCM_DISPOSITION_OUTCOME_B */
        schedulesCallback: { type: Boolean, default: false },
        retryAfter: { type: Object, default: null },
    },
'''
JOI_ANCHOR = '''        addsToDnc: joi_1.default.boolean().optional(),
    }).optional(),
'''
JOI_REPLACEMENT = '''        addsToDnc: joi_1.default.boolean().optional(),
        schedulesCallback: joi_1.default.boolean().optional(),
        retryAfter: joi_1.default.object({
            period: joi_1.default.number().integer().min(1).max(10000).required(),
            unit: joi_1.default.string().valid("min", "hr", "day").required(),
        }).allow(null).optional(),
    }).optional(),
'''
# both upsert writes build the same object literal; each is unique by its indentation + prefix
SET_ANCHOR = '''? { outcome: { endsLead: requestData.outcome.endsLead === true, addsToDnc: requestData.outcome.addsToDnc === true } } : {}),'''
SET_REPLACEMENT = '''? { outcome: { endsLead: requestData.outcome.endsLead === true, addsToDnc: requestData.outcome.addsToDnc === true, schedulesCallback: requestData.outcome.schedulesCallback === true, retryAfter: requestData.outcome.retryAfter && Number(requestData.outcome.retryAfter.period) > 0 ? { period: Math.floor(Number(requestData.outcome.retryAfter.period)), unit: String(requestData.outcome.retryAfter.unit) } : null } } : {}),'''
CREATE_ANCHOR = '''                    outcome: { endsLead: requestData?.outcome?.endsLead === true, addsToDnc: requestData?.outcome?.addsToDnc === true },
'''
CREATE_REPLACEMENT = '''                    outcome: { endsLead: requestData?.outcome?.endsLead === true, addsToDnc: requestData?.outcome?.addsToDnc === true, schedulesCallback: requestData?.outcome?.schedulesCallback === true, retryAfter: requestData?.outcome?.retryAfter && Number(requestData.outcome.retryAfter.period) > 0 ? { period: Math.floor(Number(requestData.outcome.retryAfter.period)), unit: String(requestData.outcome.retryAfter.unit) } : null },
'''
SAVE_ANCHOR = '''                    if (outcome.endsLead === true) {
'''
SAVE_INSERT = '''                    /* MCM_DISPOSITION_OUTCOME_B: this outcome names its own wait. Only a
                       lead still waiting its turn moves - one that is finished, booked
                       for a callback or mid-call is left exactly where it is. An outcome
                       that ENDS the lead makes a retry meaningless, so that wins. */
                    const retryAfter = outcome.retryAfter;
                    if (outcome.endsLead !== true && retryAfter && Number(retryAfter.period) > 0 && requestData?.campaignNumberId && mongoose_1.Types.ObjectId.isValid(requestData.campaignNumberId) && !requestData?.callbackScheduledDate) {
                        const unitMs = { min: 60000, hr: 3600000, day: 86400000 }[String(retryAfter.unit)] || 60000;
                        const nextAt = new Date(Date.now() + Math.floor(Number(retryAfter.period)) * unitMs);
                        const RetryModel = tenantDB.models.campaign_number;
                        if (RetryModel) {
                            const moved = await RetryModel.updateOne({ _id: requestData.campaignNumberId, requestStatus: "SCHEDULED" }, { $set: { startExecutionDate: nextAt, dialerHeldReason: `Next attempt set by outcome: ${outcomeName}` } });
                            console.log(`[disposition] ${outcomeName}: next attempt ${moved?.modifiedCount ? "moved to " + nextAt.toISOString() : "left alone (the lead is not waiting its turn)"}`);
                        }
                    }
'''

EDITS = [
    ("model", MODEL_ANCHOR, MODEL_REPLACEMENT),
    ("joi", JOI_ANCHOR, JOI_REPLACEMENT),
    ("set", SET_ANCHOR, SET_REPLACEMENT),
    ("create", CREATE_ANCHOR, CREATE_REPLACEMENT),
    ("save", SAVE_ANCHOR, SAVE_INSERT + SAVE_ANCHOR),
]


def esc(text):
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, path = argv[1], argv[2]
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    if REQUIRES not in s.replace(MARK, ""):
        print("patch_disposition_outcome.py is not in this bundle; apply it first"); return 2
    for name, a, _ in EDITS:
        n = s.count(esc(a))
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s
    for _, a, b in EDITS:
        out = out.replace(esc(a), esc(b))
    if mode == "--check":
        print("check ok: all five anchors found once; nothing written"); return 0
    bak = f"{path}.bak-disposition-outcome-b-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
