/* "Paid from the wallet today" with the balance before and after, and the way
   out when the wallet is short: Add credits, on the existing Credit & payment
   page (/admin-settings/billing/purchase), where the payment is taken. Nothing
   here charges the card: a credits charge is never moved to the card silently.
   The sample-data driver (preview) keeps its own Top up / Auto top-up buttons. */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { ActionResult, LicensingApi, LicensingSnapshot } from '@/lib/licensing/types';
import type { ChargeKind } from '@/lib/licensing/rules';
import { formatCents } from '@/lib/licensing/rules';
import { ADD_CREDITS_PATH, newKey, payState, payWords } from '@/lib/licensing/view';
import { selectedCardOf, type PayWith } from '@/lib/licensing/pay-with';
import AddCardModal from '../../billing/purchase/add-card-modal';
import { rememberResume, type Resume } from '@/lib/return-after-payment';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { usesDemoDriver } from '../driver';
import { Note } from './ui';
import { Rows } from './dialog-shell';
import { useAction } from './use-action';

/* The button every "not enough credits" message carries. */
export type ResumeNote = Omit<Resume, 'at' | 'done'>;

export const AddCredits = ({ className, resume, label = 'Add credits' }: { className?: string; resume?: () => ResumeNote | null; label?: string }) => {
  const navigate = useNavigate();
  const go = () => {
    /* Leave a note of what was being done, so the screen is back where it was after the payment. */
    const note = resume?.();
    if (note) rememberResume(note);
    navigate(ADD_CREDITS_PATH);
  };
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Button type="button" size="sm" variant="primary" onClick={go}>
        {label}
      </Button>
      <span className="text-xs text-gray-600">{resume ? 'Opens Billing › Credit & payment, then brings you back here with everything you entered.' : 'Opens Billing › Credit & payment. Come back here afterwards.'}</span>
    </div>
  );
};

export const PayBox = ({
  s,
  api,
  apply,
  kind,
  totalCents,
  what,
  payWith,
  onPayWith,
  cardId,
  onCardId,
  resume,
}: {
  s: LicensingSnapshot;
  api: LicensingApi;
  apply: (r: ActionResult) => void;
  kind: ChargeKind;
  totalCents: number;
  /* Short words after the amount, e.g. "". */
  what?: string;
  /* How the person chose to pay; with both, a "Pay with" choice is shown. */
  payWith?: PayWith;
  onPayWith?: (v: PayWith) => void;
  /* Which saved card, when paying by card (its id); absent: the default card. */
  cardId?: string | null;
  onCardId?: (id: string) => void;
  /* What to remember before leaving for Add credits, so they come back to this step. */
  resume?: () => ResumeNote | null;
}) => {
  const act = useAction(apply);
  const st = payState(s, kind, totalCents, payWith);
  const card = selectedCardOf(s, cardId);
  const [addingCard, setAddingCard] = useState(false);
  if (totalCents <= 0) return null;
  const w = s.wallet;
  const cardCents = st.pay.cardCents;
  const demo = usesDemoDriver();

  const topUp = () => act.run(() => api.topUp({ idempotencyKey: newKey(), amountCents: st.topUpCents }));
  const autoOn = () =>
    act.run(() => api.setAutoTopUp(true, w.autoTopUp.belowCents || w.topUpSteps[0] || st.topUpCents, w.autoTopUp.addCents || w.topUpSteps[0] || st.topUpCents));

  return (
    <div className="space-y-2">
      {payWith && onPayWith ? (
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Pay with</legend>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Pay with">
            <label className={cn('flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm', payWith === 'credits' ? 'border-primary bg-blue-50/50 ring-1 ring-primary' : 'border-gray-200 bg-white')}>
              <input type="radio" name={`pay-with-${kind}`} className="mt-1" checked={payWith === 'credits'} onChange={() => onPayWith('credits')} />
              <span>
                <b className="block text-gray-900">Wallet credits</b>
                <span className="text-xs text-gray-600">
                  Balance {formatCents(w.balanceCents)}
                  {w.balanceCents < totalCents ? <span className="ml-1 font-semibold text-red-700">· short by {formatCents(totalCents - w.balanceCents)}</span> : null}
                </span>
              </span>
            </label>
            <label className={cn('flex items-start gap-2 rounded-lg border p-2.5 text-sm', 'cursor-pointer', payWith === 'card' ? 'border-primary bg-blue-50/50 ring-1 ring-primary' : 'border-gray-200 bg-white')}>
              <input type="radio" name={`pay-with-${kind}`} className="mt-1" checked={payWith === 'card'} disabled={!card && !s.cards.length} onChange={() => { if (!card) setAddingCard(true); else onPayWith('card'); }} />
              <span>
                <b className="block text-gray-900">Card</b>
                <span className="text-xs text-gray-600">{card ? `${card.brand} •••• ${card.last4}${/^\d{2}\/\d{2}$/.test(card.expires) ? ` · expires ${card.expires}` : ''}` : 'No card saved: add one'}</span>
              </span>
            </label>
          </div>
          {payWith === 'card' && card ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Card to charge"
                className="h-9 min-w-[200px] flex-1 rounded-lg border border-gray-300 bg-white px-2 text-sm"
                value={card.id}
                onChange={(e) => onCardId?.(e.target.value)}
              >
                {s.cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.brand} •••• {c.last4}
                    {c.primary ? ' · default' : ''}
                    {/^\d{2}\/\d{2}$/.test(c.expires) ? ` · expires ${c.expires}` : ''}
                  </option>
                ))}
              </select>
              <Button type="button" size="sm" variant="outline" onClick={() => setAddingCard(true)}>
                Use another card
              </Button>
            </div>
          ) : null}
          {!card ? (
            <p className="text-xs text-gray-600">
              No card is saved yet.{' '}
              <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setAddingCard(true)}>
                Add a card
              </button>
            </p>
          ) : null}
        </fieldset>
      ) : null}
      <Rows
        rows={[
          [
            st.pay.source === 'card' ? 'Paid by card today' : st.pay.source === 'credits_and_card' ? 'Paid today' : 'Paid from the wallet today',
            <span key="a">
              {formatCents(totalCents)} <span className="text-xs font-normal text-gray-500">{what}</span>
            </span>,
          ],
          ...(st.pay.source === 'card' || st.pay.source === 'credits_and_card'
            ? ([[payWords(st.pay), `${formatCents(st.pay.creditsCents)} credits + ${formatCents(cardCents)} card`]] as [string, string][])
            : []),
          ...(st.pay.source !== 'card'
            ? ([
                [
                  'Wallet balance',
                  st.blocked ? `${formatCents(w.balanceCents)} → not enough` : `${formatCents(w.balanceCents)} → ${formatCents(st.balanceAfterCents ?? w.balanceCents)}`,
                ],
              ] as [string, string][])
            : []),
          ...(st.autoRefillCents
            ? ([['Auto top-up', `${formatCents(st.autoRefillCents)} is added first (from the card on file)`]] as [string, string][])
            : []),
        ]}
      />
      {st.blocked ? (
        <Note tone="bad">
          <b>
            The wallet has {formatCents(w.balanceCents)}; this needs {formatCents(totalCents)}.
          </b>{' '}
          Add {formatCents(Math.max(0, totalCents - w.balanceCents))} or more in credits to go on. Nothing is charged until you confirm.
          <AddCredits className="mt-2" resume={resume} />
          {demo ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={act.busy} onClick={topUp}>
                Top up {formatCents(st.topUpCents)} (sample data)
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={act.busy} onClick={autoOn}>
                Switch on auto top-up
              </Button>
            </div>
          ) : null}
        </Note>
      ) : null}
      {act.error ? <Note tone="bad">{act.error}</Note> : null}
      {addingCard ? (
        <AddCardModal
          open
          setOpen={setAddingCard}
          inline
          onAdded={() => {
            /* A new card: read the cards again, pick it, and pay with it. */
            void api.load().then((fresh) => {
              apply({ ok: true, message: 'Card added.', snapshot: fresh });
              const added = fresh.cards.find((c) => !s.cards.some((o) => o.id === c.id));
              if (added) onCardId?.(added.id);
              onPayWith?.('card');
            });
          }}
        />
      ) : null}
    </div>
  );
};
