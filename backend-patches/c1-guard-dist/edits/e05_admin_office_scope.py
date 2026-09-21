"""default-api dist/helpers/adminScope.js - C3's office axis and PE-6's verbs.

Measured on 104.194.8.181 (`mcm-api-new`), 21 Sep 2026, md5
d2ca5a430ea8bf7c6a9c9c4ae4b20697:

    admin_office_ids     0 occurrences
    ALL_OFFICES_TOKEN    0 occurrences
    person.signout       0 occurrences
    normaliseAdminScope  4 occurrences   <- positive control

Three additive changes.

  PE-6  a group admin also loses sign-out, licence assign/remove and office
        assign, and the body-decides fields gain the office axis, the licence
        and the two admin flags. `person.signout` is already the key the live
        routers/personStateRoute.js hands RequireInScope on POST
        /sign-out/:uuid, so this narrows a route that exists and is reachable.

  C3    normaliseAdminScope reads admin_office_ids with the explicit "ALL"
        token. An ABSENT list falls through to today's reading, so an
        unmigrated row behaves exactly as it does now.

ONE DELIBERATE DIVERGENCE FROM THE SOURCE. The live normaliseAdminScope wraps
its result in withSiteAlias() - the `site_uuids` alias the website's location
pickers read, added live on 15 Sep and never put back into the source. The
source's version returns a bare object and would drop it. The new branch
therefore returns through withSiteAlias() as the rest of this live file does.
Reverting a live control to match an older source is how this project loses
things.
"""

MARKER = "MCM_C3_OFFICE_AXIS_V1"

OLD_EXPORTS = 'exports.SCOPE_CHANGE_MESSAGES = exports.defaultsToMemberGroups = exports.defaultsToManagedGroups = exports.isCompanyWide = exports.isScopeLevel = exports.cleanUuidList = exports.SCOPE_DENY_MESSAGES = exports.SCOPE_LEVELS = exports.SUPERVISOR_CONFIGURE_KEYS = exports.GROUP_IDENTITY_FIELDS = exports.GROUP_BODY_DECIDES_KEYS = exports.GROUP_IDENTITY_KEYS = void 0;'
NEW_EXPORTS = "exports.ALL_OFFICES_TOKEN = " + OLD_EXPORTS

OLD_KEYS = '''exports.GROUP_IDENTITY_KEYS = [
    "account_setting.access.USER.action.delete",
    "account_setting.access.USER.action.restore",
    "person.suspend",
    "person.reactivate",
];'''
NEW_KEYS = '''exports.GROUP_IDENTITY_KEYS = [
    "account_setting.access.USER.action.delete",
    "account_setting.access.USER.action.restore",
    "person.suspend",
    "person.reactivate",
    /*''' + MARKER + ''' - PE-6: ending sessions, spending a licence and moving offices are not a group admin's. */
    "person.signout",
    "licence.assign",
    "licence.remove",
    "office.assign",
];'''

OLD_FIELDS = '''exports.GROUP_IDENTITY_FIELDS = [
    "first_name",
    "last_name",
    "email",
    "phone",
    "extension",
    "site_uuid",
    "role_uuid",
    "custom_role_uuid",
    "caller_id",
];'''
NEW_FIELDS = '''exports.GROUP_IDENTITY_FIELDS = [
    "first_name",
    "last_name",
    "email",
    "phone",
    "extension",
    "site_uuid",
    "role_uuid",
    "custom_role_uuid",
    "caller_id",
    /* PE-6: an edit that sets is_admin or widens admin_office_ids is a grant. */
    "office_id",
    "admin_office_ids",
    "is_admin",
    "is_account_owner",
    "licence",
    "license",
    "plan_uuid",
];'''

OLD_LEVELS = 'exports.SCOPE_LEVELS = ["company", "location", "group"];'
NEW_LEVELS = OLD_LEVELS + '''
/* C1's explicit "every office" choice: a token, never an absence. */
exports.ALL_OFFICES_TOKEN = "ALL";'''

OLD_NORMALISE = '''function normaliseAdminScope(raw) {
    var _a;
    const source = asObject(raw);
    if (!source)
        return null;
    const level = String((_a = source.level) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();'''
NEW_NORMALISE = '''function normaliseAdminScope(raw) {
    var _a;
    const source = asObject(raw);
    if (!source)
        return null;
    /* admin_office_ids wins over level/location_uuids: it can say ALL out loud.
       "ALL" -> company, [] -> location covering NOBODY, [ids] -> those offices,
       ABSENT -> fall through to today's reading. */
    if (source.admin_office_ids !== undefined && source.admin_office_ids !== null) {
        const offices = source.admin_office_ids;
        if (String(offices).trim().toUpperCase() === exports.ALL_OFFICES_TOKEN) {
            return withSiteAlias({ level: "company", location_uuids: [], group_uuids: [] });
        }
        if (Array.isArray(offices)) {
            if (offices.some((item) => String(item === null || item === undefined ? "" : item).trim().toUpperCase() === exports.ALL_OFFICES_TOKEN)) {
                return withSiteAlias({ level: "company", location_uuids: [], group_uuids: [] });
            }
            return withSiteAlias({ level: "location", location_uuids: (0, exports.cleanUuidList)(offices), group_uuids: [] });
        }
        /* Neither the token nor a list: unreadable. Fall through rather than guess. */
    }
    const level = String((_a = source.level) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();'''

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "helpers/adminScope.js",
    "expected_md5": "d2ca5a430ea8bf7c6a9c9c4ae4b20697",
    "anchors": [
        ("function withSiteAlias(", 1),
        ("exports.cleanUuidList = cleanUuidList;", 1),
        (OLD_EXPORTS, 1),
        (OLD_KEYS, 1),
        (OLD_FIELDS, 1),
        (OLD_LEVELS, 1),
        (OLD_NORMALISE, 1),
    ],
    "edits": [
        ("export ALL_OFFICES_TOKEN", OLD_EXPORTS, NEW_EXPORTS, 1),
        ("PE-6 identity verbs", OLD_KEYS, NEW_KEYS, 1),
        ("PE-6 body-decides fields", OLD_FIELDS, NEW_FIELDS, 1),
        ("ALL_OFFICES_TOKEN", OLD_LEVELS, NEW_LEVELS, 1),
        ("C3 office axis in normaliseAdminScope", OLD_NORMALISE, NEW_NORMALISE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
