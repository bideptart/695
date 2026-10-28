/* Licensing › Locations: the locations in the caller's scope, with the seats
   working in each, a detail view and Add / Edit / Deactivate. */

import { useState } from 'react';
import { Plus } from 'lucide-react';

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
import { billOf, mainPlan } from '@/lib/licensing/view';
import type { TabProps } from '../tab-props';
import { Avatar, Card, Chip, Empty, FilterSelect, KpiRow, Kpi, Note, Tbl, fmtDay, inputCls, money, plural, td, tdr, th, thr } from '../parts-b/kit';

export const subTabs: { id: string; label: string }[] = [];

export default function LocationsTab({ s, api, apply, go, openDialog }: TabProps) {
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

      <Card
        title="Locations"
        right={
          <Button variant="primary" onClick={() => openDialog({ type: 'add-location' })} disabled={!canManage} title={canManage ? undefined : 'Only the Account Owner adds locations.'}>
            <Plus className="size-4" /> Add Location
          </Button>
        }
      >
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
        <Tbl>
          <thead>
            <tr>
              <th className={th}>Location</th>
              <th className={th}>Location Admin</th>
              <th className={thr}>Seats used here</th>
              {s.showPrices && <th className={thr}>Monthly estimate</th>}
              <th className={th}>Status and renewal</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={6}><Empty title="No location matches">Change the filters or search.</Empty></td></tr>
            )}
            {rows.map((r) => {
              const l = r.location;
              return (
                <tr key={l.id}>
                  <td className={td}>
                    <div className="flex items-center gap-3">
                      <Avatar name={l.name} />
                      <div><div className="font-semibold">{l.name}</div><div className="text-xs text-gray-500">{l.address}</div></div>
                    </div>
                  </td>
                  <td className={td}>{r.admin ? <><div className="font-medium">{r.admin.name}</div><div className="text-xs text-gray-500">{r.admin.email}</div></> : <span className="text-xs text-gray-500">None assigned</span>}</td>
                  <td className={tdr}>{r.seatsHere}</td>
                  {s.showPrices && <td className={tdr}>{money(r.monthlyCents)}<div className="text-xs text-gray-500">{plural(r.seatsHere, 'seat')} here</div></td>}
                  <td className={td}>
                    <Chip tone={l.active ? 'good' : 'mute'}>{l.active ? 'Active' : 'Deactivated'}</Chip>
                    <div className="text-xs text-gray-500">{l.active && s.subscription ? `Renews ${fmtDay(s.subscription.renewal)}` : 'Deactivated'}</div>
                  </td>
                  <td className={td}>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => setOpenId(l.id)}>View</Button>
                      <Button size="sm" variant="secondary" disabled={!canManage} title={canManage ? undefined : 'Only the Account Owner edits locations.'} onClick={() => openDialog({ type: 'edit-location', locationId: l.id })}>Edit</Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Tbl>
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
        <Card title="Groups">
          <Tbl>
            <thead><tr><th className={th}>Group</th><th className={thr}>People</th></tr></thead>
            <tbody>
              {groups.length === 0 && <tr><td colSpan={2}><Empty title="No groups yet" /></td></tr>}
              {groups.map((g) => <tr key={g.id}><td className={td}>{g.name}</td><td className={tdr}>{people.filter((p) => p.groupId === g.id).length}</td></tr>)}
            </tbody>
          </Tbl>
        </Card>
      </div>
      {!l.active && <Note tone="warn">This location is deactivated. Reactivate it from Edit to use it again.</Note>}
      <Card title="Audit history" right={<span className="text-xs text-gray-500">Creation, admin changes, deactivation</span>}>
        <Tbl>
          <thead><tr><th className={th}>When</th><th className={th}>By</th><th className={th}>What</th></tr></thead>
          <tbody>
            {history.length === 0 && <tr><td colSpan={3}><Empty title="Nothing recorded for this location yet" /></td></tr>}
            {history.map((a) => <tr key={a.id}><td className={td}>{fmtDay(a.at)}</td><td className={td}>{a.actor}</td><td className={td}>{a.action}. {a.detail}</td></tr>)}
          </tbody>
        </Tbl>
      </Card>
    </div>
  );
}
