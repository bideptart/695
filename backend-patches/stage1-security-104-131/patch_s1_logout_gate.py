#!/usr/bin/env python3
"""Logout privilege gate (MCM_LOGOUT_PRIVILEGE_GATE_V1) re-pinned for 104.131.68.96; usage in README.md."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _s1_engine as engine  # noqa: E402

MARKER = "MCM_LOGOUT_PRIVILEGE_GATE_V1"
AUTH = "controllers/AuthController.js"
# Read on 104.131.68.96 at 2026-09-25T13:15:52Z, after login-flow and signup-sso-proof (13:00Z).
PRE_AUTH = "5c928afaa39be6c4b5ed08e7332c43d8"
POST_AUTH = "5911fbd9148d88793b14e379ba63bf03"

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

LATER_MARKERS_READ_ONLY = {
    AUTH: [("MCM_SETTINGS_PRIVILEGE_V1", "patch_s1_settings_privilege.py, which goes on after this gate")],
}

SPEC = engine.Spec(
    marker=MARKER,
    edits={AUTH: [(ANCHOR_BEFORE + ANCHOR_AFTER, ANCHOR_BEFORE + GATE + ANCHOR_AFTER)]},
    accept_pre={AUTH: [PRE_AUTH]},
    expect_post={AUTH: {PRE_AUTH: POST_AUTH}},
    controls={AUTH: ["logOutUser", "    logout(req, res) {"]},
    requires={AUTH: ["User_1.default", "_super.sendError"]},
    later_markers=LATER_MARKERS_READ_ONLY,
)

if __name__ == "__main__":
    sys.exit(engine.main(SPEC, sys.argv[1:]))
