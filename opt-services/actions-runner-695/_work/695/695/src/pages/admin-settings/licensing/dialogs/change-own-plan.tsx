/* Change your own plan (the main plan). Upgrades: Immediately or From next
   month. A downgrade, or a switch of billing cycle, happens at the next
   renewal with nothing charged today. Needs a ticked confirmation because it
   changes the owner's features and the bill. When the current plan has no list
   price (the live Ultimate record, or a plan no longer listed) the change is
   made at the next renewal with nothing charged. Every reason the confirm
   button is off is written in the dialog. */

import { useState } from 'react';

import { buildBill, formatCents, seatPrice, type ChangeWhen } from '@/lib/licensing/rules';
import { addonLines, featureDiff, fmtDay, liveSeats, newKey, ownerSeat, payState, periodWord, planChangeState, planOf, seatLines } from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';
import { cardIdFor, defaultPayWith, type PayWith } from '@/lib/licensing/pay-with';

import type { DialogProps, LicensingDialog } from '../tab-props';
import { DialogShell, Rows } from '../parts/dialog-shell';
import { AddCredits, PayBox } from '../parts/pay-box';
import { Chip, Note, SectionLabel } from '../parts/ui';
import { useAction } from '../parts/use-action';

const ChangeOwnPlan = ({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'change-own-plan' }>>) => {
  const sub = s.subscription;
  const seat = ownerSeat(s);
  const d = (dialog.draft ?? {}) as { when?: ChangeWhen; payWith?: PayWith };
  const [when, setWhen] = useState<ChangeWhen>(d.when ?? 'now');
  const [sure, setSure] = useState(false);
  const [payWith, setPayWith] = useState<PayWith>(d.payWith ?? defaultPayWith(s, 'plan_change'));
  const [cardId, setCardId] = useState<string | null>(null);
  const act = useAction(apply);
  /* The owner's own seat moves; with no seat yet, the main plan is the one shown. */
  const pc = planChangeState(s, seat ?? (sub ? { id: '', personId: s.org.ownerPersonId, planUuid: sub.mainPlanUuid, status: 'assigned', boughtAt: s.today, assignedAt: null, invitedEmail: null, scheduled: null, addonIds: [], history: [] } : null), dialog.planUuid, when, dialog.cycle);
  const from = pc.from;
  const to = planOf(s, dialog.planUuid);

  if (!sub || !from || !to) {
    return (
      <DialogShell title="Change your plan" close={close} footer={<Button onClick={close}>Close</Button>}>
        <Note tone="bad">The plan could not be found. Close this and choose again.</Note>
      </DialogShell>
    );
  }

  const cur = sub.cycle;
  const target = dialog.cycle;
  const cycleSwitch = from.uuid === to.uuid && cur !== target;
  const q = pc.quote;
  /* A cycle switch has nothing to charge today: it starts at the renewal. */
  const scheduled = cycleSwitch || !!q?.scheduled;
  const choose = !cycleSwitch && !!q && q.whenOptions.length > 0;
  const total = cycleSwitch ? 0 : (q?.charge.totalCents ?? 0);
  const rawKind = cycleSwitch ? 'switch' : (q?.kind ?? 'same');
  /* A plan with no list price is the top of the ladder: moving off it is a downgrade. */
  const kind = rawKind === 'from_unpriced' ? 'downgrade' : rawKind;
  const switchReason = cycleSwitch && seatPrice(to, target) === null ? `${to.plan_name} has no price on the ${target === 'YEARLY' ? 'annual' : 'monthly'} billing cycle.` : null;
  const reason = cycleSwitch ? switchReason : pc.reason;
  const usable = cycleSwitch ? !switchReason && s.me.role === 'owner' : pc.usable;
  const st = total > 0 ? payState(s, 'plan_change', total, payWith) : null;
  const others = Math.max(0, liveSeats(s).length - 1);
  const effective = scheduled ? sub.renewal : s.today;

  const bill = (cycle: typeof cur, swapOwner: boolean) =>
    buildBill(
      seatLines(s, swapOwner && seat ? { seatId: seat.id, planUuid: to.uuid } : undefined),
      addonLines(s),
      cycle,
      s.org.taxRate,
    );
  const now = bill(cur, false);
  const after = bill(target, true);
  const noun = target === 'YEARLY' ? 'yearly' : 'monthly';
  const curNoun = cur === 'YEARLY' ? 'yearly' : 'monthly';
  /* When the billing frequency changes, the two columns are in different units: say so. */
  const totalLabel = cur === target ? `${noun[0].toUpperCase()}${noun.slice(1)} total` : `Total (${curNoun} now, ${noun} after)`;
  const estimateLabel = cur === target ? `${noun[0].toUpperCase()}${noun.slice(1)} estimate` : `Estimate (${curNoun} now, ${noun} after)`;
  const diff = featureDiff(from, to);
  const verb = kind === 'upgrade' ? 'Upgrade' : kind === 'downgrade' ? 'Downgrade' : 'Switch billing';

  const confirm = () => {
    if (!usable || !sure) return;
    void act.run(() => api.changeOwnPlan({ idempotencyKey: newKey(), toPlanUuid: to.uuid, when: scheduled ? 'renewal' : 'now', cycle: target, payWith, payCardId: cardIdFor(s, payWith, cardId) }), close);
  };

  return (
    <DialogShell
      title={cycleSwitch ? `Switch to ${target === 'YEARLY' ? 'annual' : 'monthly'} billing` : `${verb}: ${from.plan_name} → ${to.plan_name}`}
      description="This changes your own seat. Other people keep their own plans."
      close={close}
      footer={
        <>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={!usable || !sure || !!st?.blocked || act.busy} onClick={confirm}>
            {cycleSwitch ? 'Confirm switch' : kind === 'downgrade' ? 'Schedule Downgrade' : `Confirm ${verb}`}
          </Button>
        </>
      }
    >
      <div>
        <Chip tone={kind === 'downgrade' ? 'warn' : 'ok'}>{cycleSwitch ? 'Billing cycle' : verb}</Chip>
      </div>
      {s.showPrices ? (
        <div className="overflow-hidden rounded-lg border border-gray-200 text-sm">
          <div className="grid grid-cols-[1.2fr_1fr_1fr] bg-gray-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            <span />
            <span>Current</span>
            <span>Proposed</span>
          </div>
          {[
            ['Your own seat', from.plan_name, to.plan_name],
            [
              'Price of your seat',
              seatPrice(from, cur) ? `${formatCents(seatPrice(from, cur)?.periodCents ?? 0)}/seat/${periodWord(cur)}` : 'No list price',
              `${formatCents(seatPrice(to, target)?.periodCents ?? 0)}/seat/${periodWord(target)}`,
            ],
            ['Other people', `${others} keep their plan`, `${others} keep their plan`],
            [totalLabel, formatCents(now.subtotalCents), formatCents(after.subtotalCents)],
          ].map((r) => (
            <div key={r[0]} className="grid grid-cols-[1.2fr_1fr_1fr] gap-2 border-t border-gray-100 px-3 py-2">
              <span className="text-gray-600">{r[0]}</span>
              <span>{r[1]}</span>
              <b>{r[2]}</b>
            </div>
          ))}
        </div>
      ) : null}

      {!cycleSwitch && (diff.gains.length || diff.losses.length) ? (
        <div>
          <SectionLabel>What changes</SectionLabel>
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
            <li>
              <b>People:</b> only your own seat moves to {to.plan_name}. {others} other {others === 1 ? 'person keeps' : 'people keep'} their own plan.
            </li>
            {diff.gains.length ? (
              <li className="text-emerald-700">
                <b>You gain:</b> {diff.gains.join(', ')}.
              </li>
            ) : null}
            {diff.losses.length ? (
              <li className="text-red-700">
                <b>No longer included:</b> {diff.losses.join(', ')}.
              </li>
            ) : null}
          </ul>
          {kind === 'downgrade' && diff.losses.length ? (
            <Note tone="warn" className="mt-3">
              <b>Check your integrations and configuration.</b> Anything connected to what is no longer included will stop being available.
            </Note>
          ) : null}
        </div>
      ) : null}

      <div>
        <SectionLabel>Effective date</SectionLabel>
        {choose ? (
          <div role="radiogroup" aria-label="Effective date" className="space-y-2 text-sm">
            <label className="flex cursor-pointer gap-2">
              <input type="radio" name="own-when" className="mt-1" checked={when === 'now'} onChange={() => setWhen('now')} />
              <span>
                <b>Immediately</b> · {fmtDay(s.today)},{' '}
                {s.settings.upgradeCharge === 'full_price' ? `the full price of ${to.plan_name} is charged today` : 'the price difference for the days left is charged today'}
              </span>
            </label>
            <label className="flex cursor-pointer gap-2">
              <input type="radio" name="own-when" className="mt-1" checked={when === 'renewal'} onChange={() => setWhen('renewal')} />
              <span>
                <b>{cur === 'YEARLY' ? 'From next billing' : 'From next month'}</b> · {fmtDay(sub.renewal)}, nothing charged today
              </span>
            </label>
          </div>
        ) : (
          <Note>
            <b>{cycleSwitch ? 'The new billing cycle starts at your renewal' : 'Downgrades take effect at the next renewal'}, {fmtDay(sub.renewal)}.</b>{' '}
            {rawKind === 'from_unpriced' ? 'Your current plan has no list price on this billing cycle, so it cannot be compared. ' : ''}Nothing is charged today and your current plan stays until then.
          </Note>
        )}
      </div>

      {s.showPrices ? (
        <div>
          <SectionLabel>Billing adjustment (estimate)</SectionLabel>
          <Rows
            rows={[
              [estimateLabel, `${formatCents(now.subtotalCents)} → ${formatCents(after.subtotalCents)}`],
              [cur === target ? `${noun[0].toUpperCase()}${noun.slice(1)} change` : 'Change', `${after.subtotalCents - now.subtotalCents >= 0 ? '+' : '\u2212'}${formatCents(Math.abs(after.subtotalCents - now.subtotalCents))} a ${periodWord(target)}`],
            ]}
          />
        </div>
      ) : null}

      {s.showPrices ? (
        total > 0 ? (
          <PayBox s={s} api={api} apply={apply} kind="plan_change" totalCents={total} what="" payWith={payWith} onPayWith={setPayWith} cardId={cardId} onCardId={setCardId} resume={() => ({ kind: 'licensing-dialog', path: window.location.pathname, payload: { type: 'change-own-plan', planUuid: dialog.planUuid, cycle: dialog.cycle, draft: { when, payWith } } })} />
        ) : (
          <Rows
            rows={[
              [kind === 'downgrade' ? 'Charge today' : 'Charged today', kind === 'downgrade' ? 'None. The new price starts on the effective date.' : formatCents(0)],
              ['Effective date', fmtDay(effective)],
            ]}
          />
        )
      ) : null}

      <label className="flex cursor-pointer gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
        <input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>I understand this changes my own plan, my features and the bill; other people keep their plans.</span>
      </label>
      {reason ? <Note tone="warn">{reason}</Note> : null}
      {act.error ? (
        <Note tone="bad">
          {act.error}
          {act.code === 'short_credits' ? <AddCredits className="mt-2" /> : null}
        </Note>
      ) : null}
    </DialogShell>
  );
};

export default ChangeOwnPlan;
