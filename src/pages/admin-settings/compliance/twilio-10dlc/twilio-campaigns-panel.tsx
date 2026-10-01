import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import SideDrawer from '@/components/custom/side-drawer';
import { handleAlert } from '@/lib/utils';
import { getSms10dlcCampaigns, submitSms10dlcCampaign, type Sms10dlcCampaign } from '@/services/api/inbox-api';
import { STATUS_LABEL, USE_CASES, apiErrorMessage, statusTone } from './constants';
import { StatusPill } from './form-fields';
import AssignInboxesDialog from './assign-inboxes-dialog';
import TwilioCampaignForm from './twilio-campaign-form';

/**
 * Compliance > 10DLC Campaigns, Twilio view (inbox-api
 * docs/sms-inbox-10dlc-plan.md). Submit creates the Messaging Service and the
 * A2P campaign at Twilio (brand must be approved); once the campaign is
 * approved, "Add inboxes" puts Twilio SMS inboxes' numbers into it.
 */
const labelForUseCase = (value: string) => USE_CASES.find((u) => u.value === value)?.label || value;

const TwilioCampaignsPanel = ({ search }: { search: string }) => {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Sms10dlcCampaign | null | undefined>(undefined);
  const [assigning, setAssigning] = useState<Sms10dlcCampaign | null>(null);

  const campaigns = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc', 'campaigns'],
    queryFn: () => getSms10dlcCampaigns().then((r) => r.data.data),
  });

  const submit = useMutation({
    mutationFn: (id: number) => submitSms10dlcCampaign(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-10dlc'] });
      handleAlert({ type: 'success', text: 'Campaign submitted. Carrier review usually takes a few days.' });
    },
    onError: (error) => {
      queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-10dlc'] });
      handleAlert({ type: 'error', text: apiErrorMessage(error, 'Twilio refused the campaign.') });
    },
  });

  const q = search.trim().toLowerCase();
  const rows = (campaigns.data || []).filter(
    (c) =>
      !q ||
      (c.brand?.business_name || '').toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.phone_assignments.some((a) => (a.inbox?.name || '').toLowerCase().includes(q)),
  );
  const forbidden = (campaigns.error as any)?.response?.status === 403;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">
          Campaigns registered through Twilio. Each one says what you text and to whom; inboxes' numbers are added to it.
        </p>
        <Button className="min-h-9" variant="outline" onClick={() => setEditing(null)}>
          New Twilio campaign
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500">
            <tr>
              <th className="px-4 py-2.5 font-medium">Campaign</th>
              <th className="px-4 py-2.5 font-medium">Brand</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Inboxes</th>
              <th className="px-4 py-2.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {campaigns.isLoading && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-gray-500">Loading…</td>
              </tr>
            )}
            {campaigns.isError && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-red-600">
                  {forbidden ? 'Only company admins can manage 10DLC.' : apiErrorMessage(campaigns.error, 'Could not load Twilio campaigns.')}
                </td>
              </tr>
            )}
            {!campaigns.isLoading && !campaigns.isError && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                  No Twilio campaigns yet. Create a brand first, then a campaign for it.
                </td>
              </tr>
            )}
            {rows.map((campaign) => (
              <tr key={campaign.id} className="border-t border-gray-100 align-top">
                <td className="px-4 py-3">
                  <div className="font-medium text-gray-900">{labelForUseCase(campaign.use_case)}</div>
                  <div className="max-w-[280px] truncate text-xs text-gray-500" title={campaign.description}>
                    {campaign.description}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs">
                  <div className="text-gray-900">{campaign.brand?.business_name || '—'}</div>
                  {campaign.brand && <div className="text-gray-500">Brand {STATUS_LABEL[campaign.brand.status].toLowerCase()}</div>}
                </td>
                <td className="px-4 py-3">
                  <StatusPill className={statusTone(campaign.status)}>{STATUS_LABEL[campaign.status]}</StatusPill>
                  {campaign.failure_reason && <p className="mt-1 max-w-[220px] text-xs text-red-600">{campaign.failure_reason}</p>}
                </td>
                <td className="px-4 py-3 text-xs">
                  {campaign.phone_assignments.length === 0 ? (
                    <span className="text-gray-400">None yet</span>
                  ) : (
                    campaign.phone_assignments.map((a) => (
                      <div key={a.id} className="flex flex-wrap items-center gap-1.5">
                        <span className="text-gray-900">{a.inbox?.name || `Inbox ${a.inbox_id}`}</span>
                        {a.inbox?.phone_number && <span className="text-gray-400">{a.inbox.phone_number}</span>}
                        <StatusPill className={statusTone(a.status)}>{a.status === 'assigned' ? 'Registered' : a.status}</StatusPill>
                        {a.failure_reason && <span className="w-full text-red-600">{a.failure_reason}</span>}
                      </div>
                    ))
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-col items-start gap-1.5">
                    {campaign.submittable && (
                      <Button size="sm" variant="primary" disabled={submit.isPending} onClick={() => submit.mutate(campaign.id)}>
                        Submit to Twilio
                      </Button>
                    )}
                    {campaign.status === 'approved' && (
                      <Button size="sm" variant="primary" onClick={() => setAssigning(campaign)}>
                        Add inboxes
                      </Button>
                    )}
                    {!['pending', 'approved'].includes(campaign.status) && (
                      <Button size="sm" variant="outline" onClick={() => setEditing(campaign)}>
                        Edit
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing !== undefined && (
        <SideDrawer
          width="min(960px, 84vw)"
          isOpen
          isTab={false}
          enableResponsive
          responsiveWidth="96vw"
          responsiveBreakpoint={1024}
          title={editing ? 'Edit Twilio campaign' : 'New Twilio campaign'}
          handleClose={() => setEditing(undefined)}
          content={<TwilioCampaignForm campaign={editing} onDone={() => setEditing(undefined)} />}
        />
      )}
      {assigning && <AssignInboxesDialog campaign={assigning} onClose={() => setAssigning(null)} />}
    </div>
  );
};

export default TwilioCampaignsPanel;
