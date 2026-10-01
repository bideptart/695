#!/usr/bin/env python3
"""CA-Q33 fix — signup seeds the new admin's `settings` column. Host 104.131.68.96.
TESTED (syntax + fixture-driven behavioural test). NOT APPLIED. NOT AUTHORIZED.
Branch only, per the orchestrator's explicit instruction. The owner decides.

THE DEFECT
None of the three self-signup paths in `AuthController.js` (standard signup :1334,
signup-v2 :1728, an OIDC/quick-signup path :3150) ever call `generateDefaultGeneralSetting`
or `seedNewUserSettings` — `grep` for either name returns 0 in the deployed file. The new
ADMIN user's `settings` column is left SQL NULL. Confirmed live, not documentation-only:
15 of 73 non-deleted companies carry a NULL-settings ADMIN, including the newest company
on the platform and a fully payment-verified, actively-trialing one.
(docs/audits/LIVE-PRODUCT-BASELINE-2026-09-28.md, board CA-Q33.)

THE FIX, AND WHAT IT DELIBERATELY DOES NOT DO
Calls the SAME shared helper the People -> Add-Users path already uses
(`CommonHelper.generateDefaultGeneralSetting`), so signup becomes consistent with every
other user-creation path on the platform rather than a special exception with its own
seeding logic. This is a considered choice, not an oversight: that shared function
currently also stamps a `recording` section that CA-Q26/CA-Q32 have separately found is
the root cause of the platform's recording-arming gap, and the C5 design (docs/DESIGN-
C5-THREE-INSTRUCTIONS-2026-09-24.md S9/S12) has argued that section should eventually be
REMOVED from the stamp (seeded the way `transcription` already is - only on an explicit
choice or an applied company rule) rather than emitted here. Reusing the shared function
rather than inlining a parallel copy of its logic means: (a) this patch does not make the
recording-stamp problem any WORSE than every other creation path already makes it today,
and (b) the day the shared function is fixed, every signup created from that day forward
inherits the fix automatically, with no second patch to this file. Building a
signup-specific settings shape that already excludes `recording` was considered and
rejected: it would special-case signup out of step with every other caller, and it would
pre-empt a decision (clear vs mark, narrow vs broad) that is still the owner's, not mine.

THE UUID
None of the three sites generates the user's uuid ahead of create() today (Sequelize's
model default supplies one after the row exists), so `generateDefaultGeneralSetting`'s
third parameter (`user_uuid`) is not known at call time unless generated explicitly.
`samlJitProvision`, a fourth path in this SAME file (:485-ish), already does exactly
this - `const {v4:uuidv4}=require("uuid"); ... uuid: uuidv4()` - so this patch generates
the uuid the same proven way, once per create(), and passes the SAME value into both
`generateDefaultGeneralSetting` and the `uuid` field of `User.create()`.

THE THREE SITES
Sites 1 and 2 (standard signup, signup-v2) are BYTE-IDENTICAL in their
`_createUser = yield User_1.default.create({...})` block - the same 812-character text
occurs at both, confirmed by exact count. So the SAME edit is applied to BOTH,
sequentially (Python's str.replace(old,new,1) consumes the first remaining occurrence
each time it runs; applying it twice, in file order, touches site 1 then site 2 - the
patcher checks the anchor occurs EXACTLY twice before doing this, refusing otherwise).
Site 3 (the OIDC/quick-signup path, :3150) has different variable names
(`name.split(" ")[0]` etc., no transaction wrapper) and gets its own single edit.

WHAT IS NOT FIXED HERE, NAMED NOT HIDDEN
`samlJitProvision` (:485) is thinner still (also no `phone`, role forced to `AGENT`) and
is not one of the three named in CA-Q33 or in the live-baseline report - not touched.
The 15 companies that ALREADY have a NULL-settings admin are not repaired by this patch;
see the companion note on what a backfill would take (not built, not applied - a data
write, the owner's call).
"""
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_SIGNUP_SEED_SETTINGS_V1"
EDITED_FILE = "controllers/AuthController.js"
# md5 of /var/www/prod/default-api/dist/controllers/AuthController.js on 104.131.68.96,
# 28 Sep 2026 (read-only ssh).
EXPECTED_PRE = "39501334bec15b1592356b11a700c1d8"

# ---- sites 1 & 2 (standard signup :1334, signup-v2 :1728) — byte-identical, applied twice
SHARED_OLD = (
    '_createUser = yield User_1.default.create({\n'
    '                        first_name,\n'
    '                        role: "ADMIN",\n'
    '                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,\n'
    '                        last_name,\n'
    '                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),\n'
    '                        email,\n'
    '                        extension,\n'
    '                        company_uuid: _createCompany.uuid,\n'
    '                        site_uuid: _createSite.uuid,\n'
    '                        status: "ACTIVE",\n'
    '                        created_by: IUser_1.CreatedByEnum2.COMPANY,\n'
    '                        password: hashedPassword,\n'
    '                    }, {\n'
    '                        returning: true,\n'
    '                        transaction: customerTxn,\n'
    '                    });'
)
SHARED_NEW = (
    '/*' + MARKER + '*/\n'
    '                    const _mcmSignupUserUuid = require("uuid").v4();\n'
    '                    const _mcmSignupSettings = yield CommonHelper_1.default.generateDefaultGeneralSetting(null, `${first_name} ${last_name}`.trim(), _mcmSignupUserUuid, extension);\n'
    '                    _createUser = yield User_1.default.create({\n'
    '                        uuid: _mcmSignupUserUuid,\n'
    '                        settings: _mcmSignupSettings,\n'
    '                        first_name,\n'
    '                        role: "ADMIN",\n'
    '                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,\n'
    '                        last_name,\n'
    '                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),\n'
    '                        email,\n'
    '                        extension,\n'
    '                        company_uuid: _createCompany.uuid,\n'
    '                        site_uuid: _createSite.uuid,\n'
    '                        status: "ACTIVE",\n'
    '                        created_by: IUser_1.CreatedByEnum2.COMPANY,\n'
    '                        password: hashedPassword,\n'
    '                    }, {\n'
    '                        returning: true,\n'
    '                        transaction: customerTxn,\n'
    '                    });'
)
SHARED_EXPECTED_COUNT = 2

# ---- site 3 (OIDC/quick-signup :3150) — unique text, applied once
SITE3_OLD = (
    '_createUser = yield User_1.default.create({\n'
    '                        first_name: name.split(" ")[0],\n'
    '                        role: "ADMIN",\n'
    '                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,\n'
    '                        last_name: (_e = name.split(" ")[1]) !== null && _e !== void 0 ? _e : "NA",\n'
    '                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),\n'
    '                        email,\n'
    '                        extension,\n'
    '                        company_uuid: _createCompany.uuid,\n'
    '                        site_uuid: _createSite.uuid,\n'
    '                        status: "ACTIVE",\n'
    '                        created_by: IUser_1.CreatedByEnum2.COMPANY,\n'
    '                        password,\n'
    '                    }, {\n'
    '                        returning: true,\n'
    '                    });'
)
SITE3_NEW = (
    '/*' + MARKER + '*/\n'
    '                    const _mcmSignupUserUuid = require("uuid").v4();\n'
    '                    const _mcmSignupSettings = yield CommonHelper_1.default.generateDefaultGeneralSetting(null, name, _mcmSignupUserUuid, extension);\n'
    '                    _createUser = yield User_1.default.create({\n'
    '                        uuid: _mcmSignupUserUuid,\n'
    '                        settings: _mcmSignupSettings,\n'
    '                        first_name: name.split(" ")[0],\n'
    '                        role: "ADMIN",\n'
    '                        role_uuid: getRole === null || getRole === void 0 ? void 0 : getRole.uuid,\n'
    '                        last_name: (_e = name.split(" ")[1]) !== null && _e !== void 0 ? _e : "NA",\n'
    '                        phone: CommonHelper_1.default.sanitizePhoneNumber(phone),\n'
    '                        email,\n'
    '                        extension,\n'
    '                        company_uuid: _createCompany.uuid,\n'
    '                        site_uuid: _createSite.uuid,\n'
    '                        status: "ACTIVE",\n'
    '                        created_by: IUser_1.CreatedByEnum2.COMPANY,\n'
    '                        password,\n'
    '                    }, {\n'
    '                        returning: true,\n'
    '                    });'
)
SITE3_EXPECTED_COUNT = 1

EDIT_GROUPS = [
    (SHARED_OLD, SHARED_NEW, SHARED_EXPECTED_COUNT),
    (SITE3_OLD, SITE3_NEW, SITE3_EXPECTED_COUNT),
]


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def node_check(path):
    try:
        done = subprocess.run(["node", "--check", path], capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        return False, "node is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def do_check(root):
    path = os.path.join(root, EDITED_FILE)
    if not os.path.isfile(path):
        say("REFUSED", EDITED_FILE, "does not exist under", root)
        return 3
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        say("OK", "ALREADY APPLIED:", EDITED_FILE, "carries", MARKER)
        return 0
    now = md5(path)
    if now != EXPECTED_PRE:
        say("REFUSED", EDITED_FILE, "is md5", now, "expected", EXPECTED_PRE, "- not the file this patch was written for")
        return 3
    for old, _, expected in EDIT_GROUPS:
        found = text.count(old)
        if found != expected:
            say("REFUSED", "anchor found %d times, expected exactly %d:" % (found, expected), old[:60])
            return 3
    say("WOULD EDIT", EDITED_FILE, "md5", now, "(3 sites: 2 shared + 1 unique)")
    say("CHECK ONLY: nothing written.")
    return 0


def do_apply(root):
    rc = do_check(root)
    if rc != 0:
        return rc
    path = os.path.join(root, EDITED_FILE)
    text = open(path, encoding="utf8").read()
    if MARKER in text:
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-%s-%s" % (MARKER, stamp)
    shutil.copy2(path, backup)
    out = text
    for old, new, expected in EDIT_GROUPS:
        for _ in range(expected):
            out = out.replace(old, new, 1)
    tmp = os.path.join(os.path.dirname(path), ".tmp-" + MARKER + "-AuthController.js")
    open(tmp, "w", encoding="utf8").write(out)
    ok, why = node_check(tmp)
    if not ok:
        os.remove(tmp)
        say("FAILED", "patched file does not parse:", why, "- nothing changed; backup", backup, "kept")
        return 4
    os.replace(tmp, path)
    shutil.copystat(backup, path)
    say("APPLIED", EDITED_FILE, EXPECTED_PRE, "->", md5(path), "(%s)" % why)
    say("BACKUP", backup)
    say("NOTE: mtime is preserved (shutil.copystat) - compare a restarted process's")
    say("`ps -o lstart=` against the moment of this apply, not the file's mtime.")
    say("NOTE: restart is `pm2 restart default-api`, by whoever applies this, never by this script.")
    return 0


def accept_md5_values():
    vals = []
    argv = sys.argv
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            vals.append(argv[i + 1].strip().lower())
    return vals


def do_rollback(root, apply_it):
    import glob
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
    trial = open(backup, encoding="utf8").read()
    for old, new, expected in EDIT_GROUPS:
        for _ in range(expected):
            trial = trial.replace(old, new, 1)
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
        raise SystemExit("usage: patch_signup_seed_settings.py <default-api/dist> [--apply] [--rollback] [--accept-md5 <md5>]...")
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
