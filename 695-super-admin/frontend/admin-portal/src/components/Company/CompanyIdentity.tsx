/* The top of the Manage drawer: which company this is, and who holds it.
 *
 * Two parts, laid out for a short screen first:
 *
 *   CompanyHeading   stays in view above the drawer's one scroll area: the
 *                    company's name, its status in words, "On trial", who
 *                    changed the status last, and the switch for the details.
 *   CompanyIdentity  the first thing in the scroll area: the person who holds
 *                    the account with their e-mail and phone, then the plan,
 *                    seats, end date and wallet (the drawer's own, `children`),
 *                    then - when the details are shown - a short id that copies
 *                    the whole one, how long it has been a customer, where it
 *                    is, its users and numbers, the verified marks and the ways
 *                    into the company's own screens.
 *
 * The details are shown at first on a window with room for them as well as a
 * tab's inputs and its docked action, and folded away on a short one or a
 * phone; whoever opens or folds them is remembered for the browser session
 * (companyIdentity.ts). Folded, they are still on the page, hidden.
 *
 * Two requests, made when the drawer opens and kept a minute per company:
 * the company's earliest user (member/list) and its record (company/info).
 * Both through the quiet client: one that fails says "Not available" in its
 * own place, with no toast and no sign-out, and the tabs below never wait
 * for either. Nothing here is logged.
 */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { Link } from "react-router";
import { ArrowUpRight, BadgeCheck, CalendarDays, Check, ChevronDown, CircleDashed, Copy, Mail, MapPin, Phone, ShieldQuestion, UsersRound } from "lucide-react";
import { ask } from "../BackOffice/quietClient";
import { failureWords, readFailure } from "../BackOffice/failure";
import { idInPath } from "../BackOffice/words";
import { leaveQuestions } from "@/lib/leaveGuard";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { ROUTE as INFO_ROUTE } from "../UserInfo/route";
import { companyFacts, detailsOpenAtFirst, earliestUserAsk, initialsOf, readDetailsChoice, readOwner, readPlace, readRecordCounts, writeDetailsChoice, type Owner } from "./companyIdentity";

const KEPT = { staleTime: 60_000, gcTime: 5 * 60_000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false } as const;
const NOT_AVAILABLE = "Not available";

/* ---- how much is shown ------------------------------------------------------------ */

/* sessionStorage itself can throw (storage blocked for the site). */
const sessionStore = () => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const onResize = (changed: () => void) => {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
};
const roomyNow = () => detailsOpenAtFirst(window.innerWidth, window.innerHeight);

type Details = { open: boolean; toggle: () => void; id: string };

/* Shown, with no switch, wherever there is no provider. */
const DetailsContext = createContext<Details>({ open: true, toggle: () => {}, id: "" });

/** Holds whether the details are shown, for the heading's switch and the identity below it. */
export const IdentityDetailsProvider = ({ children }: { children: ReactNode }) => {
  const [chosen, setChosen] = useState<boolean | null>(() => readDetailsChoice(sessionStore()));
  /* Until somebody chooses, the window decides - and goes on deciding as it is resized. */
  const roomy = useSyncExternalStore(onResize, roomyNow, () => true);
  const open = chosen ?? roomy;
  const toggle = useCallback(() => {
    const next = !open;
    setChosen(next);
    writeDetailsChoice(sessionStore(), next);
  }, [open]);
  const id = `${useId()}-details`;
  const value = useMemo(() => ({ open, toggle, id }), [open, toggle, id]);
  return <DetailsContext.Provider value={value}>{children}</DetailsContext.Provider>;
};

/* ---- small parts ------------------------------------------------------------------ */

/** Copies `text`; says "Copied" (or that it could not) for a moment, out loud too. */
export const CopyButton = ({ text, label, testId }: { text: string; label: string; testId?: string }) => {
  const [said, setSaid] = useState<"" | "copied" | "failed">("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("copied");
    } catch {
      setSaid("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaid(""), 1600);
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${label}`}
      title={said === "failed" ? "Could not copy - select it instead" : `Copy ${label}`}
      className="inline-grid h-6 w-6 shrink-0 place-items-center rounded-md text-grey-700 outline-none transition-colors hover:bg-primary-600 hover:text-primary-900 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none"
      data-testid={testId}
    >
      {said === "copied" ? <Check className="h-3.5 w-3.5 text-[#0b6b4c]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      <span className="sr-only" aria-live="polite">
        {said === "copied" ? "Copied" : said === "failed" ? "Could not copy" : ""}
      </span>
    </button>
  );
};

const Mark = ({ ok, yes, no, unknown }: { ok: boolean | null; yes: string; no: string; unknown: string }) => {
  const tone = ok === true ? "bg-[#e7f4ef] text-[#0b6b4c]" : ok === false ? "bg-[#fbf3e2] text-[#8a5f0b]" : "bg-[#eef1f5] text-[#475467]";
  const Icon = ok === true ? BadgeCheck : ok === false ? CircleDashed : ShieldQuestion;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium leading-4 ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {ok === true ? yes : ok === false ? no : unknown}
    </span>
  );
};

const companyName = (company: Record<string, unknown>) => (typeof company.name === "string" && company.name.trim() ? company.name : "Company");

/* ---- the line that stays in view ---------------------------------------------------- */

export const CompanyHeading = ({
  company,
  status,
  statusNote,
}: {
  company: Record<string, unknown>;
  /** The status pill, as the drawer draws it. */
  status: ReactNode;
  /** Who changed the status last, when the drawer says so: one line. */
  statusNote?: ReactNode;
}) => {
  const { open: detailsOpen, toggle: onToggleDetails, id: detailsId } = useContext(DetailsContext);
  const facts = companyFacts(company);
  const name = companyName(company);
  return (
    <div className="shrink-0 border-b border-grey-300 px-4 pb-2 sm:px-5" data-testid="company-heading">
      {/* One line from a tablet up (a long name is cut, whole in its tooltip); on a phone the name has a line of its own. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap">
        <h3 className="min-w-0 max-w-full truncate text-[17px]! font-semibold leading-6 tracking-[-0.01em] text-secondary" title={name}>
          {name}
        </h3>
        {status}
        {facts.trial === true ? <span className="inline-flex items-center rounded-full bg-[#fbf3e2] px-2.5 py-0.5 text-[12px] font-semibold text-[#8a5f0b]">On trial</span> : null}
        <button
          type="button"
          onClick={() => {
            onToggleDetails();
            /* Opened while the drawer is scrolled down: bring the details into sight. */
            if (!detailsOpen && detailsId) window.requestAnimationFrame(() => document.getElementById(detailsId)?.scrollIntoView({ block: "nearest" }));
          }}
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          title={detailsOpen ? "Fold away the ID, customer since, address, users, numbers, verified marks and links" : "Show the ID, customer since, address, users, numbers, verified marks and links"}
          className="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-primary-500 outline-none transition-colors hover:bg-primary-600 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none"
          data-testid="identity-details-toggle"
        >
          {/* On a phone one word, so the name, the status and the switch share a line. */}
          <span className="sm:hidden">Details</span>
          <span className="hidden sm:inline">{detailsOpen ? "Fewer details" : "More details"}</span>
          <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${detailsOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>
      {statusNote}
    </div>
  );
};

/* ---- who holds the account --------------------------------------------------------- */

const FRAME = "flex min-w-0 items-start gap-2.5 rounded-xl border border-[#e4e9f1] bg-[#f8fbfd] px-3 py-2.5";

const OwnerCard = ({ uuid, detailsOpen }: { uuid: string; detailsOpen: boolean }) => {
  const owner = useQuery({
    queryKey: ["companyIdentity", "owner", uuid],
    queryFn: () => ask({ method: INFO_ROUTE.COMPANY_MEMBER_LIST.METHOD, url: INFO_ROUTE.COMPANY_MEMBER_LIST.URL, data: earliestUserAsk(uuid) }),
    select: readOwner,
    ...KEPT,
  });

  if (owner.isPending) {
    return (
      <div className={`${FRAME} min-h-[60px]`} aria-busy="true" aria-label="Loading the account owner" data-testid="identity-owner-loading">
        <span className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-[#e8edf3] motion-reduce:animate-none" />
        <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
          <span className="h-3 w-40 max-w-full animate-pulse rounded bg-[#e8edf3] motion-reduce:animate-none" />
          <span className="h-3 w-56 max-w-full animate-pulse rounded bg-[#e8edf3] motion-reduce:animate-none" />
        </div>
      </div>
    );
  }

  if (owner.isError || owner.data === null || owner.data === undefined) {
    const words = owner.isError ? failureWords(readFailure(owner.error), "the company's users") : null;
    return (
      <div className={FRAME} data-testid="identity-owner-missing">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#eef1f5] text-[#475467]">
          <UsersRound className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-grey-700">Account owner</div>
          <div className="text-[14px] font-semibold leading-5 text-grey-700">{NOT_AVAILABLE}</div>
          <div className="mt-0.5 text-[12px] leading-[17px] text-grey-700">{words ? words.body : "The server answered, but not with the company's users."}</div>
        </div>
        {words?.canRetry ? (
          <button
            type="button"
            onClick={() => void owner.refetch()}
            className="shrink-0 rounded-lg border border-grey-400 bg-white px-2.5 py-1 text-[12.5px] font-medium text-secondary hover:border-primary hover:text-primary"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  if (owner.data.state === "none") {
    return (
      <div className={FRAME} data-testid="identity-owner-none">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#eef1f5] text-[#475467]">
          <UsersRound className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-grey-700">Account owner</div>
          <div className="text-[14px] font-semibold leading-5 text-secondary">No users on record</div>
          <div className="mt-0.5 text-[12px] leading-[17px] text-grey-700">The server lists no users for this company.</div>
        </div>
      </div>
    );
  }

  return <OwnerFound owner={owner.data.owner} detailsOpen={detailsOpen} />;
};

const OwnerFound = ({ owner, detailsOpen }: { owner: Owner; detailsOpen: boolean }) => {
  const { person } = owner;
  const initials = initialsOf(person.name) ?? initialsOf(person.email);
  return (
    <div className={FRAME} data-testid="identity-owner" data-kind={owner.kind}>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-[12px] font-semibold text-white" aria-hidden="true">
        {initials ?? <UsersRound className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-x-2">
          <span className="min-w-0 truncate text-[14.5px] font-semibold leading-5 text-secondary" title={person.name ?? undefined} data-testid="identity-owner-name">
            {person.name ?? "Name not set"}
          </span>
          <span
            className={`shrink-0 rounded-full px-2 py-px text-[11px] font-semibold leading-4 ${owner.kind === "owner" ? "bg-primary-600 text-primary-900 ring-1 ring-inset ring-[#cdeaf4]" : "bg-[#eef1f5] text-[#475467]"}`}
            title={owner.why}
            data-testid="identity-owner-label"
          >
            {owner.label}
          </span>
          {/* An account owner is an administrator by definition: on a phone the name has the room instead. */}
          {person.role ? (
            <span className={`shrink-0 text-[12px] text-grey-700 ${owner.kind === "owner" ? "hidden sm:inline" : ""}`}>{person.role.charAt(0) + person.role.slice(1).toLowerCase()}</span>
          ) : null}
        </div>
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] leading-5 sm:flex-nowrap">
          {person.email ? (
            <span className="flex min-w-0 max-w-full items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 shrink-0 text-grey-700" aria-hidden="true" />
              <a href={`mailto:${person.email}`} className="min-w-0 truncate text-primary-500 underline-offset-2 hover:underline" title={person.email} data-testid="identity-owner-email">
                {person.email}
              </a>
              <CopyButton text={person.email} label="e-mail address" testId="identity-copy-email" />
            </span>
          ) : (
            <span className="text-grey-700">E-mail: {NOT_AVAILABLE}</span>
          )}
          {person.phone ? (
            <span className="flex min-w-0 max-w-full shrink-0 items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 shrink-0 text-grey-700" aria-hidden="true" />
              <a href={`tel:${person.phone}`} className="min-w-0 truncate text-grey-900 tabular-nums" title={person.phone} data-testid="identity-owner-phone">
                {person.phone}
              </a>
            </span>
          ) : null}
        </div>
        {/* Why the person is called that: with the details (and in the label's tooltip). */}
        <div className={`mt-1 text-[12px] leading-[17px] text-grey-700 ${detailsOpen ? "" : "hidden"}`} data-testid="identity-owner-why">
          {owner.why}
        </div>
      </div>
    </div>
  );
};

/* ---- the identity, at the top of the scroll area ------------------------------------- */

const CompanyIdentity = ({
  company,
  children,
}: {
  company: Record<string, unknown>;
  /** The plan, seats, end date and wallet. */
  children: ReactNode;
}) => {
  const { open: detailsOpen, id: detailsId } = useContext(DetailsContext);
  const dispatch = useDispatch();
  const facts = companyFacts(company);
  const uuid = facts.id;
  const name = companyName(company);

  const record = useQuery({
    queryKey: ["companyIdentity", "record", uuid],
    queryFn: () => ask({ method: INFO_ROUTE.COMPANY_INFO.METHOD, url: `${INFO_ROUTE.COMPANY_INFO.URL}/${idInPath(uuid as string)}` }),
    select: (body: unknown) => ({ place: readPlace(body), counts: readRecordCounts(body) }),
    enabled: uuid !== null,
    ...KEPT,
  });

  /* The list row's counts leave out deleted users and numbers; the record's
     are the fallback when the row carries none. */
  const people = facts.people ?? record.data?.counts?.people ?? null;
  const numbers = facts.numbers ?? record.data?.counts?.numbers ?? null;
  const place = record.isPending ? null : record.isError || !record.data?.place ? NOT_AVAILABLE : record.data.place.text;

  /* Into the company's own screens. The drawer closes on the way; with
     something unsaved in it, the route blocker asks first and closes it on
     "leave" (Widgets/SideDrawer/LeaveBlocker). */
  const leaving = () => {
    if (leaveQuestions("drawer").length === 0) dispatch(setCloseDrawer());
  };
  const linkClass =
    "inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#dfe7f0] bg-white px-2.5 text-[12.5px] font-medium text-secondary outline-none transition-colors hover:border-primary hover:text-primary-500 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none";

  return (
    <section className="@container/identity flex min-w-0 flex-col gap-2 px-4 py-2.5 sm:px-5" aria-label={`${name}: who it is`} data-testid="company-identity">
      {uuid ? <OwnerCard uuid={uuid} detailsOpen={detailsOpen} /> : null}

      <div>{children}</div>

      <div id={detailsId || undefined} className={`min-w-0 flex-col gap-2.5 ${detailsOpen ? "flex" : "hidden"}`} data-testid="identity-details">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 text-[12.5px] leading-5 text-grey-700" data-testid="identity-meta">
          {uuid ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <span className="text-grey-700">ID</span>
              <code className="rounded bg-[#f2f5f9] px-1.5 py-px font-mono text-[11.5px] text-grey-900" title={uuid}>
                {facts.shortId}
              </code>
              <CopyButton text={uuid} label="company ID" testId="identity-copy-id" />
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 whitespace-nowrap" data-testid="identity-since">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Customer since {facts.since ?? NOT_AVAILABLE.toLowerCase()}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1" data-testid="identity-place">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {record.isPending ? (
              <span aria-hidden="true" className="inline-block h-3 w-24 animate-pulse rounded bg-[#eef1f5] motion-reduce:animate-none" />
            ) : (
              <span className="min-w-0 truncate" title={place ?? "No address on record"}>
                {place ?? "No address on record"}
              </span>
            )}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="identity-marks">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#f2f5f9] px-2 py-0.5 text-[12px] font-medium leading-4 text-grey-900" data-testid="identity-people">
              {people === null ? `Users: ${NOT_AVAILABLE.toLowerCase()}` : `${people.toLocaleString("en-US")} ${people === 1 ? "user" : "users"}`}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#f2f5f9] px-2 py-0.5 text-[12px] font-medium leading-4 text-grey-900" data-testid="identity-numbers">
              {numbers === null ? `Numbers: ${NOT_AVAILABLE.toLowerCase()}` : `${numbers.toLocaleString("en-US")} ${numbers === 1 ? "number" : "numbers"}`}
            </span>
            <Mark ok={facts.emailVerified} yes="E-mail verified" no="E-mail not verified" unknown="E-mail check not known" />
            <Mark ok={facts.paymentVerified} yes="Payment verified" no="Payment not verified" unknown="Payment check not known" />
          </div>
          {uuid ? (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <Link to={`/company-info/${idInPath(uuid)}/dashboard`} state={{ company_uuid: uuid }} onClick={leaving} className={linkClass}>
                Open company
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link to={`/company-info/${idInPath(uuid)}/members`} state={{ company_uuid: uuid }} onClick={leaving} className={linkClass}>
                View members
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
};

export default CompanyIdentity;
