#!/usr/bin/env python3
"""RE-CUT 26 Sep 2026 for host 104.131.68.96 ("Unified-Backend") - NOT AUTHORIZED.

This is patch_supervision_policy_save_guard.py re-pinned to the new host's
CompanySettingsController.js (md5 1b993259; 69 changed lines vs the 181 file,
all desk_phones.admin_password redaction + one require path, none in save();
the single anchor still occurs exactly once). The ORIGINAL keeps its pin
cfaa558e for the 181 file and is untouched. Proven on a scratch copy only:
1b993259 -> 5dcfd456, helper c9d58047, idempotent, byte-exact rollback.

PRECONDITION IN THE REFUSAL PATH (not just prose): CA-B6b step 1 - the
default-api settingsResolver.js carrying MCM_SUPERVISION_POLICY_DEFAULTS_V1 -
must be on this host FIRST (deploy order: default-api, then tenant-api). That
file is installed by the CA-C5 c5-settings-resolver package, item 3 of the
26 Sep restoration order. Until it is there this patcher exits 3 REFUSED even
though the md5 fits, so a patcher that "fits" the new host still will not run
ahead of its predecessors (the same chain-refusal the router rungs use).
Override only for scratch tests: --predecessor <path to settingsResolver.js>.

Nobody applies this until the owner declares 104.131 the target and the
restoration order has reached item 3. Original docstring follows.
"""
"""ORIGINAL:
tenant-api dist - CA-B6b: closes audit items (d) and (h) of
docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md.

Item (d): `CompanySettingsController.save` validates only that `section`
matches `^[a-z][a-z0-9_]{1,63}$` and that `settings` is an object/array - a
hand-built request saving `barge_announce` (or any of the four other CA-B6
fields, all shipped `status:'none'`) would persist today. This patch adds a
field-name allowlist check: a section this service's own registry marks
"none" is refused 400 `{code:"not-enforced", field}` before it ever reaches
CompanySettingsRepository. A "live" field (or any section this registry does
not know about at all) saves exactly as it does today - this is a REFUSAL
added, never a permission granted.

Item (h): no swagger/OpenAPI file exists anywhere under
/var/www/prod/tenant-api (confirmed by directory listing, 24 Sep 2026) - the
only documentation an outside integrator would find is this controller
comment and this package's README.

WHAT THIS INSTALLS AND EDITS

  helpers/supervisionPolicyEnforcement.js   NEW. tenant-api's own copy of the
                                             enforcement table - a separate
                                             file from default-api's (two
                                             services, two dist trees, no
                                             shared module path). Mirror test:
                                             tests/supervision-policy-defaults-
                                             mirror-test.cjs.

  controllers/CompanySettingsController.js  EDITED. `save()` refuses a "none"
                                             field before the admin check's
                                             existing work continues; a
                                             controller comment states the
                                             rule where an integrator reading
                                             this file (the only "docs" this
                                             endpoint has) would find it.

BASE. Pinned against the live bytes on 104.194.8.181, 24 Sep 2026 (`ssh
mcm-api-new`, cat + md5sum, read-only). CompanySettingsController.js is
cfaa558e6bff3ea943f2a7da9a59eea0.

DEFAULT MODE IS --check. It reads and writes nothing.

IDEMPOTENT, guarded by MCM_SUPERVISION_POLICY_SAVE_GUARD_V1.

REFUSES a file whose md5 does not match what this patch was written for.

ROLLBACK, CA-Q13-safe:
    python3 patch_supervision_policy_save_guard.py <root> --rollback
    python3 patch_supervision_policy_save_guard.py <root> --rollback --apply

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_SUPERVISION_POLICY_SAVE_GUARD_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

EDITED_FILE = "controllers/CompanySettingsController.js"
# md5 of the edited file as measured live on 104.194.8.181, 24 Sep 2026 (ssh
# mcm-api-new, cat + md5sum).
EXPECTED_PRE = "1b993259940009c4baad87c1cce9bbfa"  # 104.131.68.96, 26 Sep 2026 (original: cfaa558e on 181)
PREDECESSOR_DEFAULT = "/var/www/prod/default-api/dist/services/settingsResolver.js"
PREDECESSOR_MARKER = "MCM_SUPERVISION_POLICY_DEFAULTS_V1"
PREDECESSOR = PREDECESSOR_DEFAULT

def predecessor_missing():
    """CA-B6b step 1 must be on this host first; returns a reason or None."""
    if not os.path.isfile(PREDECESSOR):
        return "%s does not exist (CA-C5 resolver / CA-B6b step 1 not restored)" % PREDECESSOR
    if PREDECESSOR_MARKER not in open(PREDECESSOR, encoding="utf8").read():
        return "%s lacks %s (CA-B6b step 1 not applied)" % (PREDECESSOR, PREDECESSOR_MARKER)
    return None


INSTALL = {
    "helpers/supervisionPolicyEnforcement.js": os.path.join(
        HERE, "install", "helpers", "supervisionPolicyEnforcement.js"),
}

REQUIRE_OLD = 'const companyRuleFlags_1 = require("../helpers/companyRuleFlags");\n'
REQUIRE_NEW = (
    'const companyRuleFlags_1 = require("../helpers/companyRuleFlags");\n'
    '/*' + MARKER + '''*: the field-name allowlist behind "not enforced yet
   cannot be saved". See backend-patches/tenant-api/supervision-policy-save-
   guard/README.md for the rule this enforces and why it lives here rather
   than in an OpenAPI file - this service ships none. */\n'''
    'const supervisionPolicyEnforcement_1 = require("../helpers/supervisionPolicyEnforcement");\n'
)

SAVE_OLD = '''                const { section, settings, version } = request.body || {};
                if (!(0, companySettingsSections_1.isValidSectionName)(section)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Invalid section name", 400);
                }
                /* default-api sends the caller'''

SAVE_NEW = '''                const { section, settings, version } = request.body || {};
                if (!(0, companySettingsSections_1.isValidSectionName)(section)) {
                    throw new CompanySettingsRepository_1.CompanySettingsError("Invalid section name", 400);
                }
                /*''' + MARKER + '''*: a section this table marks "none" has
                   no reader on any call path yet (docs/PROGRAM-BOARD.md CA-B6/
                   CA-B6b) - refused here, server-side, rather than trusted to
                   the screen's own client-only gate. A "live" section, or any
                   section this table does not name at all, is unaffected. */
                if (supervisionPolicyEnforcement_1.ENFORCEMENT_BY_FIELD[section] === "none") {
                    throw new CompanySettingsRepository_1.CompanySettingsError(
                        `"${section}" is not enforced yet and cannot be saved.`, 400, undefined,
                        { code: "not-enforced", field: section });
                }
                /* default-api sends the caller'''

EDITS = [
    (REQUIRE_OLD, REQUIRE_NEW),
    (SAVE_OLD, SAVE_NEW),
]


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def node_check(path):
    if not path.endswith(".js"):
        return True, "not JavaScript"
    try:
        done = subprocess.run(["node", "--check", path], capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        return False, "node is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def do_check(root):
    ok = True
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    why = predecessor_missing()
    if why and MARKER not in text:
        say("REFUSED", "predecessor missing:", why)
        return 3
    if MARKER in text:
        say("OK", "ALREADY APPLIED:", EDITED_FILE, "carries", MARKER)
    else:
        now = md5(path)
        if now != EXPECTED_PRE:
            say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE,
                "- not the file this patch was written for")
            ok = False
        else:
            for old, new in EDITS:
                if text.count(old) != 1:
                    say("REFUSED", "anchor not found exactly once (found %d)" % text.count(old))
                    ok = False
            say("WOULD EDIT", EDITED_FILE, " md5", now)
    for rel, src in INSTALL.items():
        if not os.path.isfile(src):
            say("REFUSED", "install source missing:", src)
            ok = False
            continue
        dest = os.path.join(root, rel)
        if os.path.isfile(dest):
            if MARKER in open(dest, encoding="utf8", errors="replace").read():
                say("OK", "ALREADY INSTALLED:", rel)
            else:
                say("REFUSED", rel, "exists and is not ours. Not overwriting.")
                ok = False
        else:
            say("WOULD INSTALL", rel)
    if ok:
        say("CHECK ONLY: nothing written.")
    return 0 if ok else 3


def do_apply(root):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    why = predecessor_missing()
    if why and MARKER not in text:
        say("REFUSED", "predecessor missing:", why)
        return 3
    already = MARKER in text
    if not already:
        now = md5(path)
        if now != EXPECTED_PRE:
            say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE)
            return 3
        for old, new in EDITS:
            if text.count(old) != 1:
                say("REFUSED", "anchor not found exactly once (found %d)" % text.count(old))
                return 3
    for rel, src in INSTALL.items():
        if not os.path.isfile(src):
            say("REFUSED", "install source missing:", src)
            return 3
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER not in open(dest, encoding="utf8", errors="replace").read():
            say("REFUSED", rel, "exists and is not ours. Not overwriting.")
            return 3

    for rel, src in INSTALL.items():
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER in open(dest, encoding="utf8", errors="replace").read():
            say("OK", "ALREADY INSTALLED:", rel)
            continue
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        shutil.copy2(src, dest)
        ok, why = node_check(dest)
        if not ok:
            os.remove(dest)
            say("FAILED", "node --check refused", rel, "- removed:", why)
            return 4
        say("INSTALLED", rel, " md5", md5(dest), "(%s)" % why)

    if already:
        say("OK", "ALREADY APPLIED:", EDITED_FILE)
        return 0
    before = md5(path)
    backup = "%s.bak-%s-%s" % (path, MARKER, stamp)
    shutil.copy2(path, backup)
    if md5(backup) != before:
        os.remove(backup)
        say("FAILED", "backup of", EDITED_FILE, "did not come back byte-identical")
        return 4
    out = text
    for old, new in EDITS:
        if out.count(old) != 1:
            shutil.copy2(backup, path)
            say("FAILED", EDITED_FILE, "anchor moved mid-run. Restored.")
            return 4
        out = out.replace(old, new)
    with open(path, "w", encoding="utf8") as fh:
        fh.write(out)
    ok, why = node_check(path)
    if not ok or MARKER not in out:
        shutil.copy2(backup, path)
        say("FAILED", EDITED_FILE, "refused, restored:", why)
        return 4
    say("APPLIED", EDITED_FILE, " ", before, "->", md5(path), "(%s)" % why)
    say("BACKUP", os.path.basename(backup))
    return 0


def accept_md5_values():
    out, argv = set(), sys.argv[1:]
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            out.add(argv[i + 1].strip().lower())
        elif a.startswith("--accept-md5="):
            out.add(a.split("=", 1)[1].strip().lower())
    return out


def do_rollback(root, apply_it):
    problems = []
    accepted = accept_md5_values()
    path = os.path.join(root, EDITED_FILE)
    backups = sorted(glob.glob("%s.bak-%s-*" % (path, MARKER)))
    plan_edit = None
    if backups:
        backup = backups[-1]
        if md5(backup) != EXPECTED_PRE:
            problems.append("%s: backup %s is md5 %s, expected the pre-image %s"
                             % (EDITED_FILE, os.path.basename(backup), md5(backup), EXPECTED_PRE))
        elif not os.path.isfile(path):
            problems.append("%s is missing" % EDITED_FILE)
        else:
            live = md5(path)
            if live == EXPECTED_PRE:
                say("OK", "ALREADY ROLLED BACK:", EDITED_FILE, "(live file is the backup). Nothing to do.")
            else:
                live_text = open(path, encoding="utf8", errors="replace").read()
                if MARKER not in live_text:
                    problems.append("%s does not carry %s and is not the backup either (md5 %s) - foreign file"
                                     % (EDITED_FILE, MARKER, live))
                else:
                    expected = open(backup, encoding="utf8").read()
                    for old_s, new_s in EDITS:
                        expected = expected.replace(old_s, new_s, 1)
                    expected_md5 = hashlib.md5(expected.encode("utf8")).hexdigest()
                    if live != expected_md5 and live not in accepted:
                        problems.append(
                            "%s: live file is %s, not the %s this patch produced from %s. "
                            "Something else changed it after --apply; rolling back would destroy that. "
                            "Read it, then re-run with --accept-md5 %s if understood."
                            % (EDITED_FILE, live, expected_md5, os.path.basename(backup), live))
                    else:
                        plan_edit = backup
    plan_install = []
    for rel in INSTALL:
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER in open(dest, encoding="utf8", errors="replace").read():
            plan_install.append(dest)
    if problems:
        say("REFUSED", "phase one failed. Nothing touched:")
        for p in problems:
            say("REFUSED", " ", p)
        return 3
    if not plan_edit and not plan_install:
        say("OK", "nothing to roll back under", root)
        return 0
    if plan_edit:
        say("PHASE 1", EDITED_FILE, "verifies against backup", os.path.basename(plan_edit))
    for dest in plan_install:
        say("PHASE 1", dest, "was installed by this marker")
    if not apply_it:
        say("REPORT ONLY. Re-run with --apply to restore.")
        return 0
    if plan_edit:
        shutil.copy2(plan_edit, path)
        ok, why = node_check(path)
        if not ok:
            say("FAILED", "restored", EDITED_FILE, "does not parse:", why)
            return 4
        say("ROLLED BACK", EDITED_FILE, "-> md5", md5(path))
    for dest in plan_install:
        os.remove(dest)
        say("REMOVED", dest)
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_supervision_policy_save_guard.py <tenant-api/dist> [--apply] [--rollback] [--accept-md5 <live md5>]... [--predecessor <settingsResolver.js>]")
    root = args[0]
    global PREDECESSOR
    if "--predecessor" in sys.argv:
        PREDECESSOR = sys.argv[sys.argv.index("--predecessor") + 1]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root)
    return do_check(root)


if __name__ == "__main__":
    sys.exit(main())
