/* Choose which people hold an add-on. At most as many as were bought, and only
   people whose plan offers it. */

import { useState } from 'react';

import { addonOnPlan, scopedPeople } from '@/lib/licensing/scope';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { Actions, DialogFrame, ErrorLine, Note, plural, useRun } from '../parts-b/kit';

export default function AssignAddonDialog({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'assign-addon' }>>) {
  const item = s.addonCatalogue.find((a) => a.id === dialog.addonId);
  const held = s.heldAddons.find((h) => h.addonId === dialog.addonId);
  const [picked, setPicked] = useState<string[]>(held?.assignedPersonIds ?? []);
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  if (!item || !held) return null;
  const rows = scopedPeople(s).map((p) => {
    const seat = s.seats.find((x) => x.personId === p.id && (x.status === 'assigned' || x.status === 'suspended' || x.status === 'invited'));
    const offered = seat ? addonOnPlan(item, seat.planUuid) : null;
    const reason = !seat ? 'No licence' : offered === 'ok' || offered === 'included' ? null : 'Not offered with their plan';
    return { p, reason };
  });
  const over = picked.length > held.qty;
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  return (
    <DialogFrame
      title={`Assign ${item.name}`}
      desc={`${picked.length} of ${plural(held.qty, 'licence')} in use`}
      close={close}
      footer={<Actions close={close} busy={busy} label="Save" disabled={over} onGo={() => run(() => api.assignAddon({ addonId: item.id, personIds: picked }))} />}
    >
      {over && <Note tone="warn">You chose more people than you bought. Remove some or buy more first.</Note>}
      <ul className="max-h-[320px] divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
        {rows.map(({ p, reason }) => (
          <li key={p.id}>
            <label className={`flex items-center gap-3 px-3 py-2 text-sm ${reason ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="checkbox" checked={picked.includes(p.id)} disabled={!!reason && !picked.includes(p.id)} onChange={() => toggle(p.id)} />
              <span className="grow"><span className="font-medium">{p.name}</span> <span className="text-xs text-gray-500">{p.email}</span></span>
              {reason && <span className="text-xs text-gray-500">{reason}</span>}
            </label>
          </li>
        ))}
      </ul>
      <ErrorLine error={error} />
    </DialogFrame>
  );
}
