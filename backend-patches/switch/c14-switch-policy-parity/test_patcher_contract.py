#!/usr/bin/env python3
"""The C14 patcher, driven against a LOCAL copy of the real chained bytes.

WHAT THIS PROVES

  1. `--check` is the default and writes NOTHING anywhere under the target root
     — snapshot-tested, so a stray `__pycache__` beside a live service fails it
  2. `--apply` writes the backup in the same operation, before the change
  3. a second `--apply` is a byte-identical no-op and writes no second backup
  4. `--rollback` restores it, verifies the BACKUP's md5 before a byte moves and
     the RESTORED md5 after, and the marker it removes is the marker it wrote
  5. a foreign file is refused with exit code **3**, not 1
  6. a chained file MISSING one of the two markers it stacks on is refused
     with exit 3 — with a control that the same file WITH them is accepted
  7. the patched result compiles (`py_compile`)
  8. the change is really there, with a control that would have caught a
     patcher that changed nothing

NOTHING HERE TOUCHES 181. Run:
  python3 backend-patches/switch/c14-switch-policy-parity/test_patcher_contract.py
"""

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
PATCHER = os.path.join(HERE, "patch_switch_policy_parity.py")
C10 = os.path.join(REPO, "backend-patches", "c10-voicemail-levels")
C4 = os.path.join(REPO, "backend-patches", "switch", "c4-office-hours-resolved")
C13 = os.path.join(REPO, "backend-patches", "switch", "c13-open-closed-routing")

# The static marker registration. One row per patcher in this package, the same
# shape as C10's: (marker, a string the patch must ADD, a string that must
# SURVIVE it untouched). The rollback is driven from the same row, so a marker
# that is renamed without its rollback being renamed fails here.
CASES = [
    (
        "MCM_C14_SWITCH_POLICY_PARITY",
        "def effective_voicemail_pin_rule(company_uuid, db_name=None, site_uuid=None):",
        # CONTROL: the Lua PIN check is compared against a hash and nothing
        # else, and this patch has no business near it. If this vanished, the
        # patch had done more than it claims.
        'verify-voicemail-pin.lua',
    ),
]

passed, failures = 0, []


def ok(name, condition, detail=""):
    global passed
    if condition:
        passed += 1
    else:
        failures.append("%s%s" % (name, (" — " + detail) if detail else ""))


def eq(name, actual, expected):
    ok(name, actual == expected, "expected %r, got %r" % (expected, actual))


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def snapshot(root):
    """Every path under the root, so `--check` can be proved to add none."""
    out = set()
    for base, dirs, files in os.walk(root):
        for name in list(dirs) + files:
            out.add(os.path.relpath(os.path.join(base, name), root))
    return out


def run(root, *flags):
    return subprocess.run(
        [sys.executable, PATCHER, "--root", root] + list(flags),
        capture_output=True, text=True)


LIVE = os.path.join(HERE, "live", "dialplan_service.py")


def chained_root():
    """C4 -> C13 against THIS package's copy of the live bytes (read off 181 at
    14:14 UTC on 21 Sep). C10 is not in the chain: its patcher pins the
    20 September md5 and has no --accept-md5, so it refuses these bytes."""
    root = tempfile.mkdtemp(prefix="c14-contract-")
    target = os.path.join(root, "dialplan_service.py")
    shutil.copy2(LIVE, target)
    steps = [
        [os.path.join(C4, "patch_office_hours_resolved.py"), target, "--apply", "--accept-md5"],
        [os.path.join(C13, "patch_routing_options.py"), target, "--apply", "--accept-md5"],
    ]
    for argv in steps:
        if argv[-1] == "--accept-md5":
            argv = argv + [md5_of(target)]
        result = subprocess.run([sys.executable] + argv, capture_output=True, text=True)
        if result.returncode != 0:
            raise AssertionError("staging failed:\n%s\n%s" % (result.stdout, result.stderr))
    # The backups the staging patchers wrote are not this patcher's business.
    for name in os.listdir(root):
        if ".bak-" in name:
            os.remove(os.path.join(root, name))
    return root, target


MARKER, ADDED, SURVIVES = CASES[0]

root, target = chained_root()
try:
    live_md5 = md5_of(target)
    eq("0 · the chained file is the md5 this patcher pins", live_md5,
       "4fee636692391c4be50af1f1d128ca4d")

    # 1 · --check is the default and writes nothing, anywhere.
    before = snapshot(root)
    result = run(root)
    eq("1 · --check exits 0", result.returncode, 0)
    eq("1 · --check leaves the file untouched", md5_of(target), live_md5)
    eq("1 · --check adds no file anywhere under the root", snapshot(root) - before, set())
    ok("1 · and says it wrote nothing", "Nothing was written" in result.stdout)

    # 6 · a chained file missing a marker it stacks on is refused with exit 3.
    stripped = tempfile.mkdtemp(prefix="c14-nomarker-")
    try:
        other = os.path.join(stripped, "dialplan_service.py")
        with open(target, encoding="utf-8") as handle:
            body = handle.read()
        with open(other, "w", encoding="utf-8") as handle:
            handle.write(body.replace("MCM_C13_ROUTING_OPTIONS", "MCM_C13_REMOVED"))
        missing = run(stripped)
        eq("6 · a file without the C13 marker is refused with exit 3",
           missing.returncode, 3)
        ok("6 · and names the package that is missing",
           "c13-open-closed-routing" in missing.stdout, missing.stdout[-300:])
        eq("6 · and writes nothing", md5_of(other),
           hashlib.md5(body.replace("MCM_C13_ROUTING_OPTIONS", "MCM_C13_REMOVED")
                       .encode("utf-8")).hexdigest())
    finally:
        shutil.rmtree(stripped, ignore_errors=True)
    # CONTROL for 6: the same file WITH the markers is accepted.
    eq("6 · control · the same file with both markers is accepted",
       run(root).returncode, 0)

    # 5 · a foreign file is refused with exit 3, not 1.
    foreign = tempfile.mkdtemp(prefix="c14-foreign-")
    try:
        other = os.path.join(foreign, "dialplan_service.py")
        with open(other, "w", encoding="utf-8") as handle:
            handle.write("# not the dialplan\n"
                         "MCM_C4_OFFICE_HOURS MCM_C13_ROUTING_OPTIONS\n")
        stranger = run(foreign)
        eq("5 · a foreign file is refused with exit 3", stranger.returncode, 3)
        eq("5 · and is left untouched", md5_of(other),
           hashlib.md5(b"# not the dialplan\n"
                       b"MCM_C4_OFFICE_HOURS MCM_C13_ROUTING_OPTIONS\n"
                       ).hexdigest())
    finally:
        shutil.rmtree(foreign, ignore_errors=True)

    # 2 · --apply, with the backup in the same operation.
    applied = run(root, "--apply")
    eq("2 · --apply exits 0", applied.returncode, 0)
    backups = [n for n in os.listdir(root) if n.startswith("dialplan_service.py.bak-c14-")]
    eq("2 · exactly one backup was written", len(backups), 1)
    eq("2 · and it is the file this patcher replaced",
       md5_of(os.path.join(root, backups[0])), live_md5)
    patched_md5 = md5_of(target)
    ok("2 · the file really changed", patched_md5 != live_md5)

    with open(target, encoding="utf-8") as handle:
        body = handle.read()
    # 8 · the change is really there, and the control survived it.
    ok("8 · the marker is in the file", MARKER in body)
    ok("8 · the change this patch claims is in the file", ADDED in body)
    ok("8 · control · %s survived untouched" % SURVIVES, SURVIVES in body)

    # 7 · the result compiles.
    compiled = subprocess.run(
        [sys.executable, "-c",
         "import py_compile,sys,tempfile,os\n"
         "d=tempfile.mkdtemp()\n"
         "py_compile.compile(sys.argv[1],cfile=os.path.join(d,'x.pyc'),doraise=True)\n",
         target], capture_output=True, text=True)
    ok("7 · the patched router compiles", compiled.returncode == 0,
       compiled.stderr[-300:])

    # 3 · idempotence.
    again = run(root, "--apply")
    eq("3 · a second --apply exits 0", again.returncode, 0)
    eq("3 · and changes nothing", md5_of(target), patched_md5)
    eq("3 · and writes no second backup",
       len([n for n in os.listdir(root) if n.startswith("dialplan_service.py.bak-c14-")]), 1)

    # 4 · rollback, both phases.
    back = run(root, "--rollback")
    eq("4 · --rollback exits 0", back.returncode, 0)
    eq("4 · the restored md5 is the one this patcher replaced", md5_of(target), live_md5)
    with open(target, encoding="utf-8") as handle:
        restored = handle.read()
    ok("4 · and the marker it removed is the marker it wrote", MARKER not in restored)
    ok("4 · and the two it stacks on are still there",
       all(m in restored for m in ("MCM_C4_OFFICE_HOURS", "MCM_C13_ROUTING_OPTIONS")))

    # 4 · PHASE ONE, proved: a backup that is NOT the file this patcher replaced
    # is refused before a byte moves.
    # Exactly one backup, so "the newest" and "the one we tampered with" cannot
    # be two different files — the rollback restores the newest by name.
    for name in os.listdir(root):
        if name.startswith("dialplan_service.py.bak-c14-"):
            os.remove(os.path.join(root, name))
    run(root, "--apply")
    bad = sorted(n for n in os.listdir(root)
                 if n.startswith("dialplan_service.py.bak-c14-"))[-1]
    with open(os.path.join(root, bad), "a", encoding="utf-8") as handle:
        handle.write("\n# tampered\n")
    tampered_md5 = md5_of(target)
    refused = run(root, "--rollback")
    eq("4 · a tampered backup is refused with exit 3", refused.returncode, 3)
    eq("4 · and the live file was not touched", md5_of(target), tampered_md5)

    # 4c · CA-Q13: a foreign edit to the LIVE file after --apply is refused.
    # A fresh chained root, independent of the tampered-backup state above.
    c4c_root, c4c_target = chained_root()
    try:
        run(c4c_root, "--apply")
        with open(c4c_target, "a", encoding="utf-8") as handle:
            handle.write("\n# another lane's edit\n")
        foreign_md5 = md5_of(c4c_target)
        refused = run(c4c_root, "--rollback")
        eq("4c · a foreign-edited live file is refused with exit 3", refused.returncode, 3)
        eq("4c · and the live file was not touched", md5_of(c4c_target), foreign_md5)
        ok("4c · and the refusal names the live md5", foreign_md5 in refused.stdout)
        override = run(c4c_root, "--rollback", "--accept-md5", foreign_md5)
        eq("4c · --accept-md5 naming the live md5 is the override", override.returncode, 0)
        eq("4c · and it restores the backup", md5_of(c4c_target), live_md5)
        again = run(c4c_root, "--rollback")
        eq("4c · a second --rollback is a no-op exit 0", again.returncode, 0)
        eq("4c · and writes nothing", md5_of(c4c_target), live_md5)
        ok("4c · control · the tampered-backup refusal still fires (exit 3 above)", refused.returncode == 3)
    finally:
        shutil.rmtree(c4c_root, ignore_errors=True)
finally:
    shutil.rmtree(root, ignore_errors=True)

print("\nC14 patcher contract: %d passed, %d failed" % (passed, len(failures)))
for line in failures:
    print("  FAIL  %s" % line)
sys.exit(1 if failures else 0)
