/* Edit Location: change the details or the Location Admin, and deactivate or
   reactivate the location. */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { REGIONS, locationErrors, seatsHeldIn, type LocationDraft } from '@/lib/licensing/scope';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { DialogFrame, ErrorLine, Field, Note, Select, inputCls, plural, useRun } from '../parts-b/kit';

export default function EditLocationDialog({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'edit-location' }>>) {
  const l = s.locations.find((x) => x.id === dialog.locationId);
  const [d, setD] = useState<LocationDraft>({
    name: l?.name ?? '', address: l?.address ?? '', region: l?.region ?? 'North America', timezone: l?.timezone ?? '',
    adminMode: 'keep', adminPersonId: '', adminName: '', adminEmail: '',
  });
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  if (!l) return null;
  const set = (p: Partial<LocationDraft>) => setD((x) => ({ ...x, ...p }));
  const errs = locationErrors(d, s, l.id);
  const admin = s.people.find((p) => p.id === l.adminPersonId);
  const held = seatsHeldIn(s, l.id);
  const cands = s.people.filter((p) => p.locationId === l.id && p.role !== 'location_admin' && p.role !== 'owner');

  const save = () =>
    run(() =>
      api.updateLocation(l.id, {
        name: d.name.trim(), address: d.address.trim(), region: d.region, timezone: d.timezone,
        ...(d.adminMode === 'existing' ? { adminPersonId: d.adminPersonId } : {}),
        ...(d.adminMode === 'new' ? { adminPersonId: null, newAdmin: { name: d.adminName.trim(), email: d.adminEmail.trim() } } : {}),
      }),
    );
  const toggle = () => run(() => api.setLocationActive(l.id, !l.active));

  return (
    <DialogFrame
      title={`Edit ${l.name}`}
      close={close}
      footer={
        <>
          <Button variant={l.active ? 'destructiveOutline' : 'outline'} onClick={toggle} disabled={busy}>{l.active ? 'Deactivate' : 'Reactivate'}</Button>
          <Button variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={busy || errs.length > 0}>{busy ? 'Working…' : 'Save changes'}</Button>
        </>
      }
    >
      {!l.active && <Note tone="warn">This location is deactivated.</Note>}
      {l.active && held > 0 && <Note>{plural(held, 'person')} here hold a licence. Deactivating keeps their seats; revoke or reassign them first if the location is closing.</Note>}
      <Field label="Location name *" htmlFor="el-name"><input id="el-name" className={inputCls} value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" /></Field>
      <Field label="Address *" htmlFor="el-addr"><input id="el-addr" className={inputCls} value={d.address} onChange={(e) => set({ address: e.target.value })} autoComplete="off" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Region *" htmlFor="el-region"><Select id="el-region" value={d.region} onChange={(v) => set({ region: v, timezone: REGIONS[v][0] })} options={Object.keys(REGIONS).map((r): [string, string] => [r, r])} /></Field>
        <Field label="Time zone *" htmlFor="el-tz"><Select id="el-tz" value={d.timezone} onChange={(v) => set({ timezone: v })} options={(REGIONS[d.region] ?? []).map((z): [string, string] => [z, z])} /></Field>
      </div>
      <div role="radiogroup" className="grid gap-1.5 text-sm" aria-label="Location Admin">
        <span className="font-medium">Location Admin</span>
        {([['keep', `Keep ${admin?.name ?? 'nobody assigned'}`], ['existing', 'Assign an existing person of this location'], ['new', 'Invite someone new']] as const).map(([v, t]) => (
          <label key={v} className="flex items-center gap-2"><input type="radio" name="el-mode" checked={d.adminMode === v} onChange={() => set({ adminMode: v })} /> {t}</label>
        ))}
      </div>
      {d.adminMode === 'existing' && <Select id="el-ap" label="Person" value={d.adminPersonId} onChange={(v) => set({ adminPersonId: v })} options={[['', 'Choose a person'], ...cands.map((p): [string, string] => [p.id, `${p.name} · ${p.email}`])]} />}
      {d.adminMode === 'new' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name *" htmlFor="el-an"><input id="el-an" className={inputCls} value={d.adminName} onChange={(e) => set({ adminName: e.target.value })} /></Field>
          <Field label="E-mail *" htmlFor="el-ae"><input id="el-ae" type="email" className={inputCls} value={d.adminEmail} onChange={(e) => set({ adminEmail: e.target.value })} /></Field>
        </div>
      )}
      {errs.length > 0 && <p className="text-xs text-gray-500">{errs[0]}</p>}
      <ErrorLine error={error} />
    </DialogFrame>
  );
}
