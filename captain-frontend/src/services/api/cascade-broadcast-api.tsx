import { inboxApiClient } from './inbox-axios';
import type { InboxApiEnvelope } from './inbox-api';

/**
 * Cascade Broadcasting (Broadcasting > Cascade) — Api::CascadeCampaignsController
 * (mcm-repos/inbox-api). A campaign tries an ordered list of channels
 * ("stacks", e.g. rcs -> sms) per recipient, falling back to the next stack
 * on failure/timeout until delivered or the chain is exhausted. Own file
 * (rather than folded into inbox-api.tsx) since a campaign's nested
 * `stacks[]` doesn't fit that file's flat-campaign shape — mirrors
 * whatsapp-broadcast-api.tsx's own precedent for the same reason.
 */

export type CascadeCampaignStatus = 'draft' | 'running' | 'completed' | 'failed' | 'cancelled' | 'scheduled' | 'paused';
export type CascadeChannel = 'sms' | 'whatsapp' | 'rcs' | 'email';
export type CascadeRecipientStatus = 'queued' | 'in_progress' | 'delivered' | 'exhausted' | 'cancelled';

/** Per-channel config shape read by Broadcasting::Cascade::Dispatcher — see
 * that class's header comment for the exact keys each channel expects. */
export interface CascadeStackConfig {
  // sms
  sms_sender_id_id?: number;
  sms_template_id?: number | null;
  body?: string;
  // whatsapp
  provider?: 'meta' | 'twilio';
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
  kind?: 'text' | 'template';
  body_text?: string;
  template_id?: number;
  template_variables?: Record<string, string>;
  // rcs (also uses template_id/body_text above)
  inbox_id?: number;
  // email
  from_name?: string;
  from_email?: string;
  reply_to?: string;
  subject?: string;
  body_html?: string;
}

export interface CascadeStack {
  id?: number;
  position: number;
  channel: CascadeChannel;
  config: CascadeStackConfig;
  fallback_on_statuses: string[];
  timeout_minutes: number;
}

export interface CascadeCampaign {
  id: number;
  company_uuid: string;
  contact_group_id: number | null;
  contact_group?: { id: number; name: string };
  /** JSON-encoded array of {phone, first_name, last_name, company_name, email}
   * picked via the shared BroadcastRecipientPicker (contacts/lead-groups/CSV),
   * merged with contact_group members at send time -- see
   * Broadcasting::Cascade::ExecutionService#recipient_profiles. */
  recipients_raw?: string | null;
  name: string;
  status: CascadeCampaignStatus;
  total_recipients: number;
  recipients_delivered: number;
  recipients_exhausted: number;
  recipients_in_progress: number;
  recipients_cancelled: number;
  scheduled_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  stacks: CascadeStack[];
  furthest_stack_position?: number;
  failed_step_count?: number;
  created_at: string;
  updated_at: string;
}

export interface CascadeRecipient {
  id: number;
  campaign_id: number;
  contact_name?: string | null;
  contact_number?: string | null;
  contact_email?: string | null;
  status: CascadeRecipientStatus;
  current_stack_position: number;
  delivered_on_stack_position?: number | null;
  finished_at?: string | null;
  created_at: string;
}

export const getCascadeCampaigns = (params?: { q?: string; status?: string; take?: number; skip?: number }) =>
  inboxApiClient.get<InboxApiEnvelope<CascadeCampaign[]>>('/api/cascade_campaigns', { params });

export const getCascadeCampaign = (id: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<CascadeCampaign>>(`/api/cascade_campaigns/${id}`);

export const createCascadeCampaign = (data: {
  name: string;
  contact_group_id?: number | string | null;
  recipients_raw?: string | null;
  scheduled_at?: string | null;
  stacks: CascadeStack[];
}) => inboxApiClient.post<InboxApiEnvelope<CascadeCampaign>>('/api/cascade_campaigns', { cascade_campaign: data });

export const updateCascadeCampaign = (
  id: number | string,
  data: Partial<{
    name: string;
    contact_group_id: number | string | null;
    recipients_raw: string | null;
    scheduled_at: string | null;
    status: 'draft';
  }>,
) => inboxApiClient.patch<InboxApiEnvelope<CascadeCampaign>>(`/api/cascade_campaigns/${id}`, { cascade_campaign: data });

export const deleteCascadeCampaign = (id: number | string) => inboxApiClient.delete<void>(`/api/cascade_campaigns/${id}`);

export const startCascadeCampaign = (id: number | string, forceStart = false) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string }>>(`/api/cascade_campaigns/${id}/start`, {
    force_start: forceStart,
  });

export const cancelCascadeCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string }>>(`/api/cascade_campaigns/${id}/cancel`);

export const pauseCascadeCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: CascadeCampaign }>>(`/api/cascade_campaigns/${id}/pause`);

export const resumeCascadeCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: CascadeCampaign }>>(`/api/cascade_campaigns/${id}/resume`);

export const getCascadeCampaignRecipients = (id: number | string, params?: { take?: number; skip?: number }) =>
  inboxApiClient.get<InboxApiEnvelope<CascadeRecipient[]>>(`/api/cascade_campaigns/${id}/recipients`, { params });

export const getCascadeCampaignRecipientPreview = (id: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<{ recipient_count: number }>>(`/api/cascade_campaigns/${id}/recipient_preview`);
