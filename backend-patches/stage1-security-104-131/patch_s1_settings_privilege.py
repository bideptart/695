#!/usr/bin/env python3
"""D-1 settings-privilege choke point (MCM_SETTINGS_PRIVILEGE_V1) re-pinned for 104.131.68.96; usage in README.md."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import _s1_engine as engine  # noqa: E402

MARKER = "MCM_SETTINGS_PRIVILEGE_V1"
USER = "controllers/UserController.js"
AUTH = "controllers/AuthController.js"
HELPER = "helpers/settingsPrivilege.js"
PAYLOAD = os.path.join(HERE, "payload", "settingsPrivilege.js")
# Read on 104.131.68.96 at 2026-09-25T12:22:38Z; AuthController also accepted with the logout gate on it.
PRE_USER = "56b9c66779571c9c1b696daf698313b1"
PRE_AUTH = "1fad63e29c9ec6082d6680c4c227a625"
PRE_AUTH_AFTER_LOGOUT_GATE = "48b45ef1793f9c22b284de80d6a0df61"
POST_USER = "2c0eee66ebed8f6968eb90fdf41678b5"
POST_AUTH = "9eee0876c4def5ee8cf46387df6d3fa8"
POST_AUTH_AFTER_LOGOUT_GATE = "8e581eca11a2d60b72185f7ce9851392"

# The edit text below is copied from ../c1-settings-privilege/apply-settings-privilege.sh, which ran on 181 on 22 Sep.
drop = '            if (settings) {\n                obj["settings"] = settings;\n            }\n'
after = '            if (!getUser) {\n                return _super.sendError.call(this, res, "User not found");\n            }\n'
merge = (
    after +
    f'            /* {MARKER} */\n'
    '            if (settings) {\n'
    '                const __merged = settingsPrivilege_1.mergeSettings({ stored: getUser.settings, incoming: settings });\n'
    '                obj["settings"] = __merged.value;\n'
    '                parsedSettings = typeof __merged.value === "string" ? JSON.parse(__merged.value) : __merged.value;\n'
    '                if (__merged.stripped.length) {\n'
    '                    console.warn("settingsPrivilege: refused privileged keys", JSON.stringify({ actor: userData === null || userData === void 0 ? void 0 : userData.uuid, target: uuid, keys: __merged.stripped, route: "POST /api/user/update" }));\n'
    '                }\n'
    '            }\n'
)
req = 'const settingsPrivilege_1 = require("../helpers/settingsPrivilege");\n'
anchor_req = 'const roleGuard_1 = require("../helpers/roleGuard");\n'
a = '                yield User_1.default.update({\n                    [key]: requestData.value,\n                }, {\n'
guard = (
    f'                /* {MARKER}: this route replaces the WHOLE blob, so it is a second writer. */\n'
    '                if (key === "settings") {\n'
    '                    const __merged = settingsPrivilege_1.mergeSettings({ stored: checkUserExist.settings, incoming: requestData.value });\n'
    '                    requestData.value = __merged.value;\n'
    '                    if (__merged.stripped.length) {\n'
    '                        console.warn("settingsPrivilege: refused privileged keys", JSON.stringify({ actor: user === null || user === void 0 ? void 0 : user.uuid, keys: __merged.stripped, route: "POST /api/update-user-setting" }));\n'
    '                    }\n'
    '                }\n'
)
req2 = 'const settingsPrivilege_1 = require("../helpers/settingsPrivilege");\n'
drop_to = f'            /* {MARKER}: settings is written below, after the stored row is read. */\n'
first_require = 'const wwConfig_1 = require("../config/wwConfig");\n'

LATER_MARKERS_READ_ONLY = {
    AUTH: [("MCM_C2_MONITOR_CLAIMS_V1", "c1-guard-dist apply-auth-monitor-claims.sh"),
           ("MCM_MA4_LOGOUT_SELF_ONLY_V1", "c1-guard-dist apply-auth-logout-self-only.sh")],
    USER: [("MCM_PEOPLE_TRUTH_V1", "account-people-truth"),
           ("MCM_C7_DELETE_KEEPS_ROUTING_V1", "c7-delete-keeps-routing"),
           ("MCM_C12_SERVICE_V1", "c12-service-half")],
}

SPEC = engine.Spec(
    marker=MARKER,
    edits={
        USER: [(drop, drop_to), (after, merge), (anchor_req, anchor_req + req)],
        AUTH: [(a, guard + a), (first_require, first_require + req2)],
    },
    installs={HELPER: PAYLOAD},
    accept_pre={USER: [PRE_USER], AUTH: [PRE_AUTH, PRE_AUTH_AFTER_LOGOUT_GATE]},
    expect_post={USER: {PRE_USER: POST_USER},
                 AUTH: {PRE_AUTH: POST_AUTH, PRE_AUTH_AFTER_LOGOUT_GATE: POST_AUTH_AFTER_LOGOUT_GATE}},
    controls={USER: ["const getUser = yield User_1.default.findOne({", "decideRoleChange"],
              AUTH: ["const checkUserExist = yield User_1.default.findOne({", "updateUserSetting(request, response) {"]},
    later_markers=LATER_MARKERS_READ_ONLY,
)

if __name__ == "__main__":
    sys.exit(engine.main(SPEC, sys.argv[1:]))
