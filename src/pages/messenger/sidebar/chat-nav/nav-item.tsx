import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ChatNavRowProps {
  label: string;
  icon?: ReactNode;
  count?: number;
  active?: boolean;
  indent?: boolean;
  trailing?: ReactNode;
  onClick?: () => void;
  /** Icon-only rendering for the Chat sidebar's compact rail (see
   * CHAT_SIDEBAR_COMPACT_THRESHOLD in use-chat-sidebar-width.ts) -- drops
   * the label/count/trailing chevron and centers just the icon in a square
   * button, with the label kept as a native title tooltip so it's still
   * discoverable on hover. */
  compact?: boolean;
  /** Renders the text with text-xs instead of text-sm */
  isSmall?: boolean;
}

/** One clickable row in the Chat sidebar nav tree — a filter, a channel
 * (top-level or nested), a team, or a label. Purely presentational; the
 * caller decides what "active" and "onClick" mean. */
const ChatNavRow = ({
  label,
  icon,
  count,
  active,
  indent,
  trailing,
  onClick,
  compact,
  isSmall,
}: ChatNavRowProps) => {
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={label}
        aria-label={label}
        className={cn(
          'mx-auto flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors',
          active
            ? 'bg-primary/10 text-primary'
            : 'text-gray-400 hover:bg-gray-50 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200',
        )}
      >
        {icon}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 transition-colors',
        isSmall ? 'text-xs' : 'text-sm',
        indent && 'pl-3',
        active
          ? 'bg-primary/10 font-medium text-primary'
          : 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800',
      )}
    >
      {icon && (
        <span
          className={cn(
            'flex shrink-0 items-center justify-center',
            active ? 'text-primary' : 'text-gray-400',
          )}
        >
          {icon}
        </span>
      )}
      <span className="flex-1 truncate text-left">{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium',
            active
              ? 'bg-primary/15 text-primary'
              : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
          )}
        >
          {count}
        </span>
      )}
      {trailing}
    </button>
  );
};

export default ChatNavRow;
