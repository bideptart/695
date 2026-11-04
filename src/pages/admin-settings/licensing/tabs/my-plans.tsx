/* My Plans: Overview (seats and what the plan includes), Change plan (cards like
   the pricing page), Status and mode (renewal, cancellation) and History. */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Info, Lock } from 'lucide-react';

import { buildBill, formatCents, seatPrice } from '@/lib/licensing/rules';
import {
  billOf,
  categoriesOf,
  categoryName,
  categoryOf,
  cycleOf,
  featuresOf,
  fmtDay,
  liveSeats,
  addonLines,
  mainPlan,
  ownerSeat,
  planOf,
  seatLines,
  myPlanOf,
  nextStepUp,
  ownPlanCta,
  planName,
  plansIn,
  plansSubTabsFor,
  plansInUse,
  personOf,
  seatSummary,
  subscriptionHistory,
  trialLine,
} from '@/lib/licensing/view';
import { cardColumns, maxSavingPct, priceView, showsBillingSwitch, type ProductLine, PRODUCT_BLURB, money } from '@/lib/pricing-cards';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { TabProps } from '../tab-props';
import { PlanCard } from '../parts/plan-card';
import { Card, Chip, Kpi, Note, PillTabs } from '../parts/ui';
import { DataTable, type Column } from '../parts-b/data-table';
import { useAction } from '../parts/use-action';

/* Which sub-tabs show depends on the role (see plansSubTabsFor); the shell asks for them. */
export const subTabs = plansSubTabsFor('owner');
export const subTabsFor = plansSubTabsFor;

const statusChip = (p: TabProps) => {
  const st = p.s.org.state;
  if (p.s.subscription?.trial) return <Chip tone="acc">Free trial</Chip>;
  if (st === 'hold') return <Chip tone="warn">On hold</Chip>;
  if (st === 'restricted') return <Chip tone="warn">Restricted</Chip>;
  if (st === 'suspended') return <Chip tone="bad">Suspended</Chip>;
  if (st === 'closed') return <Chip tone="bad">Closed</Chip>;
  if (p.s.subscription?.cancelAtRenewal) return <Chip tone="warn">Ends {fmtDay(p.s.subscription.renewal)}</Chip>;
  return <Chip tone="ok">Active</Chip>;
};

/* ------------------------------------------- a plan change waiting for renewal */

/* Shown on Overview and Change plan once the owner has asked for a plan that starts at the renewal. */
const PendingChange = (p: TabProps) => {
  const { s } = p;
  const act = useAction(p.apply);
  const sub = s.subscription;
  const seat = ownerSeat(s);
  const sch = seat?.scheduled;
  if (s.me.role !== 'owner' || !sub || !seat || !sch) return null;
  const from = planOf(s, seat.planUuid);
  const to = planOf(s, sch.toPlanUuid);
  if (!to) return null;
  const cyc = sub.cycle;
  const price = s.showPrices ? seatPrice(to, cyc) : null;
  const total = s.showPrices ? buildBill(seatLines(s, { seatId: seat.id, planUuid: to.uuid }), addonLines(s), cyc, s.org.taxRate).subtotalCents : null;
  const seats = liveSeats(s).length;
  const word = cyc === 'YEARLY' ? 'year' : 'month';
  return (
    <div className="space-y-3">
      <Note>
        <b className="block text-sm">Plan change scheduled — {from?.plan_name ?? 'your plan'} to {to.plan_name}, on {fmtDay(sch.effective)}</b>
        You keep {from?.plan_name ?? 'your current plan'} and everything in it until then.
        {price && total !== null ? ` At renewal your bill becomes ${formatCents(price.periodCents)}/user × ${seats} ${seats === 1 ? 'seat' : 'seats'} = ${formatCents(total)}.` : ''}
      </Note>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[15px] font-semibold text-gray-900">Requested plan</div>
          <div className="text-sm text-gray-500">
            {to.plan_name}
            {price ? ` · ${formatCents(price.periodCents)}/${word}/user` : ''} · requested {sch.requestedAt?.slice(0, 10) ?? fmtDay(s.today)}
          </div>
        </div>
        <Button type="button" variant="outline" disabled={act.busy} onClick={() => act.run(() => p.api.cancelScheduledChange(seat.id))}>
          Cancel plan change
        </Button>
        </div>
      </Card>
      {act.error ? <Note tone="bad">{act.error}</Note> : null}
    </div>
  );
};

/* ---------------------------------------------------------------- overview */

const Overview = (p: TabProps) => {
  const navigate = useNavigate();
  const { s } = p;
  const sub = s.subscription;
  const cycle = cycleOf(s);
  const isAgent = s.me.role === 'agent';
  const mine = liveSeats(s).find((x) => x.personId === s.me.personId);
  /* Every role sees the capabilities of THEIR plan (myPlanOf): own seat for a
     Group Admin or Agent, the main plan for the owner and a Location Admin. */
  const plan = myPlanOf(s);
  const ownSeatPlan = s.me.role === 'group_admin' && !!mine && plan?.uuid === mine.planUuid;
  const sm = seatSummary(s);
  const bill = billOf(s);
  const view = plan ? priceView(plan, cycle) : null;
  const owner = s.me.role === 'owner';
  const tip = (full: boolean) => (full ? 'Every seat is in use.' : undefined);

  if (!sub || !plan) {
    return (
      <Card title="No subscription yet">
        <p className="text-sm text-gray-600">{isAgent ? 'You have no seat yet. Ask the Account Owner to give you one.' : 'This organization has no subscription. Sign up to a plan to start.'}</p>
      </Card>
    );
  }

  const scoped = s.me.role === 'location_admin' || s.me.role === 'group_admin';
  const me = personOf(s, s.me.personId);
  const myLoc = s.locations.find((l) => l.id === me?.locationId)?.name;
  const myGroup = s.groups.find((g) => g.id === me?.groupId)?.name;
  const inUse = plansInUse(s);

  return (
    <div className="space-y-4">
      <PendingChange {...p} />
      {owner ? (
        <Card title="Seats across all plans" right={statusChip(p)}>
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
              <b>{tip(true)}</b> {owner ? 'Seats are bought per person. Add people on the People page, or buy seats here first.' : 'Ask the Account Owner, who can buy seats while inviting.'}
            </Note>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {owner ? (
              <>
                <Button type="button" variant="primary" onClick={() => p.openDialog({ type: 'buy-seats' })}>
                  Buy seats
                </Button>
                <Button type="button" variant="outline" onClick={() => p.setSub('change-plan')}>
                  Upgrade plan
                </Button>
                <Button type="button" variant="outline" onClick={() => navigate('/admin-settings/people')}>
                  Add people (People page)
                </Button>
              </>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{isAgent || ownSeatPlan ? 'My plan' : scoped ? 'Main plan (the Account Owner\u2019s)' : 'My current plan'}</div>
            <h3 className="mt-1 text-2xl font-bold text-gray-900">{plan.plan_name}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {statusChip(p)}
              {!scoped && !isAgent ? <Chip>{cycle === 'YEARLY' ? 'Annual subscription' : 'Monthly subscription'}</Chip> : null}
            </div>
          </div>
          {s.showPrices && view?.kind === 'priced' ? (
            <div className="text-right">
              <div className="text-2xl font-bold text-gray-900">{money(view.perMonth)}/user/mo</div>
              <div className="text-xs text-gray-500">{cycle === 'YEARLY' ? `billed annually (${money(view.perYear ?? 0)} a year)` : 'List price'}</div>
            </div>
          ) : null}
        </div>
        {scoped && !ownSeatPlan ? <p className="mt-3 text-sm text-gray-700">The highest plan anyone in {s.org.name} can have. Prices are visible to the Account Owner only.</p> : null}
        {ownSeatPlan ? <p className="mt-3 text-sm text-gray-700">The plan of your own seat. Prices are visible to the Account Owner only.</p> : null}
        {isAgent ? <p className="mt-3 text-sm text-gray-700">{[me?.name, myLoc, myGroup].filter(Boolean).join(' · ')}</p> : null}
        {isAgent && mine?.scheduled ? (
          <Note className="mt-3">
            Your plan moves to {planName(s, mine.scheduled.toPlanUuid)} on {fmtDay(mine.scheduled.effective)}.
          </Note>
        ) : null}
        {isAgent ? (
          <div className="mt-4 grid gap-3 rounded-lg bg-gray-50 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Assigned product" value="695" />
            <Fact label="Plan tier" value={plan.tier || plan.plan_name.split(' ').slice(-1)[0]} />
            <Fact label="Your seat" value={!mine ? 'No seat yet' : mine.status === 'assigned' ? 'In use' : mine.status === 'invited' ? 'Invited' : mine.status === 'suspended' ? 'Suspended' : mine.status} />
            <Fact label="Assigned on" value={fmtDay(mine?.assignedAt)} />
            <Fact label="Renews" value={fmtDay(sub.renewal)} />
            <Fact label="Your add-ons" value={mine?.addonIds.length ? mine.addonIds.map((id) => s.addonCatalogue.find((x) => x.id === id)?.name ?? id).join(', ') : 'None'} />
          </div>
        ) : (
          <div className="mt-4 grid gap-3 rounded-lg bg-gray-50 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {scoped ? (
              <>
                <Fact label="Plans in use" value={inUse.map((x) => x.plan.plan_name).join(', ')} />
                <Fact label="Seats in use" value={`${sm.used} of ${sm.total} seats`} />
              </>
            ) : (
              <>
                <Fact label="Organization subscription" value={s.org.name} />
                <Fact label="Seats" value={`${sm.total} seats \u00b7 ${inUse.length} plan${inUse.length === 1 ? '' : 's'}`} />
                {s.showPrices ? <Fact label={`Estimated ${cycle === 'YEARLY' ? 'yearly' : 'monthly'}`} value={formatCents(bill.totalCents)} /> : null}
              </>
            )}
            <Fact label="Renews" value={fmtDay(sub.renewal)} />
          </div>
        )}
        <div className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{isAgent ? 'Enabled features' : 'Included capabilities'}</div>
        <FeatureList plan={plan} />
      </Card>
    </div>
  );
};

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div>
    <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
    <b>{value}</b>
  </div>
);

const FeatureList = ({ plan, lock }: { plan: NonNullable<ReturnType<typeof mainPlan>>; lock?: boolean }) => (
  <ul className="mt-2 grid gap-x-8 gap-y-1.5 text-sm text-gray-700 md:grid-cols-2">
    {featuresOf(plan).map((f) => (
      <li key={f} className="flex gap-2">
        {lock ? <Lock className="mt-0.5 size-4 shrink-0 text-gray-400" aria-hidden /> : <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />}
        <span>{f}</span>
      </li>
    ))}
  </ul>
);

/* ---------------------------------------------------------- what's included */

const Includes = (p: TabProps) => {
  const { s } = p;
  const isAgent = s.me.role === 'agent';
  const plan = myPlanOf(s);
  const me = personOf(s, s.me.personId);
  const place = s.me.role === 'group_admin' ? s.groups.find((g) => g.id === me?.groupId)?.name : s.locations.find((l) => l.id === me?.locationId)?.name;
  const up = nextStepUp(s, plan);
  const missing = plan && up ? featuresOf(up).filter((f) => !featuresOf(plan).includes(f)) : [];
  if (!plan) {
    return (
      <Card title="What the plan includes">
        <p className="text-sm text-gray-600">{isAgent ? 'You have no seat yet. Ask the Account Owner to give you one.' : 'There is no subscription yet.'}</p>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <Card title={isAgent ? 'What my plan includes' : 'What the plan includes'}>
        <FeatureList plan={plan} />
        <Note className="mt-4">
          {isAgent
            ? 'Your features come from the licence assigned to you, not from your role. Changing a role never raises a plan.'
            : `Only the Account Owner can change the plan or buy licences. ${s.me.role === 'group_admin' ? `You work inside the seats delegated to ${place ?? 'your group'}.` : `You manage licences inside ${place ?? 'your location'} within the seats allocated to it.`}`}
        </Note>
      </Card>
      {isAgent && up ? (
        <Card title="Not in your plan" right={<span className="text-xs text-gray-500">Next step up: {up.plan_name}</span>}>
          {missing.length ? (
            <ul className="grid gap-x-8 gap-y-1.5 text-sm text-gray-700 md:grid-cols-2">
              {missing.map((f) => (
                <li key={f} className="flex gap-2">
                  <Lock className="mt-0.5 size-4 shrink-0 text-gray-400" aria-hidden />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-600">Nothing extra.</p>
          )}
        </Card>
      ) : null}
      {isAgent ? (
        <Card title="My access" right={<span className="text-xs text-gray-500">Set by your Group Admin</span>}>
          <ul className="space-y-1.5 text-sm text-gray-700">
            <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />See my plan, features, add-ons and renewal</li>
            <li className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0 text-gray-400" aria-hidden />Assign, revoke or change a licence <span className="text-xs text-gray-500">Agents never administer licences.</span></li>
          </ul>
        </Card>
      ) : null}
    </div>
  );
};

/* ------------------------------------------------------------- my add-ons */

const MyAddons = ({ s }: TabProps) => {
  const mine = s.heldAddons.filter((h) => h.assignedPersonIds.includes(s.me.personId));
  const name = (id: string) => s.addonCatalogue.find((a) => a.id === id)?.name ?? id;
  return (
    <Card title="My add-ons">
      {mine.length ? (
        <ul className="grid gap-x-8 gap-y-1.5 text-sm text-gray-700 md:grid-cols-2">
          {mine.map((h) => (
            <li key={h.addonId} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              <span>{name(h.addonId)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-600">No add-ons assigned to you.</p>
      )}
    </Card>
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
    <div className="space-y-4">
    <PendingChange {...p} />
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          Choose a plan
          <span className="group relative inline-flex">
            <button type="button" aria-label="About plans and seats" aria-describedby="choose-plan-info" className="inline-flex size-5 items-center justify-center rounded-full text-gray-500 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <Info className="size-4" aria-hidden />
            </button>
            <span id="choose-plan-info" role="tooltip" className="pointer-events-none invisible absolute left-0 top-full z-20 mt-2 w-80 max-w-[80vw] rounded-lg border border-gray-200 bg-white p-3 text-xs font-normal leading-relaxed text-gray-700 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
              Every plan is sold per seat. Your own plan decides your own features; you can give anyone any plan, in any product line. Plans marked Talk to sales are bought through sales.
              {s.showPrices ? ' Prices are the live 695 prices.' : ''}
            </span>
          </span>
        </span>
      }
    >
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
    </div>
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
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {[
            ['Active locations', locs],
            ['Subscription records', 1],
            ['Seats · used', `${sm.total} · ${sm.used}`],
            ['Plans in use', plansInUse(s).length],
            ...(s.showPrices ? [[`Estimated ${cycle === 'YEARLY' ? 'yearly' : 'monthly'} cost`, formatCents(bill.totalCents)]] : []),
          ].map(([k, v]) => (
            <Kpi key={String(k)} label={String(k)} value={v} />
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

const HISTORY_TONE = { Applied: 'ok', Scheduled: 'acc', Requested: 'warn', Cancelled: 'mute' } as const;

const History = ({ s }: TabProps) => {
  const rows = subscriptionHistory(s);
  type Row = (typeof rows)[number];
  const cols: Column<Row>[] = [
    { key: 'previous', label: 'Previous', minWidth: 130, className: 'text-gray-600', sortValue: (r) => r.previous, render: (r) => r.previous },
    { key: 'next', label: 'New', minWidth: 130, className: 'font-semibold', sortValue: (r) => r.next, render: (r) => r.next },
    { key: 'type', label: 'Type', width: 120, sortValue: (r) => r.type, render: (r) => r.type },
    { key: 'by', label: 'Requested by', minWidth: 140, sortValue: (r) => r.by, render: (r) => r.by },
    { key: 'requested', label: 'Requested', width: 120, className: 'whitespace-nowrap', sortValue: (r) => r.requested, render: (r) => fmtDay(r.requested) },
    { key: 'effective', label: 'Effective', width: 120, className: 'whitespace-nowrap', sortValue: (r) => r.effective, render: (r) => fmtDay(r.effective) },
    ...(s.showPrices
      ? [{ key: 'impact', label: 'Billing impact', align: 'right', width: 130, className: 'whitespace-nowrap', sortValue: (r) => r.impactCents, render: (r) => (r.impactCents === null ? '\u2014' : `+${formatCents(r.impactCents)}`) } satisfies Column<Row>]
      : []),
    { key: 'status', label: 'Status', width: 120, sortValue: (r) => r.status, render: (r) => <Chip tone={HISTORY_TONE[r.status]}>{r.status}</Chip> },
  ];
  return (
    <Card title="Subscription history" right={<span className="text-xs text-gray-500">Who asked, who confirmed, when it takes effect</span>}>
      {rows.length ? (
        <DataTable label="Subscription history" columns={cols} rows={rows} rowKey={(r) => r.id} noun={['change', 'changes']} />
      ) : (
        <p className="text-sm text-gray-600">No plan has been changed yet.</p>
      )}
    </Card>
  );
};

/* -------------------------------------------------------------------- tab */

const MyPlans = (p: TabProps) => {
  const allowed = plansSubTabsFor(p.s.me.role);
  const sub = p.sub && allowed.some((t) => t.id === p.sub) ? p.sub : 'overview';
  if (sub === 'includes') return <Includes {...p} />;
  if (sub === 'my-addons') return <MyAddons {...p} />;
  if (sub === 'change-plan') return <ChangePlan {...p} />;
  if (sub === 'status') return <Status {...p} />;
  if (sub === 'history') return <History {...p} />;
  return <Overview {...p} />;
};

export default MyPlans;

