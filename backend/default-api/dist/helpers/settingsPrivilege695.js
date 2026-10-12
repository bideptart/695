"use strict";
/* MCM_ADMIN_SCOPE_HARDENING_V1
 *
 * Keys in users.settings that decide what somebody may do or who they are. A
 * browser may send a whole settings blob (the person drawer, the self-service
 * setting save); these keys are always taken from the stored record instead,
 * and dropped when nothing is stored. The admin scope is written only by
 * POST /api/person/scope/:uuid (AdminScopeService.setScope). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.keepStoredPrivileged = exports.asSettingsObject = exports.PRIVILEGED_SETTINGS_KEYS = void 0;

exports.PRIVILEGED_SETTINGS_KEYS = [
    "admin_scope",
    "admin_office_ids",
    "is_admin",
    "is_account_owner",
    "role",
    "role_uuid",
    "custom_role_uuid",
    "membership_role",
    "membership_roles",
    "scim_external_id",
    "permission",
    "permissions",
];

const asSettingsObject = (raw) => {
    if (raw === null || raw === undefined || raw === "")
        return {};
    if (typeof raw === "string") {
        try {
            return asSettingsObject(JSON.parse(raw));
        }
        catch (error) {
            return {};
        }
    }
    return typeof raw === "object" && !Array.isArray(raw) ? raw : {};
};
exports.asSettingsObject = asSettingsObject;

/** The incoming blob with every privileged key replaced by the stored copy. */
const keepStoredPrivileged = (stored, incoming, keys = exports.PRIVILEGED_SETTINGS_KEYS) => {
    const from = (0, exports.asSettingsObject)(stored);
    const out = Object.assign({}, (0, exports.asSettingsObject)(incoming));
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(from, key))
            out[key] = from[key];
        else
            delete out[key];
    }
    return out;
};
exports.keepStoredPrivileged = keepStoredPrivileged;
