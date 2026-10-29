/* What the Billing screens keep between visits, and how to fill it before anyone
   opens them.

   Every Billing tab is its own address, so the page is built again at each click.
   The data, the driver and the tab code are therefore kept here: shown at once
   and refreshed quietly. `prefetchBilling` fills them while the person is still
   elsewhere in the Admin area, so the first click on Billing finds everything
   ready and the page appears finished instead of building itself in front of
   them. Everything about a person is dropped when somebody else signs in. */

import type { ComponentType } from 'react';

import type { LicensingSnapshot } from '@/lib/licensing/types';
import { loadDriver, type Driver } from './driver';
import type { TabProps } from './tab-props';

export interface SubTab {
  id: string;
  label: string;
}

export interface TabModule {
  default: ComponentType<TabProps>;
  subTabs?: SubTab[];
  /* Sub-tabs that depend on the signed-in role; used instead of `subTabs` when present. */
  subTabsFor?: (role: string) => SubTab[];
  /* A tab that draws its own sub-tab row says so, and the shell draws none. */
  rendersOwnSubTabs?: boolean;
}

export const TAB_LOADERS = import.meta.glob('./tabs/*.tsx') as Record<string, () => Promise<TabModule>>;

export const mem: { uid: string; driver: Driver | null; snap: LicensingSnapshot | null; tabs: Map<string, TabModule | null> } = {
  uid: '',
  driver: null,
  snap: null,
  tabs: new Map(),
};

export const forgetOtherPeople = (uid: string): void => {
  if (mem.uid !== uid) {
    mem.uid = uid;
    mem.driver = null;
    mem.snap = null;
  }
};

export const tabIdOfKey = (key: string): string => key.replace('./tabs/', '').replace('.tsx', '');

let inflight: Promise<void> | null = null;

/* Loads the driver, the data and every tab, once, quietly. Failures are ignored:
   the page itself asks again and explains. */
export const prefetchBilling = (uid: string): Promise<void> => {
  if (!uid) return Promise.resolve();
  forgetOtherPeople(uid);
  const allTabs = Object.keys(TAB_LOADERS).every((k) => mem.tabs.has(tabIdOfKey(k)));
  if (mem.snap && mem.driver && allTabs) return Promise.resolve();
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const d = mem.driver ?? (await loadDriver());
      mem.driver = d;
      const tabs = Object.entries(TAB_LOADERS).map(([key, load]) =>
        mem.tabs.has(tabIdOfKey(key)) ? Promise.resolve() : load().then((m) => void mem.tabs.set(tabIdOfKey(key), m)).catch(() => undefined),
      );
      const data = mem.snap ? Promise.resolve() : d.api.load().then((s) => void (mem.snap = s)).catch(() => undefined);
      await Promise.all([data, ...tabs]);
    } catch {
      /* ignored */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
};
