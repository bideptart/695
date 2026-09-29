#!/usr/bin/env python3
"""Q-2 - close the logout hole on the NEW backend (Unified-Backend, 104.131.68.96).

WHY THIS FILE EXISTS ALONGSIDE patch_logout_privilege_gate.py
============================================================
Q-2 was deployed to 104.194.8.181 on 19 Sep 2026 and recorded CONFIRMED /
LIVE VERIFIED. It existed ONLY as a dist patch and was never committed to
source. The backend moved to 104.131.68.96 and was rebuilt from source, so the
gate vanished with no alarm. Measured on the live box, 29 Sep 2026:

    /var/www/prod/default-api/dist/controllers/AuthController.js
    md5                             39501334bec15b1592356b11a700c1d8
    MCM_LOGOUT_PRIVILEGE_GATE_V1    0     <- the gate is gone
    isPrivileged                    0     <- the older Aug fix is also absent
    logOutUser                      4     <- control: the search works

This file is that patch RE-ANCHORED and re-argued against the bytes running on
104.131.68.96 today. It is NOT a replay of the 181 patch.

WHAT THE RE-MEASUREMENT ACTUALLY FOUND (say this plainly, it corrects the brief)
===============================================================================
The two anchor lines the 181 patch used DO still appear, exactly once each and
adjacent, in the revision running on 104.131.68.96. The old patcher's --check
succeeds against the live bytes. The old patch was NOT refused.

It is still wrong to run it, for three reasons this file fixes:

 1. It never asserted that dist/services/RoleResolverService.js exists. The gate
    calls it. If it were missing, every cross-user logout - including a genuine
    account owner signing a colleague out - would fall into the catch and answer
    403. The gate would look like it worked while quietly breaking the admin
    control. On this box the file IS present (14056 bytes, 25 Sep 10:41) and
    `exports.default = RoleResolverService` with a static `resolveCaller`, so the
    assertion passes; it is asserted anyway, because the next rebuild is exactly
    when it would stop being true.

 2. Its anchors were two bare lines. Two bare lines can drift into another
    method. This version anchors on the whole opening of `logout(req, res)`,
    including the `_super` binding it calls through, so a match proves the
    insertion point is inside the logout handler and that `_super.sendError` is
    bound there.

 3. It read the caller's company only from `req.auth.company_uuid`. On this
    revision `req.auth` is built as
        Object.assign({}, user.toJSON(), user.toJSON().company ?? {})
    in dist/middlewares/AuthMiddleware.js, and the same middleware elsewhere
    writes `user.company_uuid || user.company.uuid`, i.e. it does not trust
    `company_uuid` to be set on every row. This version reads the company for
    BOTH the caller and the target out of the `users` table in one query and
    keeps `req.auth.company_uuid` only as a fallback for the caller.
    (The company include in AuthMiddleware selects amount, stripe_token,
    plan_uuid, db_name, website_uuid, plan_status, plan_features - NOT `uuid` -
    so the merge does not overwrite the user's own uuid. That was checked; if a
    future build adds `uuid` to that attribute list, `req.auth.uuid` becomes the
    COMPANY uuid and this gate's "self" test silently inverts. Re-check it.)

THE HOLE, RE-PROVED ON 104.131.68.96
====================================
dist/routers/authRoute.js:169

    authRoute.post("/logout", AuthMiddleware_1.default,
                   (0, validator_1.validate)(AuthValidator_1.logoutValidation),
                   (0, responseHelper_1.catchErrors)(logout));

mounted at `app.use("/api", authRoute)` in dist/app.js:252, so the live path is
POST /api/logout. (The task brief calls it /api/user/logout; on this box it is
/api/logout.) `logoutValidation` in dist/validators/AuthValidator.js:74 makes
`user_uuid` a REQUIRED body string and checks nothing else about it. There is no
privilege middleware on the route.

The handler takes `user_uuid` straight from the body, and the static
`logOutUser` (dist/controllers/AuthController.js:3926) scopes its destroy on
`user_uuid` alone:

    let whereCond = { user_uuid: normalizedUserUuid };
    ...
    yield DeviceSecurityModel_1.default.destroy({ where: whereCond });

There is no company in that clause. So any signed-in user can end any
colleague's sessions by naming their uuid, and a company ADMIN can end sessions
for a user in ANOTHER company.

WHY GATING THE HANDLER IS ENOUGH
================================
`logOutUser` has 3 call sites on this revision (it had 1 on 181 - the marker
count went 2 -> 4). The two new ones are internal and do NOT take a
body-supplied uuid:
    :3635  changePassword  -> user_uuid: getUser.uuid   (the server-resolved caller)
    :3755  forgotPassword  -> user_uuid: getUser.uuid   (resolved from the email)
Neither is reachable with an attacker-chosen uuid, so the gate belongs on the
HTTP handler only. Putting it inside `logOutUser` would break both.

THE RULE THIS INSTALLS
======================
  * Acting on yourself is always allowed. This is load-bearing: the Security
    screen sends your OWN uuid for "sign out my other devices"
    (src/pages/settings/security/index.tsx - logoutDevice builds
    `user_uuid: item?.user_uuid || currentUserUuid`). That flow must keep
    working and is the control in the post-deploy verification.
  * A caller whose own uuid cannot be read is refused. Without a caller uuid
    there is no "self" to compare against, and the unguarded behaviour is the
    hole itself.
  * Ending SOMEONE ELSE's sessions requires the account owner (resolved system
    role ADMIN) or platform GLOBAL.
  * A company ADMIN may only reach a target inside their own company. GLOBAL is
    platform-level and stays unscoped.
  * If the caller's role cannot be resolved, the request is REFUSED (fail
    closed). Note that RoleResolverService.resolveCaller RETURNS null rather
    than throwing for an unresolvable role, so that case is caught by the
    `systemRole !== "ADMIN"` test, not by the try/except.

WHY ADMIN AND NOT ADMIN_ROLES
    Only `role === "ADMIN"` can see another person's device rows at all
    (UserController.getDeviceSecurities), so MANAGER and SUB-ADMIN never obtain
    a colleague's session uuid. Widening past ADMIN would grant reach the
    feature itself does not offer.

WHY RoleResolverService AND NOT users.role
    `users.role` is free text and live rows hold custom-role NAMES. The
    platform's own rule (middlewares/RoleGuard.js) is that the decision is made
    on the resolved system role, never on that column. GLOBAL is not one of the
    five system keys, so it is matched on the raw string for forward
    compatibility only.

MARKER
    The marker is deliberately unchanged: MCM_LOGOUT_PRIVILEGE_GATE_V1. The
    board, the release log and every existing audit grep look for that string,
    and emitting a second marker would make a `grep -c` read 2 and look doubled.
    The comment block carries the re-anchor date instead.

USAGE
    python3 patch_logout_privilege_gate_v2.py <path>            # DRY RUN (default)
    python3 patch_logout_privilege_gate_v2.py --apply <path>    # write

--check is the DEFAULT (board P0-21). Nothing is written without --apply.

Idempotent: the marker is checked first; every anchor is asserted to appear
exactly once; a second run prints ALREADY APPLIED and leaves the file byte
identical. The backup is written in the same operation that rewrites the file,
and its name carries the PRE-PATCH md5 so the rollback can prove its own undo.

node --check is run by the apply wrapper on the written .js path. Do NOT run
node --check on the .bak-... file: node decides module format from the
EXTENSION, so a backup named `AuthController.js.bak-...` fails with
ERR_UNKNOWN_FILE_EXTENSION and reads as a corrupt backup. It is not corrupt.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_LOGOUT_PRIVILEGE_GATE_V1"

# The whole opening of the compiled `logout` handler, verbatim from the live
# bytes of 104.131.68.96 (md5 39501334bec15b1592356b11a700c1d8, 29 Sep 2026).
# Anchoring on the method signature and its _super binding - not on two bare
# lines - is what proves the insertion point is inside logout() and that
# _super.sendError is bound there.
ANCHOR_BEFORE = """    logout(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { type, user_uuid } = req.body;
                const request = req;
                const authUser = request === null || request === void 0 ? void 0 : request.auth;
"""

ANCHOR_AFTER = (
    "                const normalizedUserUuid = String((_a = user_uuid !== null && user_uuid !== void 0 "
    "? user_uuid : authUser === null || authUser === void 0 ? void 0 : authUser.uuid) !== null && _a !== void 0 "
    "? _a : \"\").trim();\n"
)

GATE = """                /*{marker}*/
                /* Q-2 - re-anchored for Unified-Backend (104.131.68.96), 29 Sep 2026.
                   Whose sessions may this caller end? Acting on yourself is always
                   allowed: the Security screen sends your own uuid for "sign out my
                   other devices". Ending someone else's sessions needs the account
                   owner (resolved system role ADMIN) or GLOBAL, and a company ADMIN
                   may only reach a target inside their own company. The role comes
                   from RoleResolverService, never from the free-text users.role
                   column. Companies are read from the users table for both sides,
                   because req.auth.company_uuid is not reliably set on every row
                   (AuthMiddleware itself falls back to user.company.uuid). A caller
                   with no readable uuid, or a role that will not resolve, is
                   refused. */
                const mcmRequestedUuid = String(user_uuid === null || user_uuid === void 0 ? "" : user_uuid).trim();
                const mcmCallerUuid = String((authUser && authUser.uuid) || "").trim();
                if (!mcmCallerUuid) {{
                    return _super.sendError.call(this, res, "We could not tell who you are, so nobody was signed out. Please sign in again.", null, 403);
                }}
                if (mcmRequestedUuid && mcmRequestedUuid !== mcmCallerUuid) {{
                    let mcmSystemRole = null;
                    try {{
                        const mcmResolverModule = require("../services/RoleResolverService");
                        const mcmResolver = mcmResolverModule.default || mcmResolverModule;
                        const mcmCaller = yield mcmResolver.resolveCaller(authUser || {{}});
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
                        const mcmRows = yield User_1.default.findAll({{
                            where: {{ uuid: {{ [sequelize_1.Op.in]: [mcmCallerUuid, mcmRequestedUuid] }} }},
                            attributes: ["uuid", "company_uuid"],
                            raw: true,
                        }});
                        const mcmCompanyOf = (mcmWanted) => {{
                            const mcmRow = (mcmRows || []).filter((mcmCandidate) => String(mcmCandidate && mcmCandidate.uuid) === mcmWanted)[0];
                            return String((mcmRow && mcmRow.company_uuid) || "").trim();
                        }};
                        const mcmCallerCompany = mcmCompanyOf(mcmCallerUuid) || String((authUser && authUser.company_uuid) || "").trim();
                        const mcmTargetCompany = mcmCompanyOf(mcmRequestedUuid);
                        if (!mcmCallerCompany || !mcmTargetCompany || mcmCallerCompany !== mcmTargetCompany) {{
                            return _super.sendError.call(this, res, "You can only sign out people in your own company.", null, 403);
                        }}
                    }}
                }}
""".format(marker=MARKER)

# Symbols the inserted code depends on, each asserted present in the file.
REQUIRED_SYMBOLS = {
    "User_1.default": "the User model (used for the caller/target company lookup)",
    "sequelize_1.Op": "the Sequelize operators object (used for the two-uuid lookup)",
    "_super.sendError": "the error responder bound in the logout handler",
}

# The gate calls this at runtime. It is NOT imported at the top of
# AuthController.js on this revision (grep -c RoleResolverService = 0), so its
# presence has to be asserted on disk, not in the file being patched.
RESOLVER_RELATIVE = ("..", "services", "RoleResolverService.js")


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def find_resolver(target):
    """dist/controllers/AuthController.js -> dist/services/RoleResolverService.js"""
    candidate = target.parent
    for part in RESOLVER_RELATIVE:
        candidate = candidate.parent if part == ".." else candidate / part
    return candidate


def main():
    argv = sys.argv[1:]
    apply_mode = "--apply" in argv
    args = [a for a in argv if a not in ("--apply", "--check")]
    if not args:
        raise SystemExit(
            "usage: patch_logout_privilege_gate_v2.py [--apply] "
            "<dist/controllers/AuthController.js>   (dry run by default)"
        )

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    before_md5 = md5(path)
    print("mode:   %s" % ("APPLY" if apply_mode else "CHECK (dry run - nothing will be written)"))
    print("file:   %s" % path)
    print("md5:    %s" % before_md5)

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    resolver = find_resolver(path)
    if not resolver.is_file():
        raise SystemExit(
            "ABORT: %s is missing. The gate resolves the caller's role through it; "
            "without it every cross-user logout would answer 403, including a genuine "
            "account owner's. Refusing to install a gate that would fail that way." % resolver
        )
    print("resolver: %s (%d bytes)" % (resolver, resolver.stat().st_size))
    resolver_text = resolver.read_text()
    for needed in ("resolveCaller", "exports.default"):
        if needed not in resolver_text:
            raise SystemExit(
                "ABORT: %r not found in %s - the resolver is not the shape this gate calls"
                % (needed, resolver)
            )

    for symbol, why in sorted(REQUIRED_SYMBOLS.items()):
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))
        print("symbol: %-18s ok (%s)" % (symbol, why))

    for name, anchor in (("ANCHOR_BEFORE", ANCHOR_BEFORE), ("ANCHOR_AFTER", ANCHOR_AFTER)):
        n = source.count(anchor)
        if n != 1:
            raise SystemExit(
                "ABORT: expected %s exactly once, found %d - the compiled file has drifted; "
                "re-read the live handler before patching. Do NOT force this." % (name, n)
            )
        print("anchor: %-14s found exactly once" % name)

    joined = ANCHOR_BEFORE + ANCHOR_AFTER
    if source.count(joined) != 1:
        raise SystemExit(
            "ABORT: the two anchors are not adjacent - the compiled logout handler is not the "
            "shape this patch was written against"
        )
    print("anchor: adjacency   ok (the gate goes between them)")

    patched = source.replace(joined, ANCHOR_BEFORE + GATE + ANCHOR_AFTER, 1)
    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    if not apply_mode:
        print("")
        print("CHECK ONLY: the patch fits. Nothing was written and nothing was reloaded.")
        print("would insert: %d lines, %d bytes" % (GATE.count("\n"), len(GATE)))
        print("re-run with --apply once the owner has approved.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    # The pre-patch md5 lives in the backup's own name so rollback can assert
    # that what it restored is byte-for-byte what was there before.
    backup = path.with_name("%s.bak-logoutgate-%s-md5-%s" % (path.name, stamp, before_md5))
    shutil.copy2(str(path), str(backup))          # back up in the same operation that writes
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then reload (a separate, owner-approved step)." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
