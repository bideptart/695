import { getGroupList } from '@/services/api';
import { inboxApiClient } from '@/services/api/inbox-axios';
import type { InboxApiEnvelope } from '@/services/api/inbox-api';

import type {
  DeliveryCampaign,
  DeliveryRecipient,
  DltEntity,
  ScheduledCampaign,
  SmsBroadcastTemplate,
  SmsContactGroup,
  SmsSenderId,
} from './sms';

/**
 * Real inbox-api / contact-api client for SMS broadcasting screens.
 *
 * Shapes match the former mock module so screens only change behaviour,
 * not imports. Contact groups come from contact-api (default-api proxy);
 * everything else is inbox-api under `/api/...`.
 */

export interface CampaignProgress {
  total: number;
  queued: number;
  sent: number;
  delivered: number;
  failed: number;
}

const unwrap = <T>(response: { data: InboxApiEnvelope<T> }): T => {
  if (!response.data?.success) {
    throw new Error(
      (response.data as { error?: { message?: string } })?.error?.message || 'Request failed',
    );
  }
  return response.data.data;
};

/* -------------------------------------------------------------- compliance */

export const fetchDltEntities = async (): Promise<DltEntity[]> => {
  const data = unwrap(await inboxApiClient.get<InboxApiEnvelope<DltEntity[]>>('/api/broadcasting/dlt_entities'));
  return data ?? [];
};

export const createDltEntity = async (input: {
  entity_name: string;
  entity_id: string;
  documents?: File[];
}): Promise<DltEntity> => {
  if (input.documents?.length) {
    const form = new FormData();
    form.append('dlt_entity[entity_name]', input.entity_name);
    form.append('dlt_entity[entity_id]', input.entity_id);
    form.append('dlt_entity[entity_type]', 'Principal Entity');
    input.documents.forEach((file) => form.append('dlt_entity[documents][]', file));
    return unwrap(
      await inboxApiClient.post<InboxApiEnvelope<DltEntity>>('/api/broadcasting/dlt_entities', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      }),
    );
  }

  return unwrap(
    await inboxApiClient.post<InboxApiEnvelope<DltEntity>>('/api/broadcasting/dlt_entities', {
      dlt_entity: {
        entity_name: input.entity_name,
        entity_id: input.entity_id,
        entity_type: 'Principal Entity',
      },
    }),
  );
};

export const approveDltEntity = async (id: number): Promise<DltEntity> =>
  unwrap(await inboxApiClient.post<InboxApiEnvelope<DltEntity>>(`/api/broadcasting/dlt_entities/${id}/approve`));

export const rejectDltEntity = async (id: number, rejection_reason: string): Promise<DltEntity> =>
  unwrap(
    await inboxApiClient.post<InboxApiEnvelope<DltEntity>>(`/api/broadcasting/dlt_entities/${id}/reject`, {
      rejection_reason,
    }),
  );

export const fetchSenderIds = async (): Promise<SmsSenderId[]> => {
  const data = unwrap(
    await inboxApiClient.get<InboxApiEnvelope<SmsSenderId[]>>('/api/broadcasting/sms_sender_ids'),
  );
  return data ?? [];
};

export const createSenderId = async (input: {
  sender_id: string;
  header: string | null;
  entity: string;
  dlt_id: string | null;
  operator: string | null;
  dlt_entity_id?: number | null;
}): Promise<SmsSenderId> =>
  unwrap(
    await inboxApiClient.post<InboxApiEnvelope<SmsSenderId>>('/api/broadcasting/sms_sender_ids', {
      sms_sender_id: input,
    }),
  );

export const approveSenderId = async (id: number): Promise<SmsSenderId> =>
  unwrap(
    await inboxApiClient.post<InboxApiEnvelope<SmsSenderId>>(`/api/broadcasting/sms_sender_ids/${id}/approve`),
  );

export const rejectSenderId = async (id: number, rejection_reason: string): Promise<SmsSenderId> =>
  unwrap(
    await inboxApiClient.post<InboxApiEnvelope<SmsSenderId>>(`/api/broadcasting/sms_sender_ids/${id}/reject`, {
      rejection_reason,
    }),
  );

/* --------------------------------------------------------------- templates */

export const fetchSmsTemplates = async (params?: {
  search?: string;
  status?: string;
}): Promise<SmsBroadcastTemplate[]> => {
  const data = unwrap(
    await inboxApiClient.get<InboxApiEnvelope<SmsBroadcastTemplate[]>>('/api/broadcasting/sms_templates', {
      params,
    }),
  );
  return data ?? [];
};

export const createSmsBroadcastTemplate = async (input: {
  name: string;
  message: string;
  dlt_template_id?: string | null;
  media_type?: string;
  sms_sender_id_id?: number | null;
}): Promise<SmsBroadcastTemplate> =>
  unwrap(
    await inboxApiClient.post<InboxApiEnvelope<SmsBroadcastTemplate>>('/api/broadcasting/sms_templates', {
      sms_template: {
        name: input.name,
        message: input.message,
        dlt_template_id: input.dlt_template_id || null,
        media_type: input.media_type || 'text',
        sms_sender_id_id: input.sms_sender_id_id ?? null,
      },
    }),
  );

export const updateSmsBroadcastTemplate = async (
  id: number,
  input: {
    name?: string;
    message?: string;
    dlt_template_id?: string | null;
    media_type?: string;
    sms_sender_id_id?: number | null;
  },
): Promise<SmsBroadcastTemplate> =>
  unwrap(
    await inboxApiClient.patch<InboxApiEnvelope<SmsBroadcastTemplate>>(`/api/broadcasting/sms_templates/${id}`, {
      sms_template: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.message !== undefined ? { message: input.message } : {}),
        ...(input.dlt_template_id !== undefined
          ? { dlt_template_id: input.dlt_template_id || null }
          : {}),
        ...(input.media_type !== undefined ? { media_type: input.media_type } : {}),
        ...(input.sms_sender_id_id !== undefined
          ? { sms_sender_id_id: input.sms_sender_id_id }
          : {}),
      },
    }),
  );

export const deleteSmsBroadcastTemplate = async (id: number): Promise<void> => {
  await inboxApiClient.delete(`/api/broadcasting/sms_templates/${id}`);
};

/** Map inbox-api rows into the shape the SMS Templates table/drawer already use. */
export const toSmsTemplateListRow = (template: SmsBroadcastTemplate) => ({
  id: template.id,
  uuid: String(template.id),
  name: template.name,
  bodyText: template.message,
  carrierTemplateId: template.dlt_template_id,
  mediaType: template.media_type || 'text',
  status: template.status || 'pending',
  createdAt: template.created_at,
  updatedAt: template.updated_at,
  rejection_reason: template.rejection_reason,
  senderId: template.sms_sender_id_id != null ? String(template.sms_sender_id_id) : '',
  segmentCount: 1,
});

/* ---------------------------------------------------------------- contacts */

export const fetchContactGroups = async (): Promise<SmsContactGroup[]> => {
  const response = await getGroupList({ page: 1, limit: 1000 });
  const rows = response?.data?.data?.result?.rows || [];
  return rows.map((group: { _id: string; groupName?: string; name?: string; count?: number; contactCount?: number }) => ({
    id: group._id,
    name: group.groupName || group.name || 'Untitled group',
    contact_count: group.contactCount ?? group.count ?? 0,
  }));
};

/** Contact search — still local until a shared contact search endpoint is wired. */
export const searchContacts = async (
  query: string,
): Promise<{ id: number; name: string; phone: string }[]> => {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  /* Groups cover bulk To; free-typed numbers fill the rest. A dedicated
     contact search can replace this without touching the composer. */
  return [];
};

/* ------------------------------------------------------------------- cost */

export const estimateCostCents = async (input: {
  recipientCount: number;
  partsPerRecipient: number;
}): Promise<number> => {
  /* Billing not wired — keep the meter moving with a flat stand-in rate. */
  const PER_SEGMENT_CENTS = 12;
  return input.recipientCount * Math.max(input.partsPerRecipient, 1) * PER_SEGMENT_CENTS;
};

export const fetchWalletBalanceCents = async (): Promise<number> => 0;

/* ---------------------------------------------------------------- delivery */

export interface DeliveryStats {
  submitted: number;
  delivered: number;
  failed: number;
  sent: number;
  pending: number;
}

export const fetchDeliveryStats = async (params?: {
  range?: string;
  from?: string;
  to?: string;
}): Promise<DeliveryStats> =>
  unwrap(
    await inboxApiClient.get<InboxApiEnvelope<DeliveryStats>>('/api/broadcasting/sms_campaigns/stats', {
      params,
    }),
  );

export const fetchDeliveryCampaigns = async (params: {
  search?: string;
  take?: number;
  skip?: number;
  range?: string;
  from?: string;
  to?: string;
}): Promise<{ data: DeliveryCampaign[]; total: number }> => {
  const payload = unwrap(
    await inboxApiClient.get<InboxApiEnvelope<{ data: DeliveryCampaign[]; total: number }>>(
      '/api/broadcasting/sms_campaigns',
      {
        params: {
          q: params.search || undefined,
          take: params.take,
          skip: params.skip,
          range: params.range,
          from: params.from,
          to: params.to,
        },
      },
    ),
  );
  return { data: payload?.data ?? [], total: payload?.total ?? 0 };
};

export const fetchCampaignRecipients = async (
  campaignId: number,
  page = 1,
): Promise<{
  data: DeliveryRecipient[];
  meta: { currentPage: number; totalPages: number; totalCount: number; perPage: number };
}> => {
  const payload = unwrap(
    await inboxApiClient.get<
      InboxApiEnvelope<{
        data: DeliveryRecipient[];
        meta: {
          current_page: number;
          total_pages: number;
          total_count: number;
          per_page: number;
        };
      }>
    >(`/api/broadcasting/sms_campaigns/${campaignId}/recipients`, { params: { page } }),
  );
  const meta = payload.meta;
  return {
    data: payload.data ?? [],
    meta: {
      currentPage: meta.current_page,
      totalPages: meta.total_pages,
      totalCount: meta.total_count,
      perPage: meta.per_page,
    },
  };
};

/* --------------------------------------------------------------- scheduled */

export const fetchScheduledCampaigns = async (): Promise<ScheduledCampaign[]> => {
  const data = unwrap(
    await inboxApiClient.get<InboxApiEnvelope<ScheduledCampaign[]>>('/api/broadcasting/sms_scheduled_campaigns'),
  );
  return data ?? [];
};

export const fetchScheduledCampaign = async (id: number): Promise<ScheduledCampaign> =>
  unwrap(
    await inboxApiClient.get<InboxApiEnvelope<ScheduledCampaign>>(
      `/api/broadcasting/sms_scheduled_campaigns/${id}`,
    ),
  );

export const updateScheduledCampaign = async (
  id: number,
  attrs: {
    body: string;
    scheduled_at: string;
    repeat_pattern: ScheduledCampaign['repeat_pattern'];
    repeat_timezone: string;
  },
): Promise<ScheduledCampaign[]> => {
  await inboxApiClient.patch(`/api/broadcasting/sms_campaigns/${id}`, { sms_campaign: attrs });
  return fetchScheduledCampaigns();
};

export const setScheduledCampaignPaused = async (id: number, paused: boolean) => {
  await inboxApiClient.post(`/api/broadcasting/sms_campaigns/${id}/${paused ? 'pause' : 'resume'}`);
  return fetchScheduledCampaigns();
};

export const cancelScheduledCampaign = async (id: number) => {
  await inboxApiClient.post(`/api/broadcasting/sms_campaigns/${id}/cancel`);
  return fetchScheduledCampaigns();
};

/* ------------------------------------------------------------------- send */

export const createSmsCampaign = async (input: {
  name: string;
  campaign_type: 'quick' | 'bulk_dlt';
  body: string;
  sms_sender_id_id?: number | null;
  sms_template_id?: number | null;
  contact_group_id?: string | null;
  recipients_raw?: string;
  scheduled_at?: string | null;
  repeat_pattern?: string | null;
  repeat_timezone?: string | null;
  sms_parts?: number;
}) =>
  unwrap(
    await inboxApiClient.post<InboxApiEnvelope<DeliveryCampaign>>('/api/broadcasting/sms_campaigns', {
      sms_campaign: input,
    }),
  );

/**
 * Creates the campaign. Immediate sends are queued by inbox-api on create
 * (Sms::CampaignSendService → smpp-gateway). Progress is polled from the
 * campaign row until it reaches a terminal status (socket also updates
 * Delivery / Scheduled screens).
 */
export const sendCampaign = (
  input: {
    name: string;
    campaign_type: 'quick' | 'bulk_dlt';
    body: string;
    sms_sender_id_id?: number | null;
    sms_template_id?: number | null;
    contact_group_id?: string | null;
    recipients_raw?: string;
    scheduled_at?: string | null;
    repeat_pattern?: string | null;
    repeat_timezone?: string | null;
    sms_parts?: number;
    recipientCount: number;
  },
  onProgress: (progress: CampaignProgress, done: boolean) => void,
) => {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const progressFrom = (campaign: DeliveryCampaign): CampaignProgress => {
    const total = campaign.total_recipients || input.recipientCount;
    const sent = campaign.sent_count || 0;
    const delivered = campaign.delivered_count || 0;
    const failed = campaign.failed_count || 0;
    return {
      total,
      queued: Math.max(total - sent, 0),
      sent,
      delivered,
      failed,
    };
  };

  const terminal = (status: string) =>
    ['sent', 'failed', 'cancelled'].includes(status);

  const poll = async (id: number, attempts = 0) => {
    if (cancelled) return;
    try {
      const campaign = unwrap(
        await inboxApiClient.get<InboxApiEnvelope<DeliveryCampaign>>(`/api/broadcasting/sms_campaigns/${id}`),
      );
      if (cancelled) return;
      const done = terminal(campaign.status) || attempts >= 60;
      onProgress(progressFrom(campaign), done);
      if (!done) {
        timer = setTimeout(() => poll(id, attempts + 1), 2000);
      }
    } catch {
      if (!cancelled) {
        onProgress(
          {
            total: input.recipientCount,
            queued: 0,
            sent: 0,
            delivered: 0,
            failed: input.recipientCount,
          },
          true,
        );
      }
    }
  };

  (async () => {
    try {
      const campaign = await createSmsCampaign(input);
      if (cancelled) return;

      if (input.scheduled_at || campaign.status === 'scheduled') {
        onProgress(
          {
            total: input.recipientCount,
            queued: 0,
            sent: 0,
            delivered: 0,
            failed: 0,
          },
          true,
        );
        return;
      }

      onProgress(progressFrom(campaign), false);
      await poll(campaign.id);
    } catch {
      if (!cancelled) {
        onProgress(
          {
            total: input.recipientCount,
            queued: 0,
            sent: 0,
            delivered: 0,
            failed: input.recipientCount,
          },
          true,
        );
      }
    }
  })();

  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
  };
};
