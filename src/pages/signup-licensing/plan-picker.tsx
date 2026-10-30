/* Step 3, Plan: category, plan, Monthly/Annual, seats and the trial box. Every
   price is read from the plan record (seatPrice / priceView); a sales-led plan
   or one without a price on the cycle offers Talk to sales instead. Shared by
   the preview (steps.tsx) and the real sign-up (live.tsx). */
import type { ReactNode } from 'react';
import {
  minSeatsLine, plansForProduct, publicTabName, seatLine, tierBadge, visibleProducts, TALK_TO_SALES_PATH,
  type Cycle, type PricingPlan, type ProductLine,
} from '@/lib/pricing-cards';
import { formatCents, isSalesLed, seatPrice } from '@/lib/licensing/rules';
import { annualSavingPct, type FieldErrors, type SignUpQuote } from '@/lib/licensing/signup';
import { fmtDay } from '@/lib/licensing/view';
import { input } from './ui';

interface Props {
  plans: PricingPlan[];
  product: ProductLine;
  onProduct: (p: ProductLine) => void;
  plan: PricingPlan | null;
  onPick: (p: PricingPlan) => void;
  cycle: Cycle;
  onCycle: (c: Cycle) => void;
  seats: number;
  onSeats: (n: number) => void;
  trial: boolean;
  onTrial: (on: boolean) => void;
  canTrial: boolean;
  days: number;
  quote: SignUpQuote | null;
  touched: boolean;
  planErr: FieldErrors;
  maxSeats: number;
  /* Real sign-up: the server's free trial is one seat, monthly. */
  trialLocks?: boolean;
  /* Extra words under the seats row (the real sign-up's limits). */
  seatsNote?: ReactNode;
}

const PlanPicker = ({
  plans, product, onProduct, plan, onPick, cycle, onCycle, seats, onSeats, trial, onTrial, canTrial, days, quote, touched, planErr, maxSeats, trialLocks, seatsNote,
}: Props) => {
  const products = visibleProducts(plans);
  const buyable = plansForProduct(plans, product);
  const perWord = cycle === 'YEARLY' ? 'year' : 'month';
  const selSeat = plan ? seatPrice(plan, cycle) : null;
  const locked = Boolean(trialLocks && trial && canTrial);
  return (
    <>
      <h2 className="text-2xl font-bold">Choose your plan and seats</h2>
      <p className="-mt-3 text-sm text-gray-500">Nothing is charged on this screen.</p>
      <div role="tablist" aria-label="Category" className="flex flex-wrap gap-1 rounded-full border border-gray-200 px-3 py-2">
        {products.map((p) => (
          <button key={p} type="button" role="tab" aria-selected={p === product} className={`rounded-full px-4 py-1.5 text-sm font-medium ${p === product ? 'bg-blue-50 text-primary' : 'text-gray-600'}`}
            onClick={() => onProduct(p)}>{publicTabName(p)}</button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {buyable.map((p) => {
          const sp = seatPrice(p, cycle);
          const sales = isSalesLed(p) || !sp;
          const on = plan?.uuid === p.uuid;
          const badge = tierBadge(p);
          return (
            <label key={p.uuid} className={`flex flex-col gap-1 rounded-xl border p-3.5 text-sm ${on ? 'border-2 border-primary bg-blue-50' : sales ? 'border-gray-200 bg-slate-50' : 'border-gray-200'} ${sales ? 'cursor-default' : 'cursor-pointer'}`}>
              <input type="radio" name="su-plan" className="sr-only" aria-label={p.plan_name} disabled={sales} checked={on} onChange={() => onPick(p)} />
              <b>{p.plan_name}</b>
              {badge && <span className="text-[11px] font-semibold text-primary">{badge}</span>}
              <span className="mt-1 font-mono text-xl font-bold">{sales ? 'Let’s talk' : formatCents(sp!.perMonthCents)}</span>
              <span className="text-xs text-gray-500">{sales ? 'priced for your team, on a quote' : 'per seat / month'}</span>
              <span className="text-xs text-gray-500">{sales ? <a className="font-semibold text-primary" href={TALK_TO_SALES_PATH}>Talk to sales</a> : [minSeatsLine(p), seatLine(p)].filter(Boolean).join(' · ')}</span>
            </label>
          );
        })}
      </div>
      {touched && planErr.plan && <span role="alert" className="text-xs text-red-600">{planErr.plan}</span>}
      {plan && canTrial && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={trial} onChange={(e) => onTrial(e.target.checked)} />
          <span>
            <b>Start with a {days}-day free trial.</b> Nothing is charged today; the first bill is on {fmtDay(quote?.firstBill)}. Cancel before then and you pay nothing.
            {trialLocks ? ' The trial is for your own seat, billed monthly; add people after you log in.' : ''}
          </span>
        </label>
      )}
      {plan && !canTrial && <p className="text-xs text-gray-500">No free trial on this plan.</p>}
      {plan && (
        <div className="rounded-xl border border-gray-200 text-sm [&>div+div]:border-t [&>div+div]:border-gray-200">
          <div className="px-4 py-3">
            <b>Billing cycle and seats</b>
            <p className="mt-1 text-xs text-gray-500">{plan.plan_name} is sold per seat: one seat per person who uses it, you included. You can add seats, or seats of other plans, any time.</p>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <b>Billing cycle</b>
              <p className="text-xs text-gray-500">{cycle === 'YEARLY' ? 'Annual: paid once a year.' : 'Monthly: paid every month.'}{annualSavingPct(plan) !== null && cycle === 'MONTHLY' && !locked ? ` Pay annually and save ${annualSavingPct(plan)}%.` : ''}</p>
            </div>
            <div role="radiogroup" aria-label="Billing" className="flex gap-1 rounded-full border border-gray-200 p-1">
              {(['MONTHLY', 'YEARLY'] as Cycle[]).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={cycle === c} disabled={locked && c !== 'MONTHLY'} className={`rounded-full px-4 py-1.5 text-sm font-medium disabled:opacity-40 ${cycle === c ? 'bg-blue-50 text-primary ring-1 ring-primary' : 'text-gray-600'}`} onClick={() => onCycle(c)}>
                  {c === 'MONTHLY' ? 'Monthly' : 'Annual'}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <label htmlFor="su-seats" className="font-bold">How many people?</label>
              <p className="text-xs text-gray-500">{planErr.seats && touched ? <span role="alert" className="text-red-600">{planErr.seats}</span> : quote ? `Your seat + ${Math.max(0, seats - 1)} more, ${quote.formula.split(' = ')[0].replace(' x ', ' × ')} a ${perWord}.` : 'You count as one. You can add people later.'}</p>
              {seatsNote ? <p className="text-xs text-gray-500">{seatsNote}</p> : null}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Fewer people" disabled={locked} className="h-8 w-8 rounded-md border border-gray-300 disabled:opacity-40" onClick={() => onSeats(Math.max(1, (Number.isNaN(seats) ? 1 : seats) - 1))}>-</button>
              <input id="su-seats" type="number" min={1} max={maxSeats} disabled={locked} className={`${input} w-24 text-right`} value={Number.isNaN(seats) ? '' : seats}
                onChange={(e) => onSeats(e.target.value === '' ? NaN : Number(e.target.value))} />
              <button type="button" aria-label="More people" disabled={locked} className="h-8 w-8 rounded-md border border-gray-300 disabled:opacity-40" onClick={() => onSeats(Math.min(maxSeats, (Number.isNaN(seats) ? 0 : seats) + 1))}>+</button>
            </div>
          </div>
        </div>
      )}
      {quote && selSeat && (
        <div className="flex items-baseline justify-between px-1 text-sm">
          <span>Subtotal, per {perWord}</span>
          <span className="font-mono text-xl font-bold">{formatCents(quote.subtotalCents)}</span>
        </div>
      )}
    </>
  );
};

export default PlanPicker;
