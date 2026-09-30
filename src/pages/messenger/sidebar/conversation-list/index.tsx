import { useEffect, useRef, useState } from 'react';
import moment from 'moment';
import { SquarePen, X } from 'lucide-react';
import { Icon } from '@/assets/icons/icon';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  STATUS_OPTIONS,
  type AssigneeTab,
  type ConversationListState,
} from '@/hooks/messenger/use-conversation-list';
import ConversationItem from './conversation-item';
import ConversationContextMenu, {
  type ConversationContextMenuTarget,
} from './conversation-context-menu';
import ListFiltersPopover from './list-filters-popover';
import NewMessageDialog from './new-message-dialog';
import type { ChatNavTeamItem, ChatNavLabelItem } from '@/interfaces/chat-nav-interface';

const SENDER_LABEL: Record<string, string> = {
  contact: '',
  agent: 'Agent wrote: ',
  agent_bot: 'Bot wrote: ',
};

const ASSIGNEE_TABS: { key: AssigneeTab; label: string }[] = [
  { key: 'mine', label: 'Mine' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'all', label: 'All' },
];

interface ConversationListProps {
  /** Shared with the Conversation Workspace it opens into — both are given
   * the same hook instance by the page (see src/pages/messenger/index.tsx)
   * so selecting a row here is instantly reflected there, and vice versa. */
  list: ConversationListState;
  /** Context menu's Assign label / Assign team / Assign agent submenus
   * (Chat features spec §3) -- same real teams/labels/directory sources
   * the workspace's own header/Contact panel already use, threaded down
   * from src/pages/messenger/index.tsx (which already fetches them via
   * useChatNav/useUsersDirectory for the sidebar rail). */
  teams: ChatNavTeamItem[];
  labels: ChatNavLabelItem[];
  agentOptions: { id: string; name: string }[];
}

/**
 * Conversation List column (Chat secondary sidebar → Conversation List →
 * Conversation Workspace). Mock data only — see src/mock/messenger/
 * conversations.ts and src/hooks/messenger/use-conversation-list.ts.
 *
 * Reacts to the sidebar's current selection (filter/channel/team/label —
 * baked into `list` by the page) plus its own Status + Order-by controls
 * (a single popover — see list-filters-popover.tsx), Mine/Unassigned/All
 * quick tab, and search. The search box lives collapsed behind a header
 * icon — clicking it opens an inline input in place of the header title/
 * status pill; closing it (icon, X, or Escape) clears the query and hides
 * the input again. Selecting a row opens it in the Conversation Workspace
 * next to this column — see ../conversation-workspace.
 */
const ConversationList = ({ list, teams, labels, agentOptions }: ConversationListProps) => {
  const {
    conversations,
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
    isMessageSearchLoading,
    selectedConversationId,
    setSelectedConversationId,
  } = list;

  const currentStatusLabel = STATUS_OPTIONS.find((opt) => opt.value === statusFilter)?.label ?? '';

  const [searchOpen, setSearchOpen] = useState(false);
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Conversation List row context menu (Chat features spec §3) --
  // right-click, or a row's own kebab button (see conversation-item.tsx),
  // opens ConversationContextMenu at the click's own coordinates.
  const [contextMenuTarget, setContextMenuTarget] = useState<ConversationContextMenuTarget | null>(
    null,
  );

  // Re-assert focus whenever `search` itself changes too, not just on
  // opening the search box -- clearing the box back to '' (backspacing
  // to empty, not the explicit X/Escape close) was losing focus. Nothing
  // in this file blurs it directly; the debounced server-side search
  // query (see use-conversation-list.ts's listParams.q) re-keys and
  // refetches the conversations list on every debounced change,
  // including back to the no-query state the instant the box empties,
  // and that list re-render was enough to drop focus off this input in
  // some browsers. Checking activeElement first avoids fighting the user
  // if they've deliberately clicked elsewhere.
  useEffect(() => {
    if (!searchOpen) return;
    if (document.activeElement === searchInputRef.current) return;
    searchInputRef.current?.focus();
  }, [searchOpen, search, debouncedSearch, conversations]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearch('');
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-3 dark:border-gray-800">
        {searchOpen ? (
          <div className="flex flex-1 items-center gap-2">
            <Icon name="SearchLine" className="size-4 shrink-0 text-gray-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search conversations..."
              value={search}
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith(' ')) return;
                setSearch(value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeSearch();
              }}
              className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none dark:text-gray-100"
            />
            <button
              type="button"
              title="Close search"
              onClick={closeSearch}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">
              Conversations
            </h2>
            <span className="shrink-0 rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
              {currentStatusLabel}
            </span>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {!searchOpen && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-500 transition-colors hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
                >
                  <Icon name="SearchLine" className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Search conversations</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setNewMessageOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-500 transition-colors hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
              >
                <SquarePen className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New message</TooltipContent>
          </Tooltip>
          <ListFiltersPopover
            status={statusFilter}
            onStatusChange={setStatusFilter}
            sortOrder={sortOrder}
            onSortOrderChange={setSortOrder}
          />
        </div>
      </div>

      {/* Mine / Unassigned / All */}
      <div className="flex items-center gap-4 border-b border-gray-200 px-4 dark:border-gray-800">
        {ASSIGNEE_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setAssigneeTab(tab.key)}
            className={cn(
              '-mb-px border-b-2 py-2.5 text-xs font-semibold transition-colors',
              assigneeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
            )}
          >
            {tab.label}{' '}
            <span className="ml-0.5 text-[10px] font-bold">{assigneeCounts[tab.key]}</span>
          </button>
        ))}
      </div>

      {/* Conversations / Search Results */}
      <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar pb-6">
        {debouncedSearch && (
          <div className="px-4 py-3 pb-2 text-sm font-semibold text-gray-900 dark:text-gray-100 border-b border-gray-100 dark:border-gray-800">
            Messages
          </div>
        )}
        {debouncedSearch && (
          <div className="flex flex-col">
            {isMessageSearchLoading ? (
              <div className="px-6 py-4 text-sm text-gray-500">Searching messages...</div>
            ) : messageSearchResults.length === 0 ? (
              <div className="px-6 py-4 text-sm text-gray-500">
                No messages found for query '{debouncedSearch}'
              </div>
            ) : (
              messageSearchResults.map((msg: any) => (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => {
                    setSelectedConversationId(String(msg.conversation_id));
                    closeSearch();
                  }}
                  className={cn(
                    'flex w-full flex-col gap-1 border-b border-gray-100 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800',
                    selectedConversationId === String(msg.conversation_id) && 'bg-primary/5 dark:bg-primary/10'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      # {msg.conversation_id} | {msg.inbox_name}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] font-medium text-gray-400">
                      {moment(msg.created_at).fromNow()}
                    </span>
                  </div>
                  <div className="line-clamp-2 text-sm text-gray-600 dark:text-gray-400">
                    {SENDER_LABEL[msg.sender_type] ? (
                      <span className="font-semibold text-gray-900 dark:text-gray-200">
                        {SENDER_LABEL[msg.sender_type]}
                      </span>
                    ) : null}
                    {msg.content}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {debouncedSearch && (
          <div className="px-4 py-3 pb-2 text-sm font-semibold text-gray-900 dark:text-gray-100 border-b border-gray-100 dark:border-gray-800 mt-2">
            Conversations
          </div>
        )}
        <div className="flex flex-col">
          {conversations.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 px-6 py-10 text-center">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {debouncedSearch ? `No conversations found for query '${debouncedSearch}'` : 'No conversations here'}
              </p>
              {!debouncedSearch && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Try a different filter, or clear your search.
                </p>
              )}
            </div>
          ) : (
            conversations.map((conversation) => (
              <ConversationItem
                key={conversation.id}
                conversation={conversation}
                selected={selectedConversationId === conversation.id}
                onSelect={setSelectedConversationId}
                searchQuery={debouncedSearch}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setContextMenuTarget({ x: event.clientX, y: event.clientY, conversation });
                }}
              />
            ))
          )}
        </div>
      </div>
      <NewMessageDialog
        open={newMessageOpen}
        onOpenChange={setNewMessageOpen}
        onCreated={(id) => setSelectedConversationId(id)}
      />
      <ConversationContextMenu
        target={contextMenuTarget}
        onClose={() => setContextMenuTarget(null)}
        list={list}
        teams={teams}
        labels={labels}
        agentOptions={agentOptions}
      />
    </div>
  );
};

export default ConversationList;
