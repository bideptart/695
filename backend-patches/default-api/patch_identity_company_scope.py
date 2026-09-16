#!/usr/bin/env python3
"""Numbers > Identities & addresses: scope the three lists to the company, and
make their search work at all.

WHAT IS WRONG (verified on production, 15 Sep 2026)

1. All three lists filter on `user_uuid` — the person who created the record —
   not on the company. A registered identity and its service address belong to
   the business, not to whichever admin happened to type them in: a second admin
   opens the page and sees nothing, and the admin who created them leaving the
   company hides them from everybody. The tables all carry `company_uuid`
   already (`identities`, `identity_address`, `did_address_verifications`), so
   nothing new is needed to scope them correctly.

2. The search box throws. Every one of the three queries searches a column
   called `name`, and not one of the three tables has such a column —
   `identities` keeps the person in an `identity` JSON document, `identity_
   address` keeps it in `address`, and the verification table has `did_number`.
   Typing in the search box raises "Unknown column 'name' in 'where clause'",
   which `catchErrors` turns into a 422. It has never been noticed because
   production has never held one of these rows, so nobody has had anything to
   search for.

WHAT THIS CHANGES

The three `where:` clauses in `identityList`, `identityAddressList` and
`didIdentityVerificationList`. Each becomes company-scoped and gets a search
term that matches a column that exists. The value is still bound by Sequelize
rather than interpolated, using the same `Sequelize.where(... , { [Op.like] })`
shape `releasedNumberListing` already uses in this codebase.

Nothing else is touched. The auth destructure (`const { uuid: user_uuid }`)
appears eleven times in this file for other handlers and is deliberately left
alone; `company_uuid` is read straight off `req.auth` at the point of use.

USAGE
    python3 patch_identity_company_scope.py --check  [--file PATH]
    python3 patch_identity_company_scope.py --write  [--file PATH]

Idempotent: a second --write reports "already applied" and changes nothing.
"""

import argparse
import hashlib
import pathlib
import shutil
import subprocess
import sys
import time

DEFAULT_FILE = "/var/www/prod/default-api/dist/controllers/Identity/IdentityController.js"

# The live file this patch was written against. A different digest means the
# file moved on and the patch must be re-read against it, not forced.
EXPECTED_MD5 = "916ac96fc2d4644d571548efbf4df8c1"

MARKER = "/*MCM_IDENTITY_COMPANY_SCOPE_V1*/"

# The one line, identical in all three handlers, in file order:
#   1. identityList              2. identityAddressList
#   3. didIdentityVerificationList
OLD = (
    "                    where: Object.assign(Object.assign({ user_uuid }, "
    "(filterUUID && { uuid: filterUUID })), (search && { name: "
    "{ [sequelize_1.Op.like]: `%${search}%` } })),"
)


def _scoped(search_clause: str) -> str:
    return (
        "                    " + MARKER + "where: Object.assign(Object.assign("
        "{ company_uuid: req.auth.company_uuid }, "
        "(filterUUID && { uuid: filterUUID })), (search && " + search_clause + ")),"
    )


def _like(expr_js: str) -> str:
    """A bound, case-insensitive LIKE against an arbitrary SQL expression."""
    return (
        "{ [sequelize_1.Op.and]: sequelize_1.Sequelize.where("
        + expr_js
        + ", { [sequelize_1.Op.like]: `%${String(search).toLowerCase()}%` }) }"
    )


# One replacement per occurrence, in file order. Each searches a column that
# actually exists on that handler's table.
NEW_IN_ORDER = [
    # identities: the person's details live in the `identity` JSON document.
    _scoped(_like('sequelize_1.Sequelize.literal("LOWER(CAST(`identity` AS CHAR))")')),
    # identity_address: likewise, in `address`.
    _scoped(_like('sequelize_1.Sequelize.literal("LOWER(CAST(`address` AS CHAR))")')),
    # did_address_verifications: a real column, so the plain form will do.
    _scoped(_like('sequelize_1.Sequelize.fn("LOWER", sequelize_1.Sequelize.col("did_number"))')),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=DEFAULT_FILE)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--write", action="store_true")
    ap.add_argument(
        "--allow-different-md5",
        action="store_true",
        help="proceed even if the target is not the file this was written against",
    )
    args = ap.parse_args()

    path = pathlib.Path(args.file)
    if not path.is_file():
        print(f"FAIL  no such file: {path}")
        return 2

    original = path.read_text(encoding="utf-8")
    digest = hashlib.md5(original.encode("utf-8")).hexdigest()

    if MARKER in original:
        print(f"OK    already applied ({path}); 0 files ready")
        return 0

    if digest != EXPECTED_MD5 and not args.allow_different_md5:
        print(f"FAIL  target md5 {digest} != expected {EXPECTED_MD5}")
        print("      The live file has changed since this patch was written.")
        print("      Re-read it and re-anchor rather than passing the override.")
        return 3

    count = original.count(OLD)
    if count != len(NEW_IN_ORDER):
        print(f"FAIL  expected {len(NEW_IN_ORDER)} occurrences of the where clause, found {count}")
        return 4

    patched = original
    for replacement in NEW_IN_ORDER:
        # Replace the first remaining occurrence each time, so the three
        # handlers get their own search column in file order.
        patched = patched.replace(OLD, replacement, 1)

    if patched.count("user_uuid }, (filterUUID") != 0:
        print("FAIL  a user-scoped list survived the patch")
        return 5

    if args.check:
        print(f"OK    {path}")
        print(f"      md5 {digest} matches; {count} occurrences ready to patch")
        print("      1 file ready")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_suffix(path.suffix + f".bak-identityscope-{stamp}")
    shutil.copy2(path, backup)
    path.write_text(patched, encoding="utf-8")

    probe = subprocess.run(
        ["node", "--check", str(path)], capture_output=True, text=True
    )
    if probe.returncode != 0:
        shutil.copy2(backup, path)
        print("FAIL  node --check rejected the patched file; rolled back")
        print(probe.stderr.strip())
        return 6

    print(f"OK    patched {path}")
    print(f"      backup {backup}")
    print(f"      md5 {digest} -> {hashlib.md5(patched.encode('utf-8')).hexdigest()}")
    print("      node --check passed")
    print("      pm2 reload default-api   (reload, not restart: 2-instance cluster)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
