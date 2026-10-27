/* Add Location: three steps. 1 Location (name, address, region, time zone),
   2 Location Admin (a new person or an existing one), 3 Review. */

import { useState } from 'react';

import { REGIONS, locationErrors, type LocationDraft } from '@/lib/licensing/scope';
import type { LicensingDialog } from '../tab-props';
import type { DialogProps } from '../tab-props';
import { Actions, DialogFrame, ErrorLine, Field, Select, inputCls, useRun } from '../parts-b/kit';
import { Button } from '@/components/ui/button';

const STEPS = ['Location', 'Location Admin', 'Review'];

export const emptyDraft = (): LocationDraft => ({ name: '', address: '', region: 'North America', timezone: REGIONS['North America'][0], adminMode: 'new', adminPersonId: '', adminName: '', adminEmail: '' });

export default function AddLocationDialog({ s, api, apply, close }: DialogProps<Extract<LicensingDialog, { type: 'add-location' }>>) {
  const [step, setStep] = useState(0);
  const [d, setD] = useState<LocationDraft>(emptyDraft());
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  const set = (p: Partial<LocationDraft>) => setD((x) => ({ ...x, ...p }));
  const errs = locationErrors(d, s, null);
  /* Errors that block each step. */
  const step1 = errs.filter((e) => /name|address|region|time zone/i.test(e) && !/Admin|e-mail/i.test(e));
  const step2 = errs.filter((e) => !step1.includes(e));
  const blocked = step === 0 ? step1 : step === 1 ? step2 : errs;
  const candidates = s.people.filter((p) => p.role !== 'owner' && p.role !== 'location_admin');

  const submit = () =>
    run(() =>
      api.createLocation({
        name: d.name.trim(),
        address: d.address.trim(),
        region: d.region,
        timezone: d.timezone,
        adminPersonId: d.adminMode === 'existing' ? d.adminPersonId : null,
        newAdmin: d.adminMode === 'new' ? { name: d.adminName.trim(), email: d.adminEmail.trim() } : undefined,
      }),
    );

  return (
    <DialogFrame
      title="Add Location"
      desc={`Step ${step + 1} of 3: ${STEPS[step]}`}
      close={close}
      footer={
        <>
          {step > 0 && <Button variant="secondary" onClick={() => setStep(step - 1)} disabled={busy}>Back</Button>}
          {step < 2 ? (
            <Button variant="primary" onClick={() => setStep(step + 1)} disabled={blocked.length > 0}>Next</Button>
          ) : (
            <Actions close={close} busy={busy} label="Create location" onGo={submit} disabled={errs.length > 0} />
          )}
        </>
      }
    >
      <ol className="flex gap-2 text-xs" aria-label="Steps">
        {STEPS.map((t, i) => <li key={t} aria-current={i === step ? 'step' : undefined} className={`rounded-full px-2.5 py-1 ${i === step ? 'bg-primary text-white' : i < step ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>{i + 1}. {t}</li>)}
      </ol>

      {step === 0 && (
        <>
          <Field label="Location name *" htmlFor="al-name"><input id="al-name" className={inputCls} value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" /></Field>
          <Field label="Address *" htmlFor="al-addr"><input id="al-addr" className={inputCls} value={d.address} onChange={(e) => set({ address: e.target.value })} autoComplete="off" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Region *" htmlFor="al-region"><Select id="al-region" value={d.region} onChange={(v) => set({ region: v, timezone: REGIONS[v][0] })} options={Object.keys(REGIONS).map((r): [string, string] => [r, r])} /></Field>
            <Field label="Time zone *" htmlFor="al-tz"><Select id="al-tz" value={d.timezone} onChange={(v) => set({ timezone: v })} options={REGIONS[d.region].map((z): [string, string] => [z, z])} /></Field>
          </div>
          {step1.length > 0 && (d.name || d.address) && <p className="text-xs text-gray-500">{step1[0]}</p>}
        </>
      )}

      {step === 1 && (
        <>
          <div role="radiogroup" className="grid gap-2 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="al-mode" checked={d.adminMode === 'new'} onChange={() => set({ adminMode: 'new' })} /> <span><b>Invite someone new</b></span></label>
            <label className="flex items-center gap-2"><input type="radio" name="al-mode" checked={d.adminMode === 'existing'} onChange={() => set({ adminMode: 'existing' })} /> <span><b>Use an existing person</b></span></label>
          </div>
          {d.adminMode === 'new' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name *" htmlFor="al-an"><input id="al-an" className={inputCls} value={d.adminName} onChange={(e) => set({ adminName: e.target.value })} autoComplete="off" /></Field>
              <Field label="E-mail *" htmlFor="al-ae"><input id="al-ae" type="email" className={inputCls} value={d.adminEmail} placeholder="name@company.example" onChange={(e) => set({ adminEmail: e.target.value })} autoComplete="off" /></Field>
            </div>
          ) : (
            <Field label="Person" htmlFor="al-ap">
              <Select id="al-ap" value={d.adminPersonId} onChange={(v) => set({ adminPersonId: v })} options={[['', 'Choose a person'], ...candidates.map((p): [string, string] => [p.id, `${p.name} · ${p.email}`])]} />
            </Field>
          )}
          {step2.length > 0 && (d.adminName || d.adminEmail || d.adminMode === 'existing') && <p className="text-xs text-gray-500">{step2[0]}</p>}
          <p className="text-xs text-gray-500">A Location Admin sees only this location, never the organization&apos;s billing or other locations.</p>
        </>
      )}

      {step === 2 && (
        <dl className="grid gap-2 text-sm">
          {([
            ['Name', d.name.trim()],
            ['Address', d.address.trim()],
            ['Region', d.region],
            ['Time zone', d.timezone],
            ['Location Admin', d.adminMode === 'new' ? `${d.adminName.trim()} (${d.adminEmail.trim()}), invited` : (s.people.find((p) => p.id === d.adminPersonId)?.name ?? '—')],
          ] as [string, string][]).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-gray-100 pb-1.5"><dt className="text-gray-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
          ))}
        </dl>
      )}
      <ErrorLine error={error} />
    </DialogFrame>
  );
}
