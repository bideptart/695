import { inboxApiClient } from './inbox-axios';
import type { IRcsSuggestion } from '@/pages/admin-settings/templates/rcs/types';

/**
 * Thin service layer for inbox-api (mcm-repos/inbox-api), mirroring the
 * routes.tsx -> services/api/index.tsx convention `apiClient` already
 * uses — see that file's own header comment. Kept in one file rather than
 * split into inbox-routes.tsx + inbox-api.tsx since this is a small,
 * self-contained slice (read-only Phase 1: conversations/messages/
 * inboxes/teams/labels) rather than the ~80-endpoint surface `routes.tsx`
 * catalogs for default-api.
 *
 * Every inbox-api response is wrapped the same way
 * (`ApplicationController#render_success`):
 *   { success: true, data: <payload>, meta?: <pagination/counts> }
 * `InboxApiEnvelope<T>` below types that; callers read `res.data.data`/
 * `res.data.meta` off the axios response (axios already unwraps the HTTP
 * body into `.data` — the Rails envelope's own `data` key is the payload
 * underneath that, hence `res.data.data`).
 */
export interface InboxApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: Record<string, any>;
}

// ---------------------------------------------------------------------
// Inboxes (Chat nav's CHANNELS grouping — see lib/messenger/inbox-mappers.ts)
// ---------------------------------------------------------------------

export interface InboxApiInbox {
  id: number;
  uuid: string;
  name: string;
  channel_type: string; // Rails STI class name, e.g. "Channel::Whatsapp"
  channel_id: number;
  /** Inbox#avatar_url (Phase 7, task #7) -- an ActiveStorage-backed avatar
   * on the INBOX itself (channel-agnostic, unlike Channel::RcsInfobip's
   * separate logo_image/banner_image below, which are that one channel
   * type's sender-registration brand assets). Empty string when no avatar
   * is attached (see that method's own comment), never null/undefined once
   * the backend's as_json includes it -- present on every inbox row
   * index/show/create/update/regenerate_token/avatar/upload_avatar/
   * destroy_avatar return, same as Floatchat-web-app's own inbox.avatar_url.
   * The URL itself requires the same Authorization bearer token every
   * other inbox-api call does (Api::InboxesController's #avatar action is
   * NOT one of the public/signed-token routes -- see
   * hooks/use-authenticated-media.ts, which fetches it that way before
   * handing an <img> a blob: URL). */
  avatar_url?: string;
  /** Inbox#captain_assistant_id -- links this inbox to a Captain AI
   * assistant (captain-api's own id space, not an inbox-api foreign key
   * with a DB-level relation -- the two services don't share a
   * database). null/undefined means no assistant is attached. Setting it
   * (PATCH /api/inboxes/:id with `{ captain_assistant_id }`, null to
   * detach) is what CaptainAiReplyJob checks (via Inbox#captain_ai_enabled?)
   * to decide whether ANY incoming message on this inbox, regardless of
   * channel, gets an automatic AI reply -- see that job's header comment.
   * admin-settings/captain/inboxes.tsx is where an admin picks this per
   * inbox. */
  captain_assistant_id?: number | string | null;
  /** Safe, allowlisted fields off the inbox's polymorphic `channel` record —
   * see Inbox#channel_summary (mcm-repos/inbox-api). Populated for
   * Channel::WebWidget inboxes today (website_token is what the embed
   * snippet's websiteToken: is built from); undefined for channel types
   * the backend hasn't opted into exposing yet. Never includes hmac_token
   * or any other channel type's encrypted secret columns. */
  channel?: {
    website_url?: string;
    widget_color?: string;
    welcome_title?: string;
    welcome_tagline?: string;
    website_token?: string;
    /** Channel::FacebookPage fields (see Inbox#channel_summary) —
     * page_name/instagram_id are display-only, reauthorization_required
     * drives the Settings tab's "Reconnect" banner. */
    page_id?: string;
    page_name?: string | null;
    /** Channel::Instagram fields (see Inbox#channel_summary) — username/
     * name/profile_picture_url are display-only. instagram_id doubles as
     * a Channel::FacebookPage field above (a Page's linked IG business
     * account) — used by the Settings tab's duplicate-inbox check. */
    instagram_id?: string;
    username?: string | null;
    name?: string | null;
    profile_picture_url?: string | null;
    reauthorization_required?: boolean;
    /** Channel::RcsInfobip fields (see Inbox#channel_summary) — hybrid
     * credentials, same as Floatchat-web-app's own reference (see
     * Channel::RcsInfobip#resolved_base_url/#resolved_api_key's own
     * comment, and rcs-sender-registration-approval-build.md's "same as
     * Floatchat-web-app" follow-up): base_url is a per-channel
     * override (not secret, shown/edited directly); api_key is
     * write-only and NEVER sent back — infobip_api_key_set (a plain
     * boolean, kept `infobip_`-prefixed since Channel::Sms already has
     * its own unrelated `api_key_set` in this same flat shape) says
     * whether an override is currently set, without ever
     * exposing it. getInboxApiRcsInfobipStatus below reports the
     * platform-wide fallback a channel gets when it has no override of
     * its own. `configured` is computed server-side
     * (Channel::RcsInfobip#configured?), not a real column. The rest
     * (brand_name through setup_step/submitted_at) are the sender-
     * registration wizard's own fields, added in the
     * rcs-sender-registration-wizard-build.md pass; infobip_sender_status/
     * infobip_agent_id are written by InfobipRcsSenderRegistrationService
     * on approval (rcs-sender-registration-approval-build.md's
     * follow-up). sender_name/base_url/api_key renamed from this
     * column's own earlier sender_id/infobip_base_url/infobip_api_key
     * to match Floatchat-web-app's schema exactly (user's explicit
     * direction — see AlignChannelRcsInfobipWithReference). */
    sender_name?: string | null;
    description?: string | null;
    status?: string | null;
    configured?: boolean;
    base_url?: string | null;
    infobip_api_key_set?: boolean;
    brand_name?: string | null;
    hosting_region?: string | null;
    billing_category?: string | null;
    use_case?: string | null;
    display_name?: string | null;
    brand_color?: string | null;
    logo_url?: string | null;
    banner_url?: string | null;
    phone_number?: string | null;
    phone_label?: string | null;
    email_address?: string | null;
    email_label?: string | null;
    website_label?: string | null;
    privacy_policy_url?: string | null;
    terms_of_service_url?: string | null;
    setup_step?: number;
    submitted_at?: string | null;
    infobip_sender_status?: string | null;
    infobip_agent_id?: string | null;
    rejection_reason?: string | null;
    /** Channel::Email fields (see Inbox#channel_summary) — provider is
     * 'google' | 'microsoft' | 'other' (manual IMAP/SMTP, see
     * Channel::Email#oauth_provider?). imap_password/smtp_password/
     * oauth_access_token/oauth_refresh_token stay excluded, same
     * reasoning as every other channel type's encrypted secret columns
     * above — email-inbox-settings.tsx's IMAP/SMTP password fields are
     * write-only for that reason. */
    email?: string;
    forward_to_email?: string;
    provider?: 'google' | 'microsoft' | 'other' | string;
    imap_enabled?: boolean;
    imap_address?: string | null;
    imap_port?: number | null;
    imap_login?: string | null;
    imap_enable_ssl?: boolean;
    smtp_enabled?: boolean;
    smtp_address?: string | null;
    smtp_port?: number | null;
    smtp_login?: string | null;
    smtp_domain?: string | null;
    smtp_enable_starttls_auto?: boolean;
    /** Channel::Telegram fields (see Inbox#channel_summary) -- bot_token
     * itself stays excluded (encrypted secret column); bot_name is
     * derived server-side from Telegram's own getMe response, not typed
     * in by hand (see TelegramChannelSetupService). */
    bot_name?: string | null;
    /** Channel::Whatsapp fields (Meta Cloud API / 360dialog -- see
     * Inbox#channel_summary). access_token/d360_api_key ARE returned
     * decrypted here (user request, 2026-09-18) -- the WhatsApp
     * Configuration tab shows the live key with a Copy button, same as
     * Floatchat-web-app's own Configuration tab. The *_set booleans are
     * kept alongside for any older "currently set, blank to keep" UI.
     * webhook_verify_token is not a secret -- it's what the admin pastes
     * into Meta's own webhook-config UI. */
    phone_number_id?: string | null;
    business_account_id?: string | null;
    webhook_verify_token?: string | null;
    access_token?: string | null;
    access_token_set?: boolean;
    d360_api_key?: string | null;
    d360_api_key_set?: boolean;
    /** Channel::WhatsappInfobip fields (see Inbox#channel_summary) --
     * infobip_api_key stays excluded, same *_set convention as RCS's
     * infobip_api_key_set above. */
    infobip_sender_id?: string | null;
    quality_rating?: string | null;
    messaging_tier?: string | null;
    /** Channel::TwilioSms fields (see Inbox#channel_summary) -- doubles as
     * Twilio SMS and Twilio WhatsApp, told apart by `medium`.
     * auth_token/api_key_secret ARE returned decrypted here (same
     * 2026-09-18 request as Channel::Whatsapp above) -- only the
     * WhatsApp-via-Twilio Configuration tab reads the plaintext value;
     * sms-inbox-settings.tsx (medium: 'sms') still only reads the
     * *_set booleans. */
    medium?: 'sms' | 'whatsapp' | string;
    account_sid?: string | null;
    api_key_sid?: string | null;
    messaging_service_sid?: string | null;
    auth_token?: string | null;
    auth_token_set?: boolean;
    api_key_secret?: string | null;
    api_key_secret_set?: boolean;
    [key: string]: any;
  } | null;
  [key: string]: any;
}

export const getInboxApiInboxes = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiInbox[]>>('/api/inboxes');

/** One inbox a contact can be messaged through, from GET /api/inboxes/contactable
 * (Api::InboxesController#contactable). `source_id` is what a conversation on
 * that inbox must be created with (phone E.164/digits, email, or an existing
 * contact-inbox's own id). */
export interface InboxApiContactableInbox {
  inbox_id: number;
  name: string;
  channel_type: string;
  medium?: string | null;
  source_id: string;
  contact_inbox_id?: number | null;
}

export const getInboxApiContactableInboxes = (params: {
  contact_uuid?: string;
  phone?: string;
  email?: string;
}) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiContactableInbox[]>>('/api/inboxes/contactable', {
    params,
  });

/** POST /api/conversations -- agent-initiated conversation
 * (Api::ConversationsController#create). The first message is a separate
 * createInboxApiMessage call, exactly like every other outgoing message. */
export const createInboxApiConversation = (payload: {
  inbox_id: number | string;
  contact_uuid?: string;
  source_id?: string;
  contact_inbox_id?: number | string;
}) => inboxApiClient.post<InboxApiEnvelope<{ id: number }>>('/api/conversations', payload);

/** Body for POST /api/inboxes — see Api::InboxesController#inbox_params /
 * #create_channel! (mcm-repos/inbox-api) for the exact permitted keys.
 * `channel_attributes` shape depends on `channel_type` (each Channel::*
 * model has its own required columns) — src/lib/channels/channel-type-mapping.ts
 * builds this object from the Add Inbox wizard's form fields, one channel
 * type at a time, rather than typing every provider's shape out here. */
export interface CreateInboxApiInboxPayload {
  inbox: {
    name: string;
    channel_type: string;
    channel_attributes: Record<string, any>;
    /** Inbox-level (not channel-level) attributes — e.g. the Website
     * step's "Enable channel greeting" toggle maps to Inbox#greeting_enabled/
     * #greeting_message (already permitted by inbox_params on the backend),
     * not a Channel::WebWidget column. Optional so other channel types'
     * submissions don't need to pass these. */
    greeting_enabled?: boolean;
    greeting_message?: string;
  };
}

export const createInboxApiInbox = (payload: CreateInboxApiInboxPayload) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>('/api/inboxes', payload);

/** GET /api/inboxes/:id — Api::InboxesController#show. Used by the
 * per-channel-type inbox settings screen (e.g. website-inbox-settings.tsx)
 * rather than filtering the full #index list client-side, since a
 * settings page only ever needs the one inbox it's showing. */
export const getInboxApiInbox = (inboxId: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}`);

/** PATCH /api/inboxes/:id — Api::InboxesController#update. `inbox` is a
 * deliberately loose bag (`Partial<...>` of every field the settings
 * screens can touch) rather than a fully-typed union, since each tab
 * there saves a different subset in one call — see that controller's
 * `inbox_params`/`update_channel_attributes!` for the exact permitted
 * keys and Inbox's schema for the inbox-level ones. `channel_attributes`
 * only applies to whichever channel type the inbox already is (currently
 * wired up for Channel::WebWidget only). */
export interface UpdateInboxApiInboxPayload {
  inbox: Record<string, any>;
}

export const updateInboxApiInbox = (inboxId: number | string, payload: UpdateInboxApiInboxPayload) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}`, payload);

export const deleteInboxApiInbox = (inboxId: number | string) =>
  inboxApiClient.delete<void>(`/api/inboxes/${inboxId}`);

/** POST /api/inboxes/:inbox_id/members — Api::Inboxes::MembersController#create.
 * Replaces the inbox's full membership list with `user_uuids` (default-api
 * User uuids — inbox-api has no local Users table to validate against, see
 * that controller's header comment). Called once, right after a successful
 * inbox create, with whichever agents were checked in the wizard's "Add
 * Agents" step; an empty array is a no-op call (member_uuids_param defaults
 * an absent/empty param to `[]`), so it's safe to always call this rather
 * than branch on whether any agents were picked. */
export const setInboxApiMembers = (inboxId: number | string, userUuids: string[]) =>
  inboxApiClient.post<InboxApiEnvelope<string[]>>(`/api/inboxes/${inboxId}/members`, {
    user_uuids: userUuids,
  });

/** POST /api/inboxes/:id/regenerate_token — Api::InboxesController#regenerate_token.
 * Rotates the channel's HMAC signing secret (Channel::WebWidget#hmac_token,
 * exposed via Inbox#channel_summary as `channel.hmac_token`) — used by the
 * Configuration tab's "Regenerate" button for Identity Validation. */
export const regenerateInboxApiToken = (inboxId: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/regenerate_token`);

/** POST /api/inboxes/:id/sync_whatsapp_templates —
 * Api::InboxesController#sync_whatsapp_templates. Enqueues an async pull
 * of this inbox's approved WhatsApp message templates (Meta Cloud API via
 * Channels::Whatsapp::TemplatesSyncJob, or Twilio's Content API via
 * Channels::Twilio::TemplatesSyncJob for a Channel::TwilioSms inbox with
 * medium: 'whatsapp') — same "Sync WhatsApp Templates" action
 * Floatchat-web-app's Configuration tab exposes. Only valid for those two
 * channel types; the backend 422s otherwise. Returns immediately — the
 * sync itself runs in Sidekiq, there's no templates list to read back
 * from this call. */
export const syncWhatsappTemplates = (inboxId: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string }>>(
    `/api/inboxes/${inboxId}/sync_whatsapp_templates`,
  );

/** GET/POST/DELETE /api/inboxes/:id/avatar — Api::InboxesController#avatar/
 * #upload_avatar/#destroy_avatar (Phase 7, task #7). Channel-agnostic —
 * unlike the RCS Sender logo/banner pair below (uploadInboxApiRcsLogoImage/
 * uploadInboxApiRcsBannerImage), which only apply to Channel::RcsInfobip's
 * own sender-registration profile, this is the same "Channel Avatar" every
 * inbox settings screen shows regardless of channel type, matching
 * Floatchat-web-app's Settings.vue (`payload.avatar = this.avatarFile`)
 * and Index.vue's inbox-list avatar. Multipart, field name `avatar`
 * (Api::InboxesController#upload_avatar's `params.require(:avatar)`) —
 * same 'Content-Type': 'multipart/form-data' override pattern already
 * used for the RCS images/message attachments above. On success the
 * response's `avatar_url` already reflects the new value (or '' after a
 * delete) — see InboxApiInbox#avatar_url's own comment for why reading it
 * back into an <img> needs the Authorization header
 * hooks/use-authenticated-media.ts adds, unlike the RCS images' public
 * signed-token URLs. */
export const uploadInboxApiAvatar = (inboxId: number | string, file: File) => {
  const formData = new FormData();
  formData.append('avatar', file, file.name);
  return inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/avatar`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

export const deleteInboxApiAvatar = (inboxId: number | string) =>
  inboxApiClient.delete<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/avatar`);

// ---------------------------------------------------------------------
// WhatsApp Embedded Signup (Meta JS SDK token exchange) — see
// Api::InboxesController#whatsapp_embedded_signup(_status) and
// MetaEmbeddedSignupService (mcm-repos/inbox-api) for the full writeup.
// Neither creates an inbox by itself — the wizard still finishes with a
// normal createInboxApiInbox call using this data as channel_attributes.
// ---------------------------------------------------------------------

export interface InboxApiWhatsappEmbeddedStatus {
  configured: boolean;
  /** Meta App ID — safe to hand to the client, needed to init the JS SDK
   * (FB.init({ appId })). Present only when `configured` is true. */
  app_id: string | null;
  /** Meta Embedded Signup "Configuration ID", needed by FB.login's
   * config_id param. Present only when `configured` is true. */
  config_id: string | null;
}

export const getInboxApiWhatsappEmbeddedStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiWhatsappEmbeddedStatus>>(
    '/api/inboxes/whatsapp_embedded_signup_status',
  );

export interface InboxApiWhatsappEmbeddedExchangeResult {
  access_token: string;
  display_phone_number: string;
  verified_name: string;
}

export const exchangeInboxApiWhatsappEmbeddedSignup = (
  code: string,
  phoneNumberId: string,
  businessAccountId: string,
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiWhatsappEmbeddedExchangeResult>>(
    '/api/inboxes/whatsapp_embedded_signup',
    { code, phone_number_id: phoneNumberId, business_account_id: businessAccountId },
  );

// ---------------------------------------------------------------------
// Channel::WhatsappInfobip config check — inbox-api's OTHER, unrelated
// Infobip integration: a plain REST WhatsApp API/webhook gated on
// INFOBIP_BASE_URL/INFOBIP_API_KEY (Api::InboxesController
// #whatsapp_infobip_status), not Meta's Graph API at all. Naming clash,
// not a bug: the Add Inbox wizard's "Infobip" provider tile
// (whatsapp-infobip-step.tsx, WhatsappProvider's 'infobip') is a
// business-facing label for the Meta Embedded Signup flow above — it
// calls getInboxApiWhatsappEmbeddedStatus, NOT this function. No wizard
// step calls this one today; kept as a working, ready-to-use client for
// the backend endpoint/Channel::WhatsappInfobip support that's already
// there, in case a future tile wants inbox-api's actual Infobip REST
// integration instead of Meta's.
// ---------------------------------------------------------------------

export interface InboxApiWhatsappInfobipStatus {
  configured: boolean;
  /** Infobip base URL — safe to show (not a credential), useful to
   * confirm which Infobip account this org is wired to. Present only
   * when `configured` is true. The API key itself is never sent to the
   * client — Api::InboxesController#create_channel! injects it
   * server-side when the inbox is actually created. */
  base_url: string | null;
}

export const getInboxApiWhatsappInfobipStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiWhatsappInfobipStatus>>(
    '/api/inboxes/whatsapp_infobip_status',
  );

// ---------------------------------------------------------------------
// Channel::RcsInfobip's *fallback* status (Api::InboxesController#
// rcs_infobip_status) — NOT the same shape/purpose as
// getInboxApiWhatsappInfobipStatus above anymore. RCS credentials are a
// hybrid, matching Floatchat-web-app's own reference exactly (a brief
// platform-wide-only detour was reversed at the user's explicit "same
// as Floatchat-web-app" — see Channel::RcsInfobip#resolved_base_url/
// #resolved_api_key's own comment, and
// rcs-sender-registration-approval-build.md's follow-up section): a
// channel with its own infobip_api_key set is configured regardless of
// this. `configured` here means "is the platform-wide INFOBIP_API_KEY
// env var set" — what a channel falls back to if it hasn't set its own
// key — and `base_url` is always the hardcoded default
// (Channel::RcsInfobip::DEFAULT_BASE_URL), since there's no env var for
// that one. rcs-inbox-settings.tsx's Settings tab uses this to explain
// what "leave blank" does on the per-inbox credential fields, not to
// gate anything.
// ---------------------------------------------------------------------

export interface InboxApiRcsInfobipStatus {
  /** Whether the platform-wide INFOBIP_API_KEY env var is set — the
   * fallback a channel gets if it has no infobip_api_key of its own. */
  configured: boolean;
  /** The hardcoded default base URL every channel without its own
   * infobip_base_url falls back to. Always present. */
  base_url: string | null;
}

export const getInboxApiRcsInfobipStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiRcsInfobipStatus>>(
    '/api/inboxes/rcs_infobip_status',
  );

// ---------------------------------------------------------------------
// Facebook Page connect (Facebook JS SDK login -> page picker) — see
// Api::FacebookPagesController and FacebookPagesLookupService
// (mcm-repos/inbox-api). Same "lookup now, create later" split as the
// WhatsApp Embedded Signup pair above: neither call here creates an
// inbox — the wizard still finishes with a normal createInboxApiInbox
// call (channel_type: "Channel::FacebookPage") using the page the agent
// picked from this list as channel_attributes.
// ---------------------------------------------------------------------

export interface InboxApiFacebookStatus {
  configured: boolean;
  /** Meta App ID — safe to hand to the client, needed to init the JS SDK
   * (FB.init({ appId })). Present only when `configured` is true. */
  app_id: string | null;
}

export const getInboxApiFacebookStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiFacebookStatus>>('/api/facebook_pages/status');

export interface InboxApiFacebookPage {
  id: string;
  name: string;
  /** This page's own page-scoped access token — what actually goes into
   * the eventual POST /api/inboxes call as channel_attributes.page_access_token,
   * not the user_access_token below. */
  access_token: string;
  category?: string | null;
  /** True if this company already has a Channel::FacebookPage inbox for
   * this page_id — the picker greys these out rather than letting the
   * agent create a duplicate, matching Chatwoot's own page picker. */
  exists: boolean;
}

export interface InboxApiFacebookPagesResult {
  user_access_token: string;
  page_details: InboxApiFacebookPage[];
}

export const fetchInboxApiFacebookPages = (omniauthToken: string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiFacebookPagesResult>>('/api/facebook_pages', {
    omniauth_token: omniauthToken,
  });

/** POST /api/inboxes/:id/reauthorize_facebook — Api::InboxesController
 * #reauthorize_facebook. Settings-page "Reconnect" action for an
 * EXISTING Facebook Page inbox whose token Meta invalidated
 * (`inbox.channel.reauthorization_required`) — same omniauth_token
 * (FB.login()'s authResponse.accessToken) as the initial connect step
 * above, just applied in place to this inbox's channel instead of
 * feeding a new-inbox creation call. See social-inbox-settings.tsx. */
export const reauthorizeInboxApiFacebook = (inboxId: number | string, omniauthToken: string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/reauthorize_facebook`, {
    omniauth_token: omniauthToken,
  });

// ---------------------------------------------------------------------
// Instagram Business Login (redirect-based OAuth -> authorization code
// exchange) — see Api::InstagramAuthController and InstagramLoginService
// (mcm-repos/inbox-api). Same "lookup/exchange now, create later" split
// as the Facebook Page / WhatsApp Embedded Signup pairs above — this
// call doesn't create an inbox either; the wizard still finishes with a
// normal createInboxApiInbox call (channel_type: "Channel::Instagram")
// using this result's instagram_id/access_token as channel_attributes.
// instagram-channel-build-plan.md, Phase 2.
// ---------------------------------------------------------------------

export interface InboxApiInstagramStatus {
  configured: boolean;
  /** Instagram App ID — safe to hand to the client, needed to build the
   * login redirect URL (see instagram-oauth.ts). Present only when
   * `configured` is true. */
  app_id: string | null;
}

export const getInboxApiInstagramStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiInstagramStatus>>('/api/instagram_auth/status');

export interface InboxApiInstagramLoginResult {
  instagram_id: string;
  username: string | null;
  name: string | null;
  profile_picture_url: string | null;
  /** The long-lived Instagram User access token — what actually goes
   * into the eventual POST /api/inboxes call as
   * channel_attributes.access_token, not returned to any other caller. */
  access_token: string;
  expires_in?: number | null;
  /** True if this company already has a Channel::Instagram inbox for
   * this instagram_id — the step blocks Continue and explains instead of
   * letting the agent create a duplicate, same intent as Facebook's
   * per-page `exists` flag. */
  exists: boolean;
}

export const exchangeInboxApiInstagramCode = (code: string, redirectUri: string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiInstagramLoginResult>>('/api/instagram_auth', {
    code,
    redirect_uri: redirectUri,
  });

/** POST /api/inboxes/:id/reauthorize_instagram — Api::InboxesController
 * #reauthorize_instagram. Settings-page "Reconnect" action for an
 * EXISTING Instagram inbox whose token Meta invalidated
 * (`inbox.channel.reauthorization_required`) — same OAuth code/redirect_uri
 * shape as the initial connect step above, just applied in place to this
 * inbox's channel instead of a new-inbox creation call. The backend
 * rejects this if the authorized account isn't the same instagram_id
 * this inbox is already connected to. See social-inbox-settings.tsx and
 * instagram-step.tsx's reauthorize-mode branch. */
export const reauthorizeInboxApiInstagram = (inboxId: number | string, code: string, redirectUri: string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/reauthorize_instagram`, {
    code,
    redirect_uri: redirectUri,
  });

/** POST /api/inboxes/:id/submit_rcs_sender — Api::InboxesController
 * #submit_rcs_sender. Step 3 of the RCS Sender registration wizard
 * (rcs-inbox-settings.tsx's "RCS Sender" tab): marks setup_step=3 and
 * stamps submitted_at, once Steps 1-2 have already been saved. Approval
 * is exclusively a platform Super Admin action from here on
 * (rcs-sender-super-admin-only.md, admin-portal's "RCS Senders" page) —
 * this app has no approve/reject call anymore, company admins included;
 * status stays "pending" after this until a platform admin reviews it. */
export const submitInboxApiRcsSender = (inboxId: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/submit_rcs_sender`);

/** POST /api/inboxes/:id/logo_image and .../banner_image — direct upload
 * for the RCS Sender wizard's Step 2 Logo/Banner fields
 * (Api::InboxesController#upload_logo_image/#upload_banner_image; see
 * that action's own header comment). Multipart, same
 * 'Content-Type': 'multipart/form-data' override pattern already used
 * for message attachments above (createInboxApiMessage). On success the
 * response's channel.logo_url/banner_url already reflects the new,
 * publicly-fetchable URL (Channel::RcsInfobip#logo_image_url/
 * #banner_image_url) — nothing needs to be built client-side. */
export const uploadInboxApiRcsLogoImage = (inboxId: number | string, file: File) => {
  const formData = new FormData();
  formData.append('logo_image', file, file.name);
  return inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/logo_image`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

export const uploadInboxApiRcsBannerImage = (inboxId: number | string, file: File) => {
  const formData = new FormData();
  formData.append('banner_image', file, file.name);
  return inboxApiClient.post<InboxApiEnvelope<InboxApiInbox>>(`/api/inboxes/${inboxId}/banner_image`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

// ---------------------------------------------------------------------
// RCS Templates (Broadcasting > RCS > Templates) — Api::RcsTemplatesController.
// A template's `content` shape depends on `template_type`; see that
// controller's model (RcsTemplate, mcm-repos/inbox-api) for the
// authoritative field list. `channel_rcs_infobip_id` is the "Registered
// brand" the reference app's template form requires — one of this
// company's RCS-channel inboxes (getInboxApiRcsTemplateBrands below).
// ---------------------------------------------------------------------

// Bug fix: this used to declare its own, inaccurate suggestion shape
// ({type, text, value}) that didn't match what the template builder forms
// actually read/write (IRcsSuggestion's {type, label, value, url,
// phoneNumber, postback, ...} — see templates/rcs/types.ts and
// suggestions-editor.tsx). Reusing that same type here instead of a second,
// drifting declaration of the same runtime shape.
export type InboxApiRcsSuggestion = IRcsSuggestion;

export interface InboxApiRcsTemplateCard {
  media_url?: string | null;
  media_type?: 'image' | 'video' | null;
  title?: string;
  description?: string;
  suggestions?: IRcsSuggestion[];
}

export interface InboxApiRcsTemplateContent {
  // Text
  message?: string;
  suggestions?: IRcsSuggestion[];
  // Rich Card
  card_width?: 'SMALL' | 'MEDIUM' | 'LARGE';
  image_height?: 'SHORT' | 'MEDIUM' | 'TALL';
  media_url?: string | null;
  media_type?: 'image' | 'video' | null;
  title?: string;
  description?: string;
  // Carousel
  cards?: InboxApiRcsTemplateCard[];
}

export interface InboxApiRcsTemplate {
  id: number;
  company_uuid: string;
  channel_rcs_infobip_id: number;
  brand_name?: string | null;
  name: string;
  template_type: 'text' | 'rich_card' | 'carousel';
  status: string;
  content: InboxApiRcsTemplateContent;
  created_at: string;
  updated_at: string;
}

export interface InboxApiRcsBrand {
  channel_rcs_infobip_id: number;
  inbox_id: number;
  name: string;
  status: string;
  infobip_sender_status?: string | null;
  configured: boolean;
}

export const getInboxApiRcsTemplates = (params?: {
  template_type?: string;
  channel_rcs_infobip_id?: number | string;
  search?: string;
}) => inboxApiClient.get<InboxApiEnvelope<InboxApiRcsTemplate[]>>('/api/rcs_templates', { params });

export const getInboxApiRcsTemplateBrands = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiRcsBrand[]>>('/api/rcs_templates/brands');

export const createInboxApiRcsTemplate = (data: {
  name: string;
  template_type: string;
  channel_rcs_infobip_id: number | string | null;
  content: InboxApiRcsTemplateContent;
}) => inboxApiClient.post<InboxApiEnvelope<InboxApiRcsTemplate>>('/api/rcs_templates', { rcs_template: data });

export const updateInboxApiRcsTemplate = (
  id: number | string,
  data: Partial<{
    name: string;
    channel_rcs_infobip_id: number | string | null;
    content: InboxApiRcsTemplateContent;
  }>,
) => inboxApiClient.patch<InboxApiEnvelope<InboxApiRcsTemplate>>(`/api/rcs_templates/${id}`, { rcs_template: data });

export const deleteInboxApiRcsTemplate = (id: number | string) =>
  inboxApiClient.delete<void>(`/api/rcs_templates/${id}`);

/** POST /api/rcs_template_media — Api::RcsTemplateMediaController#create.
 * Uploads immediately (before the template itself is saved) and returns
 * a durable, publicly-fetchable URL to embed in the form's local content
 * state — same "upload now, get a URL back" shape as
 * uploadInboxApiRcsLogoImage above, just not bound to a parent record. */
export const uploadInboxApiRcsTemplateMedia = (file: File) => {
  const formData = new FormData();
  formData.append('media', file, file.name);
  return inboxApiClient.post<InboxApiEnvelope<{ key: string; url: string; content_type: string }>>(
    '/api/rcs_template_media',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
};

// ---------------------------------------------------------------------
// RCS Broadcasting (Broadcasting > RCS Broadcast) — Api::RcsCampaignsController
// / Api::ContactGroupsController. A campaign is template-only at compose
// time: the frontend copies a picked InboxApiRcsTemplate's `content` into
// `message_kind`/`body_text`/`rich_card`/`carousel_cards` on create — see
// pages/admin-settings/broadcast/rcs/send-rcs-view.tsx's `templateToCampaignFields`.
// `rich_card`/`carousel_cards` reuse the exact field names
// Broadcasting::Rcs::ContentBuilder (mcm-repos/inbox-api) already expects.
// ---------------------------------------------------------------------

export type InboxApiRcsCampaignStatus =
  | 'draft'
  | 'queued'
  | 'preparing'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'scheduled'
  | 'cancelled'
  | 'paused';

export interface InboxApiRcsRichCard {
  title?: string;
  description?: string;
  media_url?: string | null;
  /** Broadcasting::Rcs::ContentBuilder#build_media accepts media_height/
   * mediaHeight/imageHeight/image_height interchangeably — media_height
   * used here for consistency with the campaign's own column name. */
  media_height?: 'SHORT' | 'MEDIUM' | 'TALL';
  orientation?: 'VERTICAL' | 'HORIZONTAL';
  alignment?: 'LEFT' | 'RIGHT';
  /** Carousel campaigns store cardWidth here (top-level `rich_card`) even
   * though the message itself is a carousel, not a card — matches
   * Broadcasting::Rcs::ContentBuilder#build_carousel, which reads it from
   * this same column. */
  cardWidth?: 'SMALL' | 'MEDIUM';
  suggestions?: IRcsSuggestion[];
}

export interface InboxApiRcsCarouselCard {
  title?: string;
  description?: string;
  media_url?: string | null;
  media_height?: 'SHORT' | 'MEDIUM' | 'TALL';
  suggestions?: IRcsSuggestion[];
}

export interface InboxApiRcsCampaign {
  id: number;
  company_uuid: string;
  inbox_id: number;
  contact_group_id?: number | null;
  name: string;
  message_kind: 'text' | 'rich_card' | 'carousel';
  body_text: string;
  rich_card?: InboxApiRcsRichCard | null;
  carousel_cards?: InboxApiRcsCarouselCard[] | null;
  suggestions?: IRcsSuggestion[] | null;
  recipients_raw?: string | null;
  status: InboxApiRcsCampaignStatus;
  scheduled_at?: string | null;
  repeat_pattern?: 'daily' | 'weekly' | 'monthly' | null;
  repeat_timezone?: string | null;
  series_id?: number | null;
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  total_count: number;
  rcs_sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  fallback_count: number;
  created_at: string;
  updated_at: string;
}

export interface InboxApiRcsRecipient {
  id: number;
  rcs_message_id: number;
  number: string;
  name?: string | null;
  status: 'pending' | 'queued' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | 'unsubscribed';
  capability: 'rcs_capable' | 'sms_fallback' | 'unreachable' | 'unknown';
  provider_message_id?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  failed_at?: string | null;
  error_message?: string | null;
  created_at: string;
}

export const getInboxApiRcsCampaigns = (params?: {
  q?: string;
  status?: string;
  take?: number;
  skip?: number;
  range?: string;
  from?: string;
  to?: string;
}) => inboxApiClient.get<InboxApiEnvelope<InboxApiRcsCampaign[]>>('/api/rcs_campaigns', { params });

export const getInboxApiRcsCampaign = (id: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiRcsCampaign>>(`/api/rcs_campaigns/${id}`);

export const getInboxApiRcsCampaignStats = (params?: { range?: string; from?: string; to?: string }) =>
  inboxApiClient.get<
    InboxApiEnvelope<{
      submitted: number;
      sent: number;
      delivered: number;
      failed: number;
      pending: number;
      read: number;
      read_rate: number;
      sms_fallback: number;
    }>
  >('/api/rcs_campaigns/stats', { params });

export const getInboxApiRcsCampaignDashboard = (params?: { range?: string; from?: string; to?: string }) =>
  inboxApiClient.get<
    InboxApiEnvelope<{
      daily_volume: { date: string; sent: number; delivered: number; read: number; failed: number; sms_fallback: number }[];
      status_distribution: { sent: number; delivered: number; read: number; failed: number };
      top_inboxes: {
        inbox_id: number;
        inbox_name: string;
        sent: number;
        delivered: number;
        read: number;
        failed: number;
        deliverability: number;
      }[];
    }>
  >('/api/rcs_campaigns/dashboard', { params });

export const createInboxApiRcsCampaign = (data: {
  name: string;
  inbox_id: number | string;
  message_kind: string;
  body_text: string;
  rich_card?: InboxApiRcsRichCard | null;
  carousel_cards?: InboxApiRcsCarouselCard[] | null;
  suggestions?: IRcsSuggestion[] | null;
  recipients_raw?: string | null;
  contact_group_id?: number | string | null;
  scheduled_at?: string | null;
  repeat_pattern?: string | null;
  repeat_timezone?: string | null;
}) => inboxApiClient.post<InboxApiEnvelope<InboxApiRcsCampaign>>('/api/rcs_campaigns', { rcs_campaign: data });

export const updateInboxApiRcsCampaign = (id: number | string, data: Partial<InboxApiRcsCampaign>) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiRcsCampaign>>(`/api/rcs_campaigns/${id}`, { rcs_campaign: data });

export const deleteInboxApiRcsCampaign = (id: number | string) =>
  inboxApiClient.delete<void>(`/api/rcs_campaigns/${id}`);

export const cancelInboxApiRcsCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<any>>(`/api/rcs_campaigns/${id}/cancel`);

export const pauseInboxApiRcsCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<any>>(`/api/rcs_campaigns/${id}/pause`);

export const resumeInboxApiRcsCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<any>>(`/api/rcs_campaigns/${id}/resume`);

export const getInboxApiRcsCampaignRecipients = (id: number | string, params?: { take?: number; skip?: number }) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiRcsRecipient[]>>(`/api/rcs_campaigns/${id}/recipients`, { params });

// ---------------------------------------------------------------------
// Contact Groups (RCS Broadcasting's recipient "Lists") — Api::ContactGroupsController.
// ---------------------------------------------------------------------

export interface InboxApiContactGroup {
  id: number;
  name: string;
  description?: string | null;
  contact_count: number;
  created_at: string;
  updated_at: string;
}

export interface InboxApiContactGroupMember {
  id: number;
  contact_group_id: number;
  phone?: string | null;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  company?: string | null;
  created_at: string;
}

export const getInboxApiContactGroups = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiContactGroup[]>>('/api/contact_groups');

export const createInboxApiContactGroup = (data: { name: string; description?: string }) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiContactGroup>>('/api/contact_groups', { contact_group: data });

export const updateInboxApiContactGroup = (id: number | string, data: { name?: string; description?: string }) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiContactGroup>>(`/api/contact_groups/${id}`, { contact_group: data });

export const deleteInboxApiContactGroup = (id: number | string) =>
  inboxApiClient.delete<void>(`/api/contact_groups/${id}`);

export const getInboxApiContactGroupMembers = (id: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiContactGroupMember[]>>(`/api/contact_groups/${id}/members`);

export const createInboxApiContactGroupMember = (
  id: number | string,
  data: { phone?: string; email?: string; first_name?: string; last_name?: string; company?: string },
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiContactGroupMember>>(`/api/contact_groups/${id}/create_member`, {
    member: data,
  });

export const updateInboxApiContactGroupMember = (
  groupId: number | string,
  memberId: number | string,
  data: { phone?: string; email?: string; first_name?: string; last_name?: string; company?: string },
) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiContactGroupMember>>(
    `/api/contact_groups/${groupId}/members/${memberId}`,
    { member: data },
  );

export const deleteInboxApiContactGroupMember = (groupId: number | string, memberId: number | string) =>
  inboxApiClient.delete<void>(`/api/contact_groups/${groupId}/members/${memberId}`);

export const importInboxApiContactGroupMembers = (id: number | string, file: File) => {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return inboxApiClient.post<InboxApiEnvelope<{ imported: number; skipped: number; contact_count: number }>>(
    `/api/contact_groups/${id}/import_members`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
};

// ---------------------------------------------------------------------
// Email channel OAuth connect (sign-in-with-Google / sign-in-with-
// Microsoft, "Add Inbox > Email" wizard's provider picker) — same
// status-gate + code-exchange split as Facebook/Instagram above, see
// Api::GoogleAuthController/Api::MicrosoftAuthController and
// GoogleEmailLoginService/MicrosoftEmailLoginService. Deliberately ONE
// shared status/result shape for both providers (unlike Facebook's
// page-list vs. Instagram's single-account shapes, which really do
// differ) since both providers return exactly the same fields here —
// see email-oauth.ts for the shared redirect/state-CSRF plumbing.
// ---------------------------------------------------------------------

export interface InboxApiEmailOauthStatus {
  configured: boolean;
  /** OAuth client id — safe to hand to the client, needed to build the
   * login redirect URL (see email-oauth.ts). Present only when
   * `configured` is true. */
  client_id: string | null;
}

export const getInboxApiGoogleEmailStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiEmailOauthStatus>>('/api/google_auth/status');

export const getInboxApiMicrosoftEmailStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiEmailOauthStatus>>('/api/microsoft_auth/status');

export interface InboxApiEmailOauthLoginResult {
  provider: 'google' | 'microsoft';
  email: string;
  name: string | null;
  /** These three go straight into the eventual POST /api/inboxes call as
   * channel_attributes.oauth_access_token/oauth_refresh_token/
   * oauth_token_expires_at (see buildChannelAttributes's 'email' case) —
   * never persisted or used client-side beyond that one submission. */
  access_token: string;
  refresh_token: string;
  expires_in: number | null;
  imap_address: string;
  imap_port: number;
  smtp_address: string;
  smtp_port: number;
  /** True if this company already has a Channel::Email inbox for this
   * address — the step blocks Continue and explains instead of letting
   * the agent create a duplicate, same intent as Facebook/Instagram's
   * own `exists` flags. */
  exists: boolean;
}

export const exchangeInboxApiGoogleEmailCode = (code: string, redirectUri: string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiEmailOauthLoginResult>>('/api/google_auth', {
    code,
    redirect_uri: redirectUri,
  });

export const exchangeInboxApiMicrosoftEmailCode = (code: string, redirectUri: string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiEmailOauthLoginResult>>('/api/microsoft_auth', {
    code,
    redirect_uri: redirectUri,
  });

// ---------------------------------------------------------------------
// Email Campaigns (Broadcasting > Email) — Api::EmailCampaignsController.
// Thin v1: create draft → send via inbox SMTP → per-recipient status.
// Templates themselves stay on default-api (/api/email-template).
// ---------------------------------------------------------------------

export type InboxApiEmailCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'paused'
  | 'queued'
  | 'preparing'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'cancelled';

export interface InboxApiEmailCampaign {
  id: number;
  company_uuid: string;
  inbox_id: number;
  inbox_name?: string | null;
  name: string;
  from_name: string;
  from_email: string;
  reply_to?: string | null;
  subject: string;
  body_html: string;
  body_text?: string | null;
  recipients_raw?: string | null;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  pending_count?: number;
  status: InboxApiEmailCampaignStatus;
  scheduled_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InboxApiEmailCampaignRecipient {
  id: number;
  email: string;
  name?: string | null;
  status: 'pending' | 'sending' | 'sent' | 'rejected';
  bounce_reason?: string | null;
  sent_at?: string | null;
  created_at: string;
}

export interface InboxApiEmailInboxOption {
  id: number;
  name: string;
  email: string;
  smtp_enabled: boolean;
  /** Always true in this build — no domain DKIM/SES verify flow. */
  verified?: boolean;
  verified_for_sending?: boolean;
  business_name?: string | null;
}

export const getInboxApiEmailCampaigns = (params?: {
  status?: string;
  q?: string;
  exclude_drafts?: string;
  exclude_scheduled?: string;
}) => inboxApiClient.get<InboxApiEnvelope<InboxApiEmailCampaign[]>>('/api/email_campaigns', { params });

export const getInboxApiEmailCampaign = (id: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiEmailCampaign>>(`/api/email_campaigns/${id}`);

export const createInboxApiEmailCampaign = (data: {
  name: string;
  inbox_id: number | string;
  recipients_raw: string;
  subject: string;
  body_html: string;
  body_text?: string;
  from_name?: string;
  from_email?: string;
  reply_to?: string;
  /** ISO 8601. Set it and send_campaign schedules instead of sending now. */
  scheduled_at?: string;
}) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiEmailCampaign>>('/api/email_campaigns', {
    email_campaign: data,
  });

export const updateInboxApiEmailCampaign = (
  id: number | string,
  data: Partial<{
    name: string;
    inbox_id: number | string;
    recipients_raw: string;
    subject: string;
    body_html: string;
    body_text: string;
    from_name: string;
    from_email: string;
    reply_to: string;
    scheduled_at: string;
  }>,
) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiEmailCampaign>>(`/api/email_campaigns/${id}`, {
    email_campaign: data,
  });

export const deleteInboxApiEmailCampaign = (id: number | string) =>
  inboxApiClient.delete<void>(`/api/email_campaigns/${id}`);

export const sendInboxApiEmailCampaign = (
  id: number | string,
  options?: { scheduled_at?: string },
) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: InboxApiEmailCampaign }>>(
    `/api/email_campaigns/${id}/send_campaign`,
    options?.scheduled_at ? { scheduled_at: options.scheduled_at } : undefined,
  );

/** Moves an already-scheduled/paused campaign to a new time. ISO 8601. */
export const rescheduleInboxApiEmailCampaign = (id: number | string, scheduledAt: string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: InboxApiEmailCampaign }>>(
    `/api/email_campaigns/${id}/reschedule`,
    { scheduled_at: scheduledAt },
  );

export const pauseInboxApiEmailCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: InboxApiEmailCampaign }>>(
    `/api/email_campaigns/${id}/pause`,
  );

export const resumeInboxApiEmailCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: InboxApiEmailCampaign }>>(
    `/api/email_campaigns/${id}/resume`,
  );

export const cancelInboxApiEmailCampaign = (id: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<{ message: string; campaign: InboxApiEmailCampaign }>>(
    `/api/email_campaigns/${id}/cancel`,
  );

export const getInboxApiEmailCampaignRecipients = (id: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiEmailCampaignRecipient[]>>(
    `/api/email_campaigns/${id}/recipients`,
  );

export const getInboxApiEmailCampaignInboxes = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiEmailInboxOption[]>>('/api/email_campaigns/email_inboxes');

// ---------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------

export interface InboxApiTeam {
  id: number;
  name: string;
  description?: string | null;
  allow_auto_assign?: boolean;
  member_uuids?: string[];
  [key: string]: any;
}

export const getInboxApiTeams = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiTeam[]>>('/api/teams');

export interface CreateInboxApiTeamPayload {
  team: {
    name: string;
    description?: string;
    allow_auto_assign?: boolean;
  };
}

export const createInboxApiTeam = (payload: CreateInboxApiTeamPayload) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiTeam>>('/api/teams', payload);

/** PATCH /api/teams/:id -- Api::TeamsController#update. Same payload shape
 * as create; Admin > Teams' edit form (pages/teams/team-form.tsx)
 * sends every field every time rather than a partial diff, same as
 * updateInboxApiInbox elsewhere in this file. */
export const updateInboxApiTeam = (
  teamId: number | string,
  payload: CreateInboxApiTeamPayload,
) => inboxApiClient.patch<InboxApiEnvelope<InboxApiTeam>>(`/api/teams/${teamId}`, payload);

/** DELETE /api/teams/:id -- Api::TeamsController#destroy. */
export const deleteInboxApiTeam = (teamId: number | string) =>
  inboxApiClient.delete<InboxApiEnvelope<null>>(`/api/teams/${teamId}`);

/** GET /api/teams/:team_id/members -- Api::Teams::MembersController#index.
 * Returns the team's member_uuids array directly (same shape as
 * InboxApiTeam#member_uuids), not a full agent object list -- the
 * member-selector UI resolves uuid -> name/email/avatar itself via
 * useUsersDirectory(), same as add-agents-step.tsx does for inbox
 * collaborators. */
export const getInboxApiTeamMembers = (teamId: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<string[]>>(`/api/teams/${teamId}/members`);

/** PUT /api/teams/:team_id/members -- Api::Teams::MembersController#update.
 * Full-replace semantics (adds the new uuids, removes anything left out
 * of the list) -- see config/routes.rb's header comment on why this is a
 * collection route with no :id segment, matching that controller's
 * actual signature. Admin > Channels > Teams' member-selector step always
 * calls this (never the add-only POST .../members) so unchecking an agent
 * actually removes them. */
export const setInboxApiTeamMembers = (teamId: number | string, userUuids: string[]) =>
  inboxApiClient.put<InboxApiEnvelope<string[]>>(`/api/teams/${teamId}/members`, {
    user_uuids: userUuids,
  });

// ---------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------

export interface InboxApiLabel {
  id: number;
  title: string;
  color: string;
  description?: string | null;
  show_on_sidebar?: boolean;
  [key: string]: any;
}

export const getInboxApiLabels = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiLabel[]>>('/api/labels');

export interface CreateInboxApiLabelPayload {
  label: {
    title: string;
    color: string;
    description?: string;
    show_on_sidebar?: boolean;
  };
}

export const createInboxApiLabel = (payload: CreateInboxApiLabelPayload) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiLabel>>('/api/labels', payload);

// ---------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------

export interface InboxApiConversationListParams {
  inbox_id?: number | string;
  team_id?: number | string;
  status?: 'open' | 'pending' | 'resolved' | 'snoozed';
  mentioned?: boolean;
  q?: string;
  assignee_uuid?: string;
  assignee_type?: 'me' | 'unassigned' | 'assigned';
  sort_by?: 'created_at' | 'priority' | 'waiting_since' | 'last_activity_at';
  page?: number;
  /** Chat secondary sidebar's LABELS section — Api::ConversationsController
   * #apply_label_filter (mcm-repos/inbox-api). A single label id/title as
   * ChatNavLabelItem stores it (String(label.id)) — see use-conversation-list.ts's
   * listParams. */
  label_id?: number | string;
  /** Chat secondary sidebar's Participating/Unattended rows —
   * Api::ConversationsController#apply_conversation_type. */
  conversation_type?: 'participating' | 'unattended';
}

export interface InboxApiConversation {
  id: number;
  uuid: string;
  inbox_id: number;
  contact_uuid: string | null;
  // Local, best-effort fallback name for opaque-id channels (Facebook/
  // Instagram/Telegram) contact-api can't create a real contact for — see
  // Conversation#contact_display_name on inbox-api. null for every other
  // channel/whenever nothing was ever resolved; lib/messenger/inbox-mappers.ts's
  // mapConversation only falls back to it once the real contact-api
  // lookup (services/api's getContactDetail) has already come back empty.
  contact_display_name?: string | null;
  assignee_uuid: string | null;
  team_id: number | null;
  status: 'open' | 'pending' | 'resolved' | 'snoozed';
  priority: 'urgent' | 'high' | 'medium' | 'low' | null;
  labels: { id: number; title: string; color: string }[];
  // Content/direction/private flag of the most recent non-activity message --
  // see Conversation#last_message_summary on inbox-api. null when the
  // conversation has no real messages yet (e.g. just created).
  last_message_summary?: { content: string; outgoing: boolean; private: boolean } | null;
  custom_attributes?: Record<string, any>;
  // Conversation#csat_rating/#csat_feedback on inbox-api -- delegate to the
  // conversation's `has_one :csat_survey_response`. Both null until the
  // customer actually submits a rating (or csat_survey_enabled is off for
  // the inbox); see lib/messenger/inbox-mappers.ts's mapConversation and
  // the Contact panel's CSAT section for where these end up rendered.
  csat_rating?: number | null;
  csat_feedback?: string | null;
  unread_count: number;
  last_activity_at: string;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

export interface InboxApiConversationListMeta {
  mine_count: number;
  unassigned_count: number;
  assigned_count: number;
  all_count: number;
  page: number;
  per_page: number;
}

export const getInboxApiConversations = (params: InboxApiConversationListParams) =>
  inboxApiClient.get<
    InboxApiEnvelope<InboxApiConversation[]> & { meta: InboxApiConversationListMeta }
  >('/api/conversations', { params });

/** One condition of POST /api/conversations/filter (ConversationFilterService
 * on inbox-api). Conditions join with AND unless `query_operator` says OR. */
export interface InboxApiFilterCondition {
  attribute_key: string;
  filter_operator: 'equal_to' | 'not_equal_to' | 'is_greater_than' | 'is_less_than' | 'days_before';
  values: (string | number)[];
  query_operator?: 'AND' | 'OR';
}

/** POST /api/conversations/filter. `meta.all_count` is the server's count of
 * every match, whatever the page; `data` is one page of 25 rows. Used by
 * Analytics to count conversations per inbox, status and day without paging. */
export const filterInboxApiConversations = (payload: InboxApiFilterCondition[], page = 1) =>
  inboxApiClient.post<
    InboxApiEnvelope<InboxApiConversation[]> & {
      meta: { mine_count: number; unassigned_count: number; all_count: number };
    }
  >('/api/conversations/filter', { payload, page });

/** POST /api/conversations/:id/update_last_seen —
 * Api::ConversationsController#update_last_seen. Bumps the agent's (and,
 * if they're the assignee, the assignee's) last-seen watermark on the
 * conversation to now — this is what Conversation#unread_count is
 * computed from server-side (messages created since that watermark), so
 * it's the real "mark as read" call, same as Chatwoot fires the moment a
 * conversation is opened (see use-conversation-list.ts, which calls this
 * whenever `selectedConversationId` changes). Empty response body
 * (`render_success(nil)` on the backend) — the caller only needs to know
 * the call didn't fail, then refetches/overrides `unreadCount` itself. */
export const markInboxApiConversationSeen = (conversationId: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<null>>(
    `/api/conversations/${conversationId}/update_last_seen`,
  );

/** POST /api/conversations/:id/toggle_typing_status --
 * Api::ConversationsController#toggle_typing_status. Broadcasts this
 * agent's typing on/off state to the rest of the company over inbox-api's
 * existing NATS -> socket-api pipeline (see EventPublisher#conversation_typing
 * on the backend); the frontend picks it back up via the already-existing
 * `typingList` in socket-events-context.tsx, keyed by this same
 * conversation's `id`. Empty response body, fire-and-forget from the
 * caller's side same as markInboxApiConversationSeen above -- see
 * use-conversation-list.ts's `sendTypingStatus`. */
export const toggleInboxApiConversationTyping = (
  conversationId: number | string,
  typingStatus: 'on' | 'off',
) =>
  inboxApiClient.post<InboxApiEnvelope<null>>(
    `/api/conversations/${conversationId}/toggle_typing_status`,
    { typing_status: typingStatus },
  );

// ---------------------------------------------------------------------
// Conversation management -- Assignment / Priority / Labels / Participants /
// Custom attributes. Real Api::ConversationsController /
// Api::Conversations::AssignmentsController / Api::Conversations::
// ParticipantsController endpoints (mcm-repos/inbox-api's config/routes.rb) --
// replacing the Contact panel's former session-local-only mutators (see
// hooks/messenger/use-conversation-list.ts's own header comment, which
// used to call these out as "the next slice, not this one").
// ---------------------------------------------------------------------

/** PATCH /api/conversations/:id/priority -- Api::ConversationsController#toggle_priority.
 * A blank/undefined `priority` clears it (backend: `params[:priority]`
 * blank -> nil), so callers pass `null` rather than omitting the key. */
export const updateInboxApiConversationPriority = (
  conversationId: number | string,
  priority: 'urgent' | 'high' | 'medium' | 'low' | null,
) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/priority`,
    { priority: priority ?? '' },
  );

/** DELETE /api/conversations/:id -- Api::ConversationsController#destroy
 * (2026-09-23, see Floatchat-web-app's own Api::V1::Accounts::
 * ConversationsController#destroy for the reference this mirrors). A real
 * hard delete -- admin-only on the backend (Current.role === 'ADMIN'; a
 * non-admin gets a 403), so callers should keep this behind the same
 * admin-only UI gate the reference app uses (its Vue Policy component --
 * see message-thread.tsx's IS_ADMIN check). */
export const deleteInboxApiConversation = (conversationId: number | string) =>
  inboxApiClient.delete<InboxApiEnvelope<null>>(`/api/conversations/${conversationId}`);

/** PATCH /api/conversations/:id/status -- Api::ConversationsController#update_status.
 * An explicit `status` always sets it directly (the backend's own
 * open<->resolved toggle only kicks in when `status` is omitted entirely,
 * which this client never does -- the Resolve control always sends one of
 * the four real values). */
export const updateInboxApiConversationStatus = (
  conversationId: number | string,
  status: 'open' | 'pending' | 'resolved' | 'snoozed',
  // Api::ConversationsController#update_status: snoozed_until is optional
  // and only meaningful alongside status: 'snoozed' -- an ISO8601 string,
  // parsed server-side with Time.zone.parse (see
  // Api::ConversationsController#parse_date_time). Omitted (or null) for
  // every other status, and for a "snooze until the contact's next
  // reply" snooze (see lib/messenger/snooze-options.ts's header comment).
  snoozedUntil?: string | null,
) =>
  inboxApiClient.patch<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/status`,
    snoozedUntil ? { status, snoozed_until: snoozedUntil } : { status },
  );

/** POST /api/conversations/:conversation_id/assignments --
 * Api::Conversations::AssignmentsController#create. `assignee_uuid: null`
 * unassigns (the controller only branches on the *key* being present, so
 * this client always sends the key; the backend accepts a nil value the
 * same way Conversation#assign_agent! does). */
export const assignInboxApiConversationAgent = (
  conversationId: number | string,
  assigneeUuid: string | null,
  assigneeName?: string,
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/assignments`,
    { assignee_uuid: assigneeUuid, assignee_name: assigneeName },
  );

/** Same endpoint as above, keyed on `team_id` instead -- the controller
 * branches on whichever key is present (never both in one call). `null`
 * unassigns the team (Conversation#assign_team!(nil)). */
export const assignInboxApiConversationTeam = (
  conversationId: number | string,
  teamId: number | string | null,
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/assignments`,
    { team_id: teamId },
  );

/** POST /api/conversations/:id/labels/:label_id -- Api::ConversationsController#add_label. */
export const addInboxApiConversationLabel = (
  conversationId: number | string,
  labelId: number | string,
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/labels/${labelId}`,
  );

/** DELETE /api/conversations/:id/labels/:label_id -- Api::ConversationsController#remove_label. */
export const removeInboxApiConversationLabel = (
  conversationId: number | string,
  labelId: number | string,
) =>
  inboxApiClient.delete<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/labels/${labelId}`,
  );

/** POST /api/conversations/:id/custom_attributes --
 * Api::ConversationsController#custom_attributes. Replaces the whole
 * `custom_attributes` hash (not a merge) -- same semantics as the backend
 * action itself, so callers must always send the complete resulting hash
 * (see the Contact panel's Conversation Attributes section, which keeps
 * the current hash in memory and only ever PATCHes the full updated
 * copy). */
export const updateInboxApiConversationCustomAttributes = (
  conversationId: number | string,
  customAttributes: Record<string, string>,
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/custom_attributes`,
    { custom_attributes: customAttributes },
  );

/** GET /api/conversations/:conversation_id/participants --
 * Api::Conversations::ParticipantsController#show. Returns the plain
 * array of default-api User uuids currently watching this conversation
 * (Conversation#participant_uuids) -- not wrapped in an object. */
export const getInboxApiConversationParticipants = (conversationId: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<string[]>>(
    `/api/conversations/${conversationId}/participants`,
  );

/** PATCH /api/conversations/:conversation_id/participants --
 * Api::Conversations::ParticipantsController#update. Replaces the full
 * participant list in one call (adds every uuid in `userUuids` that
 * isn't already watching, removes every current watcher not in the
 * list) -- same full-replace contract the backend action documents,
 * rather than this client tracking an add/remove diff itself. */
export const setInboxApiConversationParticipants = (
  conversationId: number | string,
  userUuids: string[],
) =>
  inboxApiClient.patch<InboxApiEnvelope<string[]>>(
    `/api/conversations/${conversationId}/participants`,
    { user_uuids: userUuids },
  );

// ---------------------------------------------------------------------
// Messages (conversation-scoped)
// ---------------------------------------------------------------------

/** One entry from Api::Conversations::MessagesController::MESSAGE_JSON_OPTS's
 * `attachments` include (see Attachment's model — file_type/filename/
 * file_size are all best-effort, see that model's own comments). */
export interface InboxApiAttachment {
  id: number;
  message_id: number;
  file_type: 'image' | 'audio' | 'video' | 'file' | string;
  file_url: string;
  filename: string | null;
  file_size: number | null;
  external_url: string | null;
  fallback_title: string | null;
  [key: string]: any;
}

export interface InboxApiMessage {
  id: number;
  conversation_id: number;
  inbox_id: number;
  sender_type: 'agent' | 'contact' | 'agent_bot' | 'system' | null;
  sender_uuid: string | null;
  message_type: 'incoming' | 'outgoing' | 'activity' | 'template';
  content_type: string;
  content: string | null;
  /** Set for a Channel::Email inbound message that had an HTML part —
   * see EmailContentExtractor (mcm-repos/inbox-api) and
   * lib/messenger/inbox-mappers.ts's mapMessage, which lifts
   * `email.html_content` out to ConversationMessage#htmlContent. Already
   * safelist-sanitized server-side. */
  /** deleted/translations -- Message Context Menu (gap-audit): set by
   * Api::Conversations::MessagesController#destroy (soft delete, content
   * overwritten to "This message was deleted") and #translate (caches
   * each target-language result here so a repeat request is free) —
   * see lib/messenger/inbox-mappers.ts's mapMessage, which lifts both
   * out to ConversationMessage#deleted/#translations. */
  content_attributes?:
    | {
        email?: { html_content?: string };
        deleted?: boolean;
        translations?: Record<string, string>;
      }
    | Record<string, any>;
  /** Bug fix: the reply-quote preview (lib/messenger/inbox-mappers.ts's
   * mapMessage -> ConversationMessage#inReplyToId) used to read this off
   * `content_attributes.in_reply_to`, which inbox-api never actually
   * populates -- db/migrate/20260909000005_add_in_reply_to_message_id_to_messages.rb's
   * own header comment says explicitly this is "a real self-referential
   * FK rather than a content_attributes slot", so it comes back here as
   * this real column (via Message#as_json's default column dump) instead. */
  in_reply_to_message_id?: number | string | null;
  private: boolean;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  created_at: string;
  attachments?: InboxApiAttachment[];
  /** Real jsonb column (Message#as_json's default column dump -- no
   * `only`/`except` scopes it out, see
   * Api::Conversations::MessagesController::MESSAGE_JSON_OPTS). Channel
   * send services (e.g. TwilioSmsService#handle_response!) write
   * `error` here on a failed outbound send; lib/messenger/inbox-mappers.ts's
   * mapMessage lifts it out to ConversationMessage#failureReason. */
  additional_attributes?: { error?: string } | Record<string, any>;
  [key: string]: any;
}

export const getInboxApiConversationMessages = (conversationId: number | string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiMessage[]>>(
    `/api/conversations/${conversationId}/messages`,
  );

/** POST .../messages body — matches Api::Conversations::MessagesController#message_params
 * on the backend (content/content_type/private/in_reply_to are permitted;
 * everything else, like sender/message_type, is set server-side from the
 * authenticated agent — see that action's own header comment). `private:
 * true` is how a composer "Private Note" send is distinguished from a real
 * reply — same distinction InboxApiMessage['private'] already carries on
 * the read side (see lib/messenger/inbox-mappers.ts's mapMessage). */
export interface CreateInboxApiMessagePayload {
  content: string;
  content_type?: string;
  private?: boolean;
  in_reply_to_message_id?: number | string;
  content_attributes?: Record<string, any>;
}

/** media-messages-handling-plan.md, Phase 3 — `files`, when given, sends
 * as `multipart/form-data` instead of JSON: `message[...]` fields plus one
 * `attachments[]` entry per file, matching Api::Conversations::
 * MessagesController#message_params/#attach_files! exactly (the backend
 * already accepted this shape — see that controller's own header comment
 * — nothing changes there for this). Same 'Content-Type': 'multipart/form-data'
 * override pattern already used elsewhere in this app for file uploads
 * (see uploadContactInLead/uploadDncCampaign in services/api/index.tsx) —
 * inboxApiClient's own default JSON content-type header would otherwise
 * mis-encode the request. */
export const createInboxApiMessage = (
  conversationId: number | string,
  payload: CreateInboxApiMessagePayload,
  files?: File[],
) => {
  if (files && files.length > 0) {
    const formData = new FormData();
    formData.append('message[content]', payload.content ?? '');
    if (payload.private !== undefined) formData.append('message[private]', String(payload.private));
    if (payload.content_type) formData.append('message[content_type]', payload.content_type);
    if (payload.in_reply_to_message_id !== undefined) {
      formData.append('message[in_reply_to_message_id]', String(payload.in_reply_to_message_id));
    }
    if (payload.content_attributes) {
      // Append each attribute separately for Rails strong params to pick up nested hashes
      Object.entries(payload.content_attributes).forEach(([key, value]) => {
        formData.append(`message[content_attributes][${key}]`, String(value));
      });
    }
    files.forEach((file) => formData.append('attachments[]', file, file.name));

    return inboxApiClient.post<InboxApiEnvelope<InboxApiMessage>>(
      `/api/conversations/${conversationId}/messages`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
  }

  return inboxApiClient.post<InboxApiEnvelope<InboxApiMessage>>(
    `/api/conversations/${conversationId}/messages`,
    { message: payload },
  );
};

/** DELETE .../messages/:id — Api::Conversations::MessagesController#destroy.
 * A SOFT delete on the backend (content overwritten to "This message was
 * deleted", content_attributes.deleted set, attachments actually
 * destroyed) — the row and its id survive, so the response's `content`/
 * `content_attributes` are what a follow-up messages refetch will show;
 * mapMessage's `deleted` field is what MessageBubble checks to grey the
 * bubble out and hide its own context-menu actions from then on. */
export const deleteInboxApiMessage = (conversationId: number | string, messageId: number | string) =>
  inboxApiClient.delete<InboxApiEnvelope<InboxApiMessage>>(
    `/api/conversations/${conversationId}/messages/${messageId}`,
  );

/** POST .../messages/:id/translate — Api::Conversations::
 * MessagesController#translate (body: `target_language`, an ISO 639-1
 * code like "es"/"fr"). Calls GoogleTranslateService server-side and
 * caches the result under content_attributes.translations[target_language]
 * (see that action's own header comment for the caveat: it needs a real
 * GOOGLE_TRANSLATE_API_KEY configured, or this 502s) — a repeat request
 * for the same message+language is then served from that cache instead
 * of calling Google again. The response is the full message row plus the
 * two fields below, which is what the caller actually wants to show
 * immediately, without waiting on a separate messages refetch to pick up
 * the newly-cached translation. */
export interface InboxApiTranslateMessageResult extends InboxApiMessage {
  translated_content: string;
  target_language: string;
}

export const translateInboxApiMessage = (
  conversationId: number | string,
  messageId: number | string,
  targetLanguage: string,
) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiTranslateMessageResult>>(
    `/api/conversations/${conversationId}/messages/${messageId}/translate`,
    { target_language: targetLanguage },
  );

// ---------------------------------------------------------------------
// A2P 10DLC for Twilio SMS inboxes (inbox-api docs/sms-inbox-10dlc-plan.md,
// Phase 3) -- Api::Sms10dlc::* controllers. Company admins only.
// ---------------------------------------------------------------------

export type Sms10dlcStatus = 'draft' | 'pending' | 'approved' | 'failed' | 'suspended';
export type Sms10dlcProfileStatus =
  | 'profile_draft'
  | 'profile_pending'
  | 'profile_approved'
  | 'profile_failed';

export interface Sms10dlcInboxSummary {
  id: number;
  uuid: string;
  name: string;
  channel_type: string;
  phone_number?: string | null;
  twilio_account_sid?: string | null;
}

export interface Sms10dlcBrand {
  id: number;
  provider: 'twilio';
  status: Sms10dlcStatus;
  failure_reason?: string | null;
  customer_profile_status: Sms10dlcProfileStatus;
  customer_profile_failure_reason?: string | null;
  business_name: string;
  inbox_id: number;
  inbox: Sms10dlcInboxSummary | null;
  profile_submittable: boolean;
  submittable: boolean;
  campaigns: { id: number; status: Sms10dlcStatus; use_case: string; twilio_campaign_sid?: string | null }[];
  [field: string]: unknown;
}

export interface Sms10dlcPhoneAssignment {
  id: number;
  inbox_id: number;
  status: 'pending' | 'assigned' | 'failed';
  failure_reason?: string | null;
  twilio_phone_number_sid?: string | null;
  inbox: Sms10dlcInboxSummary | null;
}

export interface Sms10dlcCampaign {
  id: number;
  provider: 'twilio';
  status: Sms10dlcStatus;
  failure_reason?: string | null;
  use_case: 'marketing' | 'customer_care' | 'mixed' | 'two_factor_auth' | 'transactional';
  description: string;
  message_flow: string;
  sample_messages: string[];
  privacy_policy_url?: string | null;
  terms_and_conditions_url?: string | null;
  sms_10dlc_brand_id: number;
  brand: { id: number; business_name: string; status: Sms10dlcStatus } | null;
  inbox: Sms10dlcInboxSummary | null;
  submittable: boolean;
  phone_assignments: Sms10dlcPhoneAssignment[];
  [field: string]: unknown;
}

/** registration_state, from Api::Sms10dlc::RegistrationsController#show. */
export type Sms10dlcRegistrationState =
  | 'not_registered'
  | 'pending_registration'
  | 'registered'
  | 'failed'
  | 'campaign_verified_number_status_unknown'
  | 'registered_outside_app'
  | 'external_pending'
  | 'unknown';

export interface Sms10dlcRegistration {
  inbox: Sms10dlcInboxSummary;
  assignment:
    | (Omit<Sms10dlcPhoneAssignment, 'inbox'> & {
        campaign: { id: number; status: Sms10dlcStatus; use_case: string } | null;
      })
    | null;
  registration_state: Sms10dlcRegistrationState;
  campaign_sid?: string | null;
  campaign_name?: string | null;
  campaign_status?: string | null;
  error?: string;
}

export const getSms10dlcRegistration = (inboxId: string | number) =>
  inboxApiClient.get<InboxApiEnvelope<Sms10dlcRegistration>>(`/api/sms_10dlc/registrations/${inboxId}`);

export const getSms10dlcTwilioAccounts = () =>
  inboxApiClient.get<
    InboxApiEnvelope<{ twilio_account_sid: string; inboxes: Sms10dlcInboxSummary[] }[]>
  >('/api/sms_10dlc/registrations/twilio_accounts');

export const getSms10dlcBrands = () =>
  inboxApiClient.get<InboxApiEnvelope<Sms10dlcBrand[]>>('/api/sms_10dlc/brands');

export const createSms10dlcBrand = (brand: Record<string, unknown>) =>
  inboxApiClient.post<InboxApiEnvelope<Sms10dlcBrand>>('/api/sms_10dlc/brands', { brand });

export const updateSms10dlcBrand = (id: number, brand: Record<string, unknown>) =>
  inboxApiClient.patch<InboxApiEnvelope<Sms10dlcBrand>>(`/api/sms_10dlc/brands/${id}`, { brand });

export const submitSms10dlcCustomerProfile = (id: number) =>
  inboxApiClient.post<InboxApiEnvelope<Sms10dlcBrand>>(`/api/sms_10dlc/brands/${id}/submit_customer_profile`);

export const submitSms10dlcBrand = (id: number) =>
  inboxApiClient.post<InboxApiEnvelope<Sms10dlcBrand>>(`/api/sms_10dlc/brands/${id}/submit`);

export const getSms10dlcCampaigns = (brandId?: number) =>
  inboxApiClient.get<InboxApiEnvelope<Sms10dlcCampaign[]>>('/api/sms_10dlc/campaigns', {
    params: brandId ? { brand_id: brandId } : undefined,
  });

export const createSms10dlcCampaign = (campaign: Record<string, unknown>) =>
  inboxApiClient.post<InboxApiEnvelope<Sms10dlcCampaign>>('/api/sms_10dlc/campaigns', { campaign });

export const updateSms10dlcCampaign = (id: number, campaign: Record<string, unknown>) =>
  inboxApiClient.patch<InboxApiEnvelope<Sms10dlcCampaign>>(`/api/sms_10dlc/campaigns/${id}`, { campaign });

export const submitSms10dlcCampaign = (id: number) =>
  inboxApiClient.post<InboxApiEnvelope<Sms10dlcCampaign>>(`/api/sms_10dlc/campaigns/${id}/submit`);

export const assignSms10dlcNumbers = (id: number, inboxIds: number[]) =>
  inboxApiClient.post<
    InboxApiEnvelope<{
      assignments: { inbox_id: number; status: string; message?: string; twilio_phone_number_sid?: string }[];
      campaign: Sms10dlcCampaign;
    }>
  >(`/api/sms_10dlc/campaigns/${id}/assign_numbers`, { inbox_ids: inboxIds });

export interface InboxApiSearchMessage {
  id: number | string;
  conversation_id: number | string;
  conversation_display_id?: number | string;
  inbox_name?: string;
  sender_type?: string;
  content: string;
  created_at: string;
}

export interface InboxApiTranslationStatus {
  configured: boolean;
  provider: 'google' | 'openai' | null;
}

export const getInboxApiConversationById = (id: string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiConversation>>(`/api/conversations/${id}`);

/** The Messages group of the conversation-list search box --
 * Api::ConversationsController#search_messages. Unlike getInboxApiConversations'
 * own `q` param (which narrows conversation ROWS to ones with a match,
 * without saying which message matched), this returns the matching
 * Message rows themselves so the search UI can show "Bot wrote: ..." style
 * result rows, same as the reference's own grouped search results. */

export const searchInboxApiMessages = (q: string) =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiSearchMessage[]>>('/api/conversations/search_messages', {
    params: { q },
  });

/** POST /api/conversations/:id/update_last_seen —
 * Api::ConversationsController#update_last_seen. Bumps the agent's (and,
 * if they're the assignee, the assignee's) last-seen watermark on the
 * conversation to now — this is what Conversation#unread_count is
 * computed from server-side (messages created since that watermark), so
 * it's the real "mark as read" call, same as Chatwoot fires the moment a
 * conversation is opened (see use-conversation-list.ts, which calls this
 * whenever `selectedConversationId` changes). Empty response body
 * (`render_success(nil)` on the backend) — the caller only needs to know
 * the call didn't fail, then refetches/overrides `unreadCount` itself. */

export const markInboxApiConversationUnread = (conversationId: number | string) =>
  inboxApiClient.post<InboxApiEnvelope<InboxApiConversation>>(
    `/api/conversations/${conversationId}/unread`,
  );

/** POST /api/conversations/:id/toggle_typing_status --
 * Api::ConversationsController#toggle_typing_status. Broadcasts this
 * agent's typing on/off state to the rest of the company over inbox-api's
 * existing NATS -> socket-api pipeline (see EventPublisher#conversation_typing
 * on the backend); the frontend picks it back up via the already-existing
 * `typingList` in socket-events-context.tsx, keyed by this same
 * conversation's `id`. Empty response body, fire-and-forget from the
 * caller's side same as markInboxApiConversationSeen above -- see
 * use-conversation-list.ts's `sendTypingStatus`. */

export const getInboxApiTranslationStatus = () =>
  inboxApiClient.get<InboxApiEnvelope<InboxApiTranslationStatus>>('/api/translation/status');

/** POST .../messages/:id/translate — Api::Conversations::
 * MessagesController#translate (body: `target_language`, an ISO 639-1
 * code like "es"/"fr"). Calls MessageTranslationService server-side
 * (Google Translate if configured, otherwise OpenAI) and caches the
 * result under content_attributes.translations[target_language] — a repeat request
 * for the same message+language is then served from that cache instead
 * of calling Google again. The response is the full message row plus the
 * two fields below, which is what the caller actually wants to show
 * immediately, without waiting on a separate messages refetch to pick up
 * the newly-cached translation. */
