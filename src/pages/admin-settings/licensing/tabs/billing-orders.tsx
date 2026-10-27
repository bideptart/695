/* Licensing › Billing & Orders: dashboard, the next bill line by line, invoices
   and payments, wallet, licence records, orders, billing history and activity.
   A role without `showPrices` (a Location Admin) gets no money screens at all. */

import { Fragment, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { toCents, type ChargeKind, type PaySource } from '@/lib/licensing/rules';
import {
  billingHistory,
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
import { Card, Chip, Empty, Kpi, KpiRow, Note, Select, SubTabs, Tbl, fmtDay, fmtMoment, inputCls, money, pickSub, td, tdr, th, thr, useRun } from '../parts-b/kit';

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
  const status = s.org.state === 'trial' || sub?.trial ? 'Trial' : s.org.state === 'hold' ? 'On hold' : s.org.state === 'suspended' ? 'Suspended' : 'Active';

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
        {s.showPrices && <Kpi label="Recurring price" value={bill ? money(bill.totalCents) : '—'} sub="seats + add-ons + tax" />}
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
            <Kpi label="Taxes" value={money(bill?.taxCents ?? 0)} sub={`Rate ${(s.org.taxRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`} />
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

function Estimate({ s }: TabProps) {
  const sub = s.subscription;
  const bill = nextBill(s);
  if (!sub || !bill) return <Card><Empty title="No estimate yet">There is no subscription to estimate.</Empty></Card>;
  const payer = s.settings.pay.renewal;
  return (
    <Card title="Estimate: next bill" right={<span className="text-xs text-gray-500">{sub.cycle === 'YEARLY' ? 'Annual' : 'Monthly'} · due {fmtDay(sub.renewal)}</span>}>
      <Tbl>
        <thead><tr><th className={th}>Item</th><th className={thr}>Qty</th><th className={thr}>Unit price</th><th className={thr}>Amount</th></tr></thead>
        <tbody>
          {bill.lines.length === 0 && <tr><td colSpan={4}><Empty title="Nothing to bill yet" /></td></tr>}
          {bill.lines.map((l) => (
            <tr key={`${l.kind}-${l.label}`}><td className={td}>{l.label}{l.kind === 'addon' && <span className="ml-2 text-xs text-gray-500">add-on</span>}</td><td className={tdr}>{l.qty}</td><td className={tdr}>{money(l.unitCents)}</td><td className={tdr}>{money(l.amountCents)}</td></tr>
          ))}
          <tr className="border-t-2"><td className={td} colSpan={3}>Subtotal</td><td className={tdr}>{money(bill.subtotalCents)}</td></tr>
          <tr><td className={td} colSpan={3}>Tax ({(s.org.taxRate * 100).toFixed(2).replace(/\.?0+$/, '') || '0'}%)</td><td className={tdr}>{money(bill.taxCents)}</td></tr>
          <tr className="font-semibold"><td className={td} colSpan={3}>Total</td><td className={tdr}>{money(bill.totalCents)}</td></tr>
        </tbody>
      </Tbl>
      <div className="grid gap-2 p-4">
        {bill.unpriced.length > 0 && <Note tone="warn">{bill.unpriced.length} seat(s) have a plan with no price here and are not in this estimate. Contact Sales.</Note>}
        <p className="text-xs text-gray-500">Paid by {PAY_LABEL[payer].toLowerCase()} on the renewal day. Plan changes scheduled for the renewal are already priced in; downgrades only ever start at the next billing.</p>
      </div>
    </Card>
  );
}

/* ------------------------------------------------- invoices and payments */

const INV_TONE: Record<Invoice['status'], 'good' | 'warn' | 'bad' | 'mute'> = { paid: 'good', due: 'warn', failed: 'bad', void: 'mute' };
const PAY_TONE: Record<Payment['status'], 'good' | 'warn' | 'bad' | 'mute'> = { paid: 'good', pending: 'warn', failed: 'bad', refunded: 'mute' };

function InvoicesPayments({ s }: TabProps) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="grid gap-4">
      <Card title="Invoices">
        <Tbl>
          <thead><tr><th className={th}>Invoice</th><th className={th}>Date</th><th className={th}>Period</th><th className={thr}>Total</th><th className={th}>Status</th><th className={th} /></tr></thead>
          <tbody>
            {s.invoices.length === 0 && <tr><td colSpan={6}><Empty title="No invoices yet" /></td></tr>}
            {s.invoices.map((i) => (
              <Fragment key={i.id}>
                <tr>
                  <td className={`${td} font-mono text-xs`}>{i.id}</td><td className={td}>{fmtDay(i.at)}</td><td className={td}>{i.period}</td><td className={tdr}>{money(i.totalCents)}</td>
                  <td className={td}><Chip tone={INV_TONE[i.status]}>{i.status[0].toUpperCase() + i.status.slice(1)}</Chip></td>
                  <td className={td}><Button size="sm" variant="secondary" onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? 'Hide' : 'Lines'}</Button></td>
                </tr>
                {open === i.id && (
                  <tr><td colSpan={6} className="bg-gray-50 px-6 py-3">
                    {i.lines.map((l) => <div key={l.label} className="flex justify-between text-sm"><span>{l.label} × {l.qty}</span><span className="tabular-nums">{money(l.amountCents)}</span></div>)}
                    <div className="mt-1 flex justify-between border-t pt-1 text-sm"><span>Tax</span><span className="tabular-nums">{money(i.taxCents)}</span></div>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </Tbl>
      </Card>
      <Card title="Payments">
        <Tbl>
          <thead><tr><th className={th}>Payment</th><th className={th}>Date</th><th className={th}>Method</th><th className={thr}>Amount</th><th className={th}>Status</th><th className={th}>Note</th></tr></thead>
          <tbody>
            {s.payments.length === 0 && <tr><td colSpan={6}><Empty title="No payments yet" /></td></tr>}
            {s.payments.map((p) => (
              <tr key={p.id}>
                <td className={`${td} font-mono text-xs`}>{p.id}</td><td className={td}>{fmtMoment(p.at)}</td>
                <td className={td}>{METHOD_LABEL[p.method]}{p.cardLast4 ? ` ····${p.cardLast4}` : ''}</td>
                <td className={tdr}>{money(p.amountCents)}</td><td className={td}><Chip tone={PAY_TONE[p.status]}>{p.status[0].toUpperCase() + p.status.slice(1)}</Chip></td><td className={td}>{p.note}</td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      </Card>
    </div>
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
  return (
    <div className="grid gap-4">
      <Card title="Credits" right={owner ? <Button variant="primary" onClick={() => openDialog({ type: 'top-up' })}>Top up</Button> : undefined}>
        <KpiRow>
          <Kpi label="Balance" value={money(w.balanceCents)} sub="available credits" />
          <Kpi label="Card on file" value={card ? `${card.brand} ····${card.last4}` : 'None'} sub={card ? `Expires ${card.expires}` : 'Add one in Subscription'} />
          <Kpi label="Top-up amounts" value={w.topUpSteps.map((x) => money(x).replace('.00', '')).join(' · ')} />
        </KpiRow>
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

      <Card title="Credit history">
        <Tbl>
          <thead><tr><th className={th}>Date</th><th className={th}>Type</th><th className={th}>Note</th><th className={thr}>Amount</th><th className={thr}>Balance</th></tr></thead>
          <tbody>
            {s.walletEntries.length === 0 && <tr><td colSpan={5}><Empty title="No credit movements yet" /></td></tr>}
            {s.walletEntries.map((e) => (
              <tr key={e.id}><td className={td}>{fmtMoment(e.at)}</td><td className={td}><Chip tone={e.kind === 'topup' ? 'good' : e.kind === 'refund' ? 'info' : 'mute'}>{e.kind === 'topup' ? 'Top-up' : e.kind === 'refund' ? 'Refund' : 'Charge'}</Chip></td><td className={td}>{e.note}</td><td className={tdr}>{money(e.amountCents)}</td><td className={tdr}>{money(e.balanceAfterCents)}</td></tr>
            ))}
          </tbody>
        </Tbl>
      </Card>
    </div>
  );
}

/* --------------------------------------------------------------- licences */

function Licences({ s }: TabProps) {
  const [open, setOpen] = useState<string | null>(null);
  const seats = scopedSeats(s);
  return (
    <Card title="Licence records">
      <Tbl>
        <thead><tr><th className={th}>Seat</th><th className={th}>Plan</th><th className={th}>Held by</th><th className={th}>Status</th><th className={th}>Bought</th><th className={th} /></tr></thead>
        <tbody>
          {seats.length === 0 && <tr><td colSpan={6}><Empty title="No licences yet" /></td></tr>}
          {seats.map((x) => {
            const who = s.people.find((p) => p.id === x.personId);
            return (
              <Fragment key={x.id}>
                <tr>
                  <td className={`${td} font-mono text-xs`}>{x.id}</td><td className={td}>{planName(s, x.planUuid)}{x.scheduled && <div className="text-xs text-amber-700">To {planName(s, x.scheduled.toPlanUuid)} on {fmtDay(x.scheduled.effective)}</div>}</td>
                  <td className={td}>{who?.name ?? x.invitedEmail ?? '—'}</td><td className={td}><Chip tone={x.status === 'assigned' ? 'good' : x.status === 'invited' ? 'warn' : x.status === 'unassigned' ? 'mute' : 'bad'}>{x.status[0].toUpperCase() + x.status.slice(1)}</Chip></td>
                  <td className={td}>{fmtDay(x.boughtAt)}</td>
                  <td className={td}><Button size="sm" variant="secondary" onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? 'Hide' : 'History'}</Button></td>
                </tr>
                {open === x.id && (
                  <tr><td colSpan={6} className="bg-gray-50 px-6 py-3">
                    {x.history.length === 0 ? <span className="text-sm text-gray-500">No history recorded.</span> : x.history.map((h, i) => <div key={i} className="flex gap-4 text-sm"><span className="w-40 shrink-0 text-gray-500">{fmtMoment(h.at)}</span><span>{h.event}</span></div>)}
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </Tbl>
    </Card>
  );
}

/* ----------------------------------------------------------------- orders */

const ORDER_TONE = { completed: 'good', scheduled: 'info', requested: 'warn', cancelled: 'mute' } as const;
const KIND_LABEL = { subscription: 'Subscription', seats: 'Seats', plan_change: 'Plan change', addon: 'Add-on', topup: 'Top-up', renewal: 'Renewal' } as const;

function Orders({ s }: TabProps) {
  return (
    <Card title="Orders">
      <Tbl>
        <thead><tr><th className={th}>Order</th><th className={th}>Date</th><th className={th}>Type</th><th className={th}>What</th><th className={thr}>Amount</th><th className={th}>Status</th></tr></thead>
        <tbody>
          {s.orders.length === 0 && <tr><td colSpan={6}><Empty title="No orders yet" /></td></tr>}
          {s.orders.map((o) => (
            <tr key={o.id}><td className={`${td} font-mono text-xs`}>{o.id}</td><td className={td}>{fmtMoment(o.at)}</td><td className={td}>{KIND_LABEL[o.kind]}</td><td className={td}>{o.summary}</td><td className={tdr}>{money(o.amountCents)}</td><td className={td}><Chip tone={ORDER_TONE[o.status]}>{o.status[0].toUpperCase() + o.status.slice(1)}</Chip></td></tr>
          ))}
        </tbody>
      </Tbl>
    </Card>
  );
}

function History({ s }: TabProps) {
  const items = billingHistory(s);
  return (
    <Card title="Billing history" right={<span className="text-xs text-gray-500">Orders, invoices, payments and credits, newest first</span>}>
      <Tbl>
        <thead><tr><th className={th}>Date</th><th className={th}>Type</th><th className={th}>Ref</th><th className={th}>What</th><th className={thr}>Amount</th></tr></thead>
        <tbody>
          {items.length === 0 && <tr><td colSpan={5}><Empty title="Nothing billed yet" /></td></tr>}
          {items.map((h) => <tr key={`${h.kind}-${h.id}`}><td className={td}>{fmtMoment(h.at)}</td><td className={td}><Chip>{h.kind}</Chip></td><td className={`${td} font-mono text-xs`}>{h.id}</td><td className={td}>{h.text}</td><td className={tdr}>{money(h.amountCents)}</td></tr>)}
        </tbody>
      </Tbl>
    </Card>
  );
}

function Activity({ s }: TabProps) {
  return (
    <Card title="Activity" right={<span className="text-xs text-gray-500">Who changed what</span>}>
      <Tbl>
        <thead><tr><th className={th}>When</th><th className={th}>By</th><th className={th}>Action</th><th className={th}>Detail</th><th className={th}>Result</th></tr></thead>
        <tbody>
          {s.activity.length === 0 && <tr><td colSpan={5}><Empty title="No activity yet" /></td></tr>}
          {s.activity.map((a) => <tr key={a.id}><td className={td}>{fmtMoment(a.at)}</td><td className={td}>{a.actor}</td><td className={td}>{a.action}</td><td className={td}>{a.detail}</td><td className={td}><Chip tone={a.result === 'done' ? 'good' : a.result === 'blocked' ? 'warn' : 'bad'}>{a.result[0].toUpperCase() + a.result.slice(1)}</Chip></td></tr>)}
        </tbody>
      </Tbl>
    </Card>
  );
}
