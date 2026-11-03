/* Category tabs and plan cards for the dialogs (Invite, Buy seats, Change
   person's plan): every plan, one category at a time. A plan sold through sales
   shows its price and "Talk to sales" and cannot be chosen here. */

import { useEffect, useMemo, useState } from 'react';

import type { Cycle, LicensingSnapshot, PricingPlan } from '@/lib/licensing/types';
import { formatCents, isSalesLed, seatPrice } from '@/lib/licensing/rules';
import { categoriesOf, categoryName, categoryOf, deltaLabel, featuresOf, freeSeatsOf, monthlyDelta, plansIn, priceUnit } from '@/lib/licensing/view';
import { PRODUCT_BLURB } from '@/lib/pricing-cards';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { Chip, PillTabs } from './ui';

export interface PlanPickerProps {
  s: LicensingSnapshot;
  cycle: Cycle;
  value: string | null;
  onChange: (uuid: string) => void;
  onSales: (uuid: string) => void;
  /* The plan the person has now: marked "Current plan" and cannot be picked. */
  currentUuid?: string | null;
  /* Marks a plan as "Your current plan" without disabling it (the invite dialog). */
  markUuid?: string | null;
  /* Show "+$13.00 a month" against this plan (a person's plan change). */
  compareTo?: PricingPlan | null;
  /* Show how many free seats of each plan there are (inviting). */
  showFree?: boolean;
  /* "Know more" on a card: shows the plan's details in a pop-up. Absent: no link. */
  onKnowMore?: (uuid: string) => void;
  name: string;
}

export const PlanPicker = ({ s, cycle, value, onChange, onSales, currentUuid, markUuid, compareTo, showFree, onKnowMore, name }: PlanPickerProps) => {
  const lines = useMemo(() => categoriesOf(s.plans), [s.plans]);
  const startLine = categoryOf(s.plans.find((p) => p.uuid === (value || currentUuid)) ?? null) ?? lines[0];
  const [line, setLine] = useState(startLine);
  useEffect(() => {
    if (!lines.includes(line) && lines[0]) setLine(lines[0]);
  }, [lines, line]);
  const chosenLine = categoryOf(s.plans.find((p) => p.uuid === value) ?? null);
  const plans = plansIn(s.plans, line);
  const money = s.showPrices;

  return (
    <div>
      <PillTabs
        label="Category"
        items={lines.map((l) => ({ id: l, label: categoryName(l) }))}
        value={line}
        onChange={setLine}
        dot={chosenLine && chosenLine !== line ? chosenLine : null}
      />
      <p className="mb-3 mt-2 text-xs text-gray-500">{PRODUCT_BLURB[line]}</p>
      <div role="radiogroup" aria-label="Plan" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((p) => {
          const price = seatPrice(p, cycle);
          const sales = isSalesLed(p);
          const cur = currentUuid === p.uuid;
          const on = value === p.uuid;
          const delta = compareTo && !cur && !sales ? monthlyDelta(compareTo, p, cycle) : null;
          const free = showFree ? freeSeatsOf(s, p.uuid) : 0;
          const body = (
            <>
              <span className="flex items-center justify-between gap-2">
                <b className="text-sm text-gray-900">{p.plan_name}</b>
                {!sales ? (
                  <input
                    type="radio"
                    name={name}
                    checked={on}
                    disabled={cur}
                    onChange={() => onChange(p.uuid)}
                    aria-label={p.plan_name}
                    className="size-4 accent-[var(--color-primary,#2563eb)]"
                  />
                ) : null}
              </span>
              {money ? (
                <span className="mt-1 block">
                  <span className="text-xl font-bold text-gray-900">{price ? formatCents(price.perMonthCents) : 'Let’s talk'}</span>
                  <small className="block text-xs text-gray-500">{price ? priceUnit(cycle) : 'priced on a quote'}</small>
                </span>
              ) : null}
              <span className="mt-1.5 flex flex-wrap gap-1">
                {cur ? <Chip tone="acc">Current plan</Chip> : null}
                {!cur && markUuid === p.uuid ? <Chip tone="acc">Your current plan</Chip> : null}
                {sales ? <Chip>Sold through sales</Chip> : null}
                {money && delta !== null && delta !== 0 ? <Chip tone={delta > 0 ? 'acc' : 'ok'}>{deltaLabel(delta)}</Chip> : null}
                {showFree && !sales ? <Chip tone={free ? 'ok' : 'mute'}>{free ? `${free} free seat${free === 1 ? '' : 's'}` : 'No free seat'}</Chip> : null}
              </span>
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-gray-600">
                {featuresOf(p)
                  .slice(0, 3)
                  .map((f) => (
                    <li key={f}>{f}</li>
                  ))}
              </ul>
              {sales ? (
                <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => onSales(p.uuid)}>
                  Talk to sales
                </Button>
              ) : null}
              {onKnowMore ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onKnowMore(p.uuid);
                  }}
                  className="mt-auto pt-2 text-left text-xs font-semibold text-primary hover:underline"
                >
                  Know more about {p.plan_name}
                </button>
              ) : null}
            </>
          );
          const cls = cn(
            'flex min-h-[170px] flex-col rounded-lg border p-3 text-left',
            on ? 'border-primary bg-blue-50/50 ring-1 ring-primary' : 'border-gray-200 bg-white',
            sales ? 'bg-gray-50' : cur ? 'opacity-80' : 'cursor-pointer hover:border-gray-300',
          );
          return sales ? (
            <div key={p.uuid} className={cls} data-plan={p.uuid}>
              {body}
            </div>
          ) : (
            <label key={p.uuid} className={cls} data-plan={p.uuid}>
              {body}
            </label>
          );
        })}
      </div>
    </div>
  );
};
