import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ChatNavSectionProps {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
  /** Optional trailing control next to the title (e.g. a "+" button to
   * create a new Team/Label) — rendered outside the toggle button so it
   * doesn't also collapse/expand the section when clicked. */
  action?: ReactNode;
}

/** Collapsible "CHANNELS" / "TEAMS" / "LABELS" section header used in the
 * Chat sidebar nav tree. */
const ChatNavSection = ({ title, expanded, onToggle, children, action }: ChatNavSectionProps) => {
  return (
    <div className="mt-4 first:mt-0">
      <div className="flex items-center justify-between gap-1 px-2.5">
        <button
          type="button"
          onClick={onToggle}
          className="flex flex-1 items-center justify-between rounded-md py-1.5 text-xs font-semibold tracking-wide text-gray-400 uppercase hover:text-gray-600 dark:hover:text-gray-300"
        >
          <span>{title}</span>
          <ChevronDown className={cn('size-3.5 transition-transform', !expanded && '-rotate-90')} />
        </button>
        {action}
      </div>
      {expanded && <div className="mt-0.5 flex flex-col gap-0.5">{children}</div>}
    </div>
  );
};

export default ChatNavSection;
