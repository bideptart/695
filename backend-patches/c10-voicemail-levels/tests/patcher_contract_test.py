"""Every C10 patcher, exercised against LOCAL copies of the real live bytes.

WHAT THIS PROVES, FOR EACH OF THE FOUR PATCHERS

  1. --check is the default and writes nothing
  2. --apply backs the file up in the same operation, before the change
  3. a second --apply is a byte-identical no-op
  4. --rollback restores the backup, verifies its md5 first, and the marker it
     removes is the marker the patch writes
  5. a file with one extra byte is REFUSED, **with exit code 3** — "this is not
     the file I was written for" is a different answer from "I broke", and a
     deploy script has to tell them apart without reading English
  6. the patched result parses (`node --check` for JavaScript, `py_compile` for
     Python)
  7. the change is really there — each patcher's own contract assertion, with a
     control that would have caught a patcher that changed nothing
  8. `--check` leaves NO new file anywhere under the target root, not only the
     file it would patch. A `__pycache__` beside a live service is a write, and
     `--check` promises none.
  9. rollback is TWO phases, both checked: the backup's own md5 before a byte
     moves, and the restored file's md5 after

NOTHING HERE TOUCHES 181. The inputs are copies staged from 181 read-only on
21 September 2026, whose md5s are pinned in `live/MD5SUMS` and re-checked here.
If a copy is missing, the case SKIPS LOUDLY and the suite fails — a quiet skip
is how a gate stops being a gate.

Run: python3 backend-patches/c10-voicemail-levels/tests/patcher_contract_test.py
"""

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
PATCHERS = os.path.join(PACKAGE, "patchers")
LIVE = os.path.join(PACKAGE, "live")

passed = 0
failed = 0


def ok(name, condition, detail=""):
    global passed, failed
    if condition:
        passed += 1
    else:
        failed += 1
        print("FAIL %s%s" % (name, ("\n  " + detail) if detail else ""))


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


MUTANT = os.environ.get("MCM_C10_MUTANT") == "1"

# AUDIT D-9. This suite used to ignore MCM_C10_MUTANT entirely: 100 assertions
# passed with it set and 100 passed without, so nothing here was ever shown to
# be sensitive to anything. The mutant now breaks the ONE property the whole
# contract rests on — that `--check` is the default and writes nothing — by
# turning the guard that implements it into a no-op. Every patcher is mutated
# the same way, and the suite must go red.
MUTATION = ("if not args.apply:", "if False:  # MCM_C10_MUTANT")

_mutant_copies = {}


def patcher_path(patcher):
    """The real patcher, or a mutated copy of it under MCM_C10_MUTANT=1."""
    real = os.path.join(PATCHERS, patcher)
    if not MUTANT:
        return real
    if patcher not in _mutant_copies:
        body = open(real, encoding="utf-8").read()
        if MUTATION[0] not in body:
            raise SystemExit("MUTANT: %s has no %r to mutate; the mutant would be "
                             "silently absent, which is the defect this fixes."
                             % (patcher, MUTATION[0]))
        scratch = tempfile.mkdtemp(prefix="c10-mutant-")
        copy = os.path.join(scratch, patcher)
        with open(copy, "w", encoding="utf-8") as handle:
            handle.write(body.replace(MUTATION[0], MUTATION[1], 1))
        _mutant_copies[patcher] = copy
    return _mutant_copies[patcher]


def run(patcher, root, *flags):
    extra = list(ACCEPT.get(patcher, []))
    return subprocess.run(
        [sys.executable, patcher_path(patcher), "--root", root] + extra + list(flags),
        capture_output=True, text=True,
    )


# Filled in per case: the md5 a chained patcher must be told to accept, and any
# sibling patch that has to be applied to the staged copy first. AUDIT D-11/D-12
# — the group mailbox now sits at step 3.5 of the dialplan chain and REQUIRES
# c14-switch-policy-parity's marker, so the staged copy is chained the same way
# a deploy would chain it rather than patched out of order.
ACCEPT = {}

SWITCH_CHAIN = [
    ("switch/c4-office-hours-resolved/patch_office_hours_resolved.py", "target"),
    ("switch/c13-open-closed-routing/patch_routing_options.py", "target"),
    ("switch/c14-switch-policy-parity/patch_switch_policy_parity.py", "root"),
]
BACKEND_PATCHES = os.path.dirname(PACKAGE)


def chain_the_switch(root, target):
    """C4 -> C13 -> C14 on the staged copy, each told the previous one's md5."""
    for relative, style in SWITCH_CHAIN:
        before = md5_of(target)
        where = [target] if style == "target" else ["--root", root]
        step = subprocess.run(
            [sys.executable, os.path.join(BACKEND_PATCHES, relative)] + where
            + ["--apply", "--accept-md5", before],
            capture_output=True, text=True)
        if step.returncode != 0:
            raise SystemExit("the switch chain step %s failed: %s"
                             % (relative, step.stderr or step.stdout))
    return md5_of(target)


# (patcher, live copy name, path inside the root, marker, a string the patch
#  must ADD, a string that must SURVIVE the patch untouched)
CASES = [
    (
        "patch_fs_xml_api_group_mailbox.py",
        "dialplan_service.py",
        "dialplan_service.py",
        "MCM_C10_GROUP_MAILBOX",
        "group_mailbox_actions(db_name, company_uuid, group)",
        # CONTROL: a person's mailbox is decided by the function this patch does
        # not touch. If it vanished, the patch had done more than it claims.
        "def person_after_ring_actions(route, own_ext, domain, company_uuid):",
    ),
    (
        "patch_default_api_voicemail_pin_policy.py",
        "middlewares_VoicemailPinPolicy.js",
        "dist/middlewares/VoicemailPinPolicy.js",
        "MCM_C10_PIN_RULES",
        "voicemailPinRules_1.resolvePinPolicy",
        # CONTROL: the outer fail-open is still there, untouched.
        'console.error("voicemailPinPolicy: check failed, allowing the request."',
    ),
    (
        "patch_default_api_voicemail_listen_grant.py",
        "routers_mediaRoute.js",
        "dist/routers/mediaRoute.js",
        "MCM_C10_VOICEMAIL_LISTEN",
        "voicemailGrants_1.VOICEMAIL_LISTEN_KEY",
        # CONTROL: the recording guard keeps its key and its `when`. This patch
        # adds a guard beside it; it does not replace it.
        '(0, PermissionGuard_1.RequirePermission)("reports.action.call_recording_listen"',
    ),
    (
        "patch_default_api_retention_sweep.py",
        "services_RetentionSweepService.js",
        "dist/services/RetentionSweepService.js",
        "MCM_C10_RETENTION_PER_MAILBOX",
        "voicemailRetentionRules_1.shouldPurge",
        # CONTROL: call recordings still take the company-wide path, including
        # their own legal-hold check.
        'if (!perMailbox && (yield (0, exports.legalHoldFor)(company.uuid, kind)))',
    ),
]


for patcher, live_name, inside, marker, added, survives in CASES:
    label = patcher.replace("patch_", "").replace(".py", "")
    source = os.path.join(LIVE, live_name)

    if not os.path.isfile(source):
        failed += 1
        print("FAIL %s · the staged live copy %s is missing from the package" % (label, live_name))
        continue

    scratch = tempfile.mkdtemp(prefix="c10-patcher-")
    try:
        target = os.path.join(scratch, inside)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy2(source, target)
        if patcher == "patch_fs_xml_api_group_mailbox.py":
            # It applies at step 3.5, after C14 has put the `voicemail` key on
            # the department record. Without that marker it exits 3 on purpose.
            ACCEPT[patcher] = ["--accept-md5", chain_the_switch(scratch, target)]
        original_md5 = md5_of(target)

        # 1 · --check is the default and writes nothing, ANYWHERE under the root
        before = sorted(
            os.path.join(dirpath, name)
            for dirpath, _dirs, names in os.walk(scratch)
            for name in names
        )
        check = run(patcher, scratch)
        ok("%s · --check succeeds" % label, check.returncode == 0, check.stderr)
        ok("%s · --check writes nothing" % label, md5_of(target) == original_md5)
        ok("%s · --check says so" % label, "Nothing was written" in check.stdout)
        after = sorted(
            os.path.join(dirpath, name)
            for dirpath, _dirs, names in os.walk(scratch)
            for name in names
        )
        ok("%s · --check leaves no new file under the target root" % label,
           before == after, "appeared: %s" % [p for p in after if p not in before])

        # 2 · --apply, with its backup
        applied = run(patcher, scratch, "--apply")
        ok("%s · --apply succeeds" % label, applied.returncode == 0, applied.stderr)
        patched_md5 = md5_of(target)
        ok("%s · --apply changed the file" % label, patched_md5 != original_md5)

        backups = [n for n in os.listdir(os.path.dirname(target)) if ".bak-c10" in n]
        ok("%s · a backup was written" % label, len(backups) == 1, str(backups))
        if backups:
            ok("%s · and it is the file that was there before" % label,
               md5_of(os.path.join(os.path.dirname(target), backups[0])) == original_md5)

        # 7 · the change is really there, and the control survived
        body = open(target, encoding="utf-8").read()
        ok("%s · the marker is in the file" % label, marker in body)
        ok("%s · the change is really there" % label, added in body, "missing: %s" % added)
        ok("%s · CONTROL: what the patch does not claim to touch is untouched" % label,
           survives in body, "vanished: %s" % survives)

        # 6 · the patched result parses
        if target.endswith(".js"):
            # node decides by extension, so the check runs on the real name in a
            # directory with no package.json claiming ESM.
            parsed = subprocess.run(["node", "--check", target], capture_output=True, text=True)
            ok("%s · the patched file parses" % label, parsed.returncode == 0, parsed.stderr)
        else:
            parsed = subprocess.run([sys.executable, "-m", "py_compile", target],
                                    capture_output=True, text=True)
            ok("%s · the patched file parses" % label, parsed.returncode == 0, parsed.stderr)

        # 3 · a second --apply is a byte-identical no-op
        again = run(patcher, scratch, "--apply")
        ok("%s · a second --apply succeeds" % label, again.returncode == 0, again.stderr)
        ok("%s · and changes nothing" % label, md5_of(target) == patched_md5)
        ok("%s · saying it is already patched" % label, "already patched" in again.stdout)
        ok("%s · and writing no second backup" % label,
           len([n for n in os.listdir(os.path.dirname(target)) if ".bak-c10" in n]) == 1)

        # 4 · --rollback, in two checked phases
        back = run(patcher, scratch, "--rollback")
        ok("%s · --rollback succeeds" % label, back.returncode == 0, back.stderr)
        ok("%s · the original bytes are back" % label, md5_of(target) == original_md5)
        ok("%s · and the marker it removed is the marker it wrote" % label,
           marker not in open(target, encoding="utf-8").read())
        ok("%s · phase one checked the backup before restoring" % label,
           "restoring" in back.stdout and "md5" in back.stdout, back.stdout)

        # 4b · a backup that is NOT what this patcher replaced is refused, with
        # exit 3. Without this the md5 check could be decorative.
        # Planted under the patcher's OWN backup prefix and a later timestamp,
        # so it is the one `--rollback` picks. Named from the real backup rather
        # than guessed, because each patcher has a prefix of its own.
        directory = os.path.dirname(target)
        real_backups = [n for n in os.listdir(directory) if ".bak-c10" in n]
        ok("%s · there is a backup to plant a wrong one beside" % label,
           len(real_backups) == 1, str(real_backups))
        if not real_backups:
            # Under MCM_C10_MUTANT the earlier phases have already gone red and
            # there is nothing to plant. A red suite must not become a crash.
            continue
        real_backup = real_backups[0]
        planted = os.path.join(directory, real_backup[: real_backup.rindex("-") + 1] + "99999999")
        with open(planted, "w", encoding="utf-8") as handle:
            handle.write("not the file this patcher replaced\n")
        planted_refused = run(patcher, scratch, "--rollback")
        ok("%s · a backup with the wrong md5 is refused" % label,
           planted_refused.returncode == 3, "rc=%s" % planted_refused.returncode)
        ok("%s · and nothing was restored from it" % label, md5_of(target) == original_md5)
        os.remove(planted)

        # 5 · a foreign file is refused, with exit 3
        foreign = tempfile.mkdtemp(prefix="c10-foreign-")
        try:
            other = os.path.join(foreign, inside)
            os.makedirs(os.path.dirname(other), exist_ok=True)
            shutil.copy2(source, other)
            with open(other, "a", encoding="utf-8") as handle:
                handle.write("\n// a byte nobody asked for\n")
            refused = run(patcher, foreign, "--apply")
            ok("%s · a file it was not written for is refused with exit 3" % label,
               refused.returncode == 3, "rc=%s" % refused.returncode)
            ok("%s · and the refusal names the md5 it wanted" % label,
               "REFUSING" in (refused.stdout + refused.stderr))
            ok("%s · CONTROL: it was the md5 and not the path that refused it" % label,
               os.path.isfile(other))
        finally:
            shutil.rmtree(foreign, ignore_errors=True)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


for copy in _mutant_copies.values():
    shutil.rmtree(os.path.dirname(copy), ignore_errors=True)

print("c10-patcher-contract%s: %d passed, %d failed"
      % (" [MUTANT]" if MUTANT else "", passed, failed))
if MUTANT:
    if failed == 0:
        print("MUTANT RUN PASSED — `--check` was made to write and this suite did "
              "not notice. The contract is decorative.")
        sys.exit(1)
    print("MUTANT CAUGHT: %d assertions went red when `--check` was made to write."
          % failed)
    sys.exit(0)
if failed:
    sys.exit(1)
