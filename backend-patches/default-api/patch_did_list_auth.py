"""U-34 - require a login for GET /api/did/list and GET /api/did/owned-list.

Applied to the COMPILED dist on 181 (104.194.8.181, hostname `reliablesite`):

    dist/routers/didRoute.js

This is an AUTHENTICATION fix: two routes answer the open internet with no
credential at all. It is NOT a tenant-scoping fix and NOT a permission change.
Nothing here alters who may do what once they are logged in.

WHAT THIS DOES NOT DUPLICATE
----------------------------
`security/lane-k-tenant-isolation-20260920` commit `11ad2592` covers
`DidController.release` and four sibling handlers - company scoping on
`did_numbers`. That is a different defect in a different file: those routes
already require a login and fail to check WHICH company the row belongs to.
These two routes require no login at all. Lane K's patch is not rebuilt here
and `DidController.js` is not touched by this file.

THE DEFECT - READ FROM THE RUNNING BYTES ON 181, 20 Sep 2026
-------------------------------------------------------------
Process `default-api` pid 3205044 started Sun 20 Sep 07:46:18 UTC (pm2 id 23,
listening on :3000). `dist/routers/didRoute.js` has mtime 14 Sep 14:10:45,
EARLIER than that start, so what is on disk is what is running.

    dist/routers/didRoute.js   md5 b6e56b547b736310cc0a9a8dc78c53cf   8616 bytes

    :25  get /list        catchErrors(list)    NO MIDDLEWARE
    :32  get /owned-list  catchErrors(owned)   NO MIDDLEWARE
    :52  get /pending-release  AuthMiddleware_1.default   PROTECTED
    :59  get /numbers          AuthMiddleware_1.default   PROTECTED

Measured from 215 against the public API, unauthenticated, 20 Sep 2026:

    GET https://api2.mycountrymobile.com/api/did/list             200  100703 bytes
    GET https://api2.mycountrymobile.com/api/did/owned-list       200  100703 bytes
    GET https://api2.mycountrymobile.com/api/did/numbers          401  "Authorization header missing"
    GET https://api2.mycountrymobile.com/api/did/pending-release  401  "Authorization header missing"
    GET https://api2.mycountrymobile.com/api/did/<invented>       404

The 401 siblings and the 404 are the controls. They sit on the identical
`/api/did` prefix and refuse correctly, so the 200 is a missing middleware and
not an artefact of how the router is mounted. `app.js:184` mounts didRoute at
`/api/did` exactly once; `/api/didw` is a DIFFERENT router (`didWRoute`,
`app.js:186`) and is not touched by this patch.

WHAT IT DISCLOSES - STATED PRECISELY, NOT INFLATED
---------------------------------------------------
Both routes return a byte-identical body (md5 9fddee932dfdd3806e3e82df05b109fc):
50 rows of `type: "dids"` whose attributes are exactly

    number, description, awaiting_registration, billing_cycles_count,
    channels_included_count, dedicated_channels_count, capacity_limit,
    blocked, terminated, expires_at, created_at

There is NO company_uuid, NO user_uuid, NO company_id, NO user_id and no
`tenant` substring anywhere in the payload - checked over the whole JSON blob,
not just the first row.

`DidwwController.list` (:246) and `.owned` (:183) both proxy straight to the
upstream provider at `DID_WW_URL + "dids"` using `WW_HEADER`, our own provider
account credential. Neither reads `req.auth`. So:

  * This is the UPSTREAM PROVIDER'S DID INVENTORY under our provider account.
    It is a real disclosure of that account's number list and billing state to
    anyone on the internet.
  * It is NOT a cross-tenant customer-data leak and must not be reported as
    one. No customer's own numbers are in this response.
  * Second effect worth naming: the routes are an open, unmetered proxy onto a
    paid upstream API using our credential, so a stranger can spend our
    provider quota and rate limit through us.

Because neither handler reads `req.auth`, adding the middleware cannot change
what a logged-in caller receives. The body is identical before and after for
anyone holding a token; only the anonymous case changes, from 200 to 401.

PREFLIGHT - WHO CALLS THESE ROUTES (this is what makes the fix safe to land)
------------------------------------------------------------------------------
The brief warned that a 401 here would break sign-up if sign-up calls /list
before it has a token. It does not. Measured, not assumed:

1. Repo `mycountrymobile-web` `src/`:        0 callers of either route.
   Control `api/did/numbers` -> 1 hit, so the search reaches the files.
2. All 28 repos under /home/ucaas/UCAAS/mcm-repos: 0 callers.
   The only near-miss is admin-portal's `admin/did/list`, a different prefix
   on a different router.
3. Every service under /var/www/prod and /opt on 181: 0 callers.
   Control: `grep -rl owned-list /var/www/prod` finds didRoute.js and its
   backups, so that zero is a real zero and not a broken search.
4. THE LIVE WEBSITE'S OWN JAVASCRIPT - the strongest evidence. Downloaded
   https://unified.mycountrymobile.com/ plus its entry bundle and all 425
   lazy-loaded chunks (17 MB, none empty) and counted literal occurrences:

        api/did/numbers               1     <- control
        api/did/city-list             1     <- control
        api/did/country-list-V2       1     <- control
        api/did/inventory/available   1     <- control, sign-up number picker
        api/didw/available            1     <- control, sign-up number picker
        api/did/pending-release       1     <- control
        api/numbers/list              1     <- control, replaced didw/list
        api/did/list                  0     <- TARGET
        api/did/owned-list            0     <- TARGET

   Seven controls found, both targets absent. The sign-up and number-purchase
   flows reach `/api/did/inventory/available`, `/api/didw/available`,
   `/api/did/city-list` and `/api/did/country-list-V2` - none of which this
   patch touches.

So full `auth` is correct and the signup-token guard the brief offered as a
fallback (`signupPurchaseAuth`) is NOT needed. That conditional is closed by
measurement.

DELIBERATELY LEFT ALONE
-----------------------
The same router leaves nine more GETs unauthenticated: /group-types,
/country-list, /country-list-V2, /region-list, /city-list, /area-list,
/prefixes, /available, /available-did. Those are the country/city/prefix
CATALOGUE that the sign-up picker must read before a token exists, and the
source twin says so in a comment at didRoute.ts:108-110 ("`available` is
deliberately open: sign-up has no token yet, and it only reads"). Four of them
are called by the live bundle. They are out of scope for this patch and are
recorded as a question for the owner, not changed under cover of a fix.

SAFETY
------
  * --check is the DEFAULT. Bare `python3 patch_did_list_auth.py` writes
    nothing.
  * --apply refuses unless BOTH anchors match exactly once each.
  * --apply writes the backup in the same operation as the edit, before it.
  * `node --check` runs on the result; a syntax failure restores the backup.
  * Idempotent: a second --apply detects the patched state and leaves the file
    byte-identical.
  * It does NOT restart, reload or deploy anything. pm2 is never invoked.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

TARGET = "/var/www/prod/default-api/dist/routers/didRoute.js"

# md5 of the file as it ran on 181 when this patch was written (20 Sep 2026).
# Informational: a mismatch warns but does not block, because the anchors are
# the real gate and an unrelated hot-patch elsewhere in the file is legitimate.
MD5_AS_READ = "b6e56b547b736310cc0a9a8dc78c53cf"

AUTH = "AuthMiddleware_1.default"

# (label, unpatched bytes, patched bytes)
EDITS = [
    (
        "GET /list",
        'didRoute.get("/list", (0, responseHelper_1.catchErrors)(list));',
        'didRoute.get("/list", %s, (0, responseHelper_1.catchErrors)(list));' % AUTH,
    ),
    (
        "GET /owned-list",
        'didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));',
        'didRoute.get("/owned-list", %s, (0, responseHelper_1.catchErrors)(owned));' % AUTH,
    ),
]

# Must still be present and untouched afterwards. If the file we are editing
# does not contain these, it is not the router we measured and we stop.
SENTINELS = [
    'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));',
    'didRoute.get("/numbers", %s, (0, responseHelper_1.catchErrors)(getDidNumbersCount));' % AUTH,
    'didRoute.get("/pending-release", %s, (0, responseHelper_1.catchErrors)(pendingRelease));' % AUTH,
]


def md5(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def classify(src):
    """Return ('clean'|'patched'|'mixed'|'unknown', notes) for the two edits."""
    states = []
    notes = []
    for label, old, new in EDITS:
        n_old, n_new = src.count(old), src.count(new)
        if n_new == 1 and n_old == 0:
            states.append("patched")
            notes.append("  %-16s ALREADY PATCHED  (auth present, 1 match)" % label)
        elif n_old == 1 and n_new == 0:
            states.append("clean")
            notes.append("  %-16s NEEDS PATCH      (unprotected, 1 match)" % label)
        else:
            states.append("unknown")
            notes.append(
                "  %-16s UNEXPECTED       (unpatched x%d, patched x%d)"
                % (label, n_old, n_new)
            )
    if all(s == "patched" for s in states):
        return "patched", notes
    if all(s == "clean" for s in states):
        return "clean", notes
    if any(s == "unknown" for s in states):
        return "unknown", notes
    return "mixed", notes


def check_sentinels(src):
    missing = [s for s in SENTINELS if src.count(s) != 1]
    return missing


def do_check(path):
    src = read(path)
    digest = md5(src)
    print("target : %s" % path)
    print("size   : %d bytes" % len(src.encode("utf-8")))
    print("md5    : %s%s" % (digest, "" if digest == MD5_AS_READ else "  (differs from the 20 Sep reading)"))
    print("")

    missing = check_sentinels(src)
    if missing:
        print("REFUSING: this does not look like the router we measured.")
        for m in missing:
            print("  missing or duplicated sentinel: %s" % m[:78])
        return 2

    state, notes = classify(src)
    for n in notes:
        print(n)
    print("")

    if state == "clean":
        print("STATE: UNPATCHED - both routes answer without a login.")
        print("Run with --apply to fix (it will back the file up first).")
        return 1
    if state == "patched":
        print("STATE: PATCHED - both routes already require a login.")
        print("Nothing to do. --apply would leave the file byte-identical.")
        return 0
    print("STATE: %s - refusing to touch it. Inspect by hand." % state.upper())
    return 2


def do_apply(path, tag):
    src = read(path)

    missing = check_sentinels(src)
    if missing:
        print("REFUSING: sentinel check failed; this is not the router we measured.")
        for m in missing:
            print("  %s" % m[:78])
        return 2

    state, notes = classify(src)
    for n in notes:
        print(n)
    print("")

    if state == "patched":
        print("Already patched. No write, no backup, no change. (idempotent)")
        return 0
    if state != "clean":
        print("REFUSING: state is %s, not a clean unpatched file." % state.upper())
        return 2

    out = src
    for label, old, new in EDITS:
        if out.count(old) != 1:
            print("REFUSING: anchor for %s no longer matches exactly once." % label)
            return 2
        out = out.replace(old, new, 1)

    # Backup first, in this same operation, before the target is touched.
    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    backup = "%s.bak-%s-%s" % (path, tag, stamp)
    shutil.copy2(path, backup)
    print("backup : %s" % backup)

    tmp = path + ".tmp-%d" % os.getpid()
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(out)
    shutil.copystat(path, tmp)
    os.replace(tmp, path)
    print("written: %s" % path)
    print("md5    : %s -> %s" % (md5(src), md5(out)))

    # Syntax gate. A broken router would take the whole API down on next start.
    probe = subprocess.run(
        ["node", "--check", path], capture_output=True, text=True
    )
    if probe.returncode != 0:
        shutil.copy2(backup, path)
        print("")
        print("node --check FAILED - backup restored, file is back as it was.")
        print(probe.stderr.strip()[:600])
        return 2
    print("node --check: OK")
    print("")
    print("Patched on disk. NOT reloaded. The running process still has the old")
    print("router until someone restarts default-api, which needs the owner's")
    print("approval. Rollback: rollback-did-list-auth.sh %s" % backup)
    return 0


def main():
    ap = argparse.ArgumentParser(
        description="Require a login on GET /api/did/list and /api/did/owned-list."
    )
    ap.add_argument("--apply", action="store_true",
                    help="actually write (default is check-only)")
    ap.add_argument("--target", default=TARGET, help="file to inspect or patch")
    ap.add_argument("--tag", default="didlistauth", help="backup filename tag")
    args = ap.parse_args()

    if not os.path.isfile(args.target):
        print("No such file: %s" % args.target)
        return 2

    if not args.apply:
        print("=== CHECK ONLY (default). Nothing will be written. ===")
        print("")
        return do_check(args.target)

    print("=== APPLY ===")
    print("")
    return do_apply(args.target, args.tag)


if __name__ == "__main__":
    sys.exit(main())
