#!/usr/bin/env python3
"""MCM_DIALER_READY_AGENTS_V1 - patch campaign-api's bundle so Progressive /
Predictive dial only for agents who joined the campaign, are Ready as the
portal shows it, and are off the phone and past their wrap-up.

    python3 patch_bundle.py <bundle> <helper-path> --check    # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply    # write it
    python3 patch_bundle.py <bundle> <helper-path> --revert   # take exactly these edits out again

The bundle is webpack's "eval" output: each module's code is a JSON-like string
inside eval("..."), so the anchors below are written exactly as they appear in
the file (backslash-n and backslash-quote included). Four edits:

  DialerEngine.loadAgents
    A. the queue's Agent rows -> one seat per login (duplicate rows were two seats)
    B. after the holds lookup: read the join roster and every person's duty rows
    C. in the duty rules, before "on a call": not joined / not Ready / on a call
       or ringing on any queue / in wrap-up -> not idle
  CampaignRepository.campaignEventLogs
    D. Leave (eventType DELETE) takes the person off EVERY roster row of the
       campaign, not just the first one (a repeated Join can upsert a second row)

All anchors are original campaign-api code, not another patch's text, so this
applies with or without MCM_DIALER_LIVE_PHONE_V1 / MCM_CAMPAIGN_CALLBACKS_V1 /
MCM_SCRIPT_ANSWERS_V1. Each anchor must occur exactly once or nothing is
written. After patching, every module string that carries the marker is
decoded and compiled by Node (vm.Script) to prove it parses.

--revert replaces each inserted text with its original anchor (each must occur
exactly once), so it does not depend on the order other patches were applied.
"""
import json
import subprocess
import sys

MARK = "MCM_DIALER_READY_AGENTS_V1"

ANCHOR_A = r'const rows = await agentModel.find({ queue_uuid: queue._id }).lean();'
ANCHOR_B = r'const holds = await this.liveReservations(rows.map((row) => clean(row?.name)).filter(Boolean));'
ANCHOR_C = r'else if (busy.has(extension) || ON_CALL_STATES.has(stateLower) || ON_CALL_STATES.has(statusLower))\n                duty = \"on_call\";'
ANCHOR_D = r'await CampaignEventLogModel.updateOne({ \"campaignDetail.campaignId\": campaignDetail?.campaignId }, {\n                    $pull: {'


def edits(helper):
    req = "require('" + helper + "')"
    new_a = (
        r'/* ' + MARK + r': one seat per person - a duplicate Agent row was a second free seat. */'
        r'\n        const rows = ' + req + r'.onePerPerson(await agentModel.find({ queue_uuid: queue._id }).lean());'
    )
    new_b = (
        ANCHOR_B
        + r'\n        /* ' + MARK + r': who joined this campaign (roster) and each person' + "'" + r's duty as the portal reads it (all their queue rows). Unreadable = nobody is free. */'
        + r'\n        const mcmReady = await ' + req + r'.readyContext({ models: mainDB.models, state, queue, rows, repo: (() => { try { return __webpack_require__(' + "'./src/repositories/QueueRepository.ts'" + r').QueueRepository; } catch (mcmError) { return null; } })() });'
        + r'\n        let mcmVerdict = null;'
    )
    new_c = (
        r'else if ((mcmVerdict = ' + req + r'.gate(mcmReady, row, busy.has(extension))))'
        r'\n                duty = mcmVerdict.duty; /* ' + MARK + r' */'
        r'\n            ' + ANCHOR_C
    )
    new_d = (
        r'/* ' + MARK + r': a leave takes the person off every roster row of the campaign. */'
        r'\n                await CampaignEventLogModel.updateMany({ \"campaignDetail.campaignId\": campaignDetail?.campaignId }, {'
        r'\n                    $pull: {'
    )
    return [
        ("A (agent rows, one per person)", ANCHOR_A, new_a),
        ("B (holds lookup)", ANCHOR_B, new_b),
        ("C (duty rules)", ANCHOR_C, new_c),
        ("D (roster leave)", ANCHOR_D, new_d),
    ]


def eval_strings_with(text, needle):
    """Yield the decoded code of every eval("...") module string containing needle."""
    pos = 0
    while True:
        at = text.find(needle, pos)
        if at < 0:
            return
        start = text.rfind('eval("', 0, at)
        if start < 0:
            yield None, "could not find the module's eval string"
            return
        i = start + len('eval(')
        j = i + 1
        while j < len(text):
            if text[j] == '\\':
                j += 2
                continue
            if text[j] == '"':
                break
            j += 1
        try:
            yield json.loads(text[i:j + 1]), ""
        except ValueError as err:
            yield None, "module string is not decodable: %s" % err
        pos = j + 1


def modules_compile(text):
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    n = 0
    for code, err in eval_strings_with(text, MARK):
        if code is None:
            return False, err, n
        res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
        if res.returncode != 0:
            return False, (res.stderr or "").strip()[:400], n
        n += 1
    return n > 0, "" if n else "no module carries the marker", n


def main():
    if len(sys.argv) != 4 or sys.argv[3] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    bundle, helper, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    text = open(bundle, encoding="utf-8").read()
    plan = edits(helper)

    if mode == "--revert":
        if MARK not in text:
            print("not patched (%s absent) - nothing to revert" % MARK)
            return 0
        new = text
        for name, anchor, replacement in plan:
            n = new.count(replacement)
            if n != 1:
                print("STOPPING: edit %s found %d times, expected 1 - cannot take it out exactly" % (name, n))
                return 1
            new = new.replace(replacement, anchor, 1)
        if MARK in new:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        with open(bundle, "w", encoding="utf-8") as fh:
            fh.write(new)
        print("reverted %s (4 edits taken out)" % bundle)
        return 0

    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    for name, anchor, _ in plan:
        n = text.count(anchor)
        if n != 1:
            print("STOPPING: anchor %s found %d times, expected 1 - the bundle is not the one this patch was written for" % (name, n))
            return 1
    new = text
    for _, anchor, replacement in plan:
        new = new.replace(anchor, replacement, 1)
    ok, err, n = modules_compile(new)
    if not ok or n != 2:
        print("STOPPING: the patched modules do not compile (%d checked): %s" % (n, err))
        return 1
    if mode == "--check":
        print("would patch %s: 4 edits in 2 modules (DialerEngine, CampaignRepository), both compile" % bundle)
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (4 edits, 2 modules compile)" % bundle)
    return 0


if __name__ == "__main__":
    sys.exit(main())
