#!/usr/bin/env python3
"""The C4 and C13 patchers must read the SAME target whichever order the
arguments come in.

Both took the target as `argv[0]` after stripping every `--flag` and nothing
else, so `--accept-md5 <hex> <file>` made the HEX the target and the run died
with "not found: <hex>" -- a message that points at the wrong thing entirely.
It cost a run on 21 Sep 2026 and is recorded in
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md` as a CLI trap.

This drives the REAL patchers against a copy of today's live dialplan, both
orders, and requires the same md5 out of each. Its control is the third case:
a genuinely missing target must still abort, or "it found a file" would prove
nothing.
"""
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
LIVE = os.path.join(
    ROOT, "backend-patches/live-bytes-181/20260921T1806Z/opt/fs-xml-api-1.2.5/dialplan_service.py"
)
C4 = os.path.join(HERE, "c4-office-hours-resolved/patch_office_hours_resolved.py")
C13 = os.path.join(HERE, "c13-open-closed-routing/patch_routing_options.py")

passed = 0
failed = 0


def ok(name, cond):
    global passed, failed
    if cond:
        passed += 1
    else:
        failed += 1
        print("FAIL " + name, file=sys.stderr)


def md5(path):
    with open(path, "rb") as fh:
        return hashlib.md5(fh.read()).hexdigest()


def run_c4(order, workdir):
    target = os.path.join(workdir, "dialplan_service.py")
    shutil.copyfile(LIVE, target)
    before = md5(target)
    if order == "path-first":
        args = [target, "--apply", "--accept-md5", before]
    else:
        args = ["--accept-md5", before, "--apply", target]
    proc = subprocess.run([sys.executable, C4] + args, capture_output=True, text=True)
    return proc, target


results = {}
for order in ("path-first", "flags-first"):
    work = tempfile.mkdtemp(prefix="c4-argv-")
    try:
        proc, target = run_c4(order, work)
        ok("c4 %s exits 0 (stderr: %s)" % (order, proc.stderr.strip()[:120]), proc.returncode == 0)
        results[order] = md5(target)
    finally:
        shutil.rmtree(work, ignore_errors=True)

ok("c4 produces the same file whichever order the arguments come in",
   results.get("path-first") and results["path-first"] == results.get("flags-first"))

# C13 stacks on C4, so it gets a C4-patched file first.
c13_results = {}
for order in ("path-first", "flags-first"):
    work = tempfile.mkdtemp(prefix="c13-argv-")
    try:
        target = os.path.join(work, "dialplan_service.py")
        shutil.copyfile(LIVE, target)
        base = md5(target)
        subprocess.run([sys.executable, C4, target, "--apply", "--accept-md5", base],
                       capture_output=True, text=True)
        mid = md5(target)
        args = ([target, "--apply", "--accept-md5", mid] if order == "path-first"
                else ["--accept-md5", mid, "--apply", target])
        proc = subprocess.run([sys.executable, C13] + args, capture_output=True, text=True)
        ok("c13 %s exits 0 (stderr: %s)" % (order, proc.stderr.strip()[:120]), proc.returncode == 0)
        c13_results[order] = md5(target)
    finally:
        shutil.rmtree(work, ignore_errors=True)

ok("c13 produces the same file whichever order the arguments come in",
   c13_results.get("path-first") and c13_results["path-first"] == c13_results.get("flags-first"))

# THE CONTROL. A target that really is missing must still abort, or the two
# passes above would prove only that the script never looks at its argument.
for name, script in (("c4", C4), ("c13", C13)):
    proc = subprocess.run(
        [sys.executable, script, "--accept-md5", "0" * 32, "/nonexistent/dialplan_service.py"],
        capture_output=True, text=True)
    ok("the control: %s still aborts on a target that does not exist" % name, proc.returncode != 0)
    ok("the control: %s names the FILE, not the hash, in its abort" % name,
       "nonexistent" in (proc.stdout + proc.stderr))

print("switch target-argument-order: %d passed, %d failed" % (passed, failed))
sys.exit(1 if failed else 0)
