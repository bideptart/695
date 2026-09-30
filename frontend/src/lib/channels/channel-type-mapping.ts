/**
 * Maps the Add Inbox wizard's UI vocabulary (ChannelTypeKey, e.g.
 * 'whatsapp') onto inbox-api's Rails STI channel_type strings (e.g.
 * "Channel::Whatsapp") and back, and builds the `channel_attributes`
 * object each channel type's model actually requires (see each
 * Channel::* model + its migration under mcm-repos/inbox-api for the
 * source of truth). Kept separate from lib/messenger/inbox-mappers.ts
 * (which maps the *read* side — inboxes/teams/labels/conversations for
 * the Chat nav sidebar) since this file is specific to the create-inbox
 * form and only needs to cover the channel types the wizard actually
 * offers (see mock/inbox/channel-types.ts's `available: true` rows).
 */
import type { ChannelTypeKey, Inbox, InboxConnectionStatus } from '@/interfaces/channel-interface';
import type { InboxApiInbox } from '@/services/api/inbox-api';

export const CHANNEL_TYPE_KEY_TO_STI: Partial<Record<ChannelTypeKey, string>> = {
  website: 'Channel::WebWidget',
  email: 'Channel::Email',
  whatsapp: 'Channel::Whatsapp',
  sms: 'Channel::Sms',
  facebook: 'Channel::FacebookPage',
  instagram: 'Channel::Instagram',
  telegram: 'Channel::Telegram',
  rcs: 'Channel::RcsInfobip',
};

export const STI_TO_CHANNEL_TYPE_KEY: Record<string, ChannelTypeKey> = {
  'Channel::WebWidget': 'website',
  'Channel::Email': 'email',
  'Channel::Api': 'website', // no dedicated picker card yet — groups with Website
  'Channel::Whatsapp': 'whatsapp',
  'Channel::WhatsappInfobip': 'whatsapp',
  'Channel::FacebookPage': 'facebook',
  'Channel::Instagram': 'instagram',
  'Channel::Telegram': 'telegram',
  'Channel::Sms': 'sms',
  'Channel::TwilioSms': 'sms',
  'Channel::RcsInfobip': 'rcs',
};

export interface ChannelExtraField {
  key: string;
  label: string;
  placeholder: string;
  required?: boolean;
  /** Rendered as a password-style input (access tokens/secrets) — still
   * sent as plain text in the request body, same as every other field
   * here; the channel model encrypts it at rest on the Rails side
   * (see e.g. Channel::Whatsapp's `encrypts :access_token`). */
  sensitive?: boolean;
}

/** The Create Inbox step's channel-specific fields, keyed by the same
 * ChannelTypeKey the picker step uses. Only channel types the wizard
 * actually offers (`available: true` in mock/inbox/channel-types.ts)
 * need an entry — this list grows alongside that one. */
export const CHANNEL_EXTRA_FIELDS: Partial<Record<ChannelTypeKey, ChannelExtraField[]>> = {
  website: [{ key: 'website_url', label: 'Website Domain', placeholder: 'e.g. acme.com' }],
  email: [
    { key: 'email', label: 'Email Address', placeholder: 'support@acme.com', required: true },
    {
      key: 'forward_to_email',
      label: 'Forward-to Email',
      placeholder: 'Leave blank to reuse the address above',
    },
  ],
  whatsapp: [
    {
      key: 'phone_number',
      label: 'WhatsApp Number',
      placeholder: '+1 (555) 000-0000',
      required: true,
    },
    {
      key: 'phone_number_id',
      label: 'Phone Number ID (Meta Cloud API)',
      placeholder: 'From Meta App > WhatsApp > API Setup',
      required: true,
    },
    {
      key: 'business_account_id',
      label: 'Business Account ID (Meta)',
      placeholder: 'Your WhatsApp Business Account ID',
      required: true,
    },
    {
      key: 'access_token',
      label: 'Access Token',
      placeholder: 'Optional for now — can be added later',
      sensitive: true,
    },
  ],
  sms: [
    {
      key: 'phone_number',
      label: 'Phone Number',
      placeholder: '+1 (555) 000-0000',
      required: true,
    },
    {
      key: 'provider_account_id',
      label: 'Bandwidth Account ID',
      placeholder: '',
      required: true,
    },
    {
      key: 'api_key',
      label: 'Bandwidth API Key',
      placeholder: '',
      required: true,
      sensitive: true,
    },
    {
      key: 'api_secret',
      label: 'Bandwidth API Secret',
      placeholder: '',
      required: true,
      sensitive: true,
    },
    {
      key: 'application_id',
      label: 'Bandwidth Application ID',
      placeholder: '',
      required: true,
    },
  ],
  facebook: [
    {
      key: 'page_id',
      label: 'Facebook Page ID',
      placeholder: 'e.g. 102938475610293',
      required: true,
    },
    {
      key: 'page_access_token',
      label: 'Page Access Token',
      placeholder: 'From your Facebook App',
      required: true,
      sensitive: true,
    },
    {
      key: 'user_access_token',
      label: 'User Access Token',
      placeholder: 'Optional — needed for some page management calls',
      sensitive: true,
    },
  ],
  instagram: [
    {
      key: 'instagram_id',
      label: 'Instagram Business Account ID',
      placeholder: 'e.g. 178414XXXXXXX',
      required: true,
    },
    {
      key: 'access_token',
      label: 'Access Token',
      placeholder: 'From your Facebook App (Instagram Graph API)',
      required: true,
      sensitive: true,
    },
  ],
  // Telegram has its own dedicated step (telegram-step.tsx) rather than
  // going through the generic Create Inbox form these other entries
  // serve, so this only documents the shape buildChannelAttributes's
  // 'telegram' case below expects — no CreateInboxStep field list reads
  // it. No bot_name here: Api::InboxesController#create_channel! now
  // derives it server-side from Telegram's own `getMe` response (see
  // TelegramChannelSetupService) instead of asking the agent to type
  // Telegram's own bot username by hand.
  telegram: [
    {
      key: 'bot_token',
      label: 'Bot Token',
      placeholder: 'e.g. 123456:ABC-token from @BotFather',
      required: true,
      sensitive: true,
    },
  ],
  // RCS inbox-creation flow build (rcs-inbox-settings-and-create-flow-build.md):
  // matching Floatchat-web-app's own RCS wizard, creation now asks only
  // for a name (CreateInboxStep already renders "Inbox Name" unconditionally
  // — an empty extra-fields list here is what makes that the ONLY field
  // for 'rcs'). sender_name/base_url/api_key move to the new inbox
  // settings page (rcs-inbox-settings.tsx) — Channel::RcsInfobip's
  // presence validations on those columns were relaxed to match (see
  // that model's own comment).
  rcs: [],
};

/** Builds POST /api/inboxes' `channel_attributes` from the wizard's
 * generic `Record<string,string>` field state — one branch per channel
 * type, matching exactly what that type's Channel::* model validates
 * (see Api::InboxesController#create_channel!). Falsy/blank optional
 * values are omitted rather than sent as `""`, so the model's own
 * column defaults apply. */
export function buildChannelAttributes(
  channelType: ChannelTypeKey,
  fields: Record<string, string>,
): Record<string, any> {
  const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

  switch (channelType) {
    case 'website':
      return {
        website_url: clean(fields.website_url),
        widget_color: clean(fields.widget_color),
        welcome_title: clean(fields.welcome_title),
        welcome_tagline: clean(fields.welcome_tagline),
      };
    case 'email': {
      // inbox-api's email channel supports both password-authenticated
      // IMAP/SMTP (provider 'other', the manual step) and Google/Microsoft
      // OAuth (provider 'google'/'microsoft', see email-step.tsx's OAuth
      // branch + GoogleEmailLoginService/MicrosoftEmailLoginService on the
      // backend) — an OAuth-connected channel force-enables imap_enabled/
      // smtp_enabled (both flows always wire up both directions) and
      // carries the exchanged tokens through instead of imap/smtp login+
      // password, which stay blank for it.
      const provider = clean(fields.provider) ?? 'other';
      const isOauth = provider === 'google' || provider === 'microsoft';
      return {
        email: clean(fields.email),
        forward_to_email: clean(fields.forward_to_email) ?? clean(fields.email),
        provider,
        imap_enabled: isOauth ? true : fields.imap_enabled === 'true',
        imap_address: clean(fields.imap_address),
        // The form shows '993'/'587' as placeholders when these are left
        // blank, which is display-only — it never wrote anything into
        // channelFields, so `undefined` used to reach the backend here and
        // the DB column's own `default: 0` silently took over instead
        // (Channel::Email#imap_port/smtp_port both default to 0, an invalid
        // port that makes every IMAP fetch/SMTP send fail). These fallbacks
        // make the actually-submitted value match what the placeholder
        // already implied.
        imap_port: clean(fields.imap_port) ? Number(fields.imap_port) : 993,
        imap_login: clean(fields.imap_login),
        imap_password: clean(fields.imap_password),
        imap_enable_ssl: fields.imap_enable_ssl !== 'false',
        smtp_enabled: isOauth ? true : fields.smtp_enabled === 'true',
        smtp_address: clean(fields.smtp_address),
        smtp_port: clean(fields.smtp_port) ? Number(fields.smtp_port) : 587,
        smtp_login: clean(fields.smtp_login),
        smtp_password: clean(fields.smtp_password),
        smtp_domain: clean(fields.smtp_domain),
        smtp_authentication: clean(fields.smtp_authentication) ?? 'login',
        smtp_enable_ssl_tls: fields.smtp_enable_ssl_tls === 'true',
        smtp_enable_starttls_auto: fields.smtp_enable_starttls_auto !== 'false',
        oauth_access_token: clean(fields.oauth_access_token),
        oauth_refresh_token: clean(fields.oauth_refresh_token),
        oauth_token_expires_at: clean(fields.oauth_token_expires_at),
      };
    }
    case 'whatsapp':
      return {
        phone_number: clean(fields.phone_number),
        phone_number_id: clean(fields.phone_number_id),
        business_account_id: clean(fields.business_account_id),
        provider: 'whatsapp_cloud',
        access_token: clean(fields.access_token),
      };
    case 'sms':
      return {
        phone_number: clean(fields.phone_number),
        provider: 'default',
        provider_config: {
          account_id: clean(fields.provider_account_id),
          api_key: clean(fields.api_key),
          api_secret: clean(fields.api_secret),
          application_id: clean(fields.application_id),
        },
      };
    case 'facebook':
      return {
        page_id: clean(fields.page_id),
        page_access_token: clean(fields.page_access_token),
        user_access_token: clean(fields.user_access_token),
      };
    case 'instagram':
      return {
        instagram_id: clean(fields.instagram_id),
        access_token: clean(fields.access_token),
      };
    case 'telegram':
      // bot_name deliberately omitted -- see the CHANNEL_EXTRA_FIELDS.telegram
      // comment above; TelegramChannelSetupService fills it in server-side.
      return {
        bot_token: clean(fields.bot_token),
      };
    case 'rcs':
      return {
        sender_name: clean(fields.sender_name),
        base_url: clean(fields.base_url),
        api_key: clean(fields.api_key),
        description: clean(fields.description),
      };
    default:
      return {};
  }
}

/** Builds POST /api/inboxes' inbox-LEVEL attributes (not channel_attributes)
 * for the Website step's "Enable channel greeting" dropdown — maps onto
 * Inbox#greeting_enabled/#greeting_message (already permitted by
 * inbox_params on the backend), not a Channel::WebWidget column. Returns
 * an empty object when greeting is left disabled with no message, so
 * other channel types' submissions can spread this in unconditionally
 * without sending spurious keys. */
export function buildInboxAttributes(
  greetingEnabled: boolean,
  greetingMessage: string,
): { greeting_enabled?: boolean; greeting_message?: string } {
  const message = greetingMessage.trim();
  if (!greetingEnabled && !message) return {};
  return {
    greeting_enabled: greetingEnabled,
    ...(message ? { greeting_message: message } : {}),
  };
}

/** Builds POST /api/inboxes' `channel_attributes` for WhatsApp via
 * Twilio (Channel::TwilioSms, medium: "whatsapp") — kept separate from
 * `buildChannelAttributes` above since this isn't a ChannelTypeKey of
 * its own (it's a sub-provider under 'whatsapp', selected on the
 * WhatsApp provider-picker step) and its field set/validation shape
 * (the messaging_service_sid/phone_number XOR, the optional API-key
 * auth pair) doesn't fit the flat CHANNEL_EXTRA_FIELDS list pattern —
 * see whatsapp-twilio-step.tsx for the form itself. */
export interface TwilioWhatsappFields {
  useMessagingService: boolean;
  phoneNumber: string;
  messagingServiceSid: string;
  accountSid: string;
  useApiKeyAuth: boolean;
  authToken: string;
  apiKeySid: string;
  apiKeySecret: string;
}

export function buildTwilioChannelAttributes(fields: TwilioWhatsappFields): Record<string, any> {
  const clean = (v: string) => (v.trim() ? v.trim() : undefined);
  return {
    medium: 'whatsapp',
    account_sid: clean(fields.accountSid),
    phone_number: fields.useMessagingService ? undefined : clean(fields.phoneNumber),
    messaging_service_sid: fields.useMessagingService
      ? clean(fields.messagingServiceSid)
      : undefined,
    auth_token: fields.useApiKeyAuth ? undefined : clean(fields.authToken),
    api_key_sid: fields.useApiKeyAuth ? clean(fields.apiKeySid) : undefined,
    api_key_secret: fields.useApiKeyAuth ? clean(fields.apiKeySecret) : undefined,
  };
}

/** `Channel::TwilioSms` is one Rails STI class shared by both Twilio SMS
 * and Twilio WhatsApp (told apart only by the `medium` column, not by
 * channel_type) — so a plain `STI_TO_CHANNEL_TYPE_KEY[channel_type]`
 * lookup alone always classifies it as 'sms', even for a WhatsApp-medium
 * channel. That misrouted a Twilio WhatsApp inbox to the SMS settings
 * screen (and the Channels list's SMS group) instead of WhatsApp's own —
 * this is the one place that needs to know about the `medium` column, so
 * every other call site (the Channels list, the settings-page router)
 * shares this single answer instead of re-deriving it independently. */
export function getChannelTypeKeyForInbox(raw: Pick<InboxApiInbox, 'channel_type' | 'channel'>): ChannelTypeKey {
  if (raw.channel_type === 'Channel::TwilioSms' && raw.channel?.medium === 'whatsapp') return 'whatsapp';
  return STI_TO_CHANNEL_TYPE_KEY[raw.channel_type] ?? 'website';
}

/** Maps one GET /api/inboxes row onto the Channels page's own `Inbox`
 * display type (src/interfaces/channel-interface.ts) — the type every
 * component under src/pages/channels already renders against, so this
 * is the only place that needs to know inbox-api's real field names.
 *
 * `status` has no real backend equivalent exposed yet (WhatsApp's
 * `Reauthorizable` concern tracks a `reauthorization_required` flag
 * server-side, but inbox-api's #index doesn't include it in `as_json`
 * — see Api::InboxesController) — every real inbox reads as
 * "connected" rather than guessing at "pending"/"disconnected". */
export function mapInboxApiInboxToInbox(raw: InboxApiInbox): Inbox {
  const status: InboxConnectionStatus = 'connected';
  const channel = raw.channel ?? undefined;
  return {
    id: String(raw.id),
    channelType: getChannelTypeKeyForInbox(raw),
    name: raw.name,
    identifier: channel?.website_url ?? undefined,
    status,
    agentIds: [],
    createdAt: raw.created_at ?? new Date().toISOString(),
    avatarUrl: raw.avatar_url || undefined,
    channelData: channel
      ? {
          websiteToken: channel.website_token ?? undefined,
          widgetColor: channel.widget_color ?? undefined,
          welcomeTitle: channel.welcome_title ?? undefined,
          welcomeTagline: channel.welcome_tagline ?? undefined,
          websiteUrl: channel.website_url ?? undefined,
        }
      : undefined,
  };
}
