import { Fragment, useMemo, useState } from 'react';

import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { Button } from '@/components/ui/button';
import { approvalMeta } from '@/lib/broadcasting/status';
import { cn } from '@/lib/utils';
import Loader from '@/components/custom/loader';

const PER_PAGE = 5;

export interface RegistrationColumn<Row> {
  key: string;
  label: string;
  /** Renders the cell; defaults to the raw field value. */
  render?: (row: Row) => React.ReactNode;
  strong?: boolean;
  hideOnMobile?: boolean;
}

interface RegistrationListProps<Row extends { id: number; status: string }> {
  title: string;
  icon: IconType;
  rows: Row[];
  columns: RegistrationColumn<Row>[];
  /** Fields the search box matches against. */
  searchKeys: (keyof Row)[];
  searchPlaceholder: string;
  emptyText: string;
  emptySearchText: string;
  actionLabel: string;
  onAction: () => void;
  loading?: boolean;
  /** Shown in the expanded row when a record was rejected (by admin-portal). */
  rejectionReasonOf: (row: Row) => string | null | undefined;
}

/**
 * The shared table behind both compliance tabs.
 *
 * Approve/reject lives in admin-portal. This list only shows status and,
 * for rejected rows, the reviewer's reason.
 */
const RegistrationList = <Row extends { id: number; status: string }>({
  title,
  icon,
  rows,
  columns,
  searchKeys,
  searchPlaceholder,
  emptyText,
  emptySearchText,
  actionLabel,
  onAction,
  loading = false,
  rejectionReasonOf,
}: RegistrationListProps<Row>) => {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      searchKeys.some((key) =>
        String(row[key] ?? '')
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [rows, search, searchKeys]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);
  const rangeStart = filtered.length ? (safePage - 1) * PER_PAGE + 1 : 0;
  const rangeEnd = Math.min(safePage * PER_PAGE, filtered.length);

  const isExpandable = (row: Row) => row.status === 'rejected' && Boolean(rejectionReasonOf(row));

  return (
    <section className="rounded-xl border border-gray-200 dark:border-border">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 dark:border-border">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gray-100 text-gray-500 dark:bg-muted">
            <Icon name={icon} className="h-4 w-4" />
          </span>
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-muted dark:text-muted-foreground">
            {rows.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Icon
              name="SearchLine"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
            />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={searchPlaceholder}
              className="w-40 rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary sm:w-56 dark:border-border dark:bg-card"
            />
          </div>
          <Button variant="primary" size="sm" className="shrink-0" onClick={onAction}>
            <Icon name="AddIcon" className="h-4 w-4" />
            {actionLabel}
          </Button>
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-left">
              <th className="w-8 px-4 py-2.5" />
              {columns.map((column) => (
                <th
                  key={column.key}
                  className={cn(
                    'whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500',
                    column.hideOnMobile && 'hidden md:table-cell',
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !rows.length ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-4 py-10 text-center text-sm text-gray-400"
                >
                  <div className="flex items-center justify-center"><Loader variant="blue" size="md" /></div>
                </td>
              </tr>
            ) : !paged.length ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-4 py-10 text-center text-sm text-gray-400"
                >
                  {search.trim() ? emptySearchText : emptyText}
                </td>
              </tr>
            ) : (
              paged.map((row) => (
                <Fragment key={row.id}>
                  <tr
                    className={cn(
                      'border-t border-gray-200 transition-colors hover:bg-gray-50 dark:border-border dark:hover:bg-muted',
                      isExpandable(row) && 'cursor-pointer',
                    )}
                    onClick={() =>
                      isExpandable(row) && setExpandedId(expandedId === row.id ? null : row.id)
                    }
                  >
                    <td className="px-4 py-3 align-middle">
                      {isExpandable(row) && (
                        <Icon
                          name="ChevronIcon"
                          className={cn(
                            'h-4 w-4 text-gray-400 transition-transform duration-200',
                            expandedId === row.id ? 'rotate-90' : 'rotate-0',
                          )}
                        />
                      )}
                    </td>
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          'whitespace-nowrap px-4 py-3 align-middle',
                          column.hideOnMobile && 'hidden md:table-cell',
                        )}
                      >
                        {column.key === 'status' ? (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
                              approvalMeta(row.status).badge,
                            )}
                          >
                            <span
                              className={cn('size-1.5 rounded-full', approvalMeta(row.status).dot)}
                            />
                            {approvalMeta(row.status).label}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              column.strong
                                ? 'font-medium'
                                : 'text-gray-600 dark:text-muted-foreground',
                            )}
                          >
                            {column.render
                              ? column.render(row)
                              : String((row as Record<string, unknown>)[column.key] ?? '—')}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>

                  {expandedId === row.id && (
                    <tr className="border-t border-gray-200 dark:border-border">
                      <td
                        colSpan={columns.length + 1}
                        className="bg-gray-50 px-6 py-4 dark:bg-muted"
                      >
                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                            Rejection reason
                          </span>
                          <div className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm leading-relaxed text-red-600 dark:border-border dark:bg-card dark:text-red-400">
                            {rejectionReasonOf(row)}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 && (
        <footer className="flex items-center justify-between gap-3 border-t border-gray-200 px-4 py-2.5 dark:border-border">
          <span className="text-xs text-gray-500">
            Showing {rangeStart}–{rangeEnd} of {filtered.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage === 1}
              onClick={() => setPage(safePage - 1)}
              className="grid size-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-muted"
            >
              <Icon name="ChevronIcon" className="h-4 w-4 rotate-180" />
            </button>
            <span className="px-2 text-xs font-medium tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage === totalPages}
              onClick={() => setPage(safePage + 1)}
              className="grid size-8 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-muted"
            >
              <Icon name="ChevronIcon" className="h-4 w-4" />
            </button>
          </div>
        </footer>
      )}
    </section>
  );
};

export default RegistrationList;
