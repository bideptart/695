#!/usr/bin/env python3
"""DEPARTMENT queue-failover-exit endpoint (CA-Q39 fault 2, half 1 of 2) -
dialplan_service.py, host 104.131.68.96. TESTED. NOT APPLIED. NOT AUTHORIZED.
Branch only. See queue-failover-department-exit/patch_department_exit_lua.py
for half 2 (the Lua caller); this half needs an fs-xml-api RESTART to load a
new Python route, that one does not.

THE DEFECT (CA-Q39 fault 2): take_queue_exit() in callcenter-queue.lua only
has branches for VOICEMAIL/EXTENSION/IVR; DEPARTMENT (a first-class route
type everywhere else in this dialplan) falls through to a warn-and-hangup.
18 of CA-Q39's 71 confirmed failures took this branch, including all 6 on the
day it was found.

WHY THIS IS A NEW ENDPOINT, NOT REIMPLEMENTED RING-GROUP LOGIC IN LUA: the
correct behaviour already exists, in department_bridge_target()/
department_record() - ring-strategy handling (ring_all/round_robin/random/
linear/longest_idle), member resolution, round-robin rotation state. Copying
that into Lua would be larger than this whole patch set and would drift from
the source of truth the first time either changes; teaching Lua to read
company_uuid, call the same MySQL, and replicate the strategy logic is a
second implementation of the same rule, which is exactly the trap this
session's own conventions exist to avoid. Reusing the existing function
through one small, read-only endpoint is the smaller, more correct change.

WHAT IT ADDS: one new GET route, `/internal/department-bridge-target?
department=<uuid>&domain=<domain>`, in DialplanHandler.do_GET (currently only
/liveness and /health). Composed ENTIRELY from three functions this file
already has and already trusts elsewhere, unmodified: domain_to_dbname(),
company_uuid_for_db() (an existing, already-cached helper - confirmed via
grep, not assumed, already used for exactly this "db_name -> company uuid"
lookup at line ~4619), department_record(), department_bridge_target(). No
new query, no new business logic - composition only.

SECURITY REVIEW: does this expose anything new? No, established not assumed.
fs-xml-api's own listener binds 127.0.0.1 only by default
(HTTP_LISTEN_ADDR env var, unset on the live host - confirmed by reading
/proc/<pid>/environ and `ss -tlnp` directly: LISTEN 127.0.0.1:9000, not
0.0.0.0) - this route inherits that same binding, not reachable off-host.
No auth token is added, matching this platform's own established convention
for this class of internal call (queue_agent_service.py's `_authorised()`
is a no-op whenever AUTH_TOKENS is unset, which it is; the Lua's own calls to
:9006 already carry no Authorization header and this is how the platform
already trusts localhost-to-localhost calls). The two inputs (`department`,
`domain`) are looked up read-only against the SAME tables a real inbound
DEPARTMENT call already reads for any caller who dials that group's own
number - this endpoint cannot make a caller reach a department they could
not otherwise dial into it already reachable for.

WHAT THIS DOES NOT REPLICATE, A NAMED SCOPING DECISION NOT A HIDDEN GAP: the
real inbound path's "call waiting" busy-member exclusion
(on_call_extensions(), used when a group has call_waiting=False) is not
applied here - every member is offered on every failover bridge regardless
of whether they are already on a call. This does not make anything WORSE
than today's guaranteed hangup on this exit type, and FreeSWITCH's own
multi-leg bridge already skips/ignores a leg that comes back busy when
several are dialled together (ring_all's normal behaviour) - but it is a
real fidelity gap against the ordinary inbound path, named here rather than
silently accepted, and cheap to close in a follow-up once this lands.

RESTART: YES for this half only. A new Python HTTP route needs the process
restarted to serve it - this is NOT the same property as the Lua patches in
this same failover set (mod_lua re-reads scripts per call; CPython does not
re-read routing tables per request). The Lua half (patch_department_exit_lua.py)
needs no restart of its own; applying it without this half applied and
fs-xml-api restarted first will silently do nothing (the endpoint 404s, the
Lua's own fallback to "not handled" fires, exactly the current behaviour) -
this half must land and the service must restart BEFORE the Lua half has any
effect, though the Lua half is safe to apply first if convenient for staging.
"""
import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_QUEUE_DEPARTMENT_EXIT_ENDPOINT_V1"
EDITED_FILE = "dialplan_service.py"
# md5 of /opt/fs-xml-api-1.2.5/dialplan_service.py on 104.131.68.96, 29 Sep 2026.
EXPECTED_PRE = "e8b2a3af332b3263637ba8956a6ba4ad"

OLD = (
    '    def do_GET(self):\n'
    '        if "/liveness" in self.path or "/health" in self.path:\n'
    '            self.send_response(200)\n'
    '            self.send_header("Content-Type", "text/plain")\n'
    '            self.end_headers()\n'
    '            self.wfile.write(b"OK")\n'
    '            return\n'
    '        self.send_response(404)\n'
    '        self.end_headers()\n'
)
NEW = (
    '    def do_GET(self):\n'
    '        if "/liveness" in self.path or "/health" in self.path:\n'
    '            self.send_response(200)\n'
    '            self.send_header("Content-Type", "text/plain")\n'
    '            self.end_headers()\n'
    '            self.wfile.write(b"OK")\n'
    '            return\n'
    '        # ' + MARKER + ': read-only, localhost-only (this listener'
    ' binds\n'
    '        # 127.0.0.1 by default, confirmed live). Composed entirely from'
    ' the\n'
    '        # existing department_record()/department_bridge_target()'
    ' functions -\n'
    '        # no new business logic. See CA-Q39 fault 2, the callcenter-queue.lua\n'
    '        # DEPARTMENT exit this backs.\n'
    '        if self.path.startswith("/internal/department-bridge-target"):\n'
    '            _p, _, _qs = self.path.partition("?")\n'
    '            _q = parse_qs(_qs)\n'
    '            _department = (_q.get("department") or [""])[0].strip()\n'
    '            _domain = (_q.get("domain") or [""])[0].strip()\n'
    '            _db_name = domain_to_dbname(_domain) if _domain else ""\n'
    '            _company_uuid = company_uuid_for_db(_db_name) if _db_name'
    ' else None\n'
    '            _group = (department_record(_db_name, _department)\n'
    '                      if _db_name and _department else None)\n'
    '            _target = ""\n'
    '            if _group and _group.get("extensions"):\n'
    '                _target = department_bridge_target(\n'
    '                    _group["extensions"], _domain,'
    ' _group.get("strategy") or "ring_all",\n'
    '                    _company_uuid, group_key=_department)\n'
    '            _body = json.dumps({"ok": bool(_target), "bridge_target":'
    ' _target}).encode("utf-8")\n'
    '            self.send_response(200)\n'
    '            self.send_header("Content-Type", "application/json")\n'
    '            self.send_header("Content-Length", str(len(_body)))\n'
    '            self.end_headers()\n'
    '            self.wfile.write(_body)\n'
    '            return\n'
    '        self.send_response(404)\n'
    '        self.end_headers()\n'
)


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def py_check(path):
    try:
        done = subprocess.run([sys.executable, "-m", "py_compile", path],
                               capture_output=True, text=True, timeout=30)
    except FileNotFoundError:
        return False, "python3 is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "compiles"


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
        say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE, "- not the file this patch was written for")
        return 3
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
    ok, why = py_check(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not compile:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, pre, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: this is Python, not Lua - fs-xml-api must be RESTARTED (pm2 restart")
    say("fs-xml-api) to serve the new route. Never restarted by this script.")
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
    say("NOTE: fs-xml-api must be RESTARTED for the route to actually stop serving.")
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--") and a not in accept_md5_values()]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_department_bridge_endpoint.py <dir holding dialplan_service.py> [--apply] [--rollback] [--accept-md5 <md5>]...")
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
