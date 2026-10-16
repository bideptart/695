import { SESSION_NAME } from '@/lib/utils';
import { endSessionHere, tabIsCutOff } from '@/lib/session-end';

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
 * `unauthorized-session` so the Session Terminated notice takes the place of the signed-in screens.
 * Before this, every one of the ~20 captain call sites (Playground included)
 * just showed its own generic "failed" message and left the user stuck on a
 * dead session with no way to know why.
 *
 * Same signature as `fetch`, so call sites read the same as before.
 */
export const captainFetch = async (input: string, init: RequestInit = {}) => {
  /* A tab seeing out a call after another tab signed in as somebody else sends
     nothing under their token (lib/session-end.ts: tabIsCutOff). */
  if (tabIsCutOff()) {
    throw Object.assign(new Error('Session ended; request not sent'), { sessionTerminated: true });
  }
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
    /* As the API clients do; it never throws (lib/session-end.ts). */
    endSessionHere();
  }

  return response;
};

/**
 * The readable half of a Captain error body.
 *
 * FastAPI answers a rejected request with `detail`, and for a validation
 * failure that is an ARRAY of objects — `[{type, loc, msg, input}]`, not a
 * string. Passing it to `new Error()` produced the literal `[object Object]`
 * on screen, which told the reader nothing at all.
 *
 * So: a string detail is used as-is, an array is turned into its messages, and
 * anything else falls back to the caller's wording rather than to punctuation.
 */
export function captainErrorMessage(body: any, fallback: string): string {
  const detail = body?.detail;

  if (typeof detail === 'string' && detail.trim()) return detail;

  if (Array.isArray(detail)) {
    const parts = detail
      .map((item: any) => {
        if (typeof item === 'string') return item;
        const msg = String(item?.msg || '').trim();
        if (!msg) return '';
        /* `loc` is ["query", "assistant_id"] — naming the field turns
           "Input should be a valid integer" into something actionable. */
        const field = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : '';
        return field ? `${field}: ${msg}` : msg;
      })
      .filter(Boolean);
    if (parts.length) return parts.join('; ');
  }

  if (typeof body?.message === 'string' && body.message.trim()) return body.message;

  return fallback;
}
