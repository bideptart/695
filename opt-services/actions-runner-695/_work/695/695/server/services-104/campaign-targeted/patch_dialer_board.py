#!/usr/bin/env python3
"""MCM_CAMPAIGN_TARGETED_V1 - campaign-api (dialer) part: the live board names
the agent a campaign lead was offered to and bridged to.

    python3 patch_dialer_board.py <bundle> --check    # say what would change
    python3 patch_dialer_board.py <bundle> --apply    # write it
    python3 patch_dialer_board.py <bundle> --revert   # take exactly this edit out

Why: a campaign queue rings ring-all in the switch's queue script
(callcenter-queue.lua bridge_all_agents), even now that the queue service
offers ONE agent. That path publishes `member-offered` with the PLURAL
fields agent_extensions / agent_names, and its `queue-call-bridge` names
nobody (the script only learns who answered after the call is over).
CampaignLiveState read only the singular agent_extension / agent_name, so
the board's row for an answered lead never said who took it: every agent's
screen showed "Answered" for a lead somebody was already talking to, and
nobody could tell "Connected to you" from "Connected to Neel Sahani".

The edit (CampaignLiveState.applyEvent, case "member-offered"): when the
singular field is empty and agent_extensions lists exactly ONE extension,
that extension (and agent_names, whole) is the offered agent. The bridge
that follows already keeps call.agentExtension when it names nobody, so
the row then reads talking + agentExtension + agentName + answeredBy.
An offer to several agents at once is read exactly as before.

The bundle is webpack's eval output, so the anchor is written exactly as it
appears in the file (backslash-n and backslash-quote included). It is
original campaign-api code, not another patch's text, so it applies with or
without MCM_DIALER_LIVE_PHONE_V1 / MCM_CAMPAIGN_CALLBACKS_V1 /
MCM_SCRIPT_ANSWERS_V1 / MCM_DIALER_READY_AGENTS_V1 /
MCM_SCRIPT_ANSWERS_REPORT_V1, and their rollbacks by edit do not touch it.
After patching, the module carrying the marker is decoded and compiled by
Node (vm.Script).
"""
import json
import subprocess
import sys

MARK = "MCM_CAMPAIGN_TARGETED_V1"

ANCHOR = (
    r'call.status = \"offering\";'
    r'\n                    call.agentExtension = clean(payload?.agent_extension) || call.agentExtension;'
    r'\n                    call.agentName = clean(payload?.agent_name) || call.agentName;'
    r'\n                    call.offeredTo = call.agentExtension || call.offeredTo;'
)

ONE_EXT = r"((list) => (list.length === 1 ? list[0] : ''))(String(payload?.agent_extensions ?? '').split(',').map((v) => clean(v)).filter(Boolean))"

NEW = (
    r'call.status = \"offering\";'
    r'\n                    /* ' + MARK + r': a ring-all offer to ONE agent names them only in agent_extensions / agent_names (the queue offers a campaign lead to one agent at a time). */'
    r'\n                    const mcmOneOffered = clean(payload?.agent_extension) ? ' + "''" + r' : ' + ONE_EXT + r';'
    r'\n                    call.agentExtension = clean(payload?.agent_extension) || mcmOneOffered || call.agentExtension;'
    r'\n                    call.agentName = clean(payload?.agent_name) || (mcmOneOffered ? clean(payload?.agent_names) : ' + "''" + r') || call.agentName;'
    r'\n                    call.offeredTo = call.agentExtension || call.offeredTo;'
)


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
        if "CampaignLiveState" not in code:
            return False, "the marker landed outside CampaignLiveState", n
        res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
        if res.returncode != 0:
            return False, (res.stderr or "").strip()[:400], n
        n += 1
    return n == 1, "" if n == 1 else "expected the marker in exactly one module, found %d" % n, n


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    bundle, mode = sys.argv[1], sys.argv[2]
    text = open(bundle, encoding="utf-8").read()

    if mode == "--revert":
        if MARK not in text:
            print("not patched (%s absent) - nothing to revert" % MARK)
            return 0
        if text.count(NEW) != 1:
            print("STOPPING: the edit is not there exactly once - cannot take it out")
            return 1
        out = text.replace(NEW, ANCHOR, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the edit out")
            return 1
        with open(bundle, "w", encoding="utf-8") as fh:
            fh.write(out)
        print("reverted %s (1 edit taken out)" % bundle)
        return 0

    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: anchor found %d times, expected 1 - the bundle is not the one this patch was written for" % n)
        return 1
    out = text.replace(ANCHOR, NEW, 1)
    ok, err, _ = modules_compile(out)
    if not ok:
        print("STOPPING: the patched module does not compile: %s" % err)
        return 1
    if mode == "--check":
        print("would patch %s: 1 edit in CampaignLiveState, compiles" % bundle)
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(out)
    print("patched %s (1 edit, CampaignLiveState compiles)" % bundle)
    return 0


if __name__ == "__main__":
    sys.exit(main())
