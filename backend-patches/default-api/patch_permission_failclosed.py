#!/usr/bin/env python3
"""B-NEW-4 - make the permission gate FAIL CLOSED when PERMISSION_ENFORCE is missing.

THE HOLE

`helpers/permissionTree.js`:

    function permissionMode(raw) {
        return String(raw ?? "").trim().toLowerCase() === "enforce" ? "enforce" : "report";
    }

Unset, empty, or any typo => "report" - log the refusal and LET THE REQUEST
THROUGH. So every authorisation decision on this platform holds up only because
one line, `PERMISSION_ENFORCE=enforce`, is present in
`/var/www/prod/default-api/.env`. Lose that line in a bad deploy, a rebuilt box or
a restored backup, and authorisation silently degrades to logging, platform-wide,
with no error anywhere. That is fail-open, and a security control must fail closed.

WHY THIS PATCHES THE GUARD AND NOT `permissionMode` ITSELF

This is the important part, and it is why the fix is NOT the obvious one-liner.
`permissionMode` is a SHARED helper read by four call sites with THREE DIFFERENT
env vars:

    PermissionGuard.js:123   permissionMode(process.env.PERMISSION_ENFORCE)   <- the tree decision
    PermissionGuard.js:187   permissionMode(process.env.PERMISSION_ENFORCE)   <- RequireInScope fallback
    PermissionGuard.js:67    permissionMode(env.ADMIN_SCOPE_ENFORCE)          <- scope shadow
    ScopeListFilter.js:52    permissionMode(env.ADMIN_SCOPE_ENFORCE)          <- list scoping
    PlanEntitlementGuard.js:100  permissionMode(process.env.PLAN_ENFORCE)     <- plan entitlement

Read on 181, live `.env`:

    PERMISSION_ENFORCE=enforce
    ADMIN_SCOPE_ENFORCE=report
    PLAN_ENFORCE         *** NOT SET ***        (control: JWT_SECRET present=1, a bogus key=0)

So flipping the default inside `permissionMode` would ALSO flip `PLAN_ENFORCE`
from report to enforce, and `PlanEntitlementGuard` would immediately start
answering 403 to every request whose plan tree does not grant the route's module
key - a platform-wide, customer-facing outage shipped as a side effect of a
security hardening. (An earlier source-diff draft of this fix did exactly that.
Reading the compiled call sites is what caught it.)

THE FIX, THEREFORE, IS NARROW

Leave `permissionMode` alone. Add a strict reader local to `PermissionGuard.js`
and use it for the two `PERMISSION_ENFORCE` reads only:

    mcmPermissionModeStrict(raw) -> "report" ONLY for the literal word "report";
                                    everything else, including unset, -> "enforce"

Untouched and deliberately so:
  * `PLAN_ENFORCE` keeps its current fail-open default. Changing plan entitlement
    enforcement is a product decision, not a security fix, and belongs to the owner.
  * `ADMIN_SCOPE_ENFORCE` keeps its semantics; it is explicitly "report" today, and
    `scopeMode` prefers it whenever it is defined, so the second call site's
    fallback is not even consulted right now.
  * Per-route `options.mode` overrides (`mcmShadow`, the noisy campaign/did routes)
    still win over everything - `options.mode ||` is evaluated first and is
    unchanged. The 897 "report mode, would have refused" lines in the live log all
    come from those explicit shadows and will keep coming.

PROVABLY A NO-OP TODAY

With `PERMISSION_ENFORCE=enforce` set, old and new both return "enforce" for every
input the process actually sees. The behaviour only diverges when the variable is
missing - which is the whole point. The post-deploy control proves ordinary
authorised traffic still succeeds.

SOURCE TWIN

docs/security-fixes-20260919/bnew4-default-api-permissionTree.diff - NOT applied,
and NOTE it edits `permissionMode` itself, which is the dangerous shape described
above. Take the approach from THIS file when folding the twin in WITH the campaign
builder; the twin needs rewriting to patch the guard, not the shared helper.

USAGE

    python3 patch_permission_failclosed.py <path to dist/middlewares/PermissionGuard.js>
    python3 patch_permission_failclosed.py --check <path>

Idempotent: marker checked first, anchors asserted, a second run prints ALREADY
APPLIED with an unchanged md5. Backs up in the same operation that rewrites.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_PERMISSION_FAILCLOSED_V1"

ANCHOR_REQUIRE = 'const permissionTree_1 = require("../helpers/permissionTree");\n'

STRICT_DECL = '''/*{marker}*/
/* B-NEW-4: the permission gate fails CLOSED. Only the literal word "report"
   turns enforcement off; unset, empty or a typo enforces. Deliberately local to
   this file and used only for PERMISSION_ENFORCE: the shared permissionMode()
   also serves PLAN_ENFORCE (NOT set on 181) and ADMIN_SCOPE_ENFORCE, and
   flipping their defaults would refuse real customer traffic. Per-route
   options.mode overrides are evaluated first and are unaffected. */
const mcmPermissionModeStrict = (raw) => String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "report" ? "report" : "enforce";
'''.format(marker=MARKER)

OLD_EXPR = '(0, permissionTree_1.permissionMode)(process.env.PERMISSION_ENFORCE)'
NEW_EXPR = 'mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE)'
EXPECTED_EXPR_COUNT = 2

REQUIRED_SYMBOLS = {
    "exports.RequirePermission": "the guard being hardened",
    "exports.scopeMode": "the scope-mode selector whose fallback is one of the two call sites",
}


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    if not args:
        raise SystemExit("usage: patch_permission_failclosed.py [--check] <dist/middlewares/PermissionGuard.js>")

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    n_req = source.count(ANCHOR_REQUIRE)
    if n_req != 1:
        raise SystemExit(
            "ABORT: expected the permissionTree require exactly once, found %d - the compiled file has drifted" % n_req
        )

    n_expr = source.count(OLD_EXPR)
    if n_expr != EXPECTED_EXPR_COUNT:
        raise SystemExit(
            "ABORT: expected %d PERMISSION_ENFORCE reads, found %d - the guard has changed shape; "
            "re-read it before patching" % (EXPECTED_EXPR_COUNT, n_expr)
        )

    # Guard against collateral damage: this patch must not touch the other env vars.
    for other in ("PLAN_ENFORCE", "ADMIN_SCOPE_ENFORCE"):
        before = source.count("permissionMode)(process.env.%s" % other) + source.count("permissionMode)(env.%s" % other)
        globals()["_before_" + other] = before

    patched = source.replace(ANCHOR_REQUIRE, ANCHOR_REQUIRE + STRICT_DECL, 1)
    patched = patched.replace(OLD_EXPR, NEW_EXPR, EXPECTED_EXPR_COUNT)

    if OLD_EXPR in patched:
        raise SystemExit("ABORT: a PERMISSION_ENFORCE read survived the replacement")
    for other in ("PLAN_ENFORCE", "ADMIN_SCOPE_ENFORCE"):
        after = patched.count("permissionMode)(process.env.%s" % other) + patched.count("permissionMode)(env.%s" % other)
        if after != globals()["_before_" + other]:
            raise SystemExit("ABORT: this patch changed a %s call site; it must not" % other)
    if patched.index("const mcmPermissionModeStrict") > patched.index("mcmPermissionModeStrict(process.env"):
        raise SystemExit("ABORT: mcmPermissionModeStrict would be used before it is declared")
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    if check_only:
        print("CHECK ONLY: anchors found (%d PERMISSION_ENFORCE reads); the patch fits. Nothing written." % n_expr)
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-failclosed-" + stamp)
    shutil.copy2(str(path), str(backup))
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then reload (deploy step, owner approval)." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
