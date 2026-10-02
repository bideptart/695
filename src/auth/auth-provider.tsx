import FullPageLoader from '@/components/custom/full-page-loader';
import { useUser } from '@/hooks/use-user';
import { PAYMENT_REQUIRED_FLAG_KEY, PLAN_PENDING_FLAG_KEY } from '@/lib/utils';
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import SessionEndedNotice, { SignedInScreens, signedInScreensWereShown, useSessionEnded } from './session-ended-notice';

function AuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, loader } = useUser();
  const location = useLocation();
  const sessionEnded = useSessionEnded();
  const isPhoneLinesAuthRoute = location.pathname === '/phone-lines-auth';
  const isPlanPendingFromStorage =
    typeof window !== 'undefined' ? localStorage.getItem(PLAN_PENDING_FLAG_KEY) === 'true' : false;
  const isPaymentRequired =
    typeof window !== 'undefined' ? localStorage.getItem(PAYMENT_REQUIRED_FLAG_KEY) === 'true' : false;
  const paymentUnverified =
    user?.company_info?.payment_verified === false ||
    user?.company_info?.payment_verified === 0 ||
    user?.payment_verified === false ||
    user?.payment_verified === 0;

  /* The session has ended (a 401, the idle timeout, a sign-out from another
     device). Every signed-in screen is under this guard, and from this turn
     none of them is rendered: the notice is shown in their place, not over
     them (lib/session-end.ts). Checked first, so that neither the loader nor a
     redirect can put a screen back.

     Where no signed-in screen has been shown since the page loaded - a stale
     token found on opening the portal - there is nothing to take away and
     nothing to explain: the loader stays, and the person lands on the sign-in
     page as they always have (context/user-context.tsx). */
  if (sessionEnded) {
    return signedInScreensWereShown() ? <SessionEndedNotice /> : <FullPageLoader />;
  }

  if (loader) {
    return <FullPageLoader />;
  }

  if (!user?.token) {
    return <Navigate to="/" state={{ from: location }} replace={true} />;
  }

  if (isPlanPendingFromStorage) {
    return <Navigate to="/renew-plan" state={{ from: location }} replace={true} />;
  }

  /* Incomplete signup: block the app until payment succeeds. */
  if (
    isPaymentRequired ||
    (paymentUnverified &&
      (user?.company_info?.payment_status === 0 || user?.company_info?.payment_status === '0'))
  ) {
    return <Navigate to="/get-started?step=payment" replace={true} />;
  }

  if (isPhoneLinesAuthRoute) {
    return user?.company_info?.free_did ? (
      <Navigate to="/dashboard" replace={true} />
    ) : (
      <SignedInScreens>{children}</SignedInScreens>
    );
  }

  if (!user?.company_info?.free_did) {
    return (
      <Navigate
        to="/phone-lines-auth"
        state={{ from: location, isLogin: true, planUuid: user?.plan_uuid }}
        replace={true}
      />
    );
  }

  return <SignedInScreens>{children}</SignedInScreens>;
}

export default AuthProvider;
