#!/usr/bin/env python3
"""Owner decision D-2: a colleague may not see or change another person's CRM integration.

WHAT IS ACTUALLY WRONG, and it is narrower and sharper than the sheet implied.

Read from the RUNNING bundle on 181 (`reliablesite`),
/var/www/prod/crm-integration-api/dist/src/index.js, 20 September 2026. Every
read path is ALREADY private, which is why this patch touches none of them:

    CRMRepository.isConnected     $match: { userId: userData.userUuid }
    CRMRepository.settingsGet     { companyId, createdById, type }
    CRMRepository.settingsGetAll  { companyId, createdById }
    CRMRepository.disconnect      { companyId, userId, type }

There is exactly ONE hole, and it is a write:

    static async settings(requestData, userData) {
        const { settings, type, id } = requestData;
        if (id) {
            const crmSettingsExist = await CRMModel.findOne({
                _id: new mongoose.Types.ObjectId(id),
                type,                                   <-- and NOTHING else
            });
            ...
            const crmSettings = await CRMModel.findOneAndUpdate({
                _id: new mongoose.Types.ObjectId(id),
                type,                                   <-- and NOTHING else
            }, { $set: { settings, type } }, ...)

`POST /api/crm/settings` (routes/api.ts:180, behind CRMAuth) therefore lets ANY
signed-in caller overwrite the settings of ANY integration whose `_id` they hold
-- another person's, and another COMPANY's, because neither `companyId` nor
`createdById` is in either filter. The frontend hands that id straight back:
src/pages/integration/crm/configration/index.tsx:103 posts
`id: getCRMSettingData?.crmSettings?._id`.

Live registry on 181 at the time of writing: 10 `crm_integrations` rows across 3
companies, and company `comp-test-1` alone has 4 rows created by 2 different
people -- so the cross-person case is not hypothetical on this platform.

THE FIX: put the owner back into both filters.

    companyId:   userData.companyUuid
    createdById: userData.userUuid

An integration belonging to somebody else then simply is not found, and the
handler's OWN existing 404 -- "CRM settings record not found with given id." --
answers. No new error path, no new status code, no new message to translate, and
nothing for a caller to distinguish "not yours" from "not there", which is the
answer you want to give anyway.

These are the same two keys `settingsGet` already filters on, so a person can
always still reach everything they can already see. Nobody loses access to their
own integration.

RELATIONSHIP TO THE OTHER CRM PATCH IN FLIGHT
Lane E's `patch_integration_health.py` adds `expires_at`, `last_synced_at` and
`token_expired` to the `$project` inside `isConnected`. That is a DIFFERENT
function in the same bundle and this patch does not touch it. The two are
order-independent: each verifies its own anchors and each is idempotent, so
applying them in either order, or re-applying either one, is safe. This patch
deliberately does NOT touch `isConnected`'s `$match` on `userId`, for the same
reason lane E left it alone -- `is_connected` has a second reader in the AI
knowledge-base source list, which is someone else's lane.

USAGE -- `--check` IS THE DEFAULT (board P0-21).

    python3 patch_crm_owner_scope.py            # report only, writes nothing
    python3 patch_crm_owner_scope.py --apply    # back up, patch, node --check

Re-running with --apply prints ALREADY APPLIED and leaves the md5 unchanged.
"""

import argparse
import hashlib
import io
import os
import re
import shutil
import subprocess
import sys
import time

TARGET = "/var/www/prod/crm-integration-api/dist/src/index.js"

MARKER = "MCM_CRM_OWNER_SCOPE_V1"

# THE PIN - RC2 phase 4. This patcher carried no md5 pin at all, so it would
# have edited whatever bundle it was pointed at, as long as the control string
# was in it.
#
# Both md5s were MEASURED on host 215, by running the real patchers against a
# copy of the bytes read read-only from 181 on 21 September 2026. This package
# and `patch_integration_health.py` are order-independent, and that is not a
# claim here: BOTH orders were run and both land on the same final md5
# (7100483292c41b67ca66a020a664300d), so both starting positions are named.
# There is no successor that could put this file somewhere else, so an md5 in
# neither set can only be DRIFT. It is REFUSED with exit code 3.
EXPECTED_MD5 = {
    "7039913a66eff03573243950c20b8c16": "live on 181, nothing applied",
    "e3fcad32bbc81fc2a04d3fc0c1de2402": "after patch_integration_health.py",
}

# The scope keys, written as they must appear INSIDE the eval-string: the bundle
# stores newlines as the two characters backslash + n, so the replacement does
# too. Getting this wrong produces a file that parses but whose source map and
# line numbers are nonsense, which is why node --check alone is not the only gate.
NL = "\\n"
IND = " " * 16

SCOPE = (
    NL + IND + "companyId: userData.companyUuid, /* " + MARKER + " */"
    + NL + IND + "createdById: userData.userUuid,"
)

# Two anchors, both ASCII. They stop before the `// <emoji> Use _id` comment that
# follows `ObjectId(id),` in the live bytes, so nothing here depends on how that
# comment's encoding survives a copy. `[^\\]{0,48}` spans the comment without
# being able to run past the end of the line, because a line ending is a
# backslash.
FIND_ONE = re.compile(
    r"(const crmSettingsExist = await CRMModel_1\.CRMModel\.findOne\(\{"
    r"\\n\s+_id: new mongoose_1\.default\.Types\.ObjectId\(id\),"
    r"[^\\]{0,48}"
    r"\\n\s+type,)"
)

FIND_AND_UPDATE = re.compile(
    r"(const crmSettings = await CRMModel_1\.CRMModel\.findOneAndUpdate\(\{"
    r"\\n\s+_id: new mongoose_1\.default\.Types\.ObjectId\(id\),"
    r"[^\\]{0,48}"
    r"\\n\s+type,)"
)

# A string we know is in the file, so a zero from the anchors above can be told
# apart from "this is not the file I think it is".
CONTROL = "CRM settings record not found with given id."


def md5(path):
    with io.open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with io.open(path, encoding="utf-8") as handle:
        return handle.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="actually write. Without it this reports and changes nothing.",
    )
    parser.add_argument("--target", default=TARGET)
    args = parser.parse_args()

    target = args.target
    if not os.path.isfile(target):
        print("MISSING: %s" % target)
        return 2

    before_md5 = md5(target)
    source = read(target)

    print("target : %s" % target)
    print("md5    : %s" % before_md5)
    print("bytes  : %d" % len(source.encode("utf-8")))

    # Control first. A zero from the anchors means nothing until the same read
    # finds something known to be there.
    control_hits = source.count(CONTROL)
    print("control: %d occurrence(s) of the 404 message" % control_hits)
    if control_hits < 1:
        print("REFUSING: the control string is absent, so this is not the file "
              "this patch was written against. Nothing was changed.")
        return 3

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present)" % MARKER)
        print("md5 unchanged: %s" % md5(target))
        return 0

    # THE PIN, before the anchors are even looked at.
    if before_md5 not in EXPECTED_MD5:
        print("REFUSING: md5 %s is in neither position this patcher knows:" % before_md5)
        for known, why in EXPECTED_MD5.items():
            print("            %s  %s" % (known, why))
        print("          This is DRIFT, not an ORDERING mistake: this package and")
        print("          patch_integration_health.py are order-independent and BOTH")
        print("          of their starting positions are named above.")
        print("          Re-read the live bundle, re-cut the anchors, and add the new")
        print("          position BY NAME. Never add an md5 you cannot account for.")
        print("          Nothing was changed.")
        return 3
    print("position: %s" % EXPECTED_MD5[before_md5])

    find_one_hits = len(FIND_ONE.findall(source))
    update_hits = len(FIND_AND_UPDATE.findall(source))
    print("anchor findOne          : %d" % find_one_hits)
    print("anchor findOneAndUpdate : %d" % update_hits)

    if find_one_hits != 1 or update_hits != 1:
        print("REFUSING: expected exactly one of each anchor. Nothing was changed.")
        return 4

    patched = FIND_ONE.sub(lambda m: m.group(1) + SCOPE, source, count=1)
    patched = FIND_AND_UPDATE.sub(lambda m: m.group(1) + SCOPE, patched, count=1)

    if patched == source:
        print("REFUSING: substitution produced no change. Nothing was changed.")
        return 5

    added = len(patched.encode("utf-8")) - len(source.encode("utf-8"))
    print("would add: %d bytes, 4 lines, across 2 filters" % added)

    if not args.apply:
        print("")
        print("CHECK ONLY. Nothing was written. Re-run with --apply to patch.")
        return 0

    # Back up in the SAME operation that writes.
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-crmownerscope-%s" % (target, stamp)
    shutil.copy2(target, backup)
    print("backup : %s" % backup)

    # The temporary name MUST end in .js. `node --check` resolves the module
    # format from the extension and refuses anything else outright, so a
    # temp file called `.mcm-tmp` fails the syntax gate for a reason that has
    # nothing to do with the syntax -- which reads, from the outside, exactly
    # like a broken patch.
    tmp = target + ".mcm-tmp.js"
    with io.open(tmp, "w", encoding="utf-8") as handle:
        handle.write(patched)

    check = subprocess.call(["node", "--check", tmp])
    if check != 0:
        os.remove(tmp)
        print("REFUSING: node --check failed on the patched file. "
              "The live file is untouched and the backup is at %s" % backup)
        return 6
    print("node --check: OK")

    os.replace(tmp, target)
    print("md5 before : %s" % before_md5)
    print("md5 after  : %s" % md5(target))
    print("")
    print("APPLIED. The service must be restarted to run it:")
    print("    pm2 restart crm-integration-api")
    print("A patch on disk is not a patch in the running process.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
