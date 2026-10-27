/* Reassign a licence to another person without a licence. The plan stays; the
   previous holder loses it. */

import { useState } from 'react';

import { planName, scopedPeople } from '@/lib/licensing/scope';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { Actions, DialogFrame, ErrorLine, Field, Note, Select, useRun } from '../parts-b/kit';

export default function ReassignSeatDialog({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'reassign-seat' }>>) {
  const [to, setTo] = useState('');
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  const seat = s.seats.find((x) => x.id === dialog.seatId);
  if (!seat) return null;
  const from = s.people.find((p) => p.id === seat.personId);
  const held = new Set(s.seats.filter((x) => x.personId && (x.status === 'assigned' || x.status === 'invited' || x.status === 'suspended')).map((x) => x.personId));
  const targets = scopedPeople(s).filter((p) => p.id !== seat.personId && !held.has(p.id));
  return (
    <DialogFrame
      title="Reassign licence"
      desc={`${planName(s, seat.planUuid)}${from ? `, now held by ${from.name}` : ''}`}
      close={close}
      footer={<Actions close={close} busy={busy} label="Reassign" disabled={!to} onGo={() => run(() => api.reassignSeat(seat.id, to))} />}
    >
      <Field label="Give it to" htmlFor="rs-to" hint={targets.length ? undefined : 'Everyone in your scope already holds a licence.'}>
        <Select id="rs-to" value={to} onChange={setTo} options={[['', 'Choose a person'], ...targets.map((p): [string, string] => [p.id, `${p.name} · ${p.email}`])]} />
      </Field>
      <Note>The plan and the renewal day do not change, so nothing is charged. {from ? `${from.name} loses the licence and its add-ons.` : ''}</Note>
      <ErrorLine error={error} />
    </DialogFrame>
  );
}
