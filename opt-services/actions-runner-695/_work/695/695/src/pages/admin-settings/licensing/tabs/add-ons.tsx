/* Licensing › Add-ons: what the catalogue offers with the owner's main plan, what
   is bought and assigned, and who uses which add-on. Only add-ons that exist in
   the catalogue appear; a Contact Sales row is never buyable here. */

import { addonAccess } from '@/lib/licensing/addon-access';
import { Ban } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { addonRows, planName, scopeOf, whoUsesAddons, type AddonRow } from '@/lib/licensing/scope';
import type { TabProps } from '../tab-props';
import { Card, Chip, Avatar, money } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

export const subTabs: { id: string; label: string }[] = [];

const PER: Record<string, string> = { user: 'per user', number: 'per number', account: 'per account' };

export default function AddOnsTab({ s, openDialog }: TabProps) {
  const sc = scopeOf(s);
  const owner = sc.role === 'owner';
  const access = addonAccess(sc.role);
  const { open, closed } = addonRows(s);
  const mainName = planName(s, s.subscription?.mainPlanUuid);
  const rows = sc.role === 'agent' ? open.filter((r) => r.held?.assignedPersonIds.includes(s.me.personId)) : open;
  const users = whoUsesAddons(s).filter((u) => sc.role !== 'agent' || u.person.id === s.me.personId);
  const name = (id: string) => s.addonCatalogue.find((a) => a.id === id)?.name ?? id;

  const status = (r: AddonRow) => {
    if (r.availability === 'contact_sales') return <Chip tone="info">Contact Sales</Chip>;
    if (r.availability === 'included') return <Chip tone="good">Included</Chip>;
    return r.held ? <Chip tone="good">Active</Chip> : <Chip>Not bought</Chip>;
  };

  const locName = (id: string | null | undefined) => s.locations.find((l) => l.id === id)?.name ?? '';
  const addonCols: Column<AddonRow>[] = [
    { key: 'name', label: 'Add-on', minWidth: 220, sortValue: (r) => r.item.name, render: ({ item }) => <><div className="font-semibold">{item.name}</div><div className="max-w-[260px] text-xs text-gray-500">{item.description}</div></> },
    ...(s.showPrices
      ? [{
          key: 'price', label: 'Price', align: 'right', width: 150,
          sortValue: (r) => (r.availability === 'included' ? 0 : r.unitCents),
          render: (r) => (r.unitCents === null ? <span className="text-gray-600">Contact Sales</span> : r.availability === 'included' ? 'Included' : <><b>{money(r.unitCents)}</b> <div className="text-xs text-gray-500">{PER[r.item.per]}</div></>),
        } satisfies Column<AddonRow>]
      : []),
    { key: 'billing', label: 'Billing', width: 170, sortValue: (r) => PER[r.item.per], render: (r) => `Monthly, ${PER[r.item.per]}` },
    { key: 'purchased', label: 'Purchased', align: 'right', width: 110, sortValue: (r) => r.held?.qty ?? 0, render: (r) => r.held?.qty ?? 0 },
    {
      key: 'assigned', label: 'Assigned', align: 'right', width: 110, sortValue: (r) => r.assigned,
      render: (r) => <>{r.assigned}{r.assigned > 0 && access.canSeeHolders && <div><Button variant="link" size="sm" className="h-auto min-h-0 p-0" onClick={() => openDialog({ type: 'see-people', addonId: r.item.id })}>See people</Button></div>}</>,
    },
    { key: 'status', label: 'Status', width: 130, sortValue: (r) => (r.availability === 'contact_sales' ? 'Contact Sales' : r.availability === 'included' ? 'Included' : r.held ? 'Active' : 'Not bought'), render: status },
    {
      key: 'actions', label: '', title: 'Actions', align: 'right', minWidth: 230,
      render: (r) => {
        const { item, held } = r;
        const buyable = r.availability === 'ok' && owner;
        return (
          <div className="flex justify-end gap-1.5">
            {owner && (
              <Button size="sm" variant="primary" disabled={!buyable} title={r.availability === 'contact_sales' ? 'Sold by Sales. Contact Sales to add it.' : r.availability === 'included' ? 'Already included in your plan.' : undefined} onClick={() => openDialog({ type: 'buy-addon', addonId: item.id })}>
                {held ? 'Change quantity' : 'Buy'}
              </Button>
            )}
            {access.canAssign && item.per === 'user' && (
              <Button size="sm" variant="secondary" disabled={!held} title={held ? undefined : 'Buy it first.'} onClick={() => openDialog({ type: 'assign-addon', addonId: item.id })}>Assign people</Button>
            )}
          </div>
        );
      },
    },
  ];
  const hasActions = access.canBuy || access.canAssign;
  const shownAddonCols = addonCols.filter((c) => {
    if (c.key === 'actions') return hasActions;
    if (!access.canSeePool) return c.key === 'name' || c.key === 'status';
    return true;
  });
  type User = (typeof users)[number];
  const userCols: Column<User>[] = [
    { key: 'person', label: 'Person', minWidth: 220, sortValue: (u) => u.person.name, render: (u) => <div className="flex items-center gap-3"><Avatar name={u.person.name} /><div><div className="font-semibold">{u.person.name}</div><div className="text-xs text-gray-500">{u.person.email}</div></div></div> },
    { key: 'where', label: 'Where', minWidth: 150, sortValue: (u) => locName(u.person.locationId) || null, render: (u) => <>{locName(u.person.locationId) || '—'}<div className="text-xs text-gray-500">{s.groups.find((g) => g.id === u.person.groupId)?.name}</div></> },
    { key: 'plan', label: 'Plan', minWidth: 140, sortValue: (u) => (u.seat ? planName(s, u.seat.planUuid) : null), render: (u) => (u.seat ? planName(s, u.seat.planUuid) : '—') },
    { key: 'addons', label: 'Add-ons', minWidth: 200, sortValue: (u) => u.addonIds.length, render: (u) => <div className="flex flex-wrap gap-1">{u.addonIds.map((id) => <Chip key={id} tone="info">{name(id)}</Chip>)}</div> },
  ];

  return (
    <div className="grid gap-4">
      <Card title={`Add-ons available with ${mainName}`}>
        <DataTable label="Add-ons available" columns={shownAddonCols} rows={rows} rowKey={(r) => r.item.id} noun={['add-on', 'add-ons']} empty={<div className="font-semibold text-gray-800">No add-ons to show</div>} />
      </Card>

      {access.canSeeHolders && (
        <Card title="Who uses which add-on" right={<span className="text-xs text-gray-500">{users.length} {users.length === 1 ? 'person' : 'people'}</span>}>
        <DataTable label="Who uses which add-on" columns={userCols} rows={users} rowKey={(u) => u.person.id} noun={['person', 'people']} search={{ placeholder: 'Search people or add-ons', text: (u) => `${u.person.name} ${u.person.email} ${locName(u.person.locationId)} ${u.addonIds.map(name).join(' ')}` }} empty={<div className="font-semibold text-gray-800">No one has an add-on yet</div>} />
        </Card>
      )}

      {closed.length > 0 && (
        <details className="rounded-xl border border-gray-200 bg-white shadow-xs">
          <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold"><Ban className="size-4 text-gray-500" /> Not available with {mainName} ({closed.length})</summary>
          <ul className="divide-y divide-gray-100 border-t border-gray-100">
            {closed.map((r) => (
              <li key={r.item.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div><div className="font-medium">{r.item.name}</div><div className="text-xs text-gray-500">{r.availability === 'not_on_sale' ? (r.item.reason ?? 'Not on sale right now.') : `Not offered with ${mainName}.`}</div></div>
                <Chip>Closed</Chip>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
