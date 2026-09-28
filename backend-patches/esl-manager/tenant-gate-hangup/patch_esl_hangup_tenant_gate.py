#!/usr/bin/env python3
"""Step B re-cut for host 104.131.68.96 (CA-Q30) — an "own-call" tenant gate on
esl-manager's NATS-driven call-control dispatch. TESTED (syntax + standalone
logic), NOT behaviourally harnessed against the live bundle, NOT APPLIED,
NOT AUTHORIZED TO APPLY. The owner decides.

WHY THIS EXISTS
esl-manager (/opt/esl-manager/lib/index.js) is running again on this host
(pm2 online since the 25 Sep boot; 3,120 hangup-type log lines today) and is
the sole subscriber of NATS subject `callfsevents`, which socket-api publishes
every in-call verb to (call-hangup, call-transfer, park-call, add-call-conf,
remove-call-conf, call-seperate, merge-call). The dispatch switch hands the
raw payload straight to `CallController.<verb>Uuid/...(payload)`, which issues
`uuid_kill` / `uuid_transfer` / etc. against FreeSWITCH via esl-manager's own
ESL connection. No tenant check exists anywhere on this path (all six of Step
B's original markers - MCM_HANGUP_TENANT_ESL_V2, MCM_CALLCTL_TENANT_ESL_V1,
MCM_TRANSCRIPT_TENANT_ESL_V1, the string tenant_proof - are 0 on this file;
confirmed with a firing control).

THE ASYMMETRY THAT SHAPES THIS PATCH
socket-api's generic dispatcher (dist/src/index.js, all seven event types
share one handler) only stamps the caller's VERIFIED identity
(`requested_by`, `domain`, from `socket.user`, never the browser) onto TWO of
the seven: `call-transfer` (the MCM_TAKE_CALL block) and `call-hangup` when
`data.rescue` is set (MCM_RESCUE_PIN). The other five - plain call-hangup,
park-call, add/remove-call-conf, call-seperate, merge-call - carry no caller
identity at all today. So a gate built ONLY inside esl-manager can check the
two that carry identity and can only LOG the other five as ungated - it
cannot invent an identity socket-api never sent. Full coverage needs a
second, separate patch to socket-api's dispatcher; that is out of THIS
patch's scope and is named as an open question below, not built here.

THE RULE, AND WHY IT NEEDS NO DATABASE
`own-call`: the verified caller's own uuid (`requested_by`) equals the
TARGET channel's `user_uuid` (the dialplan stamps this on every user-created
leg - build_user_dialplan / build_inbound_dialplan, confirmed present on this
router file, `dialplan_service.py` 248c9bf2). Read via
`ESLController.api("uuid_getvar", "<uuid> user_uuid")` - the SAME promise-
based, self-swallowing-on-failure primitive already used dozens of times
elsewhere in this exact bundle (queue-stats, agent state, etc.), never the
fire-and-forget `.event()` used for the actual write commands. No MySQL: this
esl-manager build imports no database client at all (its own webpack module
map has none), so a `company`-tier rule (colleague's call, not just your own)
would need either a new dependency or an HTTP hop to another service -
flagged as the extension, not built here, to avoid adding an unverified
runtime dependency to a service carrying live traffic.

WHAT IT ADDS (two edits, marker MCM_HANGUP_TENANT_ESL_V2)
  1. A free function `MCM_TENANT_GATE_V1(payload, eslMod)`, inserted once at
     the top level of the bundle (outside every webpack module, so it cannot
     collide with any module's own local variable names - "e", "n", "t" are
     reused as parameter names inside almost every numbered module here by
     webpack's own design, so nothing but a globally-unique free-function name
     is safe).
  2. One call site: `await MCM_TENANT_GATE_V1(n,s);` inserted immediately
     after `let n=_.decode(e.data);` in NatsController.init()'s callfsevents
     loop, before the dispatch switch. `s` is module 752's own import alias
     for the ESLController module (`s=t(535)`, confirmed from the module's
     own header - `s.ESLController.init()` is called two lines above); it is
     passed explicitly rather than assumed in scope, so the gate function
     itself makes no assumption about which alias name the caller uses.
  In REPORT mode (`ESL_TENANT_GATE` unset or anything other than "enforce"),
  the gate ALWAYS returns true - the switch always runs, exactly as today -
  and logs one JSON line to stderr naming the decision it would have made.
  In enforce mode it returns false on a refusal and the loop `continue`s,
  skipping the switch for that message entirely - never authorized here.

WHAT IS PROVEN, AND WHAT IS NOT
Proven: both anchors occur exactly once in the live file; the patched file
parses (`node --check`); apply/re-apply/rollback are idempotent and byte-
exact on a scratch copy; the gate's DECISION LOGIC is unit-tested standalone
(tests/gate-logic.test.js) against the same algorithm this patch inserts.
NOT proven: a full behavioural harness driving the actual patched bundle,
the way CA-B9's did. This bundle executes real side effects at require() time
(binds port 5555, connects to NATS and ESL) - safely stubbing all of modesl,
nats, express and ws to drive it end-to-end is real additional engineering
that has not been done in this pass. Said plainly rather than claimed.
"""
import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_HANGUP_TENANT_ESL_V2"
EDITED_FILE = "index.js"
# md5 of /opt/esl-manager/lib/index.js on 104.131.68.96, 28 Sep 2026 (read-only ssh).
EXPECTED_PRE = "49c0973c022b2ca357425d124f185bca"

ANCHOR1_OLD = 'require("path")}},n={},t=function t(a){'
ANCHOR1_NEW = (
    'require("path")}};async function MCM_TENANT_GATE_V1(payload,eslMod){'
    '/*' + MARKER + '*/'
    'const mode=(process.env.ESL_TENANT_GATE||"").trim().toLowerCase()==="enforce"?"enforce":"report";'
    'const callerUuid=String((payload&&payload.requested_by)||"").trim();'
    'const targetUuid=String((payload&&(payload.uuid||payload.call_uuid||payload.callUuid||payload.uniqueId))||"").trim();'
    'let decision="refuse",rule="no-caller-identity",owner="";'
    'if(callerUuid&&targetUuid){'
    'try{'
    'owner=String((eslMod&&eslMod.ESLController&&await eslMod.ESLController.api("uuid_getvar",`${targetUuid} user_uuid`))||"").trim();'
    'if(!owner||owner==="_undef_"){decision="refuse";rule="channel-owner-unknown";}'
    'else if(owner===callerUuid){decision="allow";rule="own-call";}'
    'else{decision="refuse";rule="cross-user";}'
    '}catch(err){decision="refuse";rule="esl-lookup-failed";}'
    '}else if(!callerUuid){rule="no-caller-identity";}'
    'else{rule="no-target-uuid";}'
    'const logged=(mode==="report"&&decision!=="allow")?"would-"+decision:decision;'
    'try{console.error(JSON.stringify({kind:"esl-tenant-gate",mode,decision:logged,rule,action:payload&&payload.type,target_uuid:targetUuid,caller_uuid:callerUuid,channel_user:owner}));}catch(e){}'
    'return mode!=="enforce"||decision!=="refuse";'
    '}'
    'var n={},t=function t(a){'
)

ANCHOR2_OLD = 'let n=_.decode(e.data);switch(console.log("NatsController callfsevents:",n.type)'
ANCHOR2_NEW = 'let n=_.decode(e.data);if(!await MCM_TENANT_GATE_V1(n,s))continue;switch(console.log("NatsController callfsevents:",n.type)'

EDITS = [(ANCHOR1_OLD, ANCHOR1_NEW), (ANCHOR2_OLD, ANCHOR2_NEW)]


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


def do_check(root):
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        say("OK", "ALREADY APPLIED:", EDITED_FILE, "carries", MARKER)
        return 0
    now = md5(path)
    if now != EXPECTED_PRE:
        say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE, "- not the file this patch was written for")
        return 3
    for old, _ in EDITS:
        if text.count(old) != 1:
            say("REFUSED", "anchor not found exactly once (found %d):" % text.count(old), old[:60])
            return 3
    say("WOULD EDIT", EDITED_FILE, "md5", now, "(%d edits)" % len(EDITS))
    say("CHECK ONLY: nothing written.")
    return 0


def do_apply(root):
    rc = do_check(root)
    if rc != 0:
        return rc
    path = os.path.join(root, EDITED_FILE)
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-%s-%s" % (MARKER, stamp)
    shutil.copy2(path, backup)
    out = text
    for old, new in EDITS:
        out = out.replace(old, new, 1)
    tmp = os.path.join(os.path.dirname(path), ".tmp-" + MARKER + "-" + EDITED_FILE)
    open(tmp, "w", encoding="utf8").write(out)
    ok, why = node_check(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not parse:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, EXPECTED_PRE, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: mtime is preserved (shutil.copystat) - do not use it to prove the process")
    say("loaded the new code; compare `ps -o lstart=` for the pm2-restarted process")
    say("against the moment of this apply instead.")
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
    trial = open(backup, encoding="utf8").read()
    for old, new in EDITS:
        trial = trial.replace(old, new, 1)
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
        raise SystemExit("usage: patch_esl_hangup_tenant_gate.py <dir holding index.js> [--apply] [--rollback] [--accept-md5 <md5>]...")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root)
    return do_check(root)


if __name__ == "__main__":
    sys.exit(main())
