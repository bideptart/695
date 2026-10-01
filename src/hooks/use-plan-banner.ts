import moment from 'moment';
import { useUser } from '@/hooks/use-user';

/**
 * Whether the trial / plan banner is showing at the bottom of the screen.
 *
 * The banner is `fixed` at `bottom-0` with `h-16` and `z-50`, so it sits over
 * whatever the page puts at the bottom of its own layout. Pages that place a
 * control there (the Playground composer, for one) need to leave room for it,
 * and they need the same condition the banner itself uses — hence this hook,
 * rather than each page re-deriving it and drifting.
 *
 * Note this is the condition that makes the banner *appear*. A user can dismiss
 * it for the session, which this does not track; the cost of that is a strip of
 * empty space, against a control that cannot be reached if we get it wrong the
 * other way.
 */
export function usePlanBannerVisible(): boolean {
  const { user } = useUser();
  const { company_info: companyInfo = {} } = user || {};

  const isPlanExpired = companyInfo?.plan_status === 'EXPIRED';

  const isPaymentPending =
    user?.payment_verified === 0 ||
    user?.payment_verified === '0' ||
    companyInfo?.payment_verified === 0 ||
    companyInfo?.payment_verified === '0' ||
    user?.user?.payment_verified === 0 ||
    user?.user?.payment_verified === '0' ||
    user?.auth?.payment_verified === 0 ||
    user?.auth?.payment_verified === '0';

  const expirationDate = companyInfo?.plan_expiration_date;
  const daysLeftUntilExpiration =
    expirationDate && moment(expirationDate).isValid()
      ? moment(expirationDate).startOf('day').diff(moment().startOf('day'), 'days')
      : null;

  return Boolean(
    isPaymentPending ||
      isPlanExpired ||
      companyInfo?.is_trial === 'Y' ||
      (!isPlanExpired &&
        daysLeftUntilExpiration !== null &&
        daysLeftUntilExpiration <= 3 &&
        daysLeftUntilExpiration >= 0),
  );
}
