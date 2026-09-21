/* IMPORTED, NOT FORKED. This file is a copy of the C14 lane's
   `backend-patches/default-api/c14-reserved-role-names/src/lib/reservedRoleNames.ts`
   taken from origin/build/c7-c9-c14-20260921 on 21 Sep 2026, so the /roles
   screen refuses exactly the names the server refuses. C14 owns the list. If
   the two ever diverge, THAT branch is right and this copy is stale --
   tests/per-company-role-tree-test.cjs checks the two agree. */

/* Names a company may not give a custom role (item C14).
 *
 * The built-in names were reserved because a custom role's NAME used to be
 * copied into users.role, so a role called ADMIN made its holders the account
 * owner. "Super admin" was never on that list, and the same shape is still
 * reachable: name matching survives on the server
 * (controllers/AuthController.ts mfaIsAdmin reads custom_roles.name) and on
 * two website screens, and the word already means something else in this
 * product - the people who run the platform, not a customer's own staff.
 *
 * Matching is done with the separators taken out, so "Super Admin",
 * "SUPER-ADMIN", "Super_Admin" and "super  admin" are one word. "Billing
 * Admin" is NOT reserved and must stay accepted: that one is deliberate, and
 * company-security.tsx documents why - it is meant to carry admin powers.
 *
 * Pure: no database, no request, so both the server and its tests can use it. */

/** The five keys users.role can hold. Kept here as literals rather than
    imported, so this module has no dependency on the role guard. */
export const BUILT_IN_ROLE_NAMES: ReadonlyArray<string> = [
    "ADMIN",
    "SUB-ADMIN",
    "MANAGER",
    "AGENT",
    "SUPERVISOR",
];

/** The built-in five, plus "super admin" in the three spellings the screens
    and the server already match on. */
export const RESERVED_ROLE_NAMES: ReadonlyArray<string> = [
    ...BUILT_IN_ROLE_NAMES,
    "SUPER-ADMIN",
    "SUPERADMIN",
    "SUPER ADMIN",
];

/** " Super_Admin " and "super  admin" both become SUPERADMIN. */
export const canonicalRoleName = (value: unknown): string =>
    String(value ?? "")
        .trim()
        .toUpperCase()
        .replace(/[\s_-]+/g, "");

/** The reserved name a proposed role name collides with, or null. */
export const reservedRoleName = (value: unknown): string | null => {
    const key = canonicalRoleName(value);
    if (!key) return null;
    return RESERVED_ROLE_NAMES.find((reserved) => canonicalRoleName(reserved) === key) ?? null;
};

/** True when the collision is with one of the five built-in role keys. */
export const isBuiltInRoleName = (reserved: string): boolean =>
    BUILT_IN_ROLE_NAMES.some((name) => canonicalRoleName(name) === canonicalRoleName(reserved));

/** The refusal, naming the reserved word so the person knows what to change. */
export const reservedRoleNameMessage = (proposed: unknown, reserved: string): string =>
    isBuiltInRoleName(reserved)
        ? `"${String(proposed)}" is the name of a built-in role. Choose a different name.`
        : `"${String(proposed)}" uses the reserved name "${reserved}". Choose a different name.`;
