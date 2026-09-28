/**
 * Stand-in data for the SMS broadcasting screens while `inbox-api` catches up.
 *
 * The shapes here are the contract, not a convenience: they are the reference
 * app's `bc_sender_ids` / `bc_sms_templates` / contact-group payloads rewritten
 * to MCM conventions — `company_uuid` for tenancy rather than `account_id`, and
 * snake_case fields as Rails serialises them. Swapping these for real calls
 * should be a change of import, not a change of component.
 */

/** Shared across entities, senders and templates — an approval is an approval. */
export type ApprovalStatus = 'approved' | 'pending' | 'rejected';

export interface SmsSenderId {
  id: number;
  sender_id: string;
  /** Only `approved` senders may be selected for a DLT send. */
  status: ApprovalStatus;
  dlt_entity_id: number | null;
  /** TRAI header ID registered against this sender. */
  header: string | null;
  /** Denormalised entity name, so the list needs no second lookup. */
  entity: string | null;
  /** Principal Entity ID the sender was registered under. */
  dlt_id: string | null;
  operator: string | null;
  /** Populated by the reviewer when `status` is `rejected`. */
  rejection_reason?: string | null;
}

export interface DltEntity {
  id: number;
  entity_name: string;
  /** Principal Entity ID — TRAI-issued and always numeric. */
  entity_id: string;
  entity_type: string;
  registered_on: string;
  status: ApprovalStatus;
  rejection_reason?: string | null;
}

/** Operators a sender ID is registered with, per the DLT portal. */
export const DLT_OPERATORS = ['Airtel', 'BSNL', 'JIO', 'VI', 'Videocon', 'Tata'];

export interface SmsBroadcastTemplate {
  id: number;
  name: string;
  message: string;
  /** Present only for DLT templates; its absence is what makes one "Quick". */
  dlt_template_id: string | null;
  /** Approved sender used for DLT templates (inbox-api FK). */
  sms_sender_id_id?: number | null;
  media_type?: string;
  status?: ApprovalStatus;
  created_at?: string;
  updated_at?: string;
  rejection_reason?: string | null;
}

export interface SmsContactGroup {
  /** contact-api uses Mongo `_id` strings; numeric ids only appear in mocks. */
  id: string | number;
  name: string;
  contact_count: number;
}

export const MOCK_DLT_ENTITIES: DltEntity[] = [
  {
    id: 11,
    entity_name: 'FloatChat Technologies Pvt Ltd',
    entity_id: '1101521340000012345',
    entity_type: 'Principal Entity',
    registered_on: '2026-03-14',
    status: 'approved',
  },
  {
    id: 12,
    entity_name: 'FloatChat Retail LLP',
    entity_id: '1101521340000067890',
    entity_type: 'Principal Entity',
    registered_on: '2026-08-02',
    status: 'pending',
  },
  {
    id: 13,
    entity_name: 'Floatchat Media',
    entity_id: '1101521340000044556',
    entity_type: 'Principal Entity',
    registered_on: '2026-07-21',
    status: 'rejected',
    rejection_reason:
      'The uploaded document does not match the entity name on the DLT portal. Re-upload the approved PE certificate showing "Floatchat Media" exactly as registered.',
  },
];

export const MOCK_SENDER_IDS: SmsSenderId[] = [
  {
    id: 1,
    sender_id: 'FLOATC',
    status: 'approved',
    dlt_entity_id: 11,
    header: '1102158930000012',
    entity: 'FloatChat Technologies Pvt Ltd',
    dlt_id: '1101521340000012345',
    operator: 'JIO',
  },
  {
    id: 2,
    sender_id: 'MCMALT',
    status: 'approved',
    dlt_entity_id: 11,
    header: '1102158930000034',
    entity: 'FloatChat Technologies Pvt Ltd',
    dlt_id: '1101521340000012345',
    operator: 'Airtel',
  },
  {
    id: 3,
    sender_id: 'PROMOS',
    status: 'pending',
    dlt_entity_id: 11,
    header: '1102158930000056',
    entity: 'FloatChat Technologies Pvt Ltd',
    dlt_id: '1101521340000012345',
    operator: 'VI',
  },
  {
    id: 4,
    sender_id: 'FCDEAL',
    status: 'rejected',
    dlt_entity_id: 11,
    header: null,
    entity: 'FloatChat Technologies Pvt Ltd',
    dlt_id: '1101521340000012345',
    operator: 'Airtel',
    rejection_reason:
      'Sender ID resembles a promotional header but was submitted on a transactional route. Re-register it under the promotional category.',
  },
];

export const MOCK_SMS_TEMPLATES: SmsBroadcastTemplate[] = [
  {
    id: 1,
    name: 'OTP verification',
    message: 'Your FloatChat verification code is {{code}}. It expires in 10 minutes.',
    dlt_template_id: '1307161234567890123',
  },
  {
    id: 2,
    name: 'Payment reminder',
    message: 'Hi {{name}}, invoice {{invoice_no}} of {{amount}} is due on {{due_date}}.',
    dlt_template_id: '1307161234567890124',
  },
  {
    id: 3,
    name: 'Weekend offer',
    message: 'Hey {{name}}! Flat 20% off this weekend. Reply STOP to opt out.',
    dlt_template_id: null,
  },
  {
    id: 4,
    name: 'Appointment confirmation',
    message: 'Your appointment is confirmed for {{date}} at {{time}}. See you soon!',
    dlt_template_id: null,
  },
];

export const MOCK_CONTACT_GROUPS: SmsContactGroup[] = [
  { id: 1, name: 'All customers', contact_count: 12480 },
  { id: 2, name: 'Trial signups', contact_count: 934 },
  { id: 3, name: 'Lapsed accounts', contact_count: 212 },
  { id: 4, name: 'India — Mumbai', contact_count: 3106 },
];

/* ------------------------------------------------------------------ delivery */

/** Lifecycle of a campaign as a whole. */
export type CampaignStatus =
  | 'draft'
  | 'queued'
  | 'preparing'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'scheduled'
  | 'paused'
  | 'cancelled';

/** Lifecycle of one recipient within a campaign. */
export type RecipientStatus =
  | 'pending'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'blocked'
  | 'unsubscribed';

export interface DeliveryCampaign {
  id: number;
  name: string;
  body: string;
  sender_name: string;
  status: CampaignStatus;
  total_recipients: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  /** Segments per message, so total billable SMS is this times recipients. */
  sms_parts: number;
  started_at: string | null;
  created_at: string;
}

export interface DeliveryRecipient {
  id: number;
  phone: string;
  status: RecipientStatus;
  /** Carrier's reason for a non-delivery; null when it went through. */
  error_message: string | null;
  sent_at: string | null;
  /** The carrier's own id, needed when raising a ticket with them. */
  provider_message_id: string | null;
}

export const MOCK_DELIVERY_CAMPAIGNS: DeliveryCampaign[] = [
  {
    id: 501,
    name: 'Diwali offer — Mumbai',
    body: 'Hey {{name}}! Flat 20% off this weekend. Reply STOP to opt out.',
    sender_name: 'PROMOS',
    status: 'sending',
    total_recipients: 3106,
    sent_count: 1840,
    delivered_count: 1602,
    failed_count: 44,
    sms_parts: 1,
    started_at: '2026-09-17T12:40:00Z',
    created_at: '2026-09-17T12:38:00Z',
  },
  {
    id: 502,
    name: 'Invoice reminder — September',
    body: 'Hi {{name}}, invoice {{invoice_no}} of {{amount}} is due on {{due_date}}.',
    sender_name: 'FLOATC',
    status: 'sent',
    total_recipients: 934,
    sent_count: 934,
    delivered_count: 902,
    failed_count: 32,
    sms_parts: 2,
    started_at: '2026-09-16T09:00:00Z',
    created_at: '2026-09-16T08:55:00Z',
  },
  {
    id: 503,
    name: 'OTP burst — login',
    body: 'Your FloatChat verification code is {{code}}. It expires in 10 minutes.',
    sender_name: 'FLOATC',
    status: 'sent',
    total_recipients: 12480,
    sent_count: 12480,
    delivered_count: 12331,
    failed_count: 149,
    sms_parts: 1,
    started_at: '2026-09-15T18:20:00Z',
    created_at: '2026-09-15T18:19:00Z',
  },
  {
    id: 504,
    name: 'Win-back — lapsed accounts',
    body: 'We miss you, {{name}}. Come back for 30% off your next three months.',
    sender_name: 'MCMALT',
    status: 'failed',
    total_recipients: 212,
    sent_count: 0,
    delivered_count: 0,
    failed_count: 212,
    sms_parts: 2,
    started_at: '2026-09-14T11:05:00Z',
    created_at: '2026-09-14T11:00:00Z',
  },
];

export const MOCK_DELIVERY_RECIPIENTS: DeliveryRecipient[] = [
  {
    id: 9001,
    phone: '+919820011223',
    status: 'delivered',
    error_message: null,
    sent_at: '2026-09-17T12:41:02Z',
    provider_message_id: 'a3f9c2e1-77bd-4a10-9e21-0c4b8f61d2aa',
  },
  {
    id: 9002,
    phone: '+919845566778',
    status: 'delivered',
    error_message: null,
    sent_at: '2026-09-17T12:41:03Z',
    provider_message_id: 'b7c1d4a8-21ef-4c33-8a70-5d2e9b03f1cc',
  },
  {
    id: 9003,
    phone: '+919900112233',
    status: 'failed',
    error_message: 'Absent subscriber — handset unreachable for 24h',
    sent_at: '2026-09-17T12:41:05Z',
    provider_message_id: 'c2e8f011-9a4d-4b66-bc12-7f30a5d9e4bb',
  },
  {
    id: 9004,
    phone: '+919812345678',
    status: 'sent',
    error_message: null,
    sent_at: '2026-09-17T12:41:07Z',
    provider_message_id: 'd5a0b7c3-4e12-49af-91d8-2b6c0e83a7dd',
  },
  {
    id: 9005,
    phone: '+919700998877',
    status: 'blocked',
    error_message: 'Recipient is on the DND registry for promotional traffic',
    sent_at: null,
    provider_message_id: null,
  },
  {
    id: 9006,
    phone: '+919665544332',
    status: 'queued',
    error_message: null,
    sent_at: null,
    provider_message_id: null,
  },
];

/* ----------------------------------------------------------------- scheduled */

export interface ScheduledCampaign {
  id: number;
  name: string;
  status: 'scheduled' | 'paused';
  scheduled_at: string;
  created_at: string;
  repeat_pattern: 'daily' | 'weekly' | 'monthly' | null;
  total_recipients: number;
  body: string;
  /** Kept with the schedule so a recurring send holds its local hour across DST. */
  repeat_timezone: string;
}

export const MOCK_SCHEDULED_CAMPAIGNS: ScheduledCampaign[] = [
  {
    id: 601,
    name: 'Weekly digest — all customers',
    status: 'scheduled',
    scheduled_at: '2026-09-21T04:00:00Z',
    created_at: '2026-09-15T10:12:00Z',
    repeat_pattern: 'weekly',
    total_recipients: 12480,
    body: 'Your weekly FloatChat digest is ready, {{name}}. Reply STOP to opt out.',
    repeat_timezone: 'Asia/Kolkata',
  },
  {
    id: 602,
    name: 'Trial day-7 nudge',
    status: 'scheduled',
    scheduled_at: '2026-09-18T09:30:00Z',
    created_at: '2026-09-16T16:45:00Z',
    repeat_pattern: null,
    total_recipients: 934,
    body: 'Hi {{name}}, your trial ends in 3 days. Upgrade to keep your number active.',
    repeat_timezone: 'Asia/Kolkata',
  },
  {
    id: 603,
    name: 'Month-end payment reminder',
    status: 'paused',
    scheduled_at: '2026-09-30T05:30:00Z',
    created_at: '2026-09-02T08:00:00Z',
    repeat_pattern: 'monthly',
    total_recipients: 3106,
    body: 'Reminder: invoice {{invoice_no}} of {{amount}} is due on {{due_date}}.',
    repeat_timezone: 'Asia/Kolkata',
  },
];
