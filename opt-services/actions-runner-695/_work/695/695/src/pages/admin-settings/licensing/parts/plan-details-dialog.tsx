/* A plan's details in a pop-up: what it costs, how many seats it holds and everything it
   includes. Opened from "Know more" on a plan card, so the person reads it without leaving
   what they were doing; the full pricing page is a separate link that opens in a new tab. */

import { Check, ExternalLink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isSalesLed } from '@/lib/licensing/rules';
import type { Cycle, PricingPlan } from '@/lib/licensing/types';
import { bullets, cardTitle, minSeatsLine, money, priceCadence, priceView, seatLine } from '@/lib/pricing-cards';

export const PlanDetailsDialog = ({
  plan,
  cycle,
  showPrices,
  open,
  onClose,
  onChoose,
  chooseLabel = 'Choose this plan',
}: {
  plan: PricingPlan | null;
  cycle: Cycle;
  showPrices: boolean;
  open: boolean;
  onClose: () => void;
  /* Absent: the pop-up only informs. */
  onChoose?: (uuid: string) => void;
  chooseLabel?: string;
}) => {
  if (!plan) return null;
  const view = priceView(plan, cycle);
  const sales = isSalesLed(plan);
  const min = minSeatsLine(plan);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{cardTitle(plan)}</DialogTitle>
          {plan.description ? <DialogDescription>{plan.description}</DialogDescription> : null}
        </DialogHeader>

        {showPrices || sales ? (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
            {view.kind === 'priced' ? (
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-3xl font-extrabold text-gray-900">{money(view.perMonth)}</span>
                {view.listPerMonth ? <span className="text-sm text-gray-500 line-through">{money(view.listPerMonth)}</span> : null}
              </div>
            ) : view.kind === 'free' ? (
              <div className="text-3xl font-extrabold text-gray-900">Free</div>
            ) : (
              <div className="text-3xl font-extrabold text-gray-900">Let’s talk</div>
            )}
            <div className="text-sm text-gray-600">{priceCadence(plan, view)}</div>
            {min ? <div className="mt-0.5 text-xs text-gray-500">{min}</div> : null}
          </div>
        ) : null}

        <div>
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

        <DialogFooter className="gap-2 sm:flex-row sm:items-center sm:justify-between">
          <a href={`/pricing?planId=${encodeURIComponent(plan.uuid)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
            See it on the pricing page <ExternalLink className="size-3.5" aria-hidden />
          </a>
          <span className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            {onChoose && !sales ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  onChoose(plan.uuid);
                  onClose();
                }}
              >
                {chooseLabel}
              </Button>
            ) : null}
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
