/* Super Admin: Dashboard, Organizations, Subscriptions, Base Plans. */

import { useState } from 'react';
import { Link } from 'react-router-dom';

import { formatCents, isSalesLed, seatPrice, type Cycle } from '@/lib/licensing/rules';
import { PRODUCT_ORDER, minSeatsLine, type ProductLine } from '@/lib/pricing-cards';
import {
  ALERT_LABEL, SUB_STATUSES, activityTotals, allPlans, invoicesByMonth, peopleOnMoreThanOnePlan, planCards, planRows, totalSeats, dashboard, filterOrgRows, onMorePlans, orgRows, planRowsByLine, subRows, RANGES,
  type Range,
} from '@/lib/licensing/super-admin';

import { Card, Chip, Empty, FilterSelect, SubTabs, Tbl, fmtDay, pickSub, plural, td, tdr, th, thr } from '../parts-b/kit';
import { PillTabs } from '../parts/ui';
import { pctOf } from '@/lib/licensing/charts';
import { Area, Donut, PLAN_COLOURS, Ring } from './charts';
import { Bar, FilterBar, NoRows, Num, OrgSelect, PageTitle, PlanSelect, SearchBox, StatusChip, saLink, useFilter, useSa } from './common';

const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const TILE = 'rounded-xl border border-gray-200 bg-white p-4 shadow-xs';
const LABEL = 'text-[11px] font-semibold uppercase tracking-wide text-gray-500';

export function Dashboard() {
  const { orgs } = useSa();
  const [range, setRange] = useState<Range>('all');
  const d = dashboard(orgs, range);
  const act = activityTotals(orgs, range);
  const months = invoicesByMonth(orgs);
  const rows = orgRows(orgs);
  const util = d.seats.utilisation;
  const used = d.seats.assigned + d.seats.pending;
  const byPlan = planRows(orgs).filter((r) => r.purchased > 0);
  const mix = byPlan.map((r) => ({ name: r.plan.plan_name, seats: r.purchased }));
  const mixTotal = mix.reduce((n, m) => n + m.seats, 0);
  const subTotal = SUB_STATUSES.reduce((n, st) => n + (d.byStatus[st] ?? 0), 0);
  const statusTone: Record<string, string> = { Active: 'bg-emerald-500', Trial: 'bg-blue-400', 'On hold': 'bg-amber-400', Restricted: 'bg-amber-600', Suspended: 'bg-red-400', Closed: 'bg-gray-600', Cancelling: 'bg-orange-400', 'No subscription': 'bg-gray-400' };
  const rangeLabel = RANGES.find((r) => r.id === range)?.label ?? '';
  const subscribed = rows.filter((r) => r.status !== 'No subscription').length;
  const renewing = orgs.filter((o) => o.subscription && o.org.subscribed).length;
  const invPct = pctOf(d.invitations, d.seats.purchased);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle title="Dashboard" sub="Platform overview: organizations, subscriptions and seats. Read only. Every number opens the list behind it." />
        <FilterSelect label="Date range" id="f-range" value={range} onChange={(v) => setRange(v as Range)} options={RANGES.map((r) => [r.id, r.label])} />
      </div>

      <section className={`${TILE} grid gap-6 border-t-4 border-t-blue-500 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`} aria-label="Seat utilization">
        <div className="flex flex-col justify-center">
          <div className={LABEL}>Seat utilization</div>
          <div className="mt-1 text-5xl font-bold text-gray-900"><Num to={saLink('reports', 'seat-utilization')} className="font-bold">{util}%</Num></div>
          <p className="mt-1 text-sm text-gray-600">{used} of {d.seats.purchased} seats in use across {plural(subscribed, 'subscribed organization')}</p>
          <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-gray-100 pt-3 text-sm">
            <div><dt className="text-xs text-gray-500">Licensed users</dt><dd className="text-xl font-bold"><Num to={saLink('license-assignment', null, { status: 'assigned' })}>{d.seats.assigned}</Num></dd></div>
            <div><dt className="text-xs text-gray-500">Reserved (invited)</dt><dd className="text-xl font-bold"><Num to={saLink('license-assignment', null, { status: 'invited' })}>{d.seats.pending}</Num></dd></div>
            <div><dt className="text-xs text-gray-500">Available seats</dt><dd className="text-xl font-bold"><Num to={saLink('license-assignment', null, { status: 'unassigned' })}>{d.seats.available}</Num></dd></div>
          </dl>
        </div>
        <div>
          <div className={LABEL}>Seats by plan <span className="font-normal normal-case">solid = in use, light = invited</span></div>
          <ul className="mt-2 space-y-3">
            {byPlan.length === 0 ? <li className="text-sm text-gray-500">No seats bought yet.</li> : null}
            {byPlan.map((r, i) => {
              const c = PLAN_COLOURS[i % PLAN_COLOURS.length];
              const inUse = r.assigned + r.pending;
              return (
                <li key={r.plan.uuid}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="flex items-center gap-1.5 font-semibold"><i className="inline-block size-2 rounded-sm" style={{ background: c }} />{r.plan.plan_name}</span>
                    <span className="text-xs text-gray-500">{inUse} of {plural(r.purchased, 'seat')} &middot; {plural(r.orgs, 'org')}</span>
                  </div>
                  <div className="mt-1 flex h-3 w-full overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${r.plan.plan_name}: ${r.assigned} assigned, ${r.pending} invited, ${r.available} available`}>
                    <div style={{ width: `${pctOf(r.assigned, r.purchased)}%`, background: c }} />
                    <div style={{ width: `${pctOf(r.pending, r.purchased)}%`, background: c, opacity: 0.35 }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className={`${TILE} flex items-center justify-between gap-3`}>
          <div>
            <div className={LABEL}>Active organizations</div>
            <div className="mt-1 text-3xl font-bold"><Num to={saLink('organizations', null, { status: 'Active' })} className="font-bold">{d.activeOrgs}</Num> <span className="text-base font-medium text-gray-500">of {d.orgs}</span></div>
            <div className="text-xs text-gray-500">{d.orgs - subscribed} not subscribed yet</div>
          </div>
          <Ring pct={pctOf(d.activeOrgs, d.orgs)} label={`${pctOf(d.activeOrgs, d.orgs)}%`} colour="#16a34a" />
        </div>
        <div className={`${TILE} flex items-center justify-between gap-3`}>
          <div>
            <div className={LABEL}>Pending invitations</div>
            <div className="mt-1 text-3xl font-bold"><Num to={saLink('license-assignment', null, { status: 'invited' })} className="font-bold">{d.invitations}</Num></div>
            <div className="text-xs text-gray-500">seats held for invited people</div>
          </div>
          <Ring pct={invPct} label={`${invPct}%`} colour="#f59e0b" />
        </div>
        <div className={`${TILE} flex items-center justify-between gap-3`}>
          <div>
            <div className={LABEL}>Active subscriptions</div>
            <div className="mt-1 text-3xl font-bold"><Num to={saLink('subscriptions')} className="font-bold">{d.subscriptions}</Num></div>
            <div className="text-xs text-gray-500">{plural(d.planMix.length, 'plan')} in use &middot; {onMorePlans(orgs)} on more than one plan</div>
          </div>
          <Stack3 parts={SUB_STATUSES.map((st) => ({ v: d.byStatus[st] ?? 0, c: statusTone[st] }))} />
        </div>
        <div className={`${TILE} flex items-center justify-between gap-3`}>
          <div>
            <div className={LABEL}>Billing alerts</div>
            <div className="mt-1 text-3xl font-bold"><Num to={saLink('billing-orders', 'payments', { status: 'failed' })} className="font-bold">{d.alerts.length}</Num></div>
            <div className="text-xs text-gray-500">{d.alerts.filter((a) => a.severity === 'bad').length} need action</div>
          </div>
          <Ring pct={d.alerts.length ? 100 : 0} label={String(d.alerts.length)} colour={d.alerts.some((a) => a.severity === 'bad') ? '#dc2626' : '#d97706'} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card title="Plan mix" right={<span className="text-xs text-gray-500">seats by plan</span>}>
          <div className="flex flex-wrap items-center gap-6 p-4">
            <Donut values={mix.map((m) => m.seats)} centre={String(mixTotal)} sub="seats" />
            <ul className="min-w-[220px] flex-1 space-y-1.5 text-sm">
              {mix.map((m, i) => (
                <li key={m.name} className="grid grid-cols-[12px_minmax(0,1fr)_auto_44px] items-center gap-2">
                  <i className="inline-block size-2.5 rounded-sm" style={{ background: PLAN_COLOURS[i % PLAN_COLOURS.length] }} />
                  <span className="truncate">{m.name}</span>
                  <b className="tabular-nums">{plural(m.seats, 'seat')}</b>
                  <span className="text-right text-xs text-gray-500">{pctOf(m.seats, mixTotal)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card title="Billing alerts" right={<Chip tone={d.alerts.length ? 'warn' : 'good'}>{plural(d.alerts.length, 'item')}</Chip>}>
          {d.alerts.length === 0 ? (
            <Empty title="No billing alerts" />
          ) : (
            <ul className="divide-y divide-gray-100">
              {d.alerts.slice(0, 6).map((a, i) => (
                <li key={`${a.orgId}-${a.kind}-${i}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="flex min-w-0 items-start gap-2">
                    <i className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${a.severity === 'bad' ? 'bg-red-500' : 'bg-amber-400'}`} />
                    <span className="min-w-0">
                      <span className="block font-medium text-gray-900">{ALERT_LABEL[a.kind]}</span>
                      <span className="block truncate text-xs text-gray-500">{a.orgName} &middot; {a.text}</span>
                    </span>
                  </span>
                  <Link className="shrink-0 rounded-md border border-gray-300 px-3 py-1 text-xs font-semibold hover:bg-gray-50" to={saLink('organizations', null, { org: a.orgId })}>View</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Organizations at a glance" right={<Num to={saLink('organizations')}>Open Organizations</Num>}>
        <Tbl>
          <thead>
            <tr><th className={th}>Organization</th><th className={th}>Plan</th><th className={th}>Status</th><th className={th}>Seats</th><th className={thr}>Licensed users</th><th className={th}>Renews</th><th className={th} /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-md bg-blue-600 text-xs font-bold text-white">{initials(r.name)}</span>
                    <span><span className="block font-semibold">{r.name}</span><span className="block text-xs text-gray-500">{r.code}</span></span>
                  </div>
                </td>
                <td className={td}>{r.mainPlan === '—' ? '—' : <><Chip tone="info">{r.mainPlan}</Chip>{r.planCount > 1 ? <span className="ml-1 text-xs text-gray-500">+{r.planCount - 1}</span> : null}</>}</td>
                <td className={td}><StatusChip s={r.status} /></td>
                <td className={td}>
                  {r.seats.purchased ? (
                    <>
                      <div className="text-xs">{r.seats.assigned + r.seats.pending} / {r.seats.purchased}</div>
                      <div className="mt-1 w-28"><Bar value={r.seats.assigned + r.seats.pending} max={r.seats.purchased} tone={r.seats.utilisation >= 100 ? 'bg-amber-600' : 'bg-emerald-600'} /></div>
                    </>
                  ) : '—'}
                </td>
                <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.id })}>{r.seats.assigned}</Num></td>
                <td className={td}>{fmtDay(r.renewal)}</td>
                <td className={td}><Link className="rounded-md border border-gray-300 px-3 py-1 text-xs font-semibold hover:bg-gray-50" to={saLink('organizations', null, { org: r.id })}>View</Link></td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card title="Subscription status" right={<span className="text-xs text-gray-500">{plural(renewing, 'active subscription')}</span>}>
          <div className="p-4">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-gray-100" role="img" aria-label="Subscriptions by status">
              {SUB_STATUSES.map((st) => (d.byStatus[st] ? <div key={st} className={statusTone[st]} style={{ width: `${pctOf(d.byStatus[st], subTotal)}%` }} /> : null))}
            </div>
            <ul className="mt-3 space-y-1.5 text-sm">
              {SUB_STATUSES.map((st) => (
                <li key={st} className="grid grid-cols-[12px_minmax(0,1fr)_auto_44px] items-center gap-2">
                  <i className={`inline-block size-2.5 rounded-sm ${statusTone[st]}`} />
                  <span>{st}</span>
                  <b className="tabular-nums">{d.byStatus[st] ? <Num to={saLink('organizations', null, { status: st })}>{d.byStatus[st]}</Num> : 0}</b>
                  <span className="text-right text-xs text-gray-500">{pctOf(d.byStatus[st] ?? 0, subTotal)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card title={`Activity \u00b7 ${rangeLabel.toLowerCase()}`} right={<span className="text-xs text-gray-500">follows the date range</span>}>
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {[
              ['Invoices issued', 'monthly bills, seats and changes', act.invoices, saLink('invoices')],
              ['Payments received', 'card and wallet', act.payments, saLink('billing-orders', 'payments')],
              ['Failed payments', act.failedPayments ? 'need a look' : 'none in this period', act.failedPayments, saLink('billing-orders', 'payments', { status: 'failed' })],
              ['New organizations', 'signed up or subscribed', act.newOrgs, saLink('organizations')],
              ['Seats bought', 'seat records created', act.seatsBought, saLink('license-assignment')],
              ['Invitations sent', 'people invited', act.invitations, saLink('license-assignment', null, { status: 'invited' })],
              ['Plan changes', 'plans, seats, people', act.planChanges, saLink('billing-orders', 'orders')],
              ['Wallet top-ups', 'by card', act.walletTopups, saLink('billing-orders', 'wallet')],
            ].map(([t, sub, n, to]) => (
              <div key={String(t)} className="flex items-center justify-between gap-3 rounded-lg border border-gray-100 px-3 py-2.5">
                <div className="min-w-0"><div className="text-sm font-semibold">{t}</div><div className="text-xs text-gray-500">{sub}</div></div>
                <Num to={String(to)} className="text-lg font-bold">{n}</Num>
              </div>
            ))}
          </div>
          {months.length > 1 ? (
            <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 text-xs text-gray-500">
              <span>Invoices per month, {months[0].month} to {months[months.length - 1].month}</span>
              <Area values={months.map((m) => m.count)} label="Invoices issued per month" />
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}

/* A short bar of parts (the Active subscriptions tile). */
const Stack3 = ({ parts }: { parts: { v: number; c: string }[] }) => (
  <div className="flex h-2 w-16 overflow-hidden rounded-full bg-gray-100" aria-hidden>
    {parts.map((p, i) => (p.v ? <div key={i} className={p.c} style={{ flex: p.v }} /> : null))}
  </div>
);

export function Organizations() {
  const { orgs } = useSa();
  const all = orgRows(orgs);
  const f = useFilter(['q', 'status', 'plan', 'org', 'sub']);
  const rows = filterOrgRows(all, f.values).filter((r) => f.values.sub === 'all' || (f.values.sub === 'none') === (r.status === 'No subscription'));
  return (
    <div>
      <PageTitle title="Organizations" sub="Every account on the platform. Open a number to see its people, seats or locations." />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All statuses'], ...SUB_STATUSES.map((s) => [s, s] as [string, string])]} />
          <PlanSelect value={f.values.plan} onChange={(v) => f.set('plan', v)} />
          <FilterSelect label="Subscription status" id="f-sub" value={f.values.sub} onChange={(v) => f.set('sub', v)} options={[['all', 'All'], ['subscribed', 'Subscribed'], ['none', 'Not subscribed']]} />
        </FilterBar>
        {rows.length === 0 ? (
          <NoRows what="organizations" />
        ) : (
          <Tbl>
            <thead>
              <tr><th className={th}>Organization</th><th className={th}>Account owner</th><th className={th}>Status</th><th className={th}>Main plan</th><th className={th}>Subscription</th><th className={thr}>Seats</th><th className={thr}>Used</th><th className={thr}>Free</th><th className={th} /></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const owner = r.org.people.find((x) => x.id === r.org.org.ownerPersonId);
                return (
                  <tr key={r.id}>
                    <td className={td}>
                      <Link className="font-semibold text-primary hover:underline" to={saLink('organizations', null, { org: r.id })}>{r.name}</Link>
                      <div className="text-xs text-gray-500">{r.code} &middot; sample</div>
                    </td>
                    <td className={td}>{r.owner}<div className="text-xs text-gray-500">{owner?.email}</div></td>
                    <td className={td}><StatusChip s={r.status} /></td>
                    <td className={td}>{r.mainPlan}{r.planCount > 1 ? <div><Chip>+{r.planCount - 1} more</Chip></div> : null}</td>
                    <td className={td}>{r.status === 'No subscription' ? '\u2014' : <StatusChip s={r.status} />}</td>
                    <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.id })}>{r.seats.purchased}</Num></td>
                    <td className={tdr}>{r.seats.assigned + r.seats.pending}{r.seats.pending ? <div className="text-xs text-gray-500">{r.seats.pending} reserved</div> : null}</td>
                    <td className={tdr}>{r.seats.available}</td>
                    <td className={td}><Link className="rounded-md border border-gray-300 px-3 py-1 text-xs font-semibold hover:bg-gray-50" to={saLink('license-assignment', null, { org: r.id })}>View</Link></td>
                  </tr>
                );
              })}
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
  const cards = planCards(orgs);
  const totals = totalSeats(orgs);
  const f = useFilter(['q', 'status', 'org']);
  const shown = rows.filter((r) => (f.values.status === 'all' || r.status === f.values.status) && (f.values.org === 'all' || r.orgId === f.values.org) && (!f.values.q || r.orgName.toLowerCase().includes(f.values.q.toLowerCase())));
  const multi = peopleOnMoreThanOnePlan(orgs);
  return (
    <div>
      <PageTitle title="Subscriptions" sub="Plan by plan across every organization. One person holds one seat, so one plan; an organization can mix plans across its people." />
      <SubTabs tabs={SUB_TABS} value={tab} onChange={setSub} />
      {tab === 'by-plan' ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className={TILE}><div className={LABEL}>Plans in use</div><div className="mt-1 text-xl font-bold">{cards.length} <span className="text-sm font-medium text-gray-500">of {allPlans(orgs).filter((pl) => !isSalesLed(pl)).length}</span></div></div>
            <div className={TILE}><div className={LABEL}>Subscribed organizations</div><div className="mt-1 text-xl font-bold">{rows.length}</div></div>
            <div className={TILE}><div className={LABEL}>Seats in use</div><div className="mt-1 text-xl font-bold">{totals.assigned + totals.pending} <span className="text-sm font-medium text-gray-500">of {totals.purchased}</span></div></div>
            <div className={TILE}><div className={LABEL}>People with a seat</div><div className="mt-1 text-xl font-bold">{totals.assigned + totals.pending}</div></div>
            <div className={`${TILE} ${multi === 0 ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
              <div className="text-sm font-bold">People on more than one plan: {multi}</div>
              <div className="text-xs text-gray-600">one person = one seat = one plan</div>
            </div>
          </div>
          {cards.length === 0 ? <Empty title="No subscriptions yet" /> : null}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cards.map((c, i) => {
              const col = PLAN_COLOURS[i % PLAN_COLOURS.length];
              return (
                <section key={c.plan.uuid} className="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-xs" style={{ borderTop: `4px solid ${col}` }}>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-[15px] font-bold"><i className="inline-block size-2.5 rounded-sm" style={{ background: col }} />{c.plan.plan_name}</h3>
                    <span className="text-xs font-semibold" style={{ color: col }}>{plural(c.orgs, 'organization')}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div>
                      <div className="text-2xl font-bold">{seatPrice(c.plan, 'MONTHLY') ? formatCents(seatPrice(c.plan, 'MONTHLY')!.perMonthCents) : '\u2014'}</div>
                      <div className="text-xs text-gray-500">per seat / month</div>
                    </div>
                    <Ring pct={c.utilisation} label={`${c.utilisation}%`} colour={col} />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between text-xs text-gray-600"><span><b className="text-gray-900">{c.inUse}</b> of {c.purchased} in use</span><span>{c.utilisation}%</span></div>
                  <Bar value={c.inUse} max={c.purchased} tone={c.utilisation >= 100 ? 'bg-amber-600' : 'bg-emerald-600'} />
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    {[['In use', c.assigned], ['Invited', c.pending], ['Free', c.available]].map(([k, v]) => (
                      <div key={String(k)} className="rounded-lg bg-gray-50 py-2"><div className="text-lg font-bold">{v}</div><div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{k}</div></div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-baseline justify-between border-t border-gray-100 pt-3 text-sm"><span>Per month</span><b className="text-base">{c.monthlyCents === null ? '\u2014' : formatCents(c.monthlyCents)}</b></div>
                  <p className="mt-1 text-sm text-gray-600">{c.mainOrgs ? `${plural(c.mainOrgs, 'organization')} use it as the main plan` : 'not a main plan anywhere'}</p>
                  <div className="mt-3 border-t border-gray-100 pt-3">
                    <div className={LABEL}>Organizations on {c.plan.plan_name}</div>
                    <ul className="mt-2 space-y-2">
                      {c.holders.map((h) => (
                        <li key={h.orgId} className="text-sm">
                          <div className="flex items-baseline justify-between"><span>{h.orgName}{h.main ? <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">main</span> : null}</span><b className="text-xs tabular-nums">{h.inUse} / {h.purchased}</b></div>
                          <Bar value={h.inUse} max={h.purchased} tone="bg-blue-500" />
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-auto flex items-center justify-between pt-4">
                    <Link className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold hover:bg-gray-50" to={saLink('license-assignment', null, { plan: c.plan.uuid })}>See people</Link>
                    <span className="text-xs text-gray-500">Read only</span>
                  </div>
                </section>
              );
            })}
          </div>
        </>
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

/* Base Plans: view only. Prices and bullets are read from each plan record. */
export function BasePlans() {
  const { orgs } = useSa();
  const lines = planRowsByLine(orgs, PRODUCT_ORDER);
  const [line, setLine] = useState<ProductLine | null>(null);
  const [cycle, setCycle] = useState<Cycle>('MONTHLY');
  const open = lines.find((l) => l.line === (line ?? lines[0]?.line)) ?? lines[0];
  if (!open) return <Empty title="No plans" />;
  const price = (uuid: string) => {
    const plan = allPlans(orgs).find((p) => p.uuid === uuid)!;
    if (isSalesLed(plan)) return 'Let\u2019s talk';
    const sp = seatPrice(plan, cycle);
    return sp ? formatCents(sp.periodCents) : 'Quote';
  };
  const bullets = (r: (typeof open.plans)[number]) => r.plan.pricing_bullets ?? [];
  /* A plan lists everything below it; the card shows only what it adds. */
  const added = (i: number) => {
    const below = new Set(i > 0 ? bullets(open.plans[i - 1]) : []);
    return bullets(open.plans[i]).filter((b) => !below.has(b));
  };
  const features = Array.from(new Set(open.plans.flatMap(bullets)));
  const mut = (r: (typeof open.plans)[number]) => (isSalesLed(r.plan) ? 'on a quote \u00b7 sold through sales' : cycle === 'YEARLY' ? 'per seat / year' : 'per seat / month');
  return (
    <div className="space-y-4">
      <PageTitle title="Base Plans" sub="The 695 plan catalogue: four product lines, priced as on the live pricing page. Prices and plans cannot be changed from this view." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs label="Category" items={lines.map((l) => ({ id: l.line, label: l.name }))} value={open.line} onChange={setLine} />
        <PillTabs label="Billing" items={[{ id: 'MONTHLY' as Cycle, label: 'Monthly' }, { id: 'YEARLY' as Cycle, label: 'Annual' }]} value={cycle} onChange={setCycle} />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {open.plans.map((r, i) => {
          const col = PLAN_COLOURS[i % PLAN_COLOURS.length];
          const sales = isSalesLed(r.plan);
          const yearly = seatPrice(r.plan, 'YEARLY');
          const monthly = seatPrice(r.plan, 'MONTHLY');
          const mins = minSeatsLine(r.plan);
          return (
            <section key={r.plan.uuid} className="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-xs" style={{ borderTop: `4px solid ${col}` }}>
              <h3 className="flex items-center gap-2 text-[15px] font-bold"><i className="inline-block size-2.5 rounded-sm" style={{ background: col }} />{r.plan.plan_name}</h3>
              <div className="mt-2 text-3xl font-bold">{price(r.plan.uuid)}</div>
              <div className="text-xs text-gray-500">
                {mut(r)}{!sales && cycle === 'MONTHLY' && yearly ? ` \u00b7 ${formatCents(yearly.periodCents)} a seat yearly` : !sales && cycle === 'YEARLY' && monthly ? ` \u00b7 ${formatCents(monthly.periodCents)} a seat monthly` : ''}{mins ? ` \u00b7 ${mins.toLowerCase()}` : ''}
              </div>
              {sales ? (
                <div className="mt-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-700">Sold through sales. {r.orgs === 0 ? 'No organization holds it yet.' : `${plural(r.orgs, 'organization')} hold it.`}</div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-gray-50 p-2"><div className={LABEL}>Organizations</div><div className="text-lg font-bold"><Num to={saLink('subscriptions', 'by-plan')}>{r.orgs}</Num></div></div>
                    <div className="rounded-lg bg-gray-50 p-2"><div className={LABEL}>Seats in use</div><div className="text-lg font-bold">{r.assigned + r.pending} / {r.purchased}</div><div className="text-[11px] text-gray-500">{r.utilisation}% used</div></div>
                  </div>
                  <div className="mt-2"><Bar value={r.assigned + r.pending} max={r.purchased} tone="bg-emerald-600" /></div>
                </>
              )}
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{i === 0 ? 'Includes' : `Everything in ${open.plans[i - 1].plan.plan_name}, plus`}</div>
              <ul className="mt-2 space-y-1.5 text-sm text-gray-800">
                {added(i).map((b) => <li key={b} className="flex gap-2"><span className="text-emerald-600" aria-hidden>{'\u2713'}</span>{b}</li>)}
              </ul>
            </section>
          );
        })}
      </div>
      <Card title={`Compare ${open.name} plans`} right={<span className="text-xs text-gray-500">from the plan records</span>}>
        <Tbl>
          <thead><tr><th className={th}>Feature</th>{open.plans.map((r) => <th key={r.plan.uuid} className={`${th} text-center`}>{r.plan.plan_name}</th>)}</tr></thead>
          <tbody>
            <tr><td className={`${td} font-semibold`}>Price per seat / {cycle === 'YEARLY' ? 'year' : 'month'}</td>{open.plans.map((r) => <td key={r.plan.uuid} className={`${td} text-center font-semibold`}>{price(r.plan.uuid)}</td>)}</tr>
            <tr><td className={`${td} font-semibold`}>Sold</td>{open.plans.map((r) => <td key={r.plan.uuid} className={`${td} text-center`}>{isSalesLed(r.plan) ? 'By sales' : 'Self-serve'}</td>)}</tr>
            <tr><td className={`${td} font-semibold`}>Trial days</td>{open.plans.map((r) => <td key={r.plan.uuid} className={`${td} text-center`}>{Number(r.plan.trial_period) || '\u2014'}</td>)}</tr>
            {features.map((f) => (
              <tr key={f}><td className={td}>{f}</td>{open.plans.map((r) => <td key={r.plan.uuid} className={`${td} text-center`}>{bullets(r).includes(f) ? <span className="text-emerald-600" aria-label="included">{'\u2713'}</span> : <span className="text-gray-300" aria-label="not included">{'\u2014'}</span>}</td>)}</tr>
            ))}
          </tbody>
        </Tbl>
      </Card>
    </div>
  );
}
