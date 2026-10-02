/* What each plan actually includes, side by side.
 *
 * Choosing a plan here showed three things: the name, the price and how many
 * seats. Not how many minutes, not how many texts, nothing about AI. So the one
 * question somebody is actually asking — "what do I get for the extra twelve
 * dollars" — could not be answered on the screen where they answer it.
 *
 * WHERE THE FIGURES COME FROM
 *
 * Every plan on this screen is a live plan RECORD from /api/plan/list — the
 * same rows Change plan offers and checkout charges against. This file used to
 * read a hand-written catalogue (`PLANS` in plan-catalogue.ts) whose four names
 * were the ladder of a year ago; when the ladder changed in super-admin the
 * table went on printing plans nobody could buy, beside a Change plan button
 * that did not offer them. A hand-typed price beside a live one is the exact
 * disagreement this screen exists to prevent, so nothing here is typed in: the
 * names, prices, seat floors and feature lines all come off the record through
 * the same readers the public pricing page uses (`pricing-cards.ts`), and the
 * two cannot drift apart.
 *
 * Only plans the admin shows (`show_on_pricing`) are laid out for comparison,
 * grouped by product the way the price list groups them. The one exception is
 * the plan this company is actually on: the list always includes it, even when
 * it has been taken off sale, and a grandfathered company must still see its
 * own plan called "yours" — so a hidden current plan gets its own column at the
 * top rather than vanishing.
 *
 * Every allowance row here is either something the platform genuinely counts
 * (minutes, texts, numbers, storage) or carries "Not counted yet" on its own
 * row — a customer who plans around an allowance nobody counts finds out at the
 * worst possible moment. AI minutes and replies are the ones not counted back
 * to this screen; the AI allowances card above says the same thing.
 *
 * WHAT EACH PLAN SELLS AS AN ADD-ON is under the allowances, one row per add-on
 * and one cell per plan: included, a price, or a dash with the reason. Those
 * cells are the server's - the `addons` list each plan row carries, which is
 * what the provider set for that plan in the back office (lib/plan-addons.ts).
 * A plan that includes fax, one that sells it at its own price and one that
 * does not sell it read differently here, as they are sold differently. Where
 * the plan rows carry no such list the table has no add-on rows and a sentence
 * says where they are; nothing is listed from the portal's own memory.
 *
 * Unlimited is a word in this table, never a number. The record holds it as a
 * very large figure because the column takes whole numbers, and
 * `describeStoredAllowance` is what turns that back into the word.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SettingCard } from '@/components/mcm/setting-card';
import { useGetPlans } from '@/hooks/common';
import { formatMoney, knownNumber, moneyOrUnavailable } from '@/lib/billing-money';
import {
  PLAN_ADDONS_ELSEWHERE_IN_APP_TEXT,
  PLAN_ADDON_INCLUDED_TEXT,
  PLAN_ADDON_PRICE_NOT_SET_TEXT,
  PLAN_ADDON_SOLD_SEPARATELY_TEXT,
  planAddonCellHint,
  planAddonTable,
  readPlanAddons,
  type PlanAddonCell,
} from '@/lib/plan-addons';
import { readCatalogue } from '@/lib/addons';
import { addOnOffer } from '@/lib/addon-offer';
import { getAddonCatalogueQuiet } from '@/services/api';
import { describeStoredAllowance } from '@/lib/plan-catalogue';
import {
  PRODUCT_BLURB,
  PRODUCT_NAME,
  PRODUCT_ORDER,
  billingModelOf,
  bullets,
  minSeatsLine,
  plansForProduct,
  priceView,
  shownOnPricing,
  type PricingPlan,
} from '@/lib/pricing-cards';

/* `useGetPlans()` hands back whatever the API returned, untyped. Anything
   without a uuid is not a plan and is dropped rather than crashing a billing
   screen. (product-plans-live.ts keeps the same guard privately; repeated here
   rather than exported from a file this change must not touch.) */
const asPlans = (rows: unknown): PricingPlan[] =>
  (Array.isArray(rows) ? rows : []).filter(
    (row): row is PricingPlan =>
      !!row &&
      typeof row === 'object' &&
      typeof (row as PricingPlan).uuid === 'string' &&
      !!(row as PricingPlan).uuid,
  );

/* Only a per-seat plan is "per user": a pool is one price for the company
   however many people use it, and saying "per user" on it would misquote it. */
const cadence = (plan: PricingPlan): string =>
  billingModelOf(plan) === 'PER_SEAT' ? 'per seat a month' : 'a month';

/* The monthly price line under a plan name. A quoted plan prints no number,
   whatever leftover figure its cost rows carry — priceView already refuses. */
const monthlyLine = (plan: PricingPlan): string => {
  const view = priceView(plan, 'MONTHLY');
  if (view.kind === 'quote') return 'Priced on a quote';
  if (view.kind === 'free') return 'No monthly fee';
  return `${moneyOrUnavailable(view.perMonth)} ${cadence(plan)}`;
};

/* The yearly line, from the record's own YEARLY cost row — the discounted
   figure where the record discounts it. Never month × 12 × an assumed
   percentage: the assumption is what drifts, and a plan whose yearly row was
   never discounted would be advertised with a saving it does not give.
   Null where there is no monthly price either (nothing to compare against). */
const yearlyLine = (plan: PricingPlan): string | null => {
  if (priceView(plan, 'MONTHLY').kind !== 'priced') return null;
  const view = priceView(plan, 'YEARLY');
  /* priceView falls back to the monthly view when the record has no usable
     yearly row; that is "no yearly price", not "the year costs the same". */
  if (view.kind !== 'priced' || view.cycle !== 'YEARLY' || view.perYear === null) {
    return 'No yearly price on this plan';
  }
  const saving = view.savePct ? `, save ${view.savePct}%` : '';
  return `${moneyOrUnavailable(view.perMonth)} ${cadence(plan)} billed yearly (${moneyOrUnavailable(
    view.perYear,
  )} a year${saving})`;
};

interface AllowanceRow {
  key: string;
  label: string;
  unit: string;
  value: (plan: PricingPlan) => unknown;
  /* False where the platform holds an allowance for this but counts nothing
     against it. Said on the row rather than in a footnote nobody reads. */
  counted: boolean;
}

/* The allowance columns the record carries. Read straight off the row, never
   from a bullet somebody typed, so the figure here is the one billing holds. */
const ALLOWANCE_ROWS: AllowanceRow[] = [
  {
    key: 'calls',
    label: 'Calling minutes',
    unit: 'minutes',
    value: (p) => p.free_calls,
    counted: true,
  },
  { key: 'sms', label: 'Text messages', unit: 'texts', value: (p) => p.free_sms, counted: true },
  {
    key: 'numbers',
    label: 'Numbers included',
    unit: 'numbers',
    value: (p) => p.did_count,
    counted: true,
  },
  {
    key: 'storage',
    label: 'Recording storage',
    unit: 'GB',
    value: (p) => p.free_storage,
    counted: true,
  },
  /* Nothing counts these back to this screen yet — see the AI allowances card. */
  {
    key: 'ai-minutes',
    label: 'AI call minutes',
    unit: 'minutes',
    value: (p) => p.ai_call_free_minutes,
    counted: false,
  },
  {
    key: 'ai-replies',
    label: 'AI replies',
    unit: 'replies',
    value: (p) => p.ai_message_free_reply,
    counted: false,
  },
];

/* Zero on an INCLUDED allowance means the plan never had one, not that it ran
   out; "0 minutes" on a comparison reads like a mistake. Anything else goes
   through the shared reader so the unlimited sentinel becomes a word and a
   missing column says so rather than turning into a zero. */
const includedText = (value: unknown, unit: string): string =>
  knownNumber(value) === 0 ? 'None' : describeStoredAllowance(value, unit);

/* A row where every plan in the group has a known zero says nothing worth a
   line (AI plans carry no calling minutes). A row where any plan's figure is
   unknown is kept: staying silent about an allowance somebody may be paying
   for is worse than printing "Not available yet". */
const rowWorthShowing = (row: AllowanceRow, plans: PricingPlan[]): boolean =>
  plans.some((p) => knownNumber(row.value(p)) !== 0);

/* An amount on this screen: "$10.00". An add-on price reaching here is always
   a real, positive figure (lib/plan-addons.ts says the rest in words). */
const addOnMoney = (amount: number): string => formatMoney(amount) ?? '';

/* One plan's cell for one add-on. A dash, and a price with a note, carry
   their sentence in the markup: shown on hover and on keyboard focus, and read
   out by a screen reader without either. */
const AddOnCell = ({ cell }: { cell: PlanAddonCell }) => {
  /* Billing is only ever read signed in, so the server's own sentence stands
     behind a dash where it sent one. */
  const hint = planAddonCellHint(cell, true);
  const body =
    cell.kind === 'included' ? (
      <span className="font-medium text-green-700">{PLAN_ADDON_INCLUDED_TEXT}</span>
    ) : cell.kind === 'price' ? (
      <>
        <span>{cell.text}</span>
        {cell.fee ? <span className="block text-[11px] text-gray-500">{cell.fee}</span> : null}
      </>
    ) : cell.kind === 'not-set' ? (
      <span className="text-gray-600">{PLAN_ADDON_PRICE_NOT_SET_TEXT}</span>
    ) : cell.kind === 'sold-separately' ? (
      <span className="text-gray-600">{PLAN_ADDON_SOLD_SEPARATELY_TEXT}</span>
    ) : (
      <span aria-hidden="true">—</span>
    );
  if (!hint) return body;
  return (
    <span
      tabIndex={0}
      title={hint}
      className="group relative inline-block cursor-help rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      data-testid="plan-addon-hint"
    >
      {body}
      <span
        role="tooltip"
        className="invisible absolute bottom-full left-0 z-10 mb-1 w-max max-w-[15rem] rounded-md bg-gray-900 px-2 py-1 text-left text-[11px] font-normal text-white group-hover:visible group-focus:visible"
      >
        {hint}
      </span>
    </span>
  );
};

const HEAD_CLASS =
  'border-b border-gray-200 pb-2 pr-4 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500';

/* One table: a label column, then one column per plan. Used once per product
   group, and once more on its own for a current plan that is no longer sold. */
const PlanTable = ({
  plans,
  currentUuid,
}: {
  plans: PricingPlan[];
  currentUuid: string | null;
}) => {
  const rows = ALLOWANCE_ROWS.filter((row) => rowWorthShowing(row, plans));
  /* What each of these plans sells as an add-on, from the plan rows. */
  const addOns = planAddonTable(plans, addOnMoney);
  /* Tailwind cannot build a width from a count, so the floor is set inline:
     room for the label column plus each plan column, and the wrapper scrolls. */
  const minWidth = `${14 + 13 * plans.length}rem`;
  const cellTone = (plan: PricingPlan) => (plan.uuid === currentUuid ? ' bg-green-50/70' : '');

  return (
    <div className="scroller overflow-x-auto py-2">
      <table className="w-full border-collapse text-sm" style={{ minWidth }}>
        <thead>
          <tr>
            <th className={HEAD_CLASS}>Plan</th>
            {plans.map((plan) => {
              const isCurrent = plan.uuid === currentUuid;
              const yearly = yearlyLine(plan);
              const seats = minSeatsLine(plan);
              return (
                <th
                  key={plan.uuid}
                  className={`border-b border-gray-200 px-2 pb-2 text-left align-top font-normal${cellTone(plan)}`}
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-gray-900">{plan.plan_name}</span>
                    {isCurrent ? (
                      <span className="rounded-sm bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-700">
                        Your plan
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-xs tabular-nums text-gray-700">
                    {monthlyLine(plan)}
                  </span>
                  {yearly ? (
                    <span className="block text-xs tabular-nums text-gray-500">{yearly}</span>
                  ) : null}
                  {seats ? <span className="block text-xs text-gray-500">{seats}</span> : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border-b border-gray-100 py-2.5 pr-4 align-top font-medium text-gray-900">
              What is included
            </td>
            {plans.map((plan) => (
              <td
                key={plan.uuid}
                className={`border-b border-gray-100 px-2 py-2.5 align-top text-gray-800${cellTone(plan)}`}
              >
                {/* The super-admin's own card lines where any were written,
                    otherwise lines read off the record's allowances. Either
                    way it is the record talking, not this file. */}
                <ul className="list-disc space-y-0.5 pl-4 text-xs">
                  {bullets(plan).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </td>
            ))}
          </tr>
          {rows.map((row) => (
            <tr key={row.key}>
              <td className="border-b border-gray-100 py-2.5 pr-4 align-top">
                <span className="font-medium text-gray-900">{row.label}</span>
                {!row.counted ? (
                  <span className="mt-0.5 block text-[11px] text-amber-700">Not counted yet</span>
                ) : null}
              </td>
              {plans.map((plan) => (
                <td
                  key={plan.uuid}
                  className={`border-b border-gray-100 px-2 py-2.5 align-top tabular-nums text-gray-800${cellTone(plan)}`}
                >
                  {includedText(row.value(plan), row.unit)}
                </td>
              ))}
            </tr>
          ))}
          {addOns.kind === 'rows' ? (
            <>
              <tr>
                <td
                  colSpan={plans.length + 1}
                  className="border-b border-gray-200 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                >
                  Add-ons on each plan
                </td>
              </tr>
              {addOns.rows.map((row) => (
                <tr key={row.id} data-testid="plan-addon-row">
                  <td className="border-b border-gray-100 py-2.5 pr-4 align-top font-medium text-gray-900">
                    {row.name}
                  </td>
                  {row.cells.map((cell, i) => (
                    <td
                      key={plans[i]?.uuid || i}
                      className={`border-b border-gray-100 px-2 py-2.5 align-top tabular-nums text-gray-800${cellTone(plans[i])}`}
                      data-testid="plan-addon-cell"
                    >
                      <AddOnCell cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </>
          ) : null}
        </tbody>
      </table>
    </div>
  );
};

/* `currentPlanUuid` is the plan the company is on, as the page already knows
   it (current_plan_details.plan_uuid, else company_info.plan_uuid). Passed in
   rather than fetched again so this table and the "Current Plan" card above it
   can never name two different plans. */
const PlanComparison = ({ currentPlanUuid }: { currentPlanUuid?: string | null }) => {
  const { data, isLoading, isError } = useGetPlans();
  const plans = asPlans(data);
  const currentUuid = currentPlanUuid ? String(currentPlanUuid) : null;
  const currentPlan = currentUuid ? plans.find((p) => p.uuid === currentUuid) || null : null;
  /* On sale: it sits highlighted in its product's group. Off sale: the group
     tables filter it out, so it gets a table of its own first. */
  const currentIsHidden = !!currentPlan && !shownOnPricing(currentPlan);
  const products = PRODUCT_ORDER.filter((product) => plansForProduct(plans, product).length > 0);
  /* No plan row carries an add-on list: the server does not send them (yet).
     The tables then have no add-on rows, and one sentence says where they are. */
  const noPlanAddOns = plans.length > 0 && plans.every((plan) => readPlanAddons(plan) === null);

  /* What is sold alongside a plan, from the server's add-on catalogue - the
     same rows, and the same cache entry, as the Add-ons page. No add-on price
     is kept in the portal: where the list has not arrived the table is
     replaced by a sentence, not by a list of its own (lib/addon-offer.ts). */
  const { data: addonCatalogue, isPending: addonsPending } = useQuery({
    queryKey: ['addonCatalogue'],
    queryFn: getAddonCatalogueQuiet,
    select: readCatalogue,
    retry: false,
    staleTime: 60_000,
  });
  const addOns = useMemo(
    () => addOnOffer({ catalogue: addonCatalogue, pending: addonsPending }),
    [addonCatalogue, addonsPending],
  );

  return (
    <>
      <SettingCard
        title="What each plan includes"
        description="Read from the same plan records checkout charges against, so what you see here is what you would be charged."
      >
        {isLoading ? (
          <div className="py-3">
            <p className="text-xs text-gray-600">Loading the plan list…</p>
          </div>
        ) : isError || plans.length === 0 ? (
          <div className="py-3">
            {/* No fallback to a typed-in list here on purpose: a stale table
                is worse than an empty one on the screen where plans are bought. */}
            <p className="text-xs text-gray-600">
              The plan list could not be read just now. Nothing is wrong with your account — reload
              the page to try again.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {currentIsHidden && currentPlan ? (
              <section>
                <h4 className="text-sm font-semibold text-gray-900">
                  You are on: {currentPlan.plan_name}
                </h4>
                <p className="mcm-setrow-note is-info mt-1">
                  This plan is no longer on the price list, so it is shown here on its own. Nothing
                  about your plan has changed.
                </p>
                <PlanTable plans={[currentPlan]} currentUuid={currentUuid} />
              </section>
            ) : null}

            {currentUuid && !currentPlan ? (
              /* The list normally carries the company's own plan even when it
                 is off sale. When it does not, say so rather than silently
                 highlighting nothing. */
              <p className="text-xs text-gray-600">
                Your current plan is not in this list, so none of the columns below is marked as
                yours.
              </p>
            ) : null}

            {products.map((product) => (
              <section key={product}>
                <h4 className="text-sm font-semibold text-gray-900">{PRODUCT_NAME[product]}</h4>
                <p className="text-xs text-gray-600">{PRODUCT_BLURB[product]}</p>
                <PlanTable plans={plansForProduct(plans, product)} currentUuid={currentUuid} />
              </section>
            ))}

            {noPlanAddOns ? (
              <p className="mcm-setrow-note is-info" data-testid="compare-plan-addons-words">
                {PLAN_ADDONS_ELSEWHERE_IN_APP_TEXT}
              </p>
            ) : null}

            <p className="mcm-setrow-note is-info">
              An allowance is used first and costs nothing. Once it is gone the service carries on
              and each further minute or message is charged from your balance — it does not stop
              working.
            </p>
          </div>
        )}
      </SettingCard>

      <SettingCard
        title="Sold alongside a plan"
        description="These are licences on top of your plan rather than part of it."
        note="Add-ons are bought, and stopped, on the Add-ons page. The prices here are the ones this account is charged."
      >
        {addOns.kind === 'words' ? (
          <p className="py-3 text-xs text-gray-600" data-testid="compare-addons-words">
            {addOns.text}
          </p>
        ) : (
          <div className="scroller overflow-x-auto py-2">
            <table className="w-full min-w-[28rem] border-collapse text-sm">
              <thead>
                <tr>
                  {['Add-on', 'Price', 'Charged'].map((h) => (
                    <th key={h} className={`${HEAD_CLASS} last:pr-0`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* Every row is one the server's catalogue listed, with the
                    server's name, price and unit. One it will not sell to this
                    account says why on its row; one with no price set says so
                    in words - a figure is never put in its place. */}
                {addOns.rows.map((addOn) => (
                  <tr key={addOn.id} data-testid="compare-addon">
                    <td className="border-b border-gray-100 py-2.5 pr-4 font-medium text-gray-900">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {addOn.name}
                        {addOn.unavailable ? (
                          <span className="text-[11px] font-normal text-amber-700">{addOn.unavailable}</span>
                        ) : null}
                      </span>
                      {addOn.summary ? (
                        <span className="mt-0.5 block text-xs font-normal text-gray-600">{addOn.summary}</span>
                      ) : null}
                    </td>
                    <td
                      className="border-b border-gray-100 py-2.5 pr-4 tabular-nums text-gray-800"
                      data-testid="compare-addon-price"
                    >
                      {addOn.price ?? addOn.priceWords}
                      {addOn.price && addOn.oneOff ? (
                        <span className="block text-xs text-gray-600">{addOn.oneOff}</span>
                      ) : null}
                    </td>
                    <td className="border-b border-gray-100 py-2.5 text-gray-600">
                      {addOn.price ? addOn.priceWords : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SettingCard>
    </>
  );
};

export default PlanComparison;
