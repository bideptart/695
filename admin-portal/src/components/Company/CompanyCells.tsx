/* What a company's row says, drawn - the same pieces on the table (1024 px
 * and up) and on a card (below), so the two cannot disagree.
 *
 * The table puts every cell inside a <p>, so these are spans throughout.
 */
import { Check, CreditCard, Mail, Phone, X } from "lucide-react";
import { Pill } from "../BackOffice/Pill";
import { moneyOf, periodOf, planOf, seatsOf, statusWords } from "./companyRow";

type Row = Record<string, unknown>;

export const StatusCell = ({ row }: { row: Row }) => {
  const status = statusWords(row);
  const period = status.kind === "expired" ? periodOf(row) : null;
  const overdue = period && period.days !== null && period.days < 0 ? `, ${-period.days} ${period.days === -1 ? "day" : "days"} overdue` : "";
  /* The company's Stripe mode, when the server says it (apply-stripe-modes.sh): Test or Live. */
  const mode = row.stripe_mode === "live" || row.stripe_mode === "test" ? row.stripe_mode : null;
  const statusPill = (
    /* Below 1536 px a long word ("Registration pending") takes two lines in its pill, so the table fits a laptop. */
    <span
      className="inline-flex max-w-[6.75rem] min-[1536px]:max-w-full [&>span]:rounded-[10px] [&>span>span]:whitespace-normal [&>span>span]:leading-[14px] min-[1536px]:[&>span>span]:whitespace-nowrap"
      data-testid="company-status"
      data-kind={status.kind}
    >
      <Pill tone={status.tone} title={`${status.title}${overdue}`}>
        {status.word}
      </Pill>
    </span>
  );
  if (!mode) return statusPill;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {statusPill}
      <span data-testid="company-stripe-mode" data-mode={mode}>
        <Pill tone={mode === "live" ? "green" : "amber"} dense title={mode === "live" ? "Pays with Stripe live keys: real money" : "Pays with Stripe test keys: test cards, no real money"}>
          {mode === "live" ? "Live" : "Test"}
        </Pill>
      </span>
    </span>
  );
};

export const PlanCell = ({ row }: { row: Row }) => {
  const plan = planOf(row);
  if (!plan.name) return <span className="text-[13px] text-grey-700">No plan</span>;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="max-w-[7.5rem] truncate text-[13px] font-medium leading-5 text-secondary min-[1366px]:max-w-[9rem] min-[1440px]:max-w-[7.5rem] min-[1536px]:max-w-[9rem] min-[1920px]:max-w-[11rem]" title={plan.name}>
        {plan.name}
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4">
        {plan.cycle ? (
          <span className={`shrink-0 rounded px-1.5 py-px font-semibold ${plan.cycle === "Trial" ? "bg-[#eaf2ff] text-[#1f4f9c]" : "bg-[#eef1f5] text-[#475467]"}`}>{plan.cycle}</span>
        ) : null}
        {plan.price ? <span className="shrink-0 tabular-nums text-grey-800">{plan.price}</span> : null}
      </span>
    </span>
  );
};

const PERIOD_TONE = { ok: "text-grey-700", soon: "text-[#8a5f0b]", over: "text-[#b42318] font-semibold", none: "text-grey-700" } as const;

export const PeriodCell = ({ row }: { row: Row }) => {
  const period = periodOf(row);
  if (!period.ends) return <span className="text-[13px] text-grey-700">No end date</span>;
  return (
    <span className="flex flex-col gap-0.5" title={period.started ?? undefined}>
      <span className="whitespace-nowrap text-[13px] leading-5 text-secondary tabular-nums">{period.ends}</span>
      {period.left ? (
        <span className={`whitespace-nowrap text-[12px] leading-4 ${PERIOD_TONE[period.tone]}`} data-testid="company-period-left">
          {period.left}
        </span>
      ) : null}
    </span>
  );
};

export const SeatsCell = ({ row }: { row: Row }) => {
  const seats = seatsOf(row);
  if (seats.total === null) return <span className="text-[13px] text-grey-700">Not set</span>;
  return (
    <span className="flex min-w-[80px] flex-col gap-1" data-testid="company-seats">
      <span className="whitespace-nowrap text-[13px] leading-5 text-secondary tabular-nums">
        {(seats.used ?? 0).toLocaleString("en-US")} <span className="text-grey-700">of</span> {seats.total.toLocaleString("en-US")} <span className="text-grey-700">used</span>
      </span>
      <span className="block h-1 w-full overflow-hidden rounded-full bg-[#eef3f8]" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${seats.share ?? 0}%` }} />
      </span>
      {seats.revoked ? <span className="whitespace-nowrap text-[11.5px] leading-4 text-[#8a5f0b]">{seats.revoked.toLocaleString("en-US")} revoked</span> : null}
    </span>
  );
};

export const WalletCell = ({ value }: { value: unknown }) => {
  const money = moneyOf(value);
  return <span className={`block whitespace-nowrap text-right tabular-nums ${money ? "text-[13px] font-medium text-secondary" : "text-[12px] text-grey-700"}`}>{money ?? "Not sent"}</span>;
};

/** The three checks a sign-up passes, as three small marks: what was checked
    (e-mail, payment, number) and a tick or a cross on it - the words in each
    mark's name and tooltip, so neither the colour nor the shape has to be read. */
const MARKS = [
  { field: "email_verified", label: "E-mail", Icon: Mail },
  { field: "payment_verified", label: "Payment", Icon: CreditCard },
  { field: "free_did", label: "Number", Icon: Phone },
] as const;

export const VerifiedCell = ({ row }: { row: Row }) => (
  <span className="flex flex-nowrap gap-1.5" data-testid="company-verified">
    {MARKS.map(({ field, label, Icon }) => {
      const ok = Boolean(row[field]);
      const words = `${label} ${ok ? "verified" : "not verified"}`;
      return (
        <span
          key={field}
          role="img"
          aria-label={words}
          title={words}
          className={`relative grid h-5 w-5 shrink-0 place-items-center rounded-md ${ok ? "bg-[#e7f4ef] text-[#0b6b4c]" : "bg-[#f2f4f7] text-[#98a2b3]"}`}
        >
          <Icon className="h-3 w-3" aria-hidden="true" />
          <span aria-hidden="true" className={`absolute -bottom-1 -right-1 grid h-3 w-3 place-items-center rounded-full text-white ring-1 ring-white ${ok ? "bg-[#12805c]" : "bg-[#98a2b3]"}`}>
            {ok ? <Check className="h-2 w-2" strokeWidth={4} /> : <X className="h-2 w-2" strokeWidth={4} />}
          </span>
        </span>
      );
    })}
  </span>
);

/** Numbers and sites in one narrow column: "6 · 2", the words in its tooltip. */
export const CountsCell = ({ row }: { row: Row }) => {
  const count = (value: unknown) => (typeof value === "number" ? value : Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null);
  const numbers = count(row.did_count);
  const sites = count(row.site_count);
  const words = `${numbers === null ? "Numbers not sent" : `${numbers.toLocaleString("en-US")} ${numbers === 1 ? "number" : "numbers"}`}, ${sites === null ? "sites not sent" : `${sites.toLocaleString("en-US")} ${sites === 1 ? "site" : "sites"}`}`;
  return (
    <span className="block whitespace-nowrap text-center tabular-nums text-[13px] text-secondary" title={words} aria-label={words}>
      {numbers === null ? "—" : numbers.toLocaleString("en-US")}
      <span className="px-1 text-grey-600" aria-hidden="true">
        ·
      </span>
      {sites === null ? "—" : sites.toLocaleString("en-US")}
    </span>
  );
};
