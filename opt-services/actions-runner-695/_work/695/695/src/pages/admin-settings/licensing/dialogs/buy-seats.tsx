/* Buy seats: choose the plan, how many, see what it adds to every bill and what
   is charged today (prorated to the shared renewal date). The seats join the
   shared pool and can be given to anyone. */

import { useMemo, useState } from 'react';

import { formatCents, quoteSeats, isSelfServe } from '@/lib/licensing/rules';
import { canBuy, cycleOf, fmtDay, newKey, payState, periodWord, planOf, policyOf } from '@/lib/licensing/view';
import { minSeats } from '@/lib/pricing-cards';
import { Button } from '@/components/ui/button';
import { cardIdFor, defaultPayWith, type PayWith } from '@/lib/licensing/pay-with';

import type { DialogProps, LicensingDialog } from '../tab-props';
import { DialogShell, Rows } from '../parts/dialog-shell';
import { PayBox } from '../parts/pay-box';
import { PlanPicker } from '../parts/plan-picker';
import { Note } from '../parts/ui';
import { useAction } from '../parts/use-action';
import TalkToSales from './talk-to-sales';

const BuySeats = ({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'buy-seats' }>>) => {
  const cycle = cycleOf(s);
  const first = useMemo(() => s.plans.find((p) => isSelfServe(p, cycle) && p.uuid === (dialog.planUuid ?? s.subscription?.mainPlanUuid)) ?? null, [s.plans, s.subscription, dialog.planUuid, cycle]);
  const d = (dialog.draft ?? {}) as { planUuid?: string | null; qty?: number; payWith?: PayWith };
  const [planUuid, setPlanUuid] = useState<string | null>(d.planUuid ?? first?.uuid ?? null);
  const [qty, setQty] = useState(d.qty ?? 1);
  const [payWith, setPayWith] = useState<PayWith>(d.payWith ?? defaultPayWith(s, 'seat'));
  const [cardId, setCardId] = useState<string | null>(null);
  const [salesFor, setSalesFor] = useState<string | null>(null);
  const act = useAction(apply);
  const plan = planOf(s, planUuid);
  const sub = s.subscription;
  const quote = plan && sub ? quoteSeats(plan, qty, cycle, s.today, sub.renewal, policyOf(s)) : null;
  const st = quote ? payState(s, 'seat', quote.charge.totalCents, payWith) : null;
  const may = canBuy(s);
  const label = plan ? `${qty} ${plan.plan_name} seat${qty === 1 ? '' : 's'}` : 'seats';
  const max = plan?.licenses && plan.licenses < 999999 ? plan.licenses : 500;
  const min = plan ? minSeats(plan) : 1;

  if (salesFor) return <TalkToSales s={s} api={api} apply={apply} dialog={{ type: 'talk-to-sales', planUuid: salesFor }} close={() => setSalesFor(null)} />;

  const buy = () => {
    if (!plan) return;
    void act.run(() => api.buySeats({ idempotencyKey: newKey(), planUuid: plan.uuid, qty, payWith, payCardId: cardIdFor(s, payWith, cardId) }), close);
  };

  return (
    <DialogShell
      wide
      title="Buy seats"
      description="Seats go into the shared pool. Give them to anyone, on any plan you have bought."
      close={close}
      footer={
        <>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={!may || !quote || !!st?.blocked || act.busy} onClick={buy}>
            {quote && s.showPrices ? `Buy ${label} · ${formatCents(quote.charge.totalCents)}` : `Buy ${label}`}
          </Button>
        </>
      }
    >
      {!may ? <Note tone="bad">Only the Account Owner can buy seats. Ask them to buy one, or to invite the person for you.</Note> : null}
      {!sub ? <Note tone="bad">There is no subscription to add seats to yet.</Note> : null}
      <PlanPicker s={s} cycle={cycle} value={planUuid} onChange={setPlanUuid} onSales={setSalesFor} name="buy-plan" />
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="buy-qty" className="text-sm font-medium text-gray-900">
          How many seats
        </label>
        <input
          id="buy-qty"
          type="number"
          min={1}
          max={max}
          value={qty}
          onChange={(e) => setQty(Math.max(1, Math.min(max, Math.floor(Number(e.target.value)) || 1)))}
          className="h-9 w-24 rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
        />
        {plan && min > 1 ? <span className="text-xs text-gray-500">The plan page says “From {min} seats”. You can still buy fewer.</span> : null}
      </div>
      {plan && !quote ? <Note tone="warn">{plan.plan_name} cannot be priced here. Use Talk to sales on that plan.</Note> : null}
      {quote && sub ? (
        <>
          {s.showPrices ? (
            <Rows
              rows={[
                [`Added to every bill, from ${fmtDay(quote.nextBill)}`, `${formatCents(quote.perPeriodCents)} a ${periodWord(cycle)}`],
                [`Today: the ${quote.daysCovered} days left in this cycle`, `${formatCents(quote.charge.subtotalCents)}${quote.charge.taxCents ? ` + ${formatCents(quote.charge.taxCents)} tax` : ''}`],
                ['Renewal day', `${fmtDay(sub.renewal)} (the same for every seat)`],
              ]}
            />
          ) : null}
          {s.showPrices ? <PayBox s={s} api={api} apply={apply} kind="seat" totalCents={quote.charge.totalCents} what="prorated" payWith={payWith} onPayWith={setPayWith} cardId={cardId} onCardId={setCardId} resume={() => ({ kind: 'licensing-dialog', path: window.location.pathname, payload: { type: 'buy-seats', planUuid: dialog.planUuid, draft: { planUuid, qty, payWith } } })} /> : null}
        </>
      ) : null}
      {act.error ? <Note tone="bad">{act.error}</Note> : null}
    </DialogShell>
  );
};

export default BuySeats;
