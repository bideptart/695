/* Super Admin: Locations, License Assignment, Add-ons, Usage & Limits. */

import { useState } from 'react';

import { addonOrgRows, addonRowsByAddon, filterLicences, filterLocRows, licenceRows, locationRowsAll, usageByOrg } from '@/lib/licensing/super-admin';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

import { Card, Chip, Empty, FilterSelect, SubTabs, Tbl, fmtDay, pickSub, plural, td, tdr, th, thr } from '../parts-b/kit';
import { FilterBar, NoRows, Num, OrgSelect, PageTitle, PlanSelect, Pager, SearchBox, StatusChip, saLink, useFilter, usePaged, useSa } from './common';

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
  const all = usageByOrg(orgs);
  const f = useFilter(['q']);
  const rows = all.filter((r) => !f.values.q || `${r.orgName} ${r.code}`.toLowerCase().includes(f.values.q.toLowerCase()));
  const pg = usePaged(rows, f.values.q);
  const tone = { full: 'warn', near: 'warn', ok: 'good' } as const;
  return (
    <div>
      <PageTitle title="Usage & Limits" sub="Seats are measured. Calling minutes, SMS and storage are not recorded in this prototype, so they show as not tracked instead of an invented number." />
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-gray-100 p-4">
          <SearchBox value={f.values.q} onChange={(v) => f.set('q', v)} label="Search organization" />
          <span className="pb-1.5 text-xs text-gray-500">{plural(rows.length, 'organization')}</span>
        </div>
        {rows.length === 0 ? <NoRows what="organizations" /> : (
          <Tbl>
            <thead><tr><th className={th}>Organization</th><th className={thr}>Seats used</th><th className={thr}>Utilized</th><th className={thr}>Remaining</th><th className={th}>Add-on use</th><th className={th}>Calling minutes</th><th className={th}>SMS</th><th className={th}>Period</th></tr></thead>
            <tbody>
              {pg.rows.map((r) => (
                <tr key={r.orgId}>
                  <td className={td}><Num to={saLink('organizations', null, { org: r.orgId })}>{r.orgName}</Num><div className="text-xs text-gray-500">{r.code} &middot; sample</div></td>
                  <td className={tdr}>{r.used} / {r.purchased}</td>
                  <td className={tdr}>{r.utilisation}% {r.state !== 'ok' ? <Chip tone={tone[r.state]}>{r.state === 'full' ? 'Full' : 'Near limit'}</Chip> : null}</td>
                  <td className={tdr}>{r.remaining}</td>
                  <td className={td}>{r.addonUse.length ? r.addonUse.map((a) => <div key={a.name}>{a.name} {a.assigned}/{a.qty}</div>) : <span className="text-gray-500">None</span>}</td>
                  <td className={`${td} text-gray-500`}>Not tracked{r.allowance ? <div className="text-xs">{r.allowance}</div> : null}</td>
                  <td className={`${td} text-gray-500`}>Not tracked</td>
                  <td className={`${td} whitespace-nowrap`}>{r.periodFrom ? `${fmtDay(r.periodFrom)} \u2013 ${fmtDay(r.periodTo)}` : '\u2014'}</td>
                </tr>
              ))}
            </tbody>
          </Tbl>
        )}
        <Pager page={pg.page} pages={pg.pages} setPage={pg.setPage} />
      </Card>
    </div>
  );
}
