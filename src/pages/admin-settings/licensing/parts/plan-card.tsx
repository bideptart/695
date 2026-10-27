/* A plan card for My Plans > Change plan, laid out like the pricing page:
   name, one line, price, cadence, the button, then what the plan includes. */

import { Check } from 'lucide-react';

import type { Cycle, PricingPlan } from '@/lib/licensing/types';
import { bullets, cardTitle, minSeatsLine, priceCadence, priceView, seatLine, money } from '@/lib/pricing-cards';
import { isSalesLed } from '@/lib/licensing/rules';
import type { OwnCta } from '@/lib/licensing/view';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { Chip } from './ui';

export const PlanCard = ({
  plan,
  cycle,
  yours,
  cta,
  showPrices,
  disabled,
  onClick,
}: {
  plan: PricingPlan;
  cycle: Cycle;
  yours: boolean;
  cta: OwnCta;
  showPrices: boolean;
  disabled?: boolean;
  onClick: () => void;
}) => {
  const view = priceView(plan, cycle);
  const sales = isSalesLed(plan);
  const min = minSeatsLine(plan);
  const inert = cta.kind === 'current' || cta.kind === 'none';
  return (
    <article
      data-plan={plan.uuid}
      aria-current={yours ? 'true' : undefined}
      className={cn('flex flex-col rounded-xl border bg-white p-5', yours ? 'border-2 border-emerald-600' : 'border-gray-200')}
    >
      <div className="min-h-[22px]">{yours ? <Chip tone="ok">Your plan</Chip> : null}</div>
      <h4 className="mt-1 text-lg font-bold leading-snug text-gray-900">{cardTitle(plan)}</h4>
      <p className="mt-1 min-h-[40px] text-sm text-gray-600">{plan.description}</p>
      {showPrices || sales ? (
        <div className="mt-3">
          {view.kind === 'priced' ? (
            <>
              <div className="text-3xl font-extrabold text-gray-900">{money(view.perMonth)}</div>
              {view.listPerMonth ? <div className="text-xs text-gray-500 line-through">{money(view.listPerMonth)}</div> : null}
            </>
          ) : view.kind === 'free' ? (
            <div className="text-3xl font-extrabold text-gray-900">Free</div>
          ) : (
            <div className="text-3xl font-extrabold text-gray-900">Let’s talk</div>
          )}
          <div className="text-sm text-gray-600">{priceCadence(plan, view)}</div>
          {min ? <div className="mt-0.5 text-xs text-gray-500">{min}</div> : null}
        </div>
      ) : null}
      <Button
        type="button"
        variant={cta.kind === 'sales' ? 'primary' : 'outline'}
        className="mt-4 w-full"
        disabled={disabled || inert}
        onClick={onClick}
      >
        {cta.label}
      </Button>
      <div className="mt-4 border-t border-gray-200 pt-3">
        <div className="mb-2 text-sm font-semibold text-gray-900">{seatLine(plan)}</div>
        <ul className="space-y-1.5 text-sm text-gray-700">
          {bullets(plan).map((b) => (
            <li key={b} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
};
