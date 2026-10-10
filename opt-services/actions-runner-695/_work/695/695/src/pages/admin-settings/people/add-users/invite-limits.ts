/* Who may be added, and how many, read from what the API already sends. The
   server checks none of this yet (see the People audit, W2), so these are the
   only guard there is. */

/** People one invite may hold. Not stored anywhere on the server yet. */
export const MAX_PEOPLE_PER_INVITE = 10;

const yes = (value: unknown) => value === true || String(value ?? '').toUpperCase() === 'Y';

/** Why nobody can be added right now, or null. Trial and expired plans block the whole invite, not just extra rows. */
export const inviteBlockedReason = (user: any, planDetails?: any): string | null => {
  const company = user?.company_info || {};
  const plan = planDetails?.current_plan_details || {};
  const status = String(company?.plan_status || plan?.plan_status || '').toUpperCase();
  if (status === 'EXPIRED') return 'You cannot add people until your subscription is renewed.';
  if (yes(company?.is_trial) || yes(plan?.is_trial)) {
    return 'Adding people is not available on a trial plan. Upgrade your plan to add people.';
  }
  return null;
};

/**
 * The most seats the plan will ever hold, or null for no cap. The plan-detail
 * answer carries it as `current_plan_details.licenses_limit`; the user-info
 * answer as `plan_info.dataValues.licenses`. Empty, zero or unreadable means
 * the plan sets no cap - it used to be read as 0 and turned into a negative
 * "up to -N more seats".
 */
export const planSeatCap = (user: any, planDetails?: any): number | null => {
  const raw =
    planDetails?.current_plan_details?.licenses_limit ??
    user?.plan_info?.dataValues?.licenses ??
    user?.plan_info?.licenses;
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const cap = Number(raw);
  return Number.isFinite(cap) && cap > 0 ? cap : null;
};

/** How many more seats the plan will sell: a number, or 'Unlimited'. */
export const purchasableSeats = (user: any, planDetails?: any): number | 'Unlimited' => {
  const cap = planSeatCap(user, planDetails);
  if (cap === null) return 'Unlimited';
  const owned = Number(planDetails?.license_detail?.total_licenses) || 0;
  return Math.max(0, cap - owned);
};

/** The most people this invite can hold: free seats plus what can be bought, within the per-invite limit. */
export const maxPeopleInInvite = (
  freeSeats: number,
  canBuy: number | 'Unlimited',
): number =>
  canBuy === 'Unlimited'
    ? MAX_PEOPLE_PER_INVITE
    : Math.min(MAX_PEOPLE_PER_INVITE, Math.max(0, freeSeats) + canBuy);

/** Why this many people cannot be sent, or null. */
export const overLimitReason = (count: number, max: number): string | null => {
  if (count <= max) return null;
  if (max <= 0) return 'Your plan has no seats left to sell, and none are free. Free a seat or change your plan to add people.';
  return max < MAX_PEOPLE_PER_INVITE
    ? `Your plan lets you add ${max} more ${max === 1 ? 'person' : 'people'}. Remove ${count - max} to continue.`
    : `At most ${MAX_PEOPLE_PER_INVITE} people can be added at once. Remove ${count - max} to continue.`;
};
