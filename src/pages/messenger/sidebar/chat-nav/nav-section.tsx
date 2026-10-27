import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ChatNavSubContext, ChatNavTile } from './nav-item';

interface ChatNavSectionProps {
  title: string;
  /** Shown in the row's icon tile, like the rows above it. */
  icon?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
  /** Optional trailing control next to the title (e.g. a "+" button to
   * create a new Team/Label) — rendered outside the toggle button so it
   * doesn't also collapse/expand the section when clicked. */
  action?: ReactNode;
}

/** Collapsible Channels / Teams / Labels section in the Chat sidebar. Its
 * header is a row like the views above it (icon tile, name, chevron), and
 * its items hang under it on a hairline, as on the Video page's sidebar. */
const ChatNavSection = ({ title, icon, expanded, onToggle, children, action }: ChatNavSectionProps) => {
  return (
    <div className="mt-1">
      <div className="group flex items-center gap-1 rounded-xl border border-transparent pr-1.5 transition-colors hover:bg-primary/[0.04] dark:hover:bg-gray-800">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-1.5 text-[13.5px] font-medium text-gray-800 dark:text-gray-200"
        >
          {icon ? <ChatNavTile icon={icon} /> : null}
          <span className="flex-1 truncate text-left">{title}</span>
          <ChevronDown
            className={cn('size-4 shrink-0 text-gray-400 transition-transform', !expanded && '-rotate-90')}
          />
        </button>
        {action}
      </div>
      {expanded && (
        <ChatNavSubContext.Provider value={true}>
          <div className="mt-1 mb-1.5 ml-6 flex flex-col gap-0.5 border-l border-gray-200 pl-3 dark:border-gray-700">
            {children}
          </div>
        </ChatNavSubContext.Provider>
      )}
    </div>
  );
};

export default ChatNavSection;
