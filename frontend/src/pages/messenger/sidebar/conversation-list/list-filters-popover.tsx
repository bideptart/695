import { ArrowDownUp, Check, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import {
  SORT_OPTIONS,
  STATUS_OPTIONS,
  type SortOrder,
  type StatusFilter,
} from '@/hooks/messenger/use-conversation-list';

interface ListFiltersPopoverProps {
  status: StatusFilter;
  onStatusChange: (status: StatusFilter) => void;
  sortOrder: SortOrder;
  onSortOrderChange: (sortOrder: SortOrder) => void;
}

/**
 * Header "filter" button for the Conversation List. One arrows (sort) icon
 * opens a single popover holding both list-level controls, matching the
 * reference:
 *  - Status: Open/Pending/Resolved/Snoozed/All, filters the list to exactly
 *    that status ("All" bypasses the status filter entirely).
 *  - Order by: the six sort options (last activity / created at / priority,
 *    each newest-or-highest vs. oldest-or-lowest first).
 * Each row's current value is itself a small dropdown with a checkmark on
 * the active option -- same interaction for both rows.
 */
const ListFiltersPopover = ({
  status,
  onStatusChange,
  sortOrder,
  onSortOrderChange,
}: ListFiltersPopoverProps) => {
  const currentStatusLabel = STATUS_OPTIONS.find((opt) => opt.value === status)?.label ?? '';
  const currentSortLabel = SORT_OPTIONS.find((opt) => opt.value === sortOrder)?.label ?? '';

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors',
              'bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700',
            )}
          >
            <ArrowDownUp className="size-4" />
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">Filter and sort conversations</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-72 space-y-3 p-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-gray-700 dark:text-gray-300">Status</span>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-1 rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700">
              {currentStatusLabel}
              <ChevronDown className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {STATUS_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => onStatusChange(opt.value)}
                  className="flex cursor-pointer items-center justify-between gap-6"
                >
                  {opt.label}
                  {status === opt.value && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-gray-700 dark:text-gray-300">Order by</span>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex max-w-[11rem] items-center gap-1 rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700">
              <span className="truncate">{currentSortLabel}</span>
              <ChevronDown className="size-3 shrink-0" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {SORT_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => onSortOrderChange(opt.value)}
                  className="flex cursor-pointer items-center justify-between gap-6"
                >
                  {opt.label}
                  {sortOrder === opt.value && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default ListFiltersPopover;
