#!/usr/bin/env python3
"""Voicemail-failover path fix (CA-Q39 fault 1) - callcenter-queue.lua, host
104.131.68.96. TESTED. NOT APPLIED. NOT AUTHORIZED. Branch only.

THE DEFECT: take_queue_exit()'s VOICEMAIL branch calls
`session:execute("lua", "save-voicemail.lua")` with a bare filename.
FreeSWITCH's `lua` APPLICATION (session:execute("lua", ...), a whole separate
sub-interpreter launch, NOT the same resolution as Lua's own require()/
LUA_PATH) resolves a bare filename against its own compiled-in default,
/usr/share/freeswitch/scripts/ on this host's mcm-freeswitch image - empty
inside the container. Live, dated error:
`[ERR] mod_lua.cpp:202 cannot open /usr/share/freeswitch/scripts/save-voicemail.lua: No such file or directory`
then immediate hangup. 53 of CA-Q39's 71 failed failovers took this branch.

THE FIX MIRRORS THREE EXISTING, ALREADY-CORRECT SIBLINGS, NOT INVENTED: every
other invocation of this exact script, all from dialplan_service.py
(lines 3042, 4257, 5762), uses `FS_SCRIPTS + "save-voicemail.lua"` where
`FS_SCRIPTS = "/etc/freeswitch/scripts/"` - the platform's own established
full-path convention for this application. This is the ONE outlier: the same
script, called from inside callcenter-queue.lua's own Lua rather than from
Python-generated dialplan XML, using a bare name instead. This patch makes it
match its three siblings exactly - a full path, nothing else.

SECURITY REVIEW (asked for explicitly, established not assumed): the fix
changes WHERE the switch looks for the script, not what the script does once
found. Read save-voicemail.lua and voicemail_save() (functions.lua:312) in
full. Two identifiers reach a shell command and a file path:
  - `accountcode` = session:getVariable("accountcode"), which the dialplan
    sets from the company's own database UUID (company_uuid) - never
    caller-supplied, never portal-editable, never derived from a queue name.
  - `uniqueid` = session:getVariable("uuid"), FreeSWITCH's own channel UUID -
    internally generated per call, never caller- or tenant-controlled.
`voicemail_dir = base_dir.."storage/voicemail/default/"..accountcode` and the
message file `voicemail_dir.."/msg_"..uniqueid..".wav"` are built from these
two values only; `os.execute("mkdir -p "..voicemail_dir)` shells out, but
since both inputs are fixed-format, platform-generated UUIDs never reachable
from tenant data or caller input, no path-traversal or command-injection
vector exists through this call, with or without this patch. One fact worth
carrying forward, not a risk finding: save-voicemail.lua is called correctly
from three OTHER dialplan actions already (direct-to-voicemail, not queue
failover) - voicemail_save() itself is live, exercised code; only the
QUEUE-FAILOVER caller was broken. The behavioural harness below (not this
patcher) is what actually exercises the resurrected call path for the first
time end to end.

RESTART: none. Confirmed, not assumed - /etc/freeswitch/autoload_configs/
lua.conf.xml has no cache-scripts param (off by default in mod_lua), so this
file is re-read from disk on every dialplan invocation.
"""
import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_QUEUE_FAILOVER_VM_PATH_V1"
EDITED_FILE = "callcenter-queue.lua"
# md5 of /etc/freeswitch/scripts/callcenter-queue.lua on 104.131.68.96, 29 Sep 2026.
EXPECTED_PRE = "22cbfa51c5b2fca6c4a9f906a05c0587"

OLD = '    session:execute("lua", "save-voicemail.lua")\n'
NEW = (
    '    -- ' + MARKER + ': bare filename resolved against mod_lua\'s compiled-in\n'
    '    -- default (/usr/share/freeswitch/scripts/, empty in this container), not\n'
    '    -- against FS_SCRIPTS. Every other caller of this same script (dialplan_service.py\n'
    '    -- :3042/:4257/:5762) already uses the full path; this makes the fourth match.\n'
    '    session:execute("lua", "/etc/freeswitch/scripts/save-voicemail.lua")\n'
)


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def lua_check(path):
    try:
        done = subprocess.run(["luac", "-p", path], capture_output=True, text=True, timeout=30)
    except FileNotFoundError:
        return False, "luac is not on PATH"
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
        say("If this is a KNOWN sibling patch already applied and you want to",
            "chain onto it deliberately, re-run with --accept-md5", now,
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
    tmp = os.path.join(os.path.dirname(path), ".tmp-" + MARKER + "-" + EDITED_FILE)
    open(tmp, "w", encoding="utf8").write(out)
    ok, why = lua_check(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not parse:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, pre, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: mod_lua re-reads this file from disk on every dialplan invocation")
    say("(no cache-scripts in lua.conf.xml) - NO FreeSWITCH restart needed or performed.")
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
        raise SystemExit("usage: patch_voicemail_failover_path.py <dir holding callcenter-queue.lua> [--apply] [--rollback] [--accept-md5 <md5>]...")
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
