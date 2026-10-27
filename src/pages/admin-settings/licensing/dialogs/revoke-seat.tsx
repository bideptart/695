/* Revoke a licence: the person loses it and its add-ons, the seat goes back to
   the available pool. The seat stays bought and keeps billing. */

import { planName } from '@/lib/licensing/scope';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { Actions, DialogFrame, ErrorLine, Note, plural, useRun } from '../parts-b/kit';

export default function RevokeSeatDialog({ s, api, apply, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'revoke-seat' }>>) {
  const { busy, error, run } = useRun((r) => { apply(r); close(); });
  const seat = s.seats.find((x) => x.id === dialog.seatId);
  if (!seat) return null;
  const person = s.people.find((p) => p.id === seat.personId);
  const addons = s.heldAddons.filter((h) => person && h.assignedPersonIds.includes(person.id));
  return (
    <DialogFrame
      title="Revoke licence"
      desc={person ? `${person.name} will no longer be able to use ${planName(s, seat.planUuid)}.` : `The ${planName(s, seat.planUuid)} seat will be released.`}
      close={close}
      footer={<Actions close={close} busy={busy} label="Revoke licence" danger onGo={() => run(() => api.revokeSeat(seat.id))} />}
    >
      <Note>The seat returns to the available pool and can be assigned to someone else. It stays part of your subscription and keeps billing until you reduce it at renewal.</Note>
      {addons.length > 0 && <Note tone="warn">{person?.name} also loses {plural(addons.length, 'add-on')} held through this seat.</Note>}
      {seat.scheduled && <Note>The plan change scheduled for this seat is cancelled.</Note>}
      <ErrorLine error={error} />
    </DialogFrame>
  );
}
