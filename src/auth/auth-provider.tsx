import FullPageLoader from '@/components/custom/full-page-loader';
import { useUser } from '@/hooks/use-user';
import { PAYMENT_REQUIRED_FLAG_KEY, PLAN_PENDING_FLAG_KEY } from '@/lib/utils';
import React, { useEffect } from 'react';
import { paymentGate } from '@/lib/payment-gate';
import { Navigate, useLocation } from 'react-router-dom';
import SessionEndedNotice, { SignedInScreens, signedInScreensWereShown, useSessionEnded } from './session-ended-notice';

function AuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, loader } = useUser();
  const location = useLocation();
  const sessionEnded = useSessionEnded();
  const isPhoneLinesAuthRoute = location.pathname === '/phone-lines-auth';
  const isPlanPendingFromStorage =
    typeof window !== 'undefined' ? localStorage.getItem(PLAN_PENDING_FLAG_KEY) === 'true' : false;
  const paymentFlag =
    typeof window !== 'undefined' ? localStorage.getItem(PAYMENT_REQUIRED_FLAG_KEY) === 'true' : false;
  /* The stored flag is a note from an earlier sign-in on this browser - maybe
     somebody else's, abandoned at the payment step. The server's own word
     that this company is paid outranks it; nothing else does
     (lib/payment-gate.ts). */
  const gate = paymentGate({ flag: paymentFlag, user });
  useEffect(() => {
    if (!gate.staleFlag) return;
    try {
      localStorage.removeItem(PAYMENT_REQUIRED_FLAG_KEY);
    } catch {
      /* A flag that cannot be removed is still outranked on the next look. */
    }
  }, [gate.staleFlag]);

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
  if (gate.finishPayment) {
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
