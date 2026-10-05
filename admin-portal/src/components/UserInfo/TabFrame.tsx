/* What every list page of a company is made of, so they all speak alike:
 *
 *   TabFrame    the page: its title and one line of what it is, its tools on
 *               the right (wrapping under on a narrow window), and the list
 *   ToolButton  a tool with its word beside its icon
 *   the cells   a person, a status, money, a day or a moment - and "Not available"
 *               in words where the server sent nothing, never a 0 or a dash
 *               that could be read as one
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Pill, type PillTone } from "../BackOffice/Pill";
import { dayWords, knownNumber, knownText, momentWords } from "../BackOffice/words";

export const TabFrame = ({
  icon: Icon,
  title,
  description,
  tools,
  children,
  testId,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  tools?: ReactNode;
  children: ReactNode;
  testId?: string;
}) => (
  <section className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto border bg-white p-3 sm:p-4" data-testid={testId}>
    <header className="flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-600 text-primary ring-1 ring-inset ring-[#d7eef6]">
          <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-[16px]! font-semibold leading-5 text-secondary">{title}</h2>
          {description ? <div className="truncate text-[12.5px] leading-[18px] text-grey-700" title={description}>{description}</div> : null}
        </div>
      </div>
      {tools ? <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">{tools}</div> : null}
    </header>
    {children}
  </section>
);

export const ToolButton = ({
  icon: Icon,
  label,
  onClick,
  primary = false,
  pressed,
  iconOnly = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  primary?: boolean;
  pressed?: boolean;
  iconOnly?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    aria-pressed={pressed}
    title={label}
    className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl border px-3 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none ${
      primary
        ? "border-primary bg-primary text-white hover:bg-primary-500"
        : pressed
          ? "border-primary bg-primary-600 text-primary-900"
          : "border-[#d5e3ec] bg-white text-secondary hover:border-primary hover:text-primary-500"
    } ${iconOnly ? "w-9 px-0" : ""}`}
  >
    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
    {iconOnly ? null : <span className="max-[359px]:sr-only">{label}</span>}
  </button>
);

/* The shared number-with-flag field is drawn 160 px wide for a larger type,
   which cuts the last digits off; on these pages it is as wide as a number
   needs at the table's size. Laid on a wrapper round the list. */
export const WHOLE_NUMBERS = "[&_.call-log-phone_.form-control]:w-[10.75rem]! [&_.call-log-phone_.form-control]:text-[13px]! [&_.call-log-phone_.form-control]:h-7!";

/* Words in place of a figure the server did not send. */
export const NotSent = ({ children = "Not available" }: { children?: ReactNode }) => <span className="text-[12.5px] text-grey-600">{children}</span>;

/** A person: their name over their e-mail. */
export const PersonCell = ({ first, last, email }: { first: unknown; last?: unknown; email?: unknown }) => {
  const name = [knownText(first), knownText(last)].filter(Boolean).join(" ");
  const mail = knownText(email);
  return (
    <span className="flex min-w-0 flex-col leading-5">
      <span className="truncate text-[13px] font-semibold text-secondary" title={name || undefined}>
        {name || <NotSent>Name not set</NotSent>}
      </span>
      {mail ? (
        <a href={`mailto:${mail}`} className="truncate text-[12px] leading-4 text-primary-500 hover:underline" title={mail}>
          {mail}
        </a>
      ) : null}
    </span>
  );
};

/* A member's or a record's status, in words and a colour. */
const STATUS: Record<string, { word: string; tone: PillTone }> = {
  ACTIVE: { word: "Active", tone: "green" },
  INACTIVE: { word: "Inactive", tone: "slate" },
  PENDING: { word: "Pending", tone: "amber" },
  EXPIRED: { word: "Expired", tone: "red" },
  SUSPENDED: { word: "Suspended", tone: "amber" },
  COMPLETED: { word: "Completed", tone: "green" },
  SUCCESS: { word: "Paid", tone: "green" },
  PAID: { word: "Paid", tone: "green" },
  FAILED: { word: "Failed", tone: "red" },
  CANCELLED: { word: "Cancelled", tone: "slate" },
  CANCELED: { word: "Cancelled", tone: "slate" },
  REFUNDED: { word: "Refunded", tone: "blue" },
  /* A meeting under way. */
  START: { word: "In progress", tone: "blue" },
  /* How a call ended. */
  ANSWERED: { word: "Answered", tone: "green" },
  "NO ANSWER": { word: "No answer", tone: "amber" },
  MISSED: { word: "Missed", tone: "amber" },
  BUSY: { word: "Busy", tone: "amber" },
  VOICEMAIL: { word: "Voicemail", tone: "blue" },
};

export const StatusCell = ({ value }: { value: unknown }) => {
  const raw = knownText(value);
  if (!raw) return <NotSent />;
  const known = STATUS[raw.toUpperCase()];
  return <Pill tone={known?.tone ?? "slate"}>{known?.word ?? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()}</Pill>;
};

/** Money, right-aligned in a table: "$1,234.50"; words when it was not sent. */
export const MoneyCell = ({ value, align = "right" }: { value: unknown; align?: "right" | "left" }) => {
  const amount = knownNumber(value);
  if (amount === null) return <NotSent />;
  const text = `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  return <span className={`block whitespace-nowrap tabular-nums text-[13px] font-medium text-secondary ${align === "right" ? "lg:text-right" : ""}`}>{text}</span>;
};

/** A day ("12 Oct 2026") or a moment ("12 Oct 2026, 14:22"). */
export const DayCell = ({ value, withTime = false }: { value: unknown; withTime?: boolean }) => {
  const said = withTime ? momentWords(value) : dayWords(value);
  return said ? <span className="whitespace-nowrap tabular-nums text-[13px] text-grey-900">{said}</span> : <NotSent />;
};

/** Plain text, cut to one line with the whole of it on hover; words when it was not sent. */
export const TextCell = ({ value, strong = false }: { value: unknown; strong?: boolean }) => {
  const said = knownText(value);
  return said ? (
    <span className={`block truncate text-[13px] ${strong ? "font-medium text-secondary" : "text-grey-900"}`} title={said}>
      {said}
    </span>
  ) : (
    <NotSent />
  );
};

/** A count, as a plain figure; words when it was not sent. */
export const CountCell = ({ value }: { value: unknown }) => {
  const count = knownNumber(value);
  return count === null ? <NotSent /> : <span className="tabular-nums text-[13px] text-secondary">{count.toLocaleString("en-US")}</span>;
};

/** A payment's status in words and one of our pill colours: paid green, failed red, refunded blue, waiting amber. */
export const PaymentStatusCell = ({ value }: { value: unknown }) => {
  const raw = knownText(value);
  if (!raw) return <NotSent />;
  const normal = raw.toLowerCase();
  const label = normal.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  let tone: PillTone = "slate";
  if (["completed", "complete", "success", "successful", "paid"].includes(normal)) tone = "green";
  else if (["failed", "failure", "declined", "cancel", "cancelled", "canceled", "error"].includes(normal)) tone = "red";
  else if (["refunded", "refund", "reversed"].includes(normal)) tone = "blue";
  else if (["pending", "processing", "initiated", "in progress"].includes(normal)) tone = "amber";
  return <Pill tone={tone}>{label}</Pill>;
};
