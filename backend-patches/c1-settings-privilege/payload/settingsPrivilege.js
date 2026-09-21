"use strict";
/* The privileged keys inside users.settings, and the one place they are stripped. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCOPE_PROVENANCE_FIELDS = exports.PRIVILEGED_KEY_NAMES = exports.PRIVILEGED_SETTINGS_KEYS = void 0;
exports.parseSettings = parseSettings;
exports.stripPrivileged = stripPrivileged;
exports.mergeSettings = mergeSettings;
exports.scopeHasProvenance = scopeHasProvenance;
exports.stampScopeProvenance = stampScopeProvenance;
exports.PRIVILEGED_SETTINGS_KEYS = [
    // helpers/adminScope scopeFromSettings -> AdminScopeService, PermissionGuard, ScopeListFilter, lib/blockReach
    { key: "admin_scope", read_by: "helpers/adminScope.ts scopeFromSettings" },
    // the office axis the same scope is read from; "ALL" means the whole company
    { key: "admin_office_ids", read_by: "helpers/adminScope.ts normaliseAdminScope" },
    // the screens' admin flag; authority if it is ever believed
    { key: "is_admin", read_by: "screen contract PERSON_SCOPE_SET" },
    // the owner flag; authority if it is ever believed
    { key: "is_account_owner", read_by: "screen contract PERSON_SCOPE_SET" },
    // helpers/CommonHelper reads settings.role.label for control flow; CRMController copies .value into users.role
    { key: "role", read_by: "helpers/CommonHelper.ts, controllers/CRMController.ts (dead, D-11)" },
    // the same grant under another name
    { key: "role_uuid", read_by: "services/RoleResolverService.ts" },
    // the same grant under another name
    { key: "custom_role_uuid", read_by: "services/RoleResolverService.ts" },
    // the department / contact-centre membership grant
    { key: "membership_role", read_by: "services/QueueDutyScopeService.ts" },
    { key: "membership_roles", read_by: "services/QueueDutyScopeService.ts" },
    // services/ScimService resolves a person from it, so it is an identity binding
    { key: "scim_external_id", read_by: "services/ScimService.ts filter externalId" },
    // a permission tree written by hand
    { key: "permission", read_by: "helpers/permissionTree.ts" },
    { key: "permissions", read_by: "helpers/permissionTree.ts" },
];
/* voicemail_pin is deliberately NOT privileged here. It is a credential, but a
   person legitimately sets their own, and it already has two dedicated guards:
   middlewares/VoicemailPinPolicy (the company length rule) and
   middlewares/CompanyPolicyLock withStoredPrivatePin (the locked-policy case). */
exports.PRIVILEGED_KEY_NAMES = exports.PRIVILEGED_SETTINGS_KEYS.map((entry) => entry.key);
const isPrivileged = (key) => exports.PRIVILEGED_KEY_NAMES.includes(key);
function parseSettings(raw) {
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return {
                object: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null,
                wasString: true,
            };
        }
        catch (error) {
            return { object: null, wasString: true };
        }
    }
    if (raw && typeof raw === "object" && !Array.isArray(raw))
        return { object: raw, wasString: false };
    return { object: null, wasString: false };
}
/** Remove every privileged key from a client-supplied blob. */
function stripPrivileged(raw) {
    const { object } = parseSettings(raw);
    const out = {};
    const stripped = [];
    if (!object)
        return { object: out, stripped };
    for (const key of Object.keys(object)) {
        if (isPrivileged(key)) {
            stripped.push(key);
            continue;
        }
        out[key] = object[key];
    }
    return { object: out, stripped };
}
/**
 * The one choke point. The client's blob loses every privileged key; the stored
 * record's privileged keys are put back. A client can change anything else it
 * likes, and cannot change any of these at all.
 */
function mergeSettings(args) {
    const { object: storedObject } = parseSettings(args.stored);
    const { wasString } = parseSettings(args.incoming);
    const { object, stripped } = stripPrivileged(args.incoming);
    const preserved = [];
    if (storedObject) {
        for (const key of exports.PRIVILEGED_KEY_NAMES) {
            if (!Object.prototype.hasOwnProperty.call(storedObject, key))
                continue;
            object[key] = storedObject[key];
            preserved.push(key);
        }
    }
    return { value: wasString ? JSON.stringify(object) : object, stripped, preserved };
}
/* ------------------------------------------------------------------------ */
/* Provenance on a stored admin scope                                        */
/* ------------------------------------------------------------------------ */
/* A scope is only believed when the admin-scope route wrote it, and that route
   is the only thing that stamps these two fields. 0 of 4,189 live users carry
   an admin_scope today (181, 21 Sep 2026), so requiring provenance costs
   nothing and no real person loses reach. */
exports.SCOPE_PROVENANCE_FIELDS = ["granted_by", "granted_at"];
const text = (value) => String(value !== null && value !== void 0 ? value : "").trim();
/** Does this stored scope carry the provenance the admin-scope route stamps? */
function scopeHasProvenance(raw) {
    const { object } = parseSettings(raw);
    if (!object)
        return false;
    return text(object.granted_by).length > 0 && text(object.granted_at).length > 0;
}
/** Stamp a scope the admin-scope route has just decided on. */
function stampScopeProvenance(scope, grantedBy, at) {
    return Object.assign(Object.assign({}, scope), { granted_by: text(grantedBy), granted_at: (at !== null && at !== void 0 ? at : new Date()).toISOString() });
}
