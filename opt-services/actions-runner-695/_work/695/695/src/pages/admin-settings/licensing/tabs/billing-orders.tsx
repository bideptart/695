/* Licensing › Billing & Orders: dashboard, the next bill line by line, invoices
   and payments, wallet, licence records, orders, billing history and activity.
   A role without `showPrices` (a Location Admin) gets no money screens at all. */

import { Fragment, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { seatPrice, toCents, type ChargeKind, type PaySource } from '@/lib/licensing/rules';
import {
  billingSubTabIds,
  inventoryByPlan,
  nextBill,
  planName,
  scopeOf,
  scopedSeats,
  seatCounts,
} from '@/lib/licensing/scope';
import type { Invoice, Payment } from '@/lib/licensing/types';
import type { TabProps } from '../tab-props';
import { Inventory } from './license-assignment';
import { Card, Chip, Empty, Kpi, KpiRow, Note, Select, SubTabs, Tbl, fmtDay, inputCls, money, pickSub, td, tdr, th, thr, useRun } from '../parts-b/kit';

const ALL_SUBS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'invoices', label: 'Invoices and payments' },
  { id: 'wallet', label: 'Wallet' },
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
      {active === 'invoices' && <InvoicesPayments {...p} />}
      {active === 'wallet' && <WalletTab {...p} />}
      {active === 'licences' && <Licences {...p} />}
      {active === 'orders' && <Orders {...p} />}
      {active === 'history' && <History {...p} />}
      {active === 'activity' && <Activity {...p} />}
    </div>
  );
}

const sectionLabel = (t: string) => <div className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{t}</div>;

const PAY_LABEL: Record<PaySource, string> = { card: 'Card', credits: 'Credits', credits_then_card: 'Credits, then card' };
const METHOD_LABEL: Record<Payment['method'], string> = { card: 'Card', credits: 'Credits', credits_and_card: 'Credits and card' };

/* ------------------------------------------------------------- dashboard */

function Dashboard({ s, api, apply }: TabProps) {
  const sub = s.subscription;
  const owner = scopeOf(s).role === 'owner';
  const seats = scopedSeats(s);
  const c = seatCounts(seats);
  const inv = inventoryByPlan(s, seats);
  const bill = nextBill(s);
  const pending = s.seats.filter((x) => x.scheduled).length;
  const due = s.invoices.filter((i) => i.status === 'due' || i.status === 'failed').reduce((n, i) => n + i.totalCents, 0);
  const lastPay = [...s.payments].sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const { busy, run } = useRun((r) => apply(r));
  const seatCharges = bill?.lines.filter((l) => l.kind === 'plan').reduce((n, l) => n + l.amountCents, 0) ?? 0;
  const addonCharges = bill?.lines.filter((l) => l.kind === 'addon').reduce((n, l) => n + l.amountCents, 0) ?? 0;
  const status = s.org.state === 'trial' || sub?.trial ? 'Trial' : s.org.state === 'hold' ? 'On hold' : s.org.state === 'restricted' ? 'Restricted' : s.org.state === 'suspended' ? 'Suspended' : s.org.state === 'closed' ? 'Closed' : 'Active';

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
      <Tbl className="mt-2">
        <thead><tr><th className={th}>Plan</th>{s.showPrices && <th className={thr}>Price</th>}<th className={thr}>Purchased</th><th className={thr}>Assigned</th><th className={thr}>Available</th>{s.showPrices && <th className={thr}>Per period</th>}</tr></thead>
        <tbody>
          {inv.map((r) => (
            <tr key={r.plan.uuid}>
              <td className={`${td} font-semibold`}>{r.plan.plan_name}</td>
              {s.showPrices && <td className={tdr}>{money(r.periodCents)}</td>}
              <td className={tdr}>{r.purchased}</td><td className={tdr}>{r.assigned + r.pending}</td><td className={tdr}>{r.available}</td>
              {s.showPrices && <td className={tdr}>{r.periodCents === null ? '—' : money(r.periodCents * r.purchased)}</td>}
            </tr>
          ))}
        </tbody>
      </Tbl>
      {s.showPrices && (
        <>
          {sectionLabel('Billing')}
          <KpiRow>
            <Kpi label="Seat charges" value={money(seatCharges)} />
            <Kpi label="Add-ons" value={money(addonCharges)} />
            {bill?.taxCents ? <Kpi label="Taxes" value={money(bill.taxCents)} sub={`Rate ${(s.org.taxRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`} /> : null}
            <Kpi label="Amount due" value={money(due)} sub={due ? 'Pay from Invoices and payments' : 'Nothing owed'} />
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

/* ------------------------------------------------- invoices and payments */

const INV_TONE: Record<Invoice['status'], 'good' | 'warn' | 'bad' | 'mute'> = { paid: 'good', due: 'warn', failed: 'bad', void: 'mute' };
const PAY_TONE: Record<Payment['status'], 'good' | 'warn' | 'bad' | 'mute'> = { paid: 'good', pending: 'warn', failed: 'bad', refunded: 'mute' };

function InvoicesPayments({ s }: TabProps) {
  /* What an invoice or payment was for: the order it belongs to. */
  const orderFor = (invoiceId: string | null, orderId: string | null) => {
    const pay = s.payments.find((x) => (invoiceId && x.invoiceId === invoiceId) || (orderId && x.orderId === orderId));
    return s.orders.find((o) => o.id === (orderId ?? pay?.orderId))?.summary ?? '';
  };
  const invFor = (i: Invoice) => orderFor(i.id, null);
  const showTax = s.invoices.some((i) => i.taxCents > 0);
  return (
    <Card title="Invoices and payments" right={<span className="text-xs text-gray-500">Simulated</span>}>
      {sectionLabel('Invoices')}
      <Tbl>
        <thead><tr><th className={th}>Invoice</th><th className={th}>Date</th><th className={th}>For</th><th className={thr}>Subtotal</th><th className={thr}>Discount</th>{showTax && <th className={thr}>Tax</th>}<th className={thr}>Total</th><th className={th}>Status</th></tr></thead>
        <tbody>
          {s.invoices.length === 0 && <tr><td colSpan={showTax ? 8 : 7}><Empty title="No invoices yet" /></td></tr>}
          {s.invoices.map((i) => {
            const discount = i.lines.filter((l) => l.amountCents < 0).reduce((t, l) => t - l.amountCents, 0);
            return (
              <tr key={i.id}>
                <td className={td}>
                  <div className="font-semibold">{i.id}</div>
                  <div className="max-w-[280px] text-xs text-gray-500">{i.lines.map((l) => `${l.qty} \u00d7 ${l.label}`).join(' \u00b7 ')}</div>
                </td>
                <td className={`${td} whitespace-nowrap`}>{fmtDay(i.at)}</td>
                <td className={td}>{invFor(i)}</td>
                <td className={tdr}>{money(i.subtotalCents + discount)}</td>
                <td className={tdr}>{money(discount)}</td>
                {showTax && <td className={tdr}>{money(i.taxCents)}</td>}
                <td className={`${tdr} font-bold`}>{money(i.totalCents)}</td>
                <td className={td}><Chip tone={INV_TONE[i.status]}>{i.status[0].toUpperCase() + i.status.slice(1)}</Chip></td>
              </tr>
            );
          })}
        </tbody>
      </Tbl>
      {sectionLabel('Payments (simulated)')}
      <Tbl>
        <thead><tr><th className={th}>Payment</th><th className={th}>Date</th><th className={th}>For</th><th className={thr}>Amount</th><th className={th}>Result</th></tr></thead>
        <tbody>
          {s.payments.length === 0 && <tr><td colSpan={5}><Empty title="No payments yet" /></td></tr>}
          {s.payments.map((p) => (
            <tr key={p.id}>
              <td className={td}>
                <div className="font-semibold">{p.id}</div>
                {p.invoiceId ? <div className="text-xs text-gray-500">{p.invoiceId}</div> : null}
              </td>
              <td className={`${td} whitespace-nowrap`}>{fmtDay(p.at)}</td>
              <td className={td}>{orderFor(p.invoiceId, p.orderId) || p.note}<div className="text-xs text-gray-500">{METHOD_LABEL[p.method]}{p.cardLast4 ? ` \u00b7\u00b7\u00b7\u00b7${p.cardLast4}` : ''}</div></td>
              <td className={tdr}>{money(p.amountCents)}</td>
              <td className={td}><Chip tone={PAY_TONE[p.status]}>{p.status[0].toUpperCase() + p.status.slice(1)}</Chip></td>
            </tr>
          ))}
        </tbody>
      </Tbl>
    </Card>
  );
}

/* ---------------------------------------------------------------- wallet */

const KINDS: [ChargeKind, string][] = [['renewal', 'Renewals'], ['seat', 'Seats'], ['plan_change', 'Plan changes'], ['addon', 'Add-ons']];

function WalletTab({ s, api, apply, openDialog }: TabProps) {
  const owner = scopeOf(s).role === 'owner';
  const w = s.wallet;
  const [auto, setAuto] = useState({ on: w.autoTopUp.on, below: String(w.autoTopUp.belowCents / 100), add: String(w.autoTopUp.addCents / 100) });
  const [pay, setPay] = useState(s.settings.pay);
  const autoRun = useRun((r) => apply(r));
  const payRun = useRun((r) => apply(r));
  const belowC = toCents(Number(auto.below));
  const addC = toCents(Number(auto.add));
  const autoOk = !auto.on || (belowC > 0 && addC > 0);
  const card = s.cards.find((c) => c.primary) ?? s.cards[0];
  const seatCharges = s.walletEntries.filter((e) => e.kind === 'charge' && /seat/i.test(e.note));
  const seatSpend = -seatCharges.reduce((n, e) => n + e.amountCents, 0);
  return (
    <div className="grid gap-4">
      <Card title="Wallet" right={<Chip tone="good">Balance {money(w.balanceCents)}</Chip>}>
        <KpiRow>
          <Kpi label="Balance" value={money(w.balanceCents)} sub="prepaid credit" />
          <Kpi label="Paid for seats" value={money(seatSpend)} sub={`${seatCharges.length} charge${seatCharges.length === 1 ? '' : 's'}`} />
          <Kpi label="Auto top-up" value={w.autoTopUp.on ? 'On' : 'Off'} sub={w.autoTopUp.on ? `${money(w.autoTopUp.addCents)} when a charge is not covered` : 'Credits are not added automatically'} />
        </KpiRow>
        <p className="mt-1 text-sm text-gray-600">When you add or invite people and a seat has to be bought, the prorated seat price is taken from the wallet when the wallet is set to pay for seats. Renewals are paid the way set below.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {owner ? w.topUpSteps.map((st) => <Button key={st} variant="outline" onClick={() => openDialog({ type: 'top-up', amountCents: st })}>Top up {money(st).replace('.00', '')}</Button>) : null}
          <span className="ml-1 text-sm text-gray-600">Card on file: {card ? `${card.brand} \u00b7\u00b7\u00b7\u00b7${card.last4}` : 'none, add one in Subscription'}</span>
        </div>
        <div className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Wallet activity</div>
        <Tbl>
          <thead><tr><th className={th}>Date</th><th className={th}>Entry</th><th className={th}>Details</th><th className={th}>Reference</th><th className={thr}>Amount</th><th className={thr}>Balance</th></tr></thead>
          <tbody>
            {s.walletEntries.length === 0 && <tr><td colSpan={6}><Empty title="No credit movements yet" /></td></tr>}
            {s.walletEntries.map((e) => (
              <tr key={e.id}>
                <td className={`${td} whitespace-nowrap`}>{fmtDay(e.at)}</td>
                <td className={td}><Chip tone={e.kind === 'topup' ? 'good' : e.kind === 'refund' ? 'info' : 'mute'}>{e.kind === 'topup' ? 'Top-up' : e.kind === 'refund' ? 'Refund' : /seat/i.test(e.note) ? 'Seat purchase' : 'Charge'}</Chip></td>
                <td className={td}>{e.note}</td>
                <td className={`${td} font-mono text-xs`}>{e.id}</td>
                <td className={tdr}>{e.amountCents >= 0 ? '+' : ''}{money(e.amountCents)}</td>
                <td className={tdr}>{money(e.balanceAfterCents)}</td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      </Card>

      <Card title="Auto top-up" bodyClass="grid gap-3 p-4">
        <label className="flex items-center gap-3 text-sm"><Switch checked={auto.on} disabled={!owner} onCheckedChange={(v) => setAuto({ ...auto, on: v })} aria-label="Auto top-up" /> Top up automatically when credits run low</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">When credits fall below ($)<input className={inputCls} inputMode="decimal" disabled={!auto.on || !owner} value={auto.below} onChange={(e) => setAuto({ ...auto, below: e.target.value })} /></label>
          <label className="grid gap-1 text-sm">Add ($)<input className={inputCls} inputMode="decimal" disabled={!auto.on || !owner} value={auto.add} onChange={(e) => setAuto({ ...auto, add: e.target.value })} /></label>
        </div>
        {autoRun.error && <p role="alert" className="text-sm text-red-700">{autoRun.error}</p>}
        <div><Button variant="primary" disabled={!owner || !autoOk || autoRun.busy} onClick={() => autoRun.run(() => api.setAutoTopUp(auto.on, auto.on ? belowC : 0, auto.on ? addC : 0))}>Save auto top-up</Button></div>
      </Card>

      <Card title="Who pays each charge" bodyClass="grid gap-3 p-4">
        <p className="text-sm text-gray-600">Choose what pays each kind of charge. “Credits, then card” uses credits first and charges the card for the rest.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.map(([k, label]) => (
            <label key={k} className="grid gap-1 text-sm">{label}
              <Select id={`pay-${k}`} value={pay[k]} onChange={(v) => setPay({ ...pay, [k]: v as PaySource })} options={(Object.keys(PAY_LABEL) as PaySource[]).map((x): [string, string] => [x, PAY_LABEL[x]])} />
            </label>
          ))}
        </div>
        {payRun.error && <p role="alert" className="text-sm text-red-700">{payRun.error}</p>}
        <div><Button variant="primary" disabled={!owner || payRun.busy || JSON.stringify(pay) === JSON.stringify(s.settings.pay)} onClick={() => payRun.run(() => api.setPaySettings(pay))}>Save settings</Button></div>
      </Card>
    </div>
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
  return (
    <div className="grid gap-4">
      <Inventory {...p} />
      <Card title="Licence records" right={<span className="text-xs text-gray-500">{seats.length} active</span>}>
        <Tbl>
          <thead><tr><th className={th}>Licence</th><th className={th}>Plan</th>{s.showPrices && <th className={th}>Billing</th>}<th className={th}>Status</th><th className={th}>Holder</th><th className={th}>Since</th><th className={th}>Last event</th></tr></thead>
          <tbody>
            {seats.length === 0 && <tr><td colSpan={7}><Empty title="No licences yet" /></td></tr>}
            {seats.map((x, i) => {
              const who = s.people.find((q) => q.id === x.personId);
              const isOwnerSeat = x.personId === s.org.ownerPersonId;
              return (
                <tr key={x.id}>
                  <td className={`${td} whitespace-nowrap font-bold`}>LIC-{String(i + 1).padStart(4, '0')}</td>
                  <td className={td}>{planName(s, x.planUuid)}{x.scheduled && <div className="text-xs text-amber-700">To {planName(s, x.scheduled.toPlanUuid)} on {fmtDay(x.scheduled.effective)}</div>}</td>
                  {s.showPrices && <td className={td}>{isOwnerSeat ? 'Owner seat, in the subscription' : unit(x.planUuid)}</td>}
                  <td className={td}><Chip tone={x.status === 'assigned' ? 'good' : x.status === 'invited' ? 'warn' : x.status === 'unassigned' ? 'mute' : 'bad'}>{x.status === 'unassigned' ? 'Available' : x.status[0].toUpperCase() + x.status.slice(1)}</Chip></td>
                  <td className={td}>{who?.name ?? x.invitedEmail ?? '\u2014'}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDay(x.boughtAt)}</td>
                  <td className={td}>{x.history[0]?.event ?? '\u2014'}</td>
                </tr>
              );
            })}
          </tbody>
        </Tbl>
      </Card>
    </div>
  );
}

/* ----------------------------------------------------------------- orders */

const ROLE_NAME: Record<string, string> = { owner: 'Account Owner', location_admin: 'Location Admin', group_admin: 'Group Admin', agent: 'Agent' };
const ORDER_TONE = { completed: 'good', scheduled: 'info', requested: 'warn', cancelled: 'mute' } as const;
const KIND_LABEL = { subscription: 'Subscription', seats: 'Seats', plan_change: 'Plan change', addon: 'Add-on', topup: 'Top-up', renewal: 'Renewal' } as const;

function Orders({ s }: TabProps) {
  return (
    <Card title="Orders" right={<span className="text-xs text-gray-500">Simulated</span>}>
      <Tbl>
        <thead><tr><th className={th}>Order</th><th className={th}>Date</th><th className={th}>Type</th><th className={th}>What</th><th className={thr}>Monthly effect</th><th className={th}>Status</th></tr></thead>
        <tbody>
          {s.orders.length === 0 && <tr><td colSpan={6}><Empty title="No orders yet" /></td></tr>}
          {s.orders.map((o) => (
            <tr key={o.id}><td className={`${td} font-mono text-xs`}>{o.id}</td><td className={td}>{fmtDay(o.at)}</td><td className={td}>{KIND_LABEL[o.kind]}</td><td className={td}>{o.summary}</td><td className={tdr}>{o.monthlyEffectCents == null ? '—' : o.monthlyEffectCents < 0 ? `−${money(-o.monthlyEffectCents)}` : money(o.monthlyEffectCents)}</td><td className={td}><Chip tone={ORDER_TONE[o.status]}>{o.status[0].toUpperCase() + o.status.slice(1)}</Chip></td></tr>
          ))}
        </tbody>
      </Tbl>
    </Card>
  );
}

function History({ s }: TabProps) {
  /* One row per monthly bill: the invoices that belong to a renewal order. */
  const planNames = new Set(s.plans.map((x) => x.plan_name));
  const rows = s.invoices
    .filter((i) => {
      const pay = s.payments.find((x) => x.invoiceId === i.id);
      return s.orders.find((o) => o.id === pay?.orderId)?.kind === 'renewal';
    })
    .map((i) => {
      const planLines = i.lines.filter((l) => [...planNames].some((n) => l.label.startsWith(n)));
      const planCents = planLines.reduce((n, l) => n + l.amountCents, 0);
      return {
        id: i.id,
        at: i.at,
        plans: Array.from(new Set(planLines.map((l) => [...planNames].filter((n) => l.label.startsWith(n)).sort((x, y) => y.length - x.length)[0]))).join(' + '),
        seats: planLines.reduce((n, l) => n + l.qty, 0),
        planCents,
        addonCents: i.subtotalCents - planCents,
        totalCents: i.totalCents,
      };
    });
  return (
    <Card title="Billing history" right={<span className="text-xs text-gray-500">Monthly bills, simulated</span>}>
      <Tbl>
        <thead><tr><th className={th}>Month</th><th className={th}>Plan</th><th className={thr}>Seats</th><th className={thr}>Plan charge</th><th className={thr}>Add-ons</th><th className={thr}>Estimated total</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={6}><Empty title="Nothing billed yet" /></td></tr>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={`${td} whitespace-nowrap`}>{fmtDay(r.at).replace(/^\d+ /, '')}</td>
              <td className={td}>{r.plans}</td>
              <td className={tdr}>{r.seats}</td>
              <td className={tdr}>{money(r.planCents)}</td>
              <td className={tdr}>{money(r.addonCents)}</td>
              <td className={`${tdr} font-bold`}>{money(r.totalCents)}</td>
            </tr>
          ))}
        </tbody>
      </Tbl>
    </Card>
  );
}

function Activity({ s }: TabProps) {
  return (
    <Card title="Recent activity">
      <Tbl>
        <thead><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>Action</th><th className={th}>Detail</th><th className={th}>Result</th></tr></thead>
        <tbody>
          {s.activity.length === 0 && <tr><td colSpan={5}><Empty title="No activity yet" /></td></tr>}
          {s.activity.map((a) => {
            const who = s.people.find((q) => q.name === a.actor);
            return <tr key={a.id}><td className={td}>{fmtDay(a.at)}</td><td className={td}>{who ? <><div>{ROLE_NAME[who.role] ?? who.role}</div><div className="text-xs text-gray-500">{a.actor}</div></> : a.actor}</td><td className={td}>{a.action}</td><td className={td}>{a.detail}</td><td className={td}><Chip tone={a.result === 'done' ? 'good' : a.result === 'blocked' ? 'warn' : 'bad'}>{a.result[0].toUpperCase() + a.result.slice(1)}</Chip></td></tr>;
          })}
        </tbody>
      </Tbl>
    </Card>
  );
}
