/* Change one person's plan. Upgrades choose When: Immediately (charged as the
   admin's upgrade rule says) or From next month (nothing today). A downgrade has
   no When choice: it applies at the next billing and charges nothing. A seat
   whose current plan has no list price (the live Ultimate record, or a plan no
   longer listed) moves at the next billing too, nothing charged.

   Every reason the confirm button is off is written in the dialog
   (planChangeState.reason, the wallet box, or the server's refusal). */

import { useState } from 'react';

import { addonAvailability, addonsLostOnMove, formatCents, quotePlanChange, type ChangeWhen } from '@/lib/licensing/rules';
import {
  ROLE_LABEL,
  billOf,
  cycleOf,
  featureDiff,
  featuresOf,
  fmtDay,
  fmtDayShort,
  newKey,
  payState,
  periodWord,
  personOf,
  planChangeState,
  planOf,
  policyOf,
} from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';
import { cardIdFor, defaultPayWith, type PayWith } from '@/lib/licensing/pay-with';

import type { DialogProps, LicensingDialog } from '../tab-props';
import { DialogShell, Rows } from '../parts/dialog-shell';
import { AddCredits, PayBox } from '../parts/pay-box';
import { PlanPicker } from '../parts/plan-picker';
import { Note, SectionLabel } from '../parts/ui';
import { useAction } from '../parts/use-action';
import TalkToSales from './talk-to-sales';

const ChangePersonPlan = ({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'change-person-plan' }>>) => {
  const seat = s.seats.find((x) => x.id === dialog.seatId) ?? null;
  const person = personOf(s, seat?.personId);
  const [toUuid, setToUuid] = useState<string | null>(null);
  const d = (dialog.draft ?? {}) as { when?: ChangeWhen; payWith?: PayWith };
  const [when, setWhen] = useState<ChangeWhen>(d.when ?? 'now');
  const [payWith, setPayWith] = useState<PayWith>(d.payWith ?? defaultPayWith(s, 'plan_change'));
  const [cardId, setCardId] = useState<string | null>(null);
  const [salesFor, setSalesFor] = useState<string | null>(null);
  const act = useAction(apply);
  const cancel = useAction(apply);

  const sub = s.subscription;
  const cycle = cycleOf(s);
  const pc = planChangeState(s, seat, toUuid, when, cycle);
  const { from, to, quote } = pc;
  const who = person?.name ?? seat?.invitedEmail ?? 'this seat';

  if (salesFor) return <TalkToSales s={s} api={api} apply={apply} dialog={{ type: 'talk-to-sales', planUuid: salesFor }} close={() => setSalesFor(null)} />;

  if (!seat || !from || !sub) {
    return (
      <DialogShell title="Change plan" close={close} footer={<Button onClick={close}>Close</Button>}>
        <Note tone="bad">{pc.reason ?? 'This seat could not be found.'} Close this and look at the list again.</Note>
      </DialogShell>
    );
  }

  const choose = quote && quote.whenOptions.length > 0;
  const total = quote?.charge.totalCents ?? 0;
  const st = quote && total > 0 ? payState(s, 'plan_change', total, payWith) : null;
  const diff = to && from ? featureDiff(from, to) : null;
  const lost = to
    ? addonsLostOnMove(seat.addonIds, (id) => {
        const row = s.addonCatalogue.find((a) => a.id === id);
        return row ? addonAvailability(row, row.overrides[to.uuid]) : 'not_offered';
      })
    : [];
  const lostNames = lost.map((id) => s.addonCatalogue.find((a) => a.id === id)?.name ?? id);
  const before = billOf(s);
  const after = to ? billOf(s, { seatId: seat.id, planUuid: to.uuid }) : null;
  const usable = pc.usable;
  const button = !quote
    ? 'Change plan'
    : quote.scheduled
      ? `Schedule for ${fmtDayShort(quote.effective)}`
      : s.showPrices
        ? `Change plan now · ${formatCents(total)}`
        : 'Change plan now';

  const go = () => {
    if (!to || !quote || !usable) return;
    void act.run(
      () => api.changePersonPlan({ idempotencyKey: newKey(), seatId: seat.id, toPlanUuid: to.uuid, when: quote.scheduled ? 'renewal' : 'now', payWith, payCardId: cardIdFor(s, payWith, cardId) }),
      close,
    );
  };

  const sched = seat.scheduled;

  return (
    <DialogShell
      wide
      title={`Change plan for ${who}`}
      description="Every seat has its own plan. Choose the new plan and when it starts."
      close={close}
      footer={
        <>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={!usable || !!st?.blocked || act.busy} onClick={go}>
            {button}
          </Button>
        </>
      }
    >
      <Rows
        rows={[
          ['Person', `${who}${person ? ` · ${ROLE_LABEL[person.role]}` : ''}${person ? ` · ${s.locations.find((l) => l.id === person.locationId)?.name ?? ''}` : ''}`],
          ['Plan now', planOf(s, from.uuid) ? from.plan_name : 'A plan that is no longer listed'],
        ]}
      />
      {sched ? (
        <Note tone="warn">
          <b>Already scheduled:</b> {planOf(s, sched.toPlanUuid)?.plan_name ?? 'another plan'} on {fmtDay(sched.effective)}. Choosing a new plan below replaces it.
          <div className="mt-2">
            <Button type="button" size="sm" variant="outline" disabled={cancel.busy} onClick={() => cancel.run(() => api.cancelScheduledChange(seat.id))}>
              Cancel the scheduled change
            </Button>
          </div>
          {cancel.error ? <div className="mt-2 text-red-700">{cancel.error}</div> : null}
        </Note>
      ) : null}

      <div>
        <SectionLabel>Choose the new plan · every plan</SectionLabel>
        <PlanPicker s={s} cycle={cycle} value={toUuid} onChange={setToUuid} onSales={setSalesFor} currentUuid={from.uuid} compareTo={from} name="chg-plan" />
      </div>

      {to && quote && usable ? (
        <>
          <div>
            <SectionLabel>When</SectionLabel>
            {choose ? (
              <div role="radiogroup" aria-label="When" className="space-y-2 text-sm">
                <label className="flex cursor-pointer gap-2">
                  <input type="radio" name="chg-when" className="mt-1" checked={when === 'now'} onChange={() => setWhen('now')} />
                  <span>
                    <b>Immediately</b> · today, {fmtDay(s.today)}.{' '}
                    {s.settings.upgradeCharge === 'full_price'
                      ? `The full price of ${to.plan_name} is charged now${s.showPrices ? ` (${formatCents(quotePlanChange({ from, to, cycle, when: 'now', today: s.today, renewal: sub.renewal, policy: policyOf(s) })?.charge.totalCents ?? 0)})` : ''}, with no adjustment for ${from.plan_name}.`
                      : `The price difference for the days left in this cycle is charged now.`}
                  </span>
                </label>
                <label className="flex cursor-pointer gap-2">
                  <input type="radio" name="chg-when" className="mt-1" checked={when === 'renewal'} onChange={() => setWhen('renewal')} />
                  <span>
                    <b>{cycle === 'YEARLY' ? 'From next billing' : 'From next month'}</b> · {fmtDay(sub.renewal)}. Nothing is charged today; {who} stays on {from.plan_name} until then and the renewal bill uses the new price.
                  </span>
                </label>
              </div>
            ) : quote.kind === 'from_unpriced' ? (
              <Note>
                <b>A downgrade applies at the next billing, {fmtDay(sub.renewal)}.</b> The current plan has no list price on this billing cycle, so it is treated as the top plan; nothing is charged today and {who} keeps the current plan until then.
              </Note>
            ) : (
              <Note>
                <b>A downgrade applies at the next billing, {fmtDay(sub.renewal)}.</b> Nothing is charged today and {who} keeps {from.plan_name} until then.
              </Note>
            )}
          </div>

          {s.showPrices && after ? (
            <div className="overflow-hidden rounded-lg border border-gray-200 text-sm">
              <div className="grid grid-cols-[1.3fr_1fr_1fr] bg-gray-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                <span />
                <span>Before</span>
                <span>After</span>
              </div>
              {[
                [`${who}’s plan`, from.plan_name, to.plan_name],
                ['Price of this seat', quote.oldPeriodCents === null ? 'No list price' : `${formatCents(quote.oldPeriodCents)}/seat/${periodWord(cycle)}`, `${formatCents(quote.newPeriodCents)}/seat/${periodWord(cycle)}`],
                [`Organization ${cycle === 'YEARLY' ? 'yearly' : 'monthly'} total`, formatCents(before.subtotalCents), quote.scheduled ? `${formatCents(after.subtotalCents)} from ${fmtDayShort(quote.effective)}` : formatCents(after.subtotalCents)],
                ['Effective', '—', quote.scheduled ? fmtDay(quote.effective) : `Today, ${fmtDay(s.today)}`],
              ].map((r) => (
                <div key={r[0]} className="grid grid-cols-[1.3fr_1fr_1fr] gap-2 border-t border-gray-100 px-3 py-2">
                  <span className="text-gray-600">{r[0]}</span>
                  <span>{r[1]}</span>
                  <b>{r[2]}</b>
                </div>
              ))}
            </div>
          ) : null}

          {s.showPrices && total > 0 ? <PayBox s={s} api={api} apply={apply} kind="plan_change" totalCents={total} what={s.settings.upgradeCharge === 'full_price' ? 'full price of the new plan' : 'price difference'} payWith={payWith} onPayWith={setPayWith} cardId={cardId} onCardId={setCardId} resume={() => ({ kind: 'licensing-dialog', path: window.location.pathname, payload: { type: 'change-person-plan', seatId: dialog.seatId, draft: { when, payWith } } })} /> : null}
          {quote.scheduled && s.showPrices ? <p className="text-xs text-gray-500">{quote.note}</p> : null}

          {diff ? (
            <div>
              <SectionLabel>What changes for {who} {quote.scheduled ? `on ${fmtDayShort(quote.effective)}` : 'today'}</SectionLabel>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-gray-200 p-3 text-sm">
                  <b className="text-gray-900">{to.plan_name} includes</b>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-gray-600">
                    {featuresOf(to).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-gray-200 p-3 text-sm">
                  <b className="text-emerald-700">Gains</b>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-gray-600">
                    {diff.gains.length ? diff.gains.map((l) => <li key={l}>{l}</li>) : <li className="list-none text-gray-500">Nothing new.</li>}
                  </ul>
                  <b className="mt-3 block text-red-700">No longer included</b>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-gray-600">
                    {diff.losses.length ? diff.losses.map((l) => <li key={l}>{l}</li>) : <li className="list-none text-gray-500">Nothing is lost.</li>}
                  </ul>
                </div>
              </div>
            </div>
          ) : null}

          {lostNames.length ? (
            <Note tone="warn">
              <b>Add-ons that end:</b> {lostNames.join(', ')} {lostNames.length === 1 ? 'is' : 'are'} not offered with {to.plan_name}, so {who} loses {lostNames.length === 1 ? 'it' : 'them'} when the new plan starts.
            </Note>
          ) : null}
        </>
      ) : null}
      {pc.reason ? <Note tone="warn">{pc.reason}</Note> : null}
      {act.error ? (
        <Note tone="bad">
          {act.error}
          {act.code === 'short_credits' ? <AddCredits className="mt-2" /> : null}
        </Note>
      ) : null}
    </DialogShell>
  );
};

export default ChangePersonPlan;
