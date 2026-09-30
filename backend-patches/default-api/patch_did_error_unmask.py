"""Stop the DID purchase path from lying about why it failed.

Applied to the COMPILED dist on api2:
    dist/helpers/didHelper.js
    dist/controllers/DID/DidwwControllerOwn.js
    dist/controllers/DID/DidController.js

Why this exists
---------------
Every failed number purchase reports "DID provider timeout. Please try again."
Nothing times out. On 2026-09-07, six consecutive failures were logged in
/var/www/prod/default-api/logs/requests-2026-09-07.log, and they returned in
180-394 ms:

    11:40:46.258  POST /api/did/buy-virtual-did
    11:40:46.652  422 {"message":"DID provider timeout. Please try again."}

For context: nginx on that box is already at proxy_read_timeout 120s, the axios
call on this path sets no timeout at all, and DIDWW answers in ~52 ms from that
host. There is no timeout anywhere near this failure. Raising one fixes nothing.

The word "timeout" is hardcoded. Three layers destroy the real reason:

  1. didHelper.findDID rejects with a bare STRING, not an Error.
  2. DidwwControllerOwn.extractProviderErrorMessage reads `.message` off that
     string. A string primitive has no `.message`, so it yields undefined and
     falls through to a generic fallback.
  3. DidController.buyVirtualDid catches with `catch (_g)` - the error is bound
     and DISCARDED - then returns the hardcoded "timeout" text.

The provider's actual error is written nowhere: not the log, not
wholesale_api_logs.error_message. That is why a 200 ms failure took two agents
and a database dig to explain.

What this patch does NOT change
-------------------------------
Nothing on the success path. No change to what is ordered, charged, reserved or
written to the database. Every edit is inside a failure branch. This is purely
an observability fix, deliberately shipped on its own so that the next failure
explains itself before anyone changes purchase behaviour.

The open diagnostic question it settles
---------------------------------------
findDID does GET available_dids/{id}. Reserving a DID appears to remove it from
available_dids, so reserve-then-order is self-defeating. The failure is either
a 404 on that GET, or a 200 whose `included` array is missing (making the
`for...of` throw a TypeError). Both currently produce the identical generic
message. After this patch they are distinguishable on sight:

    "... -> HTTP 404 {...}"                          <- reserved DID is gone
    "... returned 200 but no 'included' array ..."   <- SKU expansion missing

Known, deliberately NOT fixed here
----------------------------------
The same string-rejection defect appears SEVEN times in didHelper.js. Only
findDID - the one on the failing purchase path - is corrected. The other six
callers have not been checked for how they consume a rejection, and changing a
rejection from string to Error underneath an unexamined caller is exactly the
kind of silent behaviour change this patch is meant to avoid. Follow-up item.

Usage
-----
    python3 patch_did_error_unmask.py --check [DIST_ROOT]   # verify anchors only
    python3 patch_did_error_unmask.py [DIST_ROOT]           # apply

DIST_ROOT defaults to /var/www/prod/default-api/dist
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"


# ---------------------------------------------------------------- didHelper.js

HELPER_REL = "helpers/didHelper.js"
HELPER_MARKER = "DidLookupError"

HELPER_OLD = '''        let included = response.data.included;
        resp.id = id;
        resp.number = number;
        for (let element of included) {
            if (element.type === "stock_keeping_units") {
                resp.sku = element.id;
                break;
            }
        }
        return Promise.resolve(resp);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });'''

HELPER_NEW = '''        let included = response.data.included;
        resp.id = id;
        resp.number = number;
        // A 200 with no `included` array means the SKU expansion did not come
        // back, so the order cannot be composed. Name that case, instead of
        // letting `for...of` throw a bare TypeError that gets relabelled later.
        if (!Array.isArray(included)) {
            const missingInclude = new Error(`DIDWW GET available_dids/${_id} returned 200 but no 'included' array - cannot resolve SKU`);
            missingInclude.name = "DidLookupError";
            missingInclude.didId = _id;
            throw missingInclude;
        }
        for (let element of included) {
            if (element.type === "stock_keeping_units") {
                resp.sku = element.id;
                break;
            }
        }
        return Promise.resolve(resp);
    }).catch(error => {
        // Reject with a real Error, never a bare string. A string primitive has
        // no `.message`, so every caller reading `error.message` silently got
        // undefined and fell back to a generic phrase - which is how the real
        // provider reason was being lost before it could be logged.
        if (error instanceof Error && error.name === "DidLookupError") {
            return Promise.reject(error);
        }
        const status = error && error.response ? error.response.status : undefined;
        let body = "";
        try {
            if (error && error.response && error.response.data !== undefined) {
                body = JSON.stringify(error.response.data);
                if (body && body.length > 500) {
                    body = body.slice(0, 500) + "...";
                }
            }
        }
        catch (jsonErr) {
            body = "";
        }
        const detail = status
            ? `DIDWW GET available_dids/${_id} -> HTTP ${status}${body ? " " + body : ""}`
            : `DIDWW GET available_dids/${_id} -> ${(error && error.message) ? error.message : String(error)}`;
        const wrapped = new Error(detail);
        wrapped.name = "DidLookupError";
        wrapped.didId = _id;
        wrapped.didwwStatus = status;
        wrapped.didwwBody = body;
        return Promise.reject(wrapped);
    });'''


# ------------------------------------------------------- DidwwControllerOwn.js

OWN_REL = "controllers/DID/DidwwControllerOwn.js"
OWN_MARKER = "Some helpers reject with a bare string"

OWN_OLD = '''        if (!axios_1.default.isAxiosError(error)) {
            return String((_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : fallback).trim() || fallback;
        }'''

OWN_NEW = '''        if (typeof error === "string") {
            // Some helpers reject with a bare string. A string primitive has no
            // `.message`, so the branch below turned it into the generic
            // fallback and the provider's real reason was discarded here.
            return error.trim() || fallback;
        }
        if (!axios_1.default.isAxiosError(error)) {
            return String((_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : fallback).trim() || fallback;
        }'''


# ---------------------------------------------------------- DidController.js

CTRL_REL = "controllers/DID/DidController.js"
CTRL_MARKER = "[buyVirtualDid] order failed"

CTRL_OLD = '''                catch (_g) {
                    return _super.sendError.call(this, res, "DID provider timeout. Please try again.");
                }'''

CTRL_NEW = '''                catch (didOrderErr) {
                    // Was `catch (_g)`: the error was bound and DISCARDED, and every
                    // failure was relabelled "DID provider timeout" even though
                    // nothing timed out - observed failures returned in 180-394 ms.
                    // Log the real reason; give the caller a truthful message and a
                    // reference that ties their toast to this log line. The provider
                    // detail stays server-side rather than being shown to a customer.
                    const ref = `DID-${Date.now().toString(36)}`;
                    const detail = (didOrderErr && didOrderErr.message) ? String(didOrderErr.message) : String(didOrderErr);
                    const errName = (didOrderErr && didOrderErr.name) ? didOrderErr.name : typeof didOrderErr;
                    const errStatus = (didOrderErr && didOrderErr.didwwStatus !== undefined) ? didOrderErr.didwwStatus : "n/a";
                    console.error(`[buyVirtualDid] order failed ref=${ref} did_id=${JSON.stringify(did_id)} name=${errName} status=${errStatus} detail=${detail}`);
                    if (didOrderErr && didOrderErr.stack) {
                        console.error(`[buyVirtualDid] stack ref=${ref}\\n${didOrderErr.stack}`);
                    }
                    return _super.sendError.call(this, res, `We could not complete this number purchase (ref ${ref}). Please try again or choose another number.`);
                }'''


EDITS = [
    (HELPER_REL, HELPER_MARKER, HELPER_OLD, HELPER_NEW),
    (OWN_REL, OWN_MARKER, OWN_OLD, OWN_NEW),
    (CTRL_REL, CTRL_MARKER, CTRL_OLD, CTRL_NEW),
]


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT

    plan = []
    problems = []

    for rel, marker, old, new in EDITS:
        path = os.path.join(dist_root, rel)
        if not os.path.exists(path):
            problems.append("missing file: %s" % path)
            continue
        text = io.open(path, encoding="utf-8").read()
        if marker in text:
            print("SKIP  %s - already applied (marker %r present)" % (rel, marker))
            continue
        count = text.count(old)
        if count != 1:
            problems.append("%s: anchor matched %d times, expected exactly 1" % (rel, count))
            continue
        plan.append((path, rel, text, old, new))
        print("OK    %s - anchor matched once" % rel)

    if problems:
        for p in problems:
            print("FAIL  %s" % p, file=sys.stderr)
        raise SystemExit("aborted, nothing written")

    if check_only:
        print("\n--check: %d file(s) ready to patch, nothing written" % len(plan))
        return

    for path, rel, text, old, new in plan:
        io.open(path, "w", encoding="utf-8").write(text.replace(old, new))
        print("PATCHED %s" % path)

    print("\nDone. Restart is required for this to take effect:  pm2 reload default-api")


if __name__ == "__main__":
    main()
