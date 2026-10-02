/* A table that stays put.
 *
 * - Laid out fixed, from the column widths given: a column is the same width
 *   while loading, when empty and when full, so nothing shifts as data lands.
 * - It scrolls inside its own box, both ways. The page never scrolls sideways;
 *   the header row stays at the top of the box and the first column at its
 *   left edge.
 * - Every row is the same height, and so is every skeleton row.
 * - Its box fills what the window has left under the filters, and is never
 *   shorter than six rows: on a short or narrow window the page scrolls down
 *   to it instead.
 * - Rows are memoised: a row draws again only when its own data changes, not
 *   when a filter above the table is typed into or a tab is pressed.
 * - A notice (refused, needs the server update, failed, empty) takes the
 *   place of the rows inside the same box, held to the visible width.
 */
import { memo, useEffect, useRef, type ReactNode } from "react";

export interface Column<Row, Extra = undefined> {
  key: string;
  header: string;
  /** Pixels. The widths add up to the least the table will be drawn at. */
  width: number;
  align?: "left" | "right";
  cell: (row: Row, extra: Extra) => ReactNode;
}

/* One line and a smaller one under it. Kept low, so that a window 800 px
   tall shows eight rows or more: a list is there to be looked down. */
export const ROW_HEIGHT = 44;
export const HEAD_HEIGHT = 34;

interface RowProps<Row, Extra> {
  row: Row;
  extra: Extra;
  columns: Column<Row, Extra>[];
  height: number;
}

const cellBase = "border-b border-grey-300 px-3 align-middle overflow-hidden";
/* The first column stays at the left edge while the rest scroll under it; the hairline marks where. */
const stickyCell = "sticky left-0 z-[1] bg-white shadow-[1px_0_0_#eceff0]";

const BodyRowInner = <Row, Extra>({ row, extra, columns, height }: RowProps<Row, Extra>) => (
  <tr className="group" style={{ height }}>
    {columns.map((column, index) => (
      <td
        key={column.key}
        className={`${cellBase} ${index === 0 ? `${stickyCell} pl-4 group-hover:bg-[#f8fafc]` : "group-hover:bg-[#f8fafc]"} ${
          column.align === "right" ? "text-right" : "text-left"
        }`}
      >
        {column.cell(row, extra)}
      </td>
    ))}
  </tr>
);

const BodyRow = memo(BodyRowInner) as typeof BodyRowInner;

const SkeletonRows = ({
  count,
  columns,
  height,
}: {
  count: number;
  columns: { key: string; align?: "left" | "right" }[];
  height: number;
}) => (
  <>
    {Array.from({ length: count }, (_, r) => (
      <tr key={`skeleton-${r}`} aria-hidden="true" style={{ height }}>
        {columns.map((column, index) => (
          <td key={column.key} className={`${cellBase} ${index === 0 ? `${stickyCell} pl-4` : ""}`}>
            <span
              className={`block h-3 animate-pulse rounded bg-[#eef1f5] ${column.align === "right" ? "ml-auto" : ""}`}
              style={{ width: `${45 + ((r * 7 + index * 13) % 40)}%` }}
            />
          </td>
        ))}
      </tr>
    ))}
  </>
);

interface DataTableProps<Row, Extra> {
  /** Names the scrolling region for somebody who cannot see it. */
  label: string;
  columns: Column<Row, Extra>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** The part of the screen's state one row needs, so a change to it redraws that row alone. */
  extraFor?: (row: Row) => Extra;
  /** "loading": nothing yet, skeleton rows. "updating": the rows stay while the next answer comes. */
  phase: "loading" | "updating" | "ready";
  /** Drawn in place of the rows. */
  notice?: ReactNode;
  skeletonRows?: number;
  /** Pixels. Every row, and every skeleton row, is this tall. */
  rowHeight?: number;
  /**
   * What is being shown: the filters and the page, as one string. When it
   * changes the box goes back to its first row - a new page read from where
   * the last one was left would start in its middle.
   */
  showing?: string;
  /**
   * How the box takes its height. true (the usual): it fills what its card
   * has left, never less than `minRows` rows, and its own rows do not count
   * towards the card's height - so the card can be as tall as the window
   * allows and no taller. false: it is as tall as its rows, for a short list
   * inside another page.
   */
  fill?: boolean;
  /** With `fill`: the fewest rows the box shows, however short the window. */
  minRows?: number;
  testId?: string;
}

const DataTable = <Row, Extra = undefined>({
  label,
  columns,
  rows,
  rowKey,
  extraFor,
  phase,
  notice,
  skeletonRows = 10,
  rowHeight = ROW_HEIGHT,
  showing,
  fill = true,
  minRows = 6,
  testId,
}: DataTableProps<Row, Extra>) => {
  const minWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [showing]);
  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      aria-busy={phase !== "ready"}
      tabIndex={0}
      data-testid={testId}
      style={fill ? { minHeight: HEAD_HEIGHT + minRows * rowHeight } : undefined}
      className={`@container relative w-full min-w-0 flex-1 overflow-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
        fill ? "[contain:size]" : "min-h-0"
      }`}
    >
      <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]" style={{ minWidth }}>
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th
                key={column.key}
                scope="col"
                style={{ height: HEAD_HEIGHT }}
                className={`sticky top-0 border-b border-grey-300 bg-[#f8fafc] px-3 py-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700 ${
                  index === 0 ? "left-0 z-[3] pl-4 shadow-[1px_0_0_#eceff0]" : "z-[2]"
                } ${column.align === "right" ? "text-right" : "text-left"}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        {/* Dimmed while the next answer is on its way - at once, not faded: a fade repaints every row for its whole length. */}
        <tbody className={phase === "updating" ? "opacity-60" : undefined}>
          {notice ? (
            <tr>
              <td colSpan={columns.length} className="p-0">
                <div className="sticky left-0 w-[100cqw]">{notice}</div>
              </td>
            </tr>
          ) : phase === "loading" ? (
            <SkeletonRows count={skeletonRows} columns={columns} height={rowHeight} />
          ) : (
            rows.map((row) => (
              <BodyRow
                key={rowKey(row)}
                row={row}
                columns={columns}
                height={rowHeight}
                extra={(extraFor ? extraFor(row) : undefined) as Extra}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};

export default DataTable;

/* ---- what goes in a cell ---------------------------------------------------- */

/** One line, cut with an ellipsis; the whole text is in the tooltip. */
export const OneLine = ({ children, title, strong = false }: { children: ReactNode; title?: string; strong?: boolean }) => (
  <span
    title={title ?? (typeof children === "string" ? children : undefined)}
    className={`block truncate leading-5 ${strong ? "font-medium text-secondary" : "text-grey-800"}`}
  >
    {children}
  </span>
);

/**
 * Two lines: what it is, and a smaller line of what else is known. With
 * `wrap` the smaller line may run to three lines before it is cut, for a table
 * whose rows are tall enough to hold a sentence.
 */
export const TwoLines = ({ main, sub, title, wrap = false }: { main: ReactNode; sub?: ReactNode; title?: string; wrap?: boolean }) => (
  <span className="block min-w-0" title={title}>
    <span className="block truncate leading-5 text-secondary">{main}</span>
    {sub ? (
      <span className={`block text-[12px] leading-4 text-grey-700 ${wrap ? "line-clamp-3 whitespace-normal break-words" : "truncate"}`}>{sub}</span>
    ) : null}
  </span>
);
