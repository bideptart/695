"use strict";
/* Admin scope - WHO an administrator may act on. The pure part.
 *
 * A role (helpers/permissionTree.ts) answers "what may this person do": edit
 * people, delete people. It has no answer for "to whom", so a role that may
 * edit people may edit everybody in the company. This is the second half:
 * scope is a property of the grant. "Location admin, in Delhi." "Group admin,
 * for Sales."
 *
 * WHERE IT LIVES. On the person's own row:
 *
 *   users.settings.admin_scope = {
 *     level:          'company' | 'location' | 'group',
 *     location_uuids: string[],   // sites.uuid, only read when level = location
 *     group_uuids:    string[],   // ring_groups.uuid (the tenant's departments),
 *                                 // only read when level = group
 *   }
 *
 * WHAT A PERSON ACTUALLY REACHES (effectiveScope). The stored key is not the
 * answer on its own: reach is derived from the ROLE, and the stored key can
 * only narrow it or, for a location admin, widen it to the whole company.
 *
 *   ADMIN (owner)          the whole company, always; a stored key is ignored.
 *   MANAGER (location      stored location -> those locations;
 *     admin)               stored company  -> the whole company (explicit: the
 *                          owner made them a regional / company-wide admin);
 *                          stored group, or nothing -> their own site
 *                          (users.site_uuid); no site -> nobody but themselves.
 *   SUB-ADMIN (group       always level group. stored group -> those groups;
 *     admin)               anything else, or nothing -> the groups they MANAGE
 *                          (departments whose manager is this person); none ->
 *                          nobody but themselves.
 *   SUPERVISOR             always level group, always the groups they are a
 *                          MEMBER of. A stored key is ignored: their scope is
 *                          not set by hand. A supervisor watches and helps;
 *                          they configure nothing (see the SUPERVISOR rules
 *                          in decideScopeAccess). None -> nobody but themselves.
 *   AGENT / unresolved     nobody but themselves.
 *
 * A custom role behaves as the system role it hangs off; the role resolver
 * folds that in before anything here is called.
 *
 * THE DECISION (decideScopeAccess), in order:
 *   1. The account owner (ADMIN) is never scoped.
 *   2. Acting on yourself is never scoped (the tree's self rule already applies).
 *   3. No scope, or level = company: allowed.
 *   4. level = location: the target's site_uuid must be one of location_uuids.
 *      A target with no site is refused - guessing "probably mine" is how an
 *      administrator edits somebody in another city.
 *   5. level = group: the target must be a member of one of group_uuids.
 *   6. level = group, and the action is an identity action (remove, change
 *      role, restore, suspend, reactivate, or an edit that carries identity
 *      fields): refused, whoever the target is. See GROUP_IDENTITY_KEYS.
 *   2b. A SUPERVISOR (checked right after "self", before any scope reading):
 *      identity actions are refused exactly as for a group admin, and the
 *      people edit key is refused even without identity fields - a
 *      supervisor configures nothing. What is left for them is membership
 *      and duty verbs on the members of their own groups.
 *
 * WHO MAY SET A SCOPE (decideScopeChange):
 *   1. A caller whose role cannot be resolved is refused. Fail closed.
 *   2. Nobody changes their own scope.
 *   3. Only the account owner (ADMIN) and an account admin (MANAGER) set scope.
 *   4. A caller who is themselves scoped (not company-wide) sets nobody's scope:
 *      otherwise a location admin hands out reach they do not have.
 *   5. The owner is never scoped, so no scope is written on the owner.
 *   5b. A supervisor reaches the groups they belong to. Their scope is not
 *      set by hand.
 *   6. Only the owner changes a MANAGER's scope.
 *   7. Scope is written on administrators only (MANAGER, SUB-ADMIN, or a custom
 *      role hanging off one of them). An AGENT administers nobody.
 *   8. The level must fit the role: a group admin (SUB-ADMIN) is only ever
 *      written a group scope; a location admin (MANAGER) a location or the
 *      whole company, never a group.
 *
 * Everything here is pure: no database, no express, no imports.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCOPE_CHANGE_MESSAGES = exports.defaultsToMemberGroups = exports.defaultsToManagedGroups = exports.isCompanyWide = exports.isScopeLevel = exports.cleanUuidList = exports.SCOPE_DENY_MESSAGES = exports.SCOPE_LEVELS = exports.SUPERVISOR_CONFIGURE_KEYS = exports.GROUP_IDENTITY_FIELDS = exports.GROUP_BODY_DECIDES_KEYS = exports.GROUP_IDENTITY_KEYS = void 0;
exports.identityFieldsIn = identityFieldsIn;
exports.isIdentityAction = isIdentityAction;
exports.isSupervisorConfigureAction = isSupervisorConfigureAction;
exports.normaliseAdminScope = normaliseAdminScope;
exports.withSiteAlias = withSiteAlias;
exports.scopeFromSettings = scopeFromSettings;
exports.effectiveScope = effectiveScope;
exports.decideScopeAccess = decideScopeAccess;
exports.scopeFilter = scopeFilter;
exports.levelFitsRole = levelFitsRole;
exports.decideScopeChange = decideScopeChange;
exports.checkScopeValue = checkScopeValue;
/* A GROUP admin owns membership and duty, never identity.
 *
 * Every reference product we studied splits the two: the person who runs a
 * group can add and drop members, change their duty and their skills in the
 * group, and cannot change who a person is (name, e-mail, phone, extension,
 * location, role) or remove them. Those verbs belong to a location admin or
 * the account owner. The two tables below are that line, written down once;
 * decideScopeAccess reads them when the caller's scope is "group". A key or
 * field not listed here is a membership verb and passes on group membership
 * alone. Location-scoped and company-wide admins are not read against them. */
exports.GROUP_IDENTITY_KEYS = [
    "account_setting.access.USER.action.delete",
    "account_setting.access.USER.action.restore",
    "person.suspend",
    "person.reactivate",
];
/** Keys whose body decides: an edit is a membership verb (duty, group
    standing, settings) unless the body carries an identity field. Other keys
    are not read against the body, so a duty call that happens to carry an
    extension is not mistaken for an identity edit. */
exports.GROUP_BODY_DECIDES_KEYS = ["account_setting.access.USER.action.edit"];
/** Body fields that change who a person is. An edit carrying any of them is an
    identity edit. This also covers /assign-role-bulk-users, whose body always
    carries role_uuid under the same edit key. */
exports.GROUP_IDENTITY_FIELDS = [
    "first_name",
    "last_name",
    "email",
    "phone",
    "extension",
    "site_uuid",
    "role_uuid",
    "custom_role_uuid",
    "caller_id",
];
/** Present and not blank: undefined, null and "" are "not sent". */
const carries = (body, field) => {
    const value = body[field];
    return value !== undefined && value !== null && String(value).trim() !== "";
};
/** The identity fields a request body carries, in table order. */
function identityFieldsIn(body) {
    const source = body && typeof body === "object" && !Array.isArray(body) ? body : null;
    if (!source)
        return [];
    return exports.GROUP_IDENTITY_FIELDS.filter((field) => carries(source, field));
}
/** Is this an identity action - one a group admin never gets? */
function isIdentityAction(action) {
    if (!action)
        return false;
    if (exports.GROUP_IDENTITY_KEYS.includes(action.key))
        return true;
    if (!exports.GROUP_BODY_DECIDES_KEYS.includes(action.key))
        return false;
    return identityFieldsIn(action.body).length > 0;
}
/* A SUPERVISOR configures nothing. On top of the identity line above, the
   people edit key is refused for them whatever the body carries: a person's
   settings, forwarding and standing are configuration, and configuration is
   a group or location admin's job. Duty (duty.others) is not on this list -
   it is the supervisor's one write on a person, and it is gated by the
   company switch in constants/workdayPermissions.ts, not here. */
exports.SUPERVISOR_CONFIGURE_KEYS = ["account_setting.access.USER.action.edit"];
/** Is this a configuration verb - one a supervisor never gets, identity or not? */
function isSupervisorConfigureAction(action) {
    return !!action && exports.SUPERVISOR_CONFIGURE_KEYS.includes(action.key);
}
exports.SCOPE_LEVELS = ["company", "location", "group"];
exports.SCOPE_DENY_MESSAGES = {
    outside_location: "That person is at a location you do not manage.",
    no_location: "That person has no location set, so a location admin cannot change them. Set their location first.",
    outside_group: "That person is not in a group you manage.",
    no_group: "That person is not in any group, so a group admin cannot change them.",
    group_identity: "A group admin can change duty, skills and group membership. Changing who a person is, their role, or removing them needs a location admin or the account owner.",
    supervisor_configure: "A supervisor watches and helps the people in their groups. Changing a person's settings needs a group or location admin.",
    empty_scope: "Your admin scope covers nobody. Ask the account owner to check it.",
};
const isUuidLike = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value !== null && value !== void 0 ? value : "").trim());
/** Trim, drop blanks and non-uuids, de-duplicate, keep order. */
const cleanUuidList = (list) => {
    if (!Array.isArray(list))
        return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const value = String(item !== null && item !== void 0 ? item : "").trim();
        if (!value || !isUuidLike(value) || seen.has(value))
            continue;
        seen.add(value);
        out.push(value);
    }
    return out;
};
exports.cleanUuidList = cleanUuidList;
const asObject = (value) => {
    if (typeof value === "string") {
        try {
            return asObject(JSON.parse(value));
        }
        catch (error) {
            return null;
        }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
};
const isScopeLevel = (value) => exports.SCOPE_LEVELS.includes(String(value !== null && value !== void 0 ? value : "").trim().toLowerCase());
exports.isScopeLevel = isScopeLevel;
/**
 * `users.settings.admin_scope` as stored -> a scope, or null when there is
 * none worth reading (absent, unparseable, unknown level). Null means "nothing
 * stored": effectiveScope then falls back to what the role gives. The lists
 * the level does not use are dropped so a stale location list cannot come
 * back when the level changes.
 */
function normaliseAdminScope(raw) {
    var _a;
    const source = asObject(raw);
    if (!source)
        return null;
    const level = String((_a = source.level) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
    if (!(0, exports.isScopeLevel)(level))
        return null;
    /* `site_uuids` is the same list under the name the website's location
       pickers use (a scope of several locations, 15 Sep 2026). Either name is
       read; `location_uuids` wins when both are sent. Both are written back
       (see withSiteAlias) so either reader finds the list. */
    const locations = Array.isArray(source.location_uuids) ? source.location_uuids : source.site_uuids;
    return withSiteAlias({
        level,
        location_uuids: level === "location" ? (0, exports.cleanUuidList)(locations) : [],
        group_uuids: level === "group" ? (0, exports.cleanUuidList)(source.group_uuids) : [],
    });
}
/** The scope with `site_uuids` mirroring `location_uuids`. */
function withSiteAlias(scope) {
    return Object.assign(Object.assign({}, scope), { site_uuids: [...scope.location_uuids] });
}
/** The whole `settings` blob -> the scope on it, or null. */
function scopeFromSettings(settings) {
    const source = asObject(settings);
    return source ? normaliseAdminScope(source.admin_scope) : null;
}
/** Company-wide, whether written down or absent. Pure callers that hand a raw
    stored scope straight to decideScopeAccess keep the old reading (absent =
    company); the service never does that any more - it passes effectiveScope. */
const isCompanyWide = (scope) => !scope || scope.level === "company";
exports.isCompanyWide = isCompanyWide;
const companyScope = () => ({ level: "company", location_uuids: [], group_uuids: [] });
const locationScope = (uuids) => ({ level: "location", location_uuids: (0, exports.cleanUuidList)(uuids), group_uuids: [] });
const groupScope = (uuids) => ({ level: "group", location_uuids: [], group_uuids: (0, exports.cleanUuidList)(uuids) });
/**
 * The reach a person actually has. Reach is derived from the role; the stored
 * scope can only narrow it, or - for a location admin - widen it to the whole
 * company when the owner says so. Why: a group admin runs groups, a location
 * admin runs a location, and whole-company reach is something an owner grants
 * on purpose. Every reference product we studied derives reach from the role
 * this way rather than defaulting every administrator to everybody, and the
 * product owner chose that industry standard. Nobody is ever wider than their
 * role allows because a key was left blank or written at the wrong level.
 *
 *   ADMIN       company, always. A stored key is ignored.
 *   MANAGER     stored location / company -> as stored. Stored group, or
 *               nothing -> their own site; no site -> an empty location list
 *               (nobody but themselves - fail closed, do not guess).
 *   SUB-ADMIN   always group. Stored group -> as stored. Anything else, or
 *               nothing -> the groups they manage; none -> an empty group list.
 *   SUPERVISOR  always group, always the groups they BELONG to. A stored key
 *               is never read: a supervisor's scope is not set by hand.
 *               In no group -> an empty group list.
 *   AGENT/null  nobody but themselves (an empty location list; decideScopeAccess
 *               and scopeFilter already read that as "only me").
 */
function effectiveScope(input) {
    var _a, _b, _c;
    const { role, stored } = input;
    if (role === "ADMIN")
        return { scope: companyScope(), source: "role-default" };
    if (role === "MANAGER") {
        if ((stored === null || stored === void 0 ? void 0 : stored.level) === "location" || (stored === null || stored === void 0 ? void 0 : stored.level) === "company")
            return { scope: stored, source: "stored" };
        const site = String((_a = input.site_uuid) !== null && _a !== void 0 ? _a : "").trim();
        return { scope: locationScope(site ? [site] : []), source: "role-default" };
    }
    if (role === "SUB-ADMIN") {
        if ((stored === null || stored === void 0 ? void 0 : stored.level) === "group")
            return { scope: stored, source: "stored" };
        return { scope: groupScope((_b = input.managed_group_uuids) !== null && _b !== void 0 ? _b : []), source: "role-default" };
    }
    if (role === "SUPERVISOR") {
        return { scope: groupScope((_c = input.member_group_uuids) !== null && _c !== void 0 ? _c : []), source: "role-default" };
    }
    return { scope: locationScope([]), source: "role-default" };
}
/** Will effectiveScope need the person's managed groups? True only for a
    group admin with no usable stored group scope - so the service does not
    call tenant-api for every location admin on every request. */
const defaultsToManagedGroups = (role, stored) => role === "SUB-ADMIN" && (stored === null || stored === void 0 ? void 0 : stored.level) !== "group";
exports.defaultsToManagedGroups = defaultsToManagedGroups;
/** Will effectiveScope need the person's OWN group memberships? Only a
    supervisor's reach is read off membership. */
const defaultsToMemberGroups = (role) => role === "SUPERVISOR";
exports.defaultsToMemberGroups = defaultsToMemberGroups;
const same = (a, b) => String(a !== null && a !== void 0 ? a : "").trim() === String(b !== null && b !== void 0 ? b : "").trim();
/** May the caller, given their scope, act on this target person at all? */
function decideScopeAccess(input) {
    var _a;
    const { callerRole, callerUuid, scope, target, action } = input;
    if (callerRole === "ADMIN")
        return { ok: true, reason: "owner" };
    if (same(callerUuid, target.uuid))
        return { ok: true, reason: "self" };
    /* A supervisor configures nothing, whatever scope they arrive with (their
       effective scope is always a group list, but a pure caller might pass
       none): the identity line a group admin has, and the people edit key
       on top of it. Checked before membership so the answer says why. */
    if (callerRole === "SUPERVISOR") {
        if (isIdentityAction(action)) {
            return { ok: false, reason: "group_identity", message: exports.SCOPE_DENY_MESSAGES.group_identity };
        }
        if (isSupervisorConfigureAction(action)) {
            return { ok: false, reason: "supervisor_configure", message: exports.SCOPE_DENY_MESSAGES.supervisor_configure };
        }
    }
    if ((0, exports.isCompanyWide)(scope))
        return { ok: true, reason: "company" };
    if (scope.level === "location") {
        if (scope.location_uuids.length === 0) {
            return { ok: false, reason: "empty_scope", message: exports.SCOPE_DENY_MESSAGES.empty_scope };
        }
        const site = String((_a = target.site_uuid) !== null && _a !== void 0 ? _a : "").trim();
        if (!site)
            return { ok: false, reason: "no_location", message: exports.SCOPE_DENY_MESSAGES.no_location };
        return scope.location_uuids.includes(site)
            ? { ok: true, reason: "location" }
            : { ok: false, reason: "outside_location", message: exports.SCOPE_DENY_MESSAGES.outside_location };
    }
    /* group. Membership and duty only: a group admin never removes, re-roles,
       suspends or rewrites the identity of a member, however well they are
       inside the group. Checked before membership so the answer says why. */
    if (isIdentityAction(action)) {
        return { ok: false, reason: "group_identity", message: exports.SCOPE_DENY_MESSAGES.group_identity };
    }
    if (scope.group_uuids.length === 0) {
        return { ok: false, reason: "empty_scope", message: exports.SCOPE_DENY_MESSAGES.empty_scope };
    }
    const memberships = (0, exports.cleanUuidList)(target.group_uuids);
    if (memberships.length === 0)
        return { ok: false, reason: "no_group", message: exports.SCOPE_DENY_MESSAGES.no_group };
    return memberships.some((uuid) => scope.group_uuids.includes(uuid))
        ? { ok: true, reason: "group" }
        : { ok: false, reason: "outside_group", message: exports.SCOPE_DENY_MESSAGES.outside_group };
}
/**
 * The list-side twin of decideScopeAccess: what /api/user/list should be
 * narrowed to. `users` carries the members of the caller's groups (resolved by
 * the service); the caller themselves is always included so the list never
 * loses the person reading it.
 */
function scopeFilter(input) {
    const { callerRole, callerUuid, scope } = input;
    if (callerRole === "ADMIN" || (0, exports.isCompanyWide)(scope))
        return { kind: "all" };
    if (scope.level === "location") {
        return scope.location_uuids.length ? { kind: "sites", site_uuids: [...scope.location_uuids] } : { kind: "none" };
    }
    if (!scope.group_uuids.length)
        return { kind: "none" };
    const members = (0, exports.cleanUuidList)(input.groupMemberUuids);
    const me = String(callerUuid !== null && callerUuid !== void 0 ? callerUuid : "").trim();
    if (me && !members.includes(me))
        members.push(me);
    return { kind: "users", user_uuids: members };
}
exports.SCOPE_CHANGE_MESSAGES = {
    UNRESOLVED_CALLER: "Your role could not be determined, so this change was not made. Ask an administrator to check your account.",
    OWN_SCOPE: "You cannot change your own admin scope. Ask the account owner to do it.",
    NOT_ALLOWED: "Only the account owner or an account admin can set an admin scope.",
    CALLER_SCOPED: "Only an administrator over the whole company can set admin scopes.",
    OWNER_TARGET: "The account owner always covers the whole company. Their scope cannot be changed.",
    SUPERVISOR_TARGET: "A supervisor reaches the groups they belong to. Their scope is not set by hand.",
    MANAGER_TARGET: "Only the account owner can change an account admin's scope.",
    NOT_AN_ADMIN: "Admin scope applies to administrators only. Give this person an admin role first.",
    GROUP_ADMIN_LEVEL: "A group admin's reach is the groups they run. To give someone a location or the whole company, make them a Location admin.",
    LOCATION_ADMIN_LEVEL: "A location admin's reach is a location or the whole company. Groups are for group admins.",
};
const refuse = (message) => ({ ok: false, status: 403, message });
/**
 * Does this level fit the target's role? A group admin (SUB-ADMIN, or a custom
 * role under it) is only ever written a group scope; a location admin
 * (MANAGER, or a custom role under it) a location or the whole company. Null
 * when it fits, or when no level was given (the value check reports a missing
 * level itself). The same line effectiveScope draws, so nothing can be stored
 * that the effective reading would then silently overrule.
 */
function levelFitsRole(targetRole, level) {
    const wanted = String(level !== null && level !== void 0 ? level : "").trim().toLowerCase();
    if (!(0, exports.isScopeLevel)(wanted))
        return null;
    /* No level fits a supervisor: their reach is membership, never a key. */
    if (targetRole === "SUPERVISOR")
        return exports.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET;
    if (targetRole === "SUB-ADMIN" && wanted !== "group")
        return exports.SCOPE_CHANGE_MESSAGES.GROUP_ADMIN_LEVEL;
    if (targetRole === "MANAGER" && wanted === "group")
        return exports.SCOPE_CHANGE_MESSAGES.LOCATION_ADMIN_LEVEL;
    return null;
}
/**
 * May `caller` set `target`'s scope, at this `level`? The lists inside the
 * value are checked separately (checkScopeValue); `caller.scope` is the
 * caller's EFFECTIVE scope, so a location admin left at their role default
 * is scoped and sets nobody's.
 */
function decideScopeChange(args) {
    var _a;
    const { caller, target } = args;
    if (!caller.systemRole)
        return refuse(exports.SCOPE_CHANGE_MESSAGES.UNRESOLVED_CALLER);
    if (same(caller.uuid, target.uuid))
        return refuse(exports.SCOPE_CHANGE_MESSAGES.OWN_SCOPE);
    if (caller.systemRole !== "ADMIN" && caller.systemRole !== "MANAGER")
        return refuse(exports.SCOPE_CHANGE_MESSAGES.NOT_ALLOWED);
    if (caller.systemRole !== "ADMIN" && !(0, exports.isCompanyWide)((_a = caller.scope) !== null && _a !== void 0 ? _a : null))
        return refuse(exports.SCOPE_CHANGE_MESSAGES.CALLER_SCOPED);
    if (target.systemRole === "ADMIN")
        return refuse(exports.SCOPE_CHANGE_MESSAGES.OWNER_TARGET);
    /* A supervisor reaches the groups they belong to. Their scope is not set by hand. */
    if (target.systemRole === "SUPERVISOR")
        return refuse(exports.SCOPE_CHANGE_MESSAGES.SUPERVISOR_TARGET);
    if (target.systemRole === "MANAGER" && caller.systemRole !== "ADMIN")
        return refuse(exports.SCOPE_CHANGE_MESSAGES.MANAGER_TARGET);
    if (target.systemRole !== "MANAGER" && target.systemRole !== "SUB-ADMIN")
        return refuse(exports.SCOPE_CHANGE_MESSAGES.NOT_AN_ADMIN);
    const misfit = levelFitsRole(target.systemRole, args.level);
    if (misfit)
        return refuse(misfit);
    return { ok: true };
}
/**
 * Is a requested scope value well-formed and does everything it names exist?
 * `knownLocations` / `knownGroups` are the company's own ids. Returns the
 * problems in the order somebody would fix them; empty = fine.
 */
function checkScopeValue(raw, known, 
/** The target's role; when given, a level that does not fit it is a problem too. */
targetRole) {
    var _a, _b;
    const problems = [];
    const source = (_a = asObject(raw)) !== null && _a !== void 0 ? _a : {};
    const level = String((_b = source.level) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
    if (!(0, exports.isScopeLevel)(level)) {
        problems.push({ field: "level", message: "Choose Company, Locations or Groups." });
        return { scope: null, problems };
    }
    if (targetRole !== undefined) {
        const misfit = levelFitsRole(targetRole, level);
        if (misfit) {
            problems.push({ field: "level", message: misfit });
            return { scope: null, problems };
        }
    }
    const scope = normaliseAdminScope(Object.assign(Object.assign({}, source), { level }));
    if (level === "location") {
        if (scope.location_uuids.length === 0) {
            problems.push({ field: "location_uuids", message: "Pick at least one location, or this admin covers nobody." });
        }
        const unknown = scope.location_uuids.filter((uuid) => !known.locations.includes(uuid));
        if (unknown.length) {
            problems.push({ field: "location_uuids", message: `These locations do not exist in your company: ${unknown.join(", ")}.` });
        }
    }
    if (level === "group") {
        if (scope.group_uuids.length === 0) {
            problems.push({ field: "group_uuids", message: "Pick at least one group, or this admin covers nobody." });
        }
        const unknown = scope.group_uuids.filter((uuid) => !known.groups.includes(uuid));
        if (unknown.length) {
            problems.push({ field: "group_uuids", message: `These groups do not exist in your company: ${unknown.join(", ")}.` });
        }
    }
    return { scope, problems };
}
