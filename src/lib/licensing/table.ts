/* Pure helpers behind the Billing tables (parts-b/data-table.tsx): sorting,
   client-side search and paging. Billing data is already in memory, so none of
   this talks to a server. No React here, so node:test can run it directly. */

export type Align = 'left' | 'right' | 'center';
export type SortDir = 'asc' | 'desc';
export type SortState = { key: string; dir: SortDir } | null;
export type SortValue = string | number | boolean | Date | null | undefined;

/* A heading click cycles: not sorted -> ascending -> descending -> not sorted.
   A click on another column starts that column at ascending. */
export function nextSort(current: SortState, key: string): SortState {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  if (current.dir === 'asc') return { key, dir: 'desc' };
  return null;
}

export const ariaSort = (current: SortState, key: string): 'ascending' | 'descending' | 'none' =>
  current && current.key === key ? (current.dir === 'asc' ? 'ascending' : 'descending') : 'none';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const isBlank = (v: SortValue): boolean =>
  v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) || (typeof v === 'string' && v.trim() === '') || (v instanceof Date && Number.isNaN(v.getTime()));

const asNumber = (v: SortValue): number | null => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  return null;
};

/* Ascending order of two cell values. Numbers, booleans and dates compare as
   numbers; text compares with a locale collator (so "Seat 9" < "Seat 10" and
   case does not matter). Blank values are not ordered here: sortRows keeps
   them at the end in both directions. */
export function compareValues(a: SortValue, b: SortValue): number {
  const na = asNumber(a);
  const nb = asNumber(b);
  if (na !== null && nb !== null) return na === nb ? 0 : na < nb ? -1 : 1;
  return collator.compare(String(a), String(b));
}

/* A stable sort: rows that compare equal keep the order they came in, and
   blank values always go last, whichever way the column is sorted. */
export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((x, y) => {
      const bx = isBlank(x.v);
      const by = isBlank(y.v);
      if (bx || by) return bx === by ? x.i - y.i : bx ? 1 : -1;
      return compareValues(x.v, y.v) * sign || x.i - y.i;
    })
    .map((x) => x.row);
}

/* Every word of the query must appear somewhere in the row's text. */
export function matchesQuery(text: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = text.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function filterRows<T>(rows: readonly T[], query: string, text: (row: T) => string): T[] {
  if (!query.trim()) return [...rows];
  return rows.filter((r) => matchesQuery(text(r), query));
}

export type PageSlice = { page: number; pages: number; start: number; end: number };

/* The rows of one page. `page` is clamped, so a page that no longer exists
   (fewer rows after a change) shows the last one instead of nothing. */
export function pageSlice(total: number, page: number, size: number): PageSlice {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)));
  const p = Math.min(Math.max(0, Math.floor(page)), pages - 1);
  const start = p * size;
  return { page: p, pages, start, end: Math.min(total, start + size) };
}

/* "Showing 11–20 of 42"; "No rows" when empty. */
export function rangeText(total: number, start: number, end: number): string {
  if (!total) return 'Showing 0 of 0';
  return `Showing ${start + 1}–${end} of ${total}`;
}

/* The paging controls only appear once there is more than the smallest page. */
export const needsPager = (total: number, sizes: readonly number[]): boolean => sizes.length > 0 && total > Math.min(...sizes);

/* The page numbers to offer around the current one (at most `span`). */
export function pageWindow(page: number, pages: number, span = 5): number[] {
  const n = Math.min(span, pages);
  let start = Math.max(0, page - Math.floor(n / 2));
  start = Math.min(start, pages - n);
  return Array.from({ length: n }, (_, i) => start + i);
}

/* Text alignment for a column: explicit, else left. */
export const alignOf = (align: Align | undefined): Align => align ?? 'left';
