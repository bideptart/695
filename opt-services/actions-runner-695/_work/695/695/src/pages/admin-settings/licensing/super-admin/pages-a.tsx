/* Super Admin: Dashboard, Organizations, Subscriptions, Base Plans. */

import { useState } from 'react';
import { Link } from 'react-router-dom';

import { formatCents, isSalesLed, seatPrice, type Cycle } from '@/lib/licensing/rules';
import { PRODUCT_ORDER, minSeatsLine, productOf, type ProductLine } from '@/lib/pricing-cards';
import {
  ALERT_LABEL, SUB_STATUSES, allPlans, dashboard, filterOrgRows, onMorePlans, orgRows, planRowsByLine, subRows, subsByPlan, RANGES,
  type Range,
} from '@/lib/licensing/super-admin';

import { Card, Chip, Empty, FilterSelect, Kpi, KpiRow, SubTabs, Tbl, fmtDay, pickSub, plural, td, tdr, th, thr } from '../parts-b/kit';
import { PillTabs } from '../parts/ui';
import { Bar, FilterBar, NoRows, Num, OrgSelect, PageTitle, PlanSelect, SearchBox, Stack, StatusChip, saLink, useFilter, useSa } from './common';

export function Dashboard() {
  const { orgs } = useSa();
  const [range, setRange] = useState<Range>('30d');
  const d = dashboard(orgs, range);
  const rows = orgRows(orgs);
  const mixMax = Math.max(1, ...d.planMix.map((m) => m.seats));
  const util = d.seats.utilisation;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle title="Dashboard" sub="Every organization at a glance. Read only. Every number opens the list behind it." />
        <FilterSelect label="Date range" id="f-range" value={range} onChange={(v) => setRange(v as Range)} options={RANGES.map((r) => [r.id, r.label])} />
      </div>
      <p className="text-xs text-gray-500">The range changes the invitations and billing alert figures. Seat and organization counts are always current.</p>

      <Card>
        <KpiRow>
          <Kpi label="Seat utilization" value={<Num to={saLink('reports', 'seat-utilization')}>{util}%</Num>} sub={`${d.seats.assigned + d.seats.pending} of ${d.seats.purchased} seats in use`} meter={util} />
          <Kpi label="Active organizations" value={<Num to={saLink('organizations', null, { status: 'Active' })}>{d.activeOrgs}</Num>} sub={`${plural(d.orgs, 'organization')} in all`} />
          <Kpi label="Invitations" value={<Num to={saLink('license-assignment', null, { status: 'invited' })}>{d.invitations}</Num>} sub={`${d.invitationsInRange} sent in this range`} />
          <Kpi label="Subscriptions" value={<Num to={saLink('subscriptions')}>{d.subscriptions}</Num>} sub={`${onMorePlans(orgs)} on more than one plan`} />
          <Kpi label="Billing alerts" value={<Num to={saLink('billing-orders', 'payments', { status: 'failed' })}>{d.alerts.length}</Num>} sub={d.alerts.some((a) => a.severity === 'bad') ? 'Some need action' : 'Nothing urgent'} />
        </KpiRow>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Seats">
          <div className="p-4">
            <Stack
              parts={[
                { label: 'Assigned', value: d.seats.assigned, tone: 'bg-emerald-500' },
                { label: 'Invited', value: d.seats.pending, tone: 'bg-blue-500' },
                { label: 'Available', value: d.seats.available, tone: 'bg-gray-300' },
              ]}
            />
            <p className="mt-3 text-xs text-gray-500">
              <Num to={saLink('license-assignment', null, { status: 'unassigned' })}>{d.seats.available}</Num> bought seats are held by nobody.
            </p>
          </div>
        </Card>
        <Card title="Seats by plan (plan mix)">
          <ul className="space-y-2 p-4">
            {d.planMix.length === 0 ? <li className="text-sm text-gray-500">No seats bought yet.</li> : null}
            {d.planMix.map((m) => (
              <li key={m.name} className="grid grid-cols-[minmax(0,1fr)_120px_40px] items-center gap-3 text-sm">
                <span className="truncate text-gray-800">{m.name}</span>
                <Bar value={m.seats} max={mixMax} />
                <span className="text-right font-semibold tabular-nums">{m.seats}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Subscriptions by status">
          <ul className="divide-y divide-gray-100">
            {SUB_STATUSES.filter((s) => d.byStatus[s]).map((s) => (
              <li key={s} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <StatusChip s={s} />
                <Num to={saLink('organizations', null, { status: s })}>{d.byStatus[s]}</Num>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Billing alerts" right={<span className="text-xs text-gray-500">{RANGES.find((r) => r.id === range)?.label}</span>}>
          {d.alerts.length === 0 ? (
            <Empty title="No billing alerts" />
          ) : (
            <ul className="divide-y divide-gray-100">
              {d.alerts.slice(0, 8).map((a, i) => (
                <li key={`${a.orgId}-${a.kind}-${i}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <Link className="font-medium text-gray-900 hover:underline" to={saLink('organizations', null, { org: a.orgId })}>{a.orgName}</Link>
                    <span className="block text-xs text-gray-500">{a.text}</span>
                  </span>
                  <Chip tone={a.severity === 'bad' ? 'bad' : 'warn'}>{ALERT_LABEL[a.kind]}</Chip>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Organizations at a glance" right={<Num to={saLink('organizations')}>See all</Num>}>
        <Tbl>
          <thead>
            <tr><th className={th}>Organization</th><th className={th}>Status</th><th className={thr}>Seats</th><th className={thr}>In use</th><th className={th}>Renews</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link className="font-medium hover:underline" to={saLink('organizations', null, { org: r.id })}>{r.name}</Link></td>
                <td className={td}><StatusChip s={r.status} /></td>
                <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.id })}>{r.seats.purchased}</Num></td>
                <td className={tdr}>{r.seats.utilisation}%</td>
                <td className={td}>{fmtDay(r.renewal)}</td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      </Card>
    </div>
  );
}

export function Organizations() {
  const { orgs } = useSa();
  const all = orgRows(orgs);
  const f = useFilter(['q', 'status', 'plan', 'org']);
  const rows = filterOrgRows(all, f.values);
  return (
    <div>
      <PageTitle title="Organizations" sub="Every account on the platform. Open a number to see its people, seats or locations." />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All statuses'], ...SUB_STATUSES.map((s) => [s, s] as [string, string])]} />
          <PlanSelect value={f.values.plan} onChange={(v) => f.set('plan', v)} />
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
        </FilterBar>
        {rows.length === 0 ? (
          <NoRows what="organizations" />
        ) : (
          <Tbl>
            <thead>
              <tr><th className={th}>Organization</th><th className={th}>Code</th><th className={th}>Owner</th><th className={th}>Status</th><th className={thr}>People</th><th className={thr}>Locations</th><th className={thr}>Seats</th><th className={thr}>In use</th><th className={th}>Main plan</th><th className={th}>Billing</th><th className={th}>Renews</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={`${td} font-medium`}>{r.name}</td>
                  <td className={td}>{r.code}</td>
                  <td className={td}>{r.owner}</td>
                  <td className={td}><StatusChip s={r.status} /></td>
                  <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.id })}>{r.people}</Num></td>
                  <td className={tdr}><Num to={saLink('locations', null, { org: r.id })}>{r.locations}</Num></td>
                  <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.id })}>{r.seats.purchased}</Num></td>
                  <td className={tdr}>{r.seats.utilisation}%</td>
                  <td className={td}>{r.mainPlan}</td>
                  <td className={td}>{r.cycle}</td>
                  <td className={td}>{fmtDay(r.renewal)}</td>
                </tr>
              ))}
            </tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}

const SUB_TABS = [
  { id: 'by-plan', label: 'By plan' },
  { id: 'by-organization', label: 'By organization' },
  { id: 'table', label: 'Table' },
];

export function Subscriptions({ sub, setSub }: { sub: string | null; setSub: (s: string) => void }) {
  const { orgs } = useSa();
  const tab = pickSub(sub, SUB_TABS);
  const rows = subRows(orgs);
  const byPlan = subsByPlan(orgs);
  const f = useFilter(['q', 'status', 'org']);
  const shown = rows.filter((r) => (f.values.status === 'all' || r.status === f.values.status) && (f.values.org === 'all' || r.orgId === f.values.org) && (!f.values.q || r.orgName.toLowerCase().includes(f.values.q.toLowerCase())));
  const multi = onMorePlans(orgs);
  return (
    <div>
      <PageTitle title="Subscriptions" sub="One subscription per organization, with a plan per seat." />
      <SubTabs tabs={SUB_TABS} value={tab} onChange={setSub} />
      <p className="mb-3 text-xs text-gray-500">People on more than one plan: {multi} organization{multi === 1 ? '' : 's'} hold seats on several plans.</p>
      {tab === 'by-plan' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {byPlan.length === 0 ? <Empty title="No subscriptions yet" /> : null}
          {byPlan.map((p) => (
            <Card key={p.plan.uuid} title={p.plan.plan_name} right={<Chip tone="info">{plural(p.seats, 'seat')}</Chip>}>
              <ul className="divide-y divide-gray-100">
                {p.orgs.map((o) => (
                  <li key={o.orgId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span>{o.orgName} <StatusChip s={o.status} /></span>
                    <Num to={saLink('license-assignment', null, { org: o.orgId, plan: p.plan.uuid })}>{o.seats}</Num>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      ) : tab === 'by-organization' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((r) => (
            <Card key={r.orgId} title={r.orgName} right={<StatusChip s={r.status} />}>
              <div className="space-y-2 p-4 text-sm">
                <div className="text-xs text-gray-500">{r.cycle} billing, renews {fmtDay(r.renewal)}</div>
                {r.plans.map((p) => (
                  <div key={p.uuid} className="flex justify-between"><span>{p.name}</span><Num to={saLink('license-assignment', null, { org: r.orgId, plan: p.uuid })}>{p.seats}</Num></div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <FilterBar active={f.active} clear={f.clear} shown={shown.length} total={rows.length}>
            <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} label="Organization" />
            <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All statuses'], ...SUB_STATUSES.map((s) => [s, s] as [string, string])]} />
            <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          </FilterBar>
          {shown.length === 0 ? <NoRows what="subscriptions" /> : (
            <Tbl>
              <thead><tr><th className={th}>Organization</th><th className={th}>Status</th><th className={th}>Billing</th><th className={th}>Renews</th><th className={thr}>Seats</th><th className={th}>Plans</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.orgId}>
                    <td className={`${td} font-medium`}>{r.orgName}</td>
                    <td className={td}><StatusChip s={r.status} /></td>
                    <td className={td}>{r.cycle}</td>
                    <td className={td}>{fmtDay(r.renewal)}</td>
                    <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.orgId })}>{r.seats}</Num></td>
                    <td className={td}>{r.plans.map((p) => `${p.name} (${p.seats})`).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </Tbl>
          )}
        </Card>
      )}
    </div>
  );
}

/* Base Plans: view only. Prices are read from each plan record. */
export function BasePlans() {
  const { orgs } = useSa();
  const lines = planRowsByLine(orgs, PRODUCT_ORDER);
  const [line, setLine] = useState<ProductLine | null>(null);
  const [cycle, setCycle] = useState<Cycle>('MONTHLY');
  const open = lines.find((l) => l.line === (line ?? lines[0]?.line)) ?? lines[0];
  if (!open) return <Empty title="No plans" />;
  const price = (uuid: string) => {
    const plan = allPlans(orgs).find((p) => p.uuid === uuid)!;
    if (isSalesLed(plan)) return 'Talk to sales';
    const sp = seatPrice(plan, cycle);
    return sp ? `${formatCents(sp.periodCents)} / seat / ${cycle === 'YEARLY' ? 'year' : 'month'}` : 'Quote';
  };
  return (
    <div className="space-y-4">
      <PageTitle title="Base Plans" sub="View only. Prices come from the plan records; change them where plans are managed." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs label="Category" items={lines.map((l) => ({ id: l.line, label: l.name }))} value={open.line} onChange={setLine} />
        <PillTabs label="Billing" items={[{ id: 'MONTHLY' as Cycle, label: 'Monthly' }, { id: 'YEARLY' as Cycle, label: 'Annual' }]} value={cycle} onChange={setCycle} />
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {open.plans.map((r) => (
          <Card key={r.plan.uuid} title={r.plan.plan_name}>
            <div className="space-y-3 p-4 text-sm">
              <div className="text-base font-semibold text-gray-900">{price(r.plan.uuid)}</div>
              {r.plan.description ? <p className="text-xs text-gray-500">{r.plan.description}</p> : null}
              <div className="flex gap-6">
                <div><div className="text-[11px] font-semibold uppercase text-gray-500">Organizations</div><Num to={saLink('subscriptions', 'by-plan')}>{r.orgs}</Num></div>
                <div><div className="text-[11px] font-semibold uppercase text-gray-500">Seats</div><Num to={saLink('license-assignment', null, { plan: r.plan.uuid })}>{r.purchased}</Num></div>
                <div><div className="text-[11px] font-semibold uppercase text-gray-500">In use</div>{r.utilisation}%</div>
              </div>
              {minSeatsLine(r.plan) ? <div className="text-xs text-gray-500">{minSeatsLine(r.plan)}</div> : null}
            </div>
          </Card>
        ))}
      </div>
      <Card title={`Compare ${open.name} plans`}>
        <Tbl>
          <thead><tr><th className={th}>Plan</th><th className={th}>Price</th><th className={thr}>Organizations</th><th className={thr}>Seats</th><th className={thr}>Assigned</th><th className={thr}>Available</th><th className={thr}>Trial days</th><th className={th}>Sold</th></tr></thead>
          <tbody>
            {open.plans.map((r) => (
              <tr key={r.plan.uuid}>
                <td className={`${td} font-medium`}>{r.plan.plan_name}</td>
                <td className={td}>{price(r.plan.uuid)}</td>
                <td className={tdr}>{r.orgs}</td>
                <td className={tdr}>{r.purchased}</td>
                <td className={tdr}>{r.assigned + r.pending}</td>
                <td className={tdr}>{r.available}</td>
                <td className={tdr}>{Number(r.plan.trial_period) || '—'}</td>
                <td className={td}>{isSalesLed(r.plan) ? 'By sales' : 'Self-serve'}</td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      </Card>
      <p className="text-xs text-gray-500">{productOf(open.plans[0].plan) ? `${plural(open.plans.length, 'plan')} in ${open.name}.` : ''}</p>
    </div>
  );
}
