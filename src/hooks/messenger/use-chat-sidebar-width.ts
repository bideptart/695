import { useCallback, useEffect, useRef, useState } from 'react';

/** Same breakpoint Tailwind's `lg:` already uses everywhere else in this
 * layout (ChatNavSidebar's own hidden/block classes, ConversationList,
 * PageSidebarLayout) -- below it the sidebar is a full-width mobile
 * drill-down screen and dragging doesn't apply, so this hook's pixel
 * width is only meaningful at/above it. */
const LG_BREAKPOINT = 1024;

const STORAGE_KEY = 'mcm_chat_sidebar_width';

export const CHAT_SIDEBAR_MIN_WIDTH = 64;
export const CHAT_SIDEBAR_MAX_WIDTH = 480;

/** Below this width the sidebar switches to an icon-only compact rail --
 * text labels, counts, section headers (Channels/Teams/Labels) and nested
 * channel children all hide, leaving just the top-level filter icons. This
 * is a fluid, continuously-tracked threshold (not a discrete snap point):
 * as the user drags past it the rows just re-render in their compact
 * form, and dragging back out past it restores the labeled view. Value
 * chosen to match the reference behavior -- narrow enough that the
 * labeled rows would start truncating/wrapping awkwardly, wide enough
 * that the icon-only rail still has breathing room. */
export const CHAT_SIDEBAR_COMPACT_THRESHOLD = 180;

/** The same responsive default the sidebar always rendered at before this
 * became draggable (19rem below xl, 22rem at xl+ -- see the old Tailwind
 * classes this replaces in src/pages/messenger/index.tsx), so a user who
 * never touches the handle sees no visual change -- except between `lg`
 * and `xl` (1024-1279px), where the rail + Conversation List + message
 * thread [+ Contact panel] have no room left for a 304px labeled sidebar
 * without squeezing the thread's own header into illegible truncation
 * (contact name/subtitle collapsing to "Unkn.../Websi..."). There the rail
 * now starts in its icon-only compact form (see
 * CHAT_SIDEBAR_COMPACT_THRESHOLD) by default -- still fully draggable back
 * out to the labeled view by anyone who wants it, and a stored width from
 * localStorage always wins over this default regardless of viewport. */
const getResponsiveDefaultWidth = () => {
  if (typeof window === 'undefined') return 304;
  if (window.innerWidth >= 1536) return 352;
  if (window.innerWidth >= 1280) return 304;
  if (window.innerWidth >= LG_BREAKPOINT) return CHAT_SIDEBAR_MIN_WIDTH + 8;
  return 304;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Leaves room for the Conversation List + workspace so the sidebar can
 * never be dragged wide enough to consume the whole window, even on a
 * narrower laptop screen -- tighter than CHAT_SIDEBAR_MAX_WIDTH alone
 * would guarantee. */
const getMaxWidthForViewport = () => {
  if (typeof window === 'undefined') return CHAT_SIDEBAR_MAX_WIDTH;
  return Math.max(
    CHAT_SIDEBAR_MIN_WIDTH,
    Math.min(CHAT_SIDEBAR_MAX_WIDTH, window.innerWidth - 360),
  );
};

const readStoredWidth = (): number | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed)
      ? clamp(parsed, CHAT_SIDEBAR_MIN_WIDTH, CHAT_SIDEBAR_MAX_WIDTH)
      : null;
  } catch {
    return null;
  }
};

/**
 * Drag-to-resize width (px) for the Chat secondary sidebar (ChatNavSidebar).
 * One shared instance is used by both Messenger render branches (Team/
 * Direct chat and the omni-channel tabs -- see
 * src/pages/messenger/sidebar/chat-nav-column.tsx, the wrapper both use) so
 * the sidebar keeps one width and one drag handle no matter which tab is
 * active. Persisted to localStorage so a page refresh keeps the chosen
 * width; falls back to the sidebar's original responsive default the first
 * time, before the user has ever dragged (see getResponsiveDefaultWidth).
 *
 * Also derives `isCompact` (see CHAT_SIDEBAR_COMPACT_THRESHOLD above) so
 * ChatNavSidebar can switch to its icon-only rail as the drag crosses that
 * width, without duplicating the threshold check at each call site.
 *
 * Mock-UI-local state only, same boundary as the rest of this feature --
 * nothing here touches the backend.
 */
export function useChatSidebarWidth() {
  const [width, setWidth] = useState<number>(
    () => readStoredWidth() ?? getResponsiveDefaultWidth(),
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
      setWidth((prev) => clamp(prev, CHAT_SIDEBAR_MIN_WIDTH, getMaxWidthForViewport()));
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
    const delta = event.clientX - dragState.current.startX;
    setWidth(
      clamp(dragState.current.startWidth + delta, CHAT_SIDEBAR_MIN_WIDTH, getMaxWidthForViewport()),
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

  /** Keyboard fallback for the same divider (arrow keys), so the resize
   * handle has a non-mouse way to work too. */
  const adjustWidth = useCallback((delta: number) => {
    setWidth((prev) => clamp(prev + delta, CHAT_SIDEBAR_MIN_WIDTH, getMaxWidthForViewport()));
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
    isCompact: width < CHAT_SIDEBAR_COMPACT_THRESHOLD,
    handlePointerDown,
    handlePointerMove,
    endDrag,
    adjustWidth,
  };
}
