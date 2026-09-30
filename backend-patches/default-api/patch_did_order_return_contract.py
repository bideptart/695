"""Carry the purchased NUMBER back to the caller, so did_numbers stops saving blank rows.

Applied to the COMPILED dist on api2:
    dist/controllers/DID/DidwwControllerOwn.js   (createOrderInternal)

The bug, observed in production 2026-09-07 13:22
------------------------------------------------
A purchase SUCCEEDED end to end - DIDWW order 86804cd8-4e3b-4bb3-a837-6f38af23ff52,
status Completed, amount 0.7, DID 367bbcca-... number 16592427181 now owned on the
account - and the local row was written EMPTY:

    did_numbers id 37:  did_number ''   did_order_id NULL   did_city NULL

So the customer is billed by the carrier for a number the portal cannot show,
route or assign. It renders as "---" in All numbers.

Why
---
`createOrderInternal` returns the v3 ORDER DOCUMENT:

    const created = (response.data && response.data.data) || null;
    return { status: 200, data: created ? [created] : [], order: response.data };

but the caller, DidController.buyVirtualDid, reads PER-DID fields off each
element of `data`:

    const rawDidNumber = data.didNumber ?? data.did_number;
    did_order_id: data.order_id,
    did_country:  data.country ?? data.country_iso,
    did_state:    data.state,

A v3 order document has none of those. Its id is `data.id`, not `data.order_id`,
and - critically - **it contains no phone number at all**. Confirmed from the
stored response_payload (wholesale_api_logs id 85):

    {"data":{"id":"86804cd8-...","type":"orders","attributes":{
       "items":[{"attributes":{"mrc":"0.7","nrc":"0.0","did_group_id":"8b286ecf-..."}}],
       "amount":"0.7","status":"Pending","reference":"YYH-611783"}}}

No number, no available_did id echoed back. So every field the controller reads
resolved to undefined.

This was introduced by patch_create_order_v3.py, whose comment says it reshaped
the response "rather than loosening the check at the call site" - it satisfied
the caller's `information.data.length` GUARD but not the caller's FIELD SHAPE.

The fix
-------
The number is already in hand: `findDID(wantedId)` returns {id, sku, number} for
each DID in the loop immediately above, and that result is currently discarded
after its `sku` is read. Keep it, and return per-DID records the caller can read.

Also carried through, for the follow-up billing fix (nothing reads these yet, so
adding them changes no behaviour today):
    order_reference  - "YYH-611783", the carrier's human handle for support
    order_status     - "Pending" at creation; completes asynchronously
    monthly_price / setup_price - the real mrc/nrc, while the controller still
                       hardcodes monthly_cost 0 and setup_cost 0

NOT changed here, deliberately
------------------------------
* `did_country` / `did_state` still end up NULL - findDID does not return them,
  and widening it is a separate change. This is pre-existing behaviour on this
  path, not the reported bug.
* `monthly_cost` stays hardcoded 0 in the controller. Making the platform
  actually charge for a number is a billing decision, not a bug fix - it is
  Step 3 and needs sign-off, not a silent switch-on.
* Nothing about idempotency or write-ordering. That is Step 4.

Ordering: independent of the other two DID patches. Safe to apply before or
after them; it touches a different function.

Usage
-----
    python3 patch_did_order_return_contract.py --check [DIST_ROOT]
    python3 patch_did_order_return_contract.py [DIST_ROOT]
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/DID/DidwwControllerOwn.js"
APPLIED_MARKER = "resolvedDids"

LOOP_OLD = '''                const orderItems = [];
                for (const wantedId of wantedIds) {
                    const found = yield (0, didHelper_1.findDID)(wantedId);
                    if (!found || !found.sku) {
                        throw new Error("That number is no longer available. Please choose another.");
                    }
                    orderItems.push({
                        type: "did_order_items",
                        attributes: { available_did_id: wantedId, sku_id: found.sku },
                    });
                }'''

LOOP_NEW = '''                const orderItems = [];
                // Keep what findDID resolved. It carries the NUMBER, which the v3
                // order response does not return at all, and which the caller needs
                // to write a usable did_numbers row.
                const resolvedDids = [];
                for (const wantedId of wantedIds) {
                    const found = yield (0, didHelper_1.findDID)(wantedId);
                    if (!found || !found.sku) {
                        throw new Error("That number is no longer available. Please choose another.");
                    }
                    resolvedDids.push(found);
                    orderItems.push({
                        type: "did_order_items",
                        attributes: { available_did_id: wantedId, sku_id: found.sku },
                    });
                }'''

RETURN_OLD = '''                const created = (response.data && response.data.data) || null;
                return { status: 200, data: created ? [created] : [], order: response.data };'''

RETURN_NEW = '''                const created = (response.data && response.data.data) || null;
                // The caller reads PER-DID fields off each element of `data`
                // (didNumber, order_id, ...). Returning the order document itself
                // gave it none of them - no number, and `id` where it looks for
                // `order_id` - so every purchase wrote a blank did_numbers row.
                // Rebuild `data` from the DIDs findDID already resolved.
                const orderId = created && created.id ? created.id : null;
                const orderAttrs = (created && created.attributes) || {};
                const orderedItems = Array.isArray(orderAttrs.items) ? orderAttrs.items : [];
                const perDid = resolvedDids.map((resolved, idx) => {
                    const itemAttrs = (orderedItems[idx] && orderedItems[idx].attributes) || {};
                    const mrc = itemAttrs.mrc !== undefined && itemAttrs.mrc !== null
                        ? itemAttrs.mrc
                        : itemAttrs.monthly_price;
                    const nrc = itemAttrs.nrc !== undefined && itemAttrs.nrc !== null
                        ? itemAttrs.nrc
                        : itemAttrs.setup_price;
                    return {
                        id: resolved.id,
                        didNumber: resolved.number,
                        did_number: resolved.number,
                        sku_id: resolved.sku,
                        order_id: orderId,
                        // Not read by the caller yet - carried for the billing fix.
                        order_reference: orderAttrs.reference || null,
                        order_status: orderAttrs.status || null,
                        monthly_price: mrc !== undefined ? mrc : null,
                        setup_price: nrc !== undefined ? nrc : null,
                    };
                });
                console.log(`[createOrderInternal] order ${orderId || "(none)"} ref=${orderAttrs.reference || "-"} status=${orderAttrs.status || "-"} numbers=${perDid.map((d) => d.didNumber).join(",")}`);
                return { status: 200, data: perDid, order: response.data };'''

EDITS = [("order loop", LOOP_OLD, LOOP_NEW), ("return shape", RETURN_OLD, RETURN_NEW)]


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    path = os.path.join(args[0] if args else DIST_DEFAULT, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)

    text = io.open(path, encoding="utf-8").read()

    if APPLIED_MARKER in text:
        print("SKIP  %s - already applied" % TARGET_REL)
        return

    for label, old, _new in EDITS:
        count = text.count(old)
        if count != 1:
            raise SystemExit("%s anchor matched %d times, expected 1 - aborted" % (label, count))
        print("OK    %s anchor matched once" % label)

    if check_only:
        print("\n--check: ready to patch, nothing written")
        return

    for _label, old, new in EDITS:
        text = text.replace(old, new)
    io.open(path, "w", encoding="utf-8").write(text)
    print("PATCHED %s" % path)
    print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
