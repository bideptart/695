/* Super Admin: Billing & Orders, Invoices, Reports, Audit Log. View only. */

import { downloadCsv } from '@/lib/csv-download';
import { formatCents } from '@/lib/licensing/rules';
import {
  RANGES, auditRows, filterAudit, inRange, invoiceRowsAll, mrrRows, orderRowsAll, paymentRowsAll, recommendations, renewalRows, revenueByAddon, revenueByPlan, rangeStart,
  seatUtilisationReport, subscriptionStatusReport, sumCents, todayOf, type Range,
} from '@/lib/licensing/super-admin';
import { Button } from '@/components/ui/button';

import { Card, Empty, FilterSelect, SubTabs, Tbl, fmtDay, fmtMoment, money, pickSub, td, tdr, th, thr } from '../parts-b/kit';
import { Bar, FilterBar, NoRows, Num, Pager, PageTitle, SearchBox, Strip, StatusChip, saLink, useFilter, usePaged, useSa } from './common';

const rangeOpts = RANGES.map((r) => [r.id, r.label] as [string, string]);
const orgOpt = (orgs: { org: { id: string; name: string } }[]) => (orgs.map((o) => [o.org.id, o.org.name]) as [string, string][]);
const sub2 = (a: string, b: string) => <><div className="font-medium">{a}</div><div className="text-xs text-gray-500">{b}</div></>;
const method = (m: string) => m.replace(/_/g, ' ');

const BO_TABS = [
  { id: 'payments', label: 'Payments' },
  { id: 'orders', label: 'Orders' },
];

export function BillingOrders({ sub, setSub }: { sub: string | null; setSub: (s: string) => void }) {
  const { orgs, today } = useSa();
  const tab = pickSub(sub, BO_TABS);
  const f = useFilter(['q', 'org', 'status', 'range']);
  const from = rangeStart(today, f.values.range as Range);
  const orders = orderRowsAll(orgs).filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && inRange(r.at, from));
  const payments = paymentRowsAll(orgs).filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && inRange(r.at, from));
  const summaryOf = (orgId: string, orderId: string | null, note: string) => orgs.find((o) => o.org.id === orgId)?.orders.find((x) => x.id === orderId)?.summary ?? note;
  const q = f.values.q.toLowerCase();
  const st = f.values.status;
  const pRows = payments.filter((r) => (st === 'all' || r.status === st) && (!q || `${r.id} ${r.orgName} ${summaryOf(r.orgId, r.orderId, r.note)}`.toLowerCase().includes(q)));
  const oRows = orders.filter((r) => (st === 'all' || r.status === st) && (!q || `${r.id} ${r.orgName} ${r.summary}`.toLowerCase().includes(q)));
  const list: unknown[] = tab === 'payments' ? pRows : oRows;
  const pg = usePaged(list, `${tab}|${JSON.stringify(f.values)}`);
  const count = (s: string) => payments.filter((x) => x.status === s).length;
  const none = (n: number, label: string) => (n === 0 ? 'none' : label);
  return (
    <div>
      <PageTitle title="Billing & Orders" sub="Payments and orders across organizations. View only: nothing can be bought, refunded or changed here; card numbers are never shown." />
      <Strip
        items={[
          { label: 'Payments', value: payments.length, sub: 'card and wallet' },
          { label: 'Paid', value: count('paid'), tone: 'good', sub: none(count('paid'), 'taken') },
          { label: 'Failed', value: <Num to={saLink('billing-orders', 'payments', { status: 'failed' })}>{count('failed')}</Num>, sub: none(count('failed'), 'need attention') },
          { label: 'Pending', value: count('pending'), sub: none(count('pending'), 'not yet settled') },
          { label: 'Orders', value: orders.length, sub: 'purchases and changes' },
        ]}
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
          <h3 className="text-base font-semibold text-gray-900">{tab === 'payments' ? 'Payments' : 'Orders'}</h3>
          <SubTabs tabs={BO_TABS} value={tab} onChange={setSub} />
        </div>
        <FilterBar active={f.active} clear={f.clear} shown={list.length} total={tab === 'payments' ? payments.length : orders.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} label={`Search ${tab}`} />
          <FilterSelect label="Organization" id="f-org" value={f.values.org} onChange={(v) => f.set('org', v)} options={[['all', 'All organizations'], ...orgOpt(orgs)]} />
          <FilterSelect label="Status" id="f-status" value={st} onChange={(v) => f.set('status', v)} options={tab === 'orders' ? [['all', 'All'], ['completed', 'Completed'], ['scheduled', 'Scheduled'], ['requested', 'Requested'], ['cancelled', 'Cancelled']] : [['all', 'All'], ['paid', 'Paid'], ['pending', 'Pending'], ['failed', 'Failed'], ['refunded', 'Refunded']]} />
          <FilterSelect label="Date range" id="f-range" value={f.values.range} onChange={(v) => f.set('range', v)} options={rangeOpts} />
        </FilterBar>
        {list.length === 0 ? <NoRows what={tab} /> : tab === 'payments' ? (
          <Tbl>
            <thead><tr><th className={th}>Date</th><th className={th}>Organization</th><th className={th}>For</th><th className={thr}>Amount</th><th className={th}>Status</th></tr></thead>
            <tbody>{(pg.rows as typeof pRows).map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={td}>{fmtDay(r.at)}</td>
                <td className={`${td} font-semibold`}>{r.orgName}</td>
                <td className={td}>{sub2(summaryOf(r.orgId, r.orderId, r.note), `${r.id} · ${method(r.method)}`)}</td>
                <td className={`${tdr} font-semibold`}>{money(r.amountCents)}</td>
                <td className={td}><StatusChip s={r.status} /></td>
              </tr>
            ))}</tbody>
          </Tbl>
        ) : (
          <Tbl>
            <thead><tr><th className={th}>Date</th><th className={th}>Organization</th><th className={th}>What</th><th className={thr}>Amount</th><th className={th}>Status</th><th className={th}>Paid by</th></tr></thead>
            <tbody>{(pg.rows as typeof oRows).map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={td}>{fmtDay(r.at)}</td>
                <td className={`${td} font-semibold`}>{r.orgName}</td>
                <td className={td}>{sub2(r.summary, r.id)}</td>
                <td className={`${tdr} font-semibold`}>{money(r.amountCents)}</td>
                <td className={td}><StatusChip s={r.status} /></td>
                <td className={td}>{r.payment ? method(r.payment.method) : '—'}</td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
        <Pager page={pg.page} pages={pg.pages} setPage={pg.setPage} />
      </Card>
    </div>
  );
}

export function Invoices() {
  const { orgs, today } = useSa();
  const f = useFilter(['q', 'org', 'status', 'range']);
  const from = rangeStart(today, f.values.range as Range);
  const base = invoiceRowsAll(orgs).filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && inRange(r.at, from));
  const rows = base.filter((r) => (f.values.status === 'all' || r.status === f.values.status) && (!f.values.q || `${r.id} ${r.orgName}`.toLowerCase().includes(f.values.q.toLowerCase())));
  const pg = usePaged(rows, JSON.stringify(f.values));
  const paid = base.filter((r) => r.status === 'paid').length;
  const open = base.filter((r) => r.status === 'due' || r.status === 'failed').length;
  const codeOf = (id: string) => orgs.find((o) => o.org.id === id)?.org.code ?? '';
  return (
    <div>
      <PageTitle title="Invoices" sub="Every invoice issued, newest first. Open one for its lines, tax and payment. View only." />
      <Strip
        items={[
          { label: 'Invoices', value: base.length, sub: `${new Set(base.map((r) => r.orgId)).size} organizations` },
          { label: 'Paid', value: paid, tone: 'good' },
          { label: 'Open', value: open, sub: open === 0 ? 'none' : 'due or failed' },
          { label: 'Latest', value: base[0] ? fmtDay(base[0].at) : '—', sub: 'most recent invoice' },
        ]}
      />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={base.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} label="Invoice or organization" />
          <FilterSelect label="Organization" id="f-org" value={f.values.org} onChange={(v) => f.set('org', v)} options={[['all', 'All organizations'], ...orgOpt(orgs)]} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All'], ['paid', 'Paid'], ['due', 'Due'], ['failed', 'Failed'], ['void', 'Void']]} />
          <FilterSelect label="Date range" id="f-range" value={f.values.range} onChange={(v) => f.set('range', v)} options={rangeOpts} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="invoices" /> : (
          <Tbl>
            <thead><tr><th className={th}>Invoice</th><th className={th}>Organization</th><th className={th}>Date</th><th className={thr}>Total</th><th className={th}>Status</th></tr></thead>
            <tbody>{pg.rows.map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={td}>{sub2(r.id, r.lines[0]?.label ?? r.period)}</td>
                <td className={td}><div>{r.orgName}</div><div className="text-xs text-gray-500">{codeOf(r.orgId)}</div></td>
                <td className={td}>{fmtDay(r.at)}</td>
                <td className={`${tdr} font-semibold`}>{formatCents(r.totalCents)}</td>
                <td className={td}><StatusChip s={r.status} /></td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
        <Pager page={pg.page} pages={pg.pages} setPage={pg.setPage} />
      </Card>
    </div>
  );
}

const REPORT_TABS = [
  { id: 'revenue', label: 'Monthly recurring revenue' },
  { id: 'by-plan', label: 'Revenue by Base Plan' },
  { id: 'by-addon', label: 'Revenue by add-on' },
  { id: 'subscription-status', label: 'Subscription status and growth' },
  { id: 'renewals', label: 'Renewals and cancellations' },
  { id: 'seat-utilization', label: 'Seat utilization' },
];

export function Reports({ sub, setSub }: { sub: string | null; setSub: (s: string) => void }) {
  const { orgs, today } = useSa();
  const tab = pickSub(sub === 'seats' ? 'seat-utilization' : sub, REPORT_TABS);
  const title = REPORT_TABS.find((t) => t.id === tab)!.label;
  const mrr = mrrRows(orgs);
  const byPlan = revenueByPlan(orgs);
  const byAddon = revenueByAddon(orgs);
  const status = subscriptionStatusReport(orgs);
  const renew = renewalRows(orgs);
  const util = seatUtilisationReport(orgs);
  const csv = () => {
    if (tab === 'revenue') downloadCsv('monthly-recurring-revenue.csv', ['Organization', 'Plan', 'Seats', 'Plan revenue', 'Add-ons', 'MRR', 'Billed all time'], mrr.map((r) => [r.orgName, r.planName, r.seats, formatCents(r.planCents), formatCents(r.addonCents), formatCents(r.mrrCents), formatCents(r.billedCents)]));
    else if (tab === 'by-plan') downloadCsv('revenue-by-base-plan.csv', ['Plan', 'Organizations', 'Seats', 'Revenue a month'], byPlan.map((r) => [r.plan, r.orgs, r.seats, formatCents(r.cents)]));
    else if (tab === 'by-addon') downloadCsv('revenue-by-add-on.csv', ['Add-on', 'Organizations', 'Quantity', 'Revenue a month'], byAddon.map((r) => [r.addon, r.orgs, r.qty, formatCents(r.cents)]));
    else if (tab === 'subscription-status') downloadCsv('subscription-status.csv', ['Status', 'Organizations', 'Seats'], status.map((r) => [r.status, r.orgs, r.seats]));
    else if (tab === 'renewals') downloadCsv('renewals-and-cancellations.csv', ['Organization', 'Renews', 'Cycle', 'Cancelling', 'Status'], renew.map((r) => [r.orgName, r.renewal, r.cycle, r.cancelling ? 'Yes' : 'No', r.status]));
    else downloadCsv('seat-utilization.csv', ['Organization', 'Seats', 'Assigned', 'Invited', 'Available', 'Utilization %'], util.map((r) => [r.orgName, r.purchased, r.assigned, r.pending, r.available, r.utilisation]));
  };
  const totalMrr = sumCents(mrr.map((r) => r.mrrCents));
  const recs = recommendations(orgs);
  const codeOf = (id: string) => orgs.find((o) => o.org.id === id)?.org.code ?? '';
  return (
    <div>
      <PageTitle title="Reports" sub="Read-only reports from the records. Download a copy as CSV." />
      <div className="overflow-x-auto"><SubTabs tabs={REPORT_TABS} value={tab} onChange={setSub} /></div>
      <Card title={title} right={<Button size="sm" variant="outline" onClick={csv}>Download CSV</Button>}>
        {tab === 'revenue' ? (
          mrr.length === 0 ? <Empty title="No subscriptions yet" /> : (
            <Tbl>
              <thead><tr><th className={th}>Organization</th><th className={thr}>Plan</th><th className={thr}>Seats</th><th className={thr}>Plan revenue</th><th className={thr}>Add-ons</th><th className={thr}>MRR</th><th className={thr}>Billed, all time</th></tr></thead>
              <tbody>{mrr.map((r) => (
                <tr key={r.orgId}>
                  <td className={td}><Num to={saLink('organizations', null, { org: r.orgId })}>{r.orgName}</Num><div className="text-xs text-gray-500">{r.code} &middot; sample</div></td>
                  <td className={tdr}>{r.planName}</td><td className={tdr}>{r.seats}</td><td className={tdr}>{formatCents(r.planCents)}</td><td className={tdr}>{formatCents(r.addonCents)}</td>
                  <td className={`${tdr} font-bold`}>{formatCents(r.mrrCents)}</td><td className={tdr}>{formatCents(r.billedCents)}</td>
                </tr>
              ))}</tbody>
            </Tbl>
          )
        ) : tab === 'by-plan' ? (
          <Tbl>
            <thead><tr><th className={th}>Plan</th><th className={thr}>Organizations</th><th className={thr}>Seats</th><th className={thr}>Revenue a month</th></tr></thead>
            <tbody>{byPlan.map((r) => <tr key={r.plan}><td className={`${td} font-medium`}>{r.plan}</td><td className={tdr}>{r.orgs}</td><td className={tdr}>{r.seats}</td><td className={`${tdr} font-bold`}>{formatCents(r.cents)}</td></tr>)}</tbody>
          </Tbl>
        ) : tab === 'by-addon' ? (
          byAddon.length === 0 ? <Empty title="No organization holds an add-on" /> : (
            <Tbl>
              <thead><tr><th className={th}>Add-on</th><th className={thr}>Organizations</th><th className={thr}>Quantity</th><th className={thr}>Revenue a month</th></tr></thead>
              <tbody>{byAddon.map((r) => <tr key={r.addon}><td className={`${td} font-medium`}>{r.addon}</td><td className={tdr}>{r.orgs}</td><td className={tdr}>{r.qty}</td><td className={`${tdr} font-bold`}>{formatCents(r.cents)}</td></tr>)}</tbody>
            </Tbl>
          )
        ) : tab === 'subscription-status' ? (
          <Tbl>
            <thead><tr><th className={th}>Status</th><th className={thr}>Organizations</th><th className={thr}>Seats</th></tr></thead>
            <tbody>{status.map((r) => (
              <tr key={r.status}><td className={td}><StatusChip s={r.status} /></td><td className={tdr}><Num to={saLink('organizations', null, { status: r.status })}>{r.orgs}</Num></td><td className={tdr}>{r.seats}</td></tr>
            ))}</tbody>
          </Tbl>
        ) : tab === 'renewals' ? (
          renew.length === 0 ? <Empty title="No subscriptions yet" /> : (
            <Tbl>
              <thead><tr><th className={th}>Organization</th><th className={th}>Renews</th><th className={th}>Cycle</th><th className={th}>Cancelling</th><th className={th}>Status</th></tr></thead>
              <tbody>{renew.map((r) => (
                <tr key={r.orgId}><td className={`${td} font-medium`}>{r.orgName}</td><td className={td}>{fmtDay(r.renewal)}</td><td className={td}>{r.cycle}</td><td className={td}>{r.cancelling ? 'Cancels at renewal' : 'No'}</td><td className={td}><StatusChip s={r.status} /></td></tr>
              ))}</tbody>
            </Tbl>
          )
        ) : (
          <Tbl>
            <thead><tr><th className={th}>Organization</th><th className={thr}>Seats</th><th className={thr}>Assigned</th><th className={thr}>Invited</th><th className={thr}>Available</th><th className={th} style={{ width: 200 }}>Utilization</th></tr></thead>
            <tbody>{util.map((r) => (
              <tr key={r.orgId}>
                <td className={`${td} font-medium`}>{r.orgName}<div className="text-xs font-normal text-gray-500">{codeOf(r.orgId)}</div></td>
                <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.orgId })}>{r.purchased}</Num></td>
                <td className={tdr}>{r.assigned}</td><td className={tdr}>{r.pending}</td><td className={tdr}>{r.available}</td>
                <td className={td}><Bar value={r.utilisation} max={100} /> <span className="text-xs text-gray-500">{r.utilisation}%</span></td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
        {tab === 'revenue' ? <p className="px-4 pb-4 text-xs text-gray-500">Total MRR {formatCents(totalMrr)} (as of {fmtDay(today)}) &middot; run rate {formatCents(totalMrr * 12)} a year &middot; billed in all time: {formatCents(sumCents(mrr.map((r) => r.billedCents)))}. MRR is before tax; billed amounts include tax.</p> : null}
      </Card>
      <div className="mt-4">
        <Card title="Recommendations" right={<span className="text-xs text-gray-500">information only, nothing is changed automatically</span>}>
          {recs.length === 0 ? <Empty title="Nothing to flag" /> : <ul className="space-y-2 p-4 text-sm text-gray-800">{recs.map((r, i) => <li key={i} className="rounded-lg bg-gray-50 px-3 py-2">{r}</li>)}</ul>}
        </Card>
      </div>
    </div>
  );
}

export function AuditLog() {
  const { orgs } = useSa();
  const all = auditRows(orgs);
  const f = useFilter(['q', 'org', 'result', 'range', 'event']);
  const range = f.values.range as Range;
  const from = rangeStart(todayOf(orgs), range);
  const rows = filterAudit(all, { q: f.values.q, org: f.values.org, result: f.values.result, from }).filter((r) => f.values.event === 'all' || r.action === f.values.event);
  const events = Array.from(new Set(all.map((r) => r.action))).sort();
  const pg = usePaged(rows, JSON.stringify(f.values));
  const codeOf = (id: string) => orgs.find((o) => o.org.id === id)?.org.code ?? '';
  return (
    <div>
      <PageTitle title="Audit Log" sub="Events recorded by each organization. Nothing is invented: an organization with no events shows none." />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} label="Search events" />
          <FilterSelect label="Organization" id="f-org" value={f.values.org} onChange={(v) => f.set('org', v)} options={[['all', 'All'], ...orgOpt(orgs)]} />
          <FilterSelect label="Outcome" id="f-result" value={f.values.result} onChange={(v) => f.set('result', v)} options={[['all', 'All'], ['done', 'Done'], ['blocked', 'Blocked'], ['failed', 'Failed']]} />
          <FilterSelect label="Event" id="f-event" value={f.values.event} onChange={(v) => f.set('event', v)} options={[['all', 'All'], ...events.map((e) => [e, e] as [string, string])]} />
          <FilterSelect label="Date range" id="f-range" value={f.values.range} onChange={(v) => f.set('range', v)} options={rangeOpts} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="events" /> : (
          <Tbl>
            <thead><tr><th className={th}>When</th><th className={th}>Event</th><th className={th}>Organization</th><th className={th}>Record and change</th><th className={th}>Actor</th><th className={th}>Outcome</th></tr></thead>
            <tbody>{pg.rows.map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={`${td} whitespace-nowrap`}>{fmtMoment(r.at)}</td>
                <td className={`${td} font-semibold`}>{r.action}</td>
                <td className={td}><Num to={saLink('organizations', null, { org: r.orgId })}>{r.orgName}</Num><div className="text-xs text-gray-500">{codeOf(r.orgId)} &middot; sample</div></td>
                <td className={td}>{r.detail}</td>
                <td className={td}>{r.actor}</td>
                <td className={td}><StatusChip s={r.result} /></td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
        <Pager page={pg.page} pages={pg.pages} setPage={pg.setPage} />
      </Card>
    </div>
  );
}
