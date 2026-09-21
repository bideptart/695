"use strict";
/* Who may change whose role - the one place the rules live.
 *
 * Every role-changing route (person update, bulk assign, add member, delete,
 * custom-role upsert/remove, role upsert/remove, company template upsert/delete,
 * list-deleted, restore, suspend, reactivate) asks this file before it writes. Until now those
 * routes carried only "is signed in", so any person on the account could make
 * themselves the account owner with one request. A guard was added on 29 Aug
 * but lived only in the compiled file and was lost on the next build; this is
 * the source-tree version.
 *
 * Everything here is pure: no database, no express. The comparison is on the
 * RESOLVED system role - the five built-in keys - never on the free-text
 * `users.role` string, and never on a role's display name. Resolving a person
 * (role_uuid / custom_role_uuid -> parent system role) is the job of
 * services/RoleResolverService.ts; this file only decides.
 *
 * Vocabulary, as the product shows it:
 *   ADMIN      account owner  - one per company, created at signup
 *   MANAGER    account admin  (location admin)
 *   SUB-ADMIN  people admin   (group admin)
 *   SUPERVISOR watches and helps the people in the groups they BELONG to;
 *              configures nothing. Not an administrator: never changes a
 *              role, a scope, a person or a group. Their one write on a
 *              person - changing duty - is a company switch, off by default
 *              (constants/workdayPermissions.ts). Added 9 Sep 2026.
 *   AGENT      call reviewer
 *
 * The rules, in the order they are checked:
 *   1. A caller whose role cannot be resolved is refused. Fail closed.
 *   2. Nobody changes their own role. A self-edit that repeats the current role
 *      is not a change: the role part is dropped and the rest saves.
 *   3. Only an administrator (ADMIN, MANAGER, SUB-ADMIN) changes a role, adds
 *      or removes a person, or manages roles and the company template.
 *   3b. A person who has not accepted their invite (status PENDING) is not
 *      given a role. Grants wait until the account has been claimed.
 *   4. Only the account owner grants the owner role, and only the owner may
 *      change (or edit) an owner's account.
 *   5. The owner cannot be removed; nobody can remove themselves.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MESSAGES = exports.ADMIN_ROLES = exports.SUPERVISOR_ROLE = exports.OWNER_ROLE = exports.SYSTEM_ROLE_KEYS = void 0;
exports.normaliseSystemRole = normaliseSystemRole;
exports.isUuidLike = isUuidLike;
exports.isAdminRole = isAdminRole;
exports.isOwnerRole = isOwnerRole;
exports.isSupervisorRole = isSupervisorRole;
exports.isPendingStatus = isPendingStatus;
exports.isSameRole = isSameRole;
exports.decideRoleChange = decideRoleChange;
exports.decidePersonEdit = decidePersonEdit;
exports.decidePersonDelete = decidePersonDelete;
exports.decidePersonSuspend = decidePersonSuspend;
exports.decideAdminAction = decideAdminAction;
exports.decideNewMemberRole = decideNewMemberRole;
exports.SYSTEM_ROLE_KEYS = ["ADMIN", "SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
/** The account owner. There is meant to be exactly one per company. */
exports.OWNER_ROLE = "ADMIN";
/** The supervisor: watches and helps, configures nothing. Deliberately NOT in
    ADMIN_ROLES, so every administrative decision below refuses them. */
exports.SUPERVISOR_ROLE = "SUPERVISOR";
/** Roles allowed to run the People and Roles screens on the server side.
    Mirrors what the product's own labels promise: "account admin" and
    "people admin" both administer people. AGENT and SUPERVISOR never do. */
exports.ADMIN_ROLES = ["ADMIN", "MANAGER", "SUB-ADMIN"];
const refuse = (message) => ({ ok: false, status: 403, message });
const allow = (apply = true) => ({ ok: true, apply });
exports.MESSAGES = {
    UNRESOLVED_CALLER: "Your role could not be determined, so this change was not made. Ask an administrator to check your account.",
    OWN_ROLE: "You cannot change your own role. Ask another administrator to do it.",
    NOT_ADMIN_ROLE: "Only an administrator can change a person's role.",
    NOT_ADMIN_EDIT: "Only an administrator can edit another person.",
    NOT_ADMIN_MANAGE: "Only an administrator can do this.",
    OWNER_GRANT: "Only the account owner can make someone the account owner.",
    OWNER_TARGET: "Only the account owner can change the account owner's role.",
    OWNER_EDIT: "Only the account owner can edit the account owner's account.",
    OWNER_DELETE: "The account owner cannot be removed.",
    SELF_DELETE: "You cannot remove yourself.",
    NOT_ADMIN_DELETE: "Only an administrator can remove a person.",
    OWNER_SUSPEND: "The account owner cannot be suspended.",
    SELF_SUSPEND: "You cannot suspend yourself.",
    NOT_ADMIN_SUSPEND: "Only an administrator can suspend or reactivate a person.",
    PENDING_TARGET: "This person has not accepted their invite yet. Roles can be changed once they have signed in.",
};
/** "admin", " Admin ", "SUB_ADMIN" -> the key; anything else -> null. */
function normaliseSystemRole(value) {
    const key = String(value !== null && value !== void 0 ? value : "").trim().toUpperCase().replace(/_/g, "-");
    return exports.SYSTEM_ROLE_KEYS.includes(key) ? key : null;
}
function isUuidLike(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value !== null && value !== void 0 ? value : "").trim());
}
function isAdminRole(role) {
    return !!role && exports.ADMIN_ROLES.includes(role);
}
function isOwnerRole(role) {
    return role === exports.OWNER_ROLE;
}
function isSupervisorRole(role) {
    return role === exports.SUPERVISOR_ROLE;
}
/** Invited and not yet accepted. A missing status is not pending. */
function isPendingStatus(status) {
    return String(status !== null && status !== void 0 ? status : "").trim().toUpperCase() === "PENDING";
}
const same = (a, b) => String(a !== null && a !== void 0 ? a : "").trim() === String(b !== null && b !== void 0 ? b : "").trim();
/** Is the requested role the one the person already holds? Compared on the
    resolved system role AND on the custom role id, so "swap my custom role
    for a different custom role under the same parent" still counts as a change. */
function isSameRole(current, requested) {
    if (current.systemRole !== requested.systemRole)
        return false;
    return same(current.customRoleUuid, requested.customRoleUuid);
}
/** May `caller` set `target`'s role to `requested`? */
function decideRoleChange(args) {
    const { caller, target, requested } = args;
    if (!caller.systemRole)
        return refuse(exports.MESSAGES.UNRESOLVED_CALLER);
    if (same(caller.uuid, target.uuid)) {
        /* Editing yourself: the role part is either a no-op (dropped) or a refusal. */
        return isSameRole(target, requested) ? allow(false) : refuse(exports.MESSAGES.OWN_ROLE);
    }
    if (!isAdminRole(caller.systemRole))
        return refuse(exports.MESSAGES.NOT_ADMIN_ROLE);
    /* An invited person has not claimed the account yet. Nobody is given a
       role before they have accepted and signed in: the row is PENDING until
       the invite is accepted, and a grant made before that is a grant to an
       address, not a person. */
    if (isPendingStatus(target.status))
        return refuse(exports.MESSAGES.PENDING_TARGET);
    if (isOwnerRole(requested.systemRole) && !isOwnerRole(caller.systemRole)) {
        return refuse(exports.MESSAGES.OWNER_GRANT);
    }
    if (isOwnerRole(target.systemRole) && !isOwnerRole(caller.systemRole)) {
        return refuse(exports.MESSAGES.OWNER_TARGET);
    }
    return allow(true);
}
/** May `caller` edit `target`'s non-role fields (name, settings, forwarding...)? */
function decidePersonEdit(args) {
    const { caller, target } = args;
    if (same(caller.uuid, target.uuid))
        return allow(true);
    if (!caller.systemRole)
        return refuse(exports.MESSAGES.UNRESOLVED_CALLER);
    if (!isAdminRole(caller.systemRole))
        return refuse(exports.MESSAGES.NOT_ADMIN_EDIT);
    if (isOwnerRole(target.systemRole) && !isOwnerRole(caller.systemRole)) {
        return refuse(exports.MESSAGES.OWNER_EDIT);
    }
    return allow(true);
}
/** May `caller` remove `target`? */
function decidePersonDelete(args) {
    const { caller, target } = args;
    if (same(caller.uuid, target.uuid))
        return refuse(exports.MESSAGES.SELF_DELETE);
    if (!caller.systemRole)
        return refuse(exports.MESSAGES.UNRESOLVED_CALLER);
    if (!isAdminRole(caller.systemRole))
        return refuse(exports.MESSAGES.NOT_ADMIN_DELETE);
    if (isOwnerRole(target.systemRole))
        return refuse(exports.MESSAGES.OWNER_DELETE);
    return allow(true);
}
/** May `caller` suspend `target` (block their login and their phone)? The same
    shape as removing them: an administrator, never yourself, never the owner.
    Reactivating uses decideAdminAction - there is no "self" or "owner" case,
    because neither can be suspended in the first place. */
function decidePersonSuspend(args) {
    const { caller, target } = args;
    if (same(caller.uuid, target.uuid))
        return refuse(exports.MESSAGES.SELF_SUSPEND);
    if (!caller.systemRole)
        return refuse(exports.MESSAGES.UNRESOLVED_CALLER);
    if (!isAdminRole(caller.systemRole))
        return refuse(exports.MESSAGES.NOT_ADMIN_SUSPEND);
    if (isOwnerRole(target.systemRole))
        return refuse(exports.MESSAGES.OWNER_SUSPEND);
    return allow(true);
}
/** May `caller` do an administrative thing that has no single target: manage
    roles, edit the company template, add people, list or restore removed people? */
function decideAdminAction(args) {
    const { caller } = args;
    if (!caller.systemRole)
        return refuse(exports.MESSAGES.UNRESOLVED_CALLER);
    if (!isAdminRole(caller.systemRole))
        return refuse(exports.MESSAGES.NOT_ADMIN_MANAGE);
    return allow(true);
}
/** May `caller` create a NEW person holding `requested`? (No target yet.)
    Anyone who may add people may make a SUPERVISOR: it is not an admin role,
    so it needs no more than any other non-owner grant. */
function decideNewMemberRole(args) {
    const { caller, requested } = args;
    const admin = decideAdminAction({ caller });
    if (!admin.ok)
        return admin;
    if (isOwnerRole(requested.systemRole) && !isOwnerRole(caller.systemRole)) {
        return refuse(exports.MESSAGES.OWNER_GRANT);
    }
    return allow(true);
}
