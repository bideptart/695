import FullPageLoader from '@/components/custom/full-page-loader';
import { useUser } from '@/hooks/use-user';
import { PLAN_PENDING_FLAG_KEY } from '@/lib/utils';
import React from 'react';
import { Navigate, useLocation, type Location } from 'react-router-dom';

/** Where to send a user who just became signed in on a public route.
 * AuthProvider redirects a logged-out visitor to `/` with the page they
 * asked for in `state.from` (e.g. a pasted "Copy message link" URL like
 * /messenger?chatId=..&messageId=..). Honour it after login instead of
 * always dropping them on /dashboard. Only same-app paths are accepted. */
const POST_LOGIN_REDIRECT_KEY = 'ucaas-post-login-redirect';

const isSafeAppPath = (path: string | null | undefined): path is string =>
  Boolean(path) && path!.startsWith('/') && !path!.startsWith('//') && path !== '/';

const getFromState = (state: unknown): string | null => {
  const from = (state as { from?: Partial<Location> } | null)?.from;
  if (!from?.pathname) return null;
  const target = `${from.pathname}${from.search || ''}${from.hash || ''}`;
  return isSafeAppPath(from.pathname) ? target : null;
};

// Login finishes with a full page reload (see pages/login finishSignIn),
// so the intended URL is also kept in sessionStorage in case router state
// doesn't survive it.
const getPostLoginTarget = (state: unknown): string => {
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
    sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
  } catch {
    // storage unavailable -- fall back to router state only
  }
  const target = getFromState(state) || stored;
  return isSafeAppPath(target) ? target : '/dashboard';
};

function AuthRemover({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, loader } = useUser();
  const location = useLocation();
  const isPlanPendingFromStorage =
    typeof window !== 'undefined' ? localStorage.getItem(PLAN_PENDING_FLAG_KEY) === 'true' : false;

  if (loader) {
    return <FullPageLoader />;
  }

  if (!user?.token || isPlanPendingFromStorage) {
    const pending = getFromState(location.state);
    if (pending) {
      try {
        sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, pending);
      } catch {
        // ignore
      }
    }
    return children;
  }

  return <Navigate to={getPostLoginTarget(location.state)} replace={true} />;
}

export default AuthRemover;
