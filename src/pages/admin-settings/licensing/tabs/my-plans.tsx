/* My Plans: Overview (seats and what the plan includes), Change plan (cards like
   the pricing page), Status and mode (renewal, cancellation) and History. */

import { useState } from 'react';
import { Check, Plus } from 'lucide-react';

import { formatCents } from '@/lib/licensing/rules';
import {
  billOf,
  categoriesOf,
  categoryName,
  categoryOf,
  cycleOf,
  featuresOf,
  fmtDay,
  historyRows,
  liveSeats,
  mainPlan,
  ownPlanCta,
  planName,
  planOf,
  plansIn,
  plansInUse,
  seatSummary,
  trialLine,
} from '@/lib/licensing/view';
import { cardColumns, maxSavingPct, priceView, showsBillingSwitch, type ProductLine, PRODUCT_BLURB, money } from '@/lib/pricing-cards';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { TabProps } from '../tab-props';
import { PlanCard } from '../parts/plan-card';
import { Card, Chip, Kpi, Note, PillTabs, Table, Td } from '../parts/ui';
import { useAction } from '../parts/use-action';

export const subTabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'change-plan', label: 'Change plan' },
  { id: 'status', label: 'Status and mode' },
  { id: 'history', label: 'History' },
];

const statusChip = (p: TabProps) => {
  const st = p.s.org.state;
  if (p.s.subscription?.trial) return <Chip tone="acc">Free trial</Chip>;
  if (st === 'hold') return <Chip tone="warn">On hold</Chip>;
  if (st === 'suspended') return <Chip tone="bad">Suspended</Chip>;
  if (p.s.subscription?.cancelAtRenewal) return <Chip tone="warn">Ends {fmtDay(p.s.subscription.renewal)}</Chip>;
  return <Chip tone="ok">Active</Chip>;
};

/* ---------------------------------------------------------------- overview */

const Overview = (p: TabProps) => {
  const { s } = p;
  const sub = s.subscription;
  const cycle = cycleOf(s);
  const isAgent = s.me.role === 'agent';
  const mine = liveSeats(s).find((x) => x.personId === s.me.personId);
  const plan = isAgent ? planOf(s, mine?.planUuid) : mainPlan(s);
  const sm = seatSummary(s);
  const bill = billOf(s);
  const view = plan ? priceView(plan, cycle) : null;
  const owner = s.me.role === 'owner';
  const mayInvite = s.me.role !== 'agent';
  const tip = (full: boolean) => (full ? 'Every seat is in use.' : undefined);

  if (!sub || !plan) {
    return (
      <Card title="No subscription yet">
        <p className="text-sm text-gray-600">{isAgent ? 'You have no seat yet. Ask the Account Owner to give you one.' : 'This organization has no subscription. Sign up to a plan to start.'}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {!isAgent ? (
        <Card title={`${plan.plan_name} plan · seats`} right={statusChip(p)}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Kpi label="Your seat" value={sm.yours} sub="came with the plan" />
            <Kpi label="Seats for others" value={sm.others} sub="bought per person" />
            <Kpi label="Assigned seats" value={sm.assigned} sub="including your own seat" />
            <Kpi label="Pending invitations" value={sm.pending} sub="seat reserved" />
            <Kpi label="Available seats" value={sm.available} sub={sm.available ? 'ready to invite' : 'none left'} />
            <Kpi label="Utilization" value={`${sm.pct}%`} sub={`of ${sm.total} seats`} />
          </div>
          <div className="mt-4 grid items-center gap-x-6 gap-y-1 md:grid-cols-[auto_1fr]">
            <div>
              <b className="text-sm text-gray-900">
                {sm.used} of {sm.total} seats used · {sm.pct}%
              </b>
              <div className="text-xs text-gray-500">
                {sm.assigned} assigned + {sm.pending} pending · your own Account Owner seat is one of them
              </div>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${sm.used} of ${sm.total} seats used`}>
              <i className={cn('block h-full rounded-full', sm.pct >= 100 ? 'bg-red-500' : sm.pct >= 90 ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${Math.min(100, sm.pct)}%` }} />
            </div>
          </div>
          {sm.available === 0 && sm.total > 0 ? (
            <Note tone={owner ? 'info' : 'bad'} className="mt-3">
              <b>{tip(true)}</b> {owner ? 'Seats are bought per person: inviting someone buys a seat of the plan you choose for them.' : 'Ask the Account Owner, who can buy seats while inviting.'}
            </Note>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {mayInvite ? (
              <Button type="button" variant="primary" onClick={() => p.openDialog({ type: 'invite' })}>
                <Plus className="size-4" aria-hidden /> Invite people
              </Button>
            ) : null}
            {owner ? (
              <>
                <Button type="button" variant="outline" onClick={() => p.openDialog({ type: 'buy-seats' })}>
                  Buy seats
                </Button>
                <Button type="button" variant="outline" onClick={() => p.setSub('change-plan')}>
                  Upgrade plan
                </Button>
              </>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{isAgent ? 'My plan' : 'My current plan'}</div>
            <h3 className="mt-1 text-2xl font-bold text-gray-900">{plan.plan_name}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {statusChip(p)}
              <Chip>{cycle === 'YEARLY' ? 'Annual subscription' : 'Monthly subscription'}</Chip>
            </div>
          </div>
          {s.showPrices && view?.kind === 'priced' ? (
            <div className="text-right">
              <div className="text-2xl font-bold text-gray-900">{money(view.perMonth)}/user/mo</div>
              <div className="text-xs text-gray-500">{cycle === 'YEARLY' ? `billed annually (${money(view.perYear ?? 0)} a year)` : 'List price'}</div>
            </div>
          ) : null}
        </div>
        {!isAgent ? (
          <div className="mt-4 grid gap-3 rounded-lg bg-gray-50 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Organization subscription</div>
              <b>{s.org.name}</b>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Seats</div>
              <b>
                {sm.total} seats · {plansInUse(s).length} plan{plansInUse(s).length === 1 ? '' : 's'}
              </b>
            </div>
            {s.showPrices ? (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Estimated {cycle === 'YEARLY' ? 'yearly' : 'monthly'}</div>
                <b>{formatCents(bill.totalCents)}</b>
              </div>
            ) : null}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Renews</div>
              <b>{fmtDay(sub.renewal)}</b>
            </div>
          </div>
        ) : null}
        <div className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Included capabilities</div>
        <ul className="mt-2 grid gap-x-8 gap-y-1.5 text-sm text-gray-700 md:grid-cols-2">
          {featuresOf(plan).map((f) => (
            <li key={f} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              <span>{f}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
};

/* ------------------------------------------------------------ change plan */

const ChangePlan = (p: TabProps) => {
  const { s } = p;
  const main = mainPlan(s);
  const sub = s.subscription;
  const lines = categoriesOf(s.plans);
  const [line, setLine] = useState<ProductLine>(categoryOf(main) ?? lines[0]);
  const [cycle, setCycle] = useState(cycleOf(s));
  if (!sub || !main || !lines.length) {
    return (
      <Card title="Choose a plan">
        <p className="text-sm text-gray-600">There is no subscription to change yet.</p>
      </Card>
    );
  }
  const owner = s.me.role === 'owner';
  const plans = plansIn(s.plans, line);
  const mainLine = categoryOf(main);
  const save = maxSavingPct(plans);
  const cols = cardColumns(plans.length);
  const colClass = cols >= 4 ? 'lg:grid-cols-4' : cols === 3 ? 'lg:grid-cols-3' : cols === 2 ? 'lg:grid-cols-2' : '';

  return (
    <Card title="Choose a plan">
      <Note>
        Every plan is sold per seat. Your own plan decides your own features; you can give anyone any plan, in any product line. Plans marked Talk to sales are bought through sales.
        {s.showPrices ? ' Prices are the live 695 prices.' : ''}
      </Note>
      {!owner ? <Note tone="warn" className="mt-3">Only the Account Owner can change the main plan.</Note> : null}
      <div className="mt-4">
        <PillTabs label="Category" items={lines.map((l) => ({ id: l, label: `${categoryName(l)}${l === mainLine ? ' · yours' : ''}` }))} value={line} onChange={setLine} />
      </div>
      <p className="mt-2 text-xs text-gray-500">{PRODUCT_BLURB[line]}</p>
      {showsBillingSwitch(plans) && s.showPrices ? (
        <div className="my-3 flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Billing" className="inline-flex rounded-full bg-gray-100 p-1">
            {(['MONTHLY', 'YEARLY'] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={cycle === c}
                onClick={() => setCycle(c)}
                className={cn('rounded-full px-4 py-1.5 text-xs font-bold tracking-wide', cycle === c ? 'bg-gray-900 text-white' : 'text-gray-600')}
              >
                {c === 'MONTHLY' ? 'MONTHLY' : 'ANNUAL'}
              </button>
            ))}
          </div>
          {save > 0 ? <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">Save up to {save}% paying annually</span> : null}
        </div>
      ) : (
        <div className="h-3" />
      )}
      <div className={cn('grid gap-4 sm:grid-cols-2', colClass)}>
        {plans.map((plan) => {
          const cta = ownPlanCta(main, plan, cycle, sub.cycle);
          return (
            <PlanCard
              key={plan.uuid}
              plan={plan}
              cycle={cycle}
              yours={plan.uuid === main.uuid}
              cta={cta}
              showPrices={s.showPrices}
              disabled={!owner && cta.kind !== 'sales'}
              onClick={() => (cta.kind === 'sales' ? p.openDialog({ type: 'talk-to-sales', planUuid: plan.uuid }) : p.openDialog({ type: 'change-own-plan', planUuid: plan.uuid, cycle }))}
            />
          );
        })}
      </div>
    </Card>
  );
};

/* --------------------------------------------------------- status and mode */

const Status = (p: TabProps) => {
  const { s } = p;
  const sub = s.subscription;
  const act = useAction(p.apply);
  const [confirm, setConfirm] = useState(false);
  if (!sub) {
    return (
      <Card title="Subscription status">
        <p className="text-sm text-gray-600">There is no subscription yet.</p>
      </Card>
    );
  }
  const owner = s.me.role === 'owner';
  const cycle = sub.cycle;
  const sm = seatSummary(s);
  const bill = billOf(s);
  const waiting = liveSeats(s).filter((x) => x.scheduled);
  const locs = s.locations.filter((l) => l.active).length;
  const trial = trialLine(s);

  return (
    <div className="space-y-4">
      <Card title="Subscription management" right={<Chip tone="acc">One subscription, a plan per person</Chip>}>
        <div className="grid grid-cols-2 gap-4 text-sm md:grid-cols-5">
          {[
            ['Active locations', locs],
            ['Subscription records', 1],
            ['Seats · used', `${sm.total} · ${sm.used}`],
            ['Plans in use', plansInUse(s).length],
            ...(s.showPrices ? [[`Estimated ${cycle === 'YEARLY' ? 'yearly' : 'monthly'} cost`, formatCents(bill.totalCents)]] : []),
          ].map(([k, v]) => (
            <div key={String(k)}>
              <div className="text-gray-500">{k}</div>
              <b className="text-base text-gray-900">{v}</b>
            </div>
          ))}
        </div>
        <Note className="mt-4">
          <b>One subscription, a plan per person.</b> Your own plan is the main plan; other people can be on any plan, in any product line. Seats are shared across locations; a location has no plan of its own.
        </Note>
      </Card>

      <Card title="Subscription status" right={statusChip(p)}>
        <div className="space-y-3 text-sm text-gray-700">
          {trial ? <Note tone="info">{trial}</Note> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <div className="text-gray-500">Renews</div>
              <b className="text-base text-gray-900">{fmtDay(sub.renewal)}</b>
            </div>
            <div>
              <div className="text-gray-500">Billing</div>
              <b className="text-base text-gray-900">{cycle === 'YEARLY' ? 'Annual' : 'Monthly'}</b>
            </div>
            <div>
              <div className="text-gray-500">Main plan</div>
              <b className="text-base text-gray-900">{planName(s, sub.mainPlanUuid)}</b>
            </div>
          </div>
          {sub.cancelAtRenewal ? (
            <Note tone="warn">
              <b>The subscription ends on {fmtDay(sub.renewal)}.</b> Nothing changes before then, and you can undo this until that day.
            </Note>
          ) : waiting.length ? null : (
            <p>No change is pending. The current plan and its features are in effect.</p>
          )}
          {waiting.length ? (
            <div>
              <b className="text-gray-900">Changes waiting for the renewal</b>
              <ul className="mt-1 list-disc pl-5">
                {waiting.map((x) => (
                  <li key={x.id}>
                    {s.people.find((q) => q.id === x.personId)?.name ?? x.invitedEmail ?? 'A seat'}: {planName(s, x.planUuid)} → {planName(s, x.scheduled!.toPlanUuid)} on {fmtDay(x.scheduled!.effective)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {owner ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" variant="outline" disabled={act.busy} onClick={() => act.run(() => p.api.simulateRenewal())}>
                Simulate renewal
              </Button>
              {sub.cancelAtRenewal ? (
                <Button type="button" variant="primary" disabled={act.busy} onClick={() => act.run(() => p.api.cancelSubscription(false))}>
                  Undo cancellation
                </Button>
              ) : confirm ? (
                <>
                  <span className="text-sm text-gray-700">End the subscription on {fmtDay(sub.renewal)}?</span>
                  <Button type="button" variant="destructive" disabled={act.busy} onClick={() => act.run(() => p.api.cancelSubscription(true), () => setConfirm(false))}>
                    Yes, cancel at renewal
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
                    Keep it
                  </Button>
                </>
              ) : (
                <Button type="button" variant="destructiveOutline" onClick={() => setConfirm(true)}>
                  Cancel subscription
                </Button>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-500">Only the Account Owner can renew or cancel.</p>
          )}
          {act.error ? <Note tone="bad">{act.error}</Note> : null}
        </div>
      </Card>
    </div>
  );
};

/* ---------------------------------------------------------------- history */

const History = ({ s }: TabProps) => {
  const rows = historyRows(s);
  return (
    <Card title="History" right={<span className="text-xs text-gray-500">Every plan change, who made it and when it took effect</span>}>
      {rows.length ? (
        <Table head={['When', 'Who', 'What', 'Details']}>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap">{fmtDay(r.at)}</Td>
              <Td>{r.who}</Td>
              <Td className="font-medium">{r.what}</Td>
              <Td className="text-gray-600">{r.detail}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <p className="text-sm text-gray-600">No plan has been changed yet.</p>
      )}
    </Card>
  );
};

/* -------------------------------------------------------------------- tab */

const MyPlans = (p: TabProps) => {
  const sub = p.sub && subTabs.some((t) => t.id === p.sub) ? p.sub : 'overview';
  if (sub === 'change-plan') return <ChangePlan {...p} />;
  if (sub === 'status') return <Status {...p} />;
  if (sub === 'history') return <History {...p} />;
  return <Overview {...p} />;
};

export default MyPlans;

