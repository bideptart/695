/* Licensing › Add-ons: what the catalogue offers with the owner's main plan, what
   is bought and assigned, and who uses which add-on. Only add-ons that exist in
   the catalogue appear; a Contact Sales row is never buyable here. */

import { Ban } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { addonRows, planName, scopeOf, whoUsesAddons, type AddonRow } from '@/lib/licensing/scope';
import type { TabProps } from '../tab-props';
import { Card, Chip, Empty, Tbl, Avatar, money, td, tdr, th, thr } from '../parts-b/kit';

export const subTabs: { id: string; label: string }[] = [];

const PER: Record<string, string> = { user: 'per user', number: 'per number', account: 'per account' };

export default function AddOnsTab({ s, openDialog }: TabProps) {
  const sc = scopeOf(s);
  const owner = sc.role === 'owner';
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

  return (
    <div className="grid gap-4">
      <Card title={`Add-ons available with ${mainName}`}>
        <Tbl>
          <thead>
            <tr>
              <th className={th}>Add-on</th>
              {s.showPrices && <th className={th}>Price</th>}
              <th className={th}>Billing</th>
              <th className={thr}>Purchased</th>
              <th className={thr}>Assigned</th>
              <th className={th}>Status</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7}><Empty title="No add-ons to show" /></td></tr>}
            {rows.map((r) => {
              const { item, held } = r;
              const buyable = r.availability === 'ok' && owner;
              return (
                <tr key={item.id}>
                  <td className={td}><div className="font-semibold">{item.name}</div><div className="max-w-[260px] text-xs text-gray-500">{item.description}</div></td>
                  {s.showPrices && <td className={td}>{r.unitCents === null ? <span className="text-gray-600">Contact Sales</span> : r.availability === 'included' ? 'Included' : <><b>{money(r.unitCents)}</b> <span className="text-xs text-gray-500">{PER[item.per]}</span></>}</td>}
                  <td className={td}>Monthly, {PER[item.per].replace('per ', 'per ')}</td>
                  <td className={tdr}>{held?.qty ?? 0}</td>
                  <td className={tdr}>
                    {r.assigned}
                    {r.assigned > 0 && (
                      <div><Button variant="link" size="sm" className="h-auto min-h-0 p-0" onClick={() => openDialog({ type: 'see-people', addonId: item.id })}>See people</Button></div>
                    )}
                  </td>
                  <td className={td}>{status(r)}</td>
                  <td className={td}>
                    <div className="flex justify-end gap-1.5">
                      {owner && (
                        <Button size="sm" variant="primary" disabled={!buyable} title={r.availability === 'contact_sales' ? 'Sold by Sales. Contact Sales to add it.' : r.availability === 'included' ? 'Already included in your plan.' : undefined} onClick={() => openDialog({ type: 'buy-addon', addonId: item.id })}>
                          {held ? 'Change quantity' : 'Buy'}
                        </Button>
                      )}
                      {sc.role !== 'agent' && item.per === 'user' && (
                        <Button size="sm" variant="secondary" disabled={!held} title={held ? undefined : 'Buy it first.'} onClick={() => openDialog({ type: 'assign-addon', addonId: item.id })}>Assign people</Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Tbl>
      </Card>

      <Card title="Who uses which add-on" right={<span className="text-xs text-gray-500">{users.length} {users.length === 1 ? 'person' : 'people'}</span>}>
        <Tbl>
          <thead><tr><th className={th}>Person</th><th className={th}>Where</th><th className={th}>Plan</th><th className={th}>Add-ons</th></tr></thead>
          <tbody>
            {users.length === 0 && <tr><td colSpan={4}><Empty title="No one has an add-on yet" /></td></tr>}
            {users.map((u) => (
              <tr key={u.person.id}>
                <td className={td}><div className="flex items-center gap-3"><Avatar name={u.person.name} /><div><div className="font-semibold">{u.person.name}</div><div className="text-xs text-gray-500">{u.person.email}</div></div></div></td>
                <td className={td}>{s.locations.find((l) => l.id === u.person.locationId)?.name ?? '—'}<div className="text-xs text-gray-500">{s.groups.find((g) => g.id === u.person.groupId)?.name}</div></td>
                <td className={td}>{u.seat ? planName(s, u.seat.planUuid) : '—'}</td>
                <td className={td}><div className="flex flex-wrap gap-1">{u.addonIds.map((id) => <Chip key={id} tone="info">{name(id)}</Chip>)}</div></td>
              </tr>
            ))}
          </tbody>
        </Tbl>
      </Card>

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
