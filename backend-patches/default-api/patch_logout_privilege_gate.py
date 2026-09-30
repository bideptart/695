#!/usr/bin/env python3
"""Q-2 - close the logout hole: stop one signed-in person ending another's sessions.

THE HOLE (live on 181, 19 Sep 2026)

`POST /api/logout` is mounted with AuthMiddleware and nothing else, and the
compiled handler does:

    const { type, user_uuid } = req.body;
    const normalizedUserUuid = String(user_uuid ?? authUser?.uuid ?? "").trim();
    ... AuthController.logOutUser(payload)   // whereCond = { user_uuid }; destroy()

`user_uuid` is taken from the REQUEST BODY with no privilege check at all, and
`logOutUser` scopes its destroy on `user_uuid` alone - there is no company in the
clause. So:

  * any signed-in user can end ANY colleague's sessions by naming their uuid, and
  * a company ADMIN can end sessions for a user in ANOTHER company.

These are holes #0 and #6 of docs/api-security-audit-2026-08-29.md. That audit's
fix was written for 142.93.121.121, which is RETIRED - it never reached 181.
Control for the absence: the fix's marker `isPrivileged` returns 0 files across
the live dist (.bak/.candidate excluded) while `logOutUser` returns 2 and
`AuthMiddleware` 54, so the search works and the fix is genuinely not there.

THE RULE THIS INSTALLS

  * Acting on yourself is always allowed. This is load-bearing: the Security
    screen sends your OWN uuid for "sign out my other devices"
    (src/pages/settings/security/index.tsx - logoutDevice builds
    `user_uuid: item?.user_uuid || currentUserUuid`). That flow must keep working
    and is the control in the post-deploy verification.
  * Ending SOMEONE ELSE's sessions requires the account owner (resolved system
    role ADMIN) or platform GLOBAL.
  * A company ADMIN may only reach a target inside their own company. GLOBAL is
    platform-level and stays unscoped.
  * If the caller's role cannot be resolved, the request is REFUSED (fail closed),
    matching RequireAdminRole's behaviour on the same failure.

WHY ADMIN AND NOT ADMIN_ROLES

Only `role === "ADMIN"` can see another person's device rows at all
(UserController.getDeviceSecurities: `if (role !== "ADMIN") whereCond.user_uuid = uuid;`,
already scoped to the caller's company). MANAGER and SUB-ADMIN never obtain a
colleague's session uuid, so widening past ADMIN would grant reach the feature
itself does not offer.

WHY RoleResolverService AND NOT the free-text column

`users.role` is free text; the platform's own rule (middlewares/RoleGuard.js) is
that the decision is made "on the caller's resolved system role, never on the
free-text users.role string". So the gate resolves through
RoleResolverService.resolveCaller. (Today every live row happens to hold a clean
key - ADMIN 72, SUB-ADMIN 49, AGENT 14, MANAGER 13 - but a custom role whose name
was "ADMIN" is exactly the trap that resolver exists to stop.) GLOBAL is not one
of the five system keys and no live row holds it, so it is matched on the raw
string for forward compatibility only.

SOURCE TWIN

The TypeScript twin is docs/security-fixes-20260919/q2-default-api-AuthController-logout.diff.
It is NOT applied here and MUST NOT be dropped onto the default-api tree as it
stands: that tree sits on `feat/campaign-calling-rules-passthrough` with ~154
uncommitted files of another builder's campaign work, and building from it would
ship their unfinished work. Fold the twin in WITH that builder when their branch
lands. This dist patch is what protects production in the meantime.

USAGE

    python3 patch_logout_privilege_gate.py <path to dist/controllers/AuthController.js>
    python3 patch_logout_privilege_gate.py --check <path>    # report only, write nothing

Idempotent: the marker is checked first, every anchor is asserted to appear
exactly once, and a second run prints ALREADY APPLIED and leaves the file byte
identical. Writes a .bak-logoutgate-<stamp> beside the file in the same operation
that rewrites it.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_LOGOUT_PRIVILEGE_GATE_V1"

# The two compiled lines the gate is inserted between. Both are asserted to
# appear exactly once: a dist that has drifted fails here rather than being
# half-patched.
ANCHOR_BEFORE = (
    "                const authUser = request === null || request === void 0 ? void 0 : request.auth;\n"
)
ANCHOR_AFTER = (
    "                const normalizedUserUuid = String((_a = user_uuid !== null && user_uuid !== void 0 "
    "? user_uuid : authUser === null || authUser === void 0 ? void 0 : authUser.uuid) !== null && _a !== void 0 "
    "? _a : \"\").trim();\n"
)

GATE = """                /*{marker}*/
                /* Q-2: whose sessions may this caller end? Acting on yourself is
                   always allowed (the Security screen sends your own uuid for
                   "sign out my other devices"). Ending someone else's sessions
                   needs the account owner or GLOBAL, and a company ADMIN may only
                   reach a target inside their own company. Role comes from the
                   resolver, never from the free-text users.role column. A role
                   that cannot be resolved is refused. */
                const mcmRequestedUuid = String(user_uuid === null || user_uuid === void 0 ? "" : user_uuid).trim();
                const mcmCallerUuid = String((authUser && authUser.uuid) || "").trim();
                if (mcmRequestedUuid && mcmRequestedUuid !== mcmCallerUuid) {{
                    let mcmSystemRole = null;
                    try {{
                        const mcmCaller = yield require("../services/RoleResolverService").default.resolveCaller(authUser || {{}});
                        mcmSystemRole = (mcmCaller && mcmCaller.systemRole) || null;
                    }}
                    catch (mcmRoleError) {{
                        console.error("logoutPrivilegeGate: could not resolve the caller's role:", (mcmRoleError && mcmRoleError.message) || mcmRoleError);
                        return _super.sendError.call(this, res, "Your role could not be checked, so nobody was signed out. Please try again.", null, 403);
                    }}
                    const mcmIsGlobal = String((authUser && authUser.role) || "").trim().toUpperCase() === "GLOBAL";
                    if (mcmSystemRole !== "ADMIN" && !mcmIsGlobal) {{
                        return _super.sendError.call(this, res, "You can only sign out your own sessions.", null, 403);
                    }}
                    if (!mcmIsGlobal) {{
                        const mcmTarget = yield User_1.default.findOne({{ where: {{ uuid: mcmRequestedUuid }}, attributes: ["uuid", "company_uuid"], raw: true }});
                        const mcmCallerCompany = String((authUser && authUser.company_uuid) || "").trim();
                        const mcmTargetCompany = String((mcmTarget && mcmTarget.company_uuid) || "").trim();
                        if (!mcmTarget || !mcmCallerCompany || mcmCallerCompany !== mcmTargetCompany) {{
                            return _super.sendError.call(this, res, "You can only sign out people in your own company.", null, 403);
                        }}
                    }}
                }}
""".format(marker=MARKER)

# Symbols the inserted code depends on, each asserted present in the file.
REQUIRED_SYMBOLS = {
    "User_1.default": "the User model (used for the cross-company target lookup)",
    "_super.sendError": "the error responder bound in the logout handler",
}


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    if not args:
        raise SystemExit("usage: patch_logout_privilege_gate.py [--check] <dist/controllers/AuthController.js>")

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    before_md5 = md5(path)
    print("file:   %s" % path)
    print("md5:    %s" % before_md5)

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    for name, anchor in (("ANCHOR_BEFORE", ANCHOR_BEFORE), ("ANCHOR_AFTER", ANCHOR_AFTER)):
        n = source.count(anchor)
        if n != 1:
            raise SystemExit(
                "ABORT: expected %s exactly once, found %d - the compiled file has drifted; "
                "re-read the live handler before patching" % (name, n)
            )

    joined = ANCHOR_BEFORE + ANCHOR_AFTER
    if source.count(joined) != 1:
        raise SystemExit(
            "ABORT: the two anchors are not adjacent - the compiled logout handler is not the shape "
            "this patch was written against"
        )

    patched = source.replace(joined, ANCHOR_BEFORE + GATE + ANCHOR_AFTER, 1)
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    if check_only:
        print("CHECK ONLY: anchors found exactly once and adjacent; the patch fits. Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-logoutgate-" + stamp)
    shutil.copy2(str(path), str(backup))          # back up in the same operation that writes
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then reload (deploy step, owner approval)." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
