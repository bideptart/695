/* Who sees the company's money: the wallet balance in the top bar and the Add funds
   shortcut in the profile menu.

   It used to follow the plan alone (billing "view" on the plan's features), so on every
   plan that carries billing, an Agent saw the company's balance too. The balance belongs
   to the Account Owner (role ADMIN): the plan must carry billing AND the person must be
   that role. Everyone else sees neither the amount nor the shortcut. Prices in Billing
   follow the same rule on the server. */

export const canSeeCompanyFunds = (role: unknown, planCarriesBilling: boolean): boolean =>
  Boolean(planCarriesBilling) && String(role ?? '').trim().toUpperCase() === 'ADMIN';
