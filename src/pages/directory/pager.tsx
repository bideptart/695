import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RefreshCcw } from 'lucide-react';

/**
 * The bar under a Directory table: how many rows to a page, how many there are
 * in total, a way to refetch, and the four steps through the pages.
 *
 * The Contacts table already had one, from the platform's shared table
 * component. Every other Directory list printed all of its rows and left you
 * scrolling to find out how many there were — so the one page with a pager
 * looked like a different product, and a company with three hundred people had
 * no way to move through them. This is that bar, for tables that build their
 * own markup rather than going through `table-manager`.
 *
 * It pages what is already on the client. No call changes, no new fields.
 */

export const PAGE_SIZES = [10, 25, 50, 100];

/** Rows per page when a list first opens - the same on every table in the
    product, so a list never opens longer on one screen than another. */
export const DEFAULT_PAGE_SIZE = 10;

export const pageSlice = <T,>(rows: T[], page: number, size: number): T[] =>
  rows.slice(page * size, page * size + size);

export const DirectoryPager = ({
  total,
  page,
  pageSize,
  onPage,
  onPageSize,
  onRefresh,
  isRefreshing,
  noun = 'record',
  nounPlural,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPage: (next: number) => void;
  onPageSize: (next: number) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  /** what one row is called, for the count */
  noun?: string;
  /** its plural, when adding an "s" would be wrong ("person" -> "people") */
  nounPlural?: string;
}) => {
  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const atStart = page <= 0;
  const atEnd = page >= lastPage;
  const shown = useMemo(() => {
    if (!total) return '0';
    const from = page * pageSize + 1;
    const to = Math.min(total, page * pageSize + pageSize);
    return `${from}–${to} of ${total}`;
  }, [page, pageSize, total]);

  return (
    <div className="dir-pager">
      <div className="dir-pager-left">
        <label className="dir-pager-size">
          <select
            value={pageSize}
            onChange={(event) => {
              onPageSize(Number(event.target.value));
              onPage(0);
            }}
            aria-label="Rows per page"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
          <span>per page</span>
        </label>
        <span className="dir-pager-count">
          {shown} {total === 1 ? noun : nounPlural || `${noun}s`}
        </span>
        {onRefresh ? (
          <button
            type="button"
            className="dir-pager-refresh"
            onClick={onRefresh}
            title="Refresh this list"
            aria-label="Refresh this list"
          >
            <RefreshCcw className={isRefreshing ? 'is-spinning' : ''} />
          </button>
        ) : null}
      </div>
      <div className="dir-pager-steps">
        <button
          type="button"
          onClick={() => onPage(0)}
          disabled={atStart}
          aria-label="First page"
          title="First page"
        >
          <ChevronsLeft />
        </button>
        <button
          type="button"
          onClick={() => onPage(Math.max(0, page - 1))}
          disabled={atStart}
          aria-label="Previous page"
          title="Previous page"
        >
          <ChevronLeft />
        </button>
        <span className="dir-pager-page">
          {lastPage === 0 ? '1' : `${page + 1} / ${lastPage + 1}`}
        </span>
        <button
          type="button"
          onClick={() => onPage(Math.min(lastPage, page + 1))}
          disabled={atEnd}
          aria-label="Next page"
          title="Next page"
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          onClick={() => onPage(lastPage)}
          disabled={atEnd}
          aria-label="Last page"
          title="Last page"
        >
          <ChevronsRight />
        </button>
      </div>
    </div>
  );
};

export default DirectoryPager;
