import { inboxApiClient } from './inbox-axios';
import type { InboxApiEnvelope } from './inbox-api';

/**
 * WhatsApp broadcast campaigns — served by inbox-api (the Rails service),
 * not default-api: the campaign engine was ported there from
 * Floatchat-web-app (see mcm-repos/inbox-api app/models/whatsapp_campaign.rb
 * and friends), so these calls ride the inboxApiClient with the same bearer
 * token as the rest of the Messenger surface.
 *
 * Rails-flavoured REST rather than default-api's POST-everything: list is
 * GET with query params, member actions are POST /:id/<verb>.
 */

export interface WhatsappCampaign {
  id: number;
  company_uuid: string;
  provider?: 'meta' | 'twilio' | string;
  channel_whatsapp_id: number | null;
  channel_twilio_sms_id?: number | null;
  name: string;
  kind: 'text' | 'template';
  whatsapp_message_template_id: number | null;
  twilio_whatsapp_template_id?: number | null;
  template_name?: string | null;
  channel_phone_number?: string | null;
  body_text: string | null;
  template_variables: Record<string, string>;
  manual_numbers: string[];
  status:
    | 'draft'
    | 'queued'
    | 'preparing'
    | 'sending'
    | 'sent'
    | 'failed'
    | 'scheduled'
    | 'cancelled'
    | 'paused';
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  cost_per_message: string;
  total_cost: string;
  error_message: string | null;
  created_at: string;
}

export interface WhatsappCampaignRecipient {
  id: number;
  number: string;
  status: 'pending' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  provider_message_id: string | null;
  error_message: string | null;
  sent_at: string | null;
  failed_at: string | null;
}

export interface WhatsappCampaignStats {
  campaigns: number;
  active: number;
  messages_sent: number;
  messages_failed: number;
  connected_numbers: number;
  approved_templates: number;
}

export interface WhatsappBroadcastChannel {
  id: number;
  phone_number: string;
  display_phone_number?: string;
  provider: 'meta' | 'twilio' | string;
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
}

export interface WhatsappBroadcastTemplate {
  id: number;
  name: string;
  language: string;
  category: string | null;
  components: any;
  status: string;
  provider?: 'meta' | 'twilio' | string;
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
}

export const listWhatsappCampaigns = (params?: {
  q?: string;
  status?: string;
  take?: number;
  skip?: number;
}) =>
  inboxApiClient.get<InboxApiEnvelope<WhatsappCampaign[]>>('/api/broadcasting/whatsapp-campaigns', { params });

export const listWhatsappBroadcastChannels = () =>
  inboxApiClient.get<InboxApiEnvelope<WhatsappBroadcastChannel[]>>(
    '/api/broadcasting/whatsapp-campaigns/channels',
  );

export const listWhatsappBroadcastTemplates = (params?: {
  provider?: 'meta' | 'twilio';
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
}) =>
  inboxApiClient.get<InboxApiEnvelope<WhatsappBroadcastTemplate[]>>(
    '/api/broadcasting/whatsapp-campaigns/templates',
    { params },
  );

export const getWhatsappCampaignStatsApi = () =>
  inboxApiClient.get<InboxApiEnvelope<WhatsappCampaignStats>>('/api/broadcasting/whatsapp-campaigns/stats');

export const createWhatsappCampaignApi = (payload: {
  name: string;
  kind: 'text' | 'template';
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
  whatsapp_message_template_id?: number;
  twilio_whatsapp_template_id?: number;
  body_text?: string;
  template_variables?: Record<string, string>;
  manual_numbers: string | string[];
  scheduled_at?: string;
  cost_per_message?: number;
}) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappCampaign>>('/api/broadcasting/whatsapp-campaigns', {
    whatsapp_campaign: payload,
  });

/* sendImmediately: true clears a stale scheduled_at server-side first —
 * needed when this is a "Send now" on an already-scheduled/paused campaign
 * (Scheduled tab), not a fresh compose send whose scheduled_at is already
 * empty. See WhatsappCampaignsController#send_campaign's header comment. */
export const sendWhatsappCampaignApi = (id: number, sendImmediately = false) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappCampaign>>(`/api/broadcasting/whatsapp-campaigns/${id}/send`, {
    send_immediately: sendImmediately,
  });

export const cancelWhatsappCampaignApi = (id: number) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappCampaign>>(`/api/broadcasting/whatsapp-campaigns/${id}/cancel`);

export const pauseWhatsappCampaignApi = (id: number) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappCampaign>>(`/api/broadcasting/whatsapp-campaigns/${id}/pause`);

export const resumeWhatsappCampaignApi = (id: number) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappCampaign>>(`/api/broadcasting/whatsapp-campaigns/${id}/resume`);

export const deleteWhatsappCampaignApi = (id: number) =>
  inboxApiClient.delete<void>(`/api/broadcasting/whatsapp-campaigns/${id}`);

export const getWhatsappCampaignRecipientsApi = (
  id: number,
  params?: { status?: string; take?: number; skip?: number },
) =>
  inboxApiClient.get<InboxApiEnvelope<WhatsappCampaignRecipient[]>>(
    `/api/broadcasting/whatsapp-campaigns/${id}/recipients`,
    { params },
  );

/* ------------------------------------------------------------------ */
/* WhatsApp Templates (Admin Settings > Templates > WhatsApp)           */
/* inbox-api: Meta Channel::Whatsapp OR Twilio Channel::TwilioSms.      */
/* Submit goes to Meta Graph or Twilio Content API — never an in-app    */
/* / super-admin approval step.                                         */
/* ------------------------------------------------------------------ */

export type WhatsappTemplateProvider = 'meta' | 'twilio';

export interface WhatsappAdminTemplate {
  id: number;
  provider: WhatsappTemplateProvider;
  company_uuid: string;
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
  name: string;
  language: string;
  category: string;
  components: any[];
  status: string;
  meta_template_id?: string | null;
  content_sid?: string | null;
  rejection_reason?: string | null;
  submitted_at?: string | null;
  approved_at?: string | null;
  display_phone_number?: string | null;
  phone_number?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface WhatsappAdminNumber {
  id: number;
  provider: WhatsappTemplateProvider;
  channel_whatsapp_id?: number;
  channel_twilio_sms_id?: number;
  phone_number: string;
  display_phone_number: string;
  label?: string;
}

const templateErrorMessage = (error: any, fallback: string) =>
  error?.response?.data?.message ||
  error?.response?.data?.error?.message ||
  fallback;

/** TableManager expects default-api's nested `data.data.result.rows` envelope. */
export const listWhatsappAdminTemplates = async (params?: {
  page?: number;
  limit?: number;
  search?: string;
  channel_whatsapp_id?: number | string;
  channel_twilio_sms_id?: number | string;
  provider?: WhatsappTemplateProvider;
  filter?: { key: string; value: string }[];
}) => {
  const nameFilter = params?.filter?.find((f) => f.key === 'name')?.value;
  const res = await inboxApiClient.get<
    InboxApiEnvelope<{
      message: string;
      result: {
        rows: WhatsappAdminTemplate[];
        total: number;
        totalPages: number;
        currentPage: number;
        limit: number;
      };
    }>
  >('/api/broadcasting/whatsapp-templates', {
    params: {
      page: params?.page,
      limit: params?.limit,
      search: params?.search || nameFilter || undefined,
      channel_whatsapp_id: params?.channel_whatsapp_id || undefined,
      channel_twilio_sms_id: params?.channel_twilio_sms_id || undefined,
      provider: params?.provider || undefined,
    },
  });
  return {
    ...res,
    data: {
      success: true,
      data: res.data.data,
    },
  };
};

export const listWhatsappAdminNumbers = () =>
  inboxApiClient.get<InboxApiEnvelope<WhatsappAdminNumber[]>>('/api/broadcasting/whatsapp-templates/channels');

export const createWhatsappAdminTemplate = (payload: {
  provider: WhatsappTemplateProvider;
  channel_whatsapp_id?: number | string;
  channel_twilio_sms_id?: number | string;
  name: string;
  language: string;
  category: string;
  components: any[];
}) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappAdminTemplate>>('/api/broadcasting/whatsapp-templates', payload);

export const updateWhatsappAdminTemplate = (payload: {
  id: number | string;
  provider: WhatsappTemplateProvider;
  channel_whatsapp_id?: number | string;
  channel_twilio_sms_id?: number | string;
  name?: string;
  language?: string;
  category?: string;
  components?: any[];
}) => {
  const { id, ...body } = payload;
  return inboxApiClient.patch<InboxApiEnvelope<WhatsappAdminTemplate>>(
    `/api/broadcasting/whatsapp-templates/${id}`,
    body,
    { params: { provider: body.provider } },
  );
};

export const submitWhatsappAdminTemplate = (payload: {
  id: number | string;
  provider: WhatsappTemplateProvider;
}) =>
  inboxApiClient.post<InboxApiEnvelope<WhatsappAdminTemplate>>(
    `/api/broadcasting/whatsapp-templates/${payload.id}/submit`,
    {},
    { params: { provider: payload.provider } },
  );

export const deleteWhatsappAdminTemplate = (payload: {
  id: number | string;
  provider: WhatsappTemplateProvider;
}) =>
  inboxApiClient.delete<{ success: boolean; message?: string }>(
    `/api/broadcasting/whatsapp-templates/${payload.id}`,
    { params: { provider: payload.provider } },
  );

export const syncWhatsappAdminTemplates = (payload: {
  provider: WhatsappTemplateProvider;
  channel_whatsapp_id?: number | string;
  channel_twilio_sms_id?: number | string;
}) =>
  inboxApiClient.post<InboxApiEnvelope<{ updated: number; total: number }>>(
    '/api/broadcasting/whatsapp-templates/sync',
    payload,
  );

export { templateErrorMessage };
