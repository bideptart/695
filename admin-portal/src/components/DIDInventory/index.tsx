/* Number stock.
 *
 * Every number the platform holds or has held, and what each one is: on the
 * shelf, held, sold (and to which company), released, expired or failed - and
 * whether it is a fax line (stock.ts decides the words and has the tests).
 *
 * WHY IT IS BUILT THIS WAY. The screen before this one stuttered and could not
 * be used on a narrow window, for reasons that were measured, not guessed:
 *
 *   - the search text was the whole page's state, so every keystroke redrew
 *     the totals, the per-region list and up to 200 table rows, and asked the
 *     server again - six requests for a six-letter search;
 *   - each new request had no rows of its own yet, so the table collapsed to
 *     one "Loading" line and grew back;
 *   - it asked for 200 rows and had no paging, so the 201st number could not
 *     be seen at all;
 *   - the page sat in a box that does not scroll and was not a scroll box
 *     itself, so everything below the first screenful was out of reach.
 *
 * So: the search box keeps its typing to itself and speaks once it pauses;
 * the rows on screen stay while the next answer comes; the list is paged; the
 * totals and the table are separate components, so the minute-by-minute
 * refresh of the totals does not touch the table; rows are memoised; and the
 * table scrolls inside its own box, under a header and filters that stay put.
 *
 * COLOUR means stock state and nothing else (BackOffice/Pill.tsx).
 * It is a view: nothing here sells, restores or re-lists a number. A number
 * that was released or has expired is not on sale.
 */
import { memo, useCallback, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { AccessDenied, FailureNotice, StateNotice } from "../BackOffice/Notice";
import DataTable, { OneLine, type Column } from "../BackOffice/DataTable";
import Pager from "../BackOffice/Pager";
import { Pill, type PillTone } from "../BackOffice/Pill";
import SearchBox from "../BackOffice/SearchBox";
import { readFailure, type Failure } from "../BackOffice/failure";
import { useAccess } from "../BackOffice/useAccess";
import { countWords, moneyWords } from "../BackOffice/words";
import { getInventoryLevels, getInventoryList } from "./action";
import {
  readStockLevels,
  readStockList,
  stockTabs,
  type InventoryListFilters,
  type StockKind,
  type StockLevels,
  type StockRow,
  type StockTab,
} from "./stock";

const PERMISSION = "did.view";

const KIND_TONE: Record<StockKind, PillTone> = {
  shelf: "green",
  held: "amber",
  ordering: "amber",
  sold: "slate",
  released: "slate",
  expired: "slate",
  failed: "red",
  unknown: "slate",
};

/* ---- the table's columns: fixed, so they are made once ----------------------- */

const COLUMNS: Column<StockRow>[] = [
  {
    key: "number",
    header: "Number",
    width: 160,
    cell: (row) => (
      <OneLine strong>
        <span className="tabular-nums">{row.number}</span>
      </OneLine>
    ),
  },
  {
    key: "what",
    header: "What it is",
    width: 290,
    cell: (row) => (
      <span className="block min-w-0" title={[row.described.words, row.described.detail].filter(Boolean).join(" — ")}>
        <Pill tone={KIND_TONE[row.described.kind]}>{row.described.words}</Pill>
        {row.described.detail ? (
          <span className="mt-0.5 block truncate text-[12px] leading-4 text-grey-700">{row.described.detail}</span>
        ) : null}
      </span>
    ),
  },
  {
    key: "fax",
    header: "Fax line",
    width: 100,
    cell: (row) =>
      row.described.faxLine === true ? (
        <Pill tone="blue">Fax line</Pill>
      ) : row.described.faxLine === false ? (
        <span className="text-grey-700">No</span>
      ) : row.described.faxLineSaid ? (
        <span className="text-grey-700" title="The server could not read whether this number is a fax line">
          Not read
        </span>
      ) : (
        <span className="text-grey-700" title="This server does not say which numbers are fax lines">
          Not said
        </span>
      ),
  },
  { key: "type", header: "Type", width: 90, cell: (row) => <OneLine>{row.type}</OneLine> },
  { key: "where", header: "Where", width: 180, cell: (row) => <OneLine>{row.where}</OneLine> },
  {
    key: "monthly",
    header: "Per month",
    width: 100,
    align: "right",
    cell: (row) => <span className={`tabular-nums ${row.monthlyKnown ? "text-grey-800" : "text-grey-700"}`}>{row.monthly}</span>,
  },
  {
    key: "open",
    header: "",
    width: 110,
    align: "right",
    cell: (row) =>
      row.actions.map((action) => (
        <Link key={action.key} to={action.to} className="text-[12px] font-medium text-primary hover:underline">
          {action.label}
        </Link>
      )),
  },
];

const rowKey = (row: StockRow) => row.key;

/* ---- totals, and stock by region ---------------------------------------------- */

const LEVELS_KEY = ["didInventoryLevels"];
const readLevels = async () => readStockLevels(await getInventoryLevels());

const Tile = ({
  label,
  value,
  note,
  loading,
  className = "",
}: {
  label: string;
  value: string | null;
  note: string;
  loading: boolean;
  className?: string;
}) => (
  <div className={`min-w-0 bg-white px-4 py-2.5 ${className}`}>
    <div className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{label}</div>
    <div className="mt-0.5 h-7 text-[20px] font-semibold leading-7 tabular-nums text-secondary">
      {loading ? (
        <span aria-hidden="true" className="mt-1.5 block h-4 w-16 animate-pulse rounded bg-[#eef1f5]" />
      ) : value === null ? (
        <span className="text-[14px] font-medium text-grey-700">Not sent</span>
      ) : (
        value
      )}
    </div>
    <div className="truncate text-[12px] leading-4 text-grey-700" title={note}>
      {note}
    </div>
  </div>
);

const share = (part: number | null, total: number | null) => (part !== null && total ? `${(part / total) * 100}%` : "0%");

/* Always drawn, closed, one line tall - before the totals land as well - so
   the table under it does not move when they do. A region with nothing free
   is said on that same line. */
const ByRegion = memo(({ stock }: { stock: StockLevels | null }) => {
  const dry = stock?.runDry ?? [];
  return (
    <details className="group shrink-0 rounded-xl border border-grey-300 bg-white" data-testid="stock-by-region">
      <summary className="flex min-h-[40px] cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-[13px] font-medium text-secondary [&::-webkit-details-marker]:hidden">
        <span className="shrink-0">
          <span className="mr-1 inline-block transition-transform group-open:rotate-90" aria-hidden="true">
            &#9656;
          </span>
          Stock by region{stock ? <span className="font-normal text-grey-700"> ({countWords(stock.levels.length)})</span> : null}
        </span>
        {dry.length > 0 ? (
          <span className="min-w-0 flex-1 truncate font-normal text-[#9c1f15]" title={`Nothing free in: ${dry.join(", ")}`} data-testid="stock-run-dry">
            Nothing free in {countWords(dry.length)}: {dry.slice(0, 4).join(", ")}
            {dry.length > 4 ? ` and ${countWords(dry.length - 4)} more` : ""}
          </span>
        ) : (
          <span className="flex-1" />
        )}
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-normal text-grey-700">
          <span className="flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2 w-2 rounded-full bg-[#12805c]" />
            not in use
          </span>
          <span className="flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2 w-2 rounded-full bg-[#64748b]" />
            sold, in use
          </span>
          <span className="flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2 w-2 rounded-full bg-[#cbd5e1]" />
            expired or released
          </span>
        </span>
      </summary>
      <div className="max-h-[260px] overflow-y-auto border-t border-grey-300">
        {stock && stock.levels.length === 0 ? <div className="px-4 py-3 text-[13px] text-grey-800">No stock in any region.</div> : null}
        {(stock?.levels ?? []).map((level) => (
          <div key={level.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-grey-300 px-4 py-2 text-[13px] last:border-b-0">
            <span className="w-44 min-w-0 shrink-0 truncate font-medium text-secondary">
              {level.region}
              <span className="ml-2 text-[12px] font-normal text-grey-700">
                {level.type}
                {level.country ? ` · ${level.country}` : ""}
              </span>
            </span>
            <span className="flex h-1.5 min-w-[100px] flex-1 overflow-hidden rounded-full bg-[#eef1f5]" aria-hidden="true">
              <span className="bg-[#12805c]" style={{ width: share(level.notInUse, level.total) }} />
              <span className="bg-[#64748b]" style={{ width: share(level.inUse, level.total) }} />
              <span className="bg-[#cbd5e1]" style={{ width: share((level.expired ?? 0) + (level.released ?? 0), level.total) }} />
            </span>
            <span className="shrink-0 text-[12px] tabular-nums text-grey-800">
              {[
                level.notInUse !== null ? `${countWords(level.notInUse)} not in use` : null,
                level.inUse !== null ? `${countWords(level.inUse)} sold` : null,
                level.expired ? `${countWords(level.expired)} expired` : null,
                level.released ? `${countWords(level.released)} released` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        ))}
      </div>
    </details>
  );
});
ByRegion.displayName = "ByRegion";

const StockTotals = memo(
  ({ stock, loading, failure, onRetry }: { stock: StockLevels | null; loading: boolean; failure: Failure | null; onRetry: () => void }) => {
    if (failure) {
      return (
        <div className="shrink-0 rounded-xl border border-grey-300 bg-white px-4">
          <FailureNotice compact failure={failure} what="the stock totals" permission={PERMISSION} onRetry={onRetry} />
        </div>
      );
    }
    const totals = stock?.totals ?? null;
    const figure = (value: number | null | undefined) => (value === null || value === undefined ? null : countWords(value));
    return (
      <div className="flex shrink-0 flex-col gap-3">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-grey-300 bg-grey-300 sm:grid-cols-3 lg:grid-cols-5">
          <Tile loading={loading} label="Sold, in use" value={figure(totals?.inUse)} note="routed to somebody" />
          <Tile loading={loading} label="Not in use" value={figure(totals?.notInUse)} note="shelf, held or unrouted" />
          <Tile loading={loading} label="Expired" value={figure(totals?.expired)} note="not on sale" />
          <Tile loading={loading} label="Released" value={figure(totals?.released)} note="not on sale" />
          <Tile
            loading={loading}
            label="Carrier cost"
            value={totals ? moneyWords(totals.monthly) : null}
            note="a month, numbers still held"
            className="col-span-2 lg:col-span-1"
          />
        </div>
        <ByRegion stock={stock} />
      </div>
    );
  },
);
StockTotals.displayName = "StockTotals";

/* ---- every number --------------------------------------------------------------- */

const ANY = "__any__";

const Tabs = memo(({ tabs, value, known, onChange }: { tabs: StockTab[]; value: string; known: boolean; onChange: (value: string) => void }) => (
  <div role="tablist" aria-label="Stock state" aria-busy={!known} className="flex min-h-[34px] flex-wrap gap-1.5">
    {tabs.map((tab) => {
      const active = tab.value === value;
      return (
        <button
          key={tab.value || "all"}
          type="button"
          role="tab"
          aria-selected={active}
          disabled={!known && tab.value !== ""}
          onClick={() => onChange(tab.value)}
          className={`flex h-[34px] items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${
            active ? "border-primary bg-primary/10 text-primary-900" : "border-grey-300 bg-white text-grey-800 hover:border-primary"
          }`}
        >
          {tab.label}
          {/* The count keeps its width while it is on its way, so the tabs after it do not move. */}
          <span className="min-w-[2.2em] text-left text-[12px] font-normal tabular-nums text-grey-700">
            {tab.count !== null ? countWords(tab.count) : known ? "" : "…"}
          </span>
        </button>
      );
    })}
  </div>
));
Tabs.displayName = "Tabs";

/* Until the first answer says which states this server counts, the tabs shown
   are the four it counts today - disabled, so the row is already its full
   height and nothing below it moves when the answer lands. */
const TABS_BEFORE_THE_ANSWER: StockTab[] = stockTabs({ assigned: null, free: null, expired: null, released: null });
const selectClass =
  "h-9 min-w-0 max-w-full rounded-lg border border-grey-400 bg-white px-2 text-[13px] text-secondary outline-none focus:border-primary";

/* The filters' choices come from the totals answer, which is already in the
   cache; this only reads it, and redraws when the choices themselves change. */
const Choices = memo(
  ({
    region,
    type,
    disabled,
    onRegion,
    onType,
  }: {
    region: string | null;
    type: string;
    disabled: boolean;
    onRegion: (region: string | null) => void;
    onType: (type: string) => void;
  }) => {
    const { data: stock } = useQuery({ queryKey: LEVELS_KEY, queryFn: readLevels, staleTime: 60000 });
    return (
      <>
        <select
          id="inv-region"
          aria-label="Region"
          value={region === null ? ANY : `r:${region}`}
          disabled={disabled}
          onChange={(event) => onRegion(event.target.value === ANY ? null : event.target.value.slice(2))}
          className={selectClass}
        >
          <option value={ANY}>All regions</option>
          {(stock?.regions ?? []).map((choice) => (
            <option key={choice.value || "none"} value={`r:${choice.value}`}>
              {choice.label}
            </option>
          ))}
        </select>
        <select id="inv-type" aria-label="Number type" value={type} disabled={disabled} onChange={(event) => onType(event.target.value)} className={selectClass}>
          <option value="">All types</option>
          {(stock?.types ?? []).map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </>
    );
  },
);
Choices.displayName = "Choices";

const StockNumbers = memo(() => {
  const [status, setStatus] = useState("");
  const [region, setRegion] = useState<string | null>(null);
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);

  /* One object, rebuilt only when a filter really changes: it is the query key. */
  const filters = useMemo<InventoryListFilters>(
    () => ({ status, region, type, search, page, limit }),
    [status, region, type, search, page, limit],
  );

  const { data, error, isPending, isPlaceholderData, refetch } = useQuery({
    queryKey: ["didInventoryList", filters],
    queryFn: async () => readStockList(await getInventoryList(filters)),
    /* The rows on screen stay until the next answer has arrived. */
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });

  const showing = useMemo(() => JSON.stringify(filters), [filters]);

  const onSearch = useCallback((text: string) => {
    setSearch(text);
    setPage(1);
  }, []);
  const onTab = useCallback((value: string) => {
    setStatus(value);
    setPage(1);
  }, []);
  const onRegion = useCallback((value: string | null) => {
    setRegion(value);
    setPage(1);
  }, []);
  const onType = useCallback((value: string) => {
    setType(value);
    setPage(1);
  }, []);
  const onLimit = useCallback((value: number) => {
    setLimit(value);
    setPage(1);
  }, []);

  const rows = data?.rows ?? [];
  const failure = error ? readFailure(error) : null;
  const filtered = Boolean(status || region !== null || type || search);
  const blocked = failure !== null && (failure.kind === "refused" || failure.kind === "needs-update");

  const notice = failure ? (
    <FailureNotice failure={failure} what="the number stock" permission={PERMISSION} onRetry={() => void refetch()} />
  ) : !isPending && data === null ? (
    <StateNotice tone="failed" title="Could not read the number stock">
      The server answered, but not with a list this screen can read.
    </StateNotice>
  ) : !isPending && rows.length === 0 ? (
    <StateNotice tone="empty" title={filtered ? "Nothing matches those filters" : "No numbers in stock"}>
      {filtered ? "Change the search, the region, the type or the state above." : "Numbers appear here as they are bought, sold, released or expire."}
    </StateNotice>
  ) : undefined;

  return (
    <div
      className="flex min-h-[680px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-grey-300 bg-white sm:min-h-[540px] lg:min-h-[460px]"
      data-testid="stock-numbers"
    >
      <div className="flex shrink-0 flex-col gap-3 border-b border-grey-300 px-4 py-3">
        <Tabs tabs={data?.tabs ?? TABS_BEFORE_THE_ANSWER} known={Boolean(data)} value={status} onChange={onTab} />
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox id="inv-search" label="Search the number stock" placeholder="Number or company" onSearch={onSearch} className="w-full sm:w-64" />
          <Choices region={region} type={type} disabled={blocked} onRegion={onRegion} onType={onType} />
        </div>
        <div className="text-[12px] leading-4 text-grey-700">
          Search finds a number by two or more of its digits, or a company by its name.
          {data && data.saysFaxLines === false ? (
            <span data-testid="stock-fax-needs-update">
              {" "}
              Which numbers are fax lines arrives with the server update; until then that column says &ldquo;Not said&rdquo;.
            </span>
          ) : null}
        </div>
      </div>

      <DataTable
        label="Number stock"
        testId="stock-table"
        columns={COLUMNS}
        rows={rows}
        rowKey={rowKey}
        phase={isPending ? "loading" : isPlaceholderData ? "updating" : "ready"}
        notice={notice}
        skeletonRows={12}
        showing={showing}
      />

      <Pager
        noun="numbers"
        page={page}
        limit={limit}
        total={data?.total ?? null}
        shown={notice ? 0 : rows.length}
        busy={isPending}
        onPage={setPage}
        onLimit={onLimit}
      />
    </div>
  );
});
StockNumbers.displayName = "StockNumbers";

/* ---- the screen ------------------------------------------------------------------ */

const DIDInventory = () => {
  const { can } = useAccess();
  const allowed = can(PERMISSION);
  /* Not asked for at all on a session that may not see it. */
  const levels = useQuery({ queryKey: LEVELS_KEY, queryFn: readLevels, refetchInterval: 60000, enabled: allowed });
  const refetchLevels = levels.refetch;
  const retryLevels = useCallback(() => void refetchLevels(), [refetchLevels]);
  const failure = useMemo(() => (levels.error ? readFailure(levels.error) : null), [levels.error]);

  if (!allowed) return <AccessDenied permission={PERMISSION} />;

  return (
    <section
      className="flex h-full min-h-0 w-full min-w-0 flex-col gap-3 overflow-y-auto overflow-x-hidden bg-white p-4 sm:p-5"
      data-testid="number-stock"
    >
      <header className="shrink-0">
        <h1 className="text-[20px]! font-semibold leading-7 tracking-tight text-secondary">Number stock</h1>
        <div className="mt-0.5 text-[13px] leading-5 text-grey-800">
          Every number the platform holds or has held, and what each one is. A number that was released or has expired never
          goes back on sale.
        </div>
      </header>
      {failure?.kind === "refused" ? (
        /* The server refused the screen's own key: said once, and the table is not asked for under it. */
        <div className="shrink-0 rounded-xl border border-grey-300">
          <FailureNotice failure={failure} what="the number stock" permission={PERMISSION} />
        </div>
      ) : (
        <>
          <StockTotals stock={levels.data ?? null} loading={levels.isPending} failure={failure} onRetry={retryLevels} />
          <StockNumbers />
        </>
      )}
    </section>
  );
};

export default DIDInventory;
