#!/usr/bin/env python3
"""SECURITY FIX for MCM_DISPOSITION_OUTCOME, which is LIVE on 181.

Found by the security review, 22 Sep 2026, in code I wrote and deployed on the
21st. Three defects, all in the same block:

1. THE SERIOUS ONE. The guard was `if (outcomeName && phoneDigits)`. A single
   digit passes it: `contactPhone: "7"` becomes the regex /7$/ and the
   company-wide updateMany marks roughly a tenth of that company's leads
   COMPLETED, across every campaign, in one request. `addsToDnc` amplifies it
   through the same unanchored suffix. Intra-tenant - every write carries the
   caller's own company_uuid, so no customer can reach another's data - but
   total within a company.

   It has NEVER fired: `[disposition]` appears 0 times in the live log against
   a control of `[dialer]` at 10,096 and an invented marker at 0. Every
   disposition still carries both flags false, because the screen that sets
   them is not deployed.

2. An outcome could end an unbounded number of rows. A real person is on a
   handful of campaigns; anything more is a fault, and a fault should not be
   able to take out a lead database.

3. The two log lines printed the customer's FULL phone number to stdout.

What this changes:
  * A number shorter than 10 digits is refused, and says so in the log. Ten
    digits is what the suffix match needs to identify one person.
  * The rows to end are selected first, capped, and updated by _id. Over the
    cap it logs a warning and still ends only the cap - it never silently
    touches more than a person could plausibly be on.
  * Both log lines show the last four digits only.

REQUIRES patch_disposition_outcome.py (deployed 21 Sep). Refuses without it.

    python3 patch_disposition_outcome_guard.py --check <bundle>
    python3 patch_disposition_outcome_guard.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_DISPOSITION_OUTCOME_GUARD"
REQUIRES = "MCM_DISPOSITION_OUTCOME"

GUARD_ANCHOR = '''                if (outcomeName && phoneDigits) {
'''
GUARD_REPLACEMENT = '''                /* MCM_DISPOSITION_OUTCOME_GUARD: ten digits or nothing happens.
                   The match below is a suffix, so a short string matches a tenth
                   of the company's leads; only a full number identifies a person. */
                const MCM_OUTCOME_MIN_DIGITS = 10;
                const MCM_OUTCOME_MAX_ROWS = 100;
                const mcmMaskedPhone = phoneDigits ? "***" + phoneDigits.slice(-4) : "(none)";
                if (outcomeName && phoneDigits && phoneDigits.length < MCM_OUTCOME_MIN_DIGITS) {
                    console.log(`[disposition] ${outcomeName}: no outcome applied - ${mcmMaskedPhone} is only ${phoneDigits.length} digit(s), ${MCM_OUTCOME_MIN_DIGITS} are needed to identify one person`);
                }
                if (outcomeName && phoneDigits && phoneDigits.length >= MCM_OUTCOME_MIN_DIGITS) {
'''

DNC_LOG_ANCHOR = '''console.log(`[disposition] ${outcomeName}: ${requestData?.contactPhone} added to the do-not-call list`);'''
DNC_LOG_REPLACEMENT = '''console.log(`[disposition] ${outcomeName}: ${mcmMaskedPhone} added to the do-not-call list`);'''

ENDS_ANCHOR = '''                            const digits10 = phoneDigits.slice(-10);
                            const ended = await CampaignNumberModelForOutcome.updateMany({ company_uuid: String(userData?.company_uuid || ""), contactNumber: { $regex: new RegExp(`${digits10}$`) }, requestStatus: { $ne: "COMPLETED" } }, { $set: { requestStatus: "COMPLETED", dialerHeldReason: `Ended by outcome: ${outcomeName}` } });
                            console.log(`[disposition] ${outcomeName}: ${ended?.modifiedCount ?? 0} campaign row(s) for ${requestData?.contactPhone} ended across all campaigns`);
'''
ENDS_REPLACEMENT = '''                            const digits10 = phoneDigits.slice(-10);
                            /* Pick the rows first and cap them, then end them by id.
                               One person is on a handful of campaigns; more than the
                               cap is a fault, and a fault must not be able to take
                               out a lead database. */
                            const mcmMatch = { company_uuid: String(userData?.company_uuid || ""), contactNumber: { $regex: new RegExp(`${digits10}$`) }, requestStatus: { $ne: "COMPLETED" } };
                            const mcmRows = await CampaignNumberModelForOutcome.find(mcmMatch).select({ _id: 1 }).limit(MCM_OUTCOME_MAX_ROWS + 1).lean();
                            if (mcmRows.length > MCM_OUTCOME_MAX_ROWS) {
                                console.log(`[disposition] ${outcomeName}: ${mcmMaskedPhone} matched more than ${MCM_OUTCOME_MAX_ROWS} campaign rows - ending only the first ${MCM_OUTCOME_MAX_ROWS}. That is more campaigns than one person should be on; check the number.`);
                            }
                            const mcmIds = mcmRows.slice(0, MCM_OUTCOME_MAX_ROWS).map((r) => r._id);
                            const ended = mcmIds.length ? await CampaignNumberModelForOutcome.updateMany({ _id: { $in: mcmIds } }, { $set: { requestStatus: "COMPLETED", dialerHeldReason: `Ended by outcome: ${outcomeName}` } }) : { modifiedCount: 0 };
                            console.log(`[disposition] ${outcomeName}: ${ended?.modifiedCount ?? 0} campaign row(s) for ${mcmMaskedPhone} ended across all campaigns`);
'''

EDITS = [
    ("guard", GUARD_ANCHOR, GUARD_REPLACEMENT),
    ("dnc-log", DNC_LOG_ANCHOR, DNC_LOG_REPLACEMENT),
    ("ends", ENDS_ANCHOR, ENDS_REPLACEMENT),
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
        print("patch_disposition_outcome.py is not in this bundle; there is nothing to guard"); return 2
    for name, a, _ in EDITS:
        n = s.count(esc(a))
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s
    for _, a, b in EDITS:
        out = out.replace(esc(a), esc(b))
    if mode == "--check":
        print("check ok: all three anchors found once; nothing written"); return 0
    bak = f"{path}.bak-disposition-outcome-guard-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
