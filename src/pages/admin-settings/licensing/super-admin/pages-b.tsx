/* Super Admin: Locations, License Assignment, Add-ons, Usage & Limits. */

import { useState } from 'react';

import { addonOrgRows, addonRowsByAddon, filterLicences, filterLocRows, licenceRows, locationRowsAll, usageRows } from '@/lib/licensing/super-admin';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

import { Card, Chip, Empty, FilterSelect, Kpi, KpiRow, SubTabs, Tbl, pickSub, plural, td, tdr, th, thr } from '../parts-b/kit';
import { Bar, FilterBar, NoRows, Num, OrgSelect, PageTitle, PlanSelect, SearchBox, StatusChip, saLink, useFilter, useSa } from './common';

export function Locations() {
  const { orgs } = useSa();
  const all = locationRowsAll(orgs);
  const f = useFilter(['q', 'org', 'status']);
  const rows = filterLocRows(all, f.values);
  return (
    <div>
      <PageTitle title="Locations" sub="All locations. A location has no subscription or seat of its own; it shares the organization's seats." />
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} />
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All'], ['active', 'Active'], ['inactive', 'Inactive']]} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="locations" /> : (
          <Tbl>
            <thead><tr><th className={th}>Location</th><th className={th}>Organization</th><th className={th}>Location admin</th><th className={th}>Status</th><th className={thr}>Licensed users</th><th className={th}>Subscription</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.orgId}:${r.id}`}>
                  <td className={td}><div className="font-semibold">{r.name}</div><div className="text-xs text-gray-500">{r.address}</div></td>
                  <td className={td}><div className="font-medium text-primary">{r.orgName}</div><div className="text-xs text-gray-500">{r.orgCode} · {r.region}</div></td>
                  <td className={td}>{r.admin}{r.adminInvited ? <Chip tone="warn">Invited</Chip> : null}</td>
                  <td className={td}><Chip tone={r.active ? 'good' : 'mute'}>{r.active ? 'Active' : 'Inactive'}</Chip></td>
                  <td className={tdr}><Num to={saLink('license-assignment', null, { org: r.orgId })}>{r.seats}</Num></td>
                  <td className={td}>{r.subId ? <><div>{r.subId}</div><div className="text-xs text-gray-500">shared organization subscription</div></> : <span className="text-gray-500">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}

export function LicenseAssignment() {
  const { orgs } = useSa();
  const all = licenceRows(orgs);
  const f = useFilter(['q', 'org', 'plan', 'status']);
  const rows = filterLicences(all, f.values);
  return (
    <div>
      <PageTitle title="License Assignment" sub="Every seat and who holds it. Assigning and revoking is done by each organization." />
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {[
          ['Seats purchased', String(all.length), ''],
          ['In use', String(all.filter((r) => r.status === 'assigned').length), 'accepted'],
          ['Reserved', String(all.filter((r) => r.status === 'invited').length), 'pending invitations'],
          ['Available', String(all.filter((r) => r.status === 'unassigned').length), ''],
          ...[...new Set(all.map((r) => r.planName))].map((pn) => {
            const mine = all.filter((r) => r.planName === pn);
            return [pn, `${mine.filter((r) => r.status === 'assigned' || r.status === 'invited').length} / ${mine.length}`, 'assigned / seats'];
          }),
        ].map(([label, value, note]) => (
          <div key={label} className="rounded-xl border border-gray-200 bg-white p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
            <div className="mt-1 text-xl font-semibold text-gray-900">{value}</div>
            {note ? <div className="text-xs text-gray-500">{note}</div> : null}
          </div>
        ))}
      </div>
      <Card>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} />
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          <PlanSelect value={f.values.plan} onChange={(v) => f.set('plan', v)} />
          <FilterSelect label="Status" id="f-status" value={f.values.status} onChange={(v) => f.set('status', v)} options={[['all', 'All statuses'], ['assigned', 'Assigned'], ['invited', 'Invited'], ['unassigned', 'Available'], ['suspended', 'Suspended']]} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="seats" /> : (
          <Tbl>
            <thead><tr><th className={th}>Person</th><th className={th}>Organization</th><th className={th}>Location</th><th className={th}>Plan</th><th className={th}>Status</th><th className={th}>Next plan</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className={td}><div className="font-medium">{r.name}</div><div className="text-xs text-gray-500">{r.email}</div></td>
                  <td className={td}>{r.orgName}</td>
                  <td className={td}>{r.location}</td>
                  <td className={td}>{r.planName}</td>
                  <td className={td}><StatusChip s={r.status} /></td>
                  <td className={td}>{r.scheduledTo ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}

const ADDON_TABS = [
  { id: 'by-add-on', label: 'By add-on' },
  { id: 'by-organization', label: 'By organization' },
];

export function AddOns({ sub, setSub }: { sub: string | null; setSub: (s: string) => void }) {
  const { orgs } = useSa();
  const tab = pickSub(sub, ADDON_TABS);
  const byAddon = addonRowsByAddon(orgs);
  const byOrg = addonOrgRows(orgs);
  const [see, setSee] = useState<string | null>(null);
  const seeing = byAddon.find((a) => a.addonId === see) ?? null;
  return (
    <div>
      <PageTitle title="Add-ons" sub="Which add-ons are held, by how many organizations, and by whom." />
      <SubTabs tabs={ADDON_TABS} value={tab} onChange={setSub} />
      {tab === 'by-add-on' ? (
        <>
        <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ['Add-ons in use', `${byAddon.filter((a) => a.qty > 0).length} of ${byAddon.length}`],
            ['Seats bought', String(byAddon.reduce((t, a) => t + a.qty, 0))],
            ['Assigned', `${byAddon.reduce((t, a) => t + a.assigned, 0)} of ${byAddon.reduce((t, a) => t + a.qty, 0)}`],
            ['People using add-ons', String(new Set(byAddon.flatMap((a) => a.people.map((x) => x.id))).size)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-gray-200 bg-white p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
              <div className="mt-1 text-xl font-semibold text-gray-900">{value}</div>
            </div>
          ))}
        </div>
        <Card>
          {byAddon.length === 0 ? <Empty title="No add-ons in the catalogue" /> : (
            <Tbl>
              <thead><tr><th className={th}>Add-on</th><th className={th}>Per</th><th className={thr}>Organizations</th><th className={thr}>Bought</th><th className={thr}>Assigned</th><th className={th}><span className="sr-only">People</span></th></tr></thead>
              <tbody>
                {byAddon.map((a) => (
                  <tr key={a.addonId}>
                    <td className={`${td} font-medium`}>{a.name}</td>
                    <td className={td}>{a.per}</td>
                    <td className={tdr}>{a.orgs}</td>
                    <td className={tdr}>{a.qty}</td>
                    <td className={tdr}>{a.assigned}</td>
                    <td className={td}>{a.assigned > 0 ? <Button size="sm" variant="outline" onClick={() => setSee(a.addonId)}>See people</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </Tbl>
          )}
        </Card>
        </>
      ) : (
        <Card>
          {byOrg.length === 0 ? <Empty title="No organization holds an add-on" /> : (
            <Tbl>
              <thead><tr><th className={th}>Organization</th><th className={th}>Add-on</th><th className={thr}>Bought</th><th className={thr}>Assigned</th><th className={th}>People</th></tr></thead>
              <tbody>
                {byOrg.map((r) => (
                  <tr key={`${r.orgId}:${r.addonId}`}>
                    <td className={`${td} font-medium`}>{r.orgName}</td>
                    <td className={td}>{r.addonName}</td>
                    <td className={tdr}>{r.qty}</td>
                    <td className={tdr}>{r.assigned}</td>
                    <td className={td}>{r.people.map((p) => p.name).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </Tbl>
          )}
        </Card>
      )}
      {seeing ? (
        <Dialog open onOpenChange={(o) => !o && setSee(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{seeing.name}</DialogTitle>
              <DialogDescription>{plural(seeing.people.length, 'person')} hold this add-on.</DialogDescription>
            </DialogHeader>
            <ul className="max-h-72 divide-y divide-gray-100 overflow-auto text-sm">
              {seeing.people.map((p, i) => (
                <li key={`${p.id}-${i}`} className="flex justify-between py-2"><span>{p.name}</span><span className="text-gray-500">{p.orgName}</span></li>
              ))}
            </ul>
            <div className="flex justify-end"><Button variant="outline" onClick={() => setSee(null)}>Close</Button></div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

export function Usage() {
  const { orgs } = useSa();
  const all = usageRows(orgs);
  const f = useFilter(['org', 'state']);
  const rows = all.filter((r) => (f.values.org === 'all' || r.orgId === f.values.org) && (f.values.state === 'all' || r.state === f.values.state));
  const full = all.filter((r) => r.state === 'full').length;
  const near = all.filter((r) => r.state === 'near').length;
  return (
    <div>
      <PageTitle title="Usage & Limits" sub="Seats used against seats bought. Full at 100%, near the limit from 90%." />
      <Card>
        <KpiRow>
          <Kpi label="Full (100%)" value={<Num to={saLink('usage', null, { state: 'full' })}>{full}</Num>} sub="plans with no free seat" />
          <Kpi label="Near limit (90%+)" value={<Num to={saLink('usage', null, { state: 'near' })}>{near}</Num>} sub="plans close to full" />
          <Kpi label="Plans with seats" value={<Num to={saLink('usage')}>{all.length}</Num>} sub="organization and plan pairs" />
        </KpiRow>
        <FilterBar active={f.active} clear={f.clear} shown={rows.length} total={all.length}>
          <OrgSelect value={f.values.org} onChange={(v) => f.set('org', v)} />
          <FilterSelect label="Limit" id="f-state" value={f.values.state} onChange={(v) => f.set('state', v)} options={[['all', 'All'], ['full', 'Full'], ['near', 'Near limit'], ['ok', 'Within limit']]} />
        </FilterBar>
        {rows.length === 0 ? <NoRows what="plans" /> : (
          <Tbl>
            <thead><tr><th className={th}>Organization</th><th className={th}>Plan</th><th className={thr}>Used</th><th className={thr}>Bought</th><th className={th} style={{ width: 160 }}>Use</th><th className={th}>Limit</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.orgId}:${r.planUuid}`}>
                  <td className={`${td} font-medium`}>{r.orgName}</td>
                  <td className={td}>{r.planName}</td>
                  <td className={tdr}>{r.used}</td>
                  <td className={tdr}>{r.purchased}</td>
                  <td className={td}><Bar value={r.pct} max={100} tone={r.state === 'full' ? 'bg-red-500' : r.state === 'near' ? 'bg-amber-500' : 'bg-emerald-600'} /> <span className="text-xs text-gray-500">{r.pct}%</span></td>
                  <td className={td}><Chip tone={r.state === 'full' ? 'bad' : r.state === 'near' ? 'warn' : 'good'}>{r.state === 'full' ? 'Full' : r.state === 'near' ? 'Near limit' : 'OK'}</Chip></td>
                </tr>
              ))}
            </tbody>
          </Tbl>
        )}
      </Card>
    </div>
  );
}
