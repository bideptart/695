/**
 * The note an agent types during wrap-up.
 *
 * Wrap-up shipped with outcome buttons and an "Add Notes" button that jumps to
 * a different tab of the maxi dialer - so an agent in the floating dialer, or
 * one racing the wrap-up clock, had nowhere to type. On 13 Sep the owner's
 * verdict was simply that there is no place to write anything about the call.
 *
 * The note is saved through the same endpoint and the same payload shape the
 * Notes tab already uses (`addDispositionInLeadContatc` with a `note` object),
 * against the same lead and the same call the disposition is saved against, so
 * nothing new is stored and nothing existing changes. This module only builds
 * that payload, and only when there is genuinely something and somewhere to
 * save: it is the part worth testing without a browser.
 */

export type WrapupNoteSource = 'LEAD' | 'QUEUE';

export type WrapupNotePayload = {
  note: {
    note: string;
    name: string | null;
    extension: string | null;
    user_uuid: string | null;
    createdAt: string;
  };
  contactId: string | null;
  contactName: string | null;
  contactPhone: string;
  sipCallId: string;
  source: WrapupNoteSource;
  serviceDetail: { name: string | null; type: string | null; uuid: string };
  wrap_time_sec: number | null;
  campaignNumberId: string | null;
  queueUuid: string | null;
};

const clean = (value: unknown): string => String(value ?? '').trim();
const nullable = (value: unknown): string | null => {
  const text = clean(value);
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower === 'undefined' || lower === 'null') return null;
  return text;
};

export const headerValue = (
  headers: Record<string, string[] | undefined> | undefined,
  headerName: string,
): string => {
  if (!headers) return '';
  const wanted = headerName.trim().toLowerCase();
  const match = Object.entries(headers).find(([name]) => name.trim().toLowerCase() === wanted);
  if (!match) return '';
  const [, values] = match;
  if (!Array.isArray(values) || values.length === 0) return '';
  return clean(values[0]);
};

/** The longest a wrap-up note may be, so a stuck key cannot post a novel. */
export const WRAPUP_NOTE_MAX_LENGTH = 2000;

/**
 * Build the note payload for `session`, or null when there is nothing to save.
 *
 * Returns null for: empty text, a session that is neither a queue nor a
 * campaign call, and a call with no id to hang the note on.
 */
export const buildWrapupNotePayload = (input: {
  session: any;
  user: any;
  text: unknown;
  now?: Date;
}): WrapupNotePayload | null => {
  const text = clean(input.text).slice(0, WRAPUP_NOTE_MAX_LENGTH);
  if (!text) return null;

  const session = input.session;
  if (!session) return null;

  const queueId = clean(session?.queueMetaData?.id);
  const campaignId = clean(session?.campaignMetaData?.id);
  const forwardType = headerValue(session?.headers, 'x-forwardtype').toUpperCase();
  const forceCampaign = Boolean(queueId && campaignId) && forwardType === 'CAMPAIGN';
  const isCampaign = forceCampaign ? true : Boolean(campaignId);
  const isQueue = forceCampaign ? false : Boolean(queueId);
  if (!isCampaign && !isQueue) return null;

  const sipCallId =
    clean(session?.liveCallData?.sip_call_id) ||
    headerValue(session?.headers, 'x-cid') ||
    headerValue(session?.headers, 'call-id') ||
    clean(session?.id);
  if (!sipCallId) return null;

  const user = input.user;
  const userName = clean(
    `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`,
  );
  const contactPhone =
    headerValue(session?.headers, 'x-originalnumber') ||
    clean(session?.remoteNumber) ||
    clean(session?.liveCallData?.called_number);
  const contactName =
    nullable(session?.liveCallData?.contact_name) ??
    nullable(
      `${session?.contactInfo?.name?.first || ''} ${session?.contactInfo?.name?.last || ''}`,
    ) ??
    nullable(session?.remoteName);

  if (isCampaign) {
    return {
      note: {
        note: text,
        name: nullable(userName),
        extension: nullable(user?.user_info?.extension),
        user_uuid: nullable(user?.uuid),
        createdAt: (input.now ?? new Date()).toISOString(),
      },
      contactId:
        nullable(session?.liveCallData?.contact_uuid) ??
        nullable(headerValue(session?.headers, 'x-contactuuid')),
      contactName,
      contactPhone,
      sipCallId,
      source: 'LEAD',
      serviceDetail: {
        name:
          nullable(session?.campaignMetaData?.response?.name) ??
          nullable(session?.liveCallData?.campaign_name),
        type:
          nullable(session?.campaignMetaData?.response?.dialMethod) ??
          nullable(session?.liveCallData?.campaign_type) ??
          'CAMPAIGN',
        uuid: campaignId,
      },
      wrap_time_sec: null,
      campaignNumberId:
        nullable(session?.liveCallData?.campaign_number_uuid) ??
        nullable(headerValue(session?.headers, 'x-campaignnumberuuid')),
      queueUuid: null,
    };
  }

  return {
    note: {
      note: text,
      name: nullable(userName),
      extension: nullable(user?.user_info?.extension),
      user_uuid: nullable(user?.uuid),
      createdAt: (input.now ?? new Date()).toISOString(),
    },
    contactId: nullable(session?.contactInfo?._id),
    contactName,
    contactPhone,
    sipCallId,
    source: 'QUEUE',
    serviceDetail: {
      name: nullable(session?.queueMetaData?.response?.name),
      type: 'QUEUE',
      uuid: queueId,
    },
    wrap_time_sec: null,
    campaignNumberId: null,
    queueUuid: queueId,
  };
};
