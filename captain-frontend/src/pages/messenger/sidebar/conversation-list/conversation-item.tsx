import moment from 'moment';
import { CornerUpLeft, Lock } from 'lucide-react';
import CustomAvatar from '@/components/custom/custom-avatar';
import { Icon } from '@/assets/icons/icon';
import { cn } from '@/lib/utils';
import type { Conversation } from '@/interfaces/conversation-interface';
import { CHANNEL_META, priorityMeta } from './constants';
import { PriorityIcon } from './priority-icon';

interface ConversationItemProps {
  conversation: Conversation;
  selected: boolean;
  onSelect: (id: string) => void;
}

/** One row in the Conversation List. Purely presentational — filtering and
 * selection state live in useConversationList (see ./index.tsx). */
const ConversationItem = ({ conversation, selected, onSelect }: ConversationItemProps) => {
  const channelMeta = CHANNEL_META[conversation.channel];
  const priority = priorityMeta(conversation.priority);

  return (
    <button
      type="button"
      onClick={() => onSelect(conversation.id)}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-start gap-3 border-b border-gray-100 px-3 py-2.5 text-left transition-colors dark:border-gray-800',
        selected ? 'bg-primary/10' : 'hover:bg-gray-50 dark:hover:bg-gray-800',
      )}
    >
      <div className="relative shrink-0">
        <CustomAvatar
          name={conversation.contact.name || 'Unknown Contact'}
          size="40"
          showPresence={false}
          textClass="text-xs leading-none"
        />
        <span
          className={cn(
            'absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full ring-2 ring-white dark:ring-gray-900',
            channelMeta.badgeClass,
          )}
          title={channelMeta.label}
        >
          <Icon name={channelMeta.icon} className="size-2.5" />
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-gray-400 dark:text-gray-500">
            <Icon name={channelMeta.icon} className="size-3 shrink-0" />
            <span className="truncate">{channelMeta.label}</span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-gray-400 dark:text-gray-500">
            {moment(conversation.timestamp).format('h:mm A')}
          </span>
        </div>

        {priority && (
          <div className="mt-0.5" title={`${priority.label} priority`}>
            <PriorityIcon priority={conversation.priority} className="h-3 w-3.5" />
          </div>
        )}
        <div className="mt-0.5 flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
            {conversation.contact.name}
          </span>
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          {/* Lock = last message was a private note, reply-arrow = last
              message was an outgoing (agent) reply -- same two indicators
              Floatchat-web-app's own list preview uses, ahead of the
              truncated preview text. Neither shows for a plain incoming
              message, matching that reference. */}
          <p className="flex min-w-0 flex-1 items-center gap-1 truncate text-sm text-gray-500 dark:text-gray-400">
            {conversation.lastMessagePrivate ? (
              <Lock className="size-3 shrink-0" />
            ) : conversation.lastMessageIsOutgoing ? (
              <CornerUpLeft className="size-3 shrink-0" />
            ) : null}
            <span className="truncate">{conversation.lastMessage}</span>
          </p>
          {conversation.unreadCount > 0 && (
            // Theming fix: this used to be a hardcoded bg-red-500, which
            // clashed with every other accent in the app (message
            // bubbles, quote borders, links) all following --primary --
            // the tenant's own configured brand color (see index.css's
            // own comment on it being set dynamically from
            // mainSiteInfo.primary_color). Using bg-primary here instead
            // makes the unread badge match that same color everywhere
            // else it's used, light or dark mode, any tenant.
            <span className="inline-flex min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
              {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
            </span>
          )}
        </div>

        {/* Label chips -- color swatch + title, same shape as
            Floatchat-web-app's list rows, instead of a bare colored dot. */}
        {conversation.labelDetails && conversation.labelDetails.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {conversation.labelDetails.map((label) => (
              <span
                key={label.id}
                className="inline-flex items-center gap-1 rounded border border-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
              >
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: label.color }}
                />
                {label.title}
              </span>
            ))}
          </div>
        )}
      </div>
    </button>
  );
};

export default ConversationItem;
