/**
 * Domain types for the Chat page's secondary sidebar (Activity → Chat).
 * Phase 1: frontend + mock data only. Everything here is intentionally
 * data-driven (filters/channels/teams/labels are plain arrays) so the next
 * step can swap the mock hook (src/hooks/messenger/use-chat-nav.ts) for a
 * real API without touching the sidebar components.
 *
 * Note: the "CHANNELS" section modeled here is the existing channel
 * grouping *inside* the Chat sidebar — not the Activity → Channels page
 * (src/pages/channels). The two are unrelated mock data sets by design.
 */

export type ChatNavSelectionType = 'filter' | 'channel' | 'team' | 'label' | 'canned_message';

export interface ChatNavSelection {
  type: ChatNavSelectionType;
  id: string;
}

/** One of the top "Conversation filters" rows (All/Mentions/Participating/Unattended) — see src/mock/messenger/chat-nav.ts's CONVERSATION_FILTERS. */
export interface ConversationFilterItem {
  id: string;
  label: string;
  /** Icon name from src/assets/icons (IconType). */
  icon: string;
  count?: number;
}

/** One CHANNELS row. Website/WhatsApp nest sub-channels via `children`;
 * SMS/Calls/Email are flat. Any future channel type follows the same
 * shape, nested or not. */
export interface ChatNavChannelItem {
  id: string;
  label: string;
  /** Icon name from src/assets/icons (IconType). Sub-channel rows usually
   * omit this and rely on indentation instead. */
  icon?: string;
  count?: number;
  children?: ChatNavChannelItem[];
}

export interface ChatNavTeamItem {
  id: string;
  name: string;
  count?: number;
}

export interface ChatNavLabelItem {
  id: string;
  name: string;
  /** CSS color (hex) used for the label's swatch dot. */
  color: string;
  count?: number;
}

export interface ChatNavCannedMessageItem {
  id: string;
  name: string;
  count?: number;
}
