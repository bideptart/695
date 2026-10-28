/* Where the Billing screens live in the address bar: /admin-settings/billing/<tab>.

   The tab ids are the screens' own names; two of them ("usage", "add-ons") are
   also the names of older billing pages that still exist at those addresses, so
   those two tabs use a different word in the address. One place decides both
   directions, so a link and the page it opens cannot disagree. */

import { LICENSING_TABS } from './tab-props';

export const BILLING_BASE = '/admin-settings/billing';

const SLUG: Record<string, string> = { usage: 'usage-limits', 'add-ons': 'addons' };

export const slugOf = (tabId: string): string => SLUG[tabId] ?? tabId;

export const tabOfSlug = (slug: string): string => Object.keys(SLUG).find((k) => SLUG[k] === slug) ?? slug;

export const tabPath = (tabId: string): string => `${BILLING_BASE}/${slugOf(tabId)}`;

export const LICENSING_SLUGS: string[] = LICENSING_TABS.map((t) => slugOf(t.id));
