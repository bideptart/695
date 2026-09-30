import type { ChatNavCannedMessageItem } from '@/interfaces/chat-nav-interface';
import type {
  ChatNavChannelItem,
  ChatNavLabelItem,
  ChatNavTeamItem,
  ChatNavCannedMessageItem,
  ConversationFilterItem,
} from '@/interfaces/chat-nav-interface';

/**
 * Mock data for the Chat secondary sidebar (Activity → Chat). Counts are
 * illustrative only — nothing here is wired to real conversation data yet.
 */

// Filter fix (user report, 2026-09-16): this used to also list 'mine'/
// 'unassigned'/'favorites' rows here, duplicating the Conversation
// List's own Mine/Unassigned/All tab bar (src/pages/messenger/sidebar/
// conversation-list/index.tsx's ASSIGNEE_TABS) without ever actually
// being wired to filter anything themselves -- clicking them just
// highlighted the row. Floatchat-web-app's own left nav (Chatwoot's
// Sidebar.vue) doesn't have Mine/Unassigned rows at all for exactly
// this reason: assignee scope is the ChatTypeTabs segmented control's
// job, not the nav rail's -- see that file's own ASSIGNEE_TABS, now
// wired to send `assignee_type` (src/hooks/messenger/use-conversation-list.ts).
// 'favorites' is dropped rather than fixed -- there's no starred/
// favorite column on Conversation anywhere in this backend (see
// lib/messenger/inbox-mappers.ts's mapConversation comment), so it
// could never be made to actually filter without a new migration; a
// button that will always show an empty list isn't a filter.
// 'participating'/'unattended' are added in their place -- inbox-api's
// Api::ConversationsController#apply_conversation_type already fully
// supports both (?conversation_type=participating|unattended), they
// were just never surfaced anywhere in the UI.
export const CONVERSATION_FILTERS: ConversationFilterItem[] = [
  { id: 'all', label: 'All Conversations', icon: 'InboxIcon', count: 128 },
  { id: 'mentions', label: 'Mentions', icon: 'HashIcon', count: 3 },
  { id: 'participating', label: 'Participating', icon: 'EyeLine', count: 6 },
  { id: 'unattended', label: 'Unattended', icon: 'TimerIcon', count: 9 },
];

export const CHAT_NAV_CHANNELS: ChatNavChannelItem[] = [
  {
    id: 'website',
    label: 'Website',
    icon: 'GlobeIcon',
    children: [
      { id: 'website-new', label: 'New Website', count: 6 },
      { id: 'website-support', label: 'Support', count: 14 },
      { id: 'website-demo', label: 'Demo Website', count: 2 },
    ],
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    icon: 'WhatsappIcon',
    children: [
      { id: 'whatsapp-sms-waba', label: 'SMS WABA', count: 9 },
      { id: 'whatsapp-sales', label: 'Sales', count: 21 },
    ],
  },
  { id: 'sms', label: 'SMS', icon: 'ChatLine', count: 7 },
  { id: 'calls', label: 'Calls', icon: 'PhoneLine', count: 4 },
  { id: 'email', label: 'Email', icon: 'MailIcon', count: 11 },
];

export const CHAT_NAV_TEAMS: ChatNavTeamItem[] = [
  { id: 'support', name: 'Support', count: 18 },
  { id: 'sales', name: 'Sales', count: 9 },
  { id: 'billing', name: 'Billing', count: 3 },
];

export const CHAT_NAV_LABELS: ChatNavLabelItem[] = [
  { id: 'urgent', name: 'Urgent', color: '#EF4444', count: 5 },
  { id: 'demo', name: 'Demo', color: '#3B82F6', count: 8 },
  { id: 'integration', name: 'Integration', color: '#8B5CF6', count: 2 },
  { id: 'follow-up', name: 'Follow Up', color: '#F59E0B', count: 6 },
];

export const CHAT_NAV_CANNED_MESSAGES: ChatNavCannedMessageItem[] = [
  { id: 'greeting', name: 'Greeting', count: 12 },
  { id: 'goodbye', name: 'Goodbye', count: 5 },
  { id: 'pricing', name: 'Pricing Info', count: 23 },
];
