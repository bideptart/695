import { useCallback, useEffect, useRef, useState } from 'react';

/** Same breakpoint Tailwind's `lg:` already uses everywhere else in this
 * layout (see src/hooks/messenger/use-chat-sidebar-width.ts). At/above it
 * the Contact panel is a `width`-px flex sibling of the message thread
 * (see contact-panel.tsx); below it, the panel instead renders as a
 * full-bleed overlay with no meaningful "width" of its own (this hook's
 * pixel width is only read/applied while `isDesktop`), so `isDesktop`
 * still gates *that* rather than the panel's visibility. */
const LG_BREAKPOINT = 1024;

const STORAGE_KEY = 'mcm_contact_panel_width';

// Narrowed from 350/400 -- the panel's own content (Agent/Team selects,
// Priority, labels, etc.) doesn't need a full 400px to read comfortably,
// and the extra width was mostly just padding, at the cost of the message
// thread next to it. Still fully draggable back out via the resize
// handle for anyone who wants the wider layout.
export const CONTACT_PANEL_MIN_WIDTH = 320;
export const CONTACT_PANEL_MAX_WIDTH = 600;
export const CONTACT_PANEL_DEFAULT_WIDTH = 360;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Leaves room for the Chat nav rail + Conversation list + a usable
 * message thread to their left, mirroring the same defensive idea as
 * use-chat-sidebar-width's getMaxWidthForViewport -- the Contact panel
 * should never be draggable wide enough to crush the rest of the
 * three/four-pane layout on a narrower laptop screen. */
const getMaxWidthForViewport = () => {
  if (typeof window === 'undefined') return CONTACT_PANEL_MAX_WIDTH;
  return Math.max(
    CONTACT_PANEL_MIN_WIDTH,
    Math.min(CONTACT_PANEL_MAX_WIDTH, window.innerWidth - 760),
  );
};

const readStoredWidth = (): number | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed)
      ? clamp(parsed, CONTACT_PANEL_MIN_WIDTH, CONTACT_PANEL_MAX_WIDTH)
      : null;
  } catch {
    return null;
  }
};

/**
 * Drag-to-resize width (px) for the Contact panel (./contact-panel.tsx),
 * following the same pattern as useChatSidebarWidth (chat sidebar's own
 * resizable divider) -- see src/hooks/messenger/use-chat-sidebar-width.ts.
 * Persisted to localStorage under its own key so a page refresh keeps the
 * chosen width; falls back to CONTACT_PANEL_DEFAULT_WIDTH (400px) the
 * first time, before the user has ever dragged.
 *
 * One difference from the sidebar hook: the Contact panel is docked to
 * the *right* edge of the layout and its drag handle sits on the panel's
 * *left* edge, so dragging the pointer left (a negative delta) should
 * *grow* the panel instead of shrinking it -- the delta is subtracted
 * from the start width here, not added.
 *
 * Mock-UI-local state only, same boundary as the rest of this feature --
 * nothing here touches the backend.
 */
export function useContactPanelWidth() {
  const [width, setWidth] = useState<number>(
    () => readStoredWidth() ?? CONTACT_PANEL_DEFAULT_WIDTH,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= LG_BREAKPOINT : true,
  );
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setIsDesktop(window.innerWidth >= LG_BREAKPOINT);
      // Re-clamp on viewport changes too (e.g. rotating a tablet, or the
      // OS window snapping narrower) so a previously-valid width can't get
      // stranded wider than the new window allows.
      setWidth((prev) => clamp(prev, CONTACT_PANEL_MIN_WIDTH, getMaxWidthForViewport()));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragState.current = { startX: event.clientX, startWidth: width };
      setIsDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [width],
  );

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current) return;
    // Inverted vs. the chat sidebar's handle: this divider sits on the
    // panel's left edge, so moving the pointer left (delta < 0) should
    // widen the panel, not narrow it.
    const delta = event.clientX - dragState.current.startX;
    setWidth(
      clamp(
        dragState.current.startWidth - delta,
        CONTACT_PANEL_MIN_WIDTH,
        getMaxWidthForViewport(),
      ),
    );
  }, []);

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current) return;
    dragState.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  /** Keyboard fallback for the same divider (arrow keys). Also inverted:
   * ArrowLeft moves the handle toward the left, which grows the panel. */
  const adjustWidth = useCallback((delta: number) => {
    setWidth((prev) => clamp(prev + delta, CONTACT_PANEL_MIN_WIDTH, getMaxWidthForViewport()));
  }, []);

  // Persist once a drag ends (or a keyboard nudge happens) rather than on
  // every pointermove -- that would be a localStorage write per animation
  // frame while actively dragging.
  useEffect(() => {
    if (isDragging) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(Math.round(width)));
    } catch {
      // Storage can be unavailable (private browsing, quota) -- resizing
      // still works for the session, it just won't persist across a
      // refresh.
    }
  }, [isDragging, width]);

  return {
    width,
    isDragging,
    isDesktop,
    handlePointerDown,
    handlePointerMove,
    endDrag,
    adjustWidth,
  };
}
