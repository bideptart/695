import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Menu, Network, Plus, Tag, Users, X } from 'lucide-react';
import { ChatLine, UsersGroupLine } from '@/assets/icons';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import PageSidebarLayout from '@/layout/page-sidebar-layout';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { ChatNavState } from '@/hooks/messenger/use-chat-nav';
import ChatNavRow from './nav-item';
import ChatNavSection from './nav-section';
import CreateLabelDialog from './create-label-dialog';

interface ChatNavSidebarProps {
  /** Shared state from useChatNav, lifted to the Chat page so the
   * Conversation List can react to the same selection — see
   * src/pages/messenger/index.tsx and src/hooks/messenger/use-chat-nav.ts. */
  nav: ChatNavState;
  /** True once the sidebar has been dragged below
   * CHAT_SIDEBAR_COMPACT_THRESHOLD (see use-chat-sidebar-width.ts), or
   * forced by ChatNavColumn below `lg` (see forceCompactOnMobile in
   * src/pages/messenger/sidebar/chat-nav-column.tsx) -- switches the whole
   * sidebar to an icon-only rail: the header (title + pin button) hides,
   * and Channels/Teams/Labels move into a "Browse" popover opened from a
   * dedicated trigger button (see isFlyoutOpen below) instead of sitting
   * inline, since they don't fit as icon-only rows the way the top-level
   * conversation filters do. Omit/false renders the normal labeled sidebar
   * unchanged, with no popover. */
  isCompact?: boolean;
}

/**
 * Chat secondary sidebar (Activity → Chat). Header + conversation filters +
 * CHANNELS/TEAMS/LABELS, all mock data. Selection lives in the parent (see
 * ChatNavSidebarProps) so the Conversation List column to its right can
 * filter on the same selection.
 *
 * This intentionally replaces both of the page's previous left-column
 * components (the internal `SidebarContent` and the omni-channel `Sidebar`
 * from ./index.tsx) in the Chat page's render — see src/pages/messenger/
 * index.tsx. Neither of those components was deleted: they stay in the
 * codebase, ready to be reintroduced (as the Team/Direct chat list, nested
 * under this nav) in a future step.
 */
const ChatNavSidebar = ({ nav, isCompact = false }: ChatNavSidebarProps) => {
  const {
    isSelected,
    select,
    conversationFilters,
    channels,
    teams,
    labels,
    expandedSections,
    toggleSection,
    expandedChannelGroups,
    toggleChannelGroup,
  } = nav;
  const navigate = useNavigate();
  const [isCreateLabelOpen, setIsCreateLabelOpen] = useState(false);
  // Channels/Teams/Labels don't fit as icon-only rows in the compact
  // rail (unlike the top-level filters, which have one distinct icon
  // each) -- below `lg` (see ChatNavColumn's forceCompactOnMobile) this
  // is otherwise the *only* way to reach them, so instead of dropping
  // that capability entirely they move into a Popover opened from a
  // dedicated trigger button (see the Menu button and `sectionsContent`
  // below). A Popover (not a hand-rolled absolutely-positioned panel)
  // specifically because PageSidebarLayout wraps `content` in a
  // `md:overflow-hidden` div (src/layout/page-sidebar-layout.tsx) --
  // Radix's PopoverContent renders through a Portal straight to
  // document.body, so it can't get silently clipped by that ancestor the
  // way a plain absolute/fixed panel was. Always closed outside compact
  // mode, where the sections render inline instead.
  const [isFlyoutOpen, setIsFlyoutOpen] = useState(false);
  useEffect(() => {
    if (!isCompact) setIsFlyoutOpen(false);
  }, [isCompact]);
  // Opens the Browse popover on hover rather than requiring a click, while
  // still supporting click/keyboard (PopoverTrigger's own onClick, left
  // wired below, still works -- e.g. touch devices with no hover at all).
  // The close is delayed rather than immediate: PopoverContent renders
  // through a Portal straight to document.body (see the doc comment on
  // this state), so it's a separate DOM subtree from the trigger button --
  // moving the pointer from one to the other passes through a gap with
  // neither element under it, and an immediate close-on-leave would fire
  // there before the pointer ever reaches the content. Both the trigger
  // and the content itself re-arm the same handlers, so the popover only
  // actually closes once the pointer has left both for the full delay.
  const flyoutCloseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelFlyoutClose = () => {
    if (flyoutCloseTimeoutRef.current) {
      clearTimeout(flyoutCloseTimeoutRef.current);
      flyoutCloseTimeoutRef.current = null;
    }
  };
  const openFlyoutOnHover = () => {
    cancelFlyoutClose();
    setIsFlyoutOpen(true);
  };
  const scheduleFlyoutClose = () => {
    cancelFlyoutClose();
    flyoutCloseTimeoutRef.current = setTimeout(() => setIsFlyoutOpen(false), 150);
  };
  useEffect(() => cancelFlyoutClose, []);
  // Selecting a leaf item closes the popover it was opened from -- a
  // no-op the rest of the time (desktop's inline sections, or the popover
  // already closed), so it's safe to call unconditionally rather than
  // threading an isCompact check through every row below.
  const selectAndCloseFlyout = (type: Parameters<typeof select>[0], id: string) => {
    select(type, id);
    setIsFlyoutOpen(false);
  };

  // Shared between the inline (desktop) render and the compact rail's
  // Popover below -- see isFlyoutOpen's doc comment for why the Popover
  // exists at all.
  const sectionsContent = (
    <>
      <ChatNavSection
        title="Channels"
        icon={<Network className="size-4" />}
        expanded={expandedSections.channels}
        onToggle={() => toggleSection('channels')}
        action={
          <button
            type="button"
            title="Add inbox"
            onClick={(e) => {
              e.stopPropagation();
              navigate('/channels/inboxes/new');
            }}
            className="flex size-5 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
          >
            <Plus className="size-3.5" />
          </button>
        }
      >
        {channels.map((channel) => {
          const hasChildren = Boolean(channel.children?.length);
          // No explicit entry (the common case now that every group
          // nests, not just Website/WhatsApp) defaults to expanded --
          // see useChatNav's expandedChannelGroups comment.
          const isGroupExpanded = expandedChannelGroups[channel.id] ?? true;
          return (
            <div key={channel.id}>
              <ChatNavRow
                label={channel.label}
                icon={
                  channel.icon && <Icon name={channel.icon as IconType} className="size-4" />
                }
                count={channel.count}
                active={!hasChildren && isSelected('channel', channel.id)}
                onClick={() =>
                  hasChildren
                    ? toggleChannelGroup(channel.id)
                    : selectAndCloseFlyout('channel', channel.id)
                }
                trailing={
                  hasChildren ? (
                    <ChevronDown
                      className={cn(
                        'size-3.5 shrink-0 text-gray-400 transition-transform',
                        !isGroupExpanded && '-rotate-90',
                      )}
                    />
                  ) : undefined
                }
              />
              {hasChildren && isGroupExpanded && (
                <div className="ml-5 flex flex-col gap-0.5 border-l border-gray-100 pl-2 dark:border-gray-700">
                  {channel.children!.map((child) => (
                    <ChatNavRow
                      key={child.id}
                      label={child.label}
                      count={child.count}
                      indent
                      active={isSelected('channel', child.id)}
                      onClick={() => selectAndCloseFlyout('channel', child.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </ChatNavSection>

      <ChatNavSection
        title="Teams"
        icon={<Users className="size-4" />}
        expanded={expandedSections.teams}
        onToggle={() => toggleSection('teams')}
        action={
          <button
            type="button"
            title="Create team"
            onClick={(e) => {
              e.stopPropagation();
              navigate('/teams/new');
            }}
            className="flex size-5 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
          >
            <Plus className="size-3.5" />
          </button>
        }
      >
        {teams.map((team) => (
          <ChatNavRow
            key={team.id}
            label={team.name}
            icon={<UsersGroupLine className="size-4" />}
            count={team.count}
            active={isSelected('team', team.id)}
            onClick={() => selectAndCloseFlyout('team', team.id)}
          />
        ))}
      </ChatNavSection>

      <ChatNavSection
        title="Labels"
        icon={<Tag className="size-4" />}
        expanded={expandedSections.labels}
        onToggle={() => toggleSection('labels')}
        action={
          <button
            type="button"
            title="Create label"
            onClick={(e) => {
              e.stopPropagation();
              setIsCreateLabelOpen(true);
            }}
            className="flex size-5 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
          >
            <Plus className="size-3.5" />
          </button>
        }
      >
        {labels.map((label) => (
          <ChatNavRow
            key={label.id}
            label={label.name}
            icon={
              <span
                className="block size-2.5 rounded-full"
                style={{ backgroundColor: label.color }}
              />
            }
            count={label.count}
            active={isSelected('label', label.id)}
            onClick={() => selectAndCloseFlyout('label', label.id)}
          />
        ))}
      </ChatNavSection>
    </>
  );

  return (
    <>
      <PageSidebarLayout
        icon={<ChatLine className="h-6 w-6 text-gray-900" />}
        title={isCompact ? '' : 'Chat'}
        fillWidth
        showCollapseButton={false}
        // The header previously carried a pin/unpin button here; removed.
        // PageSidebarLayout omits its header row whenever both title and
        // action are falsy, so leaving action unset is enough.
        content={
          <div className="flex h-full min-h-0 flex-col overflow-y-auto px-2 py-3 no-scrollbar">
            <nav className="flex flex-col gap-0.5">
              {conversationFilters.map((filter) => (
                <ChatNavRow
                  key={filter.id}
                  label={filter.label}
                  icon={<Icon name={filter.icon as IconType} className="size-4" />}
                  count={filter.count}
                  active={isSelected('filter', filter.id)}
                  onClick={() => select('filter', filter.id)}
                  compact={isCompact}
                />
              ))}
              {/* Channels/Teams/Labels don't fit as icon-only rows here --
                  this trigger opens them in a Popover instead (see
                  `sectionsContent` above and the doc comment on
                  isFlyoutOpen for why a Popover rather than a plain
                  absolutely-positioned panel). */}
              {isCompact && (
                <Popover open={isFlyoutOpen} onOpenChange={setIsFlyoutOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      title="Channels, Teams & Labels"
                      aria-label="Channels, Teams & Labels"
                      onMouseEnter={openFlyoutOnHover}
                      onMouseLeave={scheduleFlyoutClose}
                      className={cn(
                        'mx-auto mt-1 flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors',
                        isFlyoutOpen
                          ? 'bg-primary/10 text-primary'
                          : 'text-gray-400 hover:bg-gray-50 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200',
                      )}
                    >
                      <Menu className="size-4" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    side="right"
                    align="start"
                    sideOffset={8}
                    onMouseEnter={openFlyoutOnHover}
                    onMouseLeave={scheduleFlyoutClose}
                    className="max-h-[calc(100vh-2rem)] w-64 overflow-y-auto rounded-xl border-gray-200 bg-white p-2 shadow-xl no-scrollbar dark:border-gray-700 dark:bg-gray-900"
                  >
                    <div className="flex items-center justify-between px-1 pb-1">
                      <span className="text-xs font-semibold tracking-wide text-gray-400 uppercase dark:text-gray-500">
                        Browse
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsFlyoutOpen(false)}
                        title="Close"
                        className="flex size-6 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                    {sectionsContent}
                  </PopoverContent>
                </Popover>
              )}
            </nav>

            {!isCompact && (
              <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800">
                {sectionsContent}
              </div>
            )}
          </div>
        }
      />
      <CreateLabelDialog open={isCreateLabelOpen} onClose={() => setIsCreateLabelOpen(false)} />
    </>
  );
};

export default ChatNavSidebar;
