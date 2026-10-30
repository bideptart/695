/* Licensing › Locations: the locations in the caller's scope, with the seats
   working in each, a detail view and Edit / Deactivate. Locations are added under Company. */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import {
  EMPTY_LOCATION_FILTER,
  filterLocations,
  inventoryByPlan,
  locationRows,
  scopeOf,
  scopedSeats,
  type LocationFilter,
  type LocationRow,
} from '@/lib/licensing/scope';
import { locationSubscription, type LocationSubRow } from '@/lib/licensing/location-subscription';
import { billOf, mainPlan } from '@/lib/licensing/view';
import type { TabProps } from '../tab-props';
import { Avatar, Card, Chip, FilterSelect, KpiRow, Kpi, Note, fmtDay, inputCls, money, plural } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

export const subTabs: { id: string; label: string }[] = [];

export default function LocationsTab({ s, api, apply, go, openDialog }: TabProps) {
  const navigate = useNavigate();
  const [f, setF] = useState<LocationFilter>(EMPTY_LOCATION_FILTER);
  const [openId, setOpenId] = useState<string | null>(null);
  const sc = scopeOf(s);
  const all = locationRows(s);
  const rows = filterLocations(all, f);
  const detail = openId ? all.find((r) => r.location.id === openId) : null;
  const owner = sc.role === 'owner';
  const canManage = owner;
  const set = <K extends keyof LocationFilter>(k: K, v: LocationFilter[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY_LOCATION_FILTER);
  const regions = Array.from(new Set(all.map((r) => r.location.region)));

  const seats = scopedSeats(s);
  const inv = inventoryByPlan(s, seats);
  const used = inv.reduce((n, r) => n + r.assigned + r.pending, 0);
  const bought = inv.reduce((n, r) => n + r.purchased, 0);
  /* The whole organization's bill (seats, free seats and add-ons), as on the guide; each row below is that location's seats only. */
  const totalMonthly = s.showPrices && owner ? billOf(s).totalCents : s.showPrices ? all.reduce((n, r) => n + (r.monthlyCents ?? 0), 0) : null;
  const main = mainPlan(s);

  const cols: Column<LocationRow>[] = [
    {
      key: 'location', label: 'Location', minWidth: 220,
      render: ({ location: l }) => <div className="flex items-center gap-3"><Avatar name={l.name} /><div><div className="font-semibold">{l.name}</div><div className="text-xs text-gray-500">{l.address}</div></div></div>,
    },
    { key: 'admin', label: 'Location Admin', minWidth: 180, render: (r) => (r.admin ? <><div className="font-medium">{r.admin.name}</div><div className="text-xs text-gray-500">{r.admin.email}</div></> : <span className="text-xs text-gray-500">None assigned</span>) },
    { key: 'seats', label: 'Seats used here', align: 'right', width: 140, render: (r) => r.seatsHere },
    ...(s.showPrices ? [{ key: 'cost', label: 'Monthly estimate', align: 'right', width: 150, render: (r) => <>{money(r.monthlyCents)}<div className="text-xs text-gray-500">{plural(r.seatsHere, 'seat')} here</div></> } satisfies Column<LocationRow>] : []),
    {
      key: 'status', label: 'Status and renewal', width: 170,
      render: ({ location: l }) => <><Chip tone={l.active ? 'good' : 'mute'}>{l.active ? 'Active' : 'Deactivated'}</Chip><div className="text-xs text-gray-500">{l.active && s.subscription ? `Renews ${fmtDay(s.subscription.renewal)}` : 'Deactivated'}</div></>,
    },
    {
      key: 'actions', label: '', title: 'Actions', align: 'right', width: 150,
      render: ({ location: l }) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setOpenId(l.id)}>View</Button>
          <Button size="sm" variant="secondary" disabled={!canManage} title={canManage ? undefined : 'Only the Account Owner edits locations.'} onClick={() => openDialog({ type: 'edit-location', locationId: l.id })}>Edit</Button>
        </div>
      ),
    },
  ];

  if (detail) return <Detail row={detail} {...{ s, api, apply, go, openDialog }} back={() => setOpenId(null)} canManage={canManage} />;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-3">
        <Kpi label="Locations" value={all.filter((r) => r.location.active).length} sub={`${all.length} in total · ${owner ? 'all locations' : 'your location'}`} />
        <Kpi label="Subscription" value="Shared" sub="one subscription, a plan per person" />
        <Kpi label="Seats in plan · used" value={`${bought} · ${used}`} sub="in this view" />
        {totalMonthly !== null && <Kpi label="Monthly estimate" value={money(totalMonthly)} sub={owner ? 'organization total. Shared pools are counted once.' : 'seats working in these locations'} />}
        {owner && <Kpi label="Subscription records" value={s.subscription ? 1 : 0} sub="one organization subscription" />}
      </div>

      <Card title="Locations">
        <div className="flex flex-wrap items-end gap-3 border-b border-gray-100 px-4 py-3">
          <div className="grid gap-1">
            <label htmlFor="loc-q" className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Search</label>
            <input id="loc-q" className={`${inputCls} min-w-[220px]`} placeholder="Search locations" value={f.q} onChange={(e) => set('q', e.target.value)} autoComplete="off" />
          </div>
          <FilterSelect label="Status" id="loc-status" value={f.status} onChange={(v) => set('status', v as LocationFilter['status'])} options={[['all', 'All'], ['active', 'Active'], ['deactivated', 'Deactivated']]} />
          <FilterSelect label="Region" id="loc-region" value={f.region} onChange={(v) => set('region', v)} options={[['all', 'All'], ...regions.map((r): [string, string] => [r, r])]} />
          <FilterSelect label="Sort by" id="loc-sort" value={f.sort} onChange={(v) => set('sort', v as LocationFilter['sort'])} options={[['name', 'Name'], ['seats', 'Seats'], ...(s.showPrices ? ([['cost', 'Monthly estimate']] as [string, string][]) : []), ['status', 'Status']]} />
          <FilterSelect label="Order" id="loc-dir" value={f.dir} onChange={(v) => set('dir', v as LocationFilter['dir'])} options={[['asc', 'Ascending'], ['desc', 'Descending']]} />
          <Button variant="link" disabled={!dirty} onClick={() => setF(EMPTY_LOCATION_FILTER)}>Clear filters</Button>
        </div>
        <DataTable label="Locations" columns={cols} rows={rows} rowKey={(r) => r.location.id} noun={['location', 'locations']} empty={all.length === 0 ? <><div className="font-semibold text-gray-800">Locations are added under Company.</div><Button variant="secondary" className="mt-2" onClick={() => navigate('/admin-settings/company/location-management')}>Open Company locations</Button></> : <><div className="font-semibold text-gray-800">No location matches</div>Change the filters or search.</>} />
        <div className="border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
          {owner && main ? <>{main.plan_name} plan: <b>{bought} seats</b> ({used} used, {Math.max(0, bought - used)} available). </> : null}
          Seats are bought per person when people are invited, wherever they work{owner ? '; your own Account Owner seat is one of them' : ''}. {owner ? '' : 'You see only your own location. '}
          {owner && totalMonthly !== null ? <>Organization total: {money(totalMonthly)} a month. </> : null}
          Renewal is one day for the whole organization.
        </div>
      </Card>
    </div>
  );
}

function Detail({ row, s, go, openDialog, back, canManage }: Omit<TabProps, 'sub' | 'setSub'> & { row: LocationRow; back: () => void; canManage: boolean }) {
  const l = row.location;
  const groups = s.groups.filter((g) => g.locationId === l.id);
  const people = s.people.filter((p) => p.locationId === l.id);
  const peopleIn = (groupId: string) => people.filter((p) => p.groupId === groupId).length;
  const subRows = locationSubscription(s, l);
  const history = s.activity.filter((a) => `${a.action} ${a.detail}`.toLowerCase().includes(l.name.toLowerCase()));
  const fact = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-4 border-t border-gray-100 py-2 first:border-0 text-sm"><span className="text-gray-500">{k}</span><span className="text-right font-medium">{v}</span></div>
  );
  return (
    <div className="grid gap-4">
      <Card bodyClass="flex flex-wrap items-center gap-3 p-4">
        <Avatar name={l.name} />
        <div className="mr-auto"><h2 className="text-lg font-semibold">{l.name}</h2><Chip tone={l.active ? 'good' : 'mute'}>{l.active ? 'Active' : 'Deactivated'}</Chip></div>
        <Button variant="secondary" onClick={back}>‹ All locations</Button>
        <Button variant="secondary" disabled={!canManage} title={canManage ? undefined : 'Only the Account Owner edits locations.'} onClick={() => openDialog({ type: 'edit-location', locationId: l.id })}>Edit</Button>
        <Button variant="secondary" onClick={() => go('license-assignment')}>Manage Users</Button>
      </Card>
      <KpiRow>
        <Kpi label="Seats used here" value={row.seatsHere} sub="licensed people in this location" />
        <Kpi label="Pending invitations" value={row.counts.pending} sub="seat reserved" />
        <Kpi label="People" value={people.length} sub="in this location" />
        {row.monthlyCents !== null && <Kpi label="Monthly estimate" value={money(row.monthlyCents)} sub="per month" />}
        <Kpi label="Renewal" value={l.active ? fmtDay(s.subscription?.renewal) : 'Not renewing'} sub="shared by every seat" />
      </KpiRow>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Location" bodyClass="px-4 py-2">
          {fact('Address', l.address)}
          {fact('Region', l.region)}
          {fact('Time zone', l.timezone)}
          {fact('Location Admin', row.admin ? `${row.admin.name} (${row.admin.email})` : 'None assigned')}
        </Card>
        <Card title="Subscription" right={<span className="text-xs text-gray-500">Seats of the people working in {l.name}, by plan</span>}>
          <DataTable
            label="Subscription"
            rows={subRows}
            rowKey={(r) => r.planUuid}
            noun={['plan', 'plans']}
            empty={<><div className="font-semibold text-gray-800">No seats in this location yet</div>Seats appear here when people working in {l.name} hold a licence. The subscription is shared by the whole organization.</>}
            columns={[
              { key: 'plan', label: 'Plan', minWidth: 160, sortValue: (r) => r.planName, render: (r) => <span className="font-semibold">{r.planName}</span> },
              { key: 'seats', label: 'Seats used here', align: 'right', width: 130, sortValue: (r) => r.seats, render: (r) => r.seats },
              { key: 'holders', label: 'Held by', minWidth: 220, render: (r) => <span className="text-sm">{r.holders.slice(0, 4).join(', ')}{r.holders.length > 4 ? ` and ${r.holders.length - 4} more` : ''}</span> },
              ...(s.showPrices ? [{ key: 'cost', label: 'Monthly estimate', align: 'right', width: 150, sortValue: (r: LocationSubRow) => r.monthlyCents ?? 0, render: (r: LocationSubRow) => money(r.monthlyCents) } satisfies Column<LocationSubRow>] : []),
              { key: 'status', label: 'Status and renewal', width: 190, render: (r) => <><Chip tone={!l.active ? 'mute' : r.suspended ? 'warn' : 'good'}>{!l.active ? 'Deactivated' : r.suspended ? `${r.suspended} suspended` : r.pending ? `${r.pending} invited` : 'Active'}</Chip><div className="text-xs text-gray-500">{l.active && s.subscription ? `Renews ${fmtDay(s.subscription.renewal)}` : 'Not renewing'}</div></> },
            ]}
          />
        </Card>
      </div>
      <Card title="Groups">
        <DataTable
          label="Groups"
          rows={groups}
          rowKey={(g) => g.id}
          noun={['group', 'groups']}
          empty={<div className="font-semibold text-gray-800">No groups yet</div>}
          columns={[
            { key: 'name', label: 'Group', sortValue: (g) => g.name, render: (g) => g.name },
            { key: 'people', label: 'People', align: 'right', width: 110, sortValue: (g) => peopleIn(g.id), render: (g) => peopleIn(g.id) },
          ]}
        />
      </Card>
      {!l.active && <Note tone="warn">This location is deactivated. Reactivate it from Edit to use it again.</Note>}
      <Card title="Audit history" right={<span className="text-xs text-gray-500">Creation, admin changes, deactivation</span>}>
        <DataTable
          label="Audit history"
          rows={history}
          rowKey={(a) => a.id}
          noun={['entry', 'entries']}
          empty={<div className="font-semibold text-gray-800">Nothing recorded for this location yet</div>}
          columns={[
            { key: 'when', label: 'When', width: 130, sortValue: (a) => a.at, className: 'whitespace-nowrap', render: (a) => fmtDay(a.at) },
            { key: 'by', label: 'By', width: 180, sortValue: (a) => a.actor, render: (a) => a.actor },
            { key: 'what', label: 'What', minWidth: 240, render: (a) => `${a.action}. ${a.detail}` },
          ]}
        />
      </Card>
    </div>
  );
}
