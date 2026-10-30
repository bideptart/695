/* Licensing › Billing & Orders: dashboard, the next bill line by line, invoices
   and payments, wallet, licence records, orders, billing history and activity.
   A role without `showPrices` (a Location Admin) gets no money screens at all. */

import { Fragment, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { seatPrice, type PaySource } from '@/lib/licensing/rules';
import {
  billingSubTabIds,
  inventoryByPlan,
  nextBill,
  planName,
  scopeOf,
  scopedSeats,
  seatCounts,
} from '@/lib/licensing/scope';
import type { TabProps } from '../tab-props';
import { Inventory } from './license-assignment';
import { Card, Chip, Empty, Kpi, KpiRow, Note, SubTabs, fmtDay, money, pickSub, useRun } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

const ALL_SUBS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'licences', label: 'Licences' },
  { id: 'orders', label: 'Orders' },
  { id: 'history', label: 'Billing history' },
  { id: 'activity', label: 'Activity' },
];

export const subTabs = ALL_SUBS;

export default function BillingOrdersTab(p: TabProps) {
  const ids = billingSubTabIds(p.s.showPrices);
  const tabs = ALL_SUBS.filter((t) => ids.includes(t.id));
  const active = pickSub(p.sub, tabs);
  return (
    <div>
      <SubTabs tabs={tabs} value={active} onChange={p.setSub} />
      {active === 'dashboard' && <Dashboard {...p} />}
      {active === 'estimate' && <Estimate {...p} />}
      {active === 'licences' && <Licences {...p} />}
      {active === 'orders' && <Orders {...p} />}
      {active === 'history' && <History {...p} />}
      {active === 'activity' && <Activity {...p} />}
    </div>
  );
}

const sectionLabel = (t: string) => <div className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{t}</div>;

const PAY_LABEL: Record<PaySource, string> = { card: 'Card', credits: 'Credits', credits_then_card: 'Credits, then card' };

/* ------------------------------------------------------------- dashboard */

function Dashboard({ s, api, apply }: TabProps) {
  const sub = s.subscription;
  const owner = scopeOf(s).role === 'owner';
  const seats = scopedSeats(s);
  const c = seatCounts(seats);
  const inv = inventoryByPlan(s, seats);
  const bill = nextBill(s);
  const pending = s.seats.filter((x) => x.scheduled).length;
  const due = s.invoices.filter((i) => i.source !== 'billings' && (i.status === 'due' || i.status === 'failed')).reduce((n, i) => n + i.totalCents, 0);
  const lastPay = [...s.payments].sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const { busy, run } = useRun((r) => apply(r));
  const seatCharges = bill?.lines.filter((l) => l.kind === 'plan').reduce((n, l) => n + l.amountCents, 0) ?? 0;
  const addonCharges = bill?.lines.filter((l) => l.kind === 'addon').reduce((n, l) => n + l.amountCents, 0) ?? 0;
  const status = s.org.state === 'trial' || sub?.trial ? 'Trial' : s.org.state === 'hold' ? 'On hold' : s.org.state === 'restricted' ? 'Restricted' : s.org.state === 'suspended' ? 'Suspended' : s.org.state === 'closed' ? 'Closed' : 'Active';

  type InvRow = (typeof inv)[number];
  const planCols: Column<InvRow>[] = [
    { key: 'plan', label: 'Plan', minWidth: 180, className: 'font-semibold', sortValue: (r) => r.plan.plan_name, render: (r) => r.plan.plan_name },
    ...(s.showPrices ? [{ key: 'price', label: 'Price', align: 'right', width: 130, sortValue: (r) => r.periodCents, render: (r) => money(r.periodCents) } satisfies Column<InvRow>] : []),
    { key: 'purchased', label: 'Purchased', align: 'right', width: 120, sortValue: (r) => r.purchased, render: (r) => r.purchased },
    { key: 'assigned', label: 'Assigned', align: 'right', width: 120, sortValue: (r) => r.assigned + r.pending, render: (r) => r.assigned + r.pending },
    { key: 'available', label: 'Available', align: 'right', width: 120, sortValue: (r) => r.available, render: (r) => r.available },
    ...(s.showPrices
      ? [{ key: 'period', label: 'Per period', align: 'right', width: 140, sortValue: (r) => (r.periodCents === null ? null : r.periodCents * r.purchased), render: (r) => (r.periodCents === null ? '—' : money(r.periodCents * r.purchased)) } satisfies Column<InvRow>]
      : []),
  ];

  if (!sub) return <Card><Empty title="No subscription yet">Subscribe from My Plans to see billing here.</Empty></Card>;
  return (
    <Card
      title="Billing dashboard"
      right={owner ? (
        <>
          <Button variant="secondary" disabled={busy} onClick={() => run(() => api.cancelSubscription(!sub.cancelAtRenewal))}>{sub.cancelAtRenewal ? 'Keep subscription' : 'Cancel subscription'}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => run(() => api.simulateRenewal())}>Simulate renewal</Button>
        </>
      ) : undefined}
    >
      {sub.cancelAtRenewal && <div className="px-4 pt-3"><Note tone="warn">The subscription is set to end on {fmtDay(sub.renewal)}. Nothing is billed after that.</Note></div>}
      {sectionLabel('Subscription')}
      <KpiRow>
        <Kpi label="Current plan" value={planName(s, sub.mainPlanUuid)} sub="Per seat" />
        <Kpi label="Status" value={status} sub={sub.id} />
        <Kpi label="Billing frequency" value={sub.cycle === 'YEARLY' ? 'Annual' : 'Monthly'} />
        {s.showPrices && <Kpi label="Recurring price" value={bill ? money(bill.totalCents) : '—'} sub={bill && bill.taxCents ? 'seats + add-ons + tax' : 'seats + add-ons'} />}
        <Kpi label="Renewal date" value={fmtDay(sub.renewal)} sub="one day for every seat" />
        <Kpi label="Pending plan change" value={pending ? `${pending} seat${pending === 1 ? '' : 's'}` : 'None'} />
      </KpiRow>
      {sectionLabel('Seats and licences')}
      <KpiRow>
        <Kpi label="Seats in plan" value={c.purchased} sub={`${c.assigned + c.pending} of ${c.purchased} used`} />
        <Kpi label="Assigned" value={c.assigned} sub="holding a licence" />
        <Kpi label="Pending invitations" value={c.pending} sub="seat reserved" />
        <Kpi label="Available" value={c.available} sub="ready to invite" />
      </KpiRow>
      <DataTable label="Seats by plan" className="mt-2" columns={planCols} rows={inv} rowKey={(r) => r.plan.uuid} noun={['plan', 'plans']} empty={<div className="font-semibold text-gray-800">No licences yet</div>} />
      {s.showPrices && (
        <>
          {sectionLabel('Billing')}
          <KpiRow>
            <Kpi label="Seat charges" value={money(seatCharges)} />
            <Kpi label="Add-ons" value={money(addonCharges)} />
            {bill?.taxCents ? <Kpi label="Taxes" value={money(bill.taxCents)} sub={`Rate ${(s.org.taxRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`} /> : null}
            <Kpi label="Amount due" value={money(due)} sub={due ? 'Pay from Invoices' : 'Nothing owed'} />
            <Kpi label="Payment status" value={lastPay ? lastPay.status[0].toUpperCase() + lastPay.status.slice(1) : 'No payment yet'} sub={lastPay?.id} />
            <Kpi label="Credits" value={money(s.wallet.balanceCents)} sub="wallet balance" />
          </KpiRow>
        </>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------- estimate */

function Estimate({ s, go, openDialog }: TabProps) {
  const sub = s.subscription;
  const bill = nextBill(s);
  if (!sub || !bill) return <Card><Empty title="No estimate yet">There is no subscription to estimate.</Empty></Card>;
  const payer = s.settings.pay.renewal;
  const owner = scopeOf(s).role === 'owner';
  const period = sub.cycle === 'YEARLY' ? 'year' : 'month';
  const rate = `${(s.org.taxRate * 100).toFixed(2).replace(/\.?0+$/, '') || '0'}%`;
  const Row = ({ a, b, bold }: { a: ReactNode; b: ReactNode; bold?: boolean }) => (
    <div className={`flex items-baseline justify-between gap-4 border-t border-gray-100 px-3.5 py-2.5 text-sm first:border-t-0 ${bold ? 'font-bold text-gray-900' : 'text-gray-700'}`}>
      <span>{a}</span>
      <span className="font-mono text-[13px] font-semibold text-gray-900 tabular-nums">{b}</span>
    </div>
  );
  /* The owner's own seat is one of the seats of the main plan. */
  let ownSeatDone = false;
  return (
    <Card
      title="Billing estimate"
      right={owner ? (
        <>
          <Button variant="outline" onClick={() => go('my-plans', 'change-plan')}>Change plan</Button>
          <Button variant="primary" onClick={() => openDialog({ type: 'buy-seats' })}>Buy seats</Button>
        </>
      ) : undefined}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="rounded-xl border border-gray-200 bg-slate-50/60">
          {bill.lines.length === 0 && <Empty title="Nothing to bill yet" />}
          {bill.lines.map((l) => {
            if (l.kind === 'addon') return <Row key={`a-${l.label}`} a={`Add-on: ${l.label} \u00b7 ${l.qty} \u00d7 ${money(l.unitCents)}`} b={money(l.amountCents)} />;
            const isMain = !ownSeatDone && planName(s, sub.mainPlanUuid) === l.label;
            if (isMain) ownSeatDone = true;
            return (
              <Fragment key={`p-${l.label}`}>
                {isMain ? <Row a={`Your seat (${l.label})`} b={money(l.unitCents)} /> : null}
                {(isMain ? l.qty - 1 : l.qty) > 0 ? <Row a={`Extra seats: ${l.label} \u00b7 ${isMain ? l.qty - 1 : l.qty} \u00d7 ${money(l.unitCents)} (list)`} b={money(isMain ? l.amountCents - l.unitCents : l.amountCents)} /> : null}
              </Fragment>
            );
          })}
          <Row a={`Subtotal, ${sub.cycle === 'YEARLY' ? 'yearly' : 'monthly'}`} b={money(bill.subtotalCents)} />
          {bill.taxCents ? <Row a={`Tax at ${rate}`} b={money(bill.taxCents)} /> : null}
          <Row bold a={`Estimated total per ${period}`} b={money(bill.totalCents)} />
        </div>
        <aside className="rounded-xl bg-gray-50 p-4 text-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Billing period</div>
          <div className="font-bold">{sub.cycle === 'YEARLY' ? 'Annual' : 'Monthly'}</div>
          <div className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Next renewal</div>
          <div className="font-bold">{fmtDay(sub.renewal)}</div>
        </aside>
      </div>
      <div className="mt-4 grid gap-2">
        {bill.unpriced.length > 0 && <Note tone="warn">{bill.unpriced.length} seat(s) have a plan with no price here and are not in this estimate. Contact Sales.</Note>}
        <Note>This is an estimate. Paid by {PAY_LABEL[payer].toLowerCase()} on the renewal day. Plan changes scheduled for the renewal are already priced in; downgrades only ever start at the next billing.</Note>
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- licences */

function Licences(p: TabProps) {
  const { s } = p;
  const seats = scopedSeats(s);
  const cycle = s.subscription?.cycle ?? 'MONTHLY';
  const unit = (planUuid: string) => {
    const pl = s.plans.find((x) => x.uuid === planUuid);
    const sp = pl ? seatPrice(pl, cycle) : null;
    return sp ? `${money(sp.perMonthCents)}/user/${cycle === 'YEARLY' ? 'yr' : 'mo'}` : '\u2014';
  };
  const recs = seats.map((x, i) => ({ x, lic: `LIC-${String(i + 1).padStart(4, '0')}`, holder: s.people.find((q) => q.id === x.personId)?.name ?? x.invitedEmail ?? '\u2014' }));
  type Rec = (typeof recs)[number];
  const statusText = (x: Rec['x']) => (x.status === 'unassigned' ? 'Available' : x.status[0].toUpperCase() + x.status.slice(1));
  const licCols: Column<Rec>[] = [
    { key: 'lic', label: 'Licence', width: 110, className: 'whitespace-nowrap font-bold', sortValue: (r) => r.lic, render: (r) => r.lic },
    { key: 'plan', label: 'Plan', minWidth: 150, sortValue: (r) => planName(s, r.x.planUuid), render: ({ x }) => <>{planName(s, x.planUuid)}{x.scheduled && <div className="text-xs text-amber-700">To {planName(s, x.scheduled.toPlanUuid)} on {fmtDay(x.scheduled.effective)}</div>}</> },
    ...(s.showPrices ? [{ key: 'billing', label: 'Billing', minWidth: 150, render: ({ x }) => (x.personId === s.org.ownerPersonId ? 'Owner seat, in the subscription' : unit(x.planUuid)) } satisfies Column<Rec>] : []),
    { key: 'status', label: 'Status', width: 120, sortValue: (r) => statusText(r.x), render: ({ x }) => <Chip tone={x.status === 'assigned' ? 'good' : x.status === 'invited' ? 'warn' : x.status === 'unassigned' ? 'mute' : 'bad'}>{statusText(x)}</Chip> },
    { key: 'holder', label: 'Holder', minWidth: 150, sortValue: (r) => (r.holder === '\u2014' ? null : r.holder), render: (r) => r.holder },
    { key: 'since', label: 'Since', width: 120, className: 'whitespace-nowrap', sortValue: (r) => r.x.boughtAt, render: (r) => fmtDay(r.x.boughtAt) },
    { key: 'event', label: 'Last event', minWidth: 140, render: (r) => r.x.history[0]?.event ?? '\u2014' },
  ];
  return (
    <div className="grid gap-4">
      <Inventory {...p} />
      <Card title="Licence records" right={<span className="text-xs text-gray-500">{seats.length} active</span>}>
        <DataTable label="Licence records" columns={licCols} rows={recs} rowKey={(r) => r.x.id} noun={['licence', 'licences']} search={{ placeholder: 'Search licences', text: (r) => `${r.lic} ${planName(s, r.x.planUuid)} ${r.holder} ${r.x.status}` }} empty={<div className="font-semibold text-gray-800">No licences yet</div>} />
      </Card>
    </div>
  );
}

/* ----------------------------------------------------------------- orders */

const ROLE_NAME: Record<string, string> = { owner: 'Account Owner', location_admin: 'Location Admin', group_admin: 'Group Admin', agent: 'Agent' };
const ORDER_TONE = { completed: 'good', scheduled: 'info', requested: 'warn', cancelled: 'mute' } as const;
const KIND_LABEL = { subscription: 'Subscription', seats: 'Seats', plan_change: 'Plan change', addon: 'Add-on', topup: 'Top-up', renewal: 'Renewal' } as const;

type Order = TabProps['s']['orders'][number];
const signedMoney = (c: number | null | undefined) => (c == null ? '—' : c < 0 ? `−${money(-c)}` : money(c));
const ORDER_COLS: Column<Order>[] = [
  { key: 'id', label: 'Order', width: 130, className: 'font-mono text-xs', sortValue: (o) => o.id, render: (o) => o.id },
  { key: 'date', label: 'Date', width: 120, className: 'whitespace-nowrap', sortValue: (o) => o.at, render: (o) => fmtDay(o.at) },
  { key: 'type', label: 'Type', width: 120, sortValue: (o) => o.typeLabel ?? KIND_LABEL[o.kind], render: (o) => o.typeLabel ?? KIND_LABEL[o.kind] },
  { key: 'what', label: 'What', minWidth: 220, sortValue: (o) => o.summary, render: (o) => o.summary },
  { key: 'effect', label: 'Monthly effect', align: 'right', width: 140, sortValue: (o) => o.monthlyEffectCents, render: (o) => signedMoney(o.monthlyEffectCents) },
  { key: 'status', label: 'Status', width: 120, sortValue: (o) => o.status, render: (o) => <Chip tone={ORDER_TONE[o.status]}>{o.status[0].toUpperCase() + o.status.slice(1)}</Chip> },
];

function Orders({ s }: TabProps) {
  return (
    <Card title="Orders" right={<span className="text-xs text-gray-500">Simulated</span>}>
      <DataTable label="Orders" columns={ORDER_COLS} rows={s.orders} rowKey={(o) => o.id} noun={['order', 'orders']} search={{ placeholder: 'Search orders', text: (o) => `${o.id} ${KIND_LABEL[o.kind]} ${o.summary} ${o.status}` }} empty={<div className="font-semibold text-gray-800">No orders yet</div>} />
    </Card>
  );
}

function History({ s }: TabProps) {
  /* Every bill, newest first: the ones made here and the company's earlier ones. */
  const rows = [...s.invoices]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((i) => ({
      id: i.id,
      at: i.at,
      what: i.typeLabel || i.lines[0]?.label || 'Bill',
      totalCents: i.totalCents,
      status: i.status,
      paidAt: i.paidAt ?? null,
    }));
  return (
    <Card title="Billing history">
      <DataTable
        label="Billing history"
        rows={rows}
        rowKey={(r) => r.id}
        noun={['bill', 'bills']}
        search={{ placeholder: 'Search bills', text: (r) => `${r.id} ${r.what} ${r.status}` }}
        empty={<div className="font-semibold text-gray-800">Nothing billed yet</div>}
        columns={[
          { key: 'date', label: 'Date', width: 130, className: 'whitespace-nowrap', sortValue: (r) => r.at, render: (r) => fmtDay(r.at) },
          { key: 'what', label: 'For', minWidth: 220, sortValue: (r) => r.what, render: (r) => r.what },
          { key: 'total', label: 'Total', align: 'right', width: 130, className: 'font-bold', sortValue: (r) => r.totalCents, render: (r) => money(r.totalCents) },
          { key: 'status', label: 'Status', width: 120, sortValue: (r) => r.status, render: (r) => <span className="capitalize">{r.status}</span> },
          { key: 'paid', label: 'Paid on', width: 130, className: 'whitespace-nowrap', sortValue: (r) => r.paidAt ?? '', render: (r) => (r.paidAt ? fmtDay(r.paidAt) : 'Not paid') },
        ]}
      />
    </Card>
  );
}

function Activity({ s }: TabProps) {
  type Act = (typeof s.activity)[number];
  const cols: Column<Act>[] = [
    { key: 'when', label: 'When', width: 120, className: 'whitespace-nowrap', sortValue: (a) => a.at, render: (a) => fmtDay(a.at) },
    {
      key: 'who', label: 'Who', width: 170, sortValue: (a) => a.actor,
      render: (a) => { const who = s.people.find((q) => q.name === a.actor); return who ? <><div>{ROLE_NAME[who.role] ?? who.role}</div><div className="text-xs text-gray-500">{a.actor}</div></> : a.actor; },
    },
    { key: 'action', label: 'Action', minWidth: 160, sortValue: (a) => a.action, render: (a) => a.action },
    { key: 'detail', label: 'Detail', minWidth: 220, render: (a) => a.detail },
    { key: 'result', label: 'Result', width: 110, sortValue: (a) => a.result, render: (a) => <Chip tone={a.result === 'done' ? 'good' : a.result === 'blocked' ? 'warn' : 'bad'}>{a.result[0].toUpperCase() + a.result.slice(1)}</Chip> },
  ];
  return (
    <Card title="Recent activity">
      <DataTable label="Recent activity" columns={cols} rows={s.activity} rowKey={(a) => a.id} noun={['entry', 'entries']} search={{ placeholder: 'Search activity', text: (a) => `${a.actor} ${a.action} ${a.detail} ${a.result}` }} empty={<div className="font-semibold text-gray-800">No activity yet</div>} />
    </Card>
  );
}
