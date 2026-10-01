#!/usr/bin/env python3
"""CA-Q13: `apply-c12-caller-id-name.py --rollback` refuses a foreign edit to
the already-patched LIVE file, exactly as caller-id-policy's rollback does
(commit 55300f17) and now every sibling in the router-ladder family does.

STRUCTURAL DIFFERENCE FROM THE REST OF THE FAMILY, stated plainly: this
package has NO pre-apply md5 pin and NO pre-existing tampered-BACKUP check --
it refuses a file by anchor text, not by hash, and always did. So there is
no "the original tampered-backup refusal still fires" regression to prove
here; that control simply does not exist in this patcher, before or after
this change. What this DOES add and prove is the one md5 check --rollback
now makes: is the live file still what --apply left behind.

WHAT THIS PROVES, against a local copy of the real router bytes (no host)

  1. foreign-edit the live file after --apply, then --rollback: exit 3, the
     live md5 is UNCHANGED, and the refusal names the live md5
  2. --accept-md5 <live md5> is the override: exit 0, restored byte-identical
     to the backup
  3. a second --rollback is a no-op: exit 0, and the file's mtime does not
     move (proves nothing was written, not just that the message says so)
  4. regression: the pre-existing "does not carry this patch" refusal (this
     package's only prior rollback guard) still fires on an unpatched file
  5. regression: a normal --apply -> --rollback with no foreign edit anywhere
     still restores byte-identical, and c12_caller_id_name.py is removed

NOTHING HERE TOUCHES 181. The base router bytes are the newest dated read in
backend-patches/live-bytes-181/*, the same "newest wins" rule
run-switch-chain.sh uses.
"""

import glob
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(PACKAGE)))
PATCHER = os.path.join(PACKAGE, "apply-c12-caller-id-name.py")

passed, failures = 0, []


def ok(name, condition, detail=""):
    global passed
    if condition:
        passed += 1
    else:
        failures.append("%s%s" % (name, (" — " + detail) if detail else ""))


def eq(name, actual, expected, extra=""):
    detail = "expected %r, got %r" % (expected, actual)
    if extra:
        detail += " — " + extra
    ok(name, actual == expected, detail)


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def base_router():
    dated = sorted(glob.glob(os.path.join(
        REPO, "backend-patches", "live-bytes-181", "*", "opt",
        "fs-xml-api-1.2.5", "dialplan_service.py")))
    if dated:
        return dated[-1]
    return os.path.join(REPO, "backend-patches", "switch",
                        "c14-switch-policy-parity", "live", "dialplan_service.py")


def run(target, *flags):
    return subprocess.run(
        [sys.executable, PATCHER, "--target", target] + list(flags),
        capture_output=True, text=True)


def fresh(root, name="dialplan_service.py"):
    target = os.path.join(root, name)
    shutil.copy2(base_router(), target)
    return target


def backups_for(target):
    directory = os.path.dirname(target)
    prefix = os.path.basename(target) + ".bak-c12-caller-id-name-"
    return sorted(n for n in os.listdir(directory) if n.startswith(prefix))


root = tempfile.mkdtemp(prefix="c12-caller-id-name-rollback-")
try:
    target = fresh(root)
    base_md5 = md5_of(target)

    applied = run(target, "--apply")
    eq("setup · --apply exits 0", applied.returncode, 0, applied.stdout + applied.stderr)
    patched_md5 = md5_of(target)
    ok("setup · the file really changed", patched_md5 != base_md5)
    module = os.path.join(root, "c12_caller_id_name.py")
    ok("setup · c12_caller_id_name.py was installed", os.path.isfile(module))

    # 1 · foreign-edit the live, already-patched file, then --rollback.
    with open(target, "a", encoding="utf-8") as handle:
        handle.write("\n# another lane's edit\n")
    foreign_md5 = md5_of(target)
    refused = run(target, "--rollback")
    eq("1 · a foreign-edited live file is refused with exit 3", refused.returncode, 3)
    eq("1 · and the live file was not touched", md5_of(target), foreign_md5)
    ok("1 · and the refusal names the live md5", foreign_md5 in (refused.stdout + refused.stderr),
       (refused.stdout + refused.stderr)[-400:])
    ok("1 · and c12_caller_id_name.py is left in place (rollback refused)", os.path.isfile(module))

    # 2 · --accept-md5 naming the live md5 is the override.
    override = run(target, "--rollback", "--accept-md5", foreign_md5)
    eq("2 · --accept-md5 <live md5> exits 0", override.returncode, 0, override.stdout + override.stderr)
    eq("2 · and restores byte-identical to the base", md5_of(target), base_md5)
    ok("2 · and c12_caller_id_name.py is removed", not os.path.isfile(module))

    # 3 · a second --rollback is a no-op -- proved by mtime, not just the
    # message. The CA-Q13 "already rolled back" check runs BEFORE this
    # package's pre-existing "no marker" guard precisely so this is exit 0,
    # not a wrongly-worded exit 3 ("no marker" is ambiguous between "never
    # patched" and "already rolled back"; the live-equals-backup check
    # resolves that ambiguity first).
    before_mtime = os.stat(target).st_mtime_ns
    again = run(target, "--rollback")
    eq("3 · a second --rollback exits 0", again.returncode, 0)
    eq("3 · and writes nothing", md5_of(target), base_md5)
    eq("3 · proved by mtime: unchanged", os.stat(target).st_mtime_ns, before_mtime)

    # 4 · regression: this package's ORIGINAL rollback guard -- refusing an
    # unpatched file -- still fires exactly as before this change.
    clean_for_4 = fresh(root, name="dialplan_service_clean4.py")
    clean_for_4_md5 = md5_of(clean_for_4)
    no_backup_here = run(clean_for_4, "--rollback")
    eq("4 · regression · rollback with no backup at all is refused", no_backup_here.returncode, 2)
    eq("4 · regression · and the file was not touched", md5_of(clean_for_4), clean_for_4_md5)

    # 5 · regression: a normal apply -> rollback, no foreign edit, still
    # restores byte-identical, and the installed module is removed.
    clean_target = fresh(root, name="dialplan_service2.py")
    clean_base = md5_of(clean_target)
    run(clean_target, "--apply")
    clean_patched = md5_of(clean_target)
    ok("5 · regression · setup really changed the file", clean_patched != clean_base)
    normal = run(clean_target, "--rollback")
    eq("5 · regression · normal rollback exits 0", normal.returncode, 0, normal.stdout + normal.stderr)
    eq("5 · regression · and restores byte-identical", md5_of(clean_target), clean_base)
    ok("5 · regression · c12_caller_id_name.py is removed",
       not os.path.isfile(os.path.join(root, "c12_caller_id_name.py")))
finally:
    shutil.rmtree(root, ignore_errors=True)

print("\nc12-caller-id-name rollback contract: %d passed, %d failed" % (passed, len(failures)))
for line in failures:
    print("  FAIL  %s" % line)
sys.exit(1 if failures else 0)
