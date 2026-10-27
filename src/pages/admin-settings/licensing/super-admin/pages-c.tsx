/* Super Admin: Billing & Orders, Invoices, Reports, Audit Log. */

import { downloadCsv } from '@/lib/csv-download';
import { formatCents } from '@/lib/licensing/rules';
import {
  RANGES, auditRows, filterAudit, invoiceRowsAll, orderRowsAll, paymentRowsAll, rangeStart, seatUtilisationReport, subscriptionStatusReport, sumCents, todayOf, type Range,
} from '@/lib/licensing/super-admin';
import { Button } from '@/components/ui/button';

import { Card, Empty, FilterSelect, Kpi, KpiRow, SubTabs, Tbl, fmtDay, fmtMoment, money, pickSub, td, tdr, th, thr } from '../parts-b/kit';
import { Bar, FilterBar, NoRows, Num, OrgSelect, PageTitle, SearchBox, StatusChip, saLink, useFilter, useSa } from './common';

const BO_TABS = [
  { id: 'orders', label: 'Orders' },
  { id: 'payments', label: 'Payments' },
];

export function BillingOrders({ sub, setSub }: { sub: string | null; setSub: (s: string) => void }) {
  const { orgs } = useSa();
  const tab = pickSub(sub, BO_TABS);
  const orders = orderRowsAll(orgs);
  const payments = paymentRowsAll(orgs);
  const f = useFilter(['org', 'status']);
  const o = orders.filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && (f.values.status === 'all' || r.status === f.values.status));
  const p = payments.filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && (f.values.status === 'all' || r.status === f.values.status));
  return (
    <div>
      <PageTitle title="Billing & Orders" sub="An order is what was bought. A payment is the money that paid for it." />
      <SubTabs tabs={BO_TABS} value={tab} onChange={setSub} />
      <Card>
        <KpiRow>
          <Kpi label="Orders" value={<Num to={saLink('billing-orders', 'orders')}>{orders.length}</Num>} sub={`${money(sumCents(orders.map((x) => x.amountCents)))} ordered`} />
          <Kpi label="Payments taken" value={money(sumCents(payments.filter((x) => x.status === 'paid').map((x) => x.amountCents)))} sub={`${payments.filter((x) => x.status === 'paid').length} paid`} />
          <Kpi label="Failed payments" value={<Num to={saLink('billing-orders', 'payments', { status: 'failed' })}>{payments.filter((x) => x.status === 'failed').length}</Num>} sub="need attention" />
        </KpiRow>
        <FilterBar active={f.active} clear={f.clear} shown={tab === 'orders' ? o.length : p.length} total={tab === 'orders' ? orders.length : payments.length}>
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={tab === 'orders' ? [['all', 'All'], ['completed', 'Completed'], ['scheduled', 'Scheduled'], ['requested', 'Requested'], ['cancelled', 'Cancelled']] : [['all', 'All'], ['paid', 'Paid'], ['pending', 'Pending'], ['failed', 'Failed'], ['refunded', 'Refunded']]} />
        </FilterBar>
        {tab === 'orders' ? (
          o.length === 0 ? <NoRows what="orders" /> : (
            <Tbl>
              <thead><tr><th className={th}>Order</th><th className={th}>Date</th><th className={th}>Organization</th><th className={th}>What</th><th className={thr}>Amount</th><th className={th}>Status</th><th className={th}>Paid by</th></tr></thead>
              <tbody>{o.map((r) => (
                <tr key={`${r.orgId}:${r.id}`}>
                  <td className={td}>{r.id}</td><td className={td}>{fmtDay(r.at)}</td><td className={td}>{r.orgName}</td><td className={td}>{r.summary}</td>
                  <td className={tdr}>{money(r.amountCents)}</td><td className={td}><StatusChip s={r.status} /></td><td className={td}>{r.payment ? r.payment.method.replace(/_/g, ' ') : '—'}</td>
                </tr>
              ))}</tbody>
            </Tbl>
          )
        ) : p.length === 0 ? <NoRows what="payments" /> : (
          <Tbl>
            <thead><tr><th className={th}>Payment</th><th className={th}>Date</th><th className={th}>Organization</th><th className={th}>Method</th><th className={thr}>Amount</th><th className={th}>Status</th><th className={th}>Note</th></tr></thead>
            <tbody>{p.map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={td}>{r.id}</td><td className={td}>{fmtDay(r.at)}</td><td className={td}>{r.orgName}</td>
                <td className={td}>{r.method.replace(/_/g, ' ')}{r.cardLast4 ? ` ····${r.cardLast4}` : ''}</td>
                <td className={tdr}>{money(r.amountCents)}</td><td className={td}><StatusChip s={r.status} /></td><td className={td}>{r.note}</td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}

export function Invoices() {
  const { orgs } = useSa();
  const all = invoiceRowsAll(orgs);
  const f = useFilter(['q', 'org', 'status']);
  const rows = all.filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && (f.values.status === 'all' || r.status === f.values.status) && (!f.values.q || `${r.id} ${r.orgName}`.toLowerCase().includes(f.values.q.toLowerCase())));
  return (
    <div>
      <PageTitle title="Invoices" sub="Every invoice issued. View only." />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} label="Invoice or organization" />
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All'], ['paid', 'Paid'], ['due', 'Due'], ['failed', 'Failed'], ['void', 'Void']]} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="invoices" /> : (
          <Tbl>
            <thead><tr><th className={th}>Invoice</th><th className={th}>Date</th><th className={th}>Organization</th><th className={th}>Period</th><th className={thr}>Subtotal</th><th className={thr}>Tax</th><th className={thr}>Total</th><th className={th}>Status</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={td}>{r.id}</td><td className={td}>{fmtDay(r.at)}</td><td className={td}>{r.orgName}</td><td className={td}>{r.period}</td>
                <td className={tdr}>{formatCents(r.subtotalCents)}</td><td className={tdr}>{formatCents(r.taxCents)}</td><td className={`${tdr} font-semibold`}>{formatCents(r.totalCents)}</td><td className={td}><StatusChip s={r.status} /></td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}

const REPORT_TABS = [
  { id: 'seat-utilization', label: 'Seat utilization' },
  { id: 'subscription-status', label: 'Subscription status' },
];

export function Reports({ sub, setSub }: { sub: string | null; setSub: (s: string) => void }) {
  const { orgs } = useSa();
  const tab = pickSub(sub, REPORT_TABS);
  const util = seatUtilisationReport(orgs);
  const status = subscriptionStatusReport(orgs);
  return (
    <div>
      <PageTitle title="Reports" sub="Two reports across every organization. Download a copy as CSV." />
      <SubTabs tabs={REPORT_TABS} value={tab} onChange={setSub} />
      <Card
        title={tab === 'seat-utilization' ? 'Seat utilization' : 'Subscription status'}
        right={
          <Button size="sm" variant="outline" onClick={() => (tab === 'seat-utilization'
            ? downloadCsv('seat-utilization.csv', ['Organization', 'Seats', 'Assigned', 'Invited', 'Available', 'Utilization %'], util.map((r) => [r.orgName, r.purchased, r.assigned, r.pending, r.available, r.utilisation]))
            : downloadCsv('subscription-status.csv', ['Status', 'Organizations', 'Seats'], status.map((r) => [r.status, r.orgs, r.seats])))}>
            Download CSV
          </Button>
        }
      >
        {tab === 'seat-utilization' ? (
          util.length === 0 ? <Empty title="No organizations" /> : (
            <Tbl>
              <thead><tr><th className={th}>Organization</th><th className={thr}>Seats</th><th className={thr}>Assigned</th><th className={thr}>Invited</th><th className={thr}>Available</th><th className={th} style={{ width: 200 }}>Utilization</th></tr></thead>
              <tbody>{util.map((r) => (
                <tr key={r.orgId}>
                  <td className={`${td} font-medium`}>{r.orgName}</td>
                  <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.orgId })}>{r.purchased}</Num></td>
                  <td className={tdr}>{r.assigned}</td><td className={tdr}>{r.pending}</td><td className={tdr}>{r.available}</td>
                  <td className={td}><Bar value={r.utilisation} max={100} /> <span className="text-xs text-gray-500">{r.utilisation}%</span></td>
                </tr>
              ))}</tbody>
            </Tbl>
          )
        ) : (
          <Tbl>
            <thead><tr><th className={th}>Status</th><th className={thr}>Organizations</th><th className={thr}>Seats</th></tr></thead>
            <tbody>{status.map((r) => (
              <tr key={r.status}>
                <td className={td}><StatusChip s={r.status} /></td>
                <td className={tdr}><Num to={saLink('organizations', null, { status: r.status })}>{r.orgs}</Num></td>
                <td className={tdr}>{r.seats}</td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}

export function AuditLog() {
  const { orgs } = useSa();
  const all = auditRows(orgs);
  const f = useFilter(['q', 'org', 'result', 'range']);
  const range = (f.values.range === 'all' ? 'all' : f.values.range) as Range;
  const from = rangeStart(todayOf(orgs), range);
  const rows = filterAudit(all, { q: f.values.q, org: f.values.org, result: f.values.result, from });
  return (
    <div>
      <PageTitle title="Audit Log" sub="Every licensing action in every organization, newest first." />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} />
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          <FilterSelect label="Result" id="f-result" value={f.values.result} onChange={(v) => f.set('result', v)} options={[['all', 'All'], ['done', 'Done'], ['blocked', 'Blocked'], ['failed', 'Failed']]} />
          <FilterSelect label="Date range" id="f-range" value={f.values.range} onChange={(v) => f.set('range', v)} options={RANGES.map((r) => [r.id, r.label])} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="entries" /> : (
          <Tbl>
            <thead><tr><th className={th}>When</th><th className={th}>Organization</th><th className={th}>Who</th><th className={th}>Action</th><th className={th}>Detail</th><th className={th}>Result</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.orgId}:${r.id}`}>
                <td className={td}>{fmtMoment(r.at)}</td><td className={td}>{r.orgName}</td><td className={td}>{r.actor}</td><td className={td}>{r.action}</td><td className={td}>{r.detail}</td><td className={td}><StatusChip s={r.result} /></td>
              </tr>
            ))}</tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}
