/* The contract between the Licensing shell and each tab.

   The shell loads one snapshot for the signed-in person, picks the tab from the
   address, and renders the tab's default export with these props. A tab never
   fetches on its own and never keeps a copy of the snapshot: it calls `api`, and
   when an action returns `{ ok: true, snapshot }` it hands that to `apply` so
   every tab sees the same new state at once. */

import type { ActionResult, LicensingApi, LicensingSnapshot } from '@/lib/licensing/types';

export interface TabProps {
  s: LicensingSnapshot;
  api: LicensingApi;
  /* Replace the snapshot after an action; shows the result as a toast. */
  apply: (r: ActionResult) => void;
  /* Move to another tab (and optionally a sub-tab), e.g. "Open Billing". */
  go: (tab: string, sub?: string) => void;
  /* Which sub-tab is open, from the address; null = the tab's first. */
  sub: string | null;
  setSub: (sub: string) => void;
  /* Open one of the shared dialogs the shell owns. */
  openDialog: (d: LicensingDialog) => void;
}

/* What a dialog had typed when the person left for Add credits, so it can be put back. */
export type Draft = Record<string, unknown>;

export type LicensingDialog =
  | { type: 'invite'; draft?: Draft }
  | { type: 'buy-seats'; planUuid?: string; draft?: Draft }
  | { type: 'change-person-plan'; seatId: string; draft?: Draft }
  | { type: 'change-own-plan'; planUuid: string; cycle: 'MONTHLY' | 'YEARLY'; draft?: Draft }
  | { type: 'talk-to-sales'; planUuid: string }
  | { type: 'buy-addon'; addonId: string; draft?: Draft }
  | { type: 'assign-addon'; addonId: string }
  | { type: 'see-people'; addonId: string }
  | { type: 'top-up'; amountCents?: number }
  | { type: 'add-location' }
  | { type: 'edit-location'; locationId: string }
  | { type: 'revoke-seat'; seatId: string }
  | { type: 'reassign-seat'; seatId: string };

/* The tabs, in menu order, and which roles see each. Prices are hidden for any
   role without `showPrices`; the snapshot carries that flag. */
export const LICENSING_TABS = [
  { id: 'my-plans', label: 'My Plans', roles: ['owner', 'location_admin', 'group_admin', 'agent'] },
  { id: 'subscription', label: 'Subscription', roles: ['owner', 'location_admin', 'group_admin', 'agent'] },
  { id: 'locations', label: 'Locations', roles: ['owner', 'location_admin', 'group_admin'] },
  { id: 'license-assignment', label: 'License Assignment', roles: ['owner', 'location_admin', 'group_admin'] },
  { id: 'add-ons', label: 'Add-ons', roles: ['owner', 'location_admin', 'group_admin', 'agent'] },
  { id: 'usage', label: 'Usage & Limits', roles: ['owner', 'location_admin', 'group_admin'] },
  { id: 'billing-orders', label: 'Billing & Orders', roles: ['owner', 'location_admin'] },
  { id: 'cost-centres', label: 'Cost Centres', roles: ['owner', 'location_admin'] },
] as const;

export type LicensingTabId = (typeof LICENSING_TABS)[number]['id'];

/* Each dialog lives in dialogs/<type>.tsx (the `type` above, as written) and
   default-exports a component with these props. The shell mounts it lazily. */
export interface DialogProps<T extends LicensingDialog = LicensingDialog> {
  s: LicensingSnapshot;
  api: LicensingApi;
  apply: (r: ActionResult) => void;
  dialog: T;
  close: () => void;
}
