/* Who holds an add-on. Read only. */

import { Button } from '@/components/ui/button';
import { planName } from '@/lib/licensing/scope';
import type { DialogProps, LicensingDialog } from '../tab-props';
import { Avatar, DialogFrame, plural } from '../parts-b/kit';

export default function SeePeopleDialog({ s, dialog, close }: DialogProps<Extract<LicensingDialog, { type: 'see-people' }>>) {
  const item = s.addonCatalogue.find((a) => a.id === dialog.addonId);
  const held = s.heldAddons.find((h) => h.addonId === dialog.addonId);
  if (!item) return null;
  const people = s.people.filter((p) => held?.assignedPersonIds.includes(p.id));
  return (
    <DialogFrame title={item.name} desc={`${plural(people.length, 'person')} of ${held?.qty ?? 0} purchased`} close={close} footer={<Button variant="secondary" onClick={close}>Close</Button>}>
      {people.length === 0 ? (
        <p className="text-sm text-gray-500">Nobody is assigned yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {people.map((p) => {
            const seat = s.seats.find((x) => x.personId === p.id && x.status !== 'revoked');
            return (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Avatar name={p.name} />
                <span className="grow"><span className="font-medium">{p.name}</span><span className="block text-xs text-gray-500">{p.email}</span></span>
                <span className="text-xs text-gray-600">{seat ? planName(s, seat.planUuid) : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </DialogFrame>
  );
}
