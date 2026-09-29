/**
 * Domain types for the Activity → Channels area (Phase 1: frontend + mock
 * data only, per the UCAAS Inbox & Conversation brief). A "channel type" is a
 * kind of connection (Website, WhatsApp, SMS, ...); an "inbox" is one
 * configured instance of a channel type that conversations flow through.
 */

/** Every channel type the requirement doc lists, plus the extra ones shown
 * in the design reference (API, Line, Voice) so the picker matches it. */
export type ChannelTypeKey =
  | 'website'
  | 'facebook'
  | 'whatsapp'
  | 'sms'
  | 'mms'
  | 'email'
  | 'telegram'
  | 'instagram'
  | 'rcs'
  | 'voice';

export interface ChannelTypeDefinition {
  key: ChannelTypeKey;
  label: string;
  description: string;
  /** false renders the picker card disabled/greyed with a "Coming soon" note,
   * matching the design reference — flips to true as each provider lands. */
  available: boolean;
  /** Icon name from src/assets/icons (IconType) used on the picker card. */
  icon: string;
}

export type InboxConnectionStatus = 'connected' | 'pending' | 'disconnected';

/** One configured inbox — a channel type instance a conversation can belong to. */
export interface Inbox {
  id: string;
  channelType: ChannelTypeKey;
  /** Display name, e.g. "1234" (a DID), "Support Widget", "billing@acme.com". */
  name: string;
  /** Secondary identifier shown under the name — domain, phone number, handle. */
  identifier?: string;
  status: InboxConnectionStatus;
  /** Agent ids with access to this inbox's conversations. Empty = everyone. */
  agentIds: string[];
  createdAt: string;
  /** Inbox#avatar_url (Phase 7, task #7) -- empty/undefined when no avatar
   * is attached. Requires the same Authorization bearer token every other
   * inbox-api resource does (see services/api/inbox-api.tsx's
   * InboxApiInbox#avatar_url comment) -- render through
   * components/custom/inbox-avatar.tsx, never a plain <img src>. */
  avatarUrl?: string;
  /** Safe, allowlisted fields from the inbox's polymorphic `channel` record
   * (see Inbox#channel_summary on the backend) — currently populated only
   * for Website (Channel::WebWidget) inboxes: `websiteToken` is what the
   * embed snippet's `websiteToken:` is built from (done-step.tsx), never
   * the channel's `hmac_token` signing secret. Undefined for channel types
   * the backend hasn't opted into exposing yet. */
  channelData?: {
    websiteToken?: string;
    widgetColor?: string;
    welcomeTitle?: string;
    welcomeTagline?: string;
    websiteUrl?: string;
  };
}

export interface InboxAgent {
  id: string;
  name: string;
  email: string;
  avatarColor?: string;
}

/** New-inbox draft carried across the wizard's steps before it's POSTed to
 * inbox-api (see hooks/channels/use-inboxes.ts#addInbox and
 * lib/channels/channel-type-mapping.ts#buildChannelAttributes). */
export interface AddInboxDraft {
  channelType: ChannelTypeKey | null;
  name: string;
  /** Legacy single free-text field, unused now that channel-specific
   * fields are collected via `channelFields` below — kept so existing
   * callers of AddInboxDraft don't need every field to change type at
   * once; always empty in practice from the current wizard. */
  identifier: string;
  /** Channel-specific field values keyed by CHANNEL_EXTRA_FIELDS' `key`
   * (e.g. `{ phone_number: '+1...', phone_number_id: '...' }` for
   * WhatsApp) — see lib/channels/channel-type-mapping.ts. */
  channelFields: Record<string, string>;
  agentIds: string[];
}
