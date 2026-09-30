import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * The page control for Captain's long lists.
 *
 * captain-api has always paged at 25 and returned a `meta.total_count` with
 * every list, but the FAQ and Document screens asked for page one and never
 * read the count — so a company with 300 FAQs saw 25 of them and had no way to
 * tell there were more. Same control as the Widgets screen already uses, kept
 * in one place so the three lists cannot drift apart again.
 *
 * Renders nothing when everything already fits on one page.
 */
export const CaptainListPager = ({
  page,
  perPage,
  totalCount,
  onPageChange,
  itemLabel,
}: {
  page: number;
  perPage: number;
  totalCount: number;
  onPageChange: (page: number) => void;
  itemLabel: string;
}) => {
  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));
  if (totalCount <= perPage) return null;

  const rangeStart = (page - 1) * perPage + 1;
  const rangeEnd = Math.min(page * perPage, totalCount);

  return (
    <div className="flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500 dark:border-border dark:text-muted-foreground">
      <span>
        Showing {rangeStart} – {rangeEnd} of {totalCount} {itemLabel}
        {totalCount === 1 ? '' : 's'}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Previous page"
          className="flex size-7 items-center justify-center rounded-md border border-gray-200 disabled:opacity-40 dark:border-border"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft className="size-4" />
        </button>
        <span>
          {page} of {totalPages}
        </span>
        <button
          type="button"
          aria-label="Next page"
          className="flex size-7 items-center justify-center rounded-md border border-gray-200 disabled:opacity-40 dark:border-border"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
};

/** What captain-api pages at — faqs.py:11 and compat.py:32. */
export const CAPTAIN_PAGE_SIZE = 25;
