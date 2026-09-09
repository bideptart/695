"""Let the order path resolve a DID that is currently RESERVED.

Applied to the COMPILED dist on api2:  dist/helpers/didHelper.js

    ORDERING: apply patch_did_error_unmask.py FIRST.
    This script refuses to run otherwise - it anchors on the unmasked catch
    block, and applying it to the old code would silently do nothing.

Why this exists
---------------
Proven against the live provider on 2026-09-07, with a control:

    b4e35131-...  reserved 12:31:34, ordered 12:31:37
                  GET /v3/available_dids/b4e35131  ->  404 Record not found
    227476cc-...  reserved 12:16:31, ordered 12:16:36
                  GET /v3/available_dids/227476cc  ->  200   (its hold had lapsed)

Same endpoint, same code, opposite results. The only difference is whether a
reservation is currently held: **DIDWW removes a reserved DID from
available_dids**, and `findDID` resolves the SKU by looking it up there. So
reserve-then-order was self-defeating, and every purchase failed.

This was harmless until 2026-09-07 ~10:45, because `reservation/general` was a
404 no-op until it was migrated to real v3 `did_reservations`. A no-op became a
real carrier hold, and the order path was never re-tested against it.

The fix
-------
On a 404 from available_dids, resolve the DID from its reservation instead. The
reservation carries the same SKU - verified live:

    GET did_reservations/{id}?include=available_did.did_group.stock_keeping_units
      -> 200, included: available_dids, did_groups, stock_keeping_units
      -> sku cf7b114f-133f-4723-b1b5-91e1751d0600  {monthly_price "0.7"}

Lookup is by DID id. Filter syntax verified against the live API:
    filter[available_did.id]=<id>   -> 200   (correct)
    filter[available_did_id]=<id>   -> 400 "Filter not allowed"

Shape of the returned object is unchanged ({id, sku, number}), so no caller
changes.

THE ONE UNVERIFIED STEP - read before applying
-----------------------------------------------
That DIDWW *accepts an order for a DID you hold a reservation on*, using
available_did_id + sku_id, is NOT proven here. Proving it costs a real order, so
it was not done. What IS proven is that ordering an UNRESERVED DID that way
works (wholesale_api_logs row 69, 11:18:11, mrc 6.6).

If DIDWW instead requires the order to reference the reservation, this patch
will surface a *different*, now-legible error rather than the old fake timeout -
which is exactly why the unmask patch goes first. Verify on the first real
purchase after applying, and be ready to roll back.

Note this patch is defence-in-depth, not the only fix. The frontend was changed
on 2026-09-07 12:53 to stop reserving on the buy path (unified.mycountrymobile.com,
asset index-B4YnQKS7.js), which removes the trigger. This patch matters for the
paths that still reserve - notably `reserveDidQuantity` - and for anything that
re-enables reserving later.

Usage
-----
    python3 patch_did_reserved_fallback.py --check [DIST_ROOT]
    python3 patch_did_reserved_fallback.py [DIST_ROOT]

DIST_ROOT defaults to /var/www/prod/default-api/dist
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "helpers/didHelper.js"

REQUIRES_MARKER = "DidLookupError"          # left by patch_did_error_unmask.py
APPLIED_MARKER = "reserved-DID fallback"    # left by this script

OLD = '''    }).catch(error => {
        // Reject with a real Error, never a bare string. A string primitive has
        // no `.message`, so every caller reading `error.message` silently got
        // undefined and fell back to a generic phrase - which is how the real
        // provider reason was being lost before it could be logged.
        if (error instanceof Error && error.name === "DidLookupError") {
            return Promise.reject(error);
        }
        const status = error && error.response ? error.response.status : undefined;'''

NEW = '''    }).catch(async (error) => {
        // Reject with a real Error, never a bare string. A string primitive has
        // no `.message`, so every caller reading `error.message` silently got
        // undefined and fell back to a generic phrase - which is how the real
        // provider reason was being lost before it could be logged.
        if (error instanceof Error && error.name === "DidLookupError") {
            return Promise.reject(error);
        }
        const status = error && error.response ? error.response.status : undefined;
        // reserved-DID fallback: a 404 here almost always means the DID is
        // currently reserved - DIDWW removes a reserved DID from available_dids.
        // The reservation carries the same SKU, so resolve it from there rather
        // than failing the order. Verified live 2026-09-07.
        if (status === 404) {
            try {
                const resUrl = `${wwConfig_1.DID_WW_URL}did_reservations?filter[available_did.id]=${_id}&include=available_did.did_group.stock_keeping_units`;
                const resRsp = await axios_1.default.get(resUrl, { headers: exports.WW_HEADER });
                const resRows = (resRsp.data && resRsp.data.data) || [];
                const resInc = (resRsp.data && resRsp.data.included) || [];
                if (resRows.length) {
                    const skuObj = resInc.find((x) => x && x.type === "stock_keeping_units");
                    const didObj = resInc.find((x) => x && x.type === "available_dids" && x.id === _id);
                    if (skuObj && skuObj.id) {
                        console.log(`[findDID] ${_id} is reserved; SKU resolved from reservation ${resRows[0].id}`);
                        return Promise.resolve({
                            id: _id,
                            sku: skuObj.id,
                            number: (didObj && didObj.attributes && didObj.attributes.number) || "",
                        });
                    }
                }
                console.error(`[findDID] ${_id} not in available_dids and no usable reservation found (rows=${resRows.length})`);
            }
            catch (resErr) {
                // Fall through to the error below - the 404 is still the real
                // story, and the unmasked message will now say so.
                console.error(`[findDID] reservation fallback failed for ${_id}: ${(resErr && resErr.message) ? resErr.message : String(resErr)}`);
            }
        }'''


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT
    path = os.path.join(dist_root, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)

    text = io.open(path, encoding="utf-8").read()

    if REQUIRES_MARKER not in text:
        raise SystemExit(
            "REFUSING: patch_did_error_unmask.py has not been applied to this file.\n"
            "          Apply it first - this patch anchors on the unmasked catch block."
        )

    if APPLIED_MARKER in text:
        print("SKIP  %s - already applied" % TARGET_REL)
        return

    count = text.count(OLD)
    if count != 1:
        raise SystemExit("anchor matched %d times, expected exactly 1 - aborted" % count)

    print("OK    %s - anchor matched once" % TARGET_REL)
    if check_only:
        print("\n--check: ready to patch, nothing written")
        return

    io.open(path, "w", encoding="utf-8").write(text.replace(OLD, NEW))
    print("PATCHED %s" % path)
    print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
