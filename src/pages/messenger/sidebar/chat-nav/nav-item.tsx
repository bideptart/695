import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Set by ChatNavSection for the rows inside it, so they take the smaller
 * sub-item style without every caller passing a prop. */
export const ChatNavSubContext = createContext(false);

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

/** Icon tile shared by rows and section headers: grey with a hairline,
 * tinted on hover, solid brand colour when active - the Video page's
 * sidebar look. */
export const ChatNavTile = ({ icon, active, sub }: { icon: ReactNode; active?: boolean; sub?: boolean }) => (
  <span
    className={cn(
      'flex shrink-0 items-center justify-center border transition-colors',
      sub ? 'size-[26px] rounded-lg' : 'size-9 rounded-[10px]',
      active
        ? 'border-primary bg-primary text-white'
        : 'border-gray-200 bg-gray-50 text-gray-400 group-hover:border-primary/20 group-hover:bg-primary/10 group-hover:text-primary dark:border-gray-700 dark:bg-gray-800',
    )}
  >
    {icon}
  </span>
);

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
  const inSection = useContext(ChatNavSubContext);
  const sub = inSection || Boolean(indent);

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
        'group flex w-full items-center rounded-xl border text-left transition-colors',
        sub ? 'gap-2.5 px-2 py-1' : 'gap-3 px-2.5 py-1.5',
        isSmall || sub ? 'text-[13px]' : 'text-[13.5px]',
        active
          ? 'border-primary/20 bg-primary/[0.06] font-semibold text-primary'
          : cn(
              'border-transparent font-medium hover:bg-primary/[0.04] dark:hover:bg-gray-800',
              sub ? 'text-gray-600 dark:text-gray-300' : 'text-gray-800 dark:text-gray-200',
            ),
      )}
    >
      {icon ? <ChatNavTile icon={icon} active={active} sub={sub} /> : null}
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
