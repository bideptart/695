/* Licensing › Usage & Limits: seat usage, seats by location, and what each plan
   in use includes. */

import { bullets } from '@/lib/pricing-cards';
import { inventoryByPlan, locationRows, planOf, scopeOf, scopedSeats, seatCounts } from '@/lib/licensing/scope';
import type { TabProps } from '../tab-props';
import { Card, Empty, Kpi, KpiRow, SubTabs, Tbl, pickSub, td, tdr, th, thr } from '../parts-b/kit';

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
  return (
    <Card title="Seats by location">
      <Tbl>
        <thead><tr><th className={th}>Location</th><th className={thr}>Assigned</th><th className={thr}>Pending</th><th className={thr}>Seats here</th><th className={th}>Utilization</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5}><Empty title="No locations in your view" /></td></tr>}
          {rows.map((r) => {
            const here = r.counts.assigned + r.counts.pending;
            const pc = total.purchased ? Math.round((here / total.purchased) * 100) : 0;
            return (
              <tr key={r.location.id}>
                <td className={`${td} font-semibold`}>{r.location.name}{!r.location.active && <span className="ml-2 text-xs font-normal text-gray-500">Deactivated</span>}</td>
                <td className={tdr}>{r.counts.assigned}</td>
                <td className={tdr}>{r.counts.pending}</td>
                <td className={tdr}>{here}</td>
                <td className={td}>
                  <div className="h-1.5 w-32 overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${pc}% of the pool`}><div className="h-full bg-emerald-600" style={{ width: `${pc}%` }} /></div>
                  <div className="text-xs text-gray-500">{pc}% of the pool</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Tbl>
      <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500">Seats are one pool for the whole organization; each location uses the ones its people hold.</p>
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
