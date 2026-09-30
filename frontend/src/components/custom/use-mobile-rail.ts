import { useCallback, useSyncExternalStore } from 'react';

/**
 * Shared open state for the mobile area rail.
 *
 * The toggle lives in the header beside search; the drawer lives in the
 * sidebar. Both need the same boolean without threading props through the
 * layout, so a tiny store keeps them in sync.
 */

let mobileRailOpen = false;
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => mobileRailOpen;

const setMobileRailOpen = (next: boolean | ((prev: boolean) => boolean)) => {
  const value = typeof next === 'function' ? next(mobileRailOpen) : next;
  if (value === mobileRailOpen) return;
  mobileRailOpen = value;
  emit();
};

export const useMobileRail = () => {
  const isOpen = useSyncExternalStore(subscribe, getSnapshot, () => false);

  const toggle = useCallback(() => {
    setMobileRailOpen((prev) => !prev);
  }, []);

  const close = useCallback(() => {
    setMobileRailOpen(false);
  }, []);

  return { isOpen, toggle, close };
};

export default useMobileRail;
