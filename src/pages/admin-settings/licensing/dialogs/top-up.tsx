/* Top up credits: the amounts come from the wallet (topUpSteps) or a custom
   amount. Charged to the card on file.

   In the real product (not the sample-data driver) the credits are added by the
   existing Credit & payment page, which takes the money through Stripe: this
   dialog only points there. Licensing's own card gateway is not switched on, so
   a top-up here would not be paid for. */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usesDemoDriver } from '../driver';

import { MIN_CARD_CENTS, toCents } from '@/lib/licensing/rules';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { Actions, DialogFrame, ErrorLine, Note, inputCls, money, useIdempotencyKey, useRun } from '../parts-b/kit';

export default function TopUpDialog({ s, api, apply, close, dialog }: DialogProps<Extract<LicensingDialog, { type: 'top-up' }>>) {
  const key = useIdempotencyKey();
  const navigate = useNavigate();
  const steps = s.wallet.topUpSteps;
  const [amount, setAmount] = useState<number>(dialog.amountCents ?? steps[0] ?? 0);
  const [custom, setCustom] = useState('');
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  const card = s.cards.find((c) => c.primary) ?? s.cards[0];
  const cents = custom.trim() ? toCents(Number(custom)) : amount;
  const valid = Number.isFinite(cents) && cents >= MIN_CARD_CENTS;
  if (!usesDemoDriver()) {
    return (
      <DialogFrame
        title="Add credits"
        desc={`Current balance ${money(s.wallet.balanceCents)}`}
        close={close}
        footer={<Actions close={close} busy={false} label="Open Credit & payment" disabled={false} onGo={() => { navigate('/admin-settings/billing/purchase'); close(); }} />}
      >
        <Note tone="info">Credits are added on the Credit &amp; payment page, where the payment is taken securely. Come back here afterwards: seats, plan changes and add-ons are then paid from your credits.</Note>
      </DialogFrame>
    );
  }
  return (
    <DialogFrame
      title="Top up credits"
      desc={`Current balance ${money(s.wallet.balanceCents)}`}
      close={close}
      footer={<Actions close={close} busy={busy} label={valid ? `Add ${money(cents)}` : 'Add credits'} disabled={!valid || !card} onGo={() => run(() => api.topUp({ idempotencyKey: key, amountCents: cents }))} />}
    >
      <div role="radiogroup" aria-label="Amount" className="flex flex-wrap gap-2">
        {steps.map((st) => (
          <button key={st} type="button" role="radio" aria-checked={!custom && amount === st} onClick={() => { setAmount(st); setCustom(''); }}
            className={`cursor-pointer rounded-lg border px-4 py-2 text-sm font-semibold ${!custom && amount === st ? 'border-primary bg-primary/10 text-primary' : 'border-gray-300 text-gray-800'}`}>{money(st)}</button>
        ))}
      </div>
      <label className="grid gap-1 text-sm font-medium">Or another amount ($)
        <input className={inputCls} inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 75" />
      </label>
      {card ? <p className="text-sm text-gray-600">Charged to {card.brand} ····{card.last4}.</p> : <Note tone="warn">Add a card in Subscription before topping up.</Note>}
      {custom.trim() && !valid && <p className="text-xs text-red-700">The smallest amount is {money(MIN_CARD_CENTS)}.</p>}
      <ErrorLine error={error} />
    </DialogFrame>
  );
}
