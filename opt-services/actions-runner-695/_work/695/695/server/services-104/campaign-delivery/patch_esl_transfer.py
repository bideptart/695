#!/usr/bin/env python3
"""MCM_CAMPAIGN_DELIVERY_V1 - esl-manager part ("Bring to my phone").

    python3 patch_esl_transfer.py <esl-manager dir> --check
    python3 patch_esl_transfer.py <esl-manager dir> --apply
    python3 patch_esl_transfer.py <esl-manager dir> --revert

What failed (14 Oct 2026 13:23:10, lead 2b0eabcf..., agent 1000): "Bring to
my phone" sends call-transfer; esl-manager runs
`uuid_transfer <lead> 1000 XML extension`. The lead's leg was originated by
the dialer with sip_h_X-Outbound=1 (that header is how Kamailio knows a call
is for the carrier). FreeSWITCH copies a leg's sip_h_* variables onto the
INVITE of the leg it bridges to, so the INVITE to the agent's browser
(sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws;alias=...) still said
X-Outbound. Kamailio took its carrier branch ("forwarding request
outbound"), skipped handle_ruri_alias(), tried DNS on "j9lg1t16mp.invalid"
and answered 478; FreeSWITCH logged "Cannot create outgoing channel ...
NORMAL_UNSPECIFIED" and sent the customer to 1000's voicemail. The queue
script never hits this because it unsets sip_h_X-Outbound before it rings an
agent (callcenter-queue.lua execute_bridge_attempt); the transfer did not.

The fix: CallController's transfer helper (__setTransferVars, `j` in the
built file) also unsets sip_h_X-Outbound when the target is inside the
company (extension, queue, IVR, department / group, voicemail). A transfer
to an outside number or to AI is untouched - their dialplans set the header
themselves.

Edits:
  lib/index.js                      (what runs; required)
  src/controllers/CallController.ts (so a rebuild keeps it; skipped with a
                                     note when the source differs)
"""
import os
import subprocess
import sys

MARK = "MCM_CAMPAIGN_DELIVERY_V1"
INTERNAL = '["EXTENSION","QUEUE","IVR","DEPARTMENT","GROUP","VOICEMAIL","VOICEMAILGROUP"]'

LIB_ANCHOR = 'await t("ai_agent_status","Transferred")},M=new Map'
LIB_NEW = (
    'await t("ai_agent_status","Transferred");'
    '/* ' + MARK + ': a transfer inside the company must not carry the carrier flag (Kamailio would send it to the carrier branch and answer 478) */'
    'if(' + INTERNAL + '.includes(String(n.type||"").toUpperCase()))'
    'await o.ESLController.api("uuid_setvar",`${e} sip_h_X-Outbound`,n.fsServer)'
    '},M=new Map'
)

SRC_ANCHOR = '  await setVar("ai_agent_status", "Transferred");\n};\n'
SRC_NEW = (
    '  await setVar("ai_agent_status", "Transferred");\n'
    '  /* ' + MARK + ': a transfer inside the company must not carry the\n'
    '     carrier flag. The dialer\'s and click-to-call legs are originated with\n'
    '     sip_h_X-Outbound; FreeSWITCH copies it onto the INVITE to the agent, and\n'
    '     Kamailio then takes its carrier branch, skips the browser alias and\n'
    '     answers 478 (14 Oct 2026, "Bring to my phone"). The queue script unsets\n'
    '     it before ringing an agent; a transfer must too. */\n'
    '  if (' + INTERNAL.replace(',', ', ') + '.includes(String(options.type || "").toUpperCase())) {\n'
    '    await ESLController.api("uuid_setvar", `${uuid} sip_h_X-Outbound`, options.fsServer);\n'
    '  }\n'
    '};\n'
)


def files(app):
    return [
        ("lib/index.js", os.path.join(app, "lib", "index.js"), LIB_ANCHOR, LIB_NEW, True),
        ("src/controllers/CallController.ts", os.path.join(app, "src", "controllers", "CallController.ts"), SRC_ANCHOR, SRC_NEW, False),
    ]


def node_check(text):
    res = subprocess.run(["node", "--check", "-"], input=text, capture_output=True, text=True)
    if res.returncode != 0:
        # Older node has no "-" for --check: fall back to a vm.Script parse.
        probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
        res = subprocess.run(["node", "-e", probe], input=text, capture_output=True, text=True)
    return res.returncode == 0, (res.stderr or "").strip()[:400]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    app, mode = sys.argv[1], sys.argv[2]
    plan = []
    for label, path, anchor, new, required in files(app):
        if not os.path.exists(path):
            if required:
                print("STOPPING: %s not found" % path)
                return 1
            print("   %s: not present - skipped" % label)
            continue
        text = open(path, encoding="utf-8").read()
        plan.append((label, path, anchor, new, required, text))

    if mode == "--revert":
        for label, path, anchor, new, required, text in plan:
            if MARK not in text:
                print("   %s: not patched - nothing to revert" % label)
                continue
            if text.count(new) != 1:
                print("STOPPING: %s: the edit is not there exactly once - cannot take it out" % label)
                return 1
            out = text.replace(new, anchor, 1)
            if MARK in out:
                print("STOPPING: %s: the marker is still present after taking the edit out" % label)
                return 1
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(out)
            print("   %s: reverted" % label)
        return 0

    writes = []
    for label, path, anchor, new, required, text in plan:
        if MARK in text:
            print("   %s: already patched" % label)
            continue
        n = text.count(anchor)
        if n != 1:
            if required:
                print("STOPPING: %s: anchor found %d times, expected 1 - not the build this patch was written for" % (label, n))
                return 1
            print("   %s: anchor found %d times - the source differs from the running build; skipped (the running build is what matters)" % (label, n))
            continue
        out = text.replace(anchor, new, 1)
        if path.endswith(".js"):
            ok, err = node_check(out)
            if not ok:
                print("STOPPING: %s: the patched file does not parse: %s" % (label, err))
                return 1
        writes.append((label, path, out))
    if mode == "--check":
        for label, _, _ in writes:
            print("   %s: would patch (1 edit%s)" % (label, ", parses" if label.endswith(".js") else ""))
        if not writes:
            print("   nothing to do")
        return 0
    for label, path, out in writes:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(out)
        print("   %s: patched" % label)
    return 0


if __name__ == "__main__":
    sys.exit(main())
