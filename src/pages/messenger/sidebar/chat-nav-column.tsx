import { cn } from '@/lib/utils';
import type { ChatNavState } from '@/hooks/messenger/use-chat-nav';
import {
  CHAT_SIDEBAR_MAX_WIDTH,
  CHAT_SIDEBAR_MIN_WIDTH,
  useChatSidebarWidth,
} from '@/hooks/messenger/use-chat-sidebar-width';
import ChatNavSidebar from './chat-nav';

interface ChatNavColumnProps {
  nav: ChatNavState;
  /** Hides the whole column below `lg` when something to its right is open
   * on the existing compact/mobile drill-down -- mirrors the two call
   * sites' own hidden/block logic in src/pages/messenger/index.tsx
   * (`activeChatId` in the Team/Direct tab, the selected conversation id in
   * the new Conversation List/Workspace flow). Unchanged behavior, just
   * lifted into one shared component alongside the new resize handle. */
  hiddenWhenCompact: boolean;
  /** Below `lg`, render as a persistent icon-only rail (the same compact
   * form the desktop drag-to-resize can reach, see
   * CHAT_SIDEBAR_COMPACT_THRESHOLD) instead of the legacy full-width mobile
   * takeover -- used by the new Conversation List/Workspace flow (see
   * src/pages/messenger/index.tsx), where the rail needs to stay reachable
   * alongside the Conversation List rather than occupying the whole
   * screen. Omitted/false keeps the original full-width mobile behavior. */
  forceCompactOnMobile?: boolean;
}

/**
 * ChatNavSidebar plus the draggable divider that resizes it -- see
 * src/hooks/messenger/use-chat-sidebar-width.ts for the width state
 * (persisted to localStorage, shared across both render branches below so
 * the sidebar keeps one width and one drag handle no matter which Chat tab
 * is active).
 *
 * Width is applied as an inline style (only once `isDesktop`, i.e. at the
 * same `lg` breakpoint the rest of this layout already keys off) so it can
 * be an arbitrary dragged pixel value instead of a fixed Tailwind
 * breakpoint class; below `lg` the column falls back to the original
 * full-width mobile behavior untouched. PageSidebarLayout (ChatNavSidebar's
 * own wrapper) is told to fill whatever width it's given via `fillWidth`
 * rather than imposing its own fixed 19rem/22rem, which is what actually
 * makes the drag take effect -- see src/layout/page-sidebar-layout.tsx.
 */
const ChatNavColumn = ({
  nav,
  hiddenWhenCompact,
  forceCompactOnMobile = false,
}: ChatNavColumnProps) => {
  const {
    width,
    isDragging,
    isDesktop,
    isCompact,
    handlePointerDown,
    handlePointerMove,
    endDrag,
    adjustWidth,
  } = useChatSidebarWidth();

  // Force the icon-only rail below `lg` when forceCompactOnMobile is set,
  // regardless of the dragged width (which only matters once isDesktop) --
  // see the prop doc above.
  const effectiveCompact = forceCompactOnMobile && !isDesktop ? true : isCompact;

  return (
    <div
      className={cn(
        'mx-nav relative h-full min-h-0 shrink-0',
        hiddenWhenCompact
          ? 'hidden lg:block'
          : forceCompactOnMobile
            ? 'block w-16 lg:w-auto'
            : 'block w-full lg:w-auto',
      )}
      style={
        isDesktop
          ? { width, minWidth: CHAT_SIDEBAR_MIN_WIDTH, maxWidth: CHAT_SIDEBAR_MAX_WIDTH }
          : undefined
      }
    >
      <section className="h-full min-h-0 w-full min-w-0 border-r border-gray-200 bg-white">
        <ChatNavSidebar nav={nav} isCompact={effectiveCompact} />
      </section>

      {/* Drag handle -- the divider between the Chat sidebar and whatever's
          to its right (Conversation List, or the Team/Direct chat list).
          Desktop-only, same as the column itself; a thin hairline by
          default that grows a small pill grip on hover/drag so it reads as
          grabbable without adding visual weight to the approved sidebar
          design. Arrow keys nudge it too once focused, as a keyboard
          fallback for the same gesture. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize chat sidebar"
        aria-valuenow={Math.round(width)}
        aria-valuemin={CHAT_SIDEBAR_MIN_WIDTH}
        aria-valuemax={CHAT_SIDEBAR_MAX_WIDTH}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            adjustWidth(-16);
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            adjustWidth(16);
          }
        }}
        className="group absolute top-0 -right-1.5 z-10 hidden h-full w-3 cursor-col-resize touch-none items-center justify-center focus:outline-none lg:flex"
      >
        <span
          className={cn(
            'h-full w-px bg-transparent transition-colors group-hover:bg-primary/40 group-focus-visible:bg-primary/40',
            isDragging && 'bg-primary/60',
          )}
        />
        <span
          className={cn(
            'absolute h-9 w-1 rounded-full bg-gray-300 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 dark:bg-gray-600',
            isDragging && 'bg-primary opacity-100',
          )}
        />
      </div>
    </div>
  );
};

export default ChatNavColumn;
