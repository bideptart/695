/* Licensing › License Assignment: People and licences (one row per person with
   the actions their seat allows) and Licence inventory per plan. */

import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  EMPTY_PEOPLE_FILTER,
  filterPersonRows,
  inventoryByPlan,
  personRows,
  planName,
  scopeOf,
  scopedSeats,
  seatCounts,
  type PeopleFilter,
  type PersonRow,
} from '@/lib/licensing/scope';
import type { Seat } from '@/lib/licensing/types';
import { Suspense, lazy } from 'react';
import { useCompanyFeatures } from '@/hooks/rbac';
import type { TabProps } from '../tab-props';
import { Avatar, Card, Chip, FilterSelect, Kpi, SubTabs, fmtDay, inputCls, money, pickSub } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

const NumbersResource = lazy(() => import('../resources/numbers'));
const StorageResource = lazy(() => import('../resources/storage'));
const AiResource = lazy(() => import('../resources/ai'));
const FaxResource = lazy(() => import('../resources/fax'));

export const subTabs = [
  { id: 'people', label: 'People and licences' },
  { id: 'inventory', label: 'Licence inventory' },
  { id: 'numbers', label: 'Numbers' },
  { id: 'storage', label: 'Storage' },
  { id: 'ai', label: 'AI' },
  { id: 'fax', label: 'Fax' },
];

/* Numbers, Storage, AI and Fax are the company's own resources: the owner and
   location admins see them (the server scopes what each may read). AI only when
   the plan carries it, as the old Plan page did. */
export const resourceTabsFor = (role: string, aiOn: boolean) =>
  subTabs.filter((t) => {
    if (t.id === 'people' || t.id === 'inventory') return true;
    if (role !== 'owner' && role !== 'location_admin') return false;
    return t.id === 'ai' ? aiOn : true;
  });

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', location_admin: 'Location Admin', group_admin: 'Group Admin', agent: 'Agent' };

const STATUS_CHIP: Record<Seat['status'], { tone: 'good' | 'warn' | 'bad' | 'mute'; text: string }> = {
  assigned: { tone: 'good', text: 'Assigned' },
  invited: { tone: 'warn', text: 'Invited' },
  unassigned: { tone: 'mute', text: 'Available' },
  revoked: { tone: 'bad', text: 'Revoked' },
  suspended: { tone: 'bad', text: 'Suspended' },
};

export default function LicenseAssignmentTab(p: TabProps) {
  const { features } = useCompanyFeatures();
  const visible = resourceTabsFor(p.s.me.role, Boolean(features?.plan_features?.ai?.IS_SHOW));
  const active = pickSub(p.sub, visible);
  return (
    <div>
      <SubTabs tabs={visible} value={active} onChange={p.setSub} />
      {active === 'people' ? <People {...p} /> : null}
      {active === 'inventory' ? <Inventory {...p} /> : null}
      <Suspense fallback={<div className="p-4 text-sm text-gray-500">Loading…</div>}>
        {active === 'numbers' ? <NumbersResource {...p} /> : null}
        {active === 'storage' ? <StorageResource {...p} /> : null}
        {active === 'ai' ? <AiResource {...p} /> : null}
        {active === 'fax' ? <FaxResource {...p} /> : null}
      </Suspense>
    </div>
  );
}

function People({ s, api, apply, openDialog }: TabProps) {
  const [f, setF] = useState<PeopleFilter>(EMPTY_PEOPLE_FILTER);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const sc = scopeOf(s);
  const seats = scopedSeats(s);
  const c = seatCounts(seats);
  const all = useMemo(() => personRows(s), [s]);
  const rows = filterPersonRows(all, f);
  const without = all.filter((r) => !r.seat && r.person).length;
  const set = <K extends keyof PeopleFilter>(k: K, v: PeopleFilter[K]) => { setF((x) => ({ ...x, [k]: v })); };
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY_PEOPLE_FILTER);
  const groups = s.groups.filter((g) => sc.all || g.locationId === sc.locationId);
  const freeSeat = seats.find((x) => x.status === 'unassigned');

  const call = async (key: string, fn: () => ReturnType<typeof api.resendInvite>) => {
    if (busyKey) return;
    setBusyKey(key);
    try { apply(await fn()); } finally { setBusyKey(null); }
  };

  const isOwner = s.me.role === 'owner';
  const actions = (r: PersonRow) => {
    const seat = r.seat;
    const b = 'whitespace-nowrap';
    if (!seat) {
      return (
        <>
          <Button size="sm" variant="primary" className={b} disabled={!freeSeat || !r.person || busyKey !== null} title={freeSeat ? undefined : 'No available seat. Buy seats first.'}
            onClick={() => freeSeat && r.person && call(`as-${r.key}`, () => api.assignSeat(freeSeat.id, r.person!.id))}>Assign licence</Button>
          {!freeSeat && isOwner && <Button size="sm" variant="secondary" className={b} onClick={() => openDialog({ type: 'buy-seats' })}>Buy seats</Button>}
        </>
      );
    }
    if (seat.status === 'invited') {
      return (
        <>
          <Button size="sm" variant="secondary" className={b} disabled={busyKey !== null} onClick={() => call(`rs-${seat.id}`, () => api.resendInvite(seat.id))}>Resend</Button>
          <Button size="sm" variant="secondary" className={b} disabled={busyKey !== null} onClick={() => call(`ri-${seat.id}`, () => api.revokeInvite(seat.id))}>Revoke invite</Button>
        </>
      );
    }
    const isOwnerSeat = r.person?.role === 'owner';
    return (
      <>
        <Button size="sm" variant="secondary" className={b} disabled={isOwnerSeat || !isOwner} title={isOwnerSeat ? 'Change your own plan in My Plans.' : !isOwner ? 'Only the Account Owner changes plans.' : undefined} onClick={() => openDialog({ type: 'change-person-plan', seatId: seat.id })}>Change plan</Button>
        <Button size="sm" variant="secondary" className={b} disabled={isOwnerSeat} title={isOwnerSeat ? 'The Account Owner keeps their own seat.' : undefined} onClick={() => openDialog({ type: 'revoke-seat', seatId: seat.id })}>Revoke</Button>
        <Button size="sm" variant="secondary" className={b} disabled={isOwnerSeat || busyKey !== null} title={isOwnerSeat ? 'The Account Owner keeps their own seat.' : undefined}
          onClick={() => call(`st-${seat.id}`, () => api.setSeatStatus(seat.id, seat.status === 'suspended' ? 'assigned' : 'suspended'))}>{seat.status === 'suspended' ? 'Reactivate' : 'Suspend'}</Button>
      </>
    );
  };

  const locOf = (r: PersonRow) => s.locations.find((l) => l.id === r.person?.locationId);
  const grpOf = (r: PersonRow) => s.groups.find((g) => g.id === r.person?.groupId);
  const peopleCols: Column<PersonRow>[] = [
    {
      key: 'person', label: 'Person', minWidth: 220, sortValue: (r) => r.name,
      render: (r) => <div className="flex max-w-[240px] items-center gap-3"><Avatar name={r.name} /><div className="min-w-0 break-words"><div className="font-semibold">{r.name}</div><div className="text-xs text-gray-500">{r.email}</div>{r.seat?.status === 'invited' && <div className="text-xs font-medium text-gray-600">Invited {fmtDay(r.seat.boughtAt)}</div>}</div></div>,
    },
    { key: 'role', label: 'Role', width: 140, sortValue: (r) => (r.person ? ROLE_LABEL[r.person.role] : 'Invited'), render: (r) => (r.person ? <Chip>{ROLE_LABEL[r.person.role]}</Chip> : <Chip tone="info">Invited</Chip>) },
    {
      key: 'where', label: 'Location and group', minWidth: 160, sortValue: (r) => locOf(r)?.name ?? null,
      render: (r) => { const grp = grpOf(r); return <><div className="font-medium">{locOf(r)?.name ?? 'No location'}</div>{grp ? <div className="text-xs text-gray-500">{grp.name}</div> : null}</>; },
    },
    {
      key: 'plan', label: 'Plan and status', minWidth: 180, sortValue: (r) => (r.seat ? planName(s, r.seat.planUuid) : null),
      render: (r) => {
        const st = r.seat ? STATUS_CHIP[r.seat.status] : null;
        return (
          <>
            <div>{r.seat ? planName(s, r.seat.planUuid) : <span className="text-gray-500">No licence</span>}</div>
            {r.seat?.scheduled && <div className="text-xs text-amber-700">To {planName(s, r.seat.scheduled.toPlanUuid)} on {fmtDay(r.seat.scheduled.effective)}</div>}
            {st ? <div className="mt-1"><Chip tone={st.tone}>{st.text}</Chip></div> : null}
          </>
        );
      },
    },
    { key: 'actions', label: '', title: 'Actions', align: 'right', minWidth: 260, render: (r) => <div className="flex flex-wrap justify-end gap-1.5">{actions(r)}</div> },
  ];

  return (
    <Card
      title="License Assignment"
    >
      <div className="flex flex-wrap gap-3 p-4">
        <Kpi label="Seats in plan" value={c.purchased} sub={sc.all ? 'organization pool' : 'in your scope'} />
        <Kpi label="Assigned seats" value={c.assigned} sub="accepted, holding a licence" />
        <Kpi label="Pending invitations" value={c.pending} sub="seat reserved" />
        <Kpi label="Available seats" value={c.available} sub={c.available ? 'ready to assign' : 'none left in this pool'} />
        <Kpi label="People without a licence" value={without} sub="in this view" />
        <Kpi label="Utilization" value={`${c.utilisation}%`} sub="of the seats in this view" meter={c.utilisation} />
      </div>
      <div className="flex flex-wrap items-end gap-3 border-y border-gray-100 px-4 py-3">
        <div className="grid gap-1">
          <label htmlFor="la-q" className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Search</label>
          <input id="la-q" className={`${inputCls} min-w-[200px]`} placeholder="Search people" value={f.q} onChange={(e) => set('q', e.target.value)} autoComplete="off" />
        </div>
        <FilterSelect label="Location" id="la-loc" value={f.locationId} onChange={(v) => set('locationId', v)} options={[['all', 'All locations'], ...s.locations.map((l): [string, string] => [l.id, l.name])]} />
        <FilterSelect label="Group" id="la-grp" value={f.groupId} onChange={(v) => set('groupId', v)} options={[['all', 'All groups'], ...groups.map((g): [string, string] => [g.id, g.name])]} />
        <FilterSelect label="Role" id="la-role" value={f.role} onChange={(v) => set('role', v)} options={[['all', 'All roles'], ...Object.entries(ROLE_LABEL)]} />
        <FilterSelect label="Plan" id="la-plan" value={f.planUuid} onChange={(v) => set('planUuid', v)} options={[['all', 'All'], ...s.plans.map((pl): [string, string] => [pl.uuid, pl.plan_name])]} />
        <FilterSelect label="Status" id="la-st" value={f.status} onChange={(v) => set('status', v)} options={[['all', 'All'], ['assigned', 'Assigned'], ['invited', 'Invited'], ['suspended', 'Suspended'], ['none', 'No licence']]} />
        <Button variant="link" disabled={!dirty} onClick={() => setF(EMPTY_PEOPLE_FILTER)}>Clear filters</Button>
      </div>
      <DataTable label="People and licences" columns={peopleCols} rows={rows} rowKey={(r) => r.key} noun={['person', 'people']} empty={<><div className="font-semibold text-gray-800">No person matches</div>Change the filters or search.</>} />
    </Card>
  );
}

export function Inventory({ s, openDialog }: TabProps) {
  const seats = scopedSeats(s);
  const order = (uuid: string) => s.plans.findIndex((x) => x.uuid === uuid);
  const rows = inventoryByPlan(s, seats).sort((x, y) => order(x.plan.uuid) - order(y.plan.uuid));
  const owner = scopeOf(s).role === 'owner';
  const mainUuid = s.subscription?.mainPlanUuid;
  type Row = (typeof rows)[number];
  const monthly = (r: Row) => (r.periodCents === null ? null : r.periodCents);
  const pct = (r: Row) => (r.purchased ? Math.round(((r.assigned + r.pending) / r.purchased) * 100) : 0);
  const num = (key: 'purchased' | 'assigned' | 'pending' | 'available', label: string): Column<Row> => ({ key, label, align: 'right', width: 130, sortValue: (r) => r[key], render: (r) => r[key] });
  const cols: Column<Row>[] = [
    {
      key: 'plan', label: 'Plan', minWidth: 200, sortValue: (r) => r.plan.plan_name,
      render: (r) => <><div className="font-semibold">{r.plan.plan_name}</div>{s.showPrices && monthly(r) !== null ? <div className="text-xs text-gray-500">{money(monthly(r)!)}/user/{s.subscription?.cycle === 'YEARLY' ? 'yr' : 'mo'}</div> : null}</>,
    },
    { ...num('purchased', 'Purchased'), render: (r) => <>{r.purchased}{r.plan.uuid === mainUuid ? <div className="text-xs text-gray-500">incl. your seat</div> : null}</> },
    num('assigned', 'Assigned'),
    num('pending', 'Pending invitations'),
    num('available', 'Available'),
    { key: 'utilization', label: 'Utilization', align: 'right', width: 120, sortValue: pct, render: (r) => `${pct(r)}%` },
    { key: 'can', label: 'Can be assigned', width: 180, sortValue: (r) => r.available, render: (r) => (r.available > 0 ? <Chip tone="good">Yes, {r.available} free</Chip> : <Chip>No, all assigned</Chip>) },
  ];
  return (
    <Card title="Seats by plan" right={owner ? <Button variant="primary" onClick={() => openDialog({ type: 'buy-seats' })}>Buy seats</Button> : undefined}>
      <DataTable label="Licence inventory" columns={cols} rows={rows} rowKey={(r) => r.plan.uuid} noun={['plan', 'plans']} empty={<div className="font-semibold text-gray-800">No licences yet</div>} />
      <p className="flex gap-2 border-t border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-600">One seat per person, each with its own plan, in any product line. Inviting someone uses a free seat of the chosen plan, or buys one, paid the way set in Billing.</p>
    </Card>
  );
}
