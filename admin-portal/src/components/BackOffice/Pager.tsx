/* Paging under a table: which rows are shown, how many a page, back and forward.
   It wraps on a narrow screen and keeps its height, so the table above it does
   not move when the count arrives. */
import { memo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { hasNextPage, lastPage, pageWords } from "./paging";

const LIMITS = [25, 50, 100];

interface PagerProps {
  page: number;
  limit: number;
  /** null: the server did not say how many there are. */
  total: number | null;
  shown: number;
  busy?: boolean;
  noun: string;
  onPage: (page: number) => void;
  onLimit: (limit: number) => void;
}

const stepButton =
  "grid h-7 w-7 place-items-center rounded-lg border border-grey-400 bg-white text-grey-800 hover:border-primary hover:text-primary";

const Pager = ({ page, limit, total, shown, busy = false, noun, onPage, onLimit }: PagerProps) => {
  const last = lastPage(total, limit);
  const next = hasNextPage(total, page, limit, shown);
  return (
    <div className="flex min-h-[44px] shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-grey-300 px-4 py-1.5 text-[13px] text-grey-800">
      <span aria-live="polite" className="tabular-nums" data-testid="pager-words">
        {busy && shown === 0 ? `Loading ${noun}…` : `${pageWords(total, page, limit, shown)}${shown ? ` ${noun}` : ""}`}
      </span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2">
          <span className="text-grey-700">Rows</span>
          <select
            value={limit}
            onChange={(event) => onLimit(Number(event.target.value))}
            className="h-7 rounded-lg border border-grey-400 bg-white px-2 text-[13px] text-secondary outline-none focus:border-primary"
          >
            {LIMITS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className={stepButton}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[84px] text-center tabular-nums">
            Page {page.toLocaleString("en-US")}
            {last !== null ? ` of ${last.toLocaleString("en-US")}` : ""}
          </span>
          <button type="button" aria-label="Next page" disabled={!next} onClick={() => onPage(page + 1)} className={stepButton}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default memo(Pager);
