/* Talk to sales: a plan sold through sales cannot be bought on the screen. A
   short note goes to the sales team; nothing changes until they reply. */

import { useState } from 'react';

import { formatCents, seatPrice } from '@/lib/licensing/rules';
import { cycleOf, fmtDay, planOf } from '@/lib/licensing/view';
import { Button } from '@/components/ui/button';

import type { DialogProps } from '../tab-props';
import { DialogShell } from '../parts/dialog-shell';
import { Note } from '../parts/ui';
import { useAction } from '../parts/use-action';

const TalkToSales = ({ s, api, apply, dialog, close }: DialogProps<Extract<import('../tab-props').LicensingDialog, { type: 'talk-to-sales' }>>) => {
  const plan = planOf(s, dialog.planUuid);
  const [note, setNote] = useState('');
  const act = useAction(apply);
  const price = plan ? seatPrice(plan, cycleOf(s)) : null;
  const earlier = s.salesRequests.find((r) => r.planUuid === dialog.planUuid && r.status === 'requested');

  if (!plan) {
    return (
      <DialogShell title="Talk to sales" close={close} footer={<Button onClick={close}>Close</Button>}>
        <Note tone="bad">This plan is no longer on the list. Close this and pick another plan.</Note>
      </DialogShell>
    );
  }

  const send = () => act.run(() => api.talkToSales(plan.uuid, note.trim()), close);

  return (
    <DialogShell
      title="Talk to sales"
      description="Plans sold through sales are set up with a person. Nothing changes until sales replies."
      close={close}
      footer={
        <>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={act.busy} onClick={send}>
            Send request
          </Button>
        </>
      }
    >
      <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm">
        <div className="font-semibold text-gray-900">{plan.plan_name}</div>
        {s.showPrices ? (
          <div className="text-gray-600">{price ? `${formatCents(price.perMonthCents)} per seat / month, sold through sales` : 'Priced on a quote'}</div>
        ) : null}
      </div>
      {earlier ? <Note>You already asked about this plan on {fmtDay(earlier.at)}. Sending again adds a second note to the same request.</Note> : null}
      <label className="block text-sm font-medium text-gray-900">
        Note for sales
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={4}
          maxLength={1000}
          placeholder="How many people, which locations, anything we should know."
          className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
        />
      </label>
      {act.error ? <Note tone="bad">{act.error}</Note> : null}
    </DialogShell>
  );
};

export default TalkToSales;
