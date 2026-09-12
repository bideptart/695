#!/usr/bin/env python3
"""A connected call finishes the lead - and the screens must agree (F6, 9 Sep 2026).

Two anchored edits to the live campaign-api bundle, idempotent, dry-run by default.

  1. The outcome webhook already marks a connected lead COMPLETED, but it also
     pushed `startExecutionDate` to the next retry time as if it were SCHEDULED.
     A done lead then looked "scheduled for later" to everything that reads the
     date. A COMPLETED lead now keeps the moment it completed as its date.

  2. When the webhook finds no lead left and marks the campaign COMPLETED, it
     told nobody: the engine drops the campaign from its board and never pushes
     again, so every open dialer kept the last stats ("1 contact scheduled for
     later") and counted down for ever. It now announces the change on the same
     "campaign-state-update" event the engine and a person's pause use.

    python3 patch_completed_lead_and_state.py            # dry run
    python3 patch_completed_lead_and_state.py --apply    # backup + write
"""
import hashlib, os, shutil, sys, time

BUNDLE = os.environ.get("BUNDLE", "/var/www/prod/campaign-api/dist/src/index.js")

def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")

REPLACEMENTS = [
    (
        "completed lead keeps its completion time",
        esc('callStatus: shouldCheck ? "ANSWERED" : "NO ANSWER",\n'
            '                                        startExecutionDate: nextStartExecutionDate,'),
        esc('callStatus: shouldCheck ? "ANSWERED" : "NO ANSWER",\n'
            '                                        /* A connected call finishes the lead; a done lead carries no retry date. */\n'
            '                                        startExecutionDate: shouldCheck ? new Date() : nextStartExecutionDate,'),
    ),
    (
        "campaign completion is announced",
        esc('await CampaignModel.updateOne({ _id: campaignId, company_uuid: companyId }, { $set: { campaignStatus: "COMPLETED" } });'),
        esc('await CampaignModel.updateOne({ _id: campaignId, company_uuid: companyId }, { $set: { campaignStatus: "COMPLETED" } });\n'
            '                                    /* Same event the engine and a person\'s pause use, so every open\n'
            '                                       dialer and summary page learns the campaign is finished. */\n'
            '                                    if (request?.domain) {\n'
            '                                        NatsController_1.NatsController.publish("socket.emitRoom", {\n'
            '                                            socketId: String(request.domain),\n'
            '                                            emitter: "campaign-state-update",\n'
            '                                            payload: { _id: String(campaignId), campaignStatus: "COMPLETED", domain: String(request.domain), completedBy: "OUTCOME" },\n'
            '                                        });\n'
            '                                    }'),
    ),
]

def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()

def main():
    apply_it = "--apply" in sys.argv
    src = open(BUNDLE, encoding="utf-8", errors="surrogateescape").read()
    out = src
    print("bundle :", BUNDLE); print("md5    :", md5(BUNDLE))
    ok = True
    for label, old, new in REPLACEMENTS:
        if new in out and old not in out:
            print("  [skip] %-42s already applied" % label); continue
        n = out.count(old)
        if n != 1:
            print("  [FAIL] %-42s anchor found %d times, expected 1" % (label, n)); ok = False; continue
        out = out.replace(old, new); print("  [ ok ] %-42s" % label)
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply."); return
    bak = "%s.bak-completed-lead-%s" % (BUNDLE, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(BUNDLE, bak)
    open(BUNDLE, "w", encoding="utf-8", errors="surrogateescape").write(out)
    print("backup :", bak); print("md5 now:", md5(BUNDLE)); print("Now: pm2 restart campaign-api")

if __name__ == "__main__":
    main()
