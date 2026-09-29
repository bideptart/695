#!/usr/bin/env python3
"""default-api dist - CA-B6b: the server side CA-B6 was REFUTED for lacking
(docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md item (e); board rows
CA-B6, CA-B6b, CA-Q17, CA-Q24).

WHAT THIS INSTALLS AND EDITS

  services/supervisionPolicyDefaults.js   NEW. The registry: a row per field
                                           ({field, default, enforcement,
                                           since}) for the five CA-B6 fields
                                           (barge_announce, recording_direction,
                                           recording_pause_allowed,
                                           recording_on_conference,
                                           external_transfer_scope) plus ONE
                                           pre-existing field, `recording`,
                                           registered read-only (CA-Q24) - its
                                           default ("off") is asserted equal to
                                           the live literal in
                                           dialplan_service.py, never changed.

  services/settingsResolver.js            EDITED. resolveSetting() - the SAME
                                           function CompanyApplyScopeController
                                           and the "which level decided"
                                           chooser call - now fills a
                                           registry default when the whole
                                           cascade (company/office/person) has
                                           stored nothing for one of the five
                                           CA-B6 fields. `source` stays
                                           "default" (nobody chose it); only
                                           `value` changes, from null to the
                                           safe default. Every other key,
                                           `recording` included, is untouched:
                                           the fill only fires for a key in
                                           FILL_DEFAULT_FIELDS.

BASE. Pinned against the live bytes on 104.194.8.181, 24 Sep 2026, read via
`ssh mcm-api-new` (cat/md5sum only, nothing written there by this session).
services/settingsResolver.js is ae4ada5ea8782f2efefa68b237213a06 - the file
C5's own patch_c5_settings_resolver.py installs. A tree without it is refused:
apply that package first (see this package's README).

DEFAULT MODE IS --check. It reads and writes nothing.

IDEMPOTENT. The edit is guarded by the marker
MCM_SUPERVISION_POLICY_DEFAULTS_V1. A second run prints ALREADY APPLIED and
leaves the file byte-identical.

REFUSES rather than guesses: if the edited file's md5 is not the one this
patch was written against, it stops and says so.

ROLLBACK, CA-Q13-safe (two phase, --accept-md5 for a drifted live file):
    python3 patch_supervision_policy_defaults.py <root> --rollback
    python3 patch_supervision_policy_defaults.py <root> --rollback --apply

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_SUPERVISION_POLICY_DEFAULTS_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

EDITED_FILE = "services/settingsResolver.js"
# md5 of the edited file as measured live on 104.194.8.181, 24 Sep 2026 (ssh
# mcm-api-new, cat + md5sum, then diffed byte-identical against this repo's own
# committed copy at backend-patches/default-api/c5-settings-resolver/src/
# services/settingsResolver.js - re-verified twice, identical both times).
EXPECTED_PRE = "ae4ada5ea8782f2efefa68b237213a06"

INSTALL = {
    "services/supervisionPolicyDefaults.js": os.path.join(HERE, "install", "services", "supervisionPolicyDefaults.js"),
}

REQUIRE_OLD = 'Object.defineProperty(exports, "__esModule", { value: true });\n'
REQUIRE_NEW = (
    'Object.defineProperty(exports, "__esModule", { value: true });\n'
    '/*' + MARKER + '*/\n'
    'const supervisionPolicyDefaults_1 = require("./supervisionPolicyDefaults");\n'
)

RETURN_OLD = '''    if (!lockable)
        lockedAt = null;
    return {
        key,'''

RETURN_NEW = '''    if (!lockable)
        lockedAt = null;
    /*''' + MARKER + '''*: nothing anywhere in the cascade set a value
       (source is still "default") and this key is one of the five CA-B6
       fields - fill the registry's safe default rather than answering null,
       so a future caller of resolveSetting() for these fields sees the same
       answer CA-B6's own screen already claimed. Every other key, including
       "recording" (documented in the registry, not changed here), is
       untouched - this only fires for a key in FILL_DEFAULT_FIELDS. */
    if (value === undefined && source === "default" && supervisionPolicyDefaults_1.FILL_DEFAULT_FIELDS.has(key)) {
        value = supervisionPolicyDefaults_1.DEFAULTS_BY_FIELD[key];
    }
    return {
        key,'''

EDITS = [
    (REQUIRE_OLD, REQUIRE_NEW),
    (RETURN_OLD, RETURN_NEW),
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
        say("REFUSED", EDITED_FILE, "does not exist under", root,
            "- apply backend-patches/default-api/c5-settings-resolver first.")
        return 3
    text = open(path, encoding="utf8").read()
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

    # ---- install ------------------------------------------------------------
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

    # ---- edit -----------------------------------------------------------------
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
    # CA-Q13: every --accept-md5 on the command line, so two overrides can be named at once.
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
        raise SystemExit("usage: patch_supervision_policy_defaults.py <default-api/dist> [--apply] [--rollback] [--accept-md5 <live md5>]...")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root)
    return do_check(root)


if __name__ == "__main__":
    sys.exit(main())
