import { useSyncExternalStore } from 'react';

/* How an inbound campaign caller is offered (prototype round 22): in the
   middle of the screen, or as a pop-up in the corner so the waiting room
   stays in view. A per-browser convenience, so browser storage is enough;
   it falls back to "on screen" whenever storage is unavailable. */

export type OfferStyle = 'inline' | 'popup';

const KEY = 'mcm.campaignOfferStyle.v1';
const listeners = new Set<() => void>();

const read = (): OfferStyle => {
  try {
    return window.localStorage.getItem(KEY) === 'popup' ? 'popup' : 'inline';
  } catch {
    return 'inline';
  }
};

let current: OfferStyle | null = null;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    current = read();
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

export const setOfferStyle = (style: OfferStyle) => {
  current = style;
  try {
    window.localStorage.setItem(KEY, style);
  } catch {
    /* Holds for this page's life. */
  }
  listeners.forEach((listener) => listener());
};

export const useOfferStyle = (): OfferStyle =>
  useSyncExternalStore(
    subscribe,
    () => (current ??= read()),
    () => 'inline',
  );
