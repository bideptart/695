import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import SideDrawer from '@/components/custom/side-drawer';
import { handleAlert } from '@/lib/utils';
import {
  getSms10dlcBrands,
  getSms10dlcCampaigns,
  submitSms10dlcBrand,
  submitSms10dlcCustomerProfile,
  type Sms10dlcBrand,
} from '@/services/api/inbox-api';
import { PROFILE_STATUS_LABEL, STATUS_LABEL, apiErrorMessage, statusTone } from './constants';
import { StatusPill } from './form-fields';
import TwilioBrandForm from './twilio-brand-form';

/**
 * Compliance > 10DLC Brands, Twilio view (inbox-api
 * docs/sms-inbox-10dlc-plan.md). Each brand shows the SMS inboxes under it --
 * every inbox whose number sits in one of the brand's campaigns -- which is
 * the "brand -> its inboxes" view asked for. Twilio registers in two steps:
 * business profile (Trust Hub), then brand.
 */
const TwilioBrandsPanel = ({ search }: { search: string }) => {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Sms10dlcBrand | null | undefined>(undefined);

  const brands = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc', 'brands'],
    queryFn: () => getSms10dlcBrands().then((r) => r.data.data),
  });
  const campaigns = useQuery({
    queryKey: ['inbox-api', 'sms-10dlc', 'campaigns'],
    queryFn: () => getSms10dlcCampaigns().then((r) => r.data.data),
  });

  const inboxesByBrand = useMemo(() => {
    const map: Record<number, { id: number; name: string; phone?: string | null; status: string }[]> = {};
    (campaigns.data || []).forEach((campaign) => {
      campaign.phone_assignments.forEach((a) => {
        (map[campaign.sms_10dlc_brand_id] ||= []).push({
          id: a.inbox_id,
          name: a.inbox?.name || `Inbox ${a.inbox_id}`,
          phone: a.inbox?.phone_number,
          status: a.status,
        });
      });
    });
    return map;
  }, [campaigns.data]);

  const onError = (error: unknown) => handleAlert({ type: 'error', text: apiErrorMessage(error, 'Twilio refused the submission.') });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['inbox-api', 'sms-10dlc'] });
  const submitProfile = useMutation({
    mutationFn: (id: number) => submitSms10dlcCustomerProfile(id),
    onSuccess: () => {
      refresh();
      handleAlert({ type: 'success', text: 'Business profile submitted to Twilio for review.' });
    },
    onError: (e) => {
      refresh();
      onError(e);
    },
  });
  const submitBrand = useMutation({
    mutationFn: (id: number) => submitSms10dlcBrand(id),
    onSuccess: () => {
      refresh();
      handleAlert({ type: 'success', text: 'Brand submitted for registration.' });
    },
    onError: (e) => {
      refresh();
      onError(e);
    },
  });

  const q = search.trim().toLowerCase();
  const rows = (brands.data || []).filter(
    (b) => !q || b.business_name.toLowerCase().includes(q) || (b.inbox?.name || '').toLowerCase().includes(q),
  );
  const forbidden = (brands.error as any)?.response?.status === 403;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">
          Brands registered through your company's own Twilio accounts, for Twilio SMS inboxes.
        </p>
        <Button className="min-h-9" variant="outline" onClick={() => setEditing(null)}>
          New Twilio brand
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500">
            <tr>
              <th className="px-4 py-2.5 font-medium">Brand</th>
              <th className="px-4 py-2.5 font-medium">Business profile</th>
              <th className="px-4 py-2.5 font-medium">Brand</th>
              <th className="px-4 py-2.5 font-medium">Campaigns</th>
              <th className="px-4 py-2.5 font-medium">Inboxes</th>
              <th className="px-4 py-2.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {brands.isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">Loading…</td>
              </tr>
            )}
            {brands.isError && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-red-600">
                  {forbidden ? 'Only company admins can manage 10DLC.' : apiErrorMessage(brands.error, 'Could not load Twilio brands.')}
                </td>
              </tr>
            )}
            {!brands.isLoading && !brands.isError && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  No Twilio brands yet. Create one to register a Twilio SMS inbox's number.
                </td>
              </tr>
            )}
            {rows.map((brand) => {
              const inboxes = inboxesByBrand[brand.id] || [];
              const editable = !['pending', 'approved'].includes(brand.status) && brand.customer_profile_status !== 'profile_pending';
              return (
                <tr key={brand.id} className="border-t border-gray-100 align-top">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{brand.business_name}</div>
                    <div className="text-xs text-gray-500">
                      {brand.inbox?.name}
                      {brand.inbox?.twilio_account_sid ? ` · ${brand.inbox.twilio_account_sid}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill className={statusTone(brand.customer_profile_status)}>
                      {PROFILE_STATUS_LABEL[brand.customer_profile_status]}
                    </StatusPill>
                    {brand.customer_profile_failure_reason && (
                      <p className="mt-1 max-w-[220px] text-xs text-red-600">{brand.customer_profile_failure_reason}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill className={statusTone(brand.status)}>{STATUS_LABEL[brand.status]}</StatusPill>
                    {brand.failure_reason && <p className="mt-1 max-w-[220px] text-xs text-red-600">{brand.failure_reason}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-600">
                    {brand.campaigns.length === 0
                      ? '—'
                      : brand.campaigns.map((c) => (
                          <div key={c.id}>
                            {c.use_case.replace(/_/g, ' ')} · {STATUS_LABEL[c.status]}
                          </div>
                        ))}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {inboxes.length === 0 ? (
                      <span className="text-gray-400">None yet</span>
                    ) : (
                      inboxes.map((inbox) => (
                        <div key={`${inbox.id}`} className="flex items-center gap-1.5">
                          <span className="text-gray-900">{inbox.name}</span>
                          {inbox.phone && <span className="text-gray-400">{inbox.phone}</span>}
                          <StatusPill className={statusTone(inbox.status)}>{inbox.status === 'assigned' ? 'Registered' : inbox.status}</StatusPill>
                        </div>
                      ))
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      {brand.profile_submittable && (
                        <Button size="sm" variant="primary" disabled={submitProfile.isPending} onClick={() => submitProfile.mutate(brand.id)}>
                          Submit business profile
                        </Button>
                      )}
                      {brand.submittable && (
                        <Button size="sm" variant="primary" disabled={submitBrand.isPending} onClick={() => submitBrand.mutate(brand.id)}>
                          Register brand
                        </Button>
                      )}
                      {editable && (
                        <Button size="sm" variant="outline" onClick={() => setEditing(brand)}>
                          Edit
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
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
          title={editing ? `Edit ${editing.business_name}` : 'New Twilio brand'}
          handleClose={() => setEditing(undefined)}
          content={<TwilioBrandForm brand={editing} onDone={() => setEditing(undefined)} />}
        />
      )}
    </div>
  );
};

export default TwilioBrandsPanel;
