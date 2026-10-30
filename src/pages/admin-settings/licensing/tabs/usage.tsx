/* Licensing › Usage & Limits: seat usage, seats by location, and what each plan
   in use includes. */

import { bullets } from '@/lib/pricing-cards';
import { inventoryByPlan, locationRows, planOf, scopeOf, scopedSeats, seatCounts } from '@/lib/licensing/scope';
import type { TabProps } from '../tab-props';
import { Card, Empty, Kpi, KpiRow, SubTabs, pickSub } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

export const subTabs = [
  { id: 'usage', label: 'Usage and limits' },
  { id: 'seats', label: 'Seats by location' },
  { id: 'capabilities', label: 'Included capabilities' },
];

export default function UsageTab(p: TabProps) {
  const active = pickSub(p.sub, subTabs);
  return (
    <div>
      <SubTabs tabs={subTabs} value={active} onChange={p.setSub} />
      {active === 'usage' && <UsageBlock {...p} />}
      {active === 'seats' && <SeatsByLocation {...p} />}
      {active === 'capabilities' && <Capabilities {...p} />}
    </div>
  );
}

function UsageBlock({ s }: TabProps) {
  const sc = scopeOf(s);
  const c = seatCounts(scopedSeats(s));
  return (
    <Card title="Usage and limits" right={<span className="text-xs text-gray-500">{sc.all ? 'Organization, all locations' : sc.groupId ? 'Your group' : 'Your location'}</span>}>
      <KpiRow>
        <Kpi label="Purchased seats" value={c.purchased} sub={sc.all ? 'organization pool' : 'in this view'} />
        <Kpi label="Assigned seats" value={c.assigned} sub="accepted, holding a licence" />
        <Kpi label="Pending invitations" value={c.pending} sub="seat reserved" />
        <Kpi label="Available seats" value={c.available} sub="in this view" />
        <Kpi label="Utilization" value={`${c.utilisation}%`} sub="of the seats in this view" meter={c.utilisation} />
      </KpiRow>
    </Card>
  );
}

function SeatsByLocation({ s }: TabProps) {
  const rows = locationRows(s);
  const total = seatCounts(scopedSeats(s));
  const cols: Column<(typeof rows)[number]>[] = [
    { key: 'location', label: 'Location', minWidth: 200, sortValue: (r) => r.location.name, className: 'font-semibold', render: (r) => <>{r.location.name}{!r.location.active && <span className="ml-2 text-xs font-normal text-gray-500">Deactivated</span>}</> },
    { key: 'assigned', label: 'People with a licence', align: 'right', width: 190, sortValue: (r) => r.counts.assigned, render: (r) => r.counts.assigned },
    { key: 'pending', label: 'Pending invitations', align: 'right', width: 180, sortValue: (r) => r.counts.pending, render: (r) => r.counts.pending },
  ];
  return (
    <Card title="Seats by location" right={<span className="text-xs text-gray-500">Shared pool: <b className="text-gray-900">{total.assigned + total.pending} of {total.purchased}</b> seats used</span>}>
      <DataTable label="Seats by location" columns={cols} rows={rows} rowKey={(r) => r.location.id} noun={['location', 'locations']} empty={<div className="font-semibold text-gray-800">No locations in your view</div>} />
      <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500">One shared pool for the organization: there are no seat limits per location or group, and each licensed person counts once.</p>
    </Card>
  );
}

const LIMITS: [keyof import('@/lib/pricing-cards').PricingPlan, string][] = [
  ['free_calls', 'Free calls'],
  ['free_sms', 'Free messages'],
  ['free_storage', 'Storage'],
  ['did_count', 'Numbers included'],
  ['credits', 'Credits'],
];

function Capabilities({ s }: TabProps) {
  const inv = inventoryByPlan(s, scopedSeats(s));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {inv.length === 0 && <Card><Empty title="No plan in use yet" /></Card>}
      {inv.length > 0 && (
        <Card title="Subscription restrictions" className="md:col-span-2" bodyClass="px-4 py-3">
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-800">
            <li>One seat per person: {inv.reduce((n, r) => n + r.assigned + r.pending, 0)} of {inv.reduce((n, r) => n + r.purchased, 0)} seats in use.{s.showPrices ? ' Inviting someone with no free seat buys one from the wallet.' : ''}</li>
            <li>A downgrade, on anyone’s seat, applies at the next billing date.</li>
            <li>Plans marked Talk to sales, and quoted add-ons, are priced by Sales, never self-served.</li>
          </ul>
        </Card>
      )}
      {inv.map((r) => {
        const plan = planOf(s, r.plan.uuid) ?? r.plan;
        const limits = LIMITS.filter(([k]) => plan[k] !== null && plan[k] !== undefined && plan[k] !== '');
        const list = bullets(plan);
        return (
          <Card key={plan.uuid} title={plan.plan_name} right={<span className="text-xs text-gray-500">{r.assigned + r.pending} in use</span>} bodyClass="px-4 py-3">
            {limits.length > 0 && (
              <dl className="mb-3 grid gap-1 text-sm">
                {limits.map(([k, label]) => <div key={k} className="flex justify-between gap-4"><dt className="text-gray-500">{label}</dt><dd className="font-medium">{String(plan[k])}</dd></div>)}
              </dl>
            )}
            <ul className="list-disc pl-5 text-sm text-gray-800">{list.map((b) => <li key={b}>{b}</li>)}</ul>
            {limits.length === 0 && list.length === 0 && <p className="text-sm text-gray-500">No capabilities listed for this plan.</p>}
          </Card>
        );
      })}
    </div>
  );
}
