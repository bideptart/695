import { useEffect, useState } from 'react';

/**
 * Reading the app's light/dark state from outside CSS.
 *
 * `ThemeToggle` persists the choice and toggles a `dark` class on <html>;
 * `index.html` re-applies it before first paint. Anything that themes itself in
 * CSS only needs the `.dark` selector, but a few third-party widgets take their
 * theme as a *prop* or a JS call (emoji-picker-react, tui-calendar), so they
 * have to observe that class instead.
 */
export const isDarkTheme = () =>
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

/**
 * One MutationObserver for the whole app, shared by every subscriber.
 *
 * `useIsDarkTheme` is called from components that render once per row —
 * `ItemHoveredContent` is mounted per chat message — so an observer created
 * inside the hook would mean one observer on <html> per message in a thread.
 * The observer here is created on the first subscription and disconnected when
 * the last one goes away.
 */
const subscribers = new Set<(isDark: boolean) => void>();
let observer: MutationObserver | null = null;
let lastValue = false;

function subscribe(onChange: (isDark: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};

  const root = document.documentElement;

  if (!observer) {
    lastValue = root.classList.contains('dark');
    observer = new MutationObserver(() => {
      const next = root.classList.contains('dark');
      if (next === lastValue) return;
      lastValue = next;
      // copied before iterating: a subscriber may unsubscribe in its callback
      [...subscribers].forEach((fn) => fn(next));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  subscribers.add(onChange);

  return () => {
    subscribers.delete(onChange);
    if (subscribers.size === 0 && observer) {
      observer.disconnect();
      observer = null;
    }
  };
}

/**
 * Calls `onChange` whenever the `dark` class is added to or removed from
 * <html>. Returns the teardown. For non-React callers (tui-calendar's
 * imperative `setTheme`).
 */
export function watchThemeChange(onChange: (isDark: boolean) => void): () => void {
  return subscribe(onChange);
}

/** Re-renders the caller when the theme flips. */
export function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState(isDarkTheme);

  useEffect(() => {
    // The class may have changed between the initial state and this effect.
    setIsDark(isDarkTheme());
    return subscribe(setIsDark);
  }, []);

  return isDark;
}
