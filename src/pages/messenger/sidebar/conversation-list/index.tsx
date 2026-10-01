import { useEffect, useRef, useState } from 'react';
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
import ListFiltersPopover from './list-filters-popover';
import NewMessageDialog from './new-message-dialog';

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
const ConversationList = ({ list }: ConversationListProps) => {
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
    selectedConversationId,
    setSelectedConversationId,
  } = list;

  const currentStatusLabel = STATUS_OPTIONS.find((opt) => opt.value === statusFilter)?.label ?? '';

  const [searchOpen, setSearchOpen] = useState(false);
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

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

      {/* Conversations */}
      <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar">
        {conversations.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 py-10 text-center">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
              No conversations here
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Try a different filter, or clear your search.
            </p>
          </div>
        ) : (
          conversations.map((conversation) => (
            <ConversationItem
              key={conversation.id}
              conversation={conversation}
              selected={selectedConversationId === conversation.id}
              onSelect={setSelectedConversationId}
            />
          ))
        )}
      </div>
      <NewMessageDialog
        open={newMessageOpen}
        onOpenChange={setNewMessageOpen}
        onCreated={(id) => setSelectedConversationId(id)}
      />
    </div>
  );
};

export default ConversationList;
