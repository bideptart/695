#!/usr/bin/env python3
"""Admin scope hardening for default-api's dist (MCM_ADMIN_SCOPE_HARDENING_V1).

    patch_dist.py <dist dir> [--dry-run]

Every edit is found by its exact original text, which must occur once. All
edits are worked out in memory first; if any anchor is missing nothing is
written. A file that already carries the marker is left alone (idempotent).
Prints one line per file it changed.
"""
import os
import shutil
import sys

MARK = "MCM_ADMIN_SCOPE_HARDENING_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

EXT_OLD = (
    '(0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_edit, '
    'Object.assign(Object.assign({}, shadow), { target: (req) => { var _a; return (_a = req.params) === null || '
    '_a === void 0 ? void 0 : _a.user_uuid; } })), (0, responseHelper_1.catchErrors)(Main.setExtension)'
)
EXT_NEW = (
    '(0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_edit, shadow), '
    '/* ' + MARK + ': the scope is refused, not recorded. */ '
    '(0, PermissionGuard_1.RequireInScope)(c12Permissions_1.C12_KEYS.extension_edit, (req) => { var _a; return '
    '(_a = req.params) === null || _a === void 0 ? void 0 : _a.user_uuid; }), (0, responseHelper_1.catchErrors)(Main.setExtension)'
)

MGR_OLD = (
    '(0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.manager_edit, { mode: "report", target: '
    '(req) => { var _a; return (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid; } })'
)
MGR_NEW = (
    '(0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.manager_edit, { mode: "report" }), '
    '/* ' + MARK + ': the scope is refused, not recorded. */ '
    '(0, PermissionGuard_1.RequireInScope)(c12Permissions_1.C12_KEYS.manager_edit, (req) => { var _a; return '
    '(_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid; })'
)

UC_IMPORT_OLD = 'const sequelize_1 = require("sequelize");\n'
UC_IMPORT_NEW = (
    'const sequelize_1 = require("sequelize");\n'
    '/* ' + MARK + ' */\n'
    'const AdminScopeService_695 = __importDefault(require("../services/AdminScopeService"));\n'
    'const settingsPrivilege695_1 = require("../helpers/settingsPrivilege695");\n'
)

LIST_OLD = '            if (displayType === "dropdown") {\n'
LIST_NEW = (
    '            /* ' + MARK + ': the admin People screen asks with admin_view; a\n'
    '               scoped administrator then sees only the people they cover. */\n'
    '            if ((req.body === null || req.body === void 0 ? void 0 : req.body.admin_view) === true) {\n'
    '                const scoped = yield AdminScopeService_695.default.scopeFilterFor(req.auth);\n'
    '                if (scoped && scoped.where) {\n'
    '                    where[sequelize_1.Op.and] = [...(where[sequelize_1.Op.and] || []), scoped.where];\n'
    '                }\n'
    '            }\n'
    '            if (displayType === "dropdown") {\n'
)

DELETED_OLD = (
    '            const rows = yield DeletedUserService_1.default.listDeleted(company_uuid);\n'
    '            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows, restore_window_hours: 72 });\n'
)
DELETED_NEW = (
    '            let rows = yield DeletedUserService_1.default.listDeleted(company_uuid);\n'
    '            /* ' + MARK + ': the same scope filter for the Removed tab. */\n'
    '            if ((req.body === null || req.body === void 0 ? void 0 : req.body.admin_view) === true) {\n'
    '                const scoped = yield AdminScopeService_695.default.scopeFilterFor(req.auth);\n'
    '                const f = scoped && scoped.filter;\n'
    '                if (f && f.kind === "sites")\n'
    '                    rows = rows.filter((row) => f.site_uuids.includes(String((row && row.site_uuid) || "")));\n'
    '                else if (f && f.kind === "users")\n'
    '                    rows = rows.filter((row) => f.user_uuids.includes(String((row && row.uuid) || "")));\n'
    '                else if (f && f.kind === "none")\n'
    '                    rows = [];\n'
    '            }\n'
    '            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows, restore_window_hours: 72 });\n'
)

UPDATE_OLD = (
    '            if (!getUser) {\n'
    '                return _super.sendError.call(this, res, "User not found");\n'
    '            }\n'
    '            const callerIdentity = yield RoleResolverService_1.default.resolveCaller(userData);\n'
)
UPDATE_NEW = (
    '            if (!getUser) {\n'
    '                return _super.sendError.call(this, res, "User not found");\n'
    '            }\n'
    '            /* ' + MARK + ': privileged settings keys (admin scope, role label,\n'
    '               identity bindings) come only from the stored record. */\n'
    '            if (settings && parsedSettings && typeof parsedSettings === "object") {\n'
    '                parsedSettings = (0, settingsPrivilege695_1.keepStoredPrivileged)(getUser.settings, parsedSettings);\n'
    '                obj["settings"] = typeof settings === "string" ? JSON.stringify(parsedSettings) : parsedSettings;\n'
    '            }\n'
    '            const callerIdentity = yield RoleResolverService_1.default.resolveCaller(userData);\n'
)

SEED_OLD = '                            defaultGeneralSetting = (yield CompanyPolicyService_1.default.seedNewUserSettings('
SEED_NEW = (
    '                            const generatedSettings695 = defaultGeneralSetting;\n'
    '                            defaultGeneralSetting = (yield CompanyPolicyService_1.default.seedNewUserSettings('
)
SEED_AFTER_OLD = (
    '                            yield User_1.default.update({\n'
    '                                settings: defaultGeneralSetting,\n'
)
SEED_AFTER_NEW = (
    '                            /* ' + MARK + ': a new person\'s privileged keys are the generated ones. */\n'
    '                            defaultGeneralSetting = (0, settingsPrivilege695_1.keepStoredPrivileged)(generatedSettings695, defaultGeneralSetting);\n'
    '                            yield User_1.default.update({\n'
    '                                settings: defaultGeneralSetting,\n'
)

AUTH_IMPORT_OLD = 'const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));\n'
AUTH_IMPORT_NEW = (
    'const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));\n'
    '/* ' + MARK + ' */\n'
    'const settingsPrivilege695_1 = require("../helpers/settingsPrivilege695");\n'
)
AUTH_SETTING_OLD = (
    '                yield User_1.default.update({\n'
    '                    [key]: requestData.value,\n'
)
AUTH_SETTING_NEW = (
    '                /* ' + MARK + ': a whole-blob settings save keeps the stored privileged keys. */\n'
    '                if (key === "settings") {\n'
    '                    const kept695 = (0, settingsPrivilege695_1.keepStoredPrivileged)(checkUserExist === null || checkUserExist === void 0 ? void 0 : checkUserExist.settings, requestData.value);\n'
    '                    requestData.value = typeof requestData.value === "string" ? JSON.stringify(kept695) : kept695;\n'
    '                }\n'
    '                yield User_1.default.update({\n'
    '                    [key]: requestData.value,\n'
)

SET_SCOPE_OLD = (
    '            const settings = Object.assign(Object.assign({}, ((_f = target.settings) !== null && _f !== void 0 ? _f : {})), '
    '{ admin_scope: scope });\n'
)
SET_SCOPE_NEW = (
    '            /* ' + MARK + ': who granted it and when, stamped here and nowhere else. */\n'
    '            const settings = Object.assign(Object.assign({}, ((_f = target.settings) !== null && _f !== void 0 ? _f : {})), '
    '{ admin_scope: Object.assign(Object.assign({}, scope), { granted_by: callerUuid, granted_at: new Date().toISOString() }) });\n'
)

SCOPE_READ_OLD = (
    'function scopeFromSettings(settings) {\n'
    '    const source = asObject(settings);\n'
    '    return source ? normaliseAdminScope(source.admin_scope) : null;\n'
    '}\n'
)
SCOPE_READ_NEW = (
    'function scopeFromSettings(settings) {\n'
    '    const source = asObject(settings);\n'
    '    if (!source)\n'
    '        return null;\n'
    '    /* ' + MARK + ': only a scope the scope route wrote counts; anything else\n'
    '       in the blob is ignored and the role default applies. */\n'
    '    const stored = asObject(source.admin_scope);\n'
    '    if (!stored || !stored.granted_by || !stored.granted_at)\n'
    '        return null;\n'
    '    return normaliseAdminScope(source.admin_scope);\n'
    '}\n'
)

BLOCK_OLD = (
    '        stored_scope = (settings === null || settings === void 0 ? void 0 : settings.admin_scope) && '
    'typeof settings.admin_scope === "object" ? settings.admin_scope : null;\n'
)
BLOCK_NEW = (
    '        /* ' + MARK + ': the same trusted reading as every other scope check. */\n'
    '        stored_scope = require("../helpers/adminScope").scopeFromSettings(settings);\n'
)

PLAN = {
    "routers/c12Route.js": [(EXT_OLD, EXT_NEW)],
    "routers/c12UserRoute.js": [(MGR_OLD, MGR_NEW)],
    "controllers/UserController.js": [
        (UC_IMPORT_OLD, UC_IMPORT_NEW),
        (LIST_OLD, LIST_NEW),
        (DELETED_OLD, DELETED_NEW),
        (UPDATE_OLD, UPDATE_NEW),
        (SEED_OLD, SEED_NEW),
        (SEED_AFTER_OLD, SEED_AFTER_NEW),
    ],
    "controllers/AuthController.js": [(AUTH_IMPORT_OLD, AUTH_IMPORT_NEW), (AUTH_SETTING_OLD, AUTH_SETTING_NEW)],
    "services/AdminScopeService.js": [(SET_SCOPE_OLD, SET_SCOPE_NEW)],
    "helpers/adminScope.js": [(SCOPE_READ_OLD, SCOPE_READ_NEW)],
    "lib/blockReach.js": [(BLOCK_OLD, BLOCK_NEW)],
}


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    dist = sys.argv[1]
    dry = "--dry-run" in sys.argv
    out = {}
    problems = []
    for rel, edits in PLAN.items():
        path = os.path.join(dist, rel)
        text = open(path, encoding="utf-8").read()
        if MARK in text:
            continue
        for old, new in edits:
            count = text.count(old)
            if count != 1:
                problems.append(f"{rel}: anchor found {count} times: {old[:70]!r}")
                continue
            text = text.replace(old, new)
        out[rel] = text
    if problems:
        print("NOT PATCHED - the live code is not what this patch was written against:")
        for problem in problems:
            print("  " + problem)
        sys.exit(2)
    helper_target = os.path.join(dist, "helpers", "settingsPrivilege695.js")
    if dry:
        for rel in out:
            print("would change " + rel)
        if not os.path.exists(helper_target):
            print("would add helpers/settingsPrivilege695.js")
        return
    if not os.path.exists(helper_target):
        shutil.copyfile(os.path.join(HERE, "settingsPrivilege695.js"), helper_target)
        print("added helpers/settingsPrivilege695.js")
    for rel, text in out.items():
        path = os.path.join(dist, rel)
        tmp = path + ".tmp-scope-hardening"
        with open(tmp, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.replace(tmp, path)
        print("changed " + rel)


if __name__ == "__main__":
    main()
