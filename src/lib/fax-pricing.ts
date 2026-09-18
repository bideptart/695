/* What a fax number actually costs, taken from the same place the server takes
   it from.

   Checkout used to quote `getDIDBillingDetails`, which prices the VOICE package
   (`packages_cost[].type = LOCAL_DID | TOLLFREE_DID`). A fax number is not sold
   out of that package: `POST /api/fax/buy-did-numbers` reads the country row's
   `local` / `toll_free` objects and charges prorated `cost` PLUS `setupFee`. So
   the screen quoted one price and the card was charged another, and in a
   country with no voice package row at all the quote came out `$NaN`.

   The country list already carries the right figures - `fax/did/country/list`
   returns `local` and `toll_free` per country - so nothing new is fetched here.
   The arithmetic below is deliberately a mirror of CommonHelper.calculateDeductCost
   and FaxController.buyFaxDidNumber; if either moves, this has to move with it. */

export interface FaxPackageCost {
  monthly: number | null;
  setupFee: number;
  isAvailable: boolean;
}

/* The column is JSON. Sequelize hands it back parsed most of the time and as a
   string the rest of the time - the server itself parses defensively here - so
   both shapes have to be accepted rather than assumed. */
const parseMaybeJson = (value: any): any => {
  if (!value) return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const toNumberOrNull = (value: any): number | null => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** The fax package cost for one country and one number type. */
export const readFaxPackageCost = (
  location: any,
  numberTypeValue: string | undefined | null,
): FaxPackageCost => {
  const costs = location?.fax_costs || {};
  const bucket = parseMaybeJson(
    String(numberTypeValue) === 'toll_free' ? costs?.toll_free : costs?.local,
  );

  return {
    monthly: toNumberOrNull(bucket?.cost),
    setupFee: Math.max(toNumberOrNull(bucket?.setupFee) ?? 0, 0),
    isAvailable: Boolean(bucket?.isAvailable),
  };
};

/* Mirrors CommonHelper.calculateDeductCost(cost, planDays, remainingDays, 'DID'):
   a flat per-day rate over the days left in the billing period, rounded to the
   cent, with a floor of 0.51 on any non-zero charge. */
export const proratedFaxCost = (
  monthly: number | null,
  planDays: number,
  remainingDays: number,
): number | null => {
  if (monthly === null || !Number.isFinite(planDays) || planDays <= 0) return null;
  if (!Number.isFinite(remainingDays) || remainingDays < 0) return null;

  const amount = (monthly / planDays) * remainingDays;
  const prorated = Math.round(amount * 100) / 100;
  return prorated > 0 && prorated < 0.51 ? 0.51 : prorated;
};

/* Mirrors CommonHelper.calculateRemainingAndPlanDays: every month counts as 30
   days, and a period that has run out still bills one day rather than nothing. */
export const remainingPlanDays = (planExpirationDate: any): number | null => {
  if (!planExpirationDate) return null;

  const end = new Date(`${String(planExpirationDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return null;

  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  if (end.getTime() <= start.getTime()) return 0;

  let fullMonths =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());
  const monthAdjusted = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + fullMonths, start.getUTCDate()),
  );
  if (monthAdjusted.getTime() > end.getTime()) {
    fullMonths -= 1;
  }
  const rebased = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + fullMonths, start.getUTCDate()),
  );
  const calendarDays = Math.round((end.getTime() - rebased.getTime()) / 86400000);

  const remaining = fullMonths * 30 + calendarDays;
  return remaining > 0 ? remaining : 1;
};

/* Shaped like the `billingDetails` the voice path passes around, so step two and
   the checkout read one thing and not two. `setup_cost` is the extra field: the
   voice path has no such charge and simply never sets it. */
export const buildFaxBillingDetails = ({
  location,
  numberTypeValue,
  planDuration,
  planExpirationDate,
  remainingDays,
}: {
  location: any;
  numberTypeValue: string | undefined | null;
  planDuration: any;
  planExpirationDate: any;
  remainingDays?: any;
}) => {
  const { monthly, setupFee } = readFaxPackageCost(location, numberTypeValue);

  const planDays = (toNumberOrNull(planDuration) ?? 0) * 30;
  const days = toNumberOrNull(remainingDays) ?? remainingPlanDays(planExpirationDate);
  const prorated = days === null ? null : proratedFaxCost(monthly, planDays, days);

  return {
    original_price: monthly,
    prorated_cost: prorated,
    setup_cost: setupFee,
    remaining_days: days,
    plan_expiration_date: planExpirationDate,
  };
};
