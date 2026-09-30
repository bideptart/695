"""Bind every purchased DID to OUR inbound trunk, via DIDWW v3 directly.

Applied to the COMPILED dist on api2:
    dist/helpers/didHelper.js               (adds bindPurchasedDidToTrunk)
    dist/controllers/DID/DidController.js   (post-commit task calls it)

The problem
-----------
After a successful purchase the DID was left on whatever trunk DIDWW defaults
to. Verified at the carrier on 2026-09-07:

    16592427181  voice_in_trunk 284cde4d-...  "46lab Termination"   <- just bought
    19398148021  voice_in_trunk 30842888-...  "unified"             <- working
    15155814131  voice_in_trunk 30842888-...  "unified"             <- working

So inbound calls to a newly bought number never reach the platform. This also
explains the long-standing observation that the ucaas/unified trunk had no
numbers on it - nothing was ever being attached.

The post-commit task meant to do this:

    const orderstatus = await callDidwwRequestWholeSaleApi("did/order/status",
                                                           { order_id: data.order_id });
    if (orderstatus?.status === 200 && orderstatus?.data?.uuid)
        await addTrunkWholesale(orderstatus.data.uuid);

failed twice over at 13:22:24:
  1. `data.order_id` was undefined - the return-shape bug fixed by
     patch_did_order_return_contract.py.
  2. the in-house wholesale API answered 401 with
     { status: 401, ip_address: '142.93.121.121' } - an IP-allowlist rejection of
     api2's own address. Fixing (1) alone would still leave this failing.

Worse, the failure was silent in effect: it was caught and logged, the purchase
returned success, and nobody learned the number could not receive calls.

The fix
-------
Skip the in-house wholesale API entirely and talk to DIDWW v3, which is the
system of record for the trunk binding anyway. `addTrunk()` already does exactly
this - it PATCHes /v3/dids/{id} setting voice_in_trunk from DIDWW_VOICE_TRUNK
(currently 30842888-..., the "unified" trunk), plus capacity_pool and
shared_capacity_group when configured, and refuses to run if DIDWW_VOICE_TRUNK
is unset. It was hardened by another session earlier the same day. It was simply
never called from the purchase path.

`addTrunk` needs the DIDWW **did** id, which is NOT the available_did id we
ordered and is NOT in the order response. It is resolved from the number, which
the purchase path now has:

    GET /v3/dids?filter[number]=16592427181  -> did 367bbcca-...   (verified)

Digits only - `filter[number]=%2B1659...` returns 0 rows, so the leading "+" is
stripped.

An order can still be Pending for a moment after it is placed, so the DID may not
be listed instantly. The lookup retries 5 times at 2s rather than losing the
binding to that race. Every outcome is logged, and a failure to bind now says so
loudly instead of passing silently.

Structure note: the lookup lives in didHelper.js, not the controller, because
DidController has neither axios nor wwConfig in scope and DIDWW concerns belong
with the other DIDWW helpers. The controller gains no new imports.

NOT covered here
----------------
OUTBOUND. DIDWW returns 403 "Access for Customer is Denied" on
/v3/voice_out_trunks, so this account is inbound-only; there is no outbound trunk
to attach a DID to at DIDWW. Outbound termination is chosen per call by the rate
service (call-manager-api), not bound per number, and "46lab" appears nowhere in
any service's code. If a purchased number must additionally be registered with
46labs as a permitted ANI, that is a separate mechanism outside this repo and
needs its own change.

Usage
-----
    python3 patch_did_bind_trunk_v3.py --check [DIST_ROOT]
    python3 patch_did_bind_trunk_v3.py [DIST_ROOT]
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
APPLIED_MARKER = "bindPurchasedDidToTrunk"

HELPER_REL = "helpers/didHelper.js"
HELPER_OLD = '''exports.addTrunk = addTrunk;'''
HELPER_NEW = '''exports.addTrunk = addTrunk;
/**
 * Bind a freshly purchased number to OUR inbound trunk.
 *
 * addTrunk needs the DIDWW `did` id, which is neither the available_did id we
 * ordered nor present in the order response - so it is resolved from the number.
 * The order may still be Pending for a moment, hence the short retry: losing the
 * binding to that race leaves the number on the carrier's default trunk, where
 * inbound calls never reach us.
 */
const bindPurchasedDidToTrunk = (purchasedNumber) => __awaiter(void 0, void 0, void 0, function* () {
    const digits = String(purchasedNumber !== null && purchasedNumber !== void 0 ? purchasedNumber : "").replace(/\\D/g, "");
    if (!digits) {
        console.error("[trunk-bind] no number supplied; cannot bind a trunk");
        return null;
    }
    let didUniqueId = null;
    for (let attempt = 1; attempt <= 5 && !didUniqueId; attempt++) {
        try {
            // Digits only: filter[number]=%2B1... returns zero rows.
            const lookup = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}dids?filter[number]=${digits}`, { headers: exports.WW_HEADER });
            const rows = (lookup.data && lookup.data.data) || [];
            if (rows.length && rows[0].id) {
                didUniqueId = rows[0].id;
                break;
            }
        }
        catch (lookupError) {
            console.error(`[trunk-bind] lookup attempt ${attempt} failed for ${digits}: ${(lookupError && lookupError.message) ? lookupError.message : String(lookupError)}`);
        }
        if (!didUniqueId && attempt < 5) {
            yield new Promise((resolve) => setTimeout(resolve, 2000));
        }
    }
    if (!didUniqueId) {
        console.error(`[trunk-bind] FAILED: ${digits} could not be resolved to a DIDWW did after 5 attempts. The number stays on the carrier default trunk and will NOT receive inbound calls.`);
        return null;
    }
    try {
        yield (0, exports.addTrunk)(didUniqueId);
        console.log(`[trunk-bind] ${digits} -> did ${didUniqueId} bound to voice_in_trunk ${process.env.DIDWW_VOICE_TRUNK}`);
        return didUniqueId;
    }
    catch (bindError) {
        console.error(`[trunk-bind] FAILED to bind ${digits} (did ${didUniqueId}): ${bindError}. The number will NOT receive inbound calls.`);
        return null;
    }
});
exports.bindPurchasedDidToTrunk = bindPurchasedDidToTrunk;'''

CTRL_REL = "controllers/DID/DidController.js"
CTRL_OLD = '''                setImmediate(() => __awaiter(this, void 0, void 0, function* () {
                    try {
                        yield Promise.all(information.data.map((data) => __awaiter(this, void 0, void 0, function* () {
                            var _a;
                            const orderstatus = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)("did/order/status", { order_id: data.order_id });
                            if ((orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.status) === 200 && ((_a = orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.data) === null || _a === void 0 ? void 0 : _a.uuid)) {
                                yield (0, didHelper_1.addTrunkWholesale)(orderstatus.data.uuid);
                            }
                        })));
                    }
                    catch (e) {
                        console.error("Post-DID background task failed:", e);
                    }
                }));'''
CTRL_NEW = '''                setImmediate(() => __awaiter(this, void 0, void 0, function* () {
                    // Bind each purchased DID to our own inbound trunk.
                    //
                    // This used to ask the in-house wholesale API for the order status
                    // and then call addTrunkWholesale. On 2026-09-07 that failed twice
                    // over - data.order_id was undefined (a return-shape bug, since
                    // fixed) and the wholesale API answered 401 rejecting api2's own
                    // IP - so the DID was left on DIDWW's default trunk
                    // ("46lab Termination") and inbound calls never reached us.
                    //
                    // Go straight to DIDWW v3, which is the system of record for this
                    // binding. Each number is handled independently so one failure
                    // cannot take the others down with it.
                    try {
                        yield Promise.all(information.data.map((data) => __awaiter(this, void 0, void 0, function* () {
                            const purchasedNumber = (data && (data.didNumber || data.did_number)) || "";
                            yield (0, didHelper_1.bindPurchasedDidToTrunk)(purchasedNumber);
                        })));
                    }
                    catch (e) {
                        console.error("Post-DID background task failed:", e);
                    }
                }));'''

EDITS = [(HELPER_REL, HELPER_OLD, HELPER_NEW), (CTRL_REL, CTRL_OLD, CTRL_NEW)]


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT

    plan = []
    for rel, old, new in EDITS:
        path = os.path.join(dist_root, rel)
        if not os.path.exists(path):
            raise SystemExit("missing file: %s" % path)
        text = io.open(path, encoding="utf-8").read()
        if APPLIED_MARKER in text:
            print("SKIP  %s - already applied" % rel)
            continue
        count = text.count(old)
        if count != 1:
            raise SystemExit("%s: anchor matched %d times, expected 1 - aborted" % (rel, count))
        print("OK    %s - anchor matched once" % rel)
        plan.append((path, text, old, new))

    if check_only:
        print("\n--check: %d file(s) ready, nothing written" % len(plan))
        return

    for path, text, old, new in plan:
        io.open(path, "w", encoding="utf-8").write(text.replace(old, new))
        print("PATCHED %s" % path)

    if plan:
        print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
