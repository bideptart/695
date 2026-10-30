/* What each role may do with add-ons on the Billing > Add-ons screen. It mirrors the
   server (licensingService: buy = owner; assign = owner and Location Admin) and the
   guide (chapter 3.2): a Group Admin sees who in their group has what, an Agent sees
   only their own add-ons. A button a role cannot use is not shown at all, and a table
   a role may not see is not drawn. */

export type AddonRole = 'owner' | 'location_admin' | 'group_admin' | 'agent' | 'super_admin';

export interface AddonAccess {
  /* Buy or change the quantity of an add-on. */
  canBuy: boolean;
  /* Give an add-on to people. */
  canAssign: boolean;
  /* See who holds which add-on: the 'Who uses which add-on' table and 'See people'. */
  canSeeHolders: boolean;
  /* See the pool numbers (purchased, assigned, billing) and not only their own add-ons. */
  canSeePool: boolean;
}

export const addonAccess = (role: string): AddonAccess => ({
  canBuy: role === 'owner',
  canAssign: role === 'owner' || role === 'location_admin',
  canSeeHolders: role === 'owner' || role === 'location_admin' || role === 'group_admin' || role === 'super_admin',
  canSeePool: role !== 'agent',
});
