import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import { getContactDetail } from '@/services/api';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  addInboxApiConversationLabel,
  assignInboxApiConversationAgent,
  assignInboxApiConversationTeam,
  createInboxApiMessage,
  deleteInboxApiConversation,
  deleteInboxApiMessage,
  getInboxApiConversationMessages,
  getInboxApiConversationParticipants,
  getInboxApiConversationById,
  getInboxApiConversations,
  searchInboxApiMessages,
  markInboxApiConversationSeen,
  markInboxApiConversationUnread,
  toggleInboxApiConversationTyping,
  removeInboxApiConversationLabel,
  setInboxApiConversationParticipants,
  translateInboxApiMessage,
  updateInboxApiConversationCustomAttributes,
  updateInboxApiConversationPriority,
  updateInboxApiConversationStatus,
  type CreateInboxApiMessagePayload,
  type InboxApiConversationListParams,
  type InboxApiInbox,
} from '@/services/api/inbox-api';
import {
  agentDisplayName,
  inboxIdsForChannelSelection,
  mapConversation,
  mapMessage,
} from '@/lib/messenger/inbox-mappers';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useUser } from '@/hooks/use-user';
import type { ChatNavChannelItem, ChatNavSelection } from '@/interfaces/chat-nav-interface';
import type {
  Conversation,
  ConversationAssignee,
  ConversationContact,
  ConversationMessage,
  ConversationPriority,
  ConversationStatus,
} from '@/interfaces/conversation-interface';

/** 'all' is a pseudo-status (bypasses the status filter entirely) layered
 * on top of the real ConversationStatus values — matches Chatwoot's own
 * Status dropdown (Open/Pending/Resolved/Snoozed/All). */
export type StatusFilter = ConversationStatus | 'all';

export const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'snoozed', label: 'Snoozed' },
  { value: 'all', label: 'All' },
];

/** Same four real statuses, without the list header's 'all' pseudo-value —
 * this is what the Conversation Workspace's own Resolve control offers,
 * since a single open conversation always has exactly one real status. */
export const CONVERSATION_STATUS_OPTIONS: { value: ConversationStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'snoozed', label: 'Snoozed' },
];

export type AssigneeTab = 'mine' | 'unassigned' | 'all';

export type SortOrder =
  | 'last_activity_newest'
  | 'last_activity_oldest'
  | 'created_newest'
  | 'created_oldest'
  | 'priority_highest'
  | 'priority_lowest';

export const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: 'last_activity_newest', label: 'Last activity: Newest first' },
  { value: 'last_activity_oldest', label: 'Last activity: Oldest first' },
  { value: 'created_newest', label: 'Created at: Newest first' },
  { value: 'created_oldest', label: 'Created at: Oldest first' },
  { value: 'priority_highest', label: 'Priority: Highest first' },
  { value: 'priority_lowest', label: 'Priority: Lowest first' },
];

const isStatusFilter = (value: unknown): value is StatusFilter =>
  STATUS_OPTIONS.some((opt) => opt.value === value);

const isSortOrder = (value: unknown): value is SortOrder =>
  SORT_OPTIONS.some((opt) => opt.value === value);

/** Persists the list's Status + Order-by choice across reloads, the same
 * way Chatwoot/Floatchat-web-app saves it into the logged-in user's
 * `ui_settings` (see ConversationBasicFilter.vue's `saveSelectedFilter` /
 * ChatList.vue's `setFiltersFromUISettings`) rather than resetting to
 * "Open" every time the page is reloaded. This app has no per-user
 * `ui_settings`-style profile field to piggyback on yet, so it's kept in
 * localStorage instead, namespaced to the signed-in user so switching
 * accounts in the same browser doesn't leak one user's filter into
 * another's. */
const CONVERSATION_LIST_FILTERS_STORAGE_KEY = 'floatchat.messenger.conversationListFilters';

type StoredConversationListFilters = {
  userUuid?: string;
  statusFilter?: StatusFilter;
  sortOrder?: SortOrder;
};

function readStoredConversationListFilters(): StoredConversationListFilters | null {
  try {
    const raw = window.localStorage.getItem(CONVERSATION_LIST_FILTERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredConversationListFilters) : null;
  } catch {
    // Private browsing, storage disabled, corrupted value, etc. -- fall back
    // to the defaults rather than throwing.
    return null;
  }
}

function writeStoredConversationListFilters(value: StoredConversationListFilters) {
  try {
    window.localStorage.setItem(CONVERSATION_LIST_FILTERS_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Best-effort only -- losing the saved filter is better than crashing
    // the list over a quota/availability error.
  }
}

/** Higher number = higher priority; null (no priority set) always sorts last
 * regardless of direction, same as Chatwoot. */
const PRIORITY_RANK: Record<Exclude<ConversationPriority, null>, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const compareBySortOrder = (a: Conversation, b: Conversation, sortOrder: SortOrder): number => {
  switch (sortOrder) {
    case 'last_activity_newest':
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    case 'last_activity_oldest':
      return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    case 'created_newest':
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    case 'created_oldest':
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    case 'priority_highest': {
      const rankA = a.priority ? PRIORITY_RANK[a.priority] : 0;
      const rankB = b.priority ? PRIORITY_RANK[b.priority] : 0;
      return rankB - rankA || new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    }
    case 'priority_lowest': {
      const rankA = a.priority ? PRIORITY_RANK[a.priority] : Number.POSITIVE_INFINITY;
      const rankB = b.priority ? PRIORITY_RANK[b.priority] : Number.POSITIVE_INFINITY;
      return rankA - rankB || new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    }
    default:
      return 0;
  }
};

const CHANNEL_SEARCH_LABEL: Record<Conversation['channel'], string> = {
  whatsapp: 'WhatsApp',
  website: 'Website',
  sms: 'SMS',
  rcs: 'RCS',
  email: 'Email',
  facebook: 'Facebook',
  instagram: 'Instagram',
  telegram: 'Telegram',
};

/** Unwraps default-api's POST /api/contact/detail response, which
 * proxies straight through to contact-api's own POST /contact/detail
 * (ContactController#detail -> ContactRepository#getDetail, returning
 * ContactRepository#serializeContactDetail's flattened shape) --
 * `res.data` is default-api's JSON body (axios already unwrapped the
 * HTTP response into `.data`), and `.data.result` is that flattened
 * contact underneath contact-api's own `{success, data}` envelope,
 * same convention every other contact-api response in this codebase
 * uses. Contact-handling gap-fix: this endpoint didn't exist at all on
 * contact-api before (a 404 on every call, hence the Contact panel's
 * "dummy data" look) -- see contact-api's ContactRepository#getDetail
 * header comment for the full story. Returns null on a 404 (contact
 * not found) or any other failure -- the Contact panel just shows the
 * conversation's bare contact_uuid-derived fallback in that case
 * rather than blowing up. */
function unwrapContact(res: any, fallbackUuid: string): ConversationContact | null {
  const c = res?.data?.data?.result;
  if (!c || typeof c !== 'object') return null;
  const location = [c.city, c.country].filter(Boolean).join(', ') || undefined;
  // Fix 2 (frontend side): if the contact was soft-deleted on the backend
  // (is_deleted: true), the backend now returns deleted: true in the result.
  // Append "(Deleted)" so agents see "John Doe (Deleted)" in the inbox
  // instead of just "John Doe" with no indication the record is gone.
  const rawName = c.name || c.phone || c.email || 'Unknown Contact';
  const displayName = c.deleted ? `${rawName} (Deleted)` : rawName;
  return {
    id: c.uuid || fallbackUuid,
    // No name on file (common for a brand-new phone-identified contact --
    // e.g. RCS/SMS/WhatsApp-Infobip inbound webhooks don't carry a profile
    // name the way Meta's native WhatsApp API or Telegram do -- see
    // InfobipWebhookProcessing#process_infobip_message! on the backend).
    // The phone number is still a real, useful identifier, so show that
    // instead of the generic 'Unknown Contact' placeholder whenever we
    // have one.
    name: displayName,
    identity: c.phone || c.email || undefined,
    email: c.email || undefined,
    phone: c.phone || undefined,
    company: c.company || undefined,
    location,
    tag: c.tag || 'STANDARD',
  };
}

/** Does this conversation belong to the sidebar's current selection? Only
 * handles the cases the server-side query (below) didn't already narrow —
 * a multi-inbox CHANNELS group (the index endpoint only takes one
 * inbox_id) and the "favorites" filter (no backend equivalent at all, see
 * lib/messenger/inbox-mappers.ts's mapConversation comment). */
function matchesClientOnlyScope(
  conversation: Conversation,
  selection: ChatNavSelection,
  channelInboxIds: string[] | null,
): boolean {
  if (selection.type === 'channel' && channelInboxIds) {
    return channelInboxIds.includes(conversation.channelInboxId ?? '');
  }
  if (selection.type === 'filter' && selection.id === 'favorites') {
    return Boolean(conversation.isFavorite);
  }
  return true;
}

/**
 * inbox-api-backed conversation list + workspace state — same public shape
 * as the mock hook it replaces (src/mock/messenger/conversations.ts is no
 * longer imported here) so every component under
 * src/pages/messenger/sidebar keeps working unchanged.
 *
 * The list, its filters/sort/search, selected conversation thread, and
 * agent reply/private-note composer use inbox-api (GET /api/conversations,
 * GET /api/conversations/:id/messages, plus GET /api/teams, /api/labels,
 * /api/inboxes surfaced via useChatNav for name lookups, and default-api's
 * existing /api/contact/detail for contact name/phone/email — inbox-api
 * itself only ever returns a contact_uuid, contacts are contact-api's
 * concern, see lib/messenger/inbox-mappers.ts).
 *
 * The Contact panel mutators (assignee/team/priority/labels/custom
 * attributes/participants) are real too — each is a small useMutation
 * that PATCHes/POSTs the matching Api::ConversationsController /
 * Api::Conversations::AssignmentsController / Api::Conversations::
 * ParticipantsController endpoint, with an optimistic localOverrides
 * entry for instant feedback that's discarded and refetched from the
 * server on failure rather than left to silently drift.
 * `updateConversationStatus` (PATCH /api/conversations/:id/status) is the
 * same shape, backing the message thread header's Resolve control -- see
 * ../../pages/messenger/sidebar/conversation-workspace/message-thread.tsx.
 */
export function useConversationList(
  selection: ChatNavSelection,
  channels: ChatNavChannelItem[],
  inboxes: InboxApiInbox[],
) {
  const queryClient = useQueryClient();
  const directory = useUsersDirectory();
  const { user: currentUser } = useUser();
  const currentUserUuid: string | undefined = currentUser?.uuid;

  const [assigneeTab, setAssigneeTab] = useState<AssigneeTab>('all');

  // Lazy initializers run once, synchronously, on this hook's first mount —
  // `currentUserUuid` above is already resolved by then (or undefined, on a
  // very first paint before the user context hydrates; in that case we just
  // fall back to the global-slot defaults below rather than gating on it).
  const [statusFilter, setStatusFilterState] = useState<StatusFilter>(() => {
    const stored = readStoredConversationListFilters();
    if (!stored || (stored.userUuid && stored.userUuid !== currentUserUuid)) return 'open';
    return isStatusFilter(stored.statusFilter) ? stored.statusFilter : 'open';
  });
  const [sortOrder, setSortOrderState] = useState<SortOrder>(() => {
    const stored = readStoredConversationListFilters();
    if (!stored || (stored.userUuid && stored.userUuid !== currentUserUuid)) {
      return 'last_activity_newest';
    }
    return isSortOrder(stored.sortOrder) ? stored.sortOrder : 'last_activity_newest';
  });

  const setStatusFilter = useCallback(
    (status: StatusFilter) => {
      setStatusFilterState(status);
      writeStoredConversationListFilters({ userUuid: currentUserUuid, statusFilter: status, sortOrder });
    },
    [currentUserUuid, sortOrder],
  );

  const setSortOrder = useCallback(
    (order: SortOrder) => {
      setSortOrderState(order);
      writeStoredConversationListFilters({ userUuid: currentUserUuid, statusFilter, sortOrder: order });
    },
    [currentUserUuid, statusFilter],
  );

  const [search, setSearch] = useState('');
  // Debounced so every keystroke doesn't refire the conversations query --
  // this now also drives listParams.q below (inbox-api's real
  // apply_free_text_search, ILIKE against ALL of a conversation's
  // messages.content, not just its last one). Search used to be purely
  // client-side over `scoped`'s already-fetched page, matching only
  // contact.name/lastMessage/channel label -- a query that only appeared
  // in an earlier message (not the last one) or wasn't in the currently
  // loaded page never matched at all. See the `conversations` useMemo
  // below for how this replaces that local text filter once a search is
  // active.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);

  // Session-local overlay for the mutators below — see this hook's own
  // header comment. Keyed by conversation id; merged onto the fetched/
  // mapped conversation at render time, never sent anywhere.
  const [localOverrides, setLocalOverrides] = useState<Record<string, Partial<Conversation>>>({});
  const [localMessages, setLocalMessages] = useState<Record<string, ConversationMessage[]>>({});
  const allConversationsRef = useRef<Conversation[]>([]);

  // Conversations that changed status (resolved/reopened/snoozed/pending)
  // while they were visible in the current list are kept in view ("pinned")
  // even though the server-side status filter no longer matches them, so a
  // conversation doesn't vanish out from under the agent the instant they
  // act on it -- mirrors Chatwoot/Floatchat-web-app's ChatList.vue (its
  // `pinnedConversationIds` / `pinnedExtraConversations`). Refs (not state)
  // because they're mutated imperatively from the status mutator below;
  // `pinnedVersion` is bumped alongside every mutation purely to give
  // `allConversations` a reactive dependency to key off. Pins are cleared
  // whenever the agent changes what they're looking at (status filter,
  // assignee tab, or the sidebar selection) or the hook remounts.
  const pinnedConversationIds = useRef<Set<string>>(new Set());
  const pinnedSnapshots = useRef<Map<string, Conversation>>(new Map());
  const [pinnedVersion, setPinnedVersion] = useState(0);

  const clearPinnedConversations = useCallback(() => {
    if (pinnedConversationIds.current.size === 0) return;
    pinnedConversationIds.current = new Set();
    pinnedSnapshots.current = new Map();
    setPinnedVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    clearPinnedConversations();
    // Depend on the selection's primitive fields, not the `selection`
    // object itself -- the parent doesn't guarantee it's memoized, and an
    // identity change on every render would clear pins far too eagerly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, assigneeTab, selection.type, selection.id]);

  const resolvedChannelInboxIds = useMemo(() => {
    if (selection.type !== 'channel') return null;
    return inboxIdsForChannelSelection(channels, selection.id);
  }, [channels, selection]);

  const singleInboxId =
    resolvedChannelInboxIds && resolvedChannelInboxIds.length === 1
      ? resolvedChannelInboxIds[0]
      : undefined;

  // Bug fix (user report, 2026-09-16): "Mine"/"Unassigned" used to be a
  // purely client-side `.filter()` over whatever page of conversations
  // the (unfiltered-by-assignee) query happened to return -- with the
  // backend's DEFAULT_PAGE_SIZE = 25 and no assignee scoping sent at
  // all, a conversation that was genuinely just assigned to the current
  // agent simply might not be in that first page (e.g. it wasn't the
  // most recently active one), so it silently never showed up under
  // Mine even though it really was assigned. Api::ConversationsController
  // already has a real `assignee_type` param (`me`/`unassigned`/
  // `assigned`, see #apply_assignee_filters) -- this was just never
  // sent. Sending it means the *fetched page itself* is correctly
  // scoped, same as every other filter here, instead of hoping the
  // right conversation happens to land in an unscoped page.
  const assigneeTypeParam = assigneeTab === 'mine' ? 'me' : assigneeTab === 'unassigned' ? 'unassigned' : undefined;

  const listParams: InboxApiConversationListParams = useMemo(
    () => ({
      status: statusFilter === 'all' ? undefined : statusFilter,
      team_id: selection.type === 'team' ? selection.id : undefined,
      inbox_id: singleInboxId,
      mentioned: selection.type === 'filter' && selection.id === 'mentions' ? true : undefined,
      assignee_type: assigneeTypeParam,
      // Labels section fix (same report -- "all other in secondary bar
      // behaves like filters"): selecting a label used to just highlight
      // the sidebar row with no effect on the list at all -- inbox-api's
      // #index now supports label_id (see apply_label_filter on the
      // backend), this just wires it up.
      label_id: selection.type === 'label' ? selection.id : undefined,
      // Removed `q: debouncedSearch` so `conversations` fetches the normal list
      // and we can filter by contact name client-side below. The message text
      // search is handled entirely by `messageSearchQuery` now.
    }),
    [statusFilter, selection, singleInboxId, assigneeTypeParam],
  );

  const conversationsQuery = useQuery({
    queryKey: ['inbox-api', 'conversations', listParams],
    queryFn: () => getInboxApiConversations(listParams),
    // Safety net only -- the socket listener below is the real-time path.
    // Keeps the list from going stale forever if the socket drops or
    // inbox-api's NATS publishing is misconfigured.
    refetchInterval: 30000,
    // listParams.q (debouncedSearch) changing the query key mid-typing
    // used to make this whole query go from "has data" to "loading, no
    // data" for a beat on every debounce tick -- `scoped`/`conversations`
    // would empty out and the list would visibly reflow/flash while the
    // agent was still typing, which read as the search "interrupting"
    // them. Keeping the previous page's data on screen until the new one
    // resolves removes that flash entirely; the search input's own focus
    // was never actually lost (nothing here remounts it), but this stops
    // the distracting flicker that made it feel that way.
    placeholderData: keepPreviousData,
  });

  // The search box's "Messages" group -- see searchInboxApiMessages'
  // own comment for why this is a separate query from conversationsQuery
  // above rather than trying to derive it from the same data (that query
  // returns matching CONVERSATIONS, this one the matching MESSAGES
  // themselves, which is what actually lets the UI show a "Bot wrote:
  // ..." style result row instead of just narrowing the conversation
  // list). Only enabled once there's something to search for, and only
  // fires on the debounced value, same as listParams.q above.
  const messageSearchQuery = useQuery({
    queryKey: ['inbox-api', 'message-search', debouncedSearch],
    queryFn: () => searchInboxApiMessages(debouncedSearch),
    enabled: Boolean(debouncedSearch),
    placeholderData: keepPreviousData,
  });
  const messageSearchResults = debouncedSearch ? (messageSearchQuery.data?.data?.data ?? []) : [];

  // Real-time: inbox-api publishes every conversation/message change as an
  // 'omni-channel' socket event (EventPublisher -> NATS -> socket-api ->
  // company room). The legacy WhatsApp/FB/IG/Telegram sidebars already
  // react to it; this list never did, so new conversations and messages
  // only showed up after a manual page refresh. Refetch on each event.
  const { omniChannelData } = useSocketEvents();
  useEffect(() => {
    if (omniChannelData?.action === 'contact.updated' && omniChannelData?.contact?._id) {
      queryClient.invalidateQueries({ queryKey: ['contact-detail', omniChannelData.contact._id] });
      // Don't return early; if the event also has omni_details for some reason, let it invalidate conversations too.
    }

    if (!omniChannelData?.omni_details) return;
    queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
    if (selectedConversationId) {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'messages', selectedConversationId] });
    }
  }, [omniChannelData, queryClient, selectedConversationId]);

  const rawConversations = conversationsQuery.data?.data?.data ?? [];
  const meta = conversationsQuery.data?.data?.meta;

  const inboxById = useMemo(() => {
    const map = new Map<number, InboxApiInbox>();
    inboxes.forEach((inbox) => map.set(inbox.id, inbox));
    return map;
  }, [inboxes]);

  const distinctContactUuids = useMemo(
    () =>
      Array.from(new Set(rawConversations.map((c) => c.contact_uuid).filter(Boolean)))
        .filter((uuid) => /^[0-9a-fA-F]{24}$/.test(uuid as string)) as string[],
    [rawConversations],
  );

  const contactQueries = useQueries({
    queries: distinctContactUuids.map((uuid) => ({
      queryKey: ['contact-detail', uuid],
      queryFn: () => getContactDetail({ contact_uuid: uuid }, { hideToastOnError: true }),
      retry: false,
      staleTime: 5 * 60_000, // contact details change rarely; avoid refetching per conversation-list re-render
    })),
  });

  const contactByUuid = useMemo(() => {
    const map = new Map<string, ConversationContact | null>();
    distinctContactUuids.forEach((uuid, index) => {
      const result = contactQueries[index];
      map.set(uuid, result?.data ? unwrapContact(result.data, uuid) : null);
    });
    return map;
  }, [distinctContactUuids, contactQueries]);

  const allConversations = useMemo<Conversation[]>(() => {
    const mapped = rawConversations.map((raw) => {
      const inbox = inboxById.get(raw.inbox_id);
      const conversation = mapConversation({
        raw,
        inboxChannelType: inbox?.channel_type,
        inboxChannelMedium: inbox?.channel?.medium,
        inboxId: String(raw.inbox_id),
        contact: raw.contact_uuid ? (contactByUuid.get(raw.contact_uuid) ?? null) : null,
        assigneeName: agentDisplayName(raw.assignee_uuid, directory.users),
      });
      const override = localOverrides[conversation.id];
      const messages = localMessages[conversation.id] ?? conversation.messages;
      return override ? { ...conversation, ...override, messages } : { ...conversation, messages };
    });

    // A pinned conversation (see the pinning block above) that the server
    // no longer returns -- because its status was just changed and a
    // refetch dropped it from this status-filtered query -- gets re-added
    // here from its last known snapshot, with the same override/messages
    // overlay applied as any other conversation. If it's still naturally
    // present (e.g. the filter is "All") we leave the live copy alone
    // rather than shadow it with a stale one.
    if (pinnedConversationIds.current.size === 0) return mapped;

    const mappedIds = new Set(mapped.map((c) => c.id));
    const pinnedExtras: Conversation[] = [];
    pinnedConversationIds.current.forEach((id) => {
      if (mappedIds.has(id)) return;
      const snapshot = pinnedSnapshots.current.get(id);
      if (!snapshot) return;
      const override = localOverrides[id];
      const messages = localMessages[id] ?? snapshot.messages;
      pinnedExtras.push(override ? { ...snapshot, ...override, messages } : { ...snapshot, messages });
    });

    return pinnedExtras.length ? [...mapped, ...pinnedExtras] : mapped;
  }, [
    rawConversations,
    inboxById,
    contactByUuid,
    directory.users,
    localOverrides,
    localMessages,
    pinnedVersion,
  ]);

  allConversationsRef.current = allConversations;

  const scoped = useMemo(
    () =>
      allConversations.filter((conversation) =>
        matchesClientOnlyScope(conversation, selection, resolvedChannelInboxIds),
      ),
    [allConversations, selection, resolvedChannelInboxIds],
  );

  const assigneeCounts = useMemo(
    () => ({
      mine: meta?.mine_count ?? 0,
      unassigned: meta?.unassigned_count ?? 0,
      all: meta?.all_count ?? scoped.length,
    }),
    [meta, scoped.length],
  );

  // assigneeTab (Mine/Unassigned/All) is now enforced server-side via
  // `assignee_type` in listParams above -- `scoped` already only
  // contains conversations that match. Text search is now server-side
  // too (listParams.q -> inbox-api's real apply_free_text_search, which
  // ILIKE-matches a conversation's ENTIRE message history, not just its
  // last message), so `scoped` is already correctly narrowed by the time
  // this runs -- once debouncedSearch is live, re-filtering here by
  // contact.name/lastMessage/channel would wrongly drop a real match
  // whose hit was in an earlier message. The same three-field check is
  // kept only as a same-page fallback while `search` has outrun
  // `debouncedSearch` mid-keystroke, so the list doesn't look like it
  // "reset" for the ~300ms before the debounced server query lands.
  const conversations = useMemo(() => {
    const query = search.trim().toLowerCase();

    return scoped
      .filter((conversation) => {
        // A blocked contact's conversation is noise in every status view
        // except "All" -- it's neither actionable in Open/Pending nor a
        // real resolution in Resolved/Snoozed. Only the unfiltered "All"
        // status view is meant to still surface it (with the Blocked
        // badge in ConversationItem making its state obvious there).
        if (statusFilter !== 'all' && conversation.contact.tag === 'BLOCK') return false;
        if (!query) return true;
        return (
          conversation.contact.name.toLowerCase().includes(query) ||
          conversation.lastMessage.toLowerCase().includes(query) ||
          CHANNEL_SEARCH_LABEL[conversation.channel].toLowerCase().includes(query)
        );
      })
      .sort((a, b) => compareBySortOrder(a, b, sortOrder));
  }, [scoped, search, debouncedSearch, sortOrder, statusFilter]);

  const selectedConversationInList = useMemo(
    () => allConversations.find((c) => c.id === selectedConversationId) ?? null,
    [allConversations, selectedConversationId],
  );

  // When the selected conversation isn't in the current filtered list (e.g.
  // it was opened from a message-search result with a different status or
  // assignee), fetch it individually so the workspace can still open it.
  const singleConversationQuery = useQuery({
    queryKey: ['inbox-api', 'conversation', selectedConversationId],
    queryFn: () => getInboxApiConversationById(selectedConversationId as string),
    enabled: Boolean(selectedConversationId) && !selectedConversationInList,
    staleTime: 30000,
  });

  const selectedConversation = useMemo(() => {
    if (selectedConversationInList) return selectedConversationInList;
    const raw = singleConversationQuery.data?.data?.data;
    if (!raw) return null;
    const inbox = inboxById.get(raw.inbox_id);
    const conversation = mapConversation({
      raw,
      inboxChannelType: inbox?.channel_type,
      inboxChannelMedium: inbox?.channel?.medium,
      inboxId: String(raw.inbox_id),
      contact: raw.contact_uuid ? (contactByUuid.get(raw.contact_uuid) ?? null) : null,
      assigneeName: agentDisplayName(raw.assignee_uuid, directory.users),
    });
    const override = localOverrides[conversation.id];
    const messages = localMessages[conversation.id] ?? conversation.messages;
    return override ? { ...conversation, ...override, messages } : { ...conversation, messages };
  }, [selectedConversationInList, singleConversationQuery.data, inboxById, contactByUuid, directory.users, localOverrides, localMessages]);

  // The blocked-contact filter above hides the row from `conversations`,
  // but `selectedConversation` reads off `allConversations` (unfiltered)
  // so it doesn't just disappear mid-read if it happens to already be
  // open when Block Contact is used. Once it drops out of the visible
  // list, though, the workspace panel shouldn't keep showing it -- close
  // it the same way switching status/assignee filters already does.
  useEffect(() => {
    if (!selectedConversationId) return;
    if (statusFilter === 'all') return;
    if (selectedConversation?.contact.tag === 'BLOCK') {
      setSelectedConversationId(null);
    }
  }, [selectedConversationId, selectedConversation, statusFilter]);

  // Fetched once a conversation is opened, then polled while it stays
  // open — the list itself never needs a full thread, just the summary
  // fields above. Polling (same 4s/5s cadence the other messenger message
  // queries already use — see website-content.tsx/captain-content.tsx and
  // the sidebar list queries) is what actually keeps each message's
  // sent/delivered/read status (see message-thread.tsx's ReadReceipt) up
  // to date: those transitions land on the backend asynchronously via the
  // channel provider's own delivery/read webhooks, well after the initial
  // fetch/send, and without a refetch here every outgoing message stayed
  // frozen at whatever status it had the moment it was first loaded —
  // almost always just 'sent' (single tick) — until the conversation was
  // closed and reopened.
  const messagesQuery = useQuery({
    queryKey: ['inbox-api', 'messages', selectedConversationId],
    queryFn: () => getInboxApiConversationMessages(selectedConversationId as string),
    enabled: Boolean(selectedConversationId),
    refetchInterval: 4000,
  });

  // "Mark as read": opening a conversation used to only change local
  // selection state — it never told the backend the agent had seen it,
  // so unreadCount (mapConversation, sourced from Conversation#unread_count
  // — itself computed from agent_last_seen_at) stayed stuck at whatever it
  // was when the list last loaded, even for the conversation on screen
  // right now. Two parts: an immediate optimistic local override so the
  // badge clears the instant the conversation opens (same overlay pattern
  // updateConversationAssignee/Team/Priority/Labels already use below),
  // plus the real update_last_seen call so the server's own watermark
  // actually moves and a later refetch doesn't resurrect the old count.
  useEffect(() => {
    if (!selectedConversationId) return;

    setLocalOverrides((prev) =>
      prev[selectedConversationId]?.unreadCount === 0
        ? prev
        : {
            ...prev,
            [selectedConversationId]: { ...prev[selectedConversationId], unreadCount: 0 },
          },
    );

    markInboxApiConversationSeen(selectedConversationId)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
      })
      .catch(() => {
        // Best-effort — viewing the conversation shouldn't hinge on this
        // call succeeding, and the optimistic override above already
        // cleared the badge regardless.
      });
  }, [selectedConversationId, queryClient]);

  // Typing indicator -- POST .../toggle_typing_status (see
  // EventPublisher#conversation_typing on the backend and this file's
  // `toggleInboxApiConversationTyping` import). Fire-and-forget, same
  // best-effort shape as markInboxApiConversationSeen just above: a
  // failed typing ping is invisible to the agent either way (there's
  // nothing to roll back and no cache to invalidate), so it's not worth
  // surfacing a toast over. The composer (message-thread.tsx) owns its
  // own debounce/idle-timeout around when to call this -- this is just
  // the network call itself.
  const sendTypingStatus = useCallback((conversationId: string, isTyping: boolean) => {
    toggleInboxApiConversationTyping(conversationId, isTyping ? 'on' : 'off').catch(() => {
      // Best-effort -- see header comment above.
    });
  }, []);

  const selectedConversationWithMessages = useMemo(() => {
    if (!selectedConversation) return null;
    const fetchedRaw = messagesQuery.data?.data?.data;
    if (!fetchedRaw) return selectedConversation;
    const mapped = fetchedRaw.map((m) =>
      mapMessage(
        m,
        m.sender_type === 'agent' ? agentDisplayName(m.sender_uuid, directory.users) : undefined,
      ),
    );
    const local = localMessages[selectedConversation.id] ?? [];
    // Chronological merge, not append -- local (Poll/Schedule system
    // notices, see appendMessage's own comment) used to always be
    // concatenated AFTER every real/mapped message regardless of when
    // either was actually sent. A poll sent first, then a real reply
    // sent after it, both rendered in the wrong order: the poll always
    // last, and anything sent after it always appearing before it,
    // because `mapped` unconditionally preceded `local` here. Sorting
    // the merged list by timestamp fixes both directions at once.
    const merged = [...mapped, ...local].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );
    return { ...selectedConversation, messages: merged };
  }, [selectedConversation, messagesQuery.data, directory.users, localMessages]);

  // Session-local echo only — used by the composer's still-mock actions
  // (Poll/Schedule system notices — see message-thread.tsx's
  // sendSystemNotice) that don't have a real backend counterpart to POST
  // to. The real Reply/Private Note send path is #sendMessage below.
  const appendMessage = useCallback((conversationId: string, message: ConversationMessage) => {
    setLocalMessages((prev) => ({
      ...prev,
      [conversationId]: [...(prev[conversationId] ?? []), message],
    }));
    if (message.kind === 'message') {
      setLocalOverrides((prev) => ({
        ...prev,
        [conversationId]: {
          ...prev[conversationId],
          lastMessage: message.text,
          timestamp: message.timestamp,
        },
      }));
    }
  }, []);

  // Real send path — POST /api/conversations/:id/messages
  // (Api::Conversations::MessagesController#create). No optimistic local
  // echo on purpose: the composer disables Send while this is in flight
  // (see message-thread.tsx's handleSend) and, on success, invalidates
  // both this conversation's messages query and the conversation list
  // query below, so the real persisted message (real id/timestamp/status,
  // and — for a channel with deliver_to_channel! — whatever status the
  // outbound send actually lands in) comes back from the server rather
  // than a client-guessed stand-in. `private: true` is a Private Note
  // send; the backend's own private-message guard
  // (deliver_to_channel!'s `return if message.private?`) is what actually
  // keeps a note from being pushed to the provider — this call doesn't
  // need to know the difference beyond that one flag.
  const sendMessageMutation = useMutation({
    mutationFn: ({
      conversationId,
      payload,
      files,
    }: {
      conversationId: string;
      payload: CreateInboxApiMessagePayload;
      files?: File[];
    }) => createInboxApiMessage(conversationId, payload, files),
    onSuccess: (_data, { conversationId }) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'messages', conversationId] });
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
    },
  });

  // `files` (Phase 3) — real File objects from the composer's Attach
  // button / voice recorder, sent as multipart when present (see
  // createInboxApiMessage). Undefined/empty means a plain text-or-note
  // send, same JSON request as before Phase 3 existed.
  const sendMessage = useCallback(
    (conversationId: string, payload: CreateInboxApiMessagePayload, files?: File[]) =>
      sendMessageMutation.mutateAsync({ conversationId, payload, files }),
    [sendMessageMutation],
  );

  // Message Context Menu (gap-audit: Floatchat-web-app's
  // MessageContextMenu.vue) — DELETE .../messages/:id, a soft delete on
  // the backend (see deleteInboxApiMessage's own doc comment). Invalidates
  // the messages query so the thread re-renders the now-`deleted` row
  // (mapMessage's `deleted` flag) instead of needing a bespoke local
  // overlay — a delete has no other field to optimistically predict
  // ahead of the server's own DELETED_CONTENT text.
  const deleteMessageMutation = useMutation({
    mutationFn: ({ conversationId, messageId }: { conversationId: string; messageId: string }) =>
      deleteInboxApiMessage(conversationId, messageId),
    onSuccess: (_data, { conversationId }) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'messages', conversationId] });
    },
    onError: () => handleAlert({ type: 'error', text: 'Failed to delete the message. Please try again.' }),
  });

  const deleteMessage = useCallback(
    (conversationId: string, messageId: string) =>
      deleteMessageMutation.mutateAsync({ conversationId, messageId }),
    [deleteMessageMutation],
  );

  // "More actions" > Delete Conversation (gap-audit: Floatchat-web-app's
  // ChatList.vue deleteConversationDialogRef/deleteConversation) -- a real
  // hard DELETE, admin-gated server-side (see
  // deleteInboxApiConversation's own doc comment). Unlike deleteMessage
  // above there's no row left to re-render as "deleted": on success this
  // clears the selection so the workspace falls back to the empty/list
  // view (ConversationWorkspaceInner returns null once
  // list.selectedConversation is gone) and invalidates the conversations
  // list query so the now-gone row drops out of the Conversation List on
  // its next render, the same query key updateConversationStatus's own
  // mutation already invalidates elsewhere in this hook.
  const deleteConversationMutation = useMutation({
    mutationFn: (conversationId: string) => deleteInboxApiConversation(conversationId),
    onSuccess: (_data, conversationId) => {
      setSelectedConversationId((prev) => (prev === conversationId ? null : prev));
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
    },
    onError: () => handleAlert({ type: 'error', text: 'Failed to delete the conversation. Please try again.' }),
  });

  const deleteConversation = useCallback(
    (conversationId: string) => deleteConversationMutation.mutateAsync(conversationId),
    [deleteConversationMutation],
  );

  // POST .../messages/:id/translate — see translateInboxApiMessage's own
  // doc comment. The response already carries `translated_content`
  // directly (no refetch needed for the caller to show it immediately),
  // but this still invalidates the messages query in the background so
  // the now-server-cached translation (content_attributes.translations)
  // survives a conversation close/reopen without a second API call.
  const translateMessageMutation = useMutation({
    mutationFn: ({
      conversationId,
      messageId,
      targetLanguage,
    }: {
      conversationId: string;
      messageId: string;
      targetLanguage: string;
    }) => translateInboxApiMessage(conversationId, messageId, targetLanguage),
    onSuccess: (_data, { conversationId }) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'messages', conversationId] });
    },
  });

  const translateMessage = useCallback(
    (conversationId: string, messageId: string, targetLanguage: string) =>
      translateMessageMutation.mutateAsync({ conversationId, messageId, targetLanguage }),
    [translateMessageMutation],
  );

  // Real mutators below — each optimistically overlays the change (same
  // localOverrides mechanism the "mark as read" effect above uses) so the
  // Contact panel reflects the click instantly, then fires the actual
  // inbox-api call. On failure the optimistic overlay is discarded and the
  // list is refetched, so the UI snaps back to whatever the server
  // actually has rather than silently drifting from it — matching this
  // app's existing "no global error toast, but never lie about persisted
  // state" convention (see inbox-axios.tsx's own header comment).
  const revertOverride = useCallback(
    (conversationId: string, message: string) => {
      setLocalOverrides((prev) => {
        const { [conversationId]: _discard, ...rest } = prev;
        return rest;
      });
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
      handleAlert({ type: 'error', text: message });
    },
    [queryClient],
  );

  // Drops this conversation's *entire* optimistic overlay once a mutation
  // has actually succeeded, rather than leaving just-mutated fields
  // overlaid forever. This matters beyond tidiness: a save on the backend
  // can have side effects on fields THIS call never touched (e.g.
  // assigning a conversation to a team the current assignee isn't a
  // member of clears assignee_uuid server-side --
  // Conversation#ensure_assignee_is_from_team) that this hook has no way
  // to predict client-side. Awaiting the invalidation first means the
  // fresh server row is already in the query cache before the override
  // disappears, so the UI moves straight to the new real value instead of
  // flashing back through a stale cached one.
  const clearOverrideAfterSuccess = useCallback(
    async (conversationId: string) => {
      await queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
      setLocalOverrides((prev) => {
        if (!(conversationId in prev)) return prev;
        const { [conversationId]: _discard, ...rest } = prev;
        return rest;
      });
    },
    [queryClient],
  );

  // Same "clear the overlay, then react" shape as revertOverride above, but
  // for the success path: confirms the change actually persisted (via a
  // success toast) once the fresh server row has landed in the query cache,
  // rather than toasting immediately and risking a mismatch if the refetch
  // turns up something else (e.g. a team reassignment that also cleared the
  // assignee server-side -- see clearOverrideAfterSuccess's own comment).
  const resolveOverride = useCallback(
    async (conversationId: string, message: string) => {
      await clearOverrideAfterSuccess(conversationId);
      handleAlert({ type: 'success', text: message });
    },
    [clearOverrideAfterSuccess],
  );

  const assigneeMutation = useMutation({
    mutationFn: ({
      conversationId,
      assignee,
    }: {
      conversationId: string;
      assignee: ConversationAssignee | null;
    }) => assignInboxApiConversationAgent(conversationId, assignee?.id ?? null, assignee?.name),
    onError: (_err, { conversationId }) => revertOverride(conversationId, 'Failed to update assignee'),
    onSuccess: (_data, { conversationId }) => resolveOverride(conversationId, 'Assignee updated'),
  });

  const updateConversationAssignee = useCallback(
    (conversationId: string, assignee: ConversationAssignee | null) => {
      setLocalOverrides((prev) => ({
        ...prev,
        [conversationId]: { ...prev[conversationId], assignee },
      }));
      assigneeMutation.mutate({ conversationId, assignee });
    },
    [assigneeMutation],
  );

  const teamMutation = useMutation({
    mutationFn: ({ conversationId, team }: { conversationId: string; team: string | null }) =>
      assignInboxApiConversationTeam(conversationId, team),
    onError: (_err, { conversationId }) => revertOverride(conversationId, 'Failed to update team'),
    onSuccess: (_data, { conversationId }) => resolveOverride(conversationId, 'Team updated'),
  });

  const updateConversationTeam = useCallback(
    (conversationId: string, team: string | null) => {
      setLocalOverrides((prev) => ({ ...prev, [conversationId]: { ...prev[conversationId], team } }));
      teamMutation.mutate({ conversationId, team });
    },
    [teamMutation],
  );

  const priorityMutation = useMutation({
    mutationFn: ({
      conversationId,
      priority,
    }: {
      conversationId: string;
      priority: ConversationPriority;
    }) => updateInboxApiConversationPriority(conversationId, priority),
    onError: (_err, { conversationId }) => revertOverride(conversationId, 'Failed to update priority'),
    onSuccess: (_data, { conversationId }) => resolveOverride(conversationId, 'Priority updated'),
  });

  const updateConversationPriority = useCallback(
    (conversationId: string, priority: ConversationPriority) => {
      setLocalOverrides((prev) => ({
        ...prev,
        [conversationId]: { ...prev[conversationId], priority },
      }));
      priorityMutation.mutate({ conversationId, priority });
    },
    [priorityMutation],
  );

  // Conversation List context menu's "Mark as unread" -- the real inverse
  // of the mark-as-seen effect above (markInboxApiConversationSeen), not
  // just a client-side badge toggle: it rewinds the server's own
  // last-seen watermark (Api::ConversationsController#unread) so
  // Conversation#unread_count genuinely counts the last incoming message
  // again, surviving a refresh/re-fetch the way a purely local override
  // wouldn't. `unreadCount: 1` is an immediate optimistic value (the
  // exact count isn't knowable client-side without re-deriving it), then
  // the list refetch below replaces it with the server's real number.
  const unreadMutation = useMutation({
    mutationFn: (conversationId: string) => markInboxApiConversationUnread(conversationId),
    onError: (_err, conversationId) => revertOverride(conversationId, 'Failed to mark as unread'),
    onSuccess: (_data, conversationId) => {
      resolveOverride(conversationId, 'Marked as unread');
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'conversations'] });
    },
  });

  const markConversationUnread = useCallback(
    (conversationId: string) => {
      setLocalOverrides((prev) => ({
        ...prev,
        [conversationId]: { ...prev[conversationId], unreadCount: 1 },
      }));
      unreadMutation.mutate(conversationId);
    },
    [unreadMutation],
  );

  const statusMutation = useMutation({
    mutationFn: ({
      conversationId,
      status,
      snoozedUntil,
    }: {
      conversationId: string;
      status: ConversationStatus;
      snoozedUntil?: string | null;
    }) => updateInboxApiConversationStatus(conversationId, status, snoozedUntil),
    onError: (_err, { conversationId }) => revertOverride(conversationId, 'Failed to update status'),
    onSuccess: (_data, { conversationId }) => resolveOverride(conversationId, 'Conversation status updated'),
  });

  // snoozedUntil is only meaningful for status === 'snoozed' -- see
  // updateInboxApiConversationStatus's doc comment. The message-thread
  // header's Snooze submenu (lib/messenger/snooze-options.ts) is the one
  // real caller today.
  //
  // Pin the conversation (see the pinning block near the top of this hook)
  // *before* touching anything else, from its last-known full state in
  // `allConversationsRef` -- once the status override lands and the
  // subsequent `clearOverrideAfterSuccess` invalidation refetches the list
  // under the current status filter, this is the only place that snapshot
  // still exists. Without it the conversation would disappear the moment
  // the agent resolves/reopens/snoozes it, instead of staying in view until
  // they change filters, switch tabs, or navigate elsewhere.
  const updateConversationStatus = useCallback(
    (conversationId: string, status: ConversationStatus, snoozedUntil?: string | null) => {
      const current = allConversationsRef.current.find((c) => c.id === conversationId);
      if (current) {
        pinnedConversationIds.current.add(conversationId);
        // Snapshot with the new status already applied, not the pre-mutation
        // status -- clearOverrideAfterSuccess deletes the localOverrides entry
        // once the mutation resolves, so this snapshot (not the override) is
        // what the pinned-extras branch above falls back to. Snapshotting the
        // stale pre-mutation status here made the row flip back to "Open" a
        // few seconds after snoozing/resolving, once the override was cleared.
        pinnedSnapshots.current.set(conversationId, { ...current, status });
        setPinnedVersion((v) => v + 1);
      }

      setLocalOverrides((prev) => ({
        ...prev,
        [conversationId]: { ...prev[conversationId], status },
      }));
      statusMutation.mutate({ conversationId, status, snoozedUntil });
    },
    [statusMutation],
  );

  // Conversation Labels — one call per toggle (POST/DELETE .../labels/:label_id)
  // rather than a bulk "set the whole labels array" endpoint, since that's
  // all the backend offers (Api::ConversationsController#add_label/
  // #remove_label). The Contact panel calls whichever of these two matches
  // the checkbox it just toggled instead of recomputing a full array.
  const labelMutation = useMutation({
    mutationFn: ({
      conversationId,
      labelId,
      add,
    }: {
      conversationId: string;
      labelId: string;
      add: boolean;
    }) =>
      add
        ? addInboxApiConversationLabel(conversationId, labelId)
        : removeInboxApiConversationLabel(conversationId, labelId),
    onError: (_err, { conversationId }) => revertOverride(conversationId, 'Failed to update labels'),
    onSuccess: (_data, { conversationId }) => resolveOverride(conversationId, 'Labels updated'),
  });

  const addConversationLabel = useCallback(
    (conversationId: string, labelId: string) => {
      setLocalOverrides((prev) => {
        const current = prev[conversationId]?.labels ?? allConversationsRef.current.find((c) => c.id === conversationId)?.labels ?? [];
        return {
          ...prev,
          [conversationId]: { ...prev[conversationId], labels: Array.from(new Set([...current, labelId])) },
        };
      });
      labelMutation.mutate({ conversationId, labelId, add: true });
    },
    [labelMutation],
  );

  const removeConversationLabel = useCallback(
    (conversationId: string, labelId: string) => {
      setLocalOverrides((prev) => {
        const current = prev[conversationId]?.labels ?? allConversationsRef.current.find((c) => c.id === conversationId)?.labels ?? [];
        return {
          ...prev,
          [conversationId]: { ...prev[conversationId], labels: current.filter((id) => id !== labelId) },
        };
      });
      labelMutation.mutate({ conversationId, labelId, add: false });
    },
    [labelMutation],
  );

  // Conversation Attributes — free-form key/value pairs
  // (Api::ConversationsController#custom_attributes). The backend replaces
  // the whole hash on every call, so this always sends the complete
  // updated hash (current + the one changed key, or with a key removed),
  // never a partial patch — see the Contact panel's Conversation
  // Attributes section, which is the only caller.
  const customAttributesMutation = useMutation({
    mutationFn: ({
      conversationId,
      customAttributes,
    }: {
      conversationId: string;
      customAttributes: Record<string, string>;
    }) => updateInboxApiConversationCustomAttributes(conversationId, customAttributes),
    onError: (_err, { conversationId }) =>
      revertOverride(conversationId, 'Failed to update conversation attributes'),
    onSuccess: (_data, { conversationId }) => clearOverrideAfterSuccess(conversationId),
  });

  const updateConversationCustomAttributes = useCallback(
    (conversationId: string, customAttributes: Record<string, string>) => {
      setLocalOverrides((prev) => ({
        ...prev,
        [conversationId]: { ...prev[conversationId], customAttributes },
      }));
      customAttributesMutation.mutate({ conversationId, customAttributes });
    },
    [customAttributesMutation],
  );

  // Conversation Participants (watchers) — Api::Conversations::
  // ParticipantsController. Fetched lazily, only for whichever
  // conversation is actually open right now (same lazy-fetch boundary as
  // messagesQuery above), since the list/show payloads don't include
  // participants at all.
  const participantsQuery = useQuery({
    queryKey: ['inbox-api', 'participants', selectedConversationId],
    queryFn: () => getInboxApiConversationParticipants(selectedConversationId as string),
    enabled: Boolean(selectedConversationId),
  });

  const conversationParticipantUuids = participantsQuery.data?.data?.data ?? [];

  const participantsMutation = useMutation({
    mutationFn: ({ conversationId, userUuids }: { conversationId: string; userUuids: string[] }) =>
      setInboxApiConversationParticipants(conversationId, userUuids),
    onSuccess: (_data, { conversationId }) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'participants', conversationId] });
    },
    onError: (error: any) => {
      // Most common cause: the picked user isn't a member of this
      // conversation's inbox (ConversationParticipant#ensure_inbox_access
      // on the backend, rendered by Api::BaseController#handle_invalid_record
      // as { error: { message: "User uuid must have inbox access" } }).
      // ContactPanel's participant dropdown filters to actual inbox members
      // to avoid this in the first place, but "Watch this conversation"
      // (self as participant) has no such filter, so the current agent can
      // still hit this for an inbox they aren't a member of. The raw column-
      // error phrasing ("User uuid must have inbox access") reads like a
      // validation bug report, not something a user did wrong -- rephrase
      // that one case in plain language; keep the real message as a
      // fallback for any other failure reason.
      const rawMessage = error?.response?.data?.error?.message;
      const message = /inbox access/i.test(rawMessage || '')
        ? "You don't have access to this conversation's inbox, so you can't be added as a participant."
        : rawMessage;
      handleAlert({ type: 'error', text: message || 'Failed to update participants' });
    },
  });

  const setConversationParticipants = useCallback(
    (conversationId: string, userUuids: string[]) =>
      participantsMutation.mutateAsync({ conversationId, userUuids }),
    [participantsMutation],
  );

  return {
    conversations,
    isLoading: conversationsQuery.isLoading,
    isError: conversationsQuery.isError,
    assigneeCounts,
    assigneeTab,
    setAssigneeTab,
    statusFilter,
    setStatusFilter,
    sortOrder,
    setSortOrder,
    search,
    setSearch,
    debouncedSearch,
    messageSearchResults,
    isMessageSearchLoading: messageSearchQuery.isLoading,
    selectedConversationId,
    setSelectedConversationId,
    selectedConversation: selectedConversationWithMessages,
    isSelectedConversationLoading: messagesQuery.isLoading,
    updateConversationStatus,
    appendMessage,
    sendMessage,
    isSendingMessage: sendMessageMutation.isPending,
    deleteMessage,
    isDeletingMessage: deleteMessageMutation.isPending,
    deleteConversation,
    isDeletingConversation: deleteConversationMutation.isPending,
    translateMessage,
    isTranslatingMessage: translateMessageMutation.isPending,
    updateConversationAssignee,
    updateConversationTeam,
    updateConversationPriority,
    markConversationUnread,
    addConversationLabel,
    removeConversationLabel,
    updateConversationCustomAttributes,
    conversationParticipantUuids,
    isParticipantsLoading: participantsQuery.isLoading,
    setConversationParticipants,
    isSettingParticipants: participantsMutation.isPending,
    sendTypingStatus,
  };
}

export type ConversationListState = ReturnType<typeof useConversationList>;
