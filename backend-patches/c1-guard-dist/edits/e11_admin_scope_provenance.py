"""default-api dist/helpers/adminScope.js - D-1 parts 2 and 3, the half with no deploy path.

N-1 in docs/REAUDIT-SECURITY-2026-09-21.md. `c1-settings-privilege/README.md`
lists three changes; only the first - the choke point that stops a person
writing a scope onto themselves through the settings blob - has a dist patcher.
Provenance and the admin-scope route's three rules exist ONLY in the TypeScript
source patch, so deploying the whole documented package still leaves
`effectiveScope` believing ANY stored scope and the route on its old rule set.

Measured on 104.194.8.181 (`mcm-api-new`, `hostname` = `reliablesite`),
21 Sep 2026, read-only, md5 d2ca5a430ea8bf7c6a9c9c4ae4b20697:

    granted_by            0 occurrences   (0 files in the WHOLE live dist)
    scopeContains         0 occurrences
    scopeIsGranted        0 occurrences
    admin_scope           3 occurrences   <- positive control, the search works
    normaliseAdminScope   5 occurrences   <- positive control
    zzfakekeyzz           0 occurrences   <- negative control

Live blast radius today: 0 of 4,190 users hold an `admin_scope` at all, so this
is a MISSING CONTROL, not a live exposure - and it becomes one the moment the
first scope is granted, which is exactly what the C1 package exists to enable.

THREE THINGS THIS INSTALLS

  1  PROVENANCE CARRIED. `normaliseAdminScope` keeps `granted_by`/`granted_at`
     off the stored blob, untouched.

  2  A SCOPE WITHOUT PROVENANCE IS ABSENT. `effectiveScope` reads an unstamped
     stored scope as if nothing were stored, so the role default applies, and
     says so on its result as `ignored_stored: "no_provenance"` for the service
     to log. `defaultsToManagedGroups` agrees, or a group admin with an
     unstamped scope would skip the membership lookup and then be given the
     role default with an empty list - narrower than the truth.

  3  THE THREE RULES on `decideScopeChange`: nobody grants wider than their own
     (`scopeContains`), nobody edits their own (already live - kept, not
     rewritten), and only an account owner grants the whole company / every
     office.

WHY WRAPPERS RATHER THAN EDITS INSIDE THE TWO FUNCTIONS. `normaliseAdminScope`
and `effectiveScope` each have four return paths, and e05 adds three more to
the first. Editing each return would make this edit depend on whether e05 has
been applied, and would break the moment a fourth arrives. Wrapping the
function header instead touches ONE site, covers every return including e05's
office-axis ones, and applies to the pristine bytes and to the post-e05 bytes
alike. Exercised both ways: the plain lifecycle runs it on a pristine replica,
and run-after-office-scope.sh runs it stacked on top of e05.

POSITION IN THE CHAIN (N-2's discipline, without restructuring anybody's pins).
`helpers/adminScope.js` is patched by exactly one other shipped package in this
repository, `c1-guard-dist/apply-admin-office-scope.sh` (e05,
MCM_C3_OFFICE_AXIS_V1); `backend-patches/admin-scope/apply.sh` names the SOURCE
file, not the dist. Positive control for that search:
`grep -rl "helpers/adminScope" backend-patches/` also finds e02 and e03, which
only require it. So the md5 set this edit legitimately expects is TWO values,
and both are pinned below:

    d2ca5a430ea8bf7c6a9c9c4ae4b20697   the pristine live file
    d666440a349ee5a3fa79a653163147d1   the documented post-e05 md5, measured by
                                       applying apply-admin-office-scope.sh to a
                                       byte-identical replica on 215

No blanket override: anything else is refused by the anchors.

THE MESSAGES are the ones in d1-settings-privilege.patch, word for word, so the
screen and the server say the same sentence.
"""

MARKER = "MCM_C1_SCOPE_PROVENANCE_V1"

# --- 1. the two new exports, beside the ones already hoisted ----------------
OLD_HOIST = "exports.decideScopeChange = decideScopeChange;"
NEW_HOIST = (
    OLD_HOIST
    + "\n/*" + MARKER + "*/\nexports.scopeIsGranted = scopeIsGranted;\nexports.scopeContains = scopeContains;"
)

# --- 2. provenance carried through normaliseAdminScope ----------------------
OLD_NORMALISE = '''function normaliseAdminScope(raw) {
    var _a;
    const source = asObject(raw);
    if (!source)
        return null;
'''
NEW_NORMALISE = '''function normaliseAdminScope(raw) {
    /*''' + MARKER + ''' - granted_by/granted_at are carried off the stored blob
       untouched, so effectiveScope can tell a granted scope from a hand-written
       one. Wrapped rather than spliced into each return: this function has four
       of them and e05 adds three more. */
    var _b;
    const mcmOut = mcmNormaliseAdminScopeBase(raw);
    if (!mcmOut)
        return null;
    const mcmSource = (_b = asObject(raw)) !== null && _b !== void 0 ? _b : {};
    const mcmBy = String(mcmSource.granted_by !== null && mcmSource.granted_by !== undefined ? mcmSource.granted_by : "").trim();
    const mcmAt = String(mcmSource.granted_at !== null && mcmSource.granted_at !== undefined ? mcmSource.granted_at : "").trim();
    if (mcmBy)
        mcmOut.granted_by = mcmBy;
    if (mcmAt)
        mcmOut.granted_at = mcmAt;
    return mcmOut;
}
/** A stored scope is only believed when the admin-scope route stamped it. */
function scopeIsGranted(scope) {
    if (!scope)
        return false;
    const by = String(scope.granted_by !== null && scope.granted_by !== undefined ? scope.granted_by : "").trim();
    const at = String(scope.granted_at !== null && scope.granted_at !== undefined ? scope.granted_at : "").trim();
    return by.length > 0 && at.length > 0;
}
/**
 * Is `inner` entirely inside `outer`? A company scope contains everything; a
 * location scope contains only location scopes whose every office it already
 * holds; a group scope likewise. A null `outer` is no reach to give, and an
 * empty `inner` list is refused rather than read as "nothing, so harmless".
 */
function scopeContains(outer, inner) {
    if (!outer)
        return false;
    if (outer.level === "company")
        return true;
    if (!inner)
        return false;
    if (inner.level === "company")
        return false;
    if (inner.level !== outer.level)
        return false;
    const held = inner.level === "location" ? outer.location_uuids : outer.group_uuids;
    const asked = inner.level === "location" ? inner.location_uuids : inner.group_uuids;
    if (!Array.isArray(asked) || asked.length === 0)
        return false;
    const mine = Array.isArray(held) ? held : [];
    return asked.every((uuid) => mine.includes(uuid));
}
function mcmNormaliseAdminScopeBase(raw) {
    var _a;
    const source = asObject(raw);
    if (!source)
        return null;
'''

# --- 3. an unstamped stored scope is read as ABSENT ------------------------
OLD_EFFECTIVE = '''function effectiveScope(input) {
    var _a, _b, _c;
    const { role, stored } = input;
'''
NEW_EFFECTIVE = '''function effectiveScope(input) {
    /*''' + MARKER + ''' - a stored scope with no granted_by/granted_at was not
       written by the admin-scope route, so it is read as ABSENT and the role
       default applies. The caller is told, so a refusal can be logged rather
       than happening silently. 0 of 4,190 live users carry a scope at all, so
       nobody loses reach on the day this lands. */
    const mcmStored = input && input.stored;
    const mcmUnstamped = !!mcmStored && !scopeIsGranted(mcmStored);
    const mcmOut = mcmEffectiveScopeBase(mcmUnstamped ? Object.assign({}, input, { stored: null }) : input);
    if (mcmUnstamped)
        mcmOut.ignored_stored = "no_provenance";
    return mcmOut;
}
function mcmEffectiveScopeBase(input) {
    var _a, _b, _c;
    const { role, stored } = input;
'''

# --- 4. the group-admin shortcut must agree with the reading above ---------
OLD_DEFAULTS = 'const defaultsToManagedGroups = (role, stored) => role === "SUB-ADMIN" && (stored === null || stored === void 0 ? void 0 : stored.level) !== "group";'
NEW_DEFAULTS = (
    '/*' + MARKER + ' - an UNSTAMPED group scope is not a stored group scope, so the'
    ' membership lookup still has to happen or the person is handed an empty list. */\n'
    'const defaultsToManagedGroups = (role, stored) => role === "SUB-ADMIN"'
    ' && !((stored === null || stored === void 0 ? void 0 : stored.level) === "group" && scopeIsGranted(stored));'
)

# --- 5. the two new refusal messages ---------------------------------------
OLD_MESSAGES = '    NOT_AN_ADMIN: "Admin scope applies to administrators only. Give this person an admin role first.",\n'
NEW_MESSAGES = OLD_MESSAGES + (
    '    /*' + MARKER + '*/\n'
    '    WIDER_THAN_OWN: "You cannot give someone more reach than you have yourself.",\n'
    '    OWNER_ONLY_ALL: "Only the account owner can give someone every office, or the whole company.",\n'
)

# --- 6. the two new rules, after the ones already live ---------------------
OLD_DECIDE = '''    const misfit = levelFitsRole(target.systemRole, args.level);
    if (misfit)
        return refuse(misfit);
    return { ok: true };
}
'''
NEW_DECIDE = '''    const misfit = levelFitsRole(target.systemRole, args.level);
    if (misfit)
        return refuse(misfit);
    /*''' + MARKER + ''' - only an account owner grants the whole company or every office. */
    const mcmWantsAll = String(args.level !== null && args.level !== undefined ? args.level : "").trim().toLowerCase() === "company"
        || args.allOffices === true;
    if (mcmWantsAll && caller.systemRole !== "ADMIN")
        return refuse(exports.SCOPE_CHANGE_MESSAGES.OWNER_ONLY_ALL);
    /* And nobody grants wider than their own reach. ADMIN is company-wide by
       role, so this only ever bites a delegating non-owner. */
    if (caller.systemRole !== "ADMIN" && !scopeContains(caller.scope !== null && caller.scope !== undefined ? caller.scope : null, args.requested !== null && args.requested !== undefined ? args.requested : null))
        return refuse(exports.SCOPE_CHANGE_MESSAGES.WIDER_THAN_OWN);
    return { ok: true };
}
'''

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "helpers/adminScope.js",
    # The pristine live file. The post-e05 md5 d666440a349ee5a3fa79a653163147d1
    # is equally legitimate here (see the header); mcmsplice prints "differs"
    # for it and the anchors, which hold in both, are the real gate.
    "expected_md5": "d2ca5a430ea8bf7c6a9c9c4ae4b20697",
    "anchors": [
        # Every one of these is byte-identical before and after e05.
        (OLD_HOIST, 1),
        (OLD_NORMALISE, 1),
        (OLD_EFFECTIVE, 1),
        (OLD_DEFAULTS, 1),
        (OLD_MESSAGES, 1),
        (OLD_DECIDE, 1),
        ("function decideScopeChange(args) {", 1),
        ("exports.SCOPE_CHANGE_MESSAGES = {", 1),
        # Positive control: a symbol we know is there, in the count we measured.
        ("normaliseAdminScope", 5),
        # The things this edit adds must not already be present by another hand.
        ("granted_by", 0),
        ("scopeContains", 0),
    ],
    "edits": [
        ("scopeIsGranted and scopeContains are exported", OLD_HOIST, NEW_HOIST, 1),
        ("provenance carried through normaliseAdminScope", OLD_NORMALISE, NEW_NORMALISE, 1),
        ("an unstamped stored scope is read as ABSENT", OLD_EFFECTIVE, NEW_EFFECTIVE, 1),
        ("the group-admin shortcut agrees with that reading", OLD_DEFAULTS, NEW_DEFAULTS, 1),
        ("the two new refusal messages", OLD_MESSAGES, NEW_MESSAGES, 1),
        ("owner-only ALL, and nobody wider than their own", OLD_DECIDE, NEW_DECIDE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
