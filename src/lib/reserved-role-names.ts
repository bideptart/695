/* Names a company may not give a role, and the one honest way to read a
 * person's role (item C14).
 *
 * The built-in names were reserved because a role NAMED admin once made its
 * holders the account owner. "Super admin" was never on that list, and the
 * same shape is still reachable: two screens matched on a role's name, and the
 * server still does in places. The word also already means the people who run
 * the platform, not a customer's own staff.
 *
 * The server refuses the same list, from the same normalisation
 * (default-api src/lib/reservedRoleNames.ts). This is the friendly inline
 * version, so a person is told before they press Save rather than after.
 *
 * Pure: no React, no browser globals, so the regression gate can compile it. */

/** The five keys users.role can hold. */
export const BUILT_IN_ROLE_NAMES = ['ADMIN', 'SUB-ADMIN', 'MANAGER', 'AGENT', 'SUPERVISOR'];

/** The built-in five, plus "super admin" in the three spellings the screens
    and the server already match on. */
export const RESERVED_ROLE_NAMES = [
  ...BUILT_IN_ROLE_NAMES,
  'SUPER-ADMIN',
  'SUPERADMIN',
  'SUPER ADMIN',
];

/** " Super_Admin " and "super  admin" both become SUPERADMIN. */
export const canonicalRoleName = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '');

/** The reserved name a proposed role name collides with, or null. */
export const reservedRoleName = (value: unknown): string | null => {
  const key = canonicalRoleName(value);
  if (!key) return null;
  return RESERVED_ROLE_NAMES.find((reserved) => canonicalRoleName(reserved) === key) ?? null;
};

/** The inline error, naming the reserved word so the person knows what to change. */
export const reservedRoleNameRule = (proposed: unknown, reserved: string): string =>
  BUILT_IN_ROLE_NAMES.some((name) => canonicalRoleName(name) === canonicalRoleName(reserved))
    ? `"${String(proposed).trim()}" is the name of a built-in role. Choose a different name.`
    : `"${String(proposed).trim()}" uses the reserved name "${reserved}". Choose a different name.`;

/* "SUB-ADMIN", "Sub Admin" and "sub_admin" have all been seen for one role. */
const roleKeyOf = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-');

/**
 * The resolved system role key for a person, or null when none resolves.
 *
 * Read this, never `custom_role_data.name`. A custom role's name is free text
 * a company chose; the key is what the server decides a person IS. A screen
 * matching on the name can be told a different story by a role somebody
 * renamed, and an account owner whose custom role is called "Reports and
 * monitoring" was read as not an administrator at all.
 *
 * `role` is users.role, which the server writes from the resolved key.
 * `role_data.name` is the built-in roles row reached through role_uuid, so it
 * is a key too. A uuid or a custom name returns null, and the caller decides
 * what "no key" means for it.
 */
export const resolvedRoleKey = (person: unknown): string | null => {
  const candidate = person as { role?: unknown; role_data?: { name?: unknown } } | null;
  for (const value of [candidate?.role, candidate?.role_data?.name]) {
    const key = roleKeyOf(value);
    if (key && BUILT_IN_ROLE_NAMES.includes(key)) return key;
  }
  return null;
};
