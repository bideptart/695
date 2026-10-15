/* The signed-in company's Stripe mode and its own publishable key.
 *
 * The organisation answers one publishable key for everybody (get-meta-data,
 * read before sign-in). Since the per-company modes (server patch
 * apply-stripe-modes.sh), a company may pay in a different mode from the
 * organisation's default: `/api/user/info` then carries
 * `stripe: { mode: "test" | "live", publish_key }` for the signed-in company.
 *
 * The user context fills this store when that record arrives; the
 * organisation context reads it to load Stripe with the company's own key.
 * Nothing is shown for it on screen. Before sign-in, and on a server
 * without the update (no `stripe` in the record), the organisation's key is
 * used, as always.
 */
import { useSyncExternalStore } from 'react';

export type StripeMode = 'test' | 'live';

export interface CompanyStripe {
  mode: StripeMode;
  publishKey: string;
}

export interface CompanyStripeState {
  /** "unknown" until the signed-in record has been read; "known" after, even when it carried nothing. */
  status: 'unknown' | 'known';
  value: CompanyStripe | null;
}

/**
 * What the `/api/user/info` result says, or null when it says nothing usable.
 * A key whose prefix disagrees with the mode is not trusted.
 */
export const readCompanyStripe = (result: unknown): CompanyStripe | null => {
  const stripe = result && typeof result === 'object' ? (result as { stripe?: unknown }).stripe : null;
  if (!stripe || typeof stripe !== 'object') return null;
  const mode = (stripe as { mode?: unknown }).mode;
  const key = (stripe as { publish_key?: unknown }).publish_key;
  if ((mode !== 'test' && mode !== 'live') || typeof key !== 'string') return null;
  const publishKey = key.trim();
  if (!publishKey.startsWith(`pk_${mode}_`)) return null;
  return { mode, publishKey };
};

let state: CompanyStripeState = { status: 'unknown', value: null };
const listeners = new Set<() => void>();

const same = (a: CompanyStripe | null, b: CompanyStripe | null) =>
  a === b || Boolean(a && b && a.mode === b.mode && a.publishKey === b.publishKey);

export const companyStripeStore = {
  get: (): CompanyStripeState => state,
  /** The signed-in record arrived: what it says (null: it says nothing). */
  set: (value: CompanyStripe | null) => {
    if (state.status === 'known' && same(state.value, value)) return;
    state = { status: 'known', value };
    listeners.forEach((listener) => listener());
  },
  /** Signed out: back to the organisation's key. */
  reset: () => {
    if (state.status === 'unknown' && !state.value) return;
    state = { status: 'unknown', value: null };
    listeners.forEach((listener) => listener());
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useCompanyStripe = (): CompanyStripeState =>
  useSyncExternalStore(companyStripeStore.subscribe, companyStripeStore.get, companyStripeStore.get);

/**
 * Which publishable key to load Stripe with.
 *   orgKey          the organisation's (get-meta-data)
 *   company         this store
 *   signedIn        a session is stored
 *   waitedTooLong   the signed-in record has not arrived in time
 * Answers the key, or null to wait (a signed-in company's own key is about to arrive).
 */
export const chooseStripeKey = ({
  orgKey,
  company,
  signedIn,
  waitedTooLong,
}: {
  orgKey: string;
  company: CompanyStripeState;
  signedIn: boolean;
  waitedTooLong: boolean;
}): string | null => {
  if (company.status === 'known') return company.value?.publishKey || orgKey;
  if (signedIn && !waitedTooLong) return null;
  return orgKey;
};
