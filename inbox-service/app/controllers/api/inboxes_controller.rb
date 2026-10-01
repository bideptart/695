class Api::InboxesController < Api::BaseController
  before_action :set_inbox, only: %i[show update destroy weekly_schedule sync_whatsapp_templates avatar upload_avatar destroy_avatar reauthorize_facebook reauthorize_instagram submit_rcs_sender upload_logo_image destroy_logo_image upload_banner_image destroy_banner_image]

  def index
    render_success Inbox.where(company_scope).order(:name).as_json
  end

  def show
    render_success @inbox.as_json
  end

  # GET /api/inboxes/contactable?contact_uuid=&phone=&email=
  #
  # Agent-initiated "New message" (Floatchat-web-app's ComposeConversation
  # "Via:" picker): the inboxes this contact can be messaged through, each with
  # the `source_id` a conversation there must be created with. Phone channels
  # (WhatsApp Cloud/Infobip, Twilio, SMS) need the contact's phone, Email needs
  # an email; an inbox the contact already has a ContactInbox on is always
  # offered, reusing that exact source_id so no duplicate conversation thread
  # is created. Source-id shapes mirror what each inbound webhook stores
  # (Twilio E.164 with "+", Cloud/Infobip digits only).
  def contactable
    phone_digits = params[:phone].to_s.gsub(/\D/, "")
    email = params[:email].to_s.strip.downcase
    existing = params[:contact_uuid].present? ? ContactInbox.where(contact_uuid: params[:contact_uuid]).index_by(&:inbox_id) : {}

    options = Inbox.where(company_scope).order(:name).filter_map do |inbox|
      channel = inbox.channel
      derived =
        case inbox.channel_type
        when "Channel::Whatsapp", "Channel::WhatsappInfobip" then phone_digits.presence
        when "Channel::TwilioSms", "Channel::Sms" then ("+#{phone_digits}" if phone_digits.present?)
        when "Channel::Email" then email.presence
        end
      current = existing[inbox.id]
      source_id = current&.source_id || derived
      next if source_id.blank?

      {
        inbox_id: inbox.id,
        name: inbox.name,
        channel_type: inbox.channel_type,
        medium: channel.respond_to?(:medium) ? channel.medium : nil,
        source_id: source_id,
        contact_inbox_id: current&.id,
      }
    end
    render_success options
  end

  def create
    # db_name/created_by_user_uuid: captured here, at inbox-creation time,
    # because inbound webhooks for this inbox later run with no Current at
    # all -- see the migration's header comment and ContactApiService.
    channel = create_channel!
    inbox = Inbox.new(inbox_params.merge(name: inbox_params[:name].presence || default_inbox_name(channel),
                                          company_uuid: Current.company_uuid, channel_id: channel.id,
                                          db_name: Current.db_name, created_by_user_uuid: Current.user_uuid))
    inbox.save!
    render_success inbox.as_json, status: :created
  rescue TelegramChannelSetupService::SetupError, ChannelCredentialsService::InvalidCredentials => e
    render json: { success: false, error: { message: e.message } }, status: :unprocessable_entity
  end

  def update
    @inbox.update!(inbox_params.except(:channel_type))
    update_inbox_working_hours if params.dig(:inbox, :working_hours).present?
    update_channel_attributes! if params.dig(:inbox, :channel_attributes).present?
    render_success @inbox.reload.as_json
  rescue TelegramChannelSetupService::SetupError => e
    render json: { success: false, error: { message: e.message } }, status: :unprocessable_entity
  end

  # Chatwoot: WorkingHoursController#update / InboxesController's
  # `update_inbox_working_hours` after_action. inbox-api exposes only the
  # bulk path (whole-week replace via PATCH /inboxes/:id with a
  # `working_hours:` array) rather than also standing up Chatwoot's
  # separate single-day `PATCH /working_hours/:id` endpoint — one way in
  # is enough here, and #update_working_hours already replaces the full
  # week atomically.
  def weekly_schedule
    render_success @inbox.weekly_schedule
  end

  def destroy
    @inbox.destroy
    head :no_content
  end

  def regenerate_token
    set_inbox
    channel = @inbox.channel
    if channel.respond_to?(:regenerate_hmac_token!)
      channel.regenerate_hmac_token!
    elsif channel.respond_to?(:hmac_token)
      channel.update!(hmac_token: SecureRandom.hex(16))
    end
    render_success @inbox.reload.as_json
  end

  # Phase 7, task #4 — WhatsApp Embedded Signup config gate. GET,
  # collection-level, unauthenticated-shape response (no secrets) so the
  # frontend can decide whether to even show "Connect to Meta" before the
  # agent does anything (WhatsappEmbeddedStep). `configured` is true only
  # once an admin has actually set all three of INFOBIP_META_APP_ID/
  # INFOBIP_META_APP_SECRET/INFOBIP_META_CONFIG_ID on this server — App Secret
  # is deliberately never included in the response, only used server-side
  # by MetaEmbeddedSignupService's token exchange. `app_id`/`config_id`
  # are safe to hand to the client — they're exactly what Meta's own JS
  # SDK snippet embeds in a page (FB.init's appId, FB.login's config_id).
  def whatsapp_embedded_signup_status
    configured = ENV["INFOBIP_META_APP_ID"].present? && ENV["INFOBIP_META_APP_SECRET"].present? && ENV["INFOBIP_META_CONFIG_ID"].present?
    # NOTE: render_success's signature is `(data = nil, status: :ok, meta:
    # nil)` — the braces here are load-bearing, not stylistic. Without
    # them Ruby treats configured:/app_id:/config_id: as keyword
    # arguments against that signature and raises ArgumentError (unknown
    # keyword), instead of passing this as the single `data` Hash.
    render_success({
      configured: configured,
      app_id: configured ? ENV["INFOBIP_META_APP_ID"] : nil,
      config_id: configured ? ENV["INFOBIP_META_CONFIG_ID"] : nil,
    })
  end

  # Phase 7, task #4 — WhatsApp Embedded Signup scaffold (see
  # MetaEmbeddedSignupService's header comment for the full writeup:
  # real code, calling real Meta endpoints, but only works once real
  # INFOBIP_META_APP_ID/INFOBIP_META_APP_SECRET replace the blank .env.example
  # placeholders, plan §8/§9). Collection-level (no inbox exists yet at
  # this point) — body: `code`, `phone_number_id`, `business_account_id`
  # (the WABA id — both handed back by Meta's JS SDK on Embedded Signup
  # completion, see whatsapp-embedded-step.tsx's session-info listener).
  # Returns the exchanged token + phone info for the frontend to then
  # submit as `channel_attributes` on a normal `POST /api/inboxes` call
  # (channel_type: "Channel::Whatsapp") — this endpoint deliberately
  # does not create the inbox itself, see the service's header comment.
  # As a side effect it also subscribes this app to the WABA's webhooks
  # (MetaEmbeddedSignupService#perform's #subscribe_app! step) so inbound
  # messages for the number actually start arriving at
  # POST /api/webhooks/whatsapp without a manual Meta dashboard step.
  def whatsapp_embedded_signup
    result = MetaEmbeddedSignupService.new(
      code: params.require(:code),
      phone_number_id: params.require(:phone_number_id),
      business_account_id: params.require(:business_account_id),
    ).perform
    render_success result
  rescue MetaEmbeddedSignupService::SignupError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end

  # WhatsApp via Infobip config gate — same shape/purpose as
  # #whatsapp_embedded_signup_status above, gating whatsapp-infobip-step.tsx's
  # "Continue with Infobip" instead of Meta's popup. `infobip_api_key` is
  # never included in the response (server-side only, injected by
  # #create_channel! below) — `base_url` is safe to show since it's not a
  # credential, and useful for the agent to confirm which Infobip account
  # this org is wired to.
  def whatsapp_infobip_status
    configured = infobip_wa_api_key.present?
    render_success({ configured: configured, base_url: configured ? infobip_wa_base_url : nil })
  end

  def rcs_infobip_status
    configured = infobip_wa_api_key.present?
    render_success({ configured: configured, base_url: Channel::RcsInfobip::DEFAULT_BASE_URL })
  end

  # Phase 7, task #4 — WhatsApp template sync scaffold (see
  # Broadcasting::Whatsapp::TemplateSyncService's header comment for the same
  # untested/placeholder-credentials caveat as
  # #whatsapp_embedded_signup above). Only meaningful for a
  # Channel::Whatsapp inbox.
  def sync_whatsapp_templates
    channel = @inbox.channel
    unless channel.is_a?(Channel::Whatsapp)
      return render json: { success: false, error: { message: "sync_whatsapp_templates is only supported for Channel::Whatsapp inboxes" } }, status: :unprocessable_entity
    end

    templates = WhatsappTemplateSyncService.new(channel: channel).perform
    render_success templates.as_json
  end

  # Phase 7, task #7 — inbox avatar. Same explicit-`send_data`-instead-
  # of-`rails_blob_url` pattern as Api::AttachmentsController#download
  # (see Inbox#avatar_url / Attachment's class comment for why).
  def avatar
    return render(json: { success: false, error: { message: "no avatar attached" } }, status: :not_found) unless @inbox.avatar.attached?

    send_data @inbox.avatar.download, filename: @inbox.avatar.filename.to_s, type: @inbox.avatar.content_type, disposition: "inline"
  end

  # POST /api/inboxes/:id/avatar — multipart/form-data, body: `avatar`
  # (the uploaded file). Replaces any existing avatar (ActiveStorage's
  # `attach` on a has_one_attached association purges the old blob).
  # `attach` itself persists the blob/attachment immediately,
  # independent of the parent record's own save — so
  # Inbox#acceptable_avatar is enforced explicitly here via `#valid?`
  # (not for free the way a normal `update!` would) and the just-
  # attached blob is purged again on a rejection, so an oversized/wrong-
  # type file never lingers attached.
  def upload_avatar
    @inbox.avatar.attach(params.require(:avatar))
    if @inbox.valid?
      render_success @inbox.reload.as_json
    else
      @inbox.avatar.purge
      render json: { success: false, error: { message: @inbox.errors.full_messages.join(", ") } }, status: :unprocessable_entity
    end
  end

  def destroy_avatar
    @inbox.avatar.purge
    render_success @inbox.reload.as_json
  end

  # Facebook/Instagram inbox settings-page build (see project doc
  # facebook-instagram-inbox-settings-build.md) -- the Settings tab's
  # "Reconnect" action for a Channel::FacebookPage inbox whose token
  # Meta has invalidated (Reauthorizable#reauthorization_required).
  #
  # POST /api/inboxes/:id/reauthorize_facebook -- body: `omniauth_token`
  # (FB.login()'s authResponse.accessToken, requested with
  # auth_type: 'reauthorize' -- see social-inbox-settings.tsx). Re-runs
  # the exact same FacebookPagesLookupService the initial connect step
  # uses (facebook-step.tsx / Api::FacebookPagesController#create), then
  # applies the fresh page-scoped token to THIS inbox's *existing*
  # Channel::FacebookPage in place (matched by page_id) rather than
  # creating a new inbox -- mirrors Floatchat-web-app's
  # `inboxes/reauthorizeFacebookPage` action. Errors (rather than
  # silently no-ops) if the Facebook account the agent just logged in
  # with doesn't manage this specific Page, since applying a token for
  # the wrong page would look like a successful reconnect while actually
  # leaving the real problem unfixed.
  def reauthorize_facebook
    channel = @inbox.channel
    unless channel.is_a?(Channel::FacebookPage)
      return render json: { success: false, error: { message: "This inbox is not a Facebook Page channel" } }, status: :unprocessable_entity
    end

    result = FacebookPagesLookupService.new(
      short_lived_token: params.require(:omniauth_token),
      company_uuid: Current.company_uuid,
    ).perform
    page = result[:page_details].find { |p| p[:id] == channel.page_id }
    unless page
      return render json: { success: false, error: { message: "The Facebook account you logged in with doesn't manage this Page -- log in with the account that manages this inbox's connected Page instead." } }, status: :unprocessable_entity
    end

    channel.update!(page_access_token: page[:access_token], user_access_token: result[:user_access_token],
                     page_name: page[:name])
    channel.authorization_error_count_reset!
    render_success @inbox.reload.as_json
  rescue FacebookPagesLookupService::LookupError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end

  # POST /api/inboxes/:id/reauthorize_instagram -- body: `code`,
  # `redirect_uri` (same shape as Api::InstagramAuthController#create,
  # since it's the exact same OAuth redirect flow, just re-run from the
  # settings page's "Reconnect" button instead of the "add a new inbox"
  # wizard -- see instagram-step.tsx's reauthorize-mode branch). Re-runs
  # InstagramLoginService, but only applies the result if it's for the
  # SAME Instagram account this inbox is already connected to --
  # guards against silently switching the inbox to a different
  # professional account if the agent authorizes with the wrong one.
  def reauthorize_instagram
    channel = @inbox.channel
    unless channel.is_a?(Channel::Instagram)
      return render json: { success: false, error: { message: "This inbox is not an Instagram channel" } }, status: :unprocessable_entity
    end

    result = InstagramLoginService.new(
      code: params.require(:code),
      redirect_uri: params.require(:redirect_uri),
      company_uuid: Current.company_uuid,
    ).perform
    unless result[:instagram_id].to_s == channel.instagram_id.to_s
      return render json: { success: false, error: { message: "That Instagram login was for a different account -- log in with the account already connected to this inbox instead." } }, status: :unprocessable_entity
    end

    channel.update!(access_token: result[:access_token], username: result[:username], name: result[:name],
                     profile_picture_url: result[:profile_picture_url])
    channel.authorization_error_count_reset!
    render_success @inbox.reload.as_json
  rescue InstagramLoginService::LoginError => e
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end

  # POST /api/inboxes/:id/submit_rcs_sender — RCS Sender registration
  # wizard build (rcs-sender-registration-wizard-build.md), Step 3.
  # Mirrors Floatchat-web-app's own RcsInfobipChannelsController#submit:
  # requires Step 2 (setup_step >= 2) already saved, then stamps
  # setup_step=3 and submitted_at.
  #
  # RESUBMIT-AFTER-REJECTION (follow-up, rcs-infobip-channel-analysis.md):
  # this action doubles as the resubmit path once a sender has been
  # rejected -- the frontend's Step 1/2 fields (rcs-inbox-settings.tsx's
  # `step1Locked`) unlock again when `status == "rejected"`, and this
  # action always resets `status` back to "pending" and clears
  # `rejection_reason`, whether this is the very first submission (where
  # both are already at their defaults, a no-op) or a resubmission (where
  # it puts the sender back in the review queue -- rcs-sender-review's
  # own `pending` filter is exactly `setup_step >= 3 && status ==
  # "pending"`).
  #
  # A resubmission also clears `infobip_agent_id`/`infobip_sender_status`
  # -- without this, InfobipRcsSenderRegistrationService#call's own
  # idempotency guard (`if @channel.infobip_agent_id.present?`) would see
  # the *previous* rejected attempt's agent id (set whenever Infobip's
  # create call itself succeeded but the sender was later disapproved)
  # and skip straight to re-checking Infobip's stale status instead of
  # actually re-submitting the edited data on the next Approve click --
  # silently making "edit and resubmit" a no-op for that rejection path.
  # Only cleared on an actual resubmit-after-rejection, not on every call,
  # so a plain first-time submit still leaves these alone (they're
  # already nil at that point anyway).
  def submit_rcs_sender
    channel = @inbox.channel
    unless channel.is_a?(Channel::RcsInfobip)
      return render json: { success: false, error: { message: "This inbox is not an RCS (Infobip) channel" } }, status: :unprocessable_entity
    end
    if channel.setup_step.to_i < 2
      return render json: { success: false, error: { message: "Complete Step 2 (public profile) before submitting" } }, status: :unprocessable_entity
    end

    was_rejected = channel.status == "rejected"
    update_attrs = { setup_step: 3, submitted_at: Time.current, status: "pending", rejection_reason: nil }
    update_attrs.merge!(infobip_agent_id: nil, infobip_sender_status: nil) if was_rejected

    channel.update!(update_attrs)
    render_success @inbox.reload.as_json
  rescue ActiveRecord::RecordInvalid => e
    render json: { success: false, error: { message: e.message } }, status: :unprocessable_entity
  end

  # approve_rcs_sender/reject_rcs_sender (lightweight company-admin
  # approval) used to live here. Removed (rcs-sender-super-admin-only.md)
  # -- approving/rejecting a submitted RCS sender, including the real
  # Infobip registration call (InfobipRcsSenderRegistrationService), is
  # now exclusively a platform Super Admin action: see
  # Api::Internal::RcsSendersController (cross-company, under
  # config/routes.rb's :internal namespace) and admin-portal's "RCS
  # Senders" page. #submit_rcs_sender above is unaffected -- companies
  # still submit their own sender for review the same way as before.

  # Direct upload for the RCS Sender wizard's Step 2 Logo/Banner fields
  # (moved here from default-api's generic media pipeline -- see
  # Channel::RcsInfobip's own header comment on #logo_image_url for why).
  # Authenticated like every other action here -- only the *read* side
  # (Api::PublicRcsSenderImagesController) is public, since only an
  # already-signed-in agent/admin should be able to change what a
  # sender's brand assets are. Same explicit-attach-then-validate-then-
  # purge-on-rejection pattern as #upload_avatar above (see that
  # action's own comment): `attach` on a has_one_attached association
  # persists the blob immediately, independent of the channel's own
  # save, so Channel::RcsInfobip#acceptable_logo_image/
  # #acceptable_banner_image are enforced explicitly here rather than
  # for free the way a normal `update!` would give it.
  #
  # On success, also writes the resulting public URL into the channel's
  # plain logo_url/banner_url column -- the same field a manually-pasted
  # URL already writes to (rcs-inbox-settings.tsx's Step 2 keeps that
  # manual field working side by side with this), so nothing downstream
  # needs to know or care whether a given logo_url/banner_url came from
  # an upload or a paste.
  def upload_logo_image
    channel = @inbox.channel
    return render_rcs_sender_type_error unless channel.is_a?(Channel::RcsInfobip)

    channel.logo_image.attach(params.require(:logo_image))
    if channel.valid?
      channel.update!(logo_url: channel.logo_image_url)
      render_success @inbox.reload.as_json
    else
      channel.logo_image.purge
      render json: { success: false, error: { message: channel.errors.full_messages.join(", ") } }, status: :unprocessable_entity
    end
  end

  def destroy_logo_image
    channel = @inbox.channel
    return render_rcs_sender_type_error unless channel.is_a?(Channel::RcsInfobip)

    # Only clears logo_url when it was pointing at our own upload -- a
    # manually-pasted external URL (never attached through this action)
    # is left alone, so removing an uploaded image never silently wipes
    # out a value the agent typed in by hand instead.
    was_our_own_upload = channel.logo_url.present? && channel.logo_url == channel.logo_image_url
    channel.logo_image.purge
    channel.update!(logo_url: nil) if was_our_own_upload
    render_success @inbox.reload.as_json
  end

  def upload_banner_image
    channel = @inbox.channel
    return render_rcs_sender_type_error unless channel.is_a?(Channel::RcsInfobip)

    channel.banner_image.attach(params.require(:banner_image))
    if channel.valid?
      channel.update!(banner_url: channel.banner_image_url)
      render_success @inbox.reload.as_json
    else
      channel.banner_image.purge
      render json: { success: false, error: { message: channel.errors.full_messages.join(", ") } }, status: :unprocessable_entity
    end
  end

  def destroy_banner_image
    channel = @inbox.channel
    return render_rcs_sender_type_error unless channel.is_a?(Channel::RcsInfobip)

    was_our_own_upload = channel.banner_url.present? && channel.banner_url == channel.banner_image_url
    channel.banner_image.purge
    channel.update!(banner_url: nil) if was_our_own_upload
    render_success @inbox.reload.as_json
  end

  private

  def render_rcs_sender_type_error
    render json: { success: false, error: { message: "This inbox is not an RCS (Infobip) channel" } }, status: :unprocessable_entity
  end

  # Telegram's create-step form has no Inbox Name field (telegram-step.tsx
  # deliberately doesn't ask for one -- see its header comment), so when
  # the client didn't send one this fills in the bot's own @username
  # (from TelegramChannelSetupService's `getMe` call, just stored on
  # `channel`) rather than leaving `name` blank and failing Inbox's own
  # `validates :name, presence: true`. Every other channel type still
  # requires the client to supply a name, same as before this method
  # existed.
  def default_inbox_name(channel)
    return nil unless channel.is_a?(Channel::Telegram)

    channel.bot_name.present? ? "Telegram (@#{channel.bot_name})" : "Telegram"
  end

  def set_inbox
    @inbox = Inbox.where(company_scope).find(params[:id])
  end

  def update_inbox_working_hours
    @inbox.update_working_hours(working_hours_params)
  end

  # Website channel-settings screen (inbox-settings page's Settings /
  # Pre Chat Form / Configuration tabs) -- every other tab (working
  # hours, CSAT, greeting, collaborators) already lives on Inbox's own
  # columns/associations and goes through the plain `inbox_params`/
  # `update_inbox_working_hours`/members-controller paths above, so this
  # is only for the handful of fields that live on the polymorphic
  # `channel` record instead. Explicit per-channel-type allowlist, same
  # reasoning as #create_channel! and Inbox#channel_summary: never a
  # blanket `.permit!` onto the channel, so a future channel type with
  # an encrypted secret column can't be mass-assigned through here by
  # accident just because its model happens to expose an `xxx=` setter.
  def update_channel_attributes!
    channel = @inbox.channel
    attrs = params.dig(:inbox, :channel_attributes).permit!.to_h.symbolize_keys

    case channel
    when Channel::WebWidget
      channel.update!(attrs.slice(
        :website_url, :widget_color, :welcome_title, :welcome_tagline, :reply_time,
        :continuity_via_email, :allowed_domains, :hmac_mandatory,
        :pre_chat_form_enabled, :pre_chat_form_options, :feature_flags,
        # Widget-appearance columns (website-widget-consolidation Phase 1) --
        # see Inbox#channel_summary's own comment on why these are safe to
        # expose/edit the same way widget_color already was.
        :widget_position, :widget_type, :launcher_title,
      ))
    # RCS inbox-creation flow build (rcs-inbox-settings-and-create-flow-build.md)
    # — the new inbox settings page's Settings tab is where
    # sender_id/infobip_base_url/infobip_api_key actually get filled in
    # now, deferred out of inbox creation itself (see
    # Channel::RcsInfobip's relaxed validations). Extended in
    # rcs-sender-registration-wizard-build.md with the full 3-step
    # sender-registration wizard's own fields, plus `setup_step`
    # bump-only tracking (mirrors Floatchat-web-app's own
    # RcsInfobipChannelsController#update: `[new_step, channel.setup_step].max`
    # so a client can never move the wizard backward by re-POSTing an
    # earlier step's payload -- the only way `setup_step` reaches 3 is
    # the dedicated #submit_rcs_sender action below, same as the
    # reference reserves that transition for its own #submit action).
    when Channel::RcsInfobip
      # infobip_base_url/infobip_api_key restored to this list -- back to
      # the same hybrid Floatchat-web-app itself uses (per-channel
      # override, falling back to a platform-wide INFOBIP_API_KEY env var
      # for the key only -- see Channel::RcsInfobip#resolved_base_url/
      # #resolved_api_key's own comment for the brief platform-wide-only
      # detour this reverses, and rcs-sender-registration-approval-build.md's
      # "same as Floatchat-web-app" follow-up for the full writeup).
      # Sending "" for either clears the override (falls back), same as
      # simply leaving it unset -- `.presence` in the resolved_* methods
      # treats blank the same as nil. Not sending the key at all (the
      # frontend's "leave blank to keep the existing key" convention for
      # this write-only field) leaves whatever's already encrypted here
      # untouched, since it's then absent from `attrs` entirely.
      rcs_attrs = attrs.slice(
        :sender_name, :description, :base_url, :api_key,
        :brand_name, :hosting_region, :billing_category, :use_case,
        :display_name, :brand_color, :logo_url, :banner_url,
        :phone_number, :phone_label, :email_address, :email_label,
        :website_url, :website_label, :privacy_policy_url, :terms_of_service_url,
      )
      if attrs[:setup_step].present?
        rcs_attrs[:setup_step] = [attrs[:setup_step].to_i, channel.setup_step].max
      end
      channel.update!(rcs_attrs)
    when Channel::Email
      # Deliberately excludes :provider, :oauth_access_token,
      # :oauth_refresh_token, :oauth_token_expires_at -- provider is
      # decided once at creation time (#create_channel! above) and never
      # flips between manual/OAuth from the settings page, and the OAuth
      # tokens are only ever written by GoogleEmailLoginService /
      # MicrosoftEmailLoginService / EmailOauthTokenRefreshService.
      # :email itself is also excluded -- email-inbox-settings.tsx shows
      # it read-only since it's this channel's uniqueness-validated
      # identity column, not something to silently repoint post-creation.
      # imap_password/smtp_password ARE permitted here (encrypted at rest,
      # never read back via #channel_summary) so the settings page can
      # rotate a stored password -- the frontend only sends them when the
      # user actually typed a new one.
      channel.update!(attrs.slice(
        :forward_to_email, :imap_enabled, :imap_address, :imap_port, :imap_login, :imap_password,
        :imap_enable_ssl, :smtp_enabled, :smtp_address, :smtp_port, :smtp_login, :smtp_password,
        :smtp_domain, :smtp_authentication, :smtp_enable_ssl_tls, :smtp_enable_starttls_auto,
        :smtp_openssl_verify_mode,
      ))
    # Business-hours/CSAT-parity settings-page build. Rotating the bot
    # token re-runs the exact same verify-and-register-webhook flow
    # #create_channel! uses (TelegramChannelSetupService) -- a typo'd new
    # token fails loudly here (422, caught by #update's own rescue) rather
    # than silently saving a channel that stops receiving messages.
    # bot_name is re-derived from the fresh getMe result, not taken from
    # the client. Blank/omitted bot_token is a no-op, same "only touch a
    # secret when the client actually sent a new value" rule as Email's
    # imap_password/smtp_password above.
    when Channel::Telegram
      if attrs[:bot_token].present? && attrs[:bot_token] != channel.bot_token
        bot_username = TelegramChannelSetupService.new(bot_token: attrs[:bot_token]).perform
        channel.update!(bot_token: attrs[:bot_token], bot_name: bot_username, reauthorization_required: false)
      end
    # phone_number/phone_number_id excluded -- Meta Cloud API identity
    # columns, same "don't silently repoint a uniqueness-validated
    # identity column post-creation" reasoning as Email's :email above.
    # access_token/d360_api_key only update when the client actually sent
    # a new value (write-only fields -- #channel_summary never reads them
    # back), matching Email's password fields. A credential rotation also
    # clears reauthorization_required, same as Facebook/Instagram's own
    # reauthorize endpoints do on a successful reconnect.
    when Channel::Whatsapp
      whatsapp_attrs = attrs.slice(:business_account_id, :provider)
      whatsapp_attrs[:access_token] = attrs[:access_token] if attrs[:access_token].present?
      whatsapp_attrs[:d360_api_key] = attrs[:d360_api_key] if attrs[:d360_api_key].present?
      whatsapp_attrs[:reauthorization_required] = false if attrs[:access_token].present? || attrs[:d360_api_key].present?
      channel.update!(whatsapp_attrs) if whatsapp_attrs.present?
    when Channel::WhatsappInfobip
      infobip_wa_attrs = attrs.slice(:infobip_base_url)
      infobip_wa_attrs[:infobip_api_key] = attrs[:infobip_api_key] if attrs[:infobip_api_key].present?
      channel.update!(infobip_wa_attrs) if infobip_wa_attrs.present?
    # provider_config is one jsonb blob covering both public (account_id/
    # application_id) and secret (api_key/api_secret) Bandwidth fields --
    # merged key-by-key rather than replaced wholesale so omitting
    # api_key/api_secret (the frontend's "leave blank to keep the
    # existing secret" convention) never blanks out what's already
    # stored, same intent as every other channel type's write-only
    # secret handling above.
    when Channel::Sms
      provider_config = (channel.provider_config || {}).dup
      provider_config["account_id"] = attrs[:provider_account_id] if attrs.key?(:provider_account_id)
      provider_config["application_id"] = attrs[:application_id] if attrs.key?(:application_id)
      provider_config["api_key"] = attrs[:api_key] if attrs[:api_key].present?
      provider_config["api_secret"] = attrs[:api_secret] if attrs[:api_secret].present?
      channel.update!(provider: attrs[:provider].presence || channel.provider, provider_config: provider_config)
    # messaging_service_sid/phone_number excluded -- their XOR validation
    # (Channel::TwilioSms#exactly_one_of_messaging_service_sid_or_phone_number)
    # makes a partial update from a settings form too easy to get wrong;
    # switching between the two stays a recreate-the-inbox operation, same
    # as WhatsApp's phone_number above.
    when Channel::TwilioSms
      twilio_attrs = attrs.slice(:account_sid, :api_key_sid)
      twilio_attrs[:auth_token] = attrs[:auth_token] if attrs[:auth_token].present?
      twilio_attrs[:api_key_secret] = attrs[:api_key_secret] if attrs[:api_key_secret].present?
      channel.update!(twilio_attrs) if twilio_attrs.present?
    end
  end

  def working_hours_params
    params.require(:inbox).permit(working_hours: Inbox::OFFISABLE_ATTRS)[:working_hours]
  end

  def inbox_params
    params.require(:inbox).permit(
      :name, :channel_type, :business_name, :email_address, :greeting_enabled, :greeting_message,
      :working_hours_enabled, :out_of_office_message, :csat_survey_enabled, :enable_auto_assignment,
      :allow_messages_after_resolved, :lock_to_single_conversation, :timezone, :sender_name_type,
      :enable_email_collect, :auto_resolve_after, :auto_resolve_message, :auto_resolve_label_id,
      :sla_policy_id,
      # Website-widget-consolidation Phase B -- lets an inbox be attached
      # to (or detached from, by passing nil/blank) a Captain assistant.
      # See Inbox#captain_assistant_id?'s comment for why this is a
      # plain permitted bigint rather than a nested/associated param.
      :captain_assistant_id,
      csat_config: {}, auto_assignment_config: {}
    )
  end

  DEFAULT_INFOBIP_BASE_URL = "https://api.infobip.com".freeze

  def infobip_wa_base_url
    url = ENV["INFOBIP_BASE_URL"].to_s.strip
    return DEFAULT_INFOBIP_BASE_URL if url.blank?

    url = "https://#{url}" unless url.match?(%r{\Ahttps?://}i)
    url.chomp("/")
  end

  # The Infobip WhatsApp key lives in INFOBIP_WA_API_KEY in the web-app but only
  # INFOBIP_API_KEY is set in this app's .env -- accept either.
  def infobip_wa_api_key
    ENV["INFOBIP_WA_API_KEY"].presence || ENV["INFOBIP_API_KEY"].presence
  end

  def create_channel!
    channel_type = params.dig(:inbox, :channel_type)
    channel_params = (params.dig(:inbox, :channel_attributes) || {}).permit!.to_h.symbolize_keys.merge(company_uuid: Current.company_uuid)

    case channel_type
    when "Channel::WebWidget" then Channel::WebWidget.create!(channel_params)
    when "Channel::Email" then Channel::Email.create!(channel_params)
    when "Channel::Api" then Channel::Api.create!(channel_params)
    when "Channel::Whatsapp"
      ChannelCredentialsService.verify_whatsapp_cloud!(channel_params)
      Channel::Whatsapp.create!(channel_params)
    when "Channel::FacebookPage" then Channel::FacebookPage.create!(channel_params)
    when "Channel::Instagram" then Channel::Instagram.create!(channel_params)
    when "Channel::Telegram"
      # TelegramChannelSetupService#perform both verifies channel_params[:bot_token]
      # against Telegram's own `getMe` (raising SetupError -> 422 on an
      # invalid/revoked token, rescued in #create above) and registers
      # this app's webhook with Telegram (`setWebhook`) -- see that
      # service's header comment. Its return value becomes bot_name,
      # unless the caller already supplied one by hand.
      bot_username = TelegramChannelSetupService.new(bot_token: channel_params[:bot_token]).perform
      Channel::Telegram.create!(channel_params.merge(bot_name: channel_params[:bot_name].presence || bot_username))
    when "Channel::Sms" then Channel::Sms.create!(channel_params)
    when "Channel::TwilioSms"
      ChannelCredentialsService.verify_twilio!(channel_params)
      Channel::TwilioSms.create!(channel_params)
    when "Channel::WhatsappInfobip"
      # Deliberately ignores any infobip_base_url/infobip_api_key the
      # client might have sent — this provider is server-env-configured
      # only (see #whatsapp_infobip_status above), one shared Infobip
      # account per deployment rather than per-inbox manual key entry
      # (unlike Channel::RcsInfobip below, which still takes those by
      # hand — a deliberate difference, not an oversight: RCS senders are
      # commonly a distinct Infobip account/product from WhatsApp).
      Channel::WhatsappInfobip.create!(
        channel_params.except(:infobip_base_url, :infobip_api_key).merge(
          infobip_base_url: infobip_wa_base_url,
          infobip_api_key: infobip_wa_api_key,
        ),
      )
    # brand_name defaults to the inbox name the client just chose --
    # more meaningful than Channel::RcsInfobip's own generic "Untitled
    # brand N" fallback (still there as a safety net for any other
    # creation path, e.g. Api::Internal::ProvisioningController) --
    # since this app's name-only creation flow never collects a
    # separate brand name up front (see that model's own header
    # comment); Step 1 of the RCS Sender wizard overwrites it with the
    # real value regardless.
    when "Channel::RcsInfobip"
      Channel::RcsInfobip.create!(channel_params.reverse_merge(brand_name: params.dig(:inbox, :name)))
    else
      raise ActionController::ParameterMissing, "channel_type must be one of Channel::WebWidget, Channel::Email, Channel::Api, Channel::Whatsapp, Channel::FacebookPage, Channel::Instagram, Channel::Telegram, Channel::Sms, Channel::TwilioSms, Channel::WhatsappInfobip, Channel::RcsInfobip (plan §8)"
    end
  end
end
