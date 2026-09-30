/*
 * The set-up session: the two-hour token the sign-up hands back, which the
 * "Setting things up" screen and the number step use before the customer has
 * ever logged in. Pure logic, no browser, no server (tests/signup-session-test.cjs).
 *
 * The server refuses an expired sign-up token with 401 and the code below;
 * the page then shows a calm "session expired" screen with a Log in button
 * instead of a spinner or a red toast. The account exists by then, so the
 * number can be added from Numbers after log in.
 */

export const SIGNUP_SESSION_EXPIRED_CODE = 'SIGNUP_SESSION_EXPIRED';

/** How long the sign-up token lives on the server (generateSignupToken: 2h). */
export const SIGNUP_SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export const SIGNUP_SESSION_EXPIRED_TEXT = {
  title: 'Your set-up session has expired',
  body: 'Your account is already created. Use Log in (reset your password if you have not received sign-in details yet), then add your main number under Numbers.',
  button: 'Log in',
} as const;

export type SetupSessionState = 'none' | 'live' | 'expired';

const fromBase64Url = (text: string): string => {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  if (typeof atob === 'function') return atob(padded);
  /* Node without atob (the unit test on an old runtime): its Buffer. */
  const nodeBuffer = (globalThis as any).Buffer;
  return nodeBuffer ? nodeBuffer.from(padded, 'base64').toString('binary') : '';
};

/** The claims inside a JWT, read without checking the signature (the server
    does that); null for anything that is not a three-part token. */
export const decodeTokenPayload = (token: unknown): Record<string, any> | null => {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(fromBase64Url(parts[1]));
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
};

/** When the token stops working, in ms since the epoch; null when it does not say. */
export const tokenExpiresAt = (token: unknown): number | null => {
  const exp = Number(decodeTokenPayload(token)?.exp);
  return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
};

/** True only when the token says when it expires and that moment has passed. */
export const tokenExpired = (token: unknown, now: number = Date.now()): boolean => {
  const at = tokenExpiresAt(token);
  return at !== null && at <= now;
};

/** none: no token yet; expired: the token says so; live: otherwise. */
export const setupSessionState = (token: unknown, now: number = Date.now()): SetupSessionState => {
  if (!token || typeof token !== 'string') return 'none';
  return tokenExpired(token, now) ? 'expired' : 'live';
};

/** Milliseconds until the token expires (0 when it already has); null when
    the token does not say, so nothing needs scheduling. */
export const msUntilExpiry = (token: unknown, now: number = Date.now()): number | null => {
  const at = tokenExpiresAt(token);
  return at === null ? null : Math.max(0, at - now);
};

/** The server said the set-up session is over: 401 with the code. The code
    is the contract; the message is for people. */
export const isSignupSessionExpiredError = (error: any): boolean => {
  const status = Number(error?.response?.status ?? error?.status);
  if (status !== 401) return false;
  const data = error?.response?.data ?? error?.data ?? {};
  const code = String(data?.code || data?.error?.code || '');
  return code === SIGNUP_SESSION_EXPIRED_CODE;
};

/**
 * Whether a saved flow (sessionStorage) is still worth resuming: not older
 * than the sign-up token's life, and, once the sign-up has answered, the
 * token itself not yet expired. Everything else starts over at the form.
 */
export const savedFlowUsable = (saved: { savedAt?: unknown; result?: any } | null | undefined, now: number = Date.now()): boolean => {
  if (!saved || typeof saved !== 'object') return false;
  const savedAt = Number(saved.savedAt);
  if (!Number.isFinite(savedAt) || now - savedAt > SIGNUP_SESSION_MAX_AGE_MS) return false;
  const token = saved.result?.token;
  if (token && tokenExpired(token, now)) return false;
  return true;
};

/** The saved flow when it is usable, else null. */
export const usableSavedFlow = <T extends { savedAt?: unknown; result?: any }>(saved: T | null | undefined, now: number = Date.now()): T | null =>
  saved && savedFlowUsable(saved, now) ? saved : null;
