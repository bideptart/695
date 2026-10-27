/* Buy an add-on, or add more of one already held. The price is the catalogue
   price on the owner's main plan; the charge is prorated to the shared renewal
   day and paid as the admin's setting says (credits, card or credits then card). */

import { useState } from 'react';

import { addonUnitCents, planName } from '@/lib/licensing/scope';
import { addonAvailability, cycleBounds, daysLeft, prorateCents, resolvePayment, withTax } from '@/lib/licensing/rules';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { Actions, DialogFrame, ErrorLine, Field, Note, fmtDay, inputCls, money, useIdempotencyKey, useRun } from '../parts-b/kit';

export default function BuyAddonDialog({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'buy-addon' }>>) {
  const key = useIdempotencyKey();
  const [qty, setQty] = useState(1);
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  const item = s.addonCatalogue.find((a) => a.id === dialog.addonId);
  const sub = s.subscription;
  if (!item || !sub) return null;
  const override = item.overrides[sub.mainPlanUuid];
  const avail = addonAvailability(item, override);
  const unit = addonUnitCents(item, override);
  const held = s.heldAddons.find((h) => h.addonId === item.id)?.qty ?? 0;
  const room = Math.max(0, item.maxQty - held);
  const okQty = Number.isInteger(qty) && qty >= 1 && qty <= room;
  const blocked = avail !== 'ok' || unit === null;

  const { days } = cycleBounds(sub.renewal, sub.cycle);
  const left = daysLeft(s.today, sub.renewal);
  const perPeriod = (unit ?? 0) * (okQty ? qty : 0);
  const todaySub = prorateCents(perPeriod, days, left) + (held === 0 ? item.setupFeeCents : 0);
  const today = withTax(todaySub, s.org.taxRate);
  const pay = resolvePayment(today.totalCents, s.settings.pay.addon, s.wallet.balanceCents);

  return (
    <DialogFrame
      title={held ? `Add more ${item.name}` : `Buy ${item.name}`}
      desc={item.description}
      close={close}
      footer={<Actions close={close} busy={busy} label="Confirm purchase" disabled={blocked || !okQty || !pay.ok} onGo={() => run(() => api.buyAddon({ idempotencyKey: key, addonId: item.id, qty: held + qty }))} />}
    >
      {blocked && <Note tone="warn">{avail === 'contact_sales' ? 'This add-on is sold by Sales and cannot be bought here.' : `Not available with ${planName(s, sub.mainPlanUuid)}.`}</Note>}
      <Field label="How many to add" htmlFor="ba-qty" hint={`You hold ${held}. Up to ${room} more.`}>
        <input id="ba-qty" type="number" min={1} max={room || 1} className={inputCls} value={qty} onChange={(e) => setQty(Math.floor(Number(e.target.value)))} />
      </Field>
      {!blocked && s.showPrices && (
        <dl className="grid gap-1.5 rounded-lg bg-gray-50 p-3 text-sm">
          <Row k="Price" v={`${money(unit)} each per ${sub.cycle === 'YEARLY' ? 'year' : 'month'}`} />
          <Row k="From the next bill" v={`${money(perPeriod)} per period`} />
          {held === 0 && item.setupFeeCents > 0 && <Row k="One-time setup" v={money(item.setupFeeCents)} />}
          <Row k={`Charged today (to ${fmtDay(sub.renewal)})`} v={money(today.totalCents)} bold />
          <Row k="Paid" v={pay.ok ? pay.reason : `${pay.reason} Short by ${money(pay.shortByCents)}. Top up first.`} />
        </dl>
      )}
      <ErrorLine error={error} />
    </DialogFrame>
  );
}

const Row = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => (
  <div className="flex justify-between gap-4"><dt className="text-gray-600">{k}</dt><dd className={bold ? 'font-semibold' : 'font-medium'}>{v}</dd></div>
);
