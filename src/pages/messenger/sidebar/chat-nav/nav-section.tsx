import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ChatNavSectionProps {
  title: string;
  /** Shown before the title, like the rows above it. */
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
 * header reads as a row like the views above it - icon, name, chevron -
 * rather than a small-caps heading. */
const ChatNavSection = ({ title, icon, expanded, onToggle, children, action }: ChatNavSectionProps) => {
  return (
    <div className="mx-nav-section mt-0.5">
      <div className="group flex items-center gap-1 rounded-lg pr-1.5 hover:bg-gray-50 dark:hover:bg-gray-800">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-sm font-medium text-gray-700 dark:text-gray-200"
        >
          {icon ? <span className="flex shrink-0 items-center justify-center text-gray-400">{icon}</span> : null}
          <span className="flex-1 truncate text-left">{title}</span>
          <ChevronDown
            className={cn('size-4 shrink-0 text-gray-400 transition-transform', !expanded && '-rotate-90')}
          />
        </button>
        {action}
      </div>
      {expanded && <div className="mt-0.5 mb-1 flex flex-col gap-0.5 pl-3">{children}</div>}
    </div>
  );
};

export default ChatNavSection;
