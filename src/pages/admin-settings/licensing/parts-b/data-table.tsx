/* The one table every Billing screen uses. Each column is described once, and
   its heading cell, body cells and total cell all take their alignment and width
   from that same description, so a heading can never sit over a different x than
   its values. Alignment is set inline on purpose: the Admin stylesheet
   (`.mcm-page th { text-align: left }`) outranks a Tailwind `text-right` class,
   which is exactly how headings and numbers drifted apart before.

   Looks and behaves like the other Admin tables (TableManager): tinted heading
   row, sortable headings with an arrow, row hover, "per page" select, "Showing
   a–b of n" and first / previous / page / next / last. Rows are in memory, so
   search, sort and paging are all client-side. */

import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { alignOf, ariaSort, filterRows, needsPager, nextSort, pageSlice, pageWindow, rangeText, sortRows, type Align, type SortState, type SortValue } from '@/lib/licensing/table';

export type { Align, SortState } from '@/lib/licensing/table';

export type Column<T> = {
  key: string;
  label: ReactNode;
  /* Text and pills left (the default); counts, money, percentages right; short status marks centre. */
  align?: Align;
  width?: number | string;
  minWidth?: number | string;
  /* Omit to make the column not sortable. */
  sortValue?: (row: T) => SortValue;
  render?: (row: T, index: number) => ReactNode;
  className?: string;
  /* Hide the column (heading and cells) below this breakpoint. */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  /* Tooltip on the heading; also the screen-reader name of a heading with no label. */
  title?: string;
};

const HIDE: Record<NonNullable<Column<unknown>['hideBelow']>, string> = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
  xl: 'hidden xl:table-cell',
};

const px = (v: number | string | undefined) => (typeof v === 'number' ? `${v}px` : v);

/* The style a column's heading, cells and total share. */
const colStyle = <T,>(c: Column<T>): CSSProperties => ({
  textAlign: alignOf(c.align),
  width: px(c.width),
  minWidth: px(c.minWidth ?? c.width),
});

const thCls = 'px-3 py-2 align-middle text-[11px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap bg-gray-50 border-b border-gray-200';
const tdCls = 'px-3 py-3 align-middle text-sm text-gray-900 border-b border-gray-100';

export type DataTableProps<T> = {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /* Names the table for screen readers (and the Playwright check). */
  label: string;
  empty?: ReactNode;
  /* Client search over the text this returns for a row. */
  search?: { text: (row: T) => string; placeholder?: string };
  /* Extra controls beside the search box. */
  toolbar?: ReactNode;
  pageSizes?: number[];
  defaultSort?: SortState;
  /* A totals row in <tfoot>, by column key; it shares each column's alignment. */
  totals?: Partial<Record<string, ReactNode>>;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  rowClassName?: (row: T) => string | undefined;
  /* Word used in "3 rows" when there is no pager. */
  noun?: [string, string];
  className?: string;
  /* Cap the scroll area's height; the heading row then stays in view. */
  maxHeight?: number | string;
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  label,
  empty = 'Nothing to show yet.',
  search,
  toolbar,
  pageSizes = [10, 25, 50],
  defaultSort = null,
  totals,
  onRowClick,
  selectedKey,
  rowClassName,
  noun = ['row', 'rows'],
  className,
  maxHeight,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState>(defaultSort);
  const [query, setQuery] = useState('');
  const [size, setSize] = useState(pageSizes[0] ?? 10);

  const filtered = search ? filterRows(rows, query, search.text) : [...rows];
  const sortCol = sort ? columns.find((c) => c.key === sort.key && c.sortValue) : undefined;
  const ordered = sort && sortCol?.sortValue ? sortRows(filtered, sortCol.sortValue, sort.dir) : filtered;

  /* The page goes back to the first whenever the set of rows, the search, the
     sort or the page size changes; a row whose content changes keeps its page. */
  const signature = `${ordered.map(rowKey).join('\u0001')}|${query}|${sort?.key ?? ''}:${sort?.dir ?? ''}|${size}`;
  const [pageState, setPageState] = useState({ page: 0, signature });
  const wanted = pageState.signature === signature ? pageState.page : 0;
  const paged = needsPager(ordered.length, pageSizes);
  const slice = paged ? pageSlice(ordered.length, wanted, size) : { page: 0, pages: 1, start: 0, end: ordered.length };
  const visible = ordered.slice(slice.start, slice.end);
  const goTo = (page: number) => setPageState({ page, signature });

  const sortBy = (key: string) => setSort((cur) => nextSort(cur, key));
  const onKeyRow = (e: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (onRowClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onRowClick(row);
    }
  };

  const heading = (c: Column<T>) => {
    const a = alignOf(c.align);
    const name = c.label === '' || c.label === null || c.label === undefined ? <span className="sr-only">{c.title ?? 'Actions'}</span> : c.label;
    if (!c.sortValue) return name;
    const dir = sort?.key === c.key ? sort.dir : null;
    const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown;
    const mark = <Icon aria-hidden className={cn('size-3 shrink-0', dir ? 'text-primary' : 'text-gray-400')} />;
    return (
      <button
        type="button"
        onClick={() => sortBy(c.key)}
        className={cn('mcm-sort inline-flex cursor-pointer select-none items-center gap-1 rounded-sm uppercase tracking-wide hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary', a === 'right' && 'flex-row-reverse')}
        title={c.title ?? 'Sort by this column'}
      >
        <span>{c.label}</span>
        {mark}
      </button>
    );
  };

  const showToolbar = Boolean(search || toolbar);
  const count = ordered.length;

  return (
    <div className={cn('min-w-0', className)} data-table={label}>
      {showToolbar && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {search && (
            <label className="relative block w-full max-w-[320px]">
              <span className="sr-only">Search {label}</span>
              <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={search.placeholder ?? 'Search'}
                autoComplete="off"
                className="h-9 w-full rounded-lg border border-gray-300 bg-white pl-8 pr-3 text-sm text-gray-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </label>
          )}
          {toolbar ? <div className="ml-auto flex flex-wrap items-center gap-2">{toolbar}</div> : null}
        </div>
      )}
      <div className="max-w-full overflow-x-auto" style={maxHeight !== undefined ? { maxHeight: px(maxHeight), overflowY: 'auto' } : undefined}>
        <table aria-label={label} className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={c.sortValue ? ariaSort(sort, c.key) : undefined}
                  title={c.sortValue ? undefined : c.title}
                  className={cn(thCls, 'sticky top-0 z-[1]', c.hideBelow && HIDE[c.hideBelow])}
                  style={colStyle(c)}
                >
                  {heading(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="border-b border-gray-100 px-4 py-8 text-center text-sm text-gray-500">
                  {query && rows.length ? <>No row matches “{query}”.</> : empty}
                </td>
              </tr>
            )}
            {visible.map((row, i) => {
              const key = rowKey(row);
              const selected = selectedKey !== undefined && selectedKey === key;
              return (
                <tr
                  key={key}
                  aria-selected={onRowClick ? selected : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={onRowClick ? (e) => onKeyRow(e, row) : undefined}
                  className={cn('hover:bg-gray-50', onRowClick && 'cursor-pointer', selected && 'bg-blue-50 hover:bg-blue-50', rowClassName?.(row))}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn(tdCls, alignOf(c.align) === 'right' && 'tabular-nums', c.hideBelow && HIDE[c.hideBelow], c.className)} style={colStyle(c)}>
                      {c.render ? c.render(row, slice.start + i) : String((row as Record<string, unknown>)[c.key] ?? '')}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          {totals && visible.length > 0 && (
            <tfoot>
              <tr className="bg-gray-50 font-bold">
                {columns.map((c) => (
                  <td key={c.key} className={cn(tdCls, 'border-b-0', alignOf(c.align) === 'right' && 'tabular-nums', c.hideBelow && HIDE[c.hideBelow])} style={colStyle(c)}>
                    {totals[c.key] ?? null}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <Footer
        count={count}
        paged={paged}
        slice={slice}
        size={size}
        sizes={pageSizes}
        setSize={setSize}
        goTo={goTo}
        noun={noun}
        label={label}
      />
    </div>
  );
}

function Footer({
  count,
  paged,
  slice,
  size,
  sizes,
  setSize,
  goTo,
  noun,
  label,
}: {
  count: number;
  paged: boolean;
  slice: { page: number; pages: number; start: number; end: number };
  size: number;
  sizes: number[];
  setSize: (n: number) => void;
  goTo: (n: number) => void;
  noun: [string, string];
  label: string;
}) {
  if (!paged) {
    return <div className="px-4 py-2 text-xs text-gray-500" data-table-count>{count} {count === 1 ? noun[0] : noun[1]}</div>;
  }
  const { page, pages } = slice;
  const nav = (aria: string, to: number, disabled: boolean, icon: ReactNode) => (
    <Button type="button" variant="ghost" size="icon" className="size-7 min-h-7 min-w-7" aria-label={aria} disabled={disabled} onClick={() => goTo(to)}>
      {icon}
    </Button>
  );
  return (
    <nav aria-label={`${label} pages`} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-2 text-sm text-gray-700" data-table-pager>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <select
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            aria-label="Rows per page"
            className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-sm"
          >
            {sizes.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <span className="text-gray-600">per page</span>
        </label>
        <span className="tabular-nums text-gray-600" aria-live="polite">{rangeText(count, slice.start, slice.end)}</span>
      </div>
      <div className="flex items-center gap-1">
        {nav('First page', 0, page === 0, <ChevronsLeft className="size-4" />)}
        {nav('Previous page', page - 1, page === 0, <ChevronLeft className="size-4" />)}
        {pageWindow(page, pages).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => goTo(n)}
            aria-label={`Page ${n + 1}`}
            aria-current={n === page ? 'page' : undefined}
            className={cn('flex size-7 cursor-pointer items-center justify-center rounded-xl text-sm font-medium tabular-nums', n === page ? 'bg-primary font-semibold text-white' : 'text-gray-900 hover:bg-gray-100')}
          >
            {n + 1}
          </button>
        ))}
        {nav('Next page', page + 1, page >= pages - 1, <ChevronRight className="size-4" />)}
        {nav('Last page', pages - 1, page >= pages - 1, <ChevronsRight className="size-4" />)}
      </div>
    </nav>
  );
}
