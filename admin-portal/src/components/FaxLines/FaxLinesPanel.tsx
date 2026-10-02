/* The fax lines table with its filters and paging.
 *
 * Used twice: by the Fax lines screen (every line on the platform) and by a
 * company's Plan Details (that company's lines only).
 *
 * One company's lines are reached from the list itself: the search finds a
 * company by its name, and the funnel beside a company's name narrows the
 * list to that company by its id. The company list is not asked from here.
 *
 * It is a view. Nothing here assigns, reassigns or releases a line - that
 * stays in the company's own portal - and no fax document, file name or
 * content is asked for or shown: only what the company's own Billing shows
 * (faxLines.ts reads the answer and has the tests).
 *
 * The carrier is asked about one line, when somebody presses "Ask the
 * carrier", and never for the list.
 */
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ListFilter, RotateCw, X } from "lucide-react";
import { Link } from "react-router";
import DataTable, { OneLine, TwoLines, type Column } from "../BackOffice/DataTable";
import { FailureNotice, StateNotice } from "../BackOffice/Notice";
import Pager from "../BackOffice/Pager";
import { Pill, type PillTone } from "../BackOffice/Pill";
import SearchBox from "../BackOffice/SearchBox";
import { failureWords, readFailure, type Failure } from "../BackOffice/failure";
import { idInPath } from "../BackOffice/words";
import { askCarrierAboutLine, getFaxLines } from "./action";
import UsageMeter from "./UsageMeter";
import {
  CARRIER_ID_NOT_KNOWN,
  FAX_LINE_STATES,
  carrierWords,
  companyPinOf,
  faxLinesRequest,
  includedPagesWords,
  readFaxLines,
  type CarrierWords,
  type CompanyPin,
  type FaxLineRow,
  type LineStateKind,
} from "./faxLines";

export const FAX_PERMISSION = "fax.view";

/* A little taller than the usual row, for the meter's bar between its two
   lines - and no more, so that a window 800 px tall shows eight lines. A
   sentence that does not fit its cell is cut with an ellipsis and is whole in
   the tooltip. */
const FAX_ROW_HEIGHT = 50;

type CarrierState =
  | { phase: "asking" }
  | { phase: "answered"; words: CarrierWords | null }
  | { phase: "failed"; failure: Failure };

const STATE_TONE: Record<LineStateKind, PillTone> = { live: "green", released: "amber", gone: "slate", unknown: "slate" };

const askButton =
  "rounded-lg border border-grey-400 bg-white px-2.5 py-1 text-[12px] font-medium text-secondary hover:border-primary hover:text-primary";

const CarrierCell = memo(({ row, state, onAsk }: { row: FaxLineRow; state: CarrierState | undefined; onAsk: (uuid: string) => void }) => {
  if (!row.uuid) return <span className="text-[12px] text-grey-700">Line id not sent</span>;
  if (!state) {
    /* Always offered. The server asks the carrier about a line by its NUMBER,
       so a line with no carrier id on record can be asked about - and is the
       line most worth asking about. The note says what is missing; it hides nothing. */
    return (
      <span className="flex min-w-0 items-center gap-x-2">
        <button type="button" className={`${askButton} shrink-0`} onClick={() => onAsk(row.uuid)}>
          Ask the carrier
        </button>
        {row.carrierIdKnown === false ? (
          <span
            className="min-w-0 truncate text-[12px] leading-4 text-grey-700"
            title="No carrier id on record. The platform holds no carrier id for this line; the carrier is asked about it by its number."
            data-testid="carrier-id-note"
          >
            {CARRIER_ID_NOT_KNOWN}
          </span>
        ) : null}
      </span>
    );
  }
  if (state.phase === "asking") {
    return (
      <span className="text-[12px] text-grey-700" role="status">
        Asking the carrier&hellip;
      </span>
    );
  }

  let main: string;
  let sub: string | null;
  if (state.phase === "failed") {
    /* The server's own sentence is shown: that the line was not found, or that the carrier could not be asked just now. */
    main =
      state.failure.kind === "needs-update"
        ? "Asking needs the server update"
        : state.failure.kind === "refused"
          ? "No access to ask the carrier"
          : "No answer from the carrier";
    sub = state.failure.kind === "failed" || state.failure.kind === "session" ? failureWords(state.failure, "what the carrier says", FAX_PERMISSION).body : null;
  } else if (!state.words) {
    main = "The carrier’s answer could not be read";
    sub = null;
  } else {
    main = state.words.headline;
    sub = state.words.lines.join(" · ") || null;
  }

  return (
    <span className="flex min-w-0 items-center gap-2" data-testid="carrier-answer">
      <TwoLines main={main} sub={sub} title={[main, sub].filter(Boolean).join(" — ")} />
      <button
        type="button"
        aria-label="Ask the carrier again"
        title="Ask the carrier again"
        onClick={() => onAsk(row.uuid)}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-grey-700 hover:bg-[#f2f4f7] hover:text-primary"
      >
        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
  );
});
CarrierCell.displayName = "CarrierCell";

const rowKey = (row: FaxLineRow) => row.key;
const selectClass =
  "h-8 min-w-0 max-w-full rounded-lg border border-grey-400 bg-white px-2 text-[13px] text-secondary outline-none focus:border-primary";

interface FaxLinesPanelProps {
  /** Only this company's lines; the company filter and column are left out. */
  companyUuid?: string;
  /** Inside another page: the table takes a bounded height of its own. */
  embedded?: boolean;
  /** Told once when this server does not have the fax lines route. */
  onServerLacksIt?: () => void;
}

const FaxLinesPanel = ({ companyUuid, embedded = false, onServerLacksIt }: FaxLinesPanelProps) => {
  /* One company, chosen from a row of the list: its id and the name the row gave it. */
  const [company, setCompany] = useState<CompanyPin | null>(null);
  const [state, setState] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [carrier, setCarrier] = useState<Record<string, CarrierState>>({});

  const request = useMemo(
    () => faxLinesRequest({ companyUuid: companyUuid ?? company?.uuid, state, search, page, limit }),
    [companyUuid, company, state, search, page, limit],
  );

  const { data, error, isPending, isPlaceholderData, refetch } = useQuery({
    queryKey: ["adminFaxLines", request],
    queryFn: async () => readFaxLines(await getFaxLines(request)),
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });

  const showing = useMemo(() => JSON.stringify(request), [request]);
  const failure = useMemo(() => (error ? readFailure(error) : null), [error]);
  const lacksIt = failure?.kind === "needs-update";
  useEffect(() => {
    if (lacksIt && onServerLacksIt) onServerLacksIt();
  }, [lacksIt, onServerLacksIt]);

  const onAsk = useCallback((uuid: string) => {
    setCarrier((current) => ({ ...current, [uuid]: { phase: "asking" } }));
    askCarrierAboutLine(uuid)
      .then((body) => setCarrier((current) => ({ ...current, [uuid]: { phase: "answered", words: carrierWords(body) } })))
      .catch((problem: unknown) => setCarrier((current) => ({ ...current, [uuid]: { phase: "failed", failure: readFailure(problem) } })));
  }, []);

  const onSearch = useCallback((text: string) => {
    setSearch(text);
    setPage(1);
  }, []);
  const onCompany = useCallback((pin: CompanyPin | null) => {
    setCompany(pin);
    setPage(1);
  }, []);
  const onLimit = useCallback((value: number) => {
    setLimit(value);
    setPage(1);
  }, []);

  const columns = useMemo<Column<FaxLineRow, CarrierState | undefined>[]>(() => {
    const all: Column<FaxLineRow, CarrierState | undefined>[] = [
      {
        key: "number",
        header: "Fax number",
        width: 150,
        cell: (row) => (
          <OneLine strong>
            <span className="tabular-nums">{row.number}</span>
          </OneLine>
        ),
      },
      {
        key: "company",
        header: "Company",
        width: 200,
        cell: (row) => {
          const pin = companyPinOf(row);
          if (!pin) return <OneLine>{row.company.name}</OneLine>;
          return (
            <span className="flex min-w-0 items-center gap-1">
              <Link
                to={`/company-info/${idInPath(pin.uuid)}/plan-details`}
                title={`${pin.name} — open its plan details`}
                className="min-w-0 truncate leading-5 text-grey-800 hover:text-primary hover:underline"
              >
                {pin.name}
              </Link>
              <button
                type="button"
                aria-label={`Show only ${pin.name}’s fax lines`}
                title={`Show only ${pin.name}’s fax lines`}
                onClick={() => onCompany(pin)}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-grey-700 hover:bg-[#f2f4f7] hover:text-primary"
              >
                <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          );
        },
      },
      {
        key: "person",
        header: "Belongs to",
        width: 150,
        cell: (row) => (row.assigned ? <OneLine>{row.person}</OneLine> : <span className="text-grey-700">Nobody</span>),
      },
      { key: "added", header: "Added", width: 100, cell: (row) => <OneLine>{row.addedOn}</OneLine> },
      {
        key: "licence",
        header: "Licence",
        width: 262,
        cell: (row) => (
          <TwoLines main={row.licence.words} sub={row.licence.detail} title={[row.licence.words, row.licence.detail].filter(Boolean).join(" — ")} />
        ),
      },
      { key: "usage", header: "Pages this month", width: 300, cell: (row) => <UsageMeter usage={row.usage} /> },
      {
        key: "state",
        header: "State",
        width: 300,
        cell: (row) => (
          <span className="block min-w-0" title={[row.state.words, row.state.detail].filter(Boolean).join(" — ")}>
            <Pill tone={row.state.dueTonight ? "red" : STATE_TONE[row.state.kind]}>{row.state.words}</Pill>
            {row.state.detail ? (
              <span className="mt-0.5 block truncate text-[12px] leading-4 text-grey-700">{row.state.detail}</span>
            ) : null}
          </span>
        ),
      },
      {
        key: "carrier",
        header: "The carrier says",
        width: 320,
        cell: (row, extra) => <CarrierCell row={row} state={extra} onAsk={onAsk} />,
      },
    ];
    return companyUuid ? all.filter((column) => column.key !== "company") : all;
  }, [companyUuid, onAsk, onCompany]);

  const extraFor = useCallback((row: FaxLineRow) => carrier[row.uuid], [carrier]);

  /* On a company's own page a missing route is said once, by that page. */
  if (lacksIt && onServerLacksIt) return null;

  const rows = data?.rows ?? [];
  const filtered = Boolean(company || state || search);
  const blocked = failure !== null && (failure.kind === "needs-update" || failure.kind === "refused");

  const notice = failure ? (
    <FailureNotice failure={failure} what="fax lines" permission={FAX_PERMISSION} onRetry={() => void refetch()} />
  ) : !isPending && data === null ? (
    <StateNotice tone="failed" title="Could not read the fax lines">
      The server answered, but not with a list this screen can read.
    </StateNotice>
  ) : !isPending && rows.length === 0 ? (
    <StateNotice tone="empty" title={filtered ? "No fax line matches those filters" : companyUuid ? "This company has no fax line" : "No fax lines yet"}>
      {filtered
        ? "Change the search, the company or the state above."
        : "A fax line appears here when a company adds one in its own portal."}
    </StateNotice>
  ) : undefined;

  return (
    /* On the Fax lines screen the card takes what the window has left and its
       table box is never shorter than six rows (DataTable); it is not clipped,
       so that its own least height can count that floor. Inside a company's
       page it is as tall as its rows, up to a limit. */
    <div
      className={`flex min-w-0 flex-col rounded-xl border border-grey-300 bg-white ${embedded ? "max-h-[520px] overflow-hidden" : "flex-1"}`}
      data-testid="fax-lines-panel"
    >
      <div className="shrink-0 border-b border-grey-300 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox
            id="fax-search"
            label="Search fax lines"
            placeholder={companyUuid ? "Number or person" : "Number, company or person"}
            onSearch={onSearch}
            className="w-full sm:w-64"
          />
          <select
            id="fax-state"
            aria-label="State"
            value={state}
            disabled={blocked}
            onChange={(event) => {
              setState(event.target.value);
              setPage(1);
            }}
            className={selectClass}
          >
            {FAX_LINE_STATES.map((choice) => (
              <option key={choice.value || "any"} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
          {company && !companyUuid ? (
            <span
              className="flex h-8 min-w-0 max-w-full items-center gap-1 rounded-lg border border-primary bg-primary/10 pl-3 pr-1 text-[13px] text-primary-900"
              data-testid="fax-company-pin"
            >
              <span className="min-w-0 truncate">Only {company.name}</span>
              <button
                type="button"
                aria-label={`Show every company’s fax lines again`}
                title="Show every company’s fax lines again"
                onClick={() => onCompany(null)}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md hover:bg-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>
        {companyUuid ? null : (
          /* Below 1024 px only: on a wide window the same words are the tooltips of the search and the funnel. */
          <div className="mt-2 text-[12px] leading-4 text-grey-700 lg:hidden">
            Search finds a line by its number, its company&rsquo;s name or its person. The funnel beside a company&rsquo;s name shows only that company&rsquo;s lines.
          </div>
        )}
      </div>

      <DataTable
        label="Fax lines"
        testId="fax-lines-table"
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        extraFor={extraFor}
        phase={isPending ? "loading" : isPlaceholderData ? "updating" : "ready"}
        notice={notice}
        skeletonRows={embedded ? 3 : 10}
        rowHeight={FAX_ROW_HEIGHT}
        showing={showing}
        fill={!embedded}
      />

      {/* Under the table, not over it: it arrives with the rows, and here its arrival moves none of them. */}
      {data && !notice ? (
        <div
          className="shrink-0 border-t border-grey-300 px-4 py-1.5 text-[12px] leading-4 text-grey-700 lg:truncate"
          title={includedPagesWords(data)}
          data-testid="fax-included-pages"
        >
          {includedPagesWords(data)}
        </div>
      ) : null}

      <Pager
        noun="fax lines"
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
};

export default FaxLinesPanel;
