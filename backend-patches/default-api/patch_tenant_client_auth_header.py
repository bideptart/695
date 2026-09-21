#!/usr/bin/env python3
"""SVC-AUTH-1 STEP 1 of 2 - default-api starts presenting the internal shared
secret when it calls tenant-api.

THIS STEP CHANGES NO BEHAVIOUR ON ITS OWN. It adds an outbound header.
tenant-api ignores headers it does not read, so after this step every call
behaves exactly as it does today. That is the point: it makes STEP 2 - where
tenant-api starts REQUIRING the header - safe to deploy.

ORDER IS NOT OPTIONAL
    1. this patch (default-api)   -> deploy, verify, watch
    2. patch_tenant_internal_auth.py (tenant-api) in report mode -> verify zero
       refusals in the log
    3. flip step 2 to enforce
Deploying step 2 first 401s every tenant-api call default-api makes: reports,
company settings, departments, contacts, IVR, greetings, voicemail actions,
coaching teams and screen recordings all stop, for every tenant, at once.

WHY THIS IS SMALL

The secret already exists, in both services, with the same value. Read live on
181, 20 Sep 2026 (md5 of the value, never the value):

    /var/www/prod/tenant-api/.env    PRIVATE_CALL_SECRET  md5 4ba642f1fd8a  len 259
    /var/www/prod/campaign-api/.env  PRIVATE_CALL_SECRET  md5 4ba642f1fd8a  len 259
    /var/www/prod/default-api/.env   PRIVATE_CALL_SECRET  md5 4ba642f1fd8a  len 259

campaign-api ALREADY does this, in DirectTenantApiService, for the two
/api/v1/internal/* routes that sit behind tenant-api's PrivateCallAuth:

    headers: { Authorization: `Bearer ${internalSecret}` }

So this patch does not invent a scheme. It extends the one already running in
production on this box to the other caller. No .env edit is needed.

WHAT IT TOUCHES - three files, three insertions

  services/TenantApiService.js        one axios instance, used by BOTH
                                      callTenantApi and callTenantApiMutiDB
  services/admin/TenantApiService.js  one axios instance
  helpers/tenantHelper.js             uses the default axios export, so its
                                      headers object is edited directly

The first two get a request interceptor on the module-local axios instance
rather than an edit at each call site. Fewer anchors, fewer ways to drift, and
it cannot miss a call site that is added later.

NOTE ON tenantHelper.js: it posts to `/api/tenant/${action}`, and tenant-api
mounts everything under `/api/v1`. There is no `/api/tenant/*` route in
tenant-api's router (grep count 0, control: 116 routes found under
`${this.path}` = `/api/v1`). Its single caller, controllers/Tenant/
TenantController.js:914, therefore always 404s. It is patched anyway so the
file is consistent, but it is dead and should get its own board row.

USAGE
    python3 patch_tenant_client_auth_header.py --check <dist dir>
    python3 patch_tenant_client_auth_header.py         <dist dir>

Idempotent: marker checked per file, anchors asserted, a second run prints
ALREADY APPLIED with unchanged md5s. Backs up each file in the same operation
that rewrites it.
"""

import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

MARKER = "MCM_TENANT_CLIENT_AUTH_V1"

AXIOS_ANCHOR = "const tenantApi = axios_1.default.create();\n"

INTERCEPTOR = """/*%s*/
/* SVC-AUTH-1 step 1: present the internal shared secret on every call to
   tenant-api. tenant-api's TenantAuthMiddleware trusts headers alone today, so
   step 2 makes it require this. campaign-api already sends exactly this header
   to tenant-api's /internal/* routes with the same secret; this is that scheme,
   extended to the other caller. Sending it changes nothing until step 2 ships.
   If the variable is absent the header is simply omitted - this step must never
   be the thing that breaks a call. */
tenantApi.interceptors.request.use((config) => {
    const mcmSecret = process.env.PRIVATE_CALL_SECRET;
    if (mcmSecret) {
        config.headers = Object.assign({}, config.headers, { Authorization: `Bearer ${mcmSecret}` });
    }
    return config;
});
""" % MARKER

HELPER_ANCHOR = """        const headers = {
            "X-DB-Name": db_name, // custom header for db_name
        };
"""

HELPER_REPLACEMENT = """        /*%s*/
        /* SVC-AUTH-1 step 1 - see services/TenantApiService.js. Omitted, not
           blank, when the variable is absent. */
        const headers = {
            "X-DB-Name": db_name, // custom header for db_name
        };
        if (process.env.PRIVATE_CALL_SECRET) {
            headers["Authorization"] = `Bearer ${process.env.PRIVATE_CALL_SECRET}`;
        }
""" % MARKER

# file -> (anchor, replacement, expected anchor count, a symbol that must exist)
TARGETS = {
    "services/TenantApiService.js": (
        AXIOS_ANCHOR, AXIOS_ANCHOR + INTERCEPTOR, 1,
        "TenantApiService.callTenantApiMutiDB",
    ),
    "services/admin/TenantApiService.js": (
        AXIOS_ANCHOR, AXIOS_ANCHOR + INTERCEPTOR, 1,
        "exports.TenantApiService",
    ),
    "helpers/tenantHelper.js": (
        HELPER_ANCHOR, HELPER_REPLACEMENT, 1,
        "exports.executeTenant",
    ),
}

# These must be unchanged in every file: the patch adds a header, it does not
# touch identity headers, URLs, or the circuit breaker.
INVARIANTS = [
    '"X-DB-Name"',
    "process.env.TENANT_PORT",
]


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def node_check_text(text):
    """node --check refuses a file whose name is not *.js, so the candidate is
    written to a scratch .js. Nothing is left beside the target."""
    scratch = tempfile.mkdtemp(prefix="tenantclientauth-")
    try:
        candidate = os.path.join(scratch, "candidate.js")
        with open(candidate, "w", encoding="utf-8") as handle:
            handle.write(text)
        result = subprocess.run(["node", "--check", candidate],
                                capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def rollback(root):
    """TWO PHASE. Phase one verifies every backup and every marker and writes
    nothing; phase two only runs if all of them verified. Restoring one file
    and refusing another leaves the header half sent, which is the 401 storm
    this package exists to avoid."""
    print("PHASE 1: verifying every backup before anything is touched")
    plan = []
    problems = 0
    for rel in TARGETS:
        path = root / rel
        if not path.is_file():
            print("  MISSING: %s" % path)
            problems += 1
            continue
        if MARKER not in path.read_text():
            print("  %s does not carry %s; this patcher did not write it" % (path, MARKER))
            problems += 1
            continue
        backups = sorted(path.parent.glob(path.name + ".bak-tenantclientauth-*"))
        if not backups:
            print("  NO BACKUP for %s" % path)
            problems += 1
            continue
        newest = backups[-1]
        if MARKER in newest.read_text():
            print("  %s already carries the marker; it is not a pre-patch file" % newest)
            problems += 1
            continue
        ok, why = node_check_text(newest.read_text())
        if not ok:
            print("  backup does not parse: %s (%s)" % (newest, why))
            problems += 1
            continue
        print("  ok: %s <- %s (backup md5 %s)" % (path, newest.name, md5(newest)))
        plan.append((path, newest))
    if problems:
        print("REFUSED: %d item(s) failed phase 1. NOTHING was written." % problems)
        return 3
    if not plan:
        print("Nothing to roll back.")
        return 0
    print("PHASE 2: restoring")
    for path, backup in plan:
        want = md5(backup)
        shutil.copy2(str(backup), str(path))
        got = md5(path)
        if want != got:
            print("REFUSED: restore of %s did not match the backup (%s != %s)" % (path, got, want))
            return 4
        print("restored %s (md5 %s)" % (path, got))
    print("ROLLBACK COMPLETE. Reload to load the restored bytes (a deploy step).")
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in sys.argv
    if not args:
        raise SystemExit(
            "usage: patch_tenant_client_auth_header.py [--apply|--rollback] <default-api dist dir>\n"
            "       without --apply this is a dry run and writes nothing"
        )

    root = pathlib.Path(args[0])
    if not root.is_dir():
        raise SystemExit("ABORT: not a directory: %s" % root)

    if "--rollback" in sys.argv:
        return rollback(root)

    planned = []
    for rel, (anchor, replacement, expect_n, symbol) in TARGETS.items():
        path = root / rel
        if not path.is_file():
            raise SystemExit("ABORT: no such file: %s" % path)
        source = path.read_text()
        print("file:   %s" % path)
        print("md5:    %s" % md5(path))

        if MARKER in source:
            print("        ALREADY APPLIED (marker present) - skipping")
            continue
        if symbol not in source:
            raise SystemExit("ABORT: %r not found in %s - the compiled file has drifted" % (symbol, rel))

        n = source.count(anchor)
        if n != expect_n:
            raise SystemExit(
                "ABORT: %s - expected the anchor %d time(s), found %d. Re-read the file." % (rel, expect_n, n)
            )

        patched = source.replace(anchor, replacement, expect_n)
        if patched == source:
            raise SystemExit("ABORT: %s - replacement produced no change" % rel)
        for inv in INVARIANTS:
            if source.count(inv) != patched.count(inv):
                raise SystemExit("ABORT: %s - this patch changed %r; it must not" % (rel, inv))
        if patched.count("Authorization") - source.count("Authorization") != 1:
            raise SystemExit("ABORT: %s - expected exactly one new Authorization reference" % rel)
        planned.append((path, patched))
        print("        anchor found; the patch fits")

    if not planned:
        print("Nothing to do - every target already carries the marker.")
        return 0

    if check_only:
        print("CHECK ONLY: %d file(s) would change. Nothing written." % len(planned))
        return 0

    # Every candidate parses BEFORE any of them is written. A tree with three
    # of four files patched and the fourth refused is a tree nobody tested.
    for path, patched in planned:
        ok, why = node_check_text(patched)
        if not ok:
            print("REFUSED: the patched %s does not parse. Nothing written.\n  %s"
                  % (path.name, why))
            return 3

    stamp = time.strftime("%Y%m%d-%H%M%S")
    for path, patched in planned:
        backup = path.with_name(path.name + ".bak-tenantclientauth-" + stamp)
        shutil.copy2(str(path), str(backup))
        path.write_text(patched)
        print("backup: %s" % backup)
        print("PATCHED %s  new md5: %s" % (path.name, md5(path)))
    print("Next: reload (a deploy step, and it needs the owner's approval).")
    print("Rollback: patch_tenant_client_auth_header.py --rollback <dist dir>")
    return 0


if __name__ == "__main__":
    sys.exit(main())
