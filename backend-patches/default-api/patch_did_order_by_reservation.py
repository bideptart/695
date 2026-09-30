#!/usr/bin/env python3
"""Order a RESERVED DID by naming the reservation, not the available_did.

Applied to the COMPILED dist on the runtime host (121 / api2):
    dist/helpers/didHelper.js
    dist/controllers/DID/DidwwControllerOwn.js

    ORDERING: apply patch_did_error_unmask.py and patch_did_reserved_fallback.py
    FIRST. This script anchors on the reservation fallback that the second one
    adds, and refuses to run if it is not there.

Why this exists
---------------
patch_did_reserved_fallback.py taught `findDID` to resolve a reserved DID's
SKU from its reservation, and left one step unverified: whether DIDWW accepts an
order for a reserved DID using `available_did_id`. It does not. Measured in
wholesale_api_logs rows 86/87/88 (08-Sep, 10-Sep 09:49:23, 10-Sep 11:24:33):
each order came right after a "[findDID] ... is reserved" line and DIDWW
answered

    422  items/0/available_did_id - is invalid

A reserved DID is gone from available_dids, so the id is "invalid" for that
field. DIDWW v3 (create-order, docs dated 2026-04-16) says a reserved number is
ordered with {did_reservation_id, sku_id} instead.

The fix
-------
1. didHelper `findDID`: the reservation fallback also returns
   `reservation_id` alongside {id, sku, number}. Callers that ignore it are
   unaffected.
2. DidwwControllerOwn `createOrderInternal`: when the resolved DID carries a
   reservation_id, the order item is {did_reservation_id, sku_id}; otherwise it
   is {available_did_id, sku_id} exactly as before.

Applied live by the runtime session on 2026-09-11 08:04:40 UTC with Pablo's
direct approval ("Apply + one test purchase"). Resulting live md5s:
    helpers/didHelper.js                 febe7f87c07f567082bcfefa63ea991c
    controllers/DID/DidwwControllerOwn.js 4a4b319afe1f09ca83d72cf621c9f3ca
This script reproduces those bytes from the pre-patch backups
(*.bak-orderbyreservation-20260911-080440) - verified on 215 the same morning.
The raw diff is beside this file: did-order-by-reservation.diff.

NOT YET PROVEN END-TO-END: the website stopped reserving before ordering on
07-Sep (signup) and 11-Sep (Add Number), so a website purchase exercises the
unchanged available_did_id branch. The reservation branch is only reached by
paths that still reserve first - the assign-number screens and
reserveDidQuantity - and by a re-enabled reserve step. Watch the first order
that logs "[findDID] ... is reserved" after this is applied.

Usage
-----
    python3 patch_did_order_by_reservation.py --check [DIST_ROOT]
    python3 patch_did_order_by_reservation.py [DIST_ROOT]

DIST_ROOT defaults to /var/www/prod/default-api/dist
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"

HELPER_REL = "helpers/didHelper.js"
HELPER_REQUIRES = "reserved-DID fallback"     # left by patch_did_reserved_fallback.py
HELPER_APPLIED = "reservation_id: resRows[0].id"
HELPER_OLD = '''                            number: (didObj && didObj.attributes && didObj.attributes.number) || "",
                        });'''
HELPER_NEW = '''                            number: (didObj && didObj.attributes && didObj.attributes.number) || "",
                            // A reserved DID is gone from available_dids, so DIDWW rejects
                            // available_did_id for it (422 "is invalid", 08-Sep, 10-Sep x2).
                            // The order must name the reservation instead.
                            reservation_id: resRows[0].id,
                        });'''

CTRL_REL = "controllers/DID/DidwwControllerOwn.js"
CTRL_APPLIED = "did_reservation_id: found.reservation_id"
CTRL_OLD = '''                        attributes: { available_did_id: wantedId, sku_id: found.sku },'''
CTRL_NEW = '''                        // DIDWW v3 did_order_items: {available_did_id, sku_id} for a free
                        // number, {did_reservation_id, sku_id} for a reserved one.
                        attributes: found.reservation_id
                            ? { did_reservation_id: found.reservation_id, sku_id: found.sku }
                            : { available_did_id: wantedId, sku_id: found.sku },'''


def load(dist_root, rel):
    path = os.path.join(dist_root, rel)
    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)
    return path, io.open(path, encoding="utf-8").read()


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT

    hpath, htext = load(dist_root, HELPER_REL)
    cpath, ctext = load(dist_root, CTRL_REL)

    if HELPER_REQUIRES not in htext:
        raise SystemExit(
            "REFUSING: patch_did_reserved_fallback.py has not been applied to %s.\n"
            "          Apply patch_did_error_unmask.py then patch_did_reserved_fallback.py first."
            % HELPER_REL
        )

    plan = []
    for rel, path, text, applied, old, new in (
        (HELPER_REL, hpath, htext, HELPER_APPLIED, HELPER_OLD, HELPER_NEW),
        (CTRL_REL, cpath, ctext, CTRL_APPLIED, CTRL_OLD, CTRL_NEW),
    ):
        if applied in text:
            print("SKIP  %s - already applied" % rel)
            continue
        count = text.count(old)
        if count != 1:
            raise SystemExit("%s: anchor matched %d times, expected exactly 1 - aborted, nothing written" % (rel, count))
        print("OK    %s - anchor matched once" % rel)
        plan.append((path, text, old, new))

    if check_only:
        print("\n--check: %d file(s) would be patched, nothing written" % len(plan))
        return

    for path, text, old, new in plan:
        io.open(path, "w", encoding="utf-8").write(text.replace(old, new))
        print("PATCHED %s" % path)

    if plan:
        print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
