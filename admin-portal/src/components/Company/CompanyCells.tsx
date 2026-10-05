/* What a company's row says, drawn - the same pieces on the table (1024 px
 * and up) and on a card (below), so the two cannot disagree.
 *
 * The table puts every cell inside a <p>, so these are spans throughout.
 */
import { Pill } from "../BackOffice/Pill";
import { moneyOf, periodOf, planOf, seatsOf, statusWords } from "./companyRow";

type Row = Record<string, unknown>;

export const StatusCell = ({ row }: { row: Row }) => {
  const status = statusWords(row);
  const period = status.kind === "expired" ? periodOf(row) : null;
  const overdue = period && period.days !== null && period.days < 0 ? `, ${-period.days} ${period.days === -1 ? "day" : "days"} overdue` : "";
  return (
    <span className="inline-flex max-w-full" data-testid="company-status" data-kind={status.kind}>
      <Pill tone={status.tone} title={`${status.title}${overdue}`}>
        {status.word}
      </Pill>
    </span>
  );
};

export const PlanCell = ({ row }: { row: Row }) => {
  const plan = planOf(row);
  if (!plan.name) return <span className="text-[13px] text-grey-700">No plan</span>;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="truncate text-[13px] font-medium leading-5 text-secondary" title={plan.name}>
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
    <span className="flex min-w-[96px] flex-col gap-1" data-testid="company-seats">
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

/** The three checks a sign-up passes, as marks with words. */
export const VerifiedCell = ({ row }: { row: Row }) => {
  const marks = [
    { label: "E-mail", ok: Boolean(row.email_verified) },
    { label: "Payment", ok: Boolean(row.payment_verified) },
    { label: "Number", ok: Boolean(row.free_did) },
  ];
  return (
    <span className="flex flex-nowrap gap-1" aria-label={marks.map((mark) => `${mark.label} ${mark.ok ? "verified" : "not verified"}`).join(", ")}>
      {marks.map((mark) => (
        <span
          key={mark.label}
          aria-hidden="true"
          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[11.5px] font-medium leading-4 ${mark.ok ? "bg-[#e7f4ef] text-[#0b6b4c]" : "bg-[#f2f4f7] text-[#98a2b3] line-through decoration-[#98a2b3]/60"}`}
          title={`${mark.label}: ${mark.ok ? "verified" : "not verified"}`}
        >
          {mark.label}
        </span>
      ))}
    </span>
  );
};

/** A count, centred and plain. */
export const CountCell = ({ value }: { value: unknown }) => {
  const count = typeof value === "number" ? value : Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null;
  return <span className="block text-center tabular-nums text-[13px] text-secondary">{count === null ? "—" : count.toLocaleString("en-US")}</span>;
};
