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
import pathlib
import shutil
import sys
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


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in sys.argv
    if not args:
        raise SystemExit(
            "usage: patch_tenant_client_auth_header.py [--apply] <default-api dist dir>\n"
            "       without --apply this is a dry run and writes nothing"
        )

    root = pathlib.Path(args[0])
    if not root.is_dir():
        raise SystemExit("ABORT: not a directory: %s" % root)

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

    stamp = time.strftime("%Y%m%d-%H%M%S")
    for path, patched in planned:
        backup = path.with_name(path.name + ".bak-tenantclientauth-" + stamp)
        shutil.copy2(str(path), str(backup))
        path.write_text(patched)
        print("backup: %s" % backup)
        print("PATCHED %s  new md5: %s" % (path.name, md5(path)))
    print("Next: node --check each file, then reload (deploy step, owner approval).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
