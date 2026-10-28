/* Licensing › License Assignment: People and licences (one row per person with
   the actions their seat allows) and Licence inventory per plan. */

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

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
import type { Person, Seat } from '@/lib/licensing/types';
import type { TabProps } from '../tab-props';
import { Avatar, Card, Chip, Empty, FilterSelect, Kpi, SubTabs, Tbl, fmtDay, inputCls, money, pickSub, td, tdr, th, thr } from '../parts-b/kit';

export const subTabs = [
  { id: 'people', label: 'People and licences' },
  { id: 'inventory', label: 'Licence inventory' },
];

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', location_admin: 'Location Admin', group_admin: 'Group Admin', agent: 'Agent' };
const PAGE = 10;

const STATUS_CHIP: Record<Seat['status'], { tone: 'good' | 'warn' | 'bad' | 'mute'; text: string }> = {
  assigned: { tone: 'good', text: 'Assigned' },
  invited: { tone: 'warn', text: 'Invited' },
  unassigned: { tone: 'mute', text: 'Available' },
  revoked: { tone: 'bad', text: 'Revoked' },
  suspended: { tone: 'bad', text: 'Suspended' },
};

export default function LicenseAssignmentTab(p: TabProps) {
  const active = pickSub(p.sub, subTabs);
  return (
    <div>
      <SubTabs tabs={subTabs} value={active} onChange={p.setSub} />
      {active === 'people' ? <People {...p} /> : <Inventory {...p} />}
    </div>
  );
}

function People({ s, api, apply, openDialog }: TabProps) {
  const [f, setF] = useState<PeopleFilter>(EMPTY_PEOPLE_FILTER);
  const [limit, setLimit] = useState(PAGE);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const sc = scopeOf(s);
  const seats = scopedSeats(s);
  const c = seatCounts(seats);
  const all = useMemo(() => personRows(s), [s]);
  const rows = filterPersonRows(all, f);
  const shown = rows.slice(0, limit);
  const without = all.filter((r) => !r.seat && r.person).length;
  const set = <K extends keyof PeopleFilter>(k: K, v: PeopleFilter[K]) => { setF((x) => ({ ...x, [k]: v })); setLimit(PAGE); };
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY_PEOPLE_FILTER);
  const groups = s.groups.filter((g) => sc.all || g.locationId === sc.locationId);
  const freeSeat = seats.find((x) => x.status === 'unassigned');

  const call = async (key: string, fn: () => ReturnType<typeof api.resendInvite>) => {
    if (busyKey) return;
    setBusyKey(key);
    try { apply(await fn()); } finally { setBusyKey(null); }
  };

  const actions = (r: PersonRow) => {
    const seat = r.seat;
    const b = 'whitespace-nowrap';
    if (!seat) {
      return (
        <>
          <Button size="sm" variant="primary" className={b} disabled={!freeSeat || !r.person || busyKey !== null} title={freeSeat ? undefined : 'No available seat. Buy seats first.'}
            onClick={() => freeSeat && r.person && call(`as-${r.key}`, () => api.assignSeat(freeSeat.id, r.person!.id))}>Assign licence</Button>
          {!freeSeat && <Button size="sm" variant="secondary" className={b} onClick={() => openDialog({ type: 'buy-seats' })}>Buy seats</Button>}
        </>
      );
    }
    if (seat.status === 'invited') {
      return (
        <>
          <Button size="sm" variant="secondary" className={b} disabled={busyKey !== null} onClick={() => call(`rs-${seat.id}`, () => api.resendInvite(seat.id))}>Resend</Button>
          <Button size="sm" variant="secondary" className={b} disabled={busyKey !== null} onClick={() => call(`ri-${seat.id}`, () => api.revokeInvite(seat.id))}>Revoke invite</Button>
          <Button size="sm" variant="link" className={b} disabled={busyKey !== null} onClick={() => call(`ac-${seat.id}`, () => api.acceptInvite(seat.id))}>Accept (simulated)</Button>
        </>
      );
    }
    const isOwnerSeat = r.person?.role === 'owner';
    return (
      <>
        <Button size="sm" variant="secondary" className={b} onClick={() => openDialog({ type: 'reassign-seat', seatId: seat.id })}>Reassign</Button>
        <Button size="sm" variant="secondary" className={b} disabled={isOwnerSeat} title={isOwnerSeat ? 'Change your own plan in My Plans.' : undefined} onClick={() => openDialog({ type: 'change-person-plan', seatId: seat.id })}>Change plan</Button>
        <Button size="sm" variant="secondary" className={b} disabled={isOwnerSeat} title={isOwnerSeat ? 'The Account Owner keeps their own seat.' : undefined} onClick={() => openDialog({ type: 'revoke-seat', seatId: seat.id })}>Revoke</Button>
        <Button size="sm" variant="secondary" className={b} disabled={isOwnerSeat || busyKey !== null} title={isOwnerSeat ? 'The Account Owner keeps their own seat.' : undefined}
          onClick={() => call(`st-${seat.id}`, () => api.setSeatStatus(seat.id, seat.status === 'suspended' ? 'assigned' : 'suspended'))}>{seat.status === 'suspended' ? 'Reactivate' : 'Suspend'}</Button>
        {r.person && !isOwnerSeat && (
          <select aria-label={`Role of ${r.person.name}`} className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold" value={r.person.role} disabled={busyKey !== null}
            onChange={(e) => call(`ro-${r.person!.id}`, () => api.setPersonRole(r.person!.id, e.target.value as Person['role']))}>
            <option value="agent">Agent</option>
            <option value="group_admin">Group Admin</option>
            {s.me.role === 'owner' && <option value="location_admin">Location Admin</option>}
          </select>
        )}
      </>
    );
  };

  return (
    <Card
      title="License Assignment"
      right={<Button variant="primary" onClick={() => openDialog({ type: 'invite' })}><Plus className="size-4" /> Invite people</Button>}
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
        <Button variant="link" disabled={!dirty} onClick={() => { setF(EMPTY_PEOPLE_FILTER); setLimit(PAGE); }}>Clear filters</Button>
      </div>
      <Tbl>
        <thead>
          <tr><th className={th}>Person</th><th className={th}>Role</th><th className={th}>Location and group</th><th className={th}>Plan and status</th><th className={th} /></tr>
        </thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={5}><Empty title="No person matches">Change the filters or search.</Empty></td></tr>}
          {shown.map((r) => {
            const st = r.seat ? STATUS_CHIP[r.seat.status] : null;
            const loc = s.locations.find((l) => l.id === r.person?.locationId);
            const grp = s.groups.find((g) => g.id === r.person?.groupId);
            return (
              <tr key={r.key}>
                <td className={td}>
                  <div className="flex max-w-[190px] items-center gap-3"><Avatar name={r.name} /><div className="min-w-0 break-words"><div className="font-semibold">{r.name}</div><div className="text-xs text-gray-500">{r.email}</div>{r.seat?.status === 'invited' && <div className="text-xs font-medium text-gray-600">Invited {fmtDay(r.seat.boughtAt)}</div>}</div></div>
                </td>
                <td className={td}>{r.person ? <Chip>{ROLE_LABEL[r.person.role]}</Chip> : <Chip tone="info">Invited</Chip>}</td>
                <td className={td}>
                  <div className="font-medium">{loc?.name ?? 'No location'}</div>
                  {grp ? <div className="text-xs text-gray-500">{grp.name}</div> : null}
                </td>
                <td className={td}>
                  <div>{r.seat ? planName(s, r.seat.planUuid) : <span className="text-gray-500">No licence</span>}</div>
                  {r.seat?.scheduled && <div className="text-xs text-amber-700">To {planName(s, r.seat.scheduled.toPlanUuid)} on {fmtDay(r.seat.scheduled.effective)}</div>}
                  {st ? <div className="mt-1"><Chip tone={st.tone}>{st.text}</Chip></div> : null}
                </td>
                <td className={`${td} min-w-[250px]`}><div className="flex flex-wrap justify-end gap-1.5">{actions(r)}</div></td>
              </tr>
            );
          })}
        </tbody>
      </Tbl>
      <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
        <span>Showing {shown.length} of {rows.length}</span>
        {rows.length > shown.length && <Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, rows.length - shown.length)} more</Button>}
      </div>
    </Card>
  );
}

export function Inventory({ s, openDialog }: TabProps) {
  const seats = scopedSeats(s);
  const order = (uuid: string) => s.plans.findIndex((x) => x.uuid === uuid);
  const rows = inventoryByPlan(s, seats).sort((x, y) => order(x.plan.uuid) - order(y.plan.uuid));
  const owner = scopeOf(s).role === 'owner';
  const mainUuid = s.subscription?.mainPlanUuid;
  const monthly = (r: (typeof rows)[number]) => (r.periodCents === null ? null : r.periodCents);
  return (
    <Card title="Seats by plan" right={owner ? <Button variant="primary" onClick={() => openDialog({ type: 'buy-seats' })}>Buy seats</Button> : undefined}>
      <Tbl>
        <thead>
          <tr>
            <th className={th}>Plan</th>
            <th className={thr}>Purchased</th><th className={thr}>Assigned</th><th className={thr}>Pending invitations</th><th className={thr}>Available</th><th className={thr}>Utilization</th><th className={th}>Can be assigned</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={7}><Empty title="No licences yet" /></td></tr>}
          {rows.map((r) => {
            const pct = r.purchased ? Math.round(((r.assigned + r.pending) / r.purchased) * 100) : 0;
            return (
              <tr key={r.plan.uuid}>
                <td className={td}>
                  <div className="font-semibold">{r.plan.plan_name}</div>
                  {s.showPrices && monthly(r) !== null ? <div className="text-xs text-gray-500">{money(monthly(r)!)}/user/{s.subscription?.cycle === 'YEARLY' ? 'yr' : 'mo'}</div> : null}
                </td>
                <td className={tdr}>{r.purchased}{r.plan.uuid === mainUuid ? <div className="text-xs text-gray-500">incl. your seat</div> : null}</td>
                <td className={tdr}>{r.assigned}</td><td className={tdr}>{r.pending}</td><td className={tdr}>{r.available}</td>
                <td className={tdr}>{pct}%</td>
                <td className={td}>{r.available > 0 ? <Chip tone="good">Yes, {r.available} free</Chip> : <Chip>No, all assigned</Chip>}</td>
              </tr>
            );
          })}
        </tbody>
      </Tbl>
      <p className="flex gap-2 border-t border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-600">One seat per person, each with its own plan, in any product line. Inviting someone uses a free seat of the chosen plan, or buys one, paid the way set in Billing.</p>
    </Card>
  );
}
