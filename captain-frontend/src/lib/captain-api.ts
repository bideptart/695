import { SESSION_NAME } from '@/lib/utils';

/**
 * The one place the captain-api base path is written down.
 *
 * `/captain-api` is a dev-proxy prefix (see vite.config.ts) rather than
 * VITE_API_BASE_URL, because captain-api is a separate service from default-api.
 */
export const CAPTAIN_API_BASE = '/captain-api/api/captain';

/**
 * `fetch`, with the signed-in user attached.
 *
 * Every captain request used to go out anonymously, and captain-api filled the
 * gap by assuming a fixed account — which meant one tenant's assistants,
 * documents and FAQs were reachable by anyone who could reach the API. That
 * service now resolves the company from this token and refuses a request it
 * cannot attribute, so the header is not optional decoration: without it these
 * endpoints return 401.
 *
 * A 401 here means the same thing a 401 from `apiClient` means — the session
 * is gone — so it is handled the same way: clear the stale token and fire
 * `unauthorized-session` so the header's "Session Terminated" dialog opens.
 * Before this, every one of the ~20 captain call sites (Playground included)
 * just showed its own generic "failed" message and left the user stuck on a
 * dead session with no way to know why.
 *
 * Same signature as `fetch`, so call sites read the same as before.
 */
export const captainFetch = async (input: string, init: RequestInit = {}) => {
  let token = '';
  try {
    token = localStorage.getItem(SESSION_NAME) || '';
  } catch {
    // Storage can throw in a locked-down browser; an unauthenticated request
    // gets a clean 401, which is a better failure than a thrown exception here.
  }

  const response = await fetch(input, {
    ...init,
    headers: {
      ...(init.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (response.status === 401) {
    try {
      (window as any).isSessionTerminated = true;
      localStorage.removeItem(SESSION_NAME);
      window.dispatchEvent(new CustomEvent('unauthorized-session'));
    } catch {
      // Same spirit as the read above: never let session cleanup itself throw.
    }
  }

  return response;
};
