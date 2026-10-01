import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getInboxApiInboxes, getInboxApiLabels, getInboxApiTeams } from '@/services/api/inbox-api';
import { buildChatNavChannels, mapLabel, mapTeam } from '@/lib/messenger/inbox-mappers';
import { CONVERSATION_FILTERS, CHAT_NAV_CANNED_MESSAGES } from '@/mock/messenger/chat-nav';
import type {
  ChatNavSelection,
  ChatNavSelectionType,
  ConversationFilterItem,
} from '@/interfaces/chat-nav-interface';

const DEFAULT_SELECTION: ChatNavSelection = { type: 'filter', id: 'all' };

/**
 * Real, inbox-api-backed state for the Chat secondary sidebar's CHANNELS/
 * Teams/Labels sections — the local-only selection/expand/pin state stays
 * exactly as it was (nothing here calls a backend; it's pure UI state), but
 * `channels`/`teams`/`labels` now come from GET /api/inboxes, GET
 * /api/teams, and GET /api/labels instead of src/mock/messenger/chat-nav.ts.
 *
 * `conversationFilters` (All/Mentions/Participating/Unattended — see
 * src/mock/messenger/chat-nav.ts's own header comment for why Mine/
 * Unassigned/Favorites aren't in this set) stays a static array on
 * purpose — these rows are a fixed UI concept, not backend data. Every
 * row now actually filters (src/hooks/messenger/use-conversation-list.ts's
 * listParams), unlike before this pass. Per-row counts are still not
 * shown (the mock's illustrative numbers would be actively misleading) —
 * wiring real per-filter counts would mean either several extra list
 * requests just for badges, or reusing useConversationList's own meta
 * counts here, which only exist once a conversation list is also on
 * screen; left for a follow-up rather than guessed at.
 */
export function useChatNav() {
  const [pinned, setPinned] = useState(false);
  const [selection, setSelection] = useState<ChatNavSelection>(DEFAULT_SELECTION);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    channels: true,
    teams: true,
    labels: true,
    cannedMessages: true,
  });
  // Keyed by the real group id (the channel_type STI string, e.g.
  // 'Channel::WebWidget') and only ever holds explicit overrides — a
  // channel group with no entry here defaults to expanded (see
  // chat-nav/index.tsx's `isGroupExpanded`), so every channel type is
  // visible without an extra click, the same way Website already was.
  // (This used to default-seed 'website'/'whatsapp' keys that never
  // actually matched a real group id, which is why Email -- collapsed to
  // a flat row whenever it had exactly one inbox, see
  // buildChatNavChannels -- looked "stuck" even though the underlying
  // list was correct.)
  const [expandedChannelGroups, setExpandedChannelGroups] = useState<Record<string, boolean>>({});

  const select = (type: ChatNavSelectionType, id: string) => setSelection({ type, id });

  const isSelected = (type: ChatNavSelectionType, id: string) =>
    selection.type === type && selection.id === id;

  const toggleSection = (key: string) =>
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const toggleChannelGroup = (id: string) =>
    setExpandedChannelGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  const togglePinned = () => setPinned((prev) => !prev);

  const inboxesQuery = useQuery({
    queryKey: ['inbox-api', 'inboxes'],
    queryFn: () => getInboxApiInboxes(),
    select: (res) => res.data?.data ?? [],
  });

  const teamsQuery = useQuery({
    queryKey: ['inbox-api', 'teams'],
    queryFn: () => getInboxApiTeams(),
    select: (res) => res.data?.data ?? [],
  });

  const labelsQuery = useQuery({
    queryKey: ['inbox-api', 'labels'],
    queryFn: () => getInboxApiLabels(),
    select: (res) => res.data?.data ?? [],
  });

  const channels = useMemo(
    () => buildChatNavChannels(inboxesQuery.data ?? []),
    [inboxesQuery.data],
  );
  const teams = useMemo(() => (teamsQuery.data ?? []).map(mapTeam), [teamsQuery.data]);
  const labels = useMemo(() => (labelsQuery.data ?? []).map(mapLabel), [labelsQuery.data]);

  return useMemo(
    () => ({
      pinned,
      togglePinned,
      selection,
      select,
      isSelected,
      expandedSections,
      toggleSection,
      expandedChannelGroups,
      toggleChannelGroup,
      conversationFilters: CONVERSATION_FILTERS.map(
        ({ id, label, icon }): ConversationFilterItem => ({ id, label, icon }),
      ),
      channels,
      teams,
      labels,
      cannedMessages: CHAT_NAV_CANNED_MESSAGES,
      // Raw inbox rows, so useConversationList can resolve a CHANNELS
      // selection (a group id or a specific inbox id) to the real inbox
      // id(s) it needs for its own query — see
      // lib/messenger/inbox-mappers.ts's inboxIdsForChannelSelection.
      inboxes: inboxesQuery.data ?? [],
      isLoading: inboxesQuery.isLoading || teamsQuery.isLoading || labelsQuery.isLoading,
    }),
    [
      pinned,
      selection,
      expandedSections,
      expandedChannelGroups,
      channels,
      teams,
      labels,
      inboxesQuery.data,
      inboxesQuery.isLoading,
      teamsQuery.isLoading,
      labelsQuery.isLoading,
    ],
  );
}

export type ChatNavState = ReturnType<typeof useChatNav>;
