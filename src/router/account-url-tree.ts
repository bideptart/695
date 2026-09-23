/* One URL tree for a person's own settings, and the old one pointing at it.
 *
 * -----------------------------------------------------------------------------
 * WHICH TREE SURVIVED, AND WHY THAT ONE
 *
 * Two trees served the same seven screens: `/settings/*` and
 * `/admin-settings/account/*`. `/admin-settings/account/*` is canonical. Not by
 * preference — by what the rest of the codebase already points at:
 *
 *   `pages/admin-settings/sidebar/index.tsx`  the "My Account" accordion's six
 *                                             rows are all `/admin-settings/account/…`
 *                                             and none is `/settings/…`
 *   `router/route-prefetch.ts`                prefetches the same spellings
 *   `components/custom/header/GlobalSearch/search-config.ts`  same again
 *   `lib/account-section-isolation.ts`        `ACCOUNT_PAGES[*].url`
 *
 * and by where they render: nested under `/admin-settings`, these screens sit
 * inside the Admin shell with its sidebar, so a person who clicks from
 * Preferences to Roles keeps the navigation they clicked from. The `/settings`
 * tree is a top level of its own and unmounts that shell.
 *
 * The old tree is REDIRECTED, not deleted. These paths are in bookmarks, in
 * support articles and in old e-mails, and a 404 for somebody looking for their
 * own voicemail is a worse answer than a redirect.
 *
 * -----------------------------------------------------------------------------
 * VIDEO
 *
 * Video was the whole reason this mattered. It existed at `/settings/video` and
 * nowhere else, so when the navigation moved to `/admin-settings/account` there
 * was no way to reach it by clicking at all. It now has a home in the surviving
 * tree AND a row in the My Account menu, behind the same feature and permission
 * its route carries — a menu row that opens a refusal would be a new fault
 * rather than a fix.
 *
 * This table is the single list. `tests/account-url-tree-test.cjs` reads the
 * router source and asserts every row of it is wired, so a screen added to one
 * tree and forgotten in the other fails the gate rather than a customer.
 */

/** The canonical tree. Every account screen lives under here. */
export const ACCOUNT_TREE = '/admin-settings/account';

export interface AccountUrlTwin {
  /** The old path, relative to `/settings`. */
  legacy: string;
  /** Where it lands, absolute. */
  target: string;
  /** What the screen is called, for the test's failure message. */
  screen: string;
}

/**
 * Every old `/settings/*` path and the screen it now opens.
 *
 * `basic-info` → Profile and `general` → Preferences are renames, not moves:
 * the old words said nothing and disagreed with the labels the navigation had
 * always used for the same two screens.
 *
 * The `media` rows go to Phone System rather than into this tree at all. The
 * library is the company's audio — IVR prompts, queue greetings — not one
 * person's, and it moved on 3 Sep 2026.
 */
export const ACCOUNT_URL_TWINS: readonly AccountUrlTwin[] = [
  { legacy: 'basic-info', target: `${ACCOUNT_TREE}/profile`, screen: 'Profile' },
  { legacy: 'general', target: `${ACCOUNT_TREE}/preferences`, screen: 'Preferences' },
  { legacy: 'phone', target: `${ACCOUNT_TREE}/phone`, screen: 'My Phone' },
  { legacy: 'notification', target: `${ACCOUNT_TREE}/notifications`, screen: 'Notifications' },
  { legacy: 'greetings', target: `${ACCOUNT_TREE}/greetings`, screen: 'Greetings' },
  { legacy: 'video', target: `${ACCOUNT_TREE}/video`, screen: 'Video' },
  { legacy: 'security', target: `${ACCOUNT_TREE}/security`, screen: 'Security & Privacy' },
  { legacy: 'media', target: '/admin-settings/phone/media', screen: 'Media files' },
  {
    legacy: 'media/type-greeting',
    target: '/admin-settings/phone/media/greetings',
    screen: 'Media files: greetings',
  },
  {
    legacy: 'media/type-prompt',
    target: '/admin-settings/phone/media/prompts',
    screen: 'Media files: prompts',
  },
  {
    legacy: 'media/type-voicemail',
    target: '/admin-settings/phone/media/voicemail',
    screen: 'Media files: voicemail',
  },
] as const;

/**
 * Where `/settings` itself, and anything under it nobody listed, should land.
 *
 * Profile: it is the first row of the menu and the one screen every person has
 * something on. A path nobody planned for landing on a real screen beats it
 * landing on "not found", which is what an unmatched `/settings/whatever` did
 * before — outside the shell, with no navigation to leave by.
 */
export const ACCOUNT_TREE_FALLBACK = `${ACCOUNT_TREE}/profile`;

/** Screens reachable from the My Account menu. The test checks the menu against this. */
export const ACCOUNT_MENU_SCREENS: readonly string[] = [
  `${ACCOUNT_TREE}/profile`,
  `${ACCOUNT_TREE}/preferences`,
  `${ACCOUNT_TREE}/phone`,
  `${ACCOUNT_TREE}/notifications`,
  `${ACCOUNT_TREE}/greetings`,
  `${ACCOUNT_TREE}/video`,
  `${ACCOUNT_TREE}/security`,
] as const;
