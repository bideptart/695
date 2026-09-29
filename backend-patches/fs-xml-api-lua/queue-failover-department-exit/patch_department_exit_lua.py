#!/usr/bin/env python3
"""DEPARTMENT queue-failover-exit fix (CA-Q39 fault 2, half 2 of 2) -
callcenter-queue.lua, host 104.131.68.96. TESTED. NOT APPLIED. NOT
AUTHORIZED. Branch only. Needs
patch_department_bridge_endpoint.py (half 1) applied AND fs-xml-api
RESTARTED first - applying this half alone is safe (the endpoint 404s, this
branch falls through to today's existing "not handled" warning, never worse
than now) but has no effect until the other half is live.

THE FIX calls the new /internal/department-bridge-target endpoint (half 1)
the same way this file's own get_available_agents() already calls :9006 -
curl(), urlencode() on every interpolated value (this file's own established
convention, mirrored here rather than a new one invented), lunajson.decode
on the response - and bridges to the returned string exactly like the
EXTENSION branch three lines above bridges to a single user/ dial string,
just with the multi-member string department_bridge_target() already built
server-side. Any failure at any step (empty response, unparsable JSON, no
bridge_target) falls through to the SAME "not handled" warning this file
already has for every unrecognised exit type - never worse than today.

SECURITY NOTE, volunteered rather than found by someone else later: this
file's own curl() helper (functions.lua) attaches a static Bearer token to
every request it makes, including this new one - a pre-existing secret
already embedded in functions.lua, not introduced by this patch. The new
endpoint does NOT check it (see the Python half's own review): fs-xml-api's
do_GET/do_POST has no authorization check on ANY route today, relying
entirely on its 127.0.0.1-only binding - adding a check here would mean
either hardcoding that same plaintext secret into a second file (propagating
an existing exposure, not fixing it) or inventing a new auth scheme scoped
to one route, neither of which this patch set should do. Both interpolated
values (department uuid, domain) are urlencode()'d before reaching curl()'s
own single-quote shell wrapping - matching this file's established
convention for every other curl() call, and closing what would otherwise be
a real (if low-probability, since both values are switch-controlled, not
caller-supplied) shell-quoting risk.

RESTART: none for THIS half - mod_lua re-reads this file from disk per call,
confirmed via lua.conf.xml. The Python half needs fs-xml-api restarted; this
half does not, and is safe to apply before or after that restart.
"""
import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_QUEUE_DEPARTMENT_EXIT_LUA_V1"
EDITED_FILE = "callcenter-queue.lua"
EXPECTED_PRE = "22cbfa51c5b2fca6c4a9f906a05c0587"

OLD = (
    '  if kind == "IVR" then\n'
    '    session:execute("answer", "")\n'
    '    queue_exit_taken = true\n'
    '    session:execute("ivr", value)\n'
    '    return true\n'
    '  end\n'
)
NEW = (
    OLD +
    '\n'
    '  -- ' + MARKER + ': mirrors the EXTENSION branch above (bridge to a\n'
    '  -- dial string), the string just comes from the existing, unmodified\n'
    '  -- department_bridge_target()/department_record() via a new small\n'
    '  -- read-only endpoint rather than reimplemented ring-strategy logic\n'
    '  -- here. Any failure falls through to the unhandled-type warning below -\n'
    '  -- never worse than today\'s guaranteed hangup on this exit type.\n'
    '  if kind == "DEPARTMENT" then\n'
    '    local url = "http://localhost:9000/internal/department-bridge-target?department="\n'
    '      .. urlencode(value) .. "&domain=" .. urlencode(domain)\n'
    '    local response = curl(url)\n'
    '    if response and string.len(response) > 0 then\n'
    '      local ok, data = pcall(lunajson.decode, response)\n'
    '      if ok and type(data) == "table" and data.bridge_target and data.bridge_target ~= "" then\n'
    '        session:setVariable("continue_on_fail", "true")\n'
    '        session:setVariable("hangup_after_bridge", "true")\n'
    '        queue_exit_taken = true\n'
    '        session:execute("bridge", data.bridge_target)\n'
    '        return true\n'
    '      end\n'
    '      freeswitch.consoleLog("warn",\n'
    '        "Queue DEPARTMENT exit " .. value .. ": no bridge target (group empty, not found, or endpoint down)\\n")\n'
    '    else\n'
    '      freeswitch.consoleLog("warn",\n'
    '        "Queue DEPARTMENT exit " .. value .. ": empty response from department-bridge-target\\n")\n'
    '    end\n'
    '  end\n'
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
    say("NOTE: has no effect until half 1 (patch_department_bridge_endpoint.py) is")
    say("applied AND fs-xml-api is restarted - safe to apply either order.")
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
        raise SystemExit("usage: patch_department_exit_lua.py <dir holding callcenter-queue.lua> [--apply] [--rollback] [--accept-md5 <md5>]...")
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
