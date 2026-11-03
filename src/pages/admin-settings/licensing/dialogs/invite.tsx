/* Invite people, in two steps: 1 Person (who, role, location, group) and 2 Plan
   (every plan in four category tabs). When no seat of the chosen plan is free
   the dialog says one will be bought, and what it costs from the wallet. */

import { useMemo, useState } from 'react';

import { formatCents, isSelfServe, quoteSeats } from '@/lib/licensing/rules';
import type { Person } from '@/lib/licensing/types';
import { ROLE_LABEL, canBuy, cycleOf, freeSeatsOf, mainPlan, newKey, parseInvitees, payState, planOf, policyOf } from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';
import { cardIdFor, defaultPayWith, type PayWith } from '@/lib/licensing/pay-with';

import type { DialogProps, LicensingDialog } from '../tab-props';
import { DialogShell, Rows } from '../parts/dialog-shell';
import { PayBox } from '../parts/pay-box';
import { PlanPicker } from '../parts/plan-picker';
import { Note } from '../parts/ui';
import { useAction } from '../parts/use-action';
import TalkToSales from './talk-to-sales';

const ROLES: Person['role'][] = ['agent', 'group_admin', 'location_admin'];
const field = 'mt-1.5 h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/30';

const Invite = ({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'invite' }>>) => {
  const me = s.people.find((p) => p.id === s.me.personId);
  const locations = s.locations.filter((l) => l.active);
  /* What was typed before the person left for Add credits, put back. */
  const d = (dialog.draft ?? {}) as { step?: 1 | 2; text?: string; role?: Person['role']; locationId?: string; groupId?: string; planUuid?: string | null; payWith?: PayWith };
  const [step, setStep] = useState<1 | 2>(d.step ?? 1);
  const [text, setText] = useState(d.text ?? '');
  const [role, setRole] = useState<Person['role']>(d.role ?? 'agent');
  const [locationId, setLocationId] = useState(d.locationId ?? (me && locations.some((l) => l.id === me.locationId) ? me.locationId : (locations[0]?.id ?? '')));
  const [groupId, setGroupId] = useState(d.groupId ?? '');
  const [payWith, setPayWith] = useState<PayWith>(d.payWith ?? defaultPayWith(s, 'seat'));
  const [cardId, setCardId] = useState<string | null>(null);
  const defaultPlan = s.plans.find((p) => p.uuid === s.subscription?.mainPlanUuid && isSelfServe(p, cycleOf(s)))?.uuid ?? null;
  const [planUuid, setPlanUuid] = useState<string | null>(d.planUuid ?? defaultPlan);
  const [salesFor, setSalesFor] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const act = useAction(apply);

  const cycle = cycleOf(s);
  const parsed = useMemo(() => parseInvitees(text), [text]);
  const groups = s.groups.filter((g) => g.locationId === locationId);
  const plan = planOf(s, planUuid);
  const need = parsed.people.length;
  const free = plan ? freeSeatsOf(s, plan.uuid) : 0;
  const toBuy = Math.max(0, need - free);
  const sub = s.subscription;
  const buyQuote = plan && sub && toBuy > 0 ? quoteSeats(plan, toBuy, cycle, s.today, sub.renewal, policyOf(s)) : null;
  const st = buyQuote ? payState(s, 'seat', buyQuote.charge.totalCents, payWith) : null;
  const may = canBuy(s);
  /* Somebody who may not buy seats cannot invite past the free ones. */
  const noRoom = toBuy > 0 && !may;
  const personErr = !need ? 'Add at least one person: a name and an e-mail, one per line.' : parsed.bad.length ? `Not an e-mail address: ${parsed.bad.join(', ')}` : '';

  if (salesFor) return <TalkToSales s={s} api={api} apply={apply} dialog={{ type: 'talk-to-sales', planUuid: salesFor }} close={() => setSalesFor(null)} />;

  const next = () => {
    setTouched(true);
    if (!personErr && locationId) setStep(2);
  };
  const send = () => {
    if (!plan || personErr) return;
    void act.run(
      () => api.invite({ idempotencyKey: newKey(), people: parsed.people, role, locationId, groupId: groupId || null, planUuid: plan.uuid, payWith, payCardId: cardIdFor(s, payWith, cardId) }),
      close,
    );
  };

  const resume = () => ({ kind: 'licensing-dialog' as const, path: window.location.pathname, payload: { type: 'invite', draft: { step, text, role, locationId, groupId, planUuid, payWith } } });
  const what = `${need} invitation${need === 1 ? '' : 's'}`;

  return (
    <DialogShell
      wide={step === 2}
      title={step === 1 ? 'Invite people' : 'Invite people · choose a plan'}
      description={step === 1 ? 'Step 1 of 2 · Person' : 'Step 2 of 2 · Plan. Every person uses one seat of the plan you choose.'}
      close={close}
      footer={
        step === 1 ? (
          <>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={next}>
              Next: choose a plan
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button type="button" variant="primary" disabled={!plan || noRoom || !!st?.blocked || act.busy} onClick={send}>
              {need === 1 ? 'Send invitation' : `Send ${need} invitations`}
              {buyQuote && s.showPrices ? ` · ${formatCents(buyQuote.charge.totalCents)}` : ''}
            </Button>
          </>
        )
      }
    >
      {step === 1 ? (
        <>
          <label className="block text-sm font-medium text-gray-900">
            Who are you inviting?
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder={'Ann Lee <ann@company.com>\nbob@company.com'}
              className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
            />
            <span className="mt-1 block text-xs font-normal text-gray-500">One person per line: a name and an e-mail, or just the e-mail.</span>
          </label>
          {touched && personErr ? <Note tone="bad">{personErr}</Note> : need ? <p className="text-sm text-gray-600">{need} {need === 1 ? 'person' : 'people'} to invite.</p> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm font-medium text-gray-900">
              Role
              <select className={field} value={role} onChange={(e) => setRole(e.target.value as Person['role'])}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-900">
              Location
              <select
                className={field}
                value={locationId}
                onChange={(e) => {
                  setLocationId(e.target.value);
                  setGroupId('');
                }}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-900">
              Group
              <select className={field} value={groupId} onChange={(e) => setGroupId(e.target.value)} disabled={!groups.length}>
                <option value="">No group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!locations.length ? <Note tone="bad">There is no active location to invite people to. Add a location first.</Note> : null}
        </>
      ) : (
        <>
          <div role="tablist" aria-label="Steps" className="flex gap-1 rounded-lg bg-gray-100 p-1 text-sm font-medium">
            <button type="button" role="tab" aria-selected={false} className="rounded-md px-3 py-1.5 text-gray-600" onClick={() => setStep(1)}>1 · Person</button>
            <button type="button" role="tab" aria-selected className="rounded-md bg-white px-3 py-1.5 text-primary shadow-xs">2 · Plan{plan ? ` · ${plan.plan_name}` : ''}</button>
          </div>
          <dl className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
            <div className="flex justify-between gap-3 py-1"><dt className="text-gray-600">Inviting</dt><dd className="text-right font-mono text-[13px] font-semibold">{[what, ROLE_LABEL[role], locations.find((l) => l.id === locationId)?.name, groups.find((g) => g.id === groupId)?.name].filter(Boolean).join(' · ')}</dd></div>
            {mainPlan(s) ? <div className="flex justify-between gap-3 border-t border-gray-200 py-1"><dt className="text-gray-600">Your current plan</dt><dd className="font-mono text-[13px] font-semibold">{mainPlan(s)!.plan_name}</dd></div> : null}
          </dl>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Choose a plan · every plan, one seat per person</div>
          <PlanPicker s={s} cycle={cycle} value={planUuid} onChange={setPlanUuid} onSales={setSalesFor} showFree markUuid={s.subscription?.mainPlanUuid} name="invite-plan" />
          {plan ? (
            <div className="space-y-2">
              <Rows
                rows={[
                  [`${plan.plan_name} seats free`, String(free)],
                  ['This invitation uses', String(need)],
                  ['Left after it', String(Math.max(0, free - need))],
                ]}
              />
              {toBuy > 0 && may ? (
                <>
                  <Note>
                    <b>
                      {toBuy} {plan.plan_name} seat{toBuy === 1 ? '' : 's'} will be bought when you send.
                    </b>{' '}
                    Every person needs their own seat.
                    {buyQuote && s.showPrices ? ` Price for the rest of this cycle: ${formatCents(buyQuote.charge.totalCents)}.` : ''}
                  </Note>
                  {buyQuote && s.showPrices ? <PayBox s={s} api={api} apply={apply} kind="seat" totalCents={buyQuote.charge.totalCents} what="prorated" payWith={payWith} onPayWith={setPayWith} cardId={cardId} onCardId={setCardId} resume={resume} /> : null}
                </>
              ) : null}
              {noRoom ? (
                <Note tone="bad">
                  <b>Every seat is in use.</b> {free === 0 ? 'No' : `Only ${free}`} {plan.plan_name} seat{free === 1 ? ' is' : 's are'} free and you need {need}. Ask the Account Owner, who can buy seats while inviting.
                </Note>
              ) : null}
            </div>
          ) : (
            <Note>Choose a plan to go on. Plans sold through sales are shown with Talk to sales.</Note>
          )}
        </>
      )}
      {act.error ? <Note tone="bad">{act.error}</Note> : null}
    </DialogShell>
  );
};

export default Invite;
