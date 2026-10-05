/* What a plan's row says, drawn - the same pieces on the table (1024 px and
 * up) and on a card (below), so the two cannot disagree.
 *
 * The order of what is said is the order an operator asks it: is it on sale
 * (Active or Deactivated, and where it stands on the pricing page), what it
 * costs, how many seats, who is on it and how it sells the add-ons. The fax
 * rate card, a trial and "sold by sales" are quiet tags under the name.
 */
import { Eye, EyeOff, Pencil, TriangleAlert } from "lucide-react";
import type { PlanState } from "@/lib/planState";
import { PriceText } from "../PlanPicker/PlanBadges";
import { perMonthOf, quietTagsOf, savingOf, visibilityOf, yearSavingOf } from "./planWords";

/** Active or Deactivated first, and under it where the plan stands on the pricing page. */
export const StateCell = ({ plan }: { plan: PlanState }) => {
  const seen = visibilityOf(plan);
  const Icon = seen.tone === "shown" ? Eye : seen.tone === "warn" ? TriangleAlert : EyeOff;
  return (
    <span className="flex min-w-0 flex-col items-start gap-1" data-testid="plan-state">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-semibold leading-4 ${plan.active ? "bg-[#e7f4ef] text-[#0b6b4c]" : "bg-[#fbeaea] text-[#9c1f15]"}`}
      >
        <i aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${plan.active ? "bg-[#12805c]" : "bg-[#b42318]"}`} />
        {plan.statusLabel}
      </span>
      <span
        className={`inline-flex min-w-0 items-center gap-1 text-[12px] leading-4 ${seen.tone === "shown" ? "text-primary-500" : seen.tone === "warn" ? "text-[#8a5f0b]" : "text-grey-700"}`}
        title={seen.title ?? undefined}
        data-testid="plan-visibility"
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{seen.text}</span>
      </span>
    </span>
  );
};

/** Monthly and annual on two lines: the annual with its list price struck through and what it saves. */
export const PriceCell = ({ plan }: { plan: PlanState }) => {
  const discount = savingOf(plan.annual);
  const yearly = yearSavingOf(plan.monthly, plan.annual);
  const perMonth = perMonthOf(plan.annual);
  const saving = discount ?? yearly;
  return (
    <span className="flex min-w-0 flex-col gap-0.5 leading-5">
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        <span className="w-[3.25rem] shrink-0 text-[11px] text-grey-700">Monthly</span>
        <span className="text-[13px] font-semibold">
          <PriceText figure={plan.monthly} />
        </span>
      </span>
      <span className="flex flex-wrap items-baseline gap-x-1.5" title={perMonth ? `${perMonth} a month, paid by the year` : undefined}>
        <span className="w-[3.25rem] shrink-0 text-[11px] text-grey-700">Annual</span>
        <span className="text-[13px] font-semibold">
          <PriceText figure={plan.annual} />
        </span>
        {saving ? <span className="whitespace-nowrap rounded bg-[#e7f4ef] px-1 text-[11px] font-semibold leading-4 text-[#0b6b4c]">{`Save ${saving}%`}</span> : null}
      </span>
    </span>
  );
};

export const SeatsCell = ({ plan }: { plan: PlanState }) => (
  <span className={`text-[13px] leading-5 ${plan.seats.set ? "text-secondary" : "italic text-grey-600"}`}>{plan.seats.text}</span>
);

/** How many companies are on the plan, and how many of them are active. */
export const CompaniesCell = ({ plan }: { plan: PlanState }) => {
  const { companies } = plan;
  if (!companies.sent) return <span className="text-[12px] italic text-grey-600">Companies not sent</span>;
  if (companies.total === null) return <span className="text-[12px] italic text-grey-600">{`Companies ${companies.text}`}</span>;
  if (companies.total === 0) return <span className="text-[13px] leading-5 text-grey-700">No company</span>;
  return (
    <span className="flex flex-col leading-5" title={companies.text}>
      <span className="text-[13px] font-semibold text-secondary tabular-nums">{`${companies.total.toLocaleString("en-US")} ${companies.total === 1 ? "company" : "companies"}`}</span>
      {companies.active !== null ? <span className="text-[12px] leading-4 text-grey-700 tabular-nums">{`${companies.active.toLocaleString("en-US")} active`}</span> : null}
    </span>
  );
};

/** How the plan sells the add-ons, in one short line; the long wording (with "own price") on hover. */
export const AddonsCell = ({ plan }: { plan: PlanState }) =>
  plan.addons.status === "sent" ? (
    <span className="text-[12.5px] leading-5 text-grey-800" title={`Add-ons: ${plan.addons.text}`}>
      {plan.addons.short}
    </span>
  ) : (
    <span className="text-[12px] italic leading-5 text-grey-600" title={plan.addons.status === "unread" ? plan.addons.text : undefined}>
      {plan.addons.status === "unread" ? plan.addons.short : "Add-ons not sent"}
    </span>
  );

/** The fax rate card, a trial, "Sold by sales" and "Default plan": quiet, under the name. */
export const QuietTags = ({ plan }: { plan: PlanState }) => (
  <span className="flex flex-wrap gap-1">
    {quietTagsOf(plan).map((tag) => (
      <span
        key={tag.text}
        title={tag.title}
        className={`inline-flex items-center rounded px-1.5 py-px text-[11px] font-medium leading-4 ${tag.warn ? "bg-[#fbf3e2] text-[#8a5f0b]" : "bg-[#f2f5f9] text-grey-800"}`}
      >
        {tag.text}
      </span>
    ))}
  </span>
);

/** Edit at once, beside the menu - the action most used on a plan. */
export const EditButton = ({ plan, onEdit }: { plan: PlanState; onEdit: () => void }) => (
  <button
    type="button"
    onClick={onEdit}
    aria-label={`Edit ${plan.name}`}
    title="Edit"
    className="grid h-8 w-8 place-items-center rounded-lg border border-[#dfe7f0] bg-white text-grey-800 transition-colors hover:border-primary hover:text-primary-500 focus-visible:border-primary focus-visible:outline-none motion-reduce:transition-none"
  >
    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
  </button>
);
