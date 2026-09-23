/* What the server checks today, written once.
 *
 * Every screen in the access area (How access works, Roles, Default
 * permissions, the capability table, Admin scope) says something about whether
 * the tick boxes are enforced. They used to say "the platform does not check
 * them", which stopped being true on 14 Sep 2026 and was never true in the same
 * way for every part of the product. So the truth lives here, in constants,
 * and the cards read it: when a server patch is installed, one value flips
 * and every card follows. Nothing here is a setting; it is a statement.
 *
 * The four states a part of the product can be in:
 *   enforced   the role's tick boxes are read on every request; a request the
 *              role does not allow is refused (403).
 *   shadow     the tick boxes are read, a request the role would not allow is
 *              written to the server log, and it still goes through.
 *   role-name  the server checks only the role name (account owner or not);
 *              the tick boxes decide what this app shows.
 */

import type { SettingStatus } from '@/components/mcm/setting-card';

export const SERVER_CHECKS = {
  /** Admin › People, and the admin routes built with it. */
  enforcedAreas: [
    'people',
    'desk phones',
    'listening to recordings',
    'company settings',
    'the audit log',
    'scheduled reports',
  ],
  /** Checked and logged since 14 Sep 2026; nothing refused yet. (Call queues
      were meant to be here too, but that guard sat in a commented-out block;
      round 2 carries them.) */
  shadowAreas: ['numbers', 'locations', 'contacts'],
  /** The second shadow round (lane roles, 15 Sep 2026). Flip when installed. */
  shadowRound2Installed: false,
  shadowRound2Areas: [
    'call queues',
    'campaigns',
    'messages and fax',
    'meetings',
    'integrations',
    'the shared inbox',
    'plan and billing changes',
    'greetings, menus, groups and call-handling templates',
  ],
  /** Lists (People, agent reports) narrowed to the caller's scope on the server. */
  scopeListsFiltered: false,
  /** Reach derived from the role when nothing is saved (a location admin their
      own location, a group admin the groups they run). false = the server
      reads a saved scope only, and nothing saved reaches the whole company. */
  scopeReachFromRole: false,
} as const;

const list = (items: readonly string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** The one sentence about the tick boxes, for every card that mentions them. */
export const permissionsSentence = (): string => {
  const shadow = SERVER_CHECKS.shadowRound2Installed
    ? [...SERVER_CHECKS.shadowAreas, ...SERVER_CHECKS.shadowRound2Areas]
    : SERVER_CHECKS.shadowAreas;
  return (
    `Checked on the server for ${list(SERVER_CHECKS.enforcedAreas)}: a request the role does not allow is refused. ` +
    `Checked and logged, but not refused yet, for ${list(shadow)}. ` +
    'Everywhere else the server checks only the role name, and the tick boxes decide what this app shows.'
  );
};

/** The two sentences about reach, for the scope cards. */
export const scopeSentence = (): string => {
  const reach = SERVER_CHECKS.scopeReachFromRole
    ? 'Enforced on the server for remove, edit, role change, restore and suspend: a request outside somebody’s scope is refused. With nothing saved, a location admin reaches their own location and a group admin the groups they run.'
    : 'Enforced on the server for remove, edit, role change, restore and suspend when a scope is saved. With nothing saved an administrator still reaches the whole company; reach from the role alone is staged, not installed.';
  const lists = SERVER_CHECKS.scopeListsFiltered
    ? 'Lists and reports show only the people inside your scope.'
    : 'Lists and reports do not filter by scope yet, so an administrator still sees everybody.';
  return `${reach} ${lists} The account owner always covers the whole company.`;
};

/** The badge on a card about the tick boxes: 'active' only once every area is enforced. */
export const permissionsStatus = (): SettingStatus => 'app-only';
