import { User } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ContactPanelToggleProps {
  /** Whether the Contact panel is currently open. Purely presentational
   * here -- the parent (ConversationWorkspaceInner) still owns the actual
   * open/closed state; this just decides which of the two positions/
   * tooltips to show and which action `onToggle` should perform. */
  isOpen: boolean;
  /** The Contact panel's *current* live width in px, from the same
   * useContactPanelWidth() instance the panel itself is rendered with
   * (lifted to the parent -- see ../conversation-workspace/index.tsx).
   * Only meaningful (and only read) while `isOpen` is true: it's what lets
   * this toggle track the panel's left edge live while the user drags the
   * resize handle, instead of sitting at a stale/initial position. */
  width: number;
  onToggle: () => void;
}

/**
 * Floating pill that opens/closes the Contact panel (./contact-panel.tsx).
 * Replaces the previous header icon: this sits *on* the boundary between
 * the message thread and the Contact panel instead of taking up space in
 * the conversation header, matching the reference screenshots.
 *
 * Positioning: absolutely positioned within the workspace's outer
 * `relative` flex row (../conversation-workspace/index.tsx). When the
 * panel is open, `right: width` places the pill's un-translated edge
 * exactly on the panel's left edge, and `translate-x-1/2` (shifting it by
 * half its own width) centers the pill ON that boundary line so it
 * visibly overlaps both sides, per the reference. When closed there's no
 * boundary to straddle, so it just sits a short inset from the
 * conversation's own right edge instead, fully visible.
 *
 * `width` is read from the *same* useContactPanelWidth() instance that
 * drives the panel itself (lifted to the shared parent), so dragging the
 * panel's resize handle moves this pill live -- its position is never
 * hard-coded to the initial/default width.
 */
const ContactPanelToggle = ({ isOpen, width, onToggle }: ContactPanelToggleProps) => (
  <button
    type="button"
    onClick={onToggle}
    title={isOpen ? 'Hide contact panel' : 'Show contact panel'}
    aria-pressed={isOpen}
    // Bug fix: this used to only render `lg:flex` (>=1024px) with no other
    // way to reach the Contact panel below that width -- since the panel
    // itself has no such gate (see ../conversation-workspace/index.tsx,
    // where it's shown purely off `isContactPanelOpen`) and starts closed
    // by default below 1440px (see ../conversation-workspace/index.tsx's
    // own initial state), a window under 1024px wide had no visible way to
    // ever open it. `width` is already clamped sensibly at any viewport
    // size (see use-contact-panel-width.ts), so this no longer needs an
    // `isDesktop` gate on either visibility or position.
    style={{ right: isOpen ? width : 12 }}
    className={cn(
      'absolute top-24 z-20 flex size-9 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-md transition-colors hover:border-primary/30 hover:text-primary dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400',
      isOpen && 'translate-x-1/2',
    )}
  >
    <User className="size-4" />
  </button>
);

export default ContactPanelToggle;
