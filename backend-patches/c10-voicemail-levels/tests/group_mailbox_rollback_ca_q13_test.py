#!/usr/bin/env python3
"""CA-Q13, for patch_fs_xml_api_group_mailbox.py only: `--rollback` refuses a
foreign edit to the already-patched LIVE file, exactly as caller-id-policy's
rollback does (commit 55300f17) and now every sibling in the router-ladder
family does.

Kept SEPARATE from tests/patcher_contract_test.py on purpose: that file also
covers the three default-api C10 patchers, which are another lane's (CA-B3)
territory on this branch, and this suite must not risk a merge collision on
shared source.

WHAT THIS PROVES, against a local copy of the real router bytes (no host)

  1. foreign-edit the live file after --apply, then --rollback: exit 3, the
     live md5 is UNCHANGED, and the refusal names the live md5
  2. --accept-md5 <live md5> is the override: exit 0, restored byte-identical
     to the backup (the post-C14 state this patcher was applied to)
  3. a second --rollback is a no-op: exit 0, and the file's mtime does not
     move (proves nothing was written, not just that the message says so)
  4. regression: the pre-existing tampered-BACKUP refusal still fires
  5. regression: a normal --apply -> --rollback with no foreign edit anywhere
     still restores byte-identical, and group_mailbox.py is removed

NOTHING HERE TOUCHES 181. The staged copy is C10's own checked-in
live/dialplan_service.py, chained through C4 -> C13 -> C14 first (this
patcher sits at step 3.5 and requires C14's marker), each step told the
previous one's real md5 with --accept-md5 -- the same chaining
tests/patcher_contract_test.py itself uses.
"""

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
REPO = os.path.dirname(PACKAGE)
PATCHER = os.path.join(PACKAGE, "patchers", "patch_fs_xml_api_group_mailbox.py")
LIVE = os.path.join(PACKAGE, "live", "dialplan_service.py")

SWITCH_CHAIN = [
    ("switch/c4-office-hours-resolved/patch_office_hours_resolved.py", "target"),
    ("switch/c13-open-closed-routing/patch_routing_options.py", "target"),
    ("switch/c14-switch-policy-parity/patch_switch_policy_parity.py", "root"),
]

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


def run(root, *flags):
    return subprocess.run(
        [sys.executable, PATCHER, "--root", root] + list(flags),
        capture_output=True, text=True)


def chained_target():
    """A fresh temp root, C4 -> C13 -> C14 already applied to the staged live
    copy -- this patcher's own precondition."""
    root = tempfile.mkdtemp(prefix="c10-group-mailbox-rollback-")
    target = os.path.join(root, "dialplan_service.py")
    shutil.copy2(LIVE, target)
    for relative, style in SWITCH_CHAIN:
        before = md5_of(target)
        where = [target] if style == "target" else ["--root", root]
        step = subprocess.run(
            [sys.executable, os.path.join(REPO, relative)] + where
            + ["--apply", "--accept-md5", before],
            capture_output=True, text=True)
        if step.returncode != 0:
            raise SystemExit("test setup: switch chain step %s failed:\n%s"
                             % (relative, step.stdout + step.stderr))
    for name in os.listdir(root):
        if ".bak-" in name:
            os.remove(os.path.join(root, name))
    return root, target


def backups_for(target):
    directory = os.path.dirname(target)
    prefix = os.path.basename(target) + ".bak-c10-group-mailbox-"
    return sorted(n for n in os.listdir(directory) if n.startswith(prefix))


root, target = chained_target()
try:
    base_md5 = md5_of(target)  # post-C4+C13+C14, pre-group-mailbox

    applied = run(root, "--apply", "--accept-md5", base_md5)
    eq("setup · --apply exits 0", applied.returncode, 0, applied.stdout + applied.stderr)
    patched_md5 = md5_of(target)
    ok("setup · the file really changed", patched_md5 != base_md5)
    module = os.path.join(root, "group_mailbox.py")
    ok("setup · group_mailbox.py was installed", os.path.isfile(module))

    # This patcher's KNOWN_MD5 pin is the pristine pre-chain base, not the
    # chained state --rollback restores TO, so phase one (the backup) ALSO
    # needs --accept-md5 base_md5 on every rollback call here -- the same
    # "RE-CUT ON DEPLOY DAY" fact of life run-switch-chain.sh works around.
    # accept_md5_values() in the patcher collects every occurrence, so the
    # phase-one override and the CA-Q13 live-file override can be given
    # together in one invocation.

    # 1 · foreign-edit the live, already-patched file, then --rollback.
    with open(target, "a", encoding="utf-8") as handle:
        handle.write("\n# another lane's edit\n")
    foreign_md5 = md5_of(target)
    refused = run(root, "--rollback", "--accept-md5", base_md5)
    eq("1 · a foreign-edited live file is refused with exit 3", refused.returncode, 3)
    eq("1 · and the live file was not touched", md5_of(target), foreign_md5)
    ok("1 · and the refusal names the live md5", foreign_md5 in (refused.stdout + refused.stderr),
       (refused.stdout + refused.stderr)[-400:])
    ok("1 · and group_mailbox.py is left in place (rollback refused)", os.path.isfile(module))

    # 2 · --accept-md5 naming the live md5 is the override.
    override = run(root, "--rollback", "--accept-md5", base_md5, "--accept-md5", foreign_md5)
    eq("2 · --accept-md5 <live md5> exits 0", override.returncode, 0, override.stdout + override.stderr)
    eq("2 · and restores byte-identical to the base", md5_of(target), base_md5)
    ok("2 · and group_mailbox.py is removed", not os.path.isfile(module))

    # 3 · a second --rollback is a no-op -- proved by mtime, not just the message.
    before_mtime = os.stat(target).st_mtime_ns
    again = run(root, "--rollback", "--accept-md5", base_md5)
    eq("3 · a second --rollback exits 0", again.returncode, 0)
    eq("3 · and writes nothing", md5_of(target), base_md5)
    eq("3 · proved by mtime: unchanged", os.stat(target).st_mtime_ns, before_mtime)

    # 4 · regression: the pre-existing tampered-BACKUP refusal still fires.
    run(root, "--apply", "--accept-md5", base_md5)
    bad = sorted(backups_for(target))[-1]
    with open(os.path.join(root, bad), "a", encoding="utf-8") as handle:
        handle.write("\n# tampered backup\n")
    tampered_live_md5 = md5_of(target)
    refused_backup = run(root, "--rollback", "--accept-md5", base_md5)
    eq("4 · regression · a tampered backup is still refused with exit 3", refused_backup.returncode, 3)
    eq("4 · regression · and the live file was not touched", md5_of(target), tampered_live_md5)
finally:
    shutil.rmtree(root, ignore_errors=True)

# 5 · regression: a normal apply -> rollback, no foreign edit anywhere, still
# restores byte-identical, and the installed module is removed.
clean_root, clean_target = chained_target()
try:
    clean_base = md5_of(clean_target)
    run(clean_root, "--apply", "--accept-md5", clean_base)
    clean_patched = md5_of(clean_target)
    ok("5 · regression · setup really changed the file", clean_patched != clean_base)
    normal = run(clean_root, "--rollback", "--accept-md5", clean_base)
    eq("5 · regression · normal rollback exits 0", normal.returncode, 0, normal.stdout + normal.stderr)
    eq("5 · regression · and restores byte-identical", md5_of(clean_target), clean_base)
    ok("5 · regression · group_mailbox.py is removed",
       not os.path.isfile(os.path.join(clean_root, "group_mailbox.py")))
finally:
    shutil.rmtree(clean_root, ignore_errors=True)

print("\nc10-group-mailbox rollback CA-Q13 contract: %d passed, %d failed" % (passed, len(failures)))
for line in failures:
    print("  FAIL  %s" % line)
sys.exit(1 if failures else 0)
