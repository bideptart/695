import FullPageLoader from '@/components/custom/full-page-loader';
import { useUser } from '@/hooks/use-user';
import { PAYMENT_REQUIRED_FLAG_KEY, PLAN_PENDING_FLAG_KEY } from '@/lib/utils';
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

function AuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, loader } = useUser();
  const location = useLocation();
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
    return user?.company_info?.free_did ? <Navigate to="/dashboard" replace={true} /> : children;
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

  return children;
}

export default AuthProvider;
