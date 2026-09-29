import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import { assignSms10dlcNumbers, getSms10dlcTwilioAccounts, type Sms10dlcCampaign } from '@/services/api/inbox-api';
import { apiErrorMessage } from './constants';

/**
 * Adds Twilio SMS inboxes' numbers to an approved campaign's Messaging Service
 * (POST /api/sms_10dlc/campaigns/:id/assign_numbers). Only inboxes on the
 * campaign's own Twilio account are offered -- Twilio can't add a number from
 * another account, and inbox-api refuses it per inbox anyway. Results come
 * back per inbox, so one bad number doesn't hide the others.
 */
const AssignInboxesDialog = ({ campaign, onClose }: { campaign: Sms10dlcCampaign; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const accountSid = campaign.inbox?.twilio_account_sid;
  const alreadyIn = new Set(campaign.phone_assignments.filter((a) => a.status !== 'failed').map((a) => a.inbox_id));
  const [selected, setSelected] = useState<number[]>([]);
  const [results, setResults] = useState<{ inbox_id: number; status: string; message?: string }[] | null>(null);

  const accounts = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc', 'twilio-accounts'],
    queryFn: () => getSms10dlcTwilioAccounts().then((r) => r.data.data),
  });
  const inboxes = useMemo(
    () => (accounts.data || []).find((a) => a.twilio_account_sid === accountSid)?.inboxes || [],
    [accounts.data, accountSid],
  );
  const nameOf = (id: number) => inboxes.find((i) => i.id === id)?.name || `Inbox ${id}`;

  const assign = useMutation({
    mutationFn: () => assignSms10dlcNumbers(campaign.id, selected).then((r) => r.data.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-10dlc'] });
      setResults(data.assignments);
      const failed = data.assignments.filter((a) => a.status === 'error' || a.status === 'failed').length;
      handleAlert({
        type: failed ? 'error' : 'success',
        text: failed ? `${failed} of ${data.assignments.length} number(s) could not be added.` : 'Numbers added. Carrier approval can take a few days.',
      });
    },
    onError: (error) => handleAlert({ type: 'error', text: apiErrorMessage(error, 'Could not add the numbers.') }),
  });

  const toggle = (id: number) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add inboxes to this campaign</DialogTitle>
          <DialogDescription>
            Twilio SMS inboxes on account {accountSid || '—'}. Their numbers join the campaign's
            Messaging Service and are registered with carriers.
          </DialogDescription>
        </DialogHeader>

        {results ? (
          <div className="flex flex-col gap-2">
            {results.map((r) => (
              <div key={r.inbox_id} className="flex items-start justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm">
                <span className="font-medium text-gray-900">{nameOf(r.inbox_id)}</span>
                <span className={r.status === 'error' || r.status === 'failed' ? 'text-right text-xs text-red-600' : 'text-xs text-green-700'}>
                  {r.message || (r.status === 'assigned' ? 'Registered' : 'Added, waiting for carriers')}
                </span>
              </div>
            ))}
            <Button type="button" variant="primary" className="mt-2 w-fit" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {accounts.isLoading && <p className="text-sm text-gray-500">Loading inboxes…</p>}
            {!accounts.isLoading && inboxes.length === 0 && (
              <p className="text-sm text-gray-500">No Twilio SMS inbox on this account.</p>
            )}
            {inboxes.map((inbox) => {
              const inCampaign = alreadyIn.has(inbox.id);
              return (
                <label
                  key={inbox.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 ${inCampaign ? 'opacity-60' : 'cursor-pointer hover:bg-gray-50'}`}
                >
                  <span className="flex items-center gap-2">
                    <Checkbox checked={inCampaign || selected.includes(inbox.id)} disabled={inCampaign} onCheckedChange={() => toggle(inbox.id)} />
                    <span className="text-sm text-gray-900">{inbox.name}</span>
                  </span>
                  <span className="text-xs text-gray-500">{inCampaign ? 'Already in campaign' : inbox.phone_number || ''}</span>
                </label>
              );
            })}
            <Button
              type="button"
              variant="primary"
              className="mt-2 w-fit"
              disabled={selected.length === 0 || assign.isPending}
              onClick={() => assign.mutate()}
            >
              {assign.isPending ? 'Adding…' : `Add ${selected.length || ''} inbox${selected.length === 1 ? '' : 'es'}`}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default AssignInboxesDialog;
