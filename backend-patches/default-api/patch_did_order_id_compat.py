"""Keep `data[0].id` meaning the ORDER id, so claimIncludedNumber keeps working.

Applied to the COMPILED dist on api2:
    dist/controllers/DID/DidwwControllerOwn.js

    Apply AFTER patch_did_order_return_contract.py. This corrects that patch.

Why this exists - a regression introduced by the previous patch
---------------------------------------------------------------
patch_did_order_return_contract.py rebuilt createOrderInternal's `data` array
from the DIDs findDID resolved, and set each record's `id` to the AVAILABLE_DID
id. That was wrong: `createOrderInternal` has been returning the ORDER DOCUMENT
since the v3 migration, so `data[0].id` has meant the ORDER id, and a live
consumer depends on exactly that.

`claimIncludedNumber` in this same file (added 2026-09-07 by the AG1.2 work)
reads it explicitly, and its own comment says so:

    // createOrderInternal returns the ORDER document, not DID entries.
    const orderDoc = (orderResult.data || [])[0] || {};
    const placedOrderId = orderDoc.id || null;
    const lookup = await callDidwwGetRequest(`?filter[order.id]=${placedOrderId}`);

With `id` set to the available_did id, that filter would query
`filter[order.id]=<available_did_id>`, match nothing, leave `didEntries` empty
and record no DID - after the order had already been placed and charged. The
exact failure mode AG1.2 wrote that block to prevent.

The fix
-------
`id` goes back to meaning the order id - identical to what every consumer has
actually been receiving since the v3 migration, so this restores exact backwards
compatibility. The available_did id is still exposed, under its own honest name.

Net effect on each consumer:
  * claimIncludedNumber        - `.id` is the order id again. Restored.
  * CommonHelper.addDidNumber  - reads `data.id` as didUniqueId. Unchanged from
                                 what it has been receiving (the order id). No
                                 new regression; its own mismatch predates this.
  * DidController 295/522/1360 - read didNumber / order_id, which the previous
                                 patch added and this one leaves in place.
  * buyVirtualDid (1572)       - reads didNumber / order_id. Unaffected.

Usage
-----
    python3 patch_did_order_id_compat.py --check [DIST_ROOT]
    python3 patch_did_order_id_compat.py [DIST_ROOT]
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/DID/DidwwControllerOwn.js"
REQUIRES_MARKER = "resolvedDids"          # left by patch_did_order_return_contract.py
APPLIED_MARKER = "available_did_id: resolved.id"

OLD = '''                    return {
                        id: resolved.id,
                        didNumber: resolved.number,'''

NEW = '''                    return {
                        // The ORDER id. createOrderInternal has returned the order
                        // document since the v3 migration, so consumers - notably
                        // claimIncludedNumber, which filters DIDs by order.id - read
                        // `.id` as the order id. Keep that meaning.
                        id: orderId,
                        available_did_id: resolved.id,
                        didNumber: resolved.number,'''


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    path = os.path.join(args[0] if args else DIST_DEFAULT, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)
    text = io.open(path, encoding="utf-8").read()

    if REQUIRES_MARKER not in text:
        raise SystemExit(
            "REFUSING: patch_did_order_return_contract.py has not been applied.\n"
            "          This patch corrects that one and anchors on its output."
        )
    if APPLIED_MARKER in text:
        print("SKIP  %s - already applied" % TARGET_REL)
        return

    count = text.count(OLD)
    if count != 1:
        raise SystemExit("anchor matched %d times, expected 1 - aborted" % count)

    print("OK    %s - anchor matched once" % TARGET_REL)
    if check_only:
        print("\n--check: ready to patch, nothing written")
        return

    io.open(path, "w", encoding="utf-8").write(text.replace(OLD, NEW))
    print("PATCHED %s" % path)
    print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
