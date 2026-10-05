/* The Pricing page view: the plans the public page shows, in the order it
 * shows them, a product line at a time - and under each line, the plans on it
 * that are NOT on the page, each saying why (hidden, deactivated, no price).
 *
 * The order is the public page's own (lib/planState.byPricingOrder, which
 * follows the portal's orderPlans): the rung inside the line, then the
 * provider's position, then the price. Each card says its place on its line
 * in words ("1st card"), and at its foot what in the plan's form orders it.
 *
 * Two things here are the PORTAL'S decisions, not settings of a plan, and are
 * said in words beside the line they apply to: it has no tab for the Contact
 * centre line, and it prints no price on the AI agents line.
 *
 * Whether a plan is shown is the server's `on_pricing_page` when a row carries
 * it. When no row does, it is worked out from the plan's own status and
 * "Show on the pricing page" - and the view says so at the top, because that
 * cannot catch a plan the server leaves out for having no price.
 */
import { Pencil } from "lucide-react";
import { money, pricingPageLayout, PRICING_DERIVED_NOTE, type PlanState, type PriceFigure } from "@/lib/planState";
import { FaxBadge, PricingBadge, StatusBadge } from "../PlanPicker/PlanBadges";
import { perMonthOf, placeWords, savingOf, yearSavingOf } from "./planWords";

/* A price as the public card prints it: large, and for a year the list price
   struck through and what it saves. Words where there is no price. */
const BigPrice = ({ figure, per, testId }: { figure: PriceFigure; per: string; testId?: string }) =>
  figure.kind === "price" ? (
    <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5" data-testid={testId}>
      <span className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-secondary tabular-nums">{figure.text}</span>
      <span className="text-[12px] text-grey-700">{per}</span>
      {figure.list !== null ? <span className="text-[12.5px] text-grey-600 line-through tabular-nums">{money(figure.list)}</span> : null}
    </span>
  ) : (
    <span className={`text-[15px] leading-7 ${figure.kind === "free" ? "font-semibold text-secondary" : "italic text-grey-600"}`} data-testid={testId}>
      {figure.text}
    </span>
  );

const EditLink = ({ plan, onEdit, small = false }: { plan: PlanState; onEdit: (plan: PlanState) => void; small?: boolean }) => (
  <button
    type="button"
    onClick={() => onEdit(plan)}
    aria-label={`Edit ${plan.name}`}
    className={`inline-flex shrink-0 items-center gap-1 rounded-lg font-semibold text-primary-500 transition-colors hover:bg-primary-600 hover:text-primary-900 motion-reduce:transition-none ${small ? "px-2 py-0.5 text-[12px]" : "px-2 py-1 text-[12.5px]"}`}
  >
    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
    Edit
  </button>
);

/* A card as the public page lays it out: its place, the plan, its badges, the
   price, seats - and, small at the foot, what orders it in the plan's form. */
const Card = ({ plan, place, onEdit }: { plan: PlanState; place: number; onEdit: (plan: PlanState) => void }) => {
  const where = placeWords(place, plan);
  const saving = savingOf(plan.annual) ?? yearSavingOf(plan.monthly, plan.annual);
  const perMonth = perMonthOf(plan.annual);
  return (
    <li
      className={`flex min-w-0 flex-col gap-3 rounded-2xl border bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${plan.popular ? "border-primary ring-1 ring-primary/25" : "border-[#e4e9f1]"}`}
      data-testid="pricing-card"
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px]! font-semibold uppercase tracking-[0.06em] text-grey-700">
            {where.card}
            {plan.tier ? <span className="font-normal normal-case tracking-normal">{` · ${plan.tier}`}</span> : null}
          </p>
          <p className="break-words text-[16px]! font-semibold leading-6 text-secondary">{plan.name}</p>
        </div>
        {plan.isDefault ? null : <EditLink plan={plan} onEdit={onEdit} />}
      </div>
      <div className="flex flex-wrap gap-1">
        {plan.popular ? <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold leading-4 text-white">Most popular</span> : null}
        {plan.trialDays ? <span className="rounded-full bg-[#eaf2ff] px-2 py-0.5 text-[11px] font-semibold leading-4 text-[#1f4f9c]">{`${plan.trialDays}-day free trial`}</span> : null}
        {plan.salesLed ? (
          <span className="rounded-full bg-[#f2f5f9] px-2 py-0.5 text-[11px] font-semibold leading-4 text-grey-800" title="The card prints the price and its button reads Talk to sales.">
            Sold by sales
          </span>
        ) : null}
        <FaxBadge plan={plan} />
      </div>
      <div className="flex flex-col gap-1.5 border-t border-[#eef1f5] pt-3">
        <div>
          <p className="text-[11px]! font-medium uppercase tracking-[0.06em] text-grey-700">Monthly</p>
          <BigPrice figure={plan.monthly} per={plan.model === "PER_SEAT" ? "a user / month" : "a month"} />
        </div>
        <div>
          <p className="flex flex-wrap items-center gap-1.5 text-[11px]! font-medium uppercase tracking-[0.06em] text-grey-700">
            Annual
            {saving ? <span className="rounded bg-[#e7f4ef] px-1 font-semibold normal-case tracking-normal text-[#0b6b4c]">{`Save ${saving}%`}</span> : null}
          </p>
          <BigPrice figure={plan.annual} per={plan.model === "PER_SEAT" ? "a user / year" : "a year"} />
          {perMonth ? <p className="text-[12px]! text-grey-700">{`${perMonth} a month, paid by the year`}</p> : null}
        </div>
      </div>
      <p className={`text-[12.5px]! ${plan.seats.set ? "text-grey-800" : "italic text-grey-600"}`}>
        <span className="text-grey-700">Seats: </span>
        {plan.seats.text}
      </p>
      {plan.pricing.shownNote ? <p className="rounded-lg bg-[#fbf3e2] px-2.5 py-1.5 text-[12px]! leading-snug text-[#8a5f0b]">{plan.pricing.shownNote}</p> : null}
      {where.order ? <p className="mt-auto text-[11px]! text-grey-600" title="Set in the plan's form: its step in its product's ladder, and its order on the page">{where.order}</p> : null}
    </li>
  );
};

const PricingPageView = ({ plans, onEdit }: { plans: PlanState[]; onEdit: (plan: PlanState) => void }) => {
  const lines = pricingPageLayout(plans);
  const derived = plans.some((plan) => plan.pricing.source === "derived");
  return (
    <div className="flex flex-col gap-5">
      {derived ? (
        <p role="note" className="rounded-lg border border-orange/40 bg-orange/10 px-3 py-2 text-[13px] text-grey-900">
          {PRICING_DERIVED_NOTE}
        </p>
      ) : null}
      {lines.map(({ line, shown, notShown, clashes }) => (
        <section key={line.key} aria-label={line.label} className="rounded-2xl border border-[#e4e9f1] bg-[#f8fafc] p-3 sm:p-4">
          <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            {/* The stylesheet sizes every heading itself; a size here has to be
                marked important to be the one that is used. */}
            <h2 className="text-[15px]! font-semibold text-secondary">{line.label}</h2>
            <p className="text-[12px] text-grey-700">{`${shown.length} on the page · ${notShown.length} not shown`}</p>
          </header>
          {line.publicNote ? (
            <p role="note" className="mt-2 rounded-lg border border-orange/40 bg-orange/10 px-3 py-2 text-[13px] text-grey-900">
              {line.publicNote}
            </p>
          ) : null}
          {clashes.map((clash) => (
            <p key={clash} role="alert" className="mt-2 rounded-lg border border-red/30 bg-red/5 px-3 py-2 text-[13px] text-red">
              {clash}
            </p>
          ))}

          {shown.length ? (
            /* The cards share the row, as the public page lays them out: as
               many as fit at 16rem or more, each as wide as the room allows
               up to 30rem - never a narrow card beside half a row of nothing. */
            <ol
              className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-3"
              /* No wider than its cards need: one or two cards keep a card's shape. */
              style={{ maxWidth: `calc(${shown.length} * 30rem + ${Math.max(0, shown.length - 1)} * 0.75rem)` }}
            >
              {shown.map((plan, index) => (
                <Card key={plan.uuid} plan={plan} place={index + 1} onEdit={onEdit} />
              ))}
            </ol>
          ) : (
            <p className="mt-3 rounded-lg border border-dashed border-grey-400 bg-white px-3 py-4 text-center text-[13px] text-grey-700">No plan on this line is on the pricing page.</p>
          )}

          {notShown.length ? (
            <div className="mt-3">
              <h3 className="text-[12px]! font-semibold uppercase tracking-wide text-grey-700">Not on the page</h3>
              <ul className="mt-1 flex flex-col divide-y divide-[#eef1f5] rounded-xl border border-[#e4e9f1] bg-white">
                {notShown.map((plan) => (
                  <li key={plan.uuid} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                    <span className="min-w-0 break-words text-sm font-medium text-grey-900">{plan.title}</span>
                    <span className="flex flex-wrap items-center gap-1">
                      <StatusBadge plan={plan} />
                      <PricingBadge plan={plan} />
                      {plan.isDefault ? null : <EditLink plan={plan} onEdit={onEdit} small />}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
};

export default PricingPageView;
