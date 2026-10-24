/* The settings of the selected step. Every control here writes the same form
   field the wizard's own tabs write, through `apply`. */
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import CustomSelect from '@/components/custom/custom-select';
import { matchGeoRoute } from '@/lib/geo-routes';
import {
  AI_WARNING, DESTINATION_LABEL, addGeoRule, addHoliday, allowedTypes, readSlot, removeGeoRule, removeHoliday,
  setCallerId, setGeoPrefix, setHolidayTitle, setSlot, slotProblem, type Flow, type FlowForm, type FlowStep, type FormPatch, type SlotId,
} from '@/lib/call-flow';
import { useState } from 'react';
import { STEP_ICON } from './step-node';
import type { DestinationOption } from './use-forward-options';

interface StepPanelProps {
  step: FlowStep | null;
  floating?: boolean;
  form: FlowForm;
  flow: Flow;
  apply: (patch: FormPatch) => void;
  setPath: (path: string, value: unknown) => void;
  optionsFor: (type: string) => DestinationOption[];
  emptyMessageFor: (type: string) => string;
  onRemove: () => void;
}

const Field = ({ label, children, htmlFor }: { label: string; children: React.ReactNode; htmlFor?: string }) => (
  <div className="call-flow-field">
    {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span className="lbl">{label}</span>}
    {children}
  </div>
);

const StepPanel = ({ step, floating, form, flow, apply, setPath, optionsFor, emptyMessageFor, onRemove }: StepPanelProps) => {
  const [tryNumber, setTryNumber] = useState('');
  if (!step) {
    return (
      <aside className="call-flow-panel" aria-label="Step settings">
        <h4 className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Step settings</h4>
        <p className="call-flow-note">Select a step to see its settings.</p>
        <p className="call-flow-note">Every branch must lead somewhere before the number can be saved. Open branches show an amber dot.</p>
      </aside>
    );
  }
  const Icon = STEP_ICON[step.type];
  const body: React.ReactNode[] = [];

  if (step.type === 'number') {
    body.push(<Field key="n" label="Name"><Input value={form.didName || ''} readOnly /></Field>);
    body.push(<Field key="s" label="Site"><Input value={form.siteName || ''} readOnly /></Field>);
    body.push(<p key="t" className="call-flow-note">Name and site are set on DID Info. Call recording, Display Number, Welcome message and On hold music are not part of the flow; they stay on Settings &amp; Permissions and Media.</p>);
  } else if (step.type === 'callerid') {
    const codes = form.callerId?.value || [];
    body.push(
      <label key="sw" className="flex items-center gap-2 text-[13px]">
        <Switch checked={!!form.callerId?.enabled} onCheckedChange={(on) => apply(setCallerId(form, on))} aria-label="Allow Caller ID" />
        Allow Caller ID
      </label>,
    );
    body.push(
      <Field key="codes" label="Country or area codes (up to 3 digits)">
        <div className="flex flex-col gap-1.5">
          {codes.map((c, i) => (
            <div key={i} className="flex gap-1.5 items-center">
              <Input value={c} aria-label={`Code ${i + 1}`} onChange={(e) => { const next = [...codes]; next[i] = e.target.value.replace(/\D/g, '').slice(0, 3); apply(setCallerId(form, true, next)); }} />
              <button type="button" className="text-gray-500 px-1" title="Remove" onClick={() => apply(setCallerId(form, true, codes.filter((_, j) => j !== i)))}>✕</button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => apply(setCallerId(form, true, [...codes, '']))}>Add code</Button>
        </div>
      </Field>,
    );
  } else if (step.type === 'geo') {
    const rows = form.geoRoutes || [];
    body.push(
      <Field key="rules" label="Number starts with">
        <div className="flex flex-col gap-1.5">
          {rows.map((r, i) => (
            <div key={i} className="flex gap-1.5 items-center">
              <Input value={r.prefix || ''} placeholder="e.g. 1415" aria-label={`Rule ${i + 1} prefix`} onChange={(e) => apply(setGeoPrefix(form, i, e.target.value))} />
              <button type="button" className="text-gray-500 px-1" title="Remove rule" onClick={() => apply(removeGeoRule(form, i))}>✕</button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => apply(addGeoRule(form))}>Add rule</Button>
        </div>
      </Field>,
    );
    const hit = tryNumber ? matchGeoRoute(rows, tryNumber) : null;
    body.push(
      <Field key="try" label="Try a caller number" htmlFor="flow-try-number">
        <Input id="flow-try-number" value={tryNumber} placeholder="+1 415 555 0100" onChange={(e) => setTryNumber(e.target.value)} />
        {tryNumber ? <span className="call-flow-note">{hit ? `Goes to ${DESTINATION_LABEL[hit.type] || hit.type}: ${hit.label || hit.value} (rule ${hit.prefix})` : 'No location rule matches; the normal route applies.'}</span> : null}
      </Field>,
    );
    body.push(<p key="t" className="call-flow-note">Country and area codes work (44, 1212, 91 22). The longest match wins, so 1415 beats 1. Each rule is a branch.</p>);
  } else if (step.type === 'hours') {
    const oh = form.operationalHours || {};
    body.push(
      <Field key="type" label="Hours" htmlFor="flow-hours-type">
        <select id="flow-hours-type" className="h-9 rounded-md border border-gray-300 px-2 text-[13px] bg-white" value={oh.type === 'weekly' ? 'weekly' : '24_hours'} onChange={(e) => setPath('settings.operational_hours.type', e.target.value)}>
          <option value="24_hours">24 Hours</option>
          <option value="weekly">Weekly</option>
        </select>
      </Field>,
    );
    if (oh.type === 'weekly') body.push(<p key="sched" className="call-flow-note">Open days: {form.scheduleText || 'none'}. Edit days and times on Settings &amp; Permissions › Business Hours.</p>);
    const holidays = oh.holidays || [];
    body.push(
      <Field key="hol" label="Custom Days (each is a branch)">
        <div className="flex flex-col gap-2">
          {holidays.map((h, i) => (
            <div key={i} className="flex flex-col gap-1 border border-gray-200 rounded-md p-1.5">
              <div className="flex gap-1.5 items-center">
                <Input value={h.title || ''} placeholder="Title" aria-label={`Custom day ${i + 1} title`} onChange={(e) => apply(setHolidayTitle(form, i, e.target.value))} />
                <button type="button" className="text-gray-500 px-1" title="Remove custom day" onClick={() => apply(removeHoliday(form, i))}>✕</button>
              </div>
              <div className="flex gap-1.5">
                <Input type="date" value={String(h.from || '').slice(0, 10)} aria-label={`Custom day ${i + 1} from`} onChange={(e) => { const list = [...holidays]; list[i] = { ...list[i], from: e.target.value }; setPath('settings.operational_hours.holidays', list); }} />
                <Input type="date" value={String(h.to || '').slice(0, 10)} aria-label={`Custom day ${i + 1} to`} onChange={(e) => { const list = [...holidays]; list[i] = { ...list[i], to: e.target.value }; setPath('settings.operational_hours.holidays', list); }} />
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => apply(addHoliday(form))}>Add custom day</Button>
        </div>
      </Field>,
    );
  } else if (step.kind === 'dest' && step.slot) {
    const slot: SlotId = step.slot;
    const v = readSlot(form, slot);
    const types = allowedTypes(slot);
    const typeOptions = types.map((t) => ({ label: DESTINATION_LABEL[t] || t, value: t }));
    body.push(
      <Field key="type" label="Destination">
        <CustomSelect options={typeOptions} value={typeOptions.find((o) => o.value === v.type) || null} handleChange={(o: any) => apply(setSlot(form, slot, { type: o?.value || '', value: '', label: '' }))} />
      </Field>,
    );
    if (v.type === 'PHONE') {
      body.push(
        <Field key="val" label="External number" htmlFor="flow-dest-phone">
          <Input id="flow-dest-phone" value={v.value} placeholder="+1 650 555 0199" onChange={(e) => apply(setSlot(form, slot, { type: 'PHONE', value: e.target.value.replace(/[^\d+]/g, ''), label: e.target.value }))} />
        </Field>,
      );
    } else if (v.type && v.type !== 'HANGUP') {
      const opts = optionsFor(v.type);
      const labelFor: Record<string, string> = { VOICEMAIL: 'Mailbox', GREETING: 'Announcement', MESSAGE: 'Announcement', EXTENSION: 'Extension', IVR: 'IVR menu', QUEUE: 'Call queue', DEPARTMENT: 'Group', AI: 'AI receptionist' };
      body.push(
        <Field key="val" label={labelFor[v.type] || 'Value'}>
          <CustomSelect
            options={opts}
            value={opts.find((o) => o.value === v.value) || (v.value ? { label: v.label || v.value, value: v.value } : null)}
            handleChange={(o: any) => apply(setSlot(form, slot, { type: v.type, value: o?.value || '', label: o?.label || '' }))}
            noOptionsMessage={emptyMessageFor(v.type)}
          />
        </Field>,
      );
    }
    const problem = slotProblem(v);
    if (problem) body.push(<p key="p" className="call-flow-warn">{problem}</p>);
    if (v.type === 'AI') body.push(<p key="ai" className="call-flow-warn">{AI_WARNING}</p>);
    if (v.type === 'QUEUE') body.push(<p key="q" className="call-flow-note">Ring strategy, wait limits and failover are the queue's own settings. Edit them under Call Queues.</p>);
    if (v.type === 'EXTENSION') body.push(<p key="e" className="call-flow-note">No answer goes to this extension's own mailbox unless Call Coverage sets something else.</p>);
  } else if (floating) {
    body.push(<p key="f" className="call-flow-warn">Draw a line from a branch to this step to use it.</p>);
  }

  /* Branches of a rule step, with where each one leads. */
  const branches = step.outs.filter((o) => o.slot);
  if (branches.length) {
    body.push(
      <Field key="br" label="Branches">
        <div className="flex flex-col gap-1">
          {branches.map((o) => {
            const to = o.to ? flow.steps.find((s) => s.id === o.to) : null;
            const v = o.slot ? readSlot(form, o.slot) : null;
            const problem = v ? slotProblem(v) : null;
            return (
              <div key={o.id} className="call-flow-branch">
                <span>{o.label}</span>
                <span className={`to${problem ? ' warn' : ''}`}>{to ? `→ ${to.title}${problem ? ' (unfinished)' : ''}` : 'not connected'}</span>
              </div>
            );
          })}
        </div>
      </Field>,
    );
  }

  const removable = step.type !== 'number' && step.type !== 'hours';
  return (
    <aside className="call-flow-panel" aria-label="Step settings">
      <h4 className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Step settings</h4>
      <div className="flex items-center gap-2">
        {Icon ? <span className={`call-flow-ico ${step.kind === 'rule' ? 'text-violet-700 bg-violet-50' : step.kind === 'dest' ? 'text-emerald-700 bg-emerald-50' : 'text-primary'}`}><Icon className="w-4 h-4" /></span> : null}
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-gray-500">{step.kind === 'dest' ? 'Destination' : step.kind === 'rule' ? 'Rule' : 'Start'}</div>
          <div className="text-[14px] font-bold text-gray-900 leading-tight">{step.title}</div>
        </div>
      </div>
      {body}
      {removable ? <Button type="button" variant="outline" size="sm" className="mt-auto text-red-700" onClick={onRemove}>Remove step</Button> : null}
    </aside>
  );
};

export default StepPanel;
