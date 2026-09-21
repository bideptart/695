/* Which built-in role a new company role is saved under.
 *
 * WHAT A PARENT IS
 *
 * The server keeps a parent on every company role (custom_roles.role_uuid, NOT
 * NULL) and that parent is what the holder becomes on the server side: an AGENT
 * parent means "your own calls and numbers only" in the DID list, the duty
 * controls and the role guard. A role saved without one is refused - silently,
 * as a 500 - so every path through the create form has to name one.
 *
 * The uuid of a built-in role differs from plan to plan, so it is never written
 * down here. It is looked up by stored name in the list the server just
 * returned.
 *
 * WHY THE READY-MADE ROLES THAT USED TO LIVE HERE ARE GONE (20 Sep 2026)
 *
 * This file also held six invented starting points - "Full access", "People
 * admin", "Reports and monitoring", "Call flow builder", "Contact centre
 * agent", "Group supervisor" - each with its own name and its own permission
 * recipe. They were a second vocabulary for the same small set of jobs, sitting
 * one click away from a Roles table that named them Account owner, Location
 * admin, Group admin and Agent. Ten names for five jobs, and no row on one
 * screen matchable to a row on the next. The create dialog also told the truth
 * about none of it: it said "copy an existing role and adjust it" above a list
 * containing no existing role.
 *
 * "Group supervisor" was worse than untidy. It named SUPERVISOR as its parent,
 * no plan has a SUPERVISOR row, so a fallback quietly resolved it to MANAGER
 * and created a location admin under a supervisor's name - more reach than the
 * label promised, granted without anybody choosing it. The fallback went with
 * the preset: a missing parent must stay missing, because substituting one is
 * handing out authority nobody asked for.
 *
 * The create dialog now offers the built-in roles that actually exist, under
 * the names in ../role-names.ts, plus "Nothing - start empty". One set of
 * names, and every option in the list is a row you can go and look at.
 */

/** The stored keys of the built-in roles. The server gates on these strings
    directly, so they are internal identifiers and nobody sees them. */
export type SystemRoleKey = 'ADMIN' | 'MANAGER' | 'SUB-ADMIN' | 'AGENT';

/** What "Nothing - start empty" becomes on the server: the narrowest role. */
export const BLANK_PARENT: SystemRoleKey = 'AGENT';

/** A role as the platform's list hands it back. Built-ins carry
    `company_uuid: 'PREDEFINED'` and their id in `role_uuid`. */
export interface PlatformRoleRow {
  role_uuid?: string;
  name?: string;
  company_uuid?: string;
  type?: string;
}

/** "sub_admin", " Sub-Admin " -> "SUB-ADMIN"; anything else unchanged. */
export const normaliseRoleKey = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-');

/** True for a row the platform owns, rather than one a company created. */
export const isSystemRoleRow = (role: PlatformRoleRow | null | undefined): boolean =>
  role?.company_uuid === 'PREDEFINED' || String(role?.type || '').toLowerCase() === 'system';

/**
 * The company's own row for a built-in role, by stored name. Empty string when
 * the platform has no such row - deliberately, because the parent is an
 * authorisation gate and a guess at it is a grant of access. The caller shows
 * an error rather than saving something nobody chose.
 */
export const systemRoleUuid = (
  rolesList: PlatformRoleRow[] | null | undefined,
  parent: SystemRoleKey,
): string => {
  const row = (rolesList || []).find(
    (role) => isSystemRoleRow(role) && normaliseRoleKey(role?.name) === parent,
  );
  return row?.role_uuid ? String(row.role_uuid) : '';
};
