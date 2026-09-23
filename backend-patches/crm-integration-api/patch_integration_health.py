#!/usr/bin/env python3
"""The Integration screen can tell whether a CRM link still works.

WHAT IS WRONG TODAY
-------------------
`crm-integration-api`'s `CRMRepository.isConnected` answers the Integration
screen's only question with a literal:

    { $match:   { userId: userData.userUuid } },
    { $group:   { _id: "$type" } },
    { $project: { _id: 0,
                  is_connected:  { $literal: true },
                  is_integrated: { $literal: true },
                  type: "$_id" } }

`is_connected` is `true` the moment a token row exists. Nothing reads
`expiredAt`, nothing reads `lastSyncedAt`, nothing asks the provider. Measured
on 104.194.8.181 ("reliablesite") on 20 Sep 2026 against the live `crm_tokens`
collection: the ZOHO token expired 2026-09-19T01:10:01.796Z and the HUBSPOT
token expired 2026-09-19T10:54:52.141Z, and both still answer
`is_connected: true`. Two customers' screens said "Connected" for a CRM that
had stopped working the day before, and the screen had no field to read that
would have told it otherwise.

WHAT THIS PATCH DOES, AND WHAT IT DELIBERATELY DOES NOT
--------------------------------------------------------
It is purely ADDITIVE. `is_connected` and `is_integrated` keep their exact
present values for every row. Three fields are added beside them:

    expires_at      the token's expiredAt
    last_synced_at  the token's lastSyncedAt
    token_expired   true when expiredAt is in the past

The tempting change - making `is_connected` false once the token expires - is
NOT made, and that is the point of this patch rather than an omission. Besides
the Integration screen, `is_connected` has a second reader:
`src/pages/admin-settings/knowledge-base/crm-options.ts:35` filters the AI
knowledge-base source list on `item?.is_connected === true`. AI is the owner's
lane. Redefining that field would silently change which sources an AI knowledge
base offers, in someone else's feature, as a side effect of a badge on a
different screen. This is the CC-13 lesson applied: establish who reads a value
before you change what it means.

The `$match` on `userId` is likewise left alone. Widening it to `companyId`
would change who can see a colleague's integration - a decision about the
product, not an implementation choice - and it is written up as an open
question in docs/SHEET-LANE-E-CHANNELS-2026-09-20.md rather than taken here.

USAGE
-----
    python3 patch_integration_health.py                       # --check (default)
    python3 patch_integration_health.py --apply
    python3 patch_integration_health.py --apply --path /some/other/file.js

`--check` is the default and writes nothing (board P0-21). `--apply` takes a
timestamped backup in the same operation that writes, and refuses to leave a
file that `node --check` rejects. Re-running prints ALREADY APPLIED and leaves
the file byte-for-byte unchanged; the md5 printed before and after proves it.

The same script patches the TypeScript source twin - pass the .ts path and it
picks the unescaped anchor automatically:

    python3 patch_integration_health.py --apply \
        --path /home/ucaas/UCAAS/mcm-repos/crm-integration-api/src/repositories/CRMRepository.ts
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/crm-integration-api/dist/src/index.js"

MARKER = "token_expired"

# THE PIN - RC2 phase 4. This patcher carried no md5 pin, so it would have
# edited whatever bundle it was pointed at. Both md5s were MEASURED on host 215
# by running the real patchers against a copy of the bytes read read-only from
# 181 on 21 September 2026. This package and `patch_crm_owner_scope.py` are
# order-independent, and that is measured rather than claimed: both orders were
# run and both land on 7100483292c41b67ca66a020a664300d.
#
# It applies to the compiled BUNDLE only. The same patcher also edits the `.ts`
# source twin, which has no live md5 to pin and is recognised by its extension.
EXPECTED_MD5 = {
    "7039913a66eff03573243950c20b8c16": "live on 181, nothing applied",
    "19220599d969393feb522ba5621e6c12": "after patch_crm_owner_scope.py",
}

# ---------------------------------------------------------------------------
# The two anchors. Both are live bytes, copied out of the running artefacts on
# 181 and out of the source on 215 - not retyped from memory.
#
# The dist bundle is webpack's `eval("...")` devtool output, so the module's
# source lives inside a double-quoted JavaScript string: every newline is the
# two characters \n and every quote is \". The source twin is ordinary
# TypeScript. Hence two spellings of the same edit.
# ---------------------------------------------------------------------------

DIST_OLD = (
    '{ $group: { _id: \\"$type\\" } },\\n'
    "                {\\n"
    "                    $project: {\\n"
    "                        _id: 0,\\n"
    "                        is_connected: { $literal: true },\\n"
    "                        is_integrated: { $literal: true },\\n"
    '                        type: \\"$_id\\",\\n'
    "                    },\\n"
    "                },\\n"
)

DIST_NEW = (
    '{ $group: { _id: \\"$type\\", expiredAt: { $max: \\"$expiredAt\\" }, '
    'lastSyncedAt: { $max: \\"$lastSyncedAt\\" } } },\\n'
    "                {\\n"
    "                    $project: {\\n"
    "                        _id: 0,\\n"
    "                        is_connected: { $literal: true },\\n"
    "                        is_integrated: { $literal: true },\\n"
    '                        type: \\"$_id\\",\\n'
    '                        expires_at: \\"$expiredAt\\",\\n'
    '                        last_synced_at: \\"$lastSyncedAt\\",\\n'
    "                        token_expired: { $cond: [{ $and: "
    '[{ $ne: [\\"$expiredAt\\", null] }, { $lt: [\\"$expiredAt\\", \\"$$NOW\\"] }] }, '
    "true, false] },\\n"
    "                    },\\n"
    "                },\\n"
)

SRC_OLD = (
    '        { $group: { _id: "$type" } },\n'
    "        {\n"
    "          $project: {\n"
    "            _id: 0,\n"
    "            is_connected: { $literal: true },\n"
    "            is_integrated: { $literal: true },\n"
    '            type: "$_id",\n'
    "          },\n"
    "        },\n"
)

SRC_NEW = (
    "        /* Grouped with the token's own expiry so the screen can tell a live\n"
    "           link from a dead one. ADDITIVE ONLY: is_connected keeps the exact\n"
    "           meaning it has always had, because the AI knowledge-base source\n"
    "           filter reads it too (web-portal crm-options.ts:35). */\n"
    '        { $group: { _id: "$type", expiredAt: { $max: "$expiredAt" }, lastSyncedAt: { $max: "$lastSyncedAt" } } },\n'
    "        {\n"
    "          $project: {\n"
    "            _id: 0,\n"
    "            is_connected: { $literal: true },\n"
    "            is_integrated: { $literal: true },\n"
    '            type: "$_id",\n'
    '            expires_at: "$expiredAt",\n'
    '            last_synced_at: "$lastSyncedAt",\n'
    '            token_expired: { $cond: [{ $and: [{ $ne: ["$expiredAt", null] }, { $lt: ["$expiredAt", "$$NOW"] }] }, true, false] },\n'
    "          },\n"
    "        },\n"
)


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def main():
    parser = argparse.ArgumentParser(add_help=True)
    parser.add_argument("--path", default=DEFAULT_DIST)
    parser.add_argument("--apply", action="store_true",
                        help="write the change; without it the script only reports")
    parser.add_argument("--check", action="store_true",
                        help="the default; report only")
    args = parser.parse_args()

    path = args.path
    writing = args.apply and not args.check

    if not os.path.isfile(path):
        print("MISSING  %s" % path)
        return 2

    before_md5 = md5(path)
    with open(path, encoding="utf-8") as handle:
        text = handle.read()

    print("file      %s" % path)
    print("md5before %s" % before_md5)
    print("mode      %s" % ("APPLY" if writing else "CHECK (default; nothing will be written)"))

    if MARKER in text:
        print("ALREADY APPLIED  marker %r present; nothing to do" % MARKER)
        print("md5after  %s" % md5(path))
        print("unchanged %s" % (md5(path) == before_md5))
        return 0

    is_ts = path.endswith(".ts")
    # THE PIN, before the anchor is even looked at. The source twin has no live
    # md5 to pin, so only the compiled bundle is checked.
    if not is_ts and before_md5 not in EXPECTED_MD5:
        print("REFUSED   md5 %s is in neither position this patcher knows:" % before_md5)
        for known, why in EXPECTED_MD5.items():
            print("            %s  %s" % (known, why))
        print("          This is DRIFT, not an ORDERING mistake: this package and")
        print("          patch_crm_owner_scope.py are order-independent and BOTH of")
        print("          their starting positions are named above.")
        print("          Re-read the live bundle, re-cut the anchor, and add the new")
        print("          position BY NAME. Nothing was changed.")
        return 3
    if not is_ts:
        print("position  %s" % EXPECTED_MD5[before_md5])
    old, new, flavour = (SRC_OLD, SRC_NEW, "source") if is_ts else (DIST_OLD, DIST_NEW, "bundle")
    hits = text.count(old)
    print("anchor    %s flavour, %d occurrence(s) (1 required)" % (flavour, hits))
    if hits != 1:
        print("REFUSED   anchor did not match exactly once; the file is not what this patch was written against")
        return 3

    patched = text.replace(old, new, 1)
    if MARKER not in patched:
        print("REFUSED   replacement did not introduce the marker")
        return 4

    if not writing:
        print("WOULD APPLY  +%d bytes; re-run with --apply to write" % (len(patched) - len(text)))
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-integration-health-%s" % (path, stamp)
    # Back up and write in the same operation, so there is never a moment where
    # the file has been changed and no copy of the original exists.
    shutil.copy2(path, backup)
    # The temp file keeps a .js/.ts extension: `node --check` refuses to read a
    # file whose extension it does not recognise, and a refusal for that reason
    # would look exactly like a syntax error in the patch.
    suffix = ".ts" if is_ts else ".js"
    tmp = "%s.tmp-integration-health-%s%s" % (path, stamp, suffix)
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(patched)
    shutil.copystat(path, tmp)

    if not is_ts:
        check = subprocess.run([shutil.which("node") or "node", "--check", tmp],
                               capture_output=True, text=True)
        if check.returncode != 0:
            os.unlink(tmp)
            # The original was never touched, so its backup is noise. Remove it
            # rather than leave a copy that invites someone to "restore" from a
            # run that changed nothing.
            os.unlink(backup)
            print("REFUSED   node --check rejected the patched file; nothing was written")
            print(check.stderr.strip()[:500])
            return 5
        print("node      --check passed on the patched file")

    os.replace(tmp, path)
    after_md5 = md5(path)
    print("backup    %s" % backup)
    print("md5after  %s" % after_md5)
    print("APPLIED   %s -> %s" % (before_md5, after_md5))
    print("NOTE      pm2 restart crm-integration-api is a separate, owner-approved step")
    return 0


if __name__ == "__main__":
    sys.exit(main())
