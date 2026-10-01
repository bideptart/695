#!/usr/bin/env python3
"""Wrap-up identity fix (CA-Q38's traced root cause) — esl-manager, host
104.131.68.96. TESTED (syntax + standalone logic + real behavioural harness).
NOT APPLIED. NOT AUTHORIZED. Branch only, per instruction. Different file
region from CA-B10 (see README) — proven not to overlap before this was built.

THE DEFECT (docs/audits/AGENT-DOUBLE-RING-2026-09-29.md, traced to source in
wrapup-identity-trace-2026-09-29.md): esl-manager's `agent-wrapup-required`
ESL-event handler reads the channel variable `agent_name` and passes it
straight into `setAgentWrappingUp()`, which expects `extension@domain` and
`split("@")`s it. `agent_name` on these channels is stamped by
`callcenter-queue.lua`'s `stamp_queue_bridge_vars()` from its
`agent_display_name` PARAMETER, not an identity - a channel-variable name
collision, not a missing conversion. Real, dated symptom:
"Invalid agent name format: Sanjana Jambhale" - a display name has no "@", so
the wrap-up start message never reaches queue-agent-service, and the
15-second wrap-up window the system itself just declared is never enforced.

THE FIX MIRRORS A SIBLING, IT DOES NOT INVENT ANYTHING. The very next `case`
in the SAME switch, `"bridge-failed"`, already reads `agent_extension` as a
second header alongside `agent_name` and builds `<extension>@<r.domain>`
correctly (`r.domain` is populated earlier in the same handler, before either
case runs). This patch does exactly that for `"agent-wrapup-required"` too:
reads `agent_extension` the identical way (`getMeaningfulAgentValue` over
`getHeader(t,"agent_extension")`), builds the identity string from it plus
`r.domain`, and passes THAT into `setAgentWrappingUp` - falling back to the
old (broken) value only if the extension or domain is missing, so behaviour
is unchanged in whatever edge case already had neither.

WHAT IS UNCHANGED, DELIBERATELY: the display-name variable `C` (and its
fallback chain through `agent_display_name` / `getAgentDisplayName`) still
drives the `agentName` field on the published event and the human-readable
console.log line - that half was never broken and is not touched.

WHAT THIS DOES NOT FIX - a known, deliberate remainder, not proposed here:
the channel variable is still literally named `agent_name` while holding a
display name, and `stamp_queue_bridge_vars()` still writes it that way. The
next new event type that reads `agent_name` expecting an identity will hit
the same trap. A durable fix (renaming what the lua stamps, consistently,
across every reader) is a bigger, cross-cutting change and is not attempted
here - naming the debt is the point of this paragraph.

NOT THE SAME FILE REGION AS CA-B10. CA-B10's two edits sit at offsets ~140K
(inside NatsController.init()'s callfsevents dispatch, module 752) and ~194K
(the bootstrap tail). This patch's one edit sits at offset ~25K, inside the
ESL custom-event switch (`handleEvent`), a different module entirely. Checked
before this was built, not assumed: neither patch's anchor text appears
anywhere near the other's, and applying this patch first or CA-B10 first
produces the same result either way (verified by proving this patch applies
cleanly to a copy of the live file with CA-B10 already applied, see README).
"""
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_WRAPUP_IDENTITY_FIX_V1"
EDITED_FILE = "index.js"
# md5 of /opt/esl-manager/lib/index.js on 104.131.68.96, 29 Sep 2026 (read-only ssh).
EXPECTED_PRE = "49c0973c022b2ca357425d124f185bca"

OLD = (
    'case"agent-wrapup-required":const h=this.getMeaningfulAgentValue(this.getHeader(t,"agent_name"));'
    'let C=h;const w=this.getMeaningfulAgentValue(this.getHeader(t,"agent_display_name"));'
    'if(w)C=w,console.log(`Using provided display name for agent-wrapup: ${h} -> ${w}`);'
    'else if(h){const e=await this.getAgentDisplayName(h);e&&(C=e)}'
    'const y=this.getHeader(t,"wrapup_duration"),I=this.getHeader(t,"cc_cause");'
    'return r=Object.assign(Object.assign({},r),{type:"agent-wrapup-required",call_uuid:u,'
    'direction:r.direction||"inbound",call_type:"queue",current_context:r.current_context||"queue",'
    'forward_type:r.forward_type||l,forward_value:r.forward_value||s,agentName:C,'
    'wrapupDuration:parseInt(y||"15",10),ccCause:I,agentState:"Wrap-Up"}),'
    'console.log("Agent wrap-up required:",C||h||"","Duration:",y,"Cause:",I,"Channel UUID:",'
    'this.getHeader(t,"channel_uuid")||r.channel_uuid||r.call_uuid||"","SIP Call ID:",'
    'this.getHeader(t,"sip_call_id")||r.sip_call_id||""),'
    'void(h&&r.queue&&await this.setAgentWrappingUp(h,r.queue,parseInt(y||"15",10)));'
)

NEW = (
    'case"agent-wrapup-required":const h=this.getMeaningfulAgentValue(this.getHeader(t,"agent_name"));'
    'let C=h;const w=this.getMeaningfulAgentValue(this.getHeader(t,"agent_display_name"));'
    'if(w)C=w,console.log(`Using provided display name for agent-wrapup: ${h} -> ${w}`);'
    'else if(h){const e=await this.getAgentDisplayName(h);e&&(C=e)}'
    'const y=this.getHeader(t,"wrapup_duration"),I=this.getHeader(t,"cc_cause");'
    '/*' + MARKER + ': agent_name on this event is a display name (stamp_queue_bridge_vars '
    'writes it from agent_display_name, not identity) - the sibling "bridge-failed" case builds '
    'the real identity from agent_extension+r.domain; do the same here instead of passing the '
    'display name into setAgentWrappingUp. */'
    'const K=this.getMeaningfulAgentValue(this.getHeader(t,"agent_extension")),'
    'X=K&&r.domain?K+"@"+r.domain:h;'
    'return r=Object.assign(Object.assign({},r),{type:"agent-wrapup-required",call_uuid:u,'
    'direction:r.direction||"inbound",call_type:"queue",current_context:r.current_context||"queue",'
    'forward_type:r.forward_type||l,forward_value:r.forward_value||s,agentName:C,'
    'wrapupDuration:parseInt(y||"15",10),ccCause:I,agentState:"Wrap-Up"}),'
    'console.log("Agent wrap-up required:",C||h||"","Duration:",y,"Cause:",I,"Channel UUID:",'
    'this.getHeader(t,"channel_uuid")||r.channel_uuid||r.call_uuid||"","SIP Call ID:",'
    'this.getHeader(t,"sip_call_id")||r.sip_call_id||""),'
    'void(X&&r.queue&&await this.setAgentWrappingUp(X,r.queue,parseInt(y||"15",10)));'
)


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def node_check(path):
    try:
        done = subprocess.run(["node", "--check", path], capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        return False, "node is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def do_check(root, accepted_md5s=()):
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        say("OK", "ALREADY APPLIED:", EDITED_FILE, "carries", MARKER)
        return 0
    now = md5(path)
    if now != EXPECTED_PRE and now not in accepted_md5s:
        say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE,
            "- not the file this patch was written for.")
        say("If this is a KNOWN sibling patch already applied (e.g. CA-B10's",
            "tenant gate, a548697b96249e9dd3c073436335b5f3) and you want to chain",
            "onto it deliberately, re-run with --accept-md5", now,
            "- this does NOT weaken the anchor-text check below, only the base-md5 gate.")
        return 3
    if now != EXPECTED_PRE:
        say("NOTE", EDITED_FILE, "is md5", now, "(accepted as a known sibling-patched state, not the pinned base", EXPECTED_PRE + ")")
    found = text.count(OLD)
    if found != 1:
        say("REFUSED", "anchor found %d times, expected exactly 1" % found)
        return 3
    say("WOULD EDIT", EDITED_FILE, "md5", now, "(1 edit)")
    say("CHECK ONLY: nothing written.")
    return 0


def do_apply(root, accepted_md5s=()):
    rc = do_check(root, accepted_md5s)
    if rc != 0:
        return rc
    path = os.path.join(root, EDITED_FILE)
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        return 0
    pre = md5(path)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-%s-%s" % (MARKER, stamp)
    shutil.copy2(path, backup)
    out = text.replace(OLD, NEW, 1)
    tmp = os.path.join(os.path.dirname(path), ".tmp-" + MARKER + "-index.js")
    open(tmp, "w", encoding="utf8").write(out)
    ok, why = node_check(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not parse:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, pre, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: mtime is preserved (shutil.copystat) - compare a restarted process's")
    say("`ps -o lstart=` against the moment of this apply, not the file's mtime.")
    say("NOTE: restart is `pm2 restart esl-manager`, by whoever applies this, never by this script.")
    return 0


def accept_md5_values():
    vals = []
    argv = sys.argv
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            vals.append(argv[i + 1].strip().lower())
    return vals


def do_rollback(root, apply_it):
    import glob
    path = os.path.join(root, EDITED_FILE)
    backups = sorted(glob.glob(path + ".bak-%s-*" % MARKER))
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist")
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER not in text:
        if md5(path) == EXPECTED_PRE:
            say("OK", "already rolled back:", EDITED_FILE, "is", EXPECTED_PRE)
            return 0
        say("REFUSED", EDITED_FILE, "carries no", MARKER, "and is md5", md5(path), "- not ours to roll back")
        return 3
    if not backups:
        say("REFUSED", "no backup", path + ".bak-%s-*" % MARKER)
        return 3
    backup = backups[-1]
    trial = open(backup, encoding="utf8").read().replace(OLD, NEW, 1)
    expected_post = hashlib.md5(trial.encode("utf8")).hexdigest()
    now = md5(path)
    if now != expected_post and now not in accept_md5_values():
        say("REFUSED", EDITED_FILE, "is md5", now, "but this patch would have left", expected_post,
            "- edited by someone else since; pass --accept-md5", now, "to override")
        return 3
    if not apply_it:
        say("WOULD RESTORE", backup, "->", EDITED_FILE, "(md5 %s)" % md5(backup))
        say("REPORT ONLY. Re-run with --apply to restore.")
        return 0
    shutil.copy2(backup, path)
    say("ROLLED BACK", EDITED_FILE, "-> md5", md5(path))
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--") and a not in accept_md5_values()]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_wrapup_identity_fix.py <esl-manager/lib> [--apply] [--rollback] [--accept-md5 <md5>]...")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root, accept_md5_values())
    return do_check(root, accept_md5_values())


if __name__ == "__main__":
    sys.exit(main())
