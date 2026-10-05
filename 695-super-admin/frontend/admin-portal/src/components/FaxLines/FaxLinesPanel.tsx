/* The fax lines list with its filters and paging.
 *
 * Used twice: by the Fax lines screen (every line on the platform) and by a
 * company's Plan Details (that company's lines only).
 *
 * THE WHOLE OF A LINE IS IN SIGHT. The state of a line and what the carrier
 * says about it are what this list is opened for, so they are never off the
 * right edge. The list is laid out by the width of its own box (faxLines.ts,
 * faxLayoutFor): eight columns where there is room for eight; five where
 * there is not, with two things folded into a cell; and a card for each line
 * when the box is narrower still. Nothing is shrunk to fit and nothing has to
 * be scrolled sideways.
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
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ListFilter, RotateCw, X } from "lucide-react";
import { Link } from "react-router";
import DataTable, { OneLine, TwoLines, type Column } from "../BackOffice/DataTable";
import { FailureNotice, StateNotice } from "../BackOffice/Notice";
import Pager from "../BackOffice/Pager";
import { Pill, type PillTone } from "../BackOffice/Pill";
import SearchBox from "../BackOffice/SearchBox";
import { failureWords, readFailure, type Failure } from "../BackOffice/failure";
import { useBoxWidth } from "../BackOffice/useBoxWidth";
import { idInPath } from "../BackOffice/words";
import { askCarrierAboutLine, getFaxLines } from "./action";
import UsageMeter from "./UsageMeter";
import {
  CARRIER_ID_NOT_KNOWN,
  FAX_LINE_STATES,
  carrierWords,
  companyPinOf,
  faxLayoutFor,
  faxLinesRequest,
  includedPagesWords,
  readFaxLines,
  underTheMeter,
  type CarrierWords,
  type CompanyPin,
  type FaxLayout,
  type FaxLineRow,
  type LineStateKind,
} from "./faxLines";

export const FAX_PERMISSION = "fax.view";

/* A little taller than the usual row, for the meter's bar between its two
   lines - and no more, so that a window 800 px tall shows eight lines. A
   sentence that does not fit its cell is cut with an ellipsis and is whole in
   the tooltip; on a card it is whole. */
const FAX_ROW_HEIGHT = 50;

type CarrierState =
  | { phase: "asking" }
  | { phase: "answered"; words: CarrierWords | null }
  | { phase: "failed"; failure: Failure };

const STATE_TONE: Record<LineStateKind, PillTone> = { live: "green", released: "amber", gone: "slate", unknown: "slate" };
const stateTone = (row: FaxLineRow): PillTone => (row.state.dueTonight ? "red" : STATE_TONE[row.state.kind]);

const askButton =
  "shrink-0 rounded-lg border border-grey-400 bg-white px-2.5 py-1 text-[12px] font-medium text-secondary hover:border-primary hover:text-primary";

const CARRIER_ID_TITLE = "No carrier id on record. The platform holds no carrier id for this line; the carrier is asked about it by its number.";

/* What the carrier said, or why it did not: a few words, and the rest of it. */
const carrierSaid = (state: Exclude<CarrierState, { phase: "asking" }>): { brief: string; main: string; rest: string | null } => {
  if (state.phase === "failed") {
    /* The server's own sentence is shown: that the line was not found, or that the carrier could not be asked just now. */
    const rest =
      state.failure.kind === "failed" || state.failure.kind === "session"
        ? failureWords(state.failure, "what the carrier says", FAX_PERMISSION).body
        : null;
    if (state.failure.kind === "needs-update") return { brief: "Needs the server update", main: "Asking needs the server update", rest };
    if (state.failure.kind === "refused") return { brief: "No access", main: "No access to ask the carrier", rest };
    return { brief: "No answer", main: "No answer from the carrier", rest };
  }
  if (!state.words) return { brief: "Not readable", main: "The carrier’s answer could not be read", rest: null };
  return { brief: state.words.brief, main: state.words.headline, rest: state.words.lines.join(" · ") || null };
};

/**
 * The Ask the carrier button and what came back. Always offered: the server
 * asks the carrier about a line by its NUMBER, so a line with no carrier id
 * on record can be asked about - and is the line most worth asking about.
 * The note says what is missing; it hides nothing.
 */
const CarrierCell = memo(
  ({ row, state, onAsk, card = false }: { row: FaxLineRow; state: CarrierState | undefined; onAsk: (uuid: string) => void; card?: boolean }) => {
    if (!row.uuid) return <span className="text-[12px] text-grey-700">Line id not sent</span>;
    if (!state) {
      return (
        <span className={card ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" : "flex min-w-0 flex-col items-start gap-0.5"}>
          <button type="button" className={askButton} onClick={() => onAsk(row.uuid)}>
            Ask the carrier
          </button>
          {row.carrierIdKnown === false ? (
            <span
              className={`max-w-full text-[12px] leading-4 text-grey-700 ${card ? "" : "truncate"}`}
              title={CARRIER_ID_TITLE}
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

    const said = carrierSaid(state);
    return (
      <span className="flex min-w-0 items-center gap-2" data-testid="carrier-answer">
        {card ? (
          <span className="min-w-0 flex-1 text-[13px] leading-5">
            <span className="block break-words text-secondary">{said.main}</span>
            {said.rest ? <span className="block break-words text-[12px] leading-4 text-grey-700">{said.rest}</span> : null}
          </span>
        ) : (
          <TwoLines main={said.brief} sub={said.rest} title={[said.main, said.rest].filter(Boolean).join(" — ")} />
        )}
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
  },
);
CarrierCell.displayName = "CarrierCell";

/* A company's name, as a link to its plan details, and the funnel that narrows the list to it. */
const CompanyName = ({ row, onCompany }: { row: FaxLineRow; onCompany: (pin: CompanyPin) => void }) => {
  const pin = companyPinOf(row);
  if (!pin) return <OneLine>{row.company.name}</OneLine>;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Link
        to={`/company-info/${idInPath(pin.uuid)}/plan-details`}
        title={`${pin.name} — open its plan details`}
        className="min-w-0 truncate font-semibold leading-5 text-secondary hover:text-primary-500 hover:underline"
      >
        {pin.name}
      </Link>
      <button
        type="button"
        aria-label={`Show only ${pin.name}’s fax lines`}
        title={`Show only ${pin.name}’s fax lines`}
        onClick={() => onCompany(pin)}
        className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-grey-700 hover:bg-[#f2f4f7] hover:text-primary"
      >
        <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
  );
};

const StateCell = ({ row }: { row: FaxLineRow }) => (
  <span className="block min-w-0" title={[row.state.words, row.state.detail].filter(Boolean).join(" — ")}>
    <Pill tone={stateTone(row)}>{row.state.brief}</Pill>
    {row.state.detail ? <span className="mt-0.5 block truncate text-[12px] leading-4 text-grey-700">{row.state.detail}</span> : null}
  </span>
);

const LICENCE_ALERT_TONE: Partial<Record<FaxLineRow["licence"]["tone"], PillTone>> = { ending: "amber", ended: "red" };

/* The licence in a column of its own. One that is cancelled, ending or ended
   says so in colour under what it is: it is the thing an operator must not miss. */
const LicenceCell = ({ row }: { row: FaxLineRow }) => {
  const { licence } = row;
  const tone = licence.alert ? LICENCE_ALERT_TONE[licence.tone] : undefined;
  const title = [licence.words, licence.detail].filter(Boolean).join(" — ");
  if (!tone || !licence.alert) return <TwoLines main={licence.words} sub={licence.detail} title={title} />;
  return (
    <span className="block min-w-0" title={title} data-licence-alert={licence.tone}>
      <span className="block truncate leading-5 text-secondary">{licence.words}</span>
      <Pill tone={tone} dense>
        {licence.alert}
      </Pill>
    </span>
  );
};

type FaxColumn = Column<FaxLineRow, CarrierState | undefined>;

const numberCell = (row: FaxLineRow) => <span className="tabular-nums">{row.number}</span>;
const personCell = (row: FaxLineRow) => (row.assigned ? <OneLine>{row.person}</OneLine> : <span className="text-grey-700">Nobody</span>);

/* Eight columns, one thing each: for a box wide enough to show all eight.
   WHO COMES FIRST - the company that bought the line and the person who holds
   it - then the number and what it costs and uses. */
const fullColumns = (onAsk: (uuid: string) => void, onCompany: (pin: CompanyPin) => void): FaxColumn[] => [
  { key: "company", header: "Company", width: 200, cell: (row) => <CompanyName row={row} onCompany={onCompany} /> },
  { key: "person", header: "Belongs to", width: 150, cell: personCell },
  { key: "number", header: "Fax number", width: 150, cell: (row) => <OneLine strong>{numberCell(row)}</OneLine> },
  { key: "added", header: "Added", width: 100, cell: (row) => <OneLine>{row.addedOn}</OneLine> },
  { key: "licence", header: "Licence", width: 250, cell: (row) => <LicenceCell row={row} /> },
  { key: "usage", header: "Pages this month", width: 260, cell: (row) => <UsageMeter usage={row.usage} /> },
  { key: "state", header: "State", width: 235, cell: (row) => <StateCell row={row} /> },
  { key: "carrier", header: "The carrier says", width: 235, cell: (row, extra) => <CarrierCell row={row} state={extra} onAsk={onAsk} /> },
];

/* Five columns, two things in a cell - who first - so that the state and the carrier are
   in sight on a laptop without scrolling sideways. Their widths add up to the
   least the box can be for this layout (faxLines.ts, FAX_FOLDED_FROM). */
const foldedColumns = (onAsk: (uuid: string) => void, onCompany: (pin: CompanyPin) => void): FaxColumn[] => [
  {
    key: "company",
    header: "Company · belongs to",
    width: 170,
    cell: (row) => (
      <span className="block min-w-0">
        <CompanyName row={row} onCompany={onCompany} />
        <span className="block truncate text-[12px] leading-4 text-grey-700" title={row.person}>
          {row.person}
        </span>
      </span>
    ),
  },
  {
    key: "number",
    header: "Fax number · added",
    width: 140,
    cell: (row) => (
      <TwoLines main={<span className="font-medium">{numberCell(row)}</span>} sub={`added ${row.addedOn}`} title={`${row.number} — added ${row.addedOn}`} />
    ),
  },
  /* On a company's own page there is no company to name: the cell is whose line it is. */
  { key: "person", header: "Belongs to", width: 170, cell: personCell },
  {
    key: "usage",
    header: "Pages this month · licence",
    width: 290,
    cell: (row) => <UsageMeter usage={row.usage} under={underTheMeter(row)} />,
  },
  { key: "state", header: "State", width: 180, cell: (row) => <StateCell row={row} /> },
  { key: "carrier", header: "The carrier says", width: 160, cell: (row, extra) => <CarrierCell row={row} state={extra} onAsk={onAsk} /> },
];

/* A card for one line: everything about it, each sentence whole. */
const FaxLineCard = memo(
  ({
    row,
    state,
    showCompany,
    onAsk,
    onCompany,
  }: {
    row: FaxLineRow;
    state: CarrierState | undefined;
    showCompany: boolean;
    onAsk: (uuid: string) => void;
    onCompany: (pin: CompanyPin) => void;
  }) => (
    <article className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-[#e4e9f1] bg-white px-3.5 py-3 text-[13px] leading-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]" data-fax-card data-fax-line>
      {/* Who first: the company and the person who holds the line; then the number. */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="min-w-0 flex-1">{showCompany ? <CompanyName row={row} onCompany={onCompany} /> : <span className="truncate font-medium tabular-nums text-secondary">{row.number}</span>}</div>
        <span className="min-w-0 shrink">
          <Pill tone={stateTone(row)} title={row.state.words}>
            {row.state.brief}
          </Pill>
        </span>
      </div>
      <div className="break-words text-[12px] leading-4 text-grey-700">
        {row.assigned ? <>Belongs to <span className="font-medium text-grey-900">{row.person}</span></> : "Belongs to nobody"}
      </div>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[12px] leading-4 text-grey-700">
        {showCompany ? <span className="text-[13px] font-medium tabular-nums text-secondary">{row.number}</span> : null}
        <span>added {row.addedOn}</span>
      </div>
      {row.state.detail ? <div className="break-words text-[12px] leading-4 text-grey-700">{row.state.detail}</div> : null}
      <UsageMeter usage={row.usage} wrap />
      <div className="break-words text-[12px] leading-4 text-grey-800" data-licence-alert={row.licence.alert ? row.licence.tone : undefined}>
        <span className="text-grey-700">Licence: </span>
        {row.licence.words}
        {row.licence.detail ? <span className="text-grey-700"> &middot; {row.licence.detail}</span> : null}
        {row.licence.alert && LICENCE_ALERT_TONE[row.licence.tone] ? (
          <span className="mt-1 block">
            <Pill tone={LICENCE_ALERT_TONE[row.licence.tone] ?? "amber"} dense>
              {row.licence.alert}
            </Pill>
          </span>
        ) : null}
      </div>
      <CarrierCell row={row} state={state} onAsk={onAsk} card />
    </article>
  ),
);
FaxLineCard.displayName = "FaxLineCard";

/* The cards' box: it scrolls up and down inside itself like the table's, and never sideways. */
const CardList = ({
  children,
  busy,
  dimmed,
  fill,
  showing,
}: {
  children: ReactNode;
  busy: boolean;
  dimmed: boolean;
  fill: boolean;
  showing: string;
}) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [showing]);
  return (
    <div
      ref={box}
      role="region"
      aria-label="Fax lines"
      aria-busy={busy}
      tabIndex={0}
      data-testid="fax-lines-cards"
      style={fill ? { minHeight: 480 } : undefined}
      className={`@container relative w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain bg-[#f8fafc] outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
        fill ? "[contain:size]" : "min-h-0"
      }`}
    >
      <div className={`grid grid-cols-1 gap-2 p-2 @[640px]:grid-cols-2 ${dimmed ? "opacity-60" : ""}`}>{children}</div>
    </div>
  );
};

const selectClass =
  "h-8 min-w-0 max-w-full rounded-lg border border-grey-400 bg-white px-2 text-[13px] text-secondary outline-none focus:border-primary";
const rowKey = (row: FaxLineRow) => row.key;

interface FaxLinesPanelProps {
  /** Only this company's lines; the company filter and column are left out. */
  companyUuid?: string;
  /** Inside another page: the list takes a bounded height of its own. */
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
  const [panel, panelWidth] = useBoxWidth<HTMLDivElement>();
  const layout: FaxLayout = faxLayoutFor(panelWidth);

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

  const columns = useMemo<FaxColumn[]>(() => {
    const all = layout === "full" ? fullColumns(onAsk, onCompany) : foldedColumns(onAsk, onCompany);
    /* On a company's own page the company is not named; with every company's lines the folded "belongs to" is in the company's cell. */
    /* On a company's own page the company is known: the number leads, as it always has. */
    if (companyUuid) {
      const rest = all.filter((column) => column.key !== "company");
      return [...rest.filter((column) => column.key === "number"), ...rest.filter((column) => column.key !== "number")];
    }
    return layout === "full" ? all : all.filter((column) => column.key !== "person");
  }, [layout, companyUuid, onAsk, onCompany]);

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
    /* On the Fax lines screen the panel takes what the window has left and its
       list is never shorter than a floor of its own; it is not clipped, so
       that its own least height can count that floor. Inside a company's page
       it is as tall as its lines, up to a limit. */
    <div
      ref={panel}
      className={`flex min-w-0 flex-col rounded-xl border border-grey-300 bg-white ${embedded ? "max-h-[520px] overflow-hidden" : "flex-1"}`}
      data-testid="fax-lines-panel"
      data-layout={layout}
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
                aria-label={"Show every company’s fax lines again"}
                title={"Show every company’s fax lines again"}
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

      {layout === "cards" ? (
        <CardList busy={isPending || isPlaceholderData} dimmed={isPlaceholderData} fill={!embedded} showing={showing}>
          {notice ? (
            <div className="col-span-full rounded-xl border border-grey-300 bg-white">{notice}</div>
          ) : isPending ? (
            Array.from({ length: embedded ? 2 : 4 }, (_, index) => (
              <div key={`skeleton-${index}`} aria-hidden="true" className="flex h-[176px] flex-col gap-3 rounded-xl border border-grey-300 bg-white p-3">
                <span className="h-3.5 w-32 animate-pulse rounded bg-[#eef1f5]" />
                <span className="h-3 w-44 animate-pulse rounded bg-[#eef1f5]" />
                <span className="h-3 w-full animate-pulse rounded bg-[#eef1f5]" />
                <span className="h-3 w-40 animate-pulse rounded bg-[#eef1f5]" />
              </div>
            ))
          ) : (
            rows.map((row) => (
              <FaxLineCard key={row.key} row={row} state={carrier[row.uuid]} showCompany={!companyUuid} onAsk={onAsk} onCompany={onCompany} />
            ))
          )}
        </CardList>
      ) : (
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
      )}

      {/* Under the list, not over it: it arrives with the lines, and here its arrival moves none of them. */}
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
