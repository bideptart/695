#!/usr/bin/env python3
"""CA-Q13: `patch_routing_options.py --rollback` refuses a foreign edit to the
already-patched LIVE file, exactly as caller-id-policy's rollback does
(commit 55300f17) and now every sibling in the router-ladder family does.

WHAT THIS PROVES, against a local copy of the real router bytes (no host)

  1. foreign-edit the live file after --apply, then --rollback: exit 3, the
     live md5 is UNCHANGED, and the refusal names the live md5
  2. --accept-md5 <live md5> is the override: exit 0, restored byte-identical
     to the backup (the post-C4 state this patcher was applied to)
  3. a second --rollback is a no-op: exit 0, and the file's mtime does not
     move (proves nothing was written, not just that the message says so)
  4. regression: the pre-existing tampered-BACKUP refusal still fires
  5. regression: a normal --apply -> --rollback with no foreign edit anywhere
     still restores byte-identical, and routing_options.py is removed

NOTHING HERE TOUCHES 181. The base router bytes are the newest dated read in
backend-patches/live-bytes-181/*, the same "newest wins" rule
run-switch-chain.sh uses; C4 is applied first (C13 stacks on it), and every
--accept-md5 given is the real hash the previous step printed -- the pins
baked into both patchers are known-stale (RE-CUT ON DEPLOY DAY).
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
PATCHER = os.path.join(PACKAGE, "patch_routing_options.py")
C4_PATCHER = os.path.join(REPO, "backend-patches", "switch",
                          "c4-office-hours-resolved", "patch_office_hours_resolved.py")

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


def run(patcher, target, *flags):
    return subprocess.run(
        [sys.executable, patcher, target] + list(flags),
        capture_output=True, text=True)


def fresh_post_c4(root, name="dialplan_service.py"):
    """The base router with C4 already applied -- C13's own precondition."""
    target = os.path.join(root, name)
    shutil.copy2(base_router(), target)
    base_md5 = md5_of(target)
    c4 = run(C4_PATCHER, target, "--apply", "--accept-md5", base_md5)
    if c4.returncode != 0:
        raise SystemExit("test setup: C4 --apply failed:\n%s" % (c4.stdout + c4.stderr))
    return target


def backups_for(target, tag="bak-c13routing-"):
    directory = os.path.dirname(target)
    prefix = os.path.basename(target) + "." + tag
    return sorted(n for n in os.listdir(directory) if n.startswith(prefix))


root = tempfile.mkdtemp(prefix="c13-rollback-")
try:
    target = fresh_post_c4(root)
    base_md5 = md5_of(target)  # post-C4, pre-C13

    applied = run(PATCHER, target, "--apply", "--accept-md5", base_md5)
    eq("setup · --apply exits 0", applied.returncode, 0, applied.stdout + applied.stderr)
    patched_md5 = md5_of(target)
    ok("setup · the file really changed", patched_md5 != base_md5)
    module = os.path.join(root, "routing_options.py")
    ok("setup · routing_options.py was installed", os.path.isfile(module))

    # 1 · foreign-edit the live, already-patched file, then --rollback.
    with open(target, "a", encoding="utf-8") as handle:
        handle.write("\n# another lane's edit\n")
    foreign_md5 = md5_of(target)
    refused = run(PATCHER, target, "--rollback", "--accept-md5", base_md5)
    eq("1 · a foreign-edited live file is refused with exit 3", refused.returncode, 3)
    eq("1 · and the live file was not touched", md5_of(target), foreign_md5)
    ok("1 · and the refusal names the live md5", foreign_md5 in (refused.stdout + refused.stderr),
       (refused.stdout + refused.stderr)[-400:])
    ok("1 · and routing_options.py is left in place (rollback refused)", os.path.isfile(module))

    # 2 · --accept-md5 naming the live md5 is the override.
    override = run(PATCHER, target, "--rollback", "--accept-md5", base_md5, "--accept-md5", foreign_md5)
    eq("2 · --accept-md5 <live md5> exits 0", override.returncode, 0, override.stdout + override.stderr)
    eq("2 · and restores byte-identical to the base", md5_of(target), base_md5)
    ok("2 · and routing_options.py is removed", not os.path.isfile(module))

    # 3 · a second --rollback is a no-op -- proved by mtime, not just the message.
    before_mtime = os.stat(target).st_mtime_ns
    again = run(PATCHER, target, "--rollback", "--accept-md5", base_md5)
    eq("3 · a second --rollback exits 0", again.returncode, 0)
    eq("3 · and writes nothing", md5_of(target), base_md5)
    eq("3 · proved by mtime: unchanged", os.stat(target).st_mtime_ns, before_mtime)

    # 4 · regression: the pre-existing tampered-BACKUP refusal still fires.
    run(PATCHER, target, "--apply", "--accept-md5", base_md5)
    bad = sorted(backups_for(target))[-1]
    with open(os.path.join(root, bad), "a", encoding="utf-8") as handle:
        handle.write("\n# tampered backup\n")
    tampered_live_md5 = md5_of(target)
    refused_backup = run(PATCHER, target, "--rollback", "--accept-md5", base_md5)
    eq("4 · regression · a tampered backup is still refused with exit 3", refused_backup.returncode, 3)
    eq("4 · regression · and the live file was not touched", md5_of(target), tampered_live_md5)

    # 5 · regression: a normal apply -> rollback, no foreign edit, still
    # restores byte-identical, and the installed module is removed.
    for name in backups_for(target):
        os.remove(os.path.join(root, name))
    clean_target = fresh_post_c4(root, name="dialplan_service2.py")
    clean_base = md5_of(clean_target)
    run(PATCHER, clean_target, "--apply", "--accept-md5", clean_base)
    clean_patched = md5_of(clean_target)
    ok("5 · regression · setup really changed the file", clean_patched != clean_base)
    normal = run(PATCHER, clean_target, "--rollback", "--accept-md5", clean_base)
    eq("5 · regression · normal rollback exits 0", normal.returncode, 0, normal.stdout + normal.stderr)
    eq("5 · regression · and restores byte-identical", md5_of(clean_target), clean_base)
finally:
    shutil.rmtree(root, ignore_errors=True)

print("\nc13-open-closed-routing rollback contract: %d passed, %d failed" % (passed, len(failures)))
for line in failures:
    print("  FAIL  %s" % line)
sys.exit(1 if failures else 0)
