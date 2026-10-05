/* The shared table, with a card a row below 1024 px.
 *
 * Takes what the shared CommonTable takes - the same columns, the same query,
 * the same paging - and passes it through unchanged, so what is asked and
 * when is exactly what it was. From 1024 px the table is drawn, in the look
 * of the Companies list; below, the table is not drawn and every row on the
 * page is a card made from the SAME columns: the first column is the card's
 * title, the others are its facts under their own headers, and an "action"
 * column is the card's foot. The table's own box still says "loading",
 * "nothing found" and "could not load", and its pager stays under the cards.
 *
 * Below 1024 px the box is as tall as what it holds and the page around it
 * scrolls - one scroller at every width.
 */
import { forwardRef, useCallback, useState, type ReactNode } from "react";
import CommonTableUntyped from "../CommonTable";

// The shared table is untyped (ts-nocheck); its props are passed through as they are.
const CommonTable = CommonTableUntyped as unknown as React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>;

export interface TableColumn {
  header: ReactNode;
  accessor: string;
  cell?: (value: unknown, row: Record<string, unknown>) => ReactNode;
}

/* The table's look, laid over the shared table from outside it: a quiet
   header, rows that breathe and answer the pointer. */
export const TABLE_LOOK =
  "[&_th]:bg-[#f8fafc]! [&_th]:py-2! [&_th]:text-[11.5px] [&_th_p]:text-[11.5px]! [&_th_p]:whitespace-nowrap [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:text-grey-700! [&_th]:border-r-0! [&_td]:border-r-0! [&_td]:py-2.5! [&_td]:align-middle [&_td]:bg-white! [&_tbody_tr:hover_td]:bg-[#f8fbfd]! [&_.table-scroll]:rounded-xl [&_.table-scroll]:border-[#e4e9f1]!";

/* Below 1024 px the cards stand in for the table: the table is not drawn and
   its box takes only the room its notices need. */
export const CARDS_BELOW_LG = "max-lg:[&_table]:hidden max-lg:[&_.table-scroll]:h-auto! max-lg:[&_.table-scroll]:border-0 max-lg:[&_.table-scroll]:overflow-visible";

/* The pager on one line where it fits, wrapping cleanly where it does not. */
export const PAGER_FITS =
  "flex-wrap gap-x-4 gap-y-2 rounded-xl py-1! [&>small]:whitespace-nowrap [&>small]:text-[12.5px] [&>div]:flex-wrap [&>div]:gap-x-4 [&>div]:gap-y-2";

const valueOf = (column: TableColumn, row: Record<string, unknown>): ReactNode => {
  const value = column.accessor === "action" ? row : row[column.accessor];
  if (column.cell) return column.cell(value, row);
  if (value === null || value === undefined || value === "") return <span className="text-grey-600">—</span>;
  return typeof value === "object" ? <span className="text-grey-600">—</span> : String(value);
};

const SKIP = new Set(["checkbox", "select"]);

export const ColumnCards = ({ rows, columns, label, testId }: { rows: Record<string, unknown>[]; columns: TableColumn[]; label: string; testId?: string }) => {
  if (!rows.length) return null;
  const shown = columns.filter((column) => !SKIP.has(column.accessor));
  const actions = shown.filter((column) => column.accessor === "action");
  const [title, ...facts] = shown.filter((column) => column.accessor !== "action");
  return (
    <ul aria-label={label} className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:hidden" data-testid={testId}>
      {rows.map((row, index) => (
        <li
          key={String(row.uuid ?? row.id ?? index)}
          className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[#e4e9f1] bg-white p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] [&_p]:text-[13px]! [&_dd_.truncate]:line-clamp-2 [&_dd_.truncate]:whitespace-normal"
          data-row-card
        >
          {title ? <div className="min-w-0 break-words text-[14px] font-semibold leading-5 text-secondary">{valueOf(title, row)}</div> : null}
          {facts.length ? (
            <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5">
              {facts.map((column, at) => (
                <div key={`${column.accessor}-${at}`} className="min-w-0">
                  <dt className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{column.header}</dt>
                  <dd className="min-w-0 break-words text-[13px] leading-5 text-secondary">{valueOf(column, row)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {actions.length ? (
            <div className="flex min-w-0 items-center justify-end gap-2 border-t border-[#eef1f5] pt-2.5">
              {actions.map((column, at) => (
                <span key={`${column.accessor}-${at}`}>{valueOf(column, row)}</span>
              ))}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
};

interface ResponsiveTableProps {
  columns: TableColumn[];
  /** Names the cards' list for somebody who cannot see it. */
  cardsLabel: string;
  cardsTestId?: string;
  setCommonTableData?: (rows: unknown) => void;
  paginationClass?: string;
  /** Everything else the shared table takes, passed through as it is. */
  [prop: string]: unknown;
}

const ResponsiveTable = forwardRef<unknown, ResponsiveTableProps>(({ cardsLabel, cardsTestId, setCommonTableData, ...props }, ref) => {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const onRows = useCallback(
    (next: unknown) => {
      setRows(Array.isArray(next) ? (next as Record<string, unknown>[]) : []);
      (setCommonTableData as ((rows: unknown) => void) | undefined)?.(next);
    },
    [setCommonTableData],
  );
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <ColumnCards rows={rows} columns={props.columns as TableColumn[]} label={cardsLabel as string} testId={cardsTestId as string | undefined} />
      <div className={`min-w-0 ${CARDS_BELOW_LG} ${TABLE_LOOK}`}>
        <CommonTable {...props} paginationClass={`${PAGER_FITS} ${typeof props.paginationClass === "string" ? props.paginationClass : ""}`} setCommonTableData={onRows} ref={ref} />
      </div>
    </div>
  );
});
ResponsiveTable.displayName = "ResponsiveTable";

export default ResponsiveTable;
