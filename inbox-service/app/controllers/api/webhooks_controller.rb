require "cgi"

# Inbound message intake for the three Phase 1 channels plus the
# remaining Phase 2/3 channels (plan §4/§8/§9). Facebook Page (Messenger)
# and Instagram DMs now each have their own dedicated controller
# (Api::FacebookWebhookController / Api::InstagramWebhookController --
# see their header comments) -- so what's left here is WhatsApp,
# Telegram, and Phase 3's Sms/TwilioSms/WhatsappInfobip/RcsInfobip, plus
# the web-widget/email/generic-API channels. Deliberately NOT under
# ApplicationController's default-api bearer-token auth — these are
# called by the public web widget, an inbound-email provider, a
# third-party API client, or a provider webhook (Meta/Telegram), not by
# an authenticated UCASS user. Each action authenticates itself against
# the channel's own token or (WhatsApp/Instagram) the shared Meta App
# verify token.
#
# Backgrounding webhook processing (Sidekiq wiring) — every provider
# action below except the web-widget/email/generic-API ones (out of
# scope for backgrounding — no external provider retry/timeout pressure
# on those) now just enqueues a Webhooks::*EventsJob per event/message
# instead of processing inline; the actual channel/inbox resolution and
# message creation live in those jobs (app/jobs/webhooks/*) and the
# per-channel concerns they include, not here. Two things stay
# synchronous on purpose: #twilio_receive/#twilio_status's channel
# resolution + X-Twilio-Signature verification (TwilioWebhookProcessing
# is still included here for #twilio_channel_from_params — an unverified
# payload can't be allowed onto the queue as though it were trusted),
# and the web-widget/email/generic-API actions (InboundWebhookHelpers
# stays included for those, unchanged).
class Api::WebhooksController < ActionController::API
  include MetaWebhookVerification
  include InboundWebhookHelpers
  include TwilioWebhookProcessing

  rescue_from ActiveRecord::RecordNotFound, with: -> { render json: { success: false, error: { message: "not found" } }, status: :not_found }
  rescue_from ActiveRecord::RecordInvalid, with: ->(e) { render json: { success: false, error: { message: e.record.errors.full_messages.join(", ") } }, status: :unprocessable_entity }

  # Website-widget-consolidation Phase 1 -- see #web_widget_identity_token's
  # header comment for the full picture. Same "purpose string" pattern as
  # Api::PublicAttachmentsController::TOKEN_PURPOSE (ActiveSupport::
  # MessageVerifier scopes a token to whatever purpose string signed it,
  # so a token minted for one thing can't be replayed as another).
  WIDGET_IDENTITY_TOKEN_PURPOSE = "web_widget_identity"

  # #domain_allowed?'s local-development bypass -- ported from
  # captain-api's widget_public.py _LOCAL_HOSTS.
  LOCAL_HOSTS = %w[localhost 127.0.0.1 0.0.0.0 ::1].freeze

  # GET /api/webhooks/web-widget/:website_token
  #
  # Website-widget-consolidation Phase 1 -- public, unauthenticated widget
  # config, modeled on captain-api's GET /public/inboxes/{id}
  # (widget_public.py's #public_get_inbox/#_public_config) but built from
  # this app's own Inbox/Channel::WebWidget columns and generic message
  # hooks (WorkingHour/Message#send_greeting_message! etc.) instead of
  # copying captain's JSON-blob config shape. Deliberately excludes
  # anything a visitor shouldn't see: hmac_token (the identity-validation
  # signing secret -- see #web_widget_identity_token below), allowed_domains
  # (the raw allowlist -- enforced server-side instead of exposed, see
  # #domain_allowed? below), collaborators/inbox_members, and every
  # internal bigint id (only the already-public website_token is
  # returned, never inbox.id/channel.id).
  #
  # Greeting/out-of-office/email-collect/CSAT-prompt TEXT is deliberately
  # NOT duplicated into this config the way captain's
  # channel_greeting_message/business_hours_unavailable_message are --
  # those already arrive as real, generic `Message` rows the moment a
  # visitor's first message triggers Message#send_greeting_message!/
  # #send_out_of_office_message!/#send_email_collect_message! (see that
  # model's header comment), so duplicating the text here would just be a
  # second, driftable copy of it -- the widget UI renders whatever
  # `template`/`input_csat` messages arrive, same as any other message.
  # `business_hours_open` is kept as a computed boolean though -- that's
  # genuinely pre-send UI state (an "away" cue before the visitor has
  # typed anything), not message content.
  def web_widget_config
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")

    unless domain_allowed?(channel, request, explicit_host: params[:host])
      return render json: { success: false, error: { message: "this domain is not allowed to embed this widget" } }, status: :forbidden
    end

    render json: { success: true, data: {
      website_token: channel.website_token,
      name: inbox.name,
      widget_color: channel.widget_color,
      widget_position: channel.widget_position,
      widget_type: channel.widget_type,
      launcher_title: channel.launcher_title,
      welcome_title: channel.welcome_title,
      welcome_tagline: channel.welcome_tagline,
      reply_time: channel.reply_time,
      continuity_via_email: channel.continuity_via_email,
      feature_flags: channel.feature_flags,
      pre_chat_form_enabled: channel.pre_chat_form_enabled,
      pre_chat_form_options: channel.pre_chat_form_options,
      csat_enabled: inbox.csat_survey_enabled,
      csat_config: inbox.csat_config,
      business_hours_enabled: inbox.working_hours_enabled,
      business_hours_open: inbox.working_now?,
      # Phase 1 follow-up -- was missing entirely, so the widget had no
      # way to show the actual configured away message and fell back to
      # a hardcoded client-side string. `Inbox#out_of_office_message`
      # already exists and is exactly Chatwoot/captain's
      # `business_hours_unavailable_message` equivalent (see
      # Message#send_out_of_office_message!, which sends this SAME
      # value as a real message already) -- just wasn't exposed here.
      out_of_office_message: inbox.out_of_office_message,
      identity_validation_required: channel.hmac_mandatory,
      # Feature-flag reuse, not a new column -- Channel::WebWidget's
      # existing generic `feature_flags` jsonb already carries this key
      # from captain's own DEFAULT_CONFIG shape (feature_flags.allow_end_
      # conversation); default true when unset so existing inboxes (which
      # never had a reason to set this key before end-conversation
      # existed) keep the same behavior a fresh inbox gets.
      allow_end_conversation: channel.feature_flags.nil? || channel.feature_flags["allow_end_conversation"] != false,
      # Widget avatar -- Inbox#avatar_url (Phase 7, task #7) builds a URL
      # against Api::InboxesController#avatar, which sits behind this
      # app's normal authenticated-agent auth (see that controller's own
      # before_action) -- fine for the dashboard, unusable for an
      # anonymous widget visitor's <img> tag. Rather than exposing that
      # authenticated route, this just tells the widget WHETHER an
      # avatar exists; the widget already knows its own API base (see
      # inbox-widget.html's apiUrl()) and builds the actual src from the
      # new public #web_widget_avatar action below, so there's no host-
      # guessing here about the inbox-api origin vs. the frontend's.
      has_avatar: inbox.avatar.attached?,
    } }
  end

  # GET /api/webhooks/web-widget/:website_token/avatar
  #
  # Public counterpart to Api::InboxesController#avatar (see that
  # action's own comment) -- same explicit send_data pattern, just
  # reachable by an anonymous widget visitor via the website_token trust
  # boundary every other action on this controller already uses, instead
  # of the dashboard's authenticated-agent one. Just a branding image,
  # not sensitive, so no signed-token indirection like attachments get.
  def web_widget_avatar
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")

    return render(json: { success: false, error: { message: "no avatar attached" } }, status: :not_found) unless inbox.avatar.attached?

    send_data inbox.avatar.download, filename: inbox.avatar.filename.to_s, type: inbox.avatar.content_type, disposition: "inline"
  end

  # POST /api/webhooks/web-widget/:website_token/contacts — Chatwoot-
  # parity contact bootstrap (gap-audit follow-up: this repo had NO
  # anonymous-contact creation at all before this — the message-send
  # action below simply demanded the caller already had a
  # `contact_uuid`, with nothing that ever generated one). Meant to be
  # called once per browser session, before the first message is sent.
  #
  # Chatwoot's real widget flow: an anonymous visitor gets a Contact
  # with a randomly generated `pubsub_token` and no email/phone;
  # `email`/`phone`/`name` only get attached once the widget's pre-chat
  # "collect" form gathers them. Reproduced here as closely as contact-
  # api's real schema allows:
  #   - `phone` given → resolved through ContactApiService exactly like
  #     every other phone-keyed channel, a REAL contact-api contact.
  #   - no `phone` (the common case — Chatwoot's own pre-chat form
  #     collects email, not phone, and most widget visitors fill in
  #     neither) → a random local id (`SecureRandom.uuid`), same as
  #     Chatwoot's anonymous pubsub_token. This is NOT a contact-api
  #     record — contact-api's create endpoints hard-require a phone
  #     number (ContactApiService's header comment) and there's
  #     currently no path to create one from an email address alone.
  #     `email`/`name`, if given without a `phone`, aren't persisted by
  #     THIS call — there's no message/conversation yet to attach them
  #     to. The frontend is expected to pass them again on the actual
  #     #web_widget send-message call below, which does keep them (on
  #     the message's `additional_attributes`) even though they still
  #     don't get a real contact-api identity today.
  #
  # The widget SDK is expected to persist the returned `contact_uuid`
  # client-side (localStorage) and send it with every subsequent
  # message — that persistence is frontend work, out of scope here
  # (plan §1/§3 — this build is backend-only) the same way the rest of
  # the widget's wiring is.
  def web_widget_contacts
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")

    # Sanitize and validate phone before passing it on — the widget form
    # is plain text so a visitor can type anything. Strip all whitespace and
    # dashes; after that it must be an E.164-style string (optional leading
    # '+', then 7–15 digits). Anything else is treated as if no phone was
    # given (falls through to email-based contact creation) rather than
    # crashing contact-api with a 422 it can't recover from.
    raw_phone = params[:phone].to_s.strip
    phone = sanitize_widget_phone(raw_phone)

    if raw_phone.present? && phone.nil?
      return render json: { success: false, error: { message: "Phone number is invalid. Please enter a valid number (e.g. +1 555 000 0000)." } }, status: :unprocessable_entity
    end

    contact_uuid = resolve_web_widget_contact_uuid(inbox, email: params[:email], phone: phone, name: params[:name])

    render json: { success: true, data: { contact_uuid: contact_uuid } }, status: :created
  end

  # POST /api/webhooks/web-widget/:website_token
  def web_widget
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")

    # Website-widget-consolidation Phase 1 -- a verified widget_auth_token
    # (minted by #web_widget_identity_token) is authoritative over
    # anything the client claims about its own contact_uuid, exactly like
    # captain-api's own _decode_contact_token -> contact resolution in
    # #public_post_message: a visitor can't just pass someone else's
    # contact_uuid, only a token this server itself signed for THIS inbox.
    # nil (no token given, or it doesn't verify/doesn't match this inbox)
    # falls through to the existing behavior unchanged.
    identity_contact_uuid = verified_widget_identity_contact_uuid(inbox)

    # `contact_uuid` is now optional — a caller that skipped the
    # #web_widget_contacts bootstrap call above (a simpler, one-call
    # integration) gets one generated inline instead of a hard 400,
    # matching the same fallback logic that endpoint uses.
    # A caller-supplied contact_uuid is only trusted as-is when it is a
    # real contact-api id. captain-api caches whatever the first call
    # returned (convo.floatchat_contact_uuid); if contact-api was failing
    # then, that's a local-only visitor uuid and the conversation stays
    # "Unknown Contact" forever -- re-resolve instead (PRODUCTION FIX).
    supplied_contact_uuid = params[:contact_uuid].presence
    # Only when a session_key keeps the conversation stable (source_id
    # below) -- without one, the supplied id IS the source_id.
    early_session_key = params[:session_key].to_s.strip
    if supplied_contact_uuid && early_session_key.present? && !ContactApiService.contact_api_id?(supplied_contact_uuid)
      # Already healed on an earlier message of this session? Reuse that
      # instead of minting another anonymous contact every message.
      healed = ContactInbox.where(inbox_id: inbox.id, source_id: "web_widget_session:#{early_session_key}").pick(:contact_uuid)
      supplied_contact_uuid = ContactApiService.contact_api_id?(healed) ? healed : nil
    end
    contact_uuid = identity_contact_uuid ||
                   supplied_contact_uuid ||
                   resolve_web_widget_contact_uuid(inbox, email: params[:email], phone: sanitize_widget_phone(params[:phone].to_s.strip), name: params[:name])

    # identifier_type: :opaque here, always — by this point contact_uuid
    # is already fully resolved (either a caller-supplied id from an
    # earlier #web_widget_contacts bootstrap call, or freshly resolved
    # by #resolve_web_widget_contact_uuid just above), never a raw
    # phone number to resolve again. Bug fix: this used to pass
    # `identifier_type: :phone` whenever a phone param was present,
    # which fed the ALREADY-RESOLVED contact-api id back into
    # ContactApiService.find_or_create_by_phone! as if it were a raw
    # phone — harmless (that call's own 422 gets rescued and falls back
    # to the value unchanged) but a wasted, confusing extra contact-api
    # round trip on every phone-identified Web Widget message.
    # A website session represents one chat thread. Keep its source distinct
    # even when contact-api resolves different sessions to the same email/contact,
    # so simultaneous chats never collapse into a single Inbox conversation.
    session_key = params[:session_key].to_s.strip
    source_id = session_key.present? ? "web_widget_session:#{session_key}" : contact_uuid
    # Name shown in the conversation list: what the visitor told us (name,
    # else email), else the name contact-api gave the contact (a generated
    # one for anonymous visitors, same as Floatchat-web-app's Haikunator
    # names). Only fills a blank ContactInbox#display_name -- never
    # overwrites one.
    widget_display_name = params[:name].presence || params[:email].presence ||
                          ContactApiService.last_resolved_name(contact_uuid)
    conversation = find_or_create_conversation!(inbox, contact_uuid: contact_uuid, source_id: source_id,
                                                         identifier_type: :opaque,
                                                         display_name: widget_display_name)
    relink_web_widget_contact!(conversation, contact_uuid)
    # `collected_email`/`collected_name` — the pre-chat "collect" form's
    # fields, kept here since they don't get a real contact-api
    # identity without a phone (see this action's header comment).
    collected = { collected_email: params[:email], collected_name: params[:name] }.compact
    
    # Intercept email collection response so it updates the input_email message rather than creating a new chat bubble
    if params[:email].present? && normalize_web_widget_text(params[:content]) == params[:email]
      pending_email_msg = conversation.messages.template.where(content_type: "input_email").last
      if pending_email_msg && pending_email_msg.content_attributes["submitted_email"].blank?
        pending_email_msg.update!(
          content_attributes: pending_email_msg.content_attributes.merge("submitted_email" => params[:email])
        )
        EventPublisher.message_updated(pending_email_msg)

        # Upsert the contact with the collected email.
        # - This makes a temporary/anonymous contact permanent by attaching a real email address.
        # - The name is derived from the characters before '@' in the email (digits stripped).
        # - ContactApiService routes through default-api as middleware (see ContactApiService header).
        if conversation.contact_uuid.present?
          begin
            email_local_part = params[:email].to_s.split("@").first.to_s
            derived_name = email_local_part.gsub(/[0-9_.\-]/, " ").strip.split.map(&:capitalize).join(" ")
            derived_name = email_local_part.split(".").first.capitalize if derived_name.blank?
            derived_name = "User" if derived_name.blank?

            ContactApiService.send(:internal_post, "/api/internal/contact/upsert") do |req|
              req.body = ContactApiService.send(:auth_body_fields,
                company_uuid: inbox.company_uuid,
                db_name: InboundMessageBuilder.tenant_db_name(inbox)
              ).merge(
                contact_uuid: conversation.contact_uuid,
                name: { first: derived_name, last: "" },
                contact: {
                  email: params[:email]
                }
              )
            end

            # Update the ContactInbox display_name so the agent panel shows the real name immediately
            contact_inbox = ContactInbox.find_by(
              inbox_id: inbox.id,
              contact_uuid: conversation.contact_uuid
            )
            contact_inbox&.update_columns(display_name: derived_name)

            EventPublisher.publish_omni_channel_event(conversation, "conversation.updated") if defined?(EventPublisher)
          rescue StandardError => e
            Rails.logger.error("[web_widget] Failed to upsert contact after email collection: #{e.message}")
          end
        end

        return render json: { success: true, data: { conversation_id: conversation.id, message_id: pending_email_msg.id, contact_uuid: contact_uuid } }, status: :created
      end
    end

    message = create_incoming_message!(conversation, content: normalize_web_widget_text(params[:content]), sender_uuid: contact_uuid,
                                                       additional_attributes: collected,
                                                       uploads: Array(params[:attachments]))

    render json: { success: true, data: { conversation_id: conversation.id, message_id: message.id, contact_uuid: contact_uuid } }, status: :created
  end

  # POST /api/webhooks/web-widget/:website_token/identity-token
  #
  # Website-widget-consolidation Phase 1 -- Chatwoot's real "Identity
  # Validation" feature (the SDK's existing setUser() call), reusing
  # Channel::WebWidget's existing hmac_token/hmac_mandatory rather than
  # inventing a second auth mechanism (see that model's own comment on
  # hmac_token, and Inbox#channel_summary's on why it's already exposed
  # to the company via the authenticated settings API for exactly this
  # purpose).
  #
  # Captain's equivalent (widget_public.py's #public_identity_token /
  # Inbox.config's identity_validation_enabled + require_identity_
  # validation) has two independent flags -- "verify a hash if one is
  # given" and "require one at all". This table only has one
  # (hmac_mandatory), so the mapping here is: hmac_mandatory true ->
  # a valid identifier_hash is required (403 without one); hmac_mandatory
  # false -> a hash is verified IF given (a forged/wrong hash is still
  # rejected -- silently accepting a bad signature would defeat the
  # point of sending one at all) but a visitor with no hash at all is
  # let through as anonymous, same as today.
  #
  # The returned widget_auth_token is an ActiveSupport::MessageVerifier
  # token -- the same signed-token primitive Attachment#file_url /
  # Api::PublicAttachmentsController already use for public,
  # unauthenticated links (see that controller's header comment) --
  # reused here instead of adding a JWT gem this app doesn't otherwise
  # depend on. Carries {inbox_id:, contact_uuid:}; #web_widget above
  # verifies and trusts it over any client-supplied contact_uuid, the
  # same way captain-api's own _decode_contact_token feeds contact
  # resolution in #public_post_message.
  def web_widget_identity_token
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")

    identifier = params[:identifier].to_s
    if identifier.blank?
      return render json: { success: false, error: { message: "identifier is required" } }, status: :unprocessable_entity
    end

    identifier_hash = params[:identifier_hash].to_s
    hash_given = identifier_hash.present?
    if channel.hmac_mandatory? || hash_given
      unless hash_given && valid_identity_hash?(channel.hmac_token, identifier, identifier_hash)
        return render json: { success: false, error: { message: "invalid identity signature" } }, status: :forbidden
      end
    end

    contact_uuid = resolve_web_widget_identity_contact_uuid(
      inbox, identifier: identifier, email: params[:email], phone: params[:phone_number], name: params[:name]
    )

    token = Rails.application.message_verifier(WIDGET_IDENTITY_TOKEN_PURPOSE)
                 .generate({ inbox_id: inbox.id, contact_uuid: contact_uuid }, expires_in: 1.year)

    render json: { success: true, data: { widget_auth_token: token } }
  end

  # POST /api/webhooks/web-widget/:website_token/bot-reply
  #
  # Mirrors a Captain AI reply into inbox-api as a real outgoing Message
  # (sender_type "agent_bot"), so the standard Chat conversation shows
  # both directions of a Website-widget thread, not just the visitor's
  # side. Can't reuse Api::Conversations::MessagesController#create for
  # this -- it hardcodes a human "agent" sender_type/Current.user_uuid,
  # and there is no Current here at all (no browser session), the same
  # situation #web_widget/#web_widget_contacts above are already in.
  # Trusted the same way every other action on this controller is: the
  # website_token in the URL is the whole auth boundary, already public/
  # embedded in customer HTML like a Stripe publishable key -- no new
  # secret needed for this leg of the Captain<->inbox-api bridge (only
  # the one-time inbox-provisioning bootstrap,
  # Api::Internal::ProvisioningController, has no per-widget token yet
  # and needs one).
  def web_widget_bot_reply
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")
    conversation = Conversation.where(inbox_id: inbox.id).find(params[:conversation_id])

    # sender_type defaults to "agent_bot" (a Captain AI reply, the common
    # case this action was built for) but a human agent replying from
    # Captain's own OLDER dashboard (compat.py's /widget-conversations/:id/
    # reply, not the standard Chat screen) mirrors in here too -- as a real
    # "agent" sender_type, not "agent_bot" -- so the standard Chat screen
    # shows who actually replied regardless of which UI they used.
    sender_type = params[:sender_type].presence || "agent_bot"
    unless Message::SENDER_TYPES.include?(sender_type)
      return render json: { success: false, error: { message: "sender_type must be one of #{Message::SENDER_TYPES.join(', ')}" } }, status: :unprocessable_entity
    end

    message = conversation.messages.build(
      company_uuid: inbox.company_uuid,
      inbox_id: inbox.id,
      sender_type: sender_type,
      sender_uuid: params[:sender_uuid].presence,
      message_type: :outgoing,
      content: params[:content],
    )
    message.save!
    conversation.update_last_activity!
    EventPublisher.message_created(message)
    WebhookDeliveryService.deliver("message_created", message.as_json, company_uuid: message.company_uuid, inbox_id: message.inbox_id)

    render json: { success: true, data: { message_id: message.id } }, status: :created
  end

  # GET /api/webhooks/web-widget/:website_token/poll
  #
  # Lets captain-api's own visitor-polling loop (widget_public.py's
  # public_get_messages) pick up replies that landed on the inbox-api
  # side of a migrated conversation -- a human agent's reply from the
  # standard Chat screen (Api::Conversations::MessagesController#create),
  # or this controller's own #web_widget_bot_reply mirror of a Captain AI
  # reply, when that same request cycle didn't already return it to the
  # visitor synchronously. `human_taken_over` mirrors
  # captain_conversations.owner's "human" state in inbox-api's own terms:
  # an assignee present on the conversation -- once true, captain-api
  # stops auto-replying with AI on this thread, same as its own existing
  # owner="human" handoff.
  # Website-widget-consolidation Phase 1 follow-up -- the original filter
  # here (`message_type: :outgoing, sender_type: %w[agent agent_bot]`)
  # only ever matched a human agent's reply or a bridged Captain AI reply
  # (#web_widget_bot_reply). It silently excluded every automated
  # visitor-facing message Message's own after_create_commit hooks
  # generate -- #send_greeting_message!/#send_out_of_office_message!/
  # #send_email_collect_message! (message.rb) and CsatSurveyService's
  # input_csat prompt all create `message_type: :template` rows with NO
  # sender_type set at all (nil) -- so they matched neither half of the
  # old filter and were structurally invisible to the widget, even
  # though they were created correctly server-side and are already
  # visible to agents in the standard Chat screen. Verified by reading
  # the hook/service code directly: none of the four passes
  # `sender_type:` to `Message.create!`.
  #
  # Fix: widen message_type to also include :template, and widen
  # sender_type to also accept nil (covers all four template hooks) --
  # WITHOUT dropping the private-note exclusion (a `private: true`
  # outgoing message, i.e. an agent's internal note, must never reach a
  # visitor; template messages are never private, but this is an
  # explicit guard rather than an assumption). agent/agent_bot outgoing
  # behavior from before this change is fully preserved -- this only
  # ADDS the template case, nothing that matched before stops matching.
  VISITOR_VISIBLE_MESSAGE_TYPES = %w[outgoing template].freeze
  VISITOR_VISIBLE_SENDER_TYPES = %w[agent agent_bot system].freeze

  def web_widget_poll
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")
    conversation = Conversation.where(inbox_id: inbox.id).find(params[:conversation_id])

    scope = conversation.messages
                         .where(message_type: VISITOR_VISIBLE_MESSAGE_TYPES, private: false)
                         .where("sender_type IS NULL OR sender_type IN (?)", VISITOR_VISIBLE_SENDER_TYPES)
                         .order(:id)
    scope = scope.where("messages.id > ?", params[:after_id]) if params[:after_id].present?

    # Delivery Reports feature, Website Widget's own delivered/read signal
    # -- this channel has no external provider to send a DLR/read-receipt
    # webhook (there's nothing to webhook: it's this same app on both
    # ends, and Channel::WebWidget/Api define no #deliver_message! at
    # all), but it's the ONE channel where the "provider" IS a browser
    # tab polling this very endpoint, so a poll tick is the signal:
    #   - "delivered": the widget successfully fetching a message in a
    #     poll response means it reached the visitor's browser -- mark
    #     every such message (still just "sent") delivered right here,
    #     before serializing the response below.
    #   - "read": only when the widget also reports its tab is actually
    #     visible/focused (`visible=1`, sent by document.visibilityState
    #     + a focus/blur listener -- see inbox-widget.html's own
    #     comment), not merely that a poll landed (the tab could be
    #     polling in a backgrounded/minimized state). Reuses
    #     contact_last_seen_at (already a real column, previously
    #     unused) as the visitor-side mirror of agent_last_seen_at, then
    #     watermarks every outgoing message up to now the same way
    #     MessengerWebhookProcessing's own apply_status_from! does for
    #     Facebook/Instagram's read receipts.
    mark_widget_messages_delivered!(scope)
    mark_widget_messages_read!(conversation) if ActiveModel::Type::Boolean.new.cast(params[:visible])

    # content_type/message_type now exposed too (previously just
    # id/sender_type/content/created_at) -- the widget needs content_type
    # to tell a plain reply apart from an `input_csat`/`input_email`
    # prompt it should render differently, and message_type to tell a
    # real human/AI reply apart from an automated template message.
    # Neither was a secret before this (the standard Chat screen's own
    # message JSON already includes both), so this isn't a new exposure.
    # attachments -- reuses Attachment#file_url (the SAME signed,
    # time-limited public-download token Api::PublicAttachmentsController
    # already verifies for provider-hosted media, see that controller's
    # header comment) rather than inventing a second download mechanism.
    # Additive only: messages without attachments still serialize the
    # same as before (empty array).
    messages_json = scope.includes(:attachments).map do |m|
      m.as_json(only: %i[id sender_type message_type content content_type content_attributes created_at]).merge(
        "attachments" => m.attachments.map do |a|
          { id: a.id, file_type: a.file_type, filename: a.filename, file_size: a.file_size, file_url: a.file_url }
        end
      )
    end

    render json: {
      success: true,
      data: {
        messages: messages_json,
        human_taken_over: conversation.assignee_uuid.present?,
        status: conversation.status,
        # Read receipts (widget parity pass) -- Chatwoot's own read-receipt
        # UI has never been a per-message flag; it compares a message's
        # created_at against the OTHER party's *_last_seen_at timestamp
        # (Api::ConversationsController#update_last_seen already
        # maintains agent_last_seen_at for exactly this, driven by an
        # agent opening/viewing the conversation in the dashboard). The
        # widget has no such column of its own to add -- it just needs
        # this one already-existing timestamp to run the same comparison
        # client-side for the visitor's own outgoing bubbles.
        agent_last_seen_at: conversation.agent_last_seen_at,
        # Typing indicator, agent -> contact direction -- see
        # EventPublisher#agent_typing?'s own comment for why this is a
        # cache read here rather than a live socket push (the widget has
        # no socket connection to push to at all).
        agent_typing: EventPublisher.agent_typing?(conversation),
      },
    }
  end

  # POST /api/webhooks/web-widget/:website_token/end-conversation
  #
  # Website-widget-consolidation Phase 1 follow-up -- a public-safe
  # equivalent of the agent-side Api::ConversationsController#update_status
  # for the ONE thing a visitor should be able to do to their own
  # conversation's lifecycle: mark it resolved. Deliberately narrow --
  # unlike the agent action this does not accept an arbitrary `status`
  # (a visitor has no business re-opening, snoozing, or otherwise
  # manipulating conversation state), and it goes through the exact same
  # status= + EventPublisher.conversation_status_changed +
  # WebhookDeliveryService.deliver sequence #update_status uses, so
  # Conversation's own lifecycle/side effects (whatever else hooks into
  # a status change today or later) apply identically regardless of
  # whether an agent or a visitor triggered it -- no separate status
  # model invented. Respects the same feature_flags.allow_end_conversation
  # switch #web_widget_config exposes, so a company that disabled the
  # button server-side can't have it bypassed by a direct API call
  # either.
  # POST /api/webhooks/web-widget/:website_token/typing
  #
  # Typing indicator, contact -> agent direction -- see
  # EventPublisher#contact_typing's own comment. Same website_token +
  # conversation-ownership trust boundary as every other widget action on
  # this controller (#web_widget_end_conversation right below, #web_widget_poll
  # above) -- no auth beyond that, since this is called by the public
  # widget itself. Fire-and-forget, same shape as
  # Api::ConversationsController#toggle_typing_status (the agent-side
  # equivalent): no DB write here at all, nothing to roll back if the
  # publish itself no-ops.
  def web_widget_typing
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")
    conversation = Conversation.where(inbox_id: inbox.id).find(params[:conversation_id])

    EventPublisher.contact_typing(conversation, params[:typing_status] == "on")
    render json: { success: true }
  end

  # POST /api/webhooks/web-widget/:website_token/submissions
  #
  # A custom-action widget's own form submit / call_tool button (a
  # content_type: "widget" message, content_attributes {schema, layout,
  # custom_tool_id} -- see CustomHttpTool#_widget_content_attributes,
  # mcm-repos/captain-api/app/services/tools/custom_http_tool.py). Mirrors
  # captain-api's own OLD, now-orphaned POST /inboxes/{id}/submissions
  # (widget_public.py's #public_submit_template) but bridges to captain-api
  # the same way #web_widget_bot_reply's counterpart CaptainAiReplyJob
  # already does for AI replies -- inbox-api owns the conversation/message,
  # captain-api owns the business logic (submission record for the Activity
  # page, webhook delivery, call_tool invocation), same trust boundary
  # (PRIVATE_CALL_SECRET) and the same "captain-api hands back text, this
  # side turns it into a real Message" split #create_template_messages!
  # already established.
  #
  # Ownership/tamper check mirrors Floatchat-web-app's own
  # Api::V1::Widget::MessagesController#template_submission_message?/
  # #message_owned_by_contact? -- the message_id/custom_tool_id pair must
  # actually be the widget THIS conversation was shown, not a guessed id
  # paired with attacker-chosen values.
  #
  # Fire-and-forget from the widget's point of view (see
  # inbox-widget.html's submitTemplate) -- processed in a background job
  # since call_tool invocation makes a real blocking HTTP call plus an LLM
  # polish call; any resulting message arrives through the widget's own
  # existing poll loop like every other server-initiated message.
  def web_widget_submit_template
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")

    session_key = params[:session_key].to_s.strip
    if session_key.blank?
      return render json: { success: false, error: { message: "session_key is required" } }, status: :unprocessable_entity
    end

    source_id = "web_widget_session:#{session_key}"
    contact_inbox = ContactInbox.find_by(inbox: inbox, source_id: source_id)
    conversation = contact_inbox&.current_conversation
    return render json: { success: false, error: { message: "Conversation not found" } }, status: :not_found unless conversation

    origin_message = conversation.messages.find_by(id: params[:message_id])
    template_submission_message = origin_message.present? &&
                                   origin_message.content_type == "widget" &&
                                   origin_message.content_attributes["custom_tool_id"].to_s == params[:custom_tool_id].to_s
    return render json: { success: false, error: { message: "Message not found" } }, status: :not_found unless template_submission_message

    # params[:values] is a hash of visitor-typed field values whose keys come
    # from the widget's own schema (server-defined, but arbitrary strings).
    # to_unsafe_h is replaced here with an explicit permit + size cap:
    #   - .to_h (not to_unsafe_h) on a permitted parameter object strips any
    #     nested unpermitted structure Rails strong params would block.
    #   - The 50-key / 2 KB per-value caps prevent unbounded payloads from
    #     reaching captain-api; a real widget form never has more than a
    #     handful of fields.
    raw_values = params[:values].presence
    values = if raw_values.is_a?(ActionController::Parameters)
               permitted = raw_values.permit(raw_values.keys.first(50))
               permitted.to_h.transform_values { |v| v.to_s.slice(0, 2048) }
             else
               {}
             end

    CaptainTemplateSubmissionJob.perform_later(
      inbox.id,
      conversation.id,
      origin_message.id,
      params[:custom_tool_id].to_i,
      values,
      params[:invoked_tool_slug].presence
    )

    render json: { success: true, data: { status: "ok" } }
  end

  def web_widget_end_conversation
    channel = Channel::WebWidget.find_by!(website_token: params[:website_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::WebWidget")
    conversation = Conversation.where(inbox_id: inbox.id).find(params[:conversation_id])

    if channel.feature_flags.present? && channel.feature_flags["allow_end_conversation"] == false
      return render json: { success: false, error: { message: "ending the conversation is not enabled for this widget" } }, status: :forbidden
    end

    conversation.status = "resolved"
    conversation.save!
    EventPublisher.conversation_status_changed(conversation)
    WebhookDeliveryService.deliver(
      "conversation_status_changed",
      { id: conversation.id, uuid: conversation.uuid, status: conversation.status },
      company_uuid: conversation.company_uuid, inbox_id: conversation.inbox_id
    )

    render json: { success: true, data: { status: conversation.status } }
  end

  # POST /api/webhooks/email/:email
  #
  # Phase 7, task #5 — threading strategies. Conversation lookup used to
  # be a flat single strategy (always InboundMessageBuilder's contact-
  # based find_or_create_conversation!, keyed on the sender's address).
  # Now tries In-Reply-To, then References, before falling back to that
  # same contact-based lookup — see
  # InboundMessageBuilder#find_or_create_email_conversation! for the
  # full chain. `params[:message_id]` is now also stored on the new
  # message's `external_source_ids` (normalized the same way lookups
  # are), not just `additional_attributes` — that's what a later reply's
  # In-Reply-To/References headers correlate against.
  def email
    channel = Channel::Email.find_by!(email: params[:email])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::Email")

    from = params.require(:from)
    # Contact-handling gap-fix: Email used to be pure raw-passthrough
    # (`contact_uuid` = the sender's address, no contact-api record at
    # all — see ContactApiService's old header comment). Now routed
    # through find_or_create_email_conversation!'s identifier_type:
    # :email (InboundMessageBuilder#resolve_identifier_contact_uuid),
    # same as every other non-phone channel. `display_name` — the
    # sender's real name when the provider sent one, matching
    # Chatwoot's own MailboxHelper#identify_contact_name (`sender_name
    # || local-part of the address`) — the push-webhook payload here
    # only carries whatever the provider chose to send as `from_name`;
    # the IMAP-poll path (lib/tasks/fetch_imap_emails.rake) reads the
    # real MIME From header display name directly instead, since it has
    # the raw message.
    # Restore reading the real name, falling back to local-part of the address
    display_name = params[:from_name].presence || from.to_s.split("@").first
    conversation = InboundMessageBuilder.find_or_create_email_conversation!(
      inbox, contact_uuid: from, source_id: from,
      in_reply_to: params[:in_reply_to], references: Array(params[:references]),
      display_name: display_name
    )
    # Formatting fix (user report, 2026-09-16): same
    # EmailContentExtractor the IMAP poller uses (see its header comment
    # and lib/tasks/fetch_imap_emails.rake) -- this used to hand a raw
    # `params[:html]` string straight to `content:` whenever a provider
    # sent no plain-text alternative, so any inbound push-parsed HTML-only
    # email showed up as literal markup in the conversation view instead
    # of readable text.
    extracted = EmailContentExtractor.from_parts(text: params[:text], html: params[:html])
    message = create_incoming_message!(conversation, content: extracted[:text], sender_uuid: from,
                                                       additional_attributes: { subject: params[:subject], message_id: params[:message_id] },
                                                       content_attributes: extracted[:html].present? ? { email: { html_content: extracted[:html] } } : {},
                                                       external_source_ids: email_message_id_attrs(params[:message_id]),
                                                       uploads: Array(params[:attachments]))

    render json: { success: true, data: { conversation_id: conversation.id, message_id: message.id } }, status: :created
  end

  # POST /api/webhooks/api/:identifier — generic API channel, hmac-verified
  # when the channel has hmac_mandatory set (plan §4).
  def api
    channel = Channel::Api.find_by!(identifier: params[:identifier])
    verify_hmac!(channel) if channel.hmac_mandatory

    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::Api")
    source_id = params.require(:identifier_field) # caller's own contact identifier
    conversation = find_or_create_conversation!(inbox, contact_uuid: source_id, source_id: source_id)
    message = create_incoming_message!(conversation, content: params[:content], sender_uuid: source_id,
                                                       uploads: Array(params[:attachments]))

    render json: { success: true, data: { conversation_id: conversation.id, message_id: message.id } }, status: :created
  end

  # --- Phase 2 (plan §8/§9) — WhatsApp / Facebook / Instagram / Telegram ---
  # Placeholder-credentials scaffold: the parsing below matches each
  # provider's documented payload shape, but hasn't been exercised
  # against a live webhook yet (same "not yet verified" caveat as Phase 1
  # — see README).

  # GET /api/webhooks/whatsapp — Meta's App-level challenge/response
  # handshake, done once when the webhook URL is registered in the Meta
  # App dashboard (Tier 1 config, plan §6a) — not per-channel, since one
  # Meta App's webhook subscription serves every connected WhatsApp
  # number. (Facebook's and Instagram's own GET verify handshakes live on
  # Api::FacebookWebhookController#verify / Api::InstagramWebhookController#verify
  # now, same shared META_WEBHOOK_VERIFY_TOKEN via MetaWebhookVerification.)
  def whatsapp_verify
    verify_meta_webhook!
  end

  # POST /api/webhooks/whatsapp — Cloud API payload shape:
  # entry[].changes[].value.{metadata: {phone_number_id}, messages: [...]}.
  # Status callbacks (delivered/read) arrive as `statuses` instead of
  # `messages` and are acknowledged but not processed further here.
  #
  # Phase 7, task #3 — 360dialog dual-provider support (see
  # Channel::Whatsapp#provider_service) added a second OUTBOUND path
  # (Whatsapp360DialogService) but deliberately did NOT change this
  # inbound handler. 360dialog's hosted v2 "Cloud API"-compatible product
  # mirrors this same entry[].changes[].value.metadata.phone_number_id
  # envelope, so a channel on that product should parse here unchanged.
  # 360dialog's classic/on-premise API webhook shape does NOT match this
  # at all (a flat `{"messages": [...], "contacts": [...]}` body, no
  # `entry`/`changes` envelope, no `phone_number_id` field to resolve the
  # channel by) — that shape is NOT handled here. Deferred rather than
  # guess-built: which shape a real 360dialog account actually sends
  # depends on which 360dialog product tier it's provisioned on, and
  # nothing in this scaffold has been exercised against a real 360dialog
  # webhook yet (same placeholder-credentials caveat as everything else,
  # plan §8/§9). Add a provider-aware branch here (keyed off the
  # resolved channel's `provider` column) once that's known.
  #
  # Channel/inbox resolution stays here (one cheap DB lookup per
  # entry[].changes[], no external I/O) since it's needed either way to
  # know whether there's anything to enqueue; the actual message/status
  # processing is backgrounded — see Webhooks::WhatsappEventsJob's header
  # comment for why it takes `inbox_id` rather than `inbox` directly, and
  # `m.to_unsafe_h`/`s.to_unsafe_h` since each message/status arrives as
  # an ActionController::Parameters that Sidekiq's job-argument
  # serializer can't take directly.
  def whatsapp_receive
    Array(params[:entry]).each do |entry|
      Array(entry[:changes]).each do |change|
        value = change[:value] || {}
        channel = Channel::Whatsapp.find_by(phone_number_id: value.dig(:metadata, :phone_number_id))
        next unless channel

        inbox = Inbox.find_by(channel_id: channel.id, channel_type: "Channel::Whatsapp")
        next unless inbox

        contacts = Array(value[:contacts]).map(&:to_unsafe_h)
        Array(value[:messages]).each { |m| Webhooks::WhatsappEventsJob.perform_later(inbox.id, message: m.to_unsafe_h, contacts: contacts) }
        Array(value[:statuses]).each { |s| Webhooks::WhatsappEventsJob.perform_later(inbox.id, status: s.to_unsafe_h) }
      end
    end
    head :ok
  end

  # POST /api/webhooks/telegram/:bot_token — Telegram has no App-level
  # webhook; each bot's own token is the URL secret (matches Chatwoot's
  # own `setup_telegram_webhook` URL shape) — the `find_by!` below is
  # also this channel's auth check, so it stays synchronous here rather
  # than moving into the job.
  #
  # Message-layer depth (Phase 6), task #8 — Telegram's Bot API sends
  # `edited_message` instead of `message` (same payload shape) when a
  # user edits a previously-sent message; routed to
  # Webhooks::TelegramEventsJob's `edited_message:` path (update-in-place)
  # rather than the normal new-message path below.
  def telegram
    channel = Channel::Telegram.find_by!(bot_token: params[:bot_token])
    inbox = Inbox.find_by!(channel_id: channel.id, channel_type: "Channel::Telegram")

    if params[:edited_message].present?
      Webhooks::TelegramEventsJob.perform_later(inbox.id, edited_message: params[:edited_message].to_unsafe_h)
      return head :ok
    end

    message_payload = params[:message]
    return head :ok if message_payload.blank?

    # `update_id:` passed explicitly now (was read directly off
    # `params` inside #process_telegram_message! before that method
    # moved into TelegramWebhookProcessing/Webhooks::TelegramEventsJob —
    # see that concern's header comment for why).
    Webhooks::TelegramEventsJob.perform_later(inbox.id, message: message_payload.to_unsafe_h, update_id: params[:update_id])
    head :ok
  end

  # --- Phase 3 (heavy-infra-out-of-scope pass) --------------------------
  # Channel::Sms / Channel::TwilioSms / Channel::WhatsappInfobip /
  # Channel::RcsInfobip — core inbound-message + delivery-status plumbing
  # only (billing/10DLC/SMPP/rich-cards/keyword-auto-responder are
  # explicitly out of scope for this pass, see each channel model's
  # header comment).

  # POST /api/webhooks/sms — Bandwidth Messaging API v2 webhook. Bandwidth
  # posts a JSON array of events (inbound messages AND delivery/failure
  # events share this one URL); Rails parses an array-rooted JSON body
  # into `params[:_json]`. One job per event — BandwidthWebhookProcessing
  # resolves the channel/inbox itself from each event's own `to` address,
  # so nothing needs resolving here first.
  def sms
    Array(params[:_json]).each { |event| Webhooks::SmsEventsJob.perform_later(event.to_unsafe_h) }
    head :ok
  end

  # POST /api/webhooks/twilio — Twilio's own "A MESSAGE COMES IN" webhook
  # (configured per phone number / messaging service in the Twilio
  # console). No shared secret in the URL, so the channel is resolved
  # from the POSTed `To`/`MessagingServiceSid` first, then the request is
  # signature-verified against that channel's `auth_token` before being
  # trusted (TwilioSmsService.verify_signature?) — both stay synchronous,
  # see Webhooks::TwilioEventsJob's header comment for why.
  def twilio_receive
    channel = twilio_channel_from_params(params)
    return head :not_found unless channel
    return head :forbidden unless TwilioSmsService.verify_signature?(channel, request.original_url, request.request_parameters, request.headers["X-Twilio-Signature"])

    Webhooks::TwilioEventsJob.perform_later(channel: channel, params: params.to_unsafe_h)
    head :ok
  end

  # POST /api/webhooks/twilio/status — the per-message `StatusCallback`
  # URL TwilioSmsService#send_text! sets on every outgoing send. Looked
  # up and signature-verified via the outgoing Message's own channel
  # (found through `source_id`, the Twilio MessageSid stamped on send)
  # rather than From/To, since Twilio's status callback body doesn't
  # reliably echo the sending channel's own address back. Stays
  # synchronous for the same reason #twilio_receive's verification does.
  def twilio_status
    message_sid = (params[:MessageSid] || params[:SmsSid]).to_s
    message = Message.find_by(source_id: message_sid)

    # Cascade Broadcasting -- a cascade WhatsApp-via-Twilio stack attempt has
    # no Message row (Broadcasting::Cascade::Dispatcher sends directly), so
    # it can't be found the way the branch below finds a normal message.
    return twilio_status_for_cascade_attempt(message_sid) unless message

    channel = message.inbox.channel
    return head :forbidden unless channel.is_a?(Channel::TwilioSms) && TwilioSmsService.verify_signature?(channel, request.original_url, request.request_parameters, request.headers["X-Twilio-Signature"])

    Webhooks::TwilioEventsJob.perform_later(message: message, raw_status: params[:MessageStatus],
                                                            error_code: params[:ErrorCode], error_message: params[:ErrorMessage])
    head :ok
  end

  # POST /api/webhooks/whatsapp-infobip — Infobip's unified webhook:
  # inbound messages, delivery reports, and read (seen) receipts all
  # arrive as `results[]` entries on this one URL, distinguished by
  # shape (a `message` key means inbound, a `status` key means a
  # DLR/seen-receipt update) — InfobipWebhookProcessing does that
  # dispatch itself inside the job, so one job per result covers both.
  def whatsapp_infobip
    Array(params[:results]).each do |result|
      Webhooks::InfobipEventsJob.perform_later(result.to_unsafe_h, channel_class_name: "Channel::WhatsappInfobip",
                                                                     lookup_column: :infobip_sender_id, digits_only: true)
    end
    head :ok
  end

  # POST /api/webhooks/rcs-infobip — same unified inbound/DLR/seen-receipt
  # shape as whatsapp_infobip above, scoped to Channel::RcsInfobip's
  # `sender_name`.
  def rcs_infobip
    Array(params[:results]).each do |result|
      Webhooks::InfobipEventsJob.perform_later(result.to_unsafe_h, channel_class_name: "Channel::RcsInfobip",
                                                                     lookup_column: :sender_name, digits_only: false)
    end
    head :ok
  end

  private

  # web_widget_poll's own "delivered" signal -- see that action's comment.
  # Only ever "sent" -> "delivered" here (never touches "read"/"failed"),
  # so a message a later poll tick already marked read isn't clobbered
  # back down by a stale/duplicate poll re-fetching the same rows.
  def mark_widget_messages_delivered!(scope)
    scope.where(status: "sent").find_each do |message|
      MessageStatusUpdateService.new(message, "delivered").perform
    end
  end

  # web_widget_poll's own "read" signal -- see that action's comment.
  # Same watermark shape as MessengerWebhookProcessing#apply_status_from!
  # (Facebook/Instagram's read receipts): every outgoing, non-private
  # message up to now becomes "read" in one pass, rather than trusting
  # the caller to say which specific message id the visitor "read" --
  # the widget has no per-message read acknowledgement of its own, only
  # "my tab is visible right now".
  def mark_widget_messages_read!(conversation)
    conversation.update_column(:contact_last_seen_at, Time.current)
    conversation.messages
                .where(status: %w[sent delivered], message_type: VISITOR_VISIBLE_MESSAGE_TYPES, private: false)
                .where("sender_type IS NULL OR sender_type IN (?)", VISITOR_VISIBLE_SENDER_TYPES)
                .find_each do |message|
      MessageStatusUpdateService.new(message, "read").perform
    end
  end

  def twilio_status_for_cascade_attempt(message_sid)
    attempt = Broadcasting::CascadeAttempt.find_by(provider_message_id: message_sid)
    return head :ok unless attempt && attempt.inbox

    channel = attempt.inbox.channel
    return head :forbidden unless channel.is_a?(Channel::TwilioSms) && TwilioSmsService.verify_signature?(channel, request.original_url, request.request_parameters, request.headers["X-Twilio-Signature"])

    raw_status = params[:MessageStatus].to_s
    new_status = %w[failed undelivered].include?(raw_status) ? "failed" : raw_status
    Broadcasting::Cascade::DlrResolver.resolve!(provider_message_id: message_sid, status: new_status)
    head :ok
  end

  # Website-widget-consolidation Phase 1 -- ported from captain-api's
  # widget_public.py _norm_host/_domain_allowed (see that router's own
  # comment for the full reasoning this mirrors). Restricts which sites
  # may load #web_widget_config -- and therefore embed the widget --
  # ONLY when the inbox opts in via Channel::WebWidget#allowed_domains;
  # website_url is display-only and never restricts, matching Captain's
  # own behavior. Deliberately NOT also applied to #web_widget (the
  # message-send action): that endpoint is still the Captain<->inbox-api
  # bridge's own server-to-server call target too (floatchat_bridge.py's
  # #send_visitor_message has no browser Origin/Referer/host to check at
  # all) -- adding enforcement there risks breaking existing bridged
  # widgets over a setting nothing has exercised yet. Revisit once the
  # bridge is retired (see that file's header comment on when that is).
  def normalize_host(value)
    v = value.to_s.strip.downcase
    v = v.split("://", 2)[1] if v.include?("://")
    v = v.split("/", 2)[0].to_s
    v = v.split("?", 2)[0].to_s
    v = v.split("#", 2)[0].to_s
    v = v.split(":", 2)[0].to_s
    v.strip.delete_suffix(".")
  end

  # `explicit_host:` -- REQUIRED in practice, not just an optional
  # override: the widget UI runs inside a cross-origin iframe on the
  # vendor's own domain, so this controller's Origin/Referer headers
  # only ever name THAT domain, never the customer site actually
  # embedding the widget (exactly captain-api's own _domain_allowed
  # docstring: "the iframe's own Origin/Referer only names captain-api's
  # host once inside"). The widget UI is expected to forward
  # `location.hostname` of the OUTER (embedding) page as `host` on every
  # call, the same way the SDK already threads it through the iframe URL
  # for captain-api's widget.html today -- see iframe-helper.js's
  # getUrl(). Falling back to the raw Origin/Referer header below is for
  # a plain server-to-server caller (no browser page at all), not the
  # iframe case.
  def domain_allowed?(channel, request, explicit_host: nil)
    configured = channel.allowed_domains.to_s.split(",").filter_map { |d| normalize_host(d).presence }
    return true if configured.empty? # no restriction set -> allow any site

    host = normalize_host(explicit_host)
    if host.blank?
      origin = request.headers["Origin"].presence || request.headers["Referer"].presence
      if origin.blank?
        # No explicit host AND no Origin/Referer -- Captain's own
        # fallback here is its `enable_widget_in_mobile_apps` flag
        # (false by default). inbox-api has no such column yet (out of
        # scope for this phase -- see the widget-appearance migration's
        # header comment), so this always denies in that case, same as
        # Captain's own out-of-the-box default.
        return false
      end
      host = normalize_host(origin)
      return true if host == request.host.to_s.downcase # same-origin call back into this API
    end
    return true if LOCAL_HOSTS.include?(host) # always allow local development hosts

    configured.any? { |d| host == d || host.end_with?(".#{d}") }
  end

  # #web_widget_identity_token's HMAC check -- identical construction to
  # #verify_hmac! below (OpenSSL::HMAC.hexdigest + secure_compare), but a
  # DIFFERENT thing being signed: #verify_hmac! signs the whole raw inbound
  # webhook body (X-Hmac-Signature, a provider-authenticity check);
  # Identity Validation signs just the visitor `identifier` string,
  # computed by the COMPANY'S OWN backend and handed to the SDK's
  # setUser() call (Chatwoot's real Identity Validation feature -- see
  # captain-api's widget_public.py _verify_identity_hash, which this
  # mirrors exactly).
  def valid_identity_hash?(secret, identifier, given)
    return false if secret.blank?

    expected = OpenSSL::HMAC.hexdigest("SHA256", secret, identifier)
    ActiveSupport::SecurityUtils.secure_compare(expected, given.to_s)
  end

  # #web_widget's counterpart to #web_widget_identity_token: decodes and
  # verifies a client-supplied widget_auth_token, returning the
  # contact_uuid it was signed with, or nil for a missing/invalid/
  # wrong-inbox token (never raises -- a visitor with no identity token at
  # all, or a stale/tampered one, should fall back to normal anonymous
  # resolution, not get a 500).
  def verified_widget_identity_contact_uuid(inbox)
    token = params[:widget_auth_token].presence
    return nil unless token

    claims = Rails.application.message_verifier(WIDGET_IDENTITY_TOKEN_PURPOSE).verify(token)
    # Real bug found live testing Step 4 (website-widget-consolidation):
    # this app's default MessageVerifier serializer (Rails 7.2's
    # :json_allow_marshal) round-trips the payload through JSON, which
    # comes back with STRING keys ({"inbox_id"=>5, "contact_uuid"=>"..."}),
    # not the symbol keys #web_widget_identity_token wrote it with. The
    # `claims[:inbox_id]` / `claims[:contact_uuid]` symbol lookups below
    # were therefore always nil -- every identity token, including a
    # perfectly valid one for the right inbox, silently failed this
    # check and fell back to anonymous resolution. Identity Validation
    # never actually bound a visitor to a stable contact; it just quietly
    # never errored, so nothing surfaced the gap. #with_indifferent_access
    # makes both symbol and string access work regardless of which
    # serializer produced `claims`.
    claims = claims.with_indifferent_access if claims.is_a?(Hash)
    return nil unless claims.is_a?(Hash) && claims[:inbox_id] == inbox.id

    claims[:contact_uuid].presence
  rescue ActiveSupport::MessageVerifier::InvalidSignature, TypeError, ArgumentError
    nil
  end

  # Shared by #web_widget_contacts and #web_widget (see both).
  #
  # Contact-handling gap-fix: this used to only ever go through
  # ContactApiService when a real phone was given — an anonymous/
  # email-only visitor got nothing but a local `SecureRandom.uuid`, no
  # contact-api record at all (see this file's git history / the old
  # header comment here). Fixed now: contact-api's `POST
  # /contact/find-or-create` can create a contact from just an email,
  # or from nothing at all — a Web Widget visitor with neither phone
  # nor email still gets a REAL contact-api contact, with a
  # Chatwoot-parity randomly generated name (Haikunator-style, from
  # contact-api's own randomContactName.ts — the exact behavior asked
  # for: "For web-widget we will create contact with random generated
  # name").
  #
  # `visitor_id` is a freshly generated id on every call — there's no
  # widget-SDK-persisted per-browser identifier in this build yet (see
  # this repo's README, "Real contact-api integration" section, on that
  # being frontend work out of scope here), so this can't dedupe an
  # anonymous visitor across separate calls the way a phone or email
  # can. That's an existing, documented limitation this fix doesn't
  # change — it upgrades what those calls create (a real contact-api
  # contact instead of a bare local uuid), not how often they create
  # one. A contact-api failure (unreachable, misconfigured) falls back
  # to the same random local id an anonymous visitor would have gotten
  # before this fix, rather than failing the whole bootstrap/send call
  # over a secondary enrichment step.
  # Relinks a session's ContactInbox/Conversation that was created with a
  # local-only visitor id once a real contact-api id is available.
  def relink_web_widget_contact!(conversation, contact_uuid)
    return unless ContactApiService.contact_api_id?(contact_uuid)

    contact_inbox = conversation.contact_inbox
    return if contact_inbox.nil? || ContactApiService.contact_api_id?(contact_inbox.contact_uuid)

    contact_inbox.update_columns(contact_uuid: contact_uuid, updated_at: Time.current)
    contact_inbox.conversations.update_all(contact_uuid: contact_uuid, updated_at: Time.current)
    conversation.contact_uuid = contact_uuid
  rescue StandardError => e
    Rails.logger.warn("[Api::WebhooksController] web widget contact relink failed: #{e.class}: #{e.message}")
  end

  def resolve_web_widget_contact_uuid(inbox, email:, phone:, name:)
    derived_name = name.presence
    if derived_name.blank? && email.present?
      email_local_part = email.to_s.split("@").first.to_s
      derived_name = email_local_part.gsub(/[0-9_.\-]/, " ").strip.split.map(&:capitalize).join(" ")
      derived_name = email_local_part.split(".").first.capitalize if derived_name.blank?
      derived_name = "User" if derived_name.blank?
    end

    # `phone` is already sanitized by the callers (#web_widget_contacts /
    # #web_widget). A nil here means either no phone was given or it failed
    # validation — skip straight to the email/anonymous path.
    if phone.present?
      begin
        return ContactApiService.find_or_create_by_phone!(
          phone: phone, company_uuid: inbox.company_uuid, db_name: InboundMessageBuilder.tenant_db_name(inbox),
          user_uuid: inbox.created_by_user_uuid, display_name: derived_name || email,
        )
      rescue ContactApiService::ContactApiError => e
        Rails.logger.warn("[Api::WebhooksController] web widget contact-api create failed: #{e.message} — falling back to an anonymous id")
      end
    end

    visitor_id = SecureRandom.uuid

    begin
      ContactApiService.find_or_create_by_identifier!(
        external_id: visitor_id, external_id_type: :web_widget, email: email,
        company_uuid: inbox.company_uuid, db_name: InboundMessageBuilder.tenant_db_name(inbox),
        user_uuid: inbox.created_by_user_uuid, display_name: derived_name,
      )
    rescue ContactApiService::ContactApiError => e
      Rails.logger.warn("[Api::WebhooksController] web widget anonymous contact-api create failed: #{e.message} — falling back to a local-only id")
      visitor_id
    end
  end

  # Strips formatting characters (spaces, dashes, parentheses) from a raw
  # phone string and validates it looks like a real phone number:
  # optional leading '+', then 7-15 digits. Returns the cleaned string on
  # success, nil on failure — callers decide whether nil is an error or
  # a silent fallback.
  def sanitize_widget_phone(raw)
    return nil if raw.blank?

    # Remove common formatting: spaces, dashes, dots, parentheses
    cleaned = raw.gsub(/[\s\-\.\(\)]+/, "")

    # Must be: optional '+', then 7-15 digits only — nothing else
    return nil unless cleaned.match?(/\A\+?\d{7,15}\z/)

    cleaned
  end

  # Widget copy is plain text. Decode HTML entities before persistence so a
  # pasted or double-encoded `&nbsp;` never appears in the Inbox transcript.
  def normalize_web_widget_text(value)
    text = value.to_s
    2.times do
      decoded = CGI.unescapeHTML(text)
      break if decoded == text

      text = decoded
    end
    text.tr("\u00A0", " ")
  end

  # Like #resolve_web_widget_contact_uuid above, but for
  # #web_widget_identity_token's caller, who supplied a REAL, stable
  # `identifier` (setUser()'s own arg -- the host site's own logged-in
  # user id), not an anonymous per-call SecureRandom.uuid. Phone still
  # takes priority (same reasoning as the anonymous path -- a real phone
  # number is a stronger identity than any opaque id), but the non-phone
  # branch keys contact-api's find-or-create on the GIVEN identifier
  # instead of a fresh random one every call -- this is what actually
  # makes a returning identified visitor resolve back to the SAME
  # contact-api contact on a later setUser() call from the same site,
  # which #resolve_web_widget_contact_uuid's own header comment
  # explicitly says it cannot do for an anonymous visitor.
  def resolve_web_widget_identity_contact_uuid(inbox, identifier:, email:, phone:, name:)
    if phone.present?
      begin
        return ContactApiService.find_or_create_by_phone!(
          phone: phone, company_uuid: inbox.company_uuid, db_name: InboundMessageBuilder.tenant_db_name(inbox),
          user_uuid: inbox.created_by_user_uuid, display_name: name.presence || email,
        )
      rescue ContactApiService::ContactApiError => e
        Rails.logger.warn("[Api::WebhooksController] web widget identity contact-api create failed: #{e.message} — falling back to identifier-keyed resolution")
      end
    end

    begin
      ContactApiService.find_or_create_by_identifier!(
        external_id: identifier, external_id_type: :web_widget, email: email,
        company_uuid: inbox.company_uuid, db_name: InboundMessageBuilder.tenant_db_name(inbox),
        user_uuid: inbox.created_by_user_uuid, display_name: name,
      )
    rescue ContactApiService::ContactApiError => e
      Rails.logger.warn("[Api::WebhooksController] web widget identity contact-api create failed: #{e.message} — falling back to a local-only id")
      identifier
    end
  end

  def safely
    yield
  rescue StandardError => e
    Rails.logger.error("inbox-api webhook: #{e.class}: #{e.message}")
  end

  def verify_meta_webhook!
    if params["hub.mode"] == "subscribe" && params["hub.verify_token"] == ENV.fetch("META_WEBHOOK_VERIFY_TOKEN", nil)
      render plain: params["hub.challenge"]
    else
      head :forbidden
    end
  end

  WHATSAPP_MEDIA_TYPES = %w[image video audio document sticker].freeze

  def process_whatsapp_message!(inbox, wa_message, contacts: [])
    from = wa_message[:from]
    return if from.blank?

    conversation = find_or_create_conversation!(inbox, contact_uuid: from, source_id: from, identifier_type: :phone,
                                                 display_name: whatsapp_profile_name(from, contacts))
    content = wa_message.dig(:text, :body) || wa_message.dig(:button, :text) || wa_message.dig(:interactive, :button_reply, :title)
    create_incoming_message!(conversation, content: content, sender_uuid: from,
                                            additional_attributes: { whatsapp_message_id: wa_message[:id], type: wa_message[:type] },
                                            external_refs: whatsapp_media_refs(inbox, wa_message))
  end

  # WhatsApp media messages carry a `media_id`, not a URL — resolve each
  # one via Graph API (see WhatsappCloudApiService#media_url's caveat
  # about the URL's short lifetime).
  def whatsapp_media_refs(inbox, wa_message)
    media_type = WHATSAPP_MEDIA_TYPES.find { |t| wa_message[t.to_sym].present? }
    return [] unless media_type

    media = wa_message[media_type.to_sym]
    channel = inbox.channel
    url = WhatsappCloudApiService.new(channel: channel).media_url(media[:id])
    return [] if url.blank?

    [{ file_type: FileTypeHelper.infer(media[:mime_type]), external_url: url, fallback_title: media[:caption] }]
  end

  # Meta's real Cloud API webhook payload puts the sender's display
  # name in `value.contacts[].profile.name` (a sibling of `messages[]`,
  # not inside each message) -- matched here by `wa_id` since a single
  # webhook delivery can batch messages from several senders at once.
  def whatsapp_profile_name(wa_id, contacts)
    Array(contacts).find { |c| c[:wa_id] == wa_id }&.dig(:profile, :name)
  end

  # Chatwoot: WhatsApp::IncomingMessageBaseService#process_statuses /
  # #update_message_with_status (gap-audit §2 "provider delivery
  # receipts"). Correlates by source_id, which WhatsappCloudApiService's
  # #handle_response! stamps onto the outgoing Message from the send
  # response — same id Meta's status callback echoes back here.
  # Refund/billing handling on failed sends is dropped (no billing
  # subsystem in this build).
  def process_whatsapp_status!(inbox, status_update)
    provider_id = status_update[:id]
    new_status = status_update[:status]
    return if provider_id.blank? || new_status.blank?

    message = Message.find_by(inbox_id: inbox.id, source_id: provider_id)
    return unless message

    MessageStatusUpdateService.new(message, new_status).perform
  end

  # Dispatches a Messenger/Instagram webhook event to either normal
  # inbound-message handling or delivery/read-receipt handling — Meta
  # sends both shapes through the same `messaging[]` array, distinguished
  # by which key is present.
  def process_messenger_webhook_event!(event, channel_class:, lookup_column:)
    if event[:delivery].present? || event[:read].present?
      process_messenger_delivery_status!(event, channel_class: channel_class, lookup_column: lookup_column)
    else
      process_messenger_event!(event, channel_class: channel_class, lookup_column: lookup_column)
    end
  end

  # Chatwoot: Integrations::Facebook::DeliveryStatus +
  # Conversations::UpdateMessageStatusJob, synchronous here (no
  # background job queue in this build). Meta sends a watermark (ms
  # epoch), not individual message ids — everything this contact has
  # received/read up to that point gets swept in one pass, same as the
  # source job.
  def process_messenger_delivery_status!(event, channel_class:, lookup_column:)
    recipient_id = event.dig(:recipient, :id) # our own Page/IG account id
    sender_id = event.dig(:sender, :id) # the contact — PSID/IGSID
    channel = channel_class.find_by(lookup_column => recipient_id)
    return unless channel

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: channel_class.name)
    return unless inbox

    contact_inbox = ContactInbox.find_by(inbox_id: inbox.id, source_id: sender_id)
    conversation = contact_inbox&.current_conversation
    return unless conversation

    apply_watermark_status!(conversation, event.dig(:delivery, :watermark), "delivered")
    apply_watermark_status!(conversation, event.dig(:read, :watermark), "read")
  end

  def apply_watermark_status!(conversation, watermark_ms, status)
    return if watermark_ms.blank?

    timestamp = Time.zone.at(watermark_ms.to_i / 1000.0)
    conversation.messages.where(status: %w[sent delivered]).where.not(message_type: :incoming)
                .where("messages.created_at <= ?", timestamp).find_each do |message|
      MessageStatusUpdateService.new(message, status).perform
    end
  end

  # Shared by Facebook Messenger and Instagram DMs — same envelope shape,
  # different lookup column on the channel and different id namespace for
  # the sender (PSID vs. IGSID).
  def process_messenger_event!(event, channel_class:, lookup_column:)
    return if event[:message].blank? || event.dig(:message, :is_echo)

    recipient_id = event.dig(:recipient, :id)
    channel = channel_class.find_by(lookup_column => recipient_id)
    return unless channel

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: channel_class.name)
    return unless inbox

    sender_id = event.dig(:sender, :id)

    # Contact-handling gap-fix: Facebook Messenger / Instagram DMs used
    # to resolve contact_uuid as identifier_type: :opaque (the default
    # find_or_create_conversation! now falls back to since the delegator
    # bug fix above) — i.e. no real contact-api record at all, just the
    # raw PSID/IGSID stored as-is. Chatwoot's own reference behavior
    # (Koala::Facebook::API#get_object, see
    # ContactInboxWithContactBuilder) fetches the sender's real profile
    # name via the Graph API and uses that as the contact's name. This
    # app has no koala gem dependency (confirmed absent from the
    # Gemfile), so FacebookProfileService is a small Faraday-based
    # equivalent, matching the same GRAPH_API_BASE/Faraday pattern
    # already used by FacebookMessengerService/WhatsappCloudApiService/
    # MetaEmbeddedSignupService elsewhere in this app. A Graph API
    # failure (expired token, rate limit, revoked permission) returns
    # nil here, and find_or_create_by_identifier! falls back to its own
    # random Haikunator-style name — same graceful-degradation shape
    # every other contact-api integration in this file already has.
    platform = channel_class == Channel::Instagram ? :instagram : :facebook
    access_token = channel_class == Channel::Instagram ? channel.access_token : channel.page_access_token
    display_name = FacebookProfileService.fetch_display_name(platform: platform, psid_or_igsid: sender_id, access_token: access_token)

    conversation = find_or_create_conversation!(inbox, contact_uuid: sender_id, source_id: sender_id,
                                                         identifier_type: platform, display_name: display_name,
                                                         social: { platform => sender_id.to_s })
    create_incoming_message!(conversation, content: event.dig(:message, :text), sender_uuid: sender_id,
                                            additional_attributes: { mid: event.dig(:message, :mid) },
                                            content_attributes: instagram_story_content_attributes(event),
                                            external_refs: messenger_media_refs(event) + story_media_refs(event))
  end

  # Message-layer depth (Phase 6), task #7 — Instagram story mentions
  # (a contact tapping "Send message" on a story that @mentions this
  # account) and story replies (a contact replying to this account's own
  # story). Both arrive through the same Messenger-shaped `messaging[]`
  # envelope process_messenger_event! already handles for regular DMs —
  # a story mention is `message.attachments[]` with `type: "story_mention"`,
  # a story reply is `message.reply_to.story` — so this only adds to that
  # existing path rather than a separate action/route. No-op (returns {})
  # for Facebook Messenger events (channel_class: Channel::FacebookPage
  # shares this same method) and for ordinary Instagram DMs, since
  # neither payload shape appears there.
  def instagram_story_content_attributes(event)
    story = event.dig(:message, :reply_to, :story) || story_mention_attachment(event)&.dig(:payload)
    return {} if story.blank?

    {
      "story_sender" => event.dig(:sender, :id),
      "story_id" => story[:id] || story[:mention_id] || story[:story_id],
      "story_reply" => event.dig(:message, :reply_to, :story).present?,
    }.compact
  end

  def story_mention_attachment(event)
    Array(event.dig(:message, :attachments)).find { |att| att[:type].to_s == "story_mention" }
  end

  # Synthetic attachment pointing at the story media URL, when present —
  # same file_type Attachment's enum already reserves for exactly this
  # (`story_mention: 7`, see attachment.rb), built the same way
  # #messenger_media_refs builds a regular Instagram DM attachment
  # (already-hosted Meta CDN URL, no extra media-id lookup needed).
  def story_media_refs(event)
    story = event.dig(:message, :reply_to, :story) || story_mention_attachment(event)&.dig(:payload)
    url = story && (story[:url] || story[:cdn_url])
    return [] if url.blank?

    [{ file_type: "story_mention", external_url: url }]
  end

  # Messenger/Instagram DMs carry a directly-hosted Meta CDN URL per
  # attachment (unlike WhatsApp's media-id indirection) — no extra
  # lookup call needed.
  def messenger_media_refs(event)
    Array(event.dig(:message, :attachments)).filter_map do |att|
      url = att.dig(:payload, :url)
      next if url.blank?

      { file_type: messenger_attachment_file_type(att[:type]), external_url: url }
    end
  end

  def messenger_attachment_file_type(type)
    %w[image video audio file].include?(type.to_s) ? type.to_s : "file"
  end

  def process_telegram_message!(inbox, message_payload)
    chat_id = message_payload.dig(:chat, :id)
    from_id = message_payload.dig(:from, :id)
    return if from_id.blank?

    # Contact-handling gap-fix: identifier_type: :telegram routes this
    # through ContactApiService.find_or_create_by_identifier! (a real
    # contact-api record keyed on external_id/external_id_type) instead
    # of the old identifier_type: :opaque default (raw numeric id, no
    # contact-api record). Unlike Facebook/Instagram, Telegram's Bot API
    # already includes the sender's real name directly on every inbound
    # message (message.from.first_name/.last_name) — no extra profile
    # lookup call needed, matching Chatwoot's own
    # Telegram::IncomingMessageService (`message.dig('from',
    # 'first_name')`/`'last_name'`).
    telegram_display_name = [message_payload.dig(:from, :first_name), message_payload.dig(:from, :last_name)].compact.join(" ").presence

    conversation = find_or_create_conversation!(inbox, contact_uuid: from_id.to_s, source_id: from_id.to_s,
                                                         identifier_type: :telegram, display_name: telegram_display_name,
                                                         social: { telegram: message_payload.dig(:from, :username).presence || from_id.to_s })
    conversation.update!(additional_attributes: conversation.additional_attributes.merge("chat_id" => chat_id))
    create_incoming_message!(conversation, content: message_payload[:text], sender_uuid: from_id.to_s,
                                            additional_attributes: { telegram_update_id: params[:update_id] },
                                            external_refs: telegram_media_refs(inbox, message_payload),
                                            source_id: telegram_source_id(chat_id, message_payload[:message_id]))
  end

  # Message-layer depth (Phase 6), task #8. Telegram's `message_id` is
  # only unique *within* a chat, not globally per bot — two different
  # chats on the same Telegram inbox can both have a "message #5". A bare
  # message_id as Message#source_id would risk colliding with the
  # (inbox_id, source_id) unique index the very first time a second chat
  # reused a number the first chat already used, so this composes both
  # into one key.
  def telegram_source_id(chat_id, message_id)
    return nil if chat_id.blank? || message_id.blank?

    "#{chat_id}:#{message_id}"
  end

  # Message-layer depth (Phase 6), task #8 — companion to
  # #process_telegram_message! above. Looked up by the same composite
  # source_id that method stamps on create; updates the existing row's
  # content in place (Telegram's own semantics: an edit is not a new
  # message) rather than routing through create_incoming_message!/the
  # normal new-message path. Silently no-ops if the original message was
  # never persisted here (e.g. arrived before this feature existed, or
  # its conversation/message lookup otherwise fails) — same
  # can't-find-it-so-skip-it tolerance every other correlate-by-source_id
  # path in this controller already has (process_whatsapp_status!,
  # twilio_status, process_infobip_status_update!).
  def process_telegram_edit!(inbox, message_payload)
    source_id = telegram_source_id(message_payload.dig(:chat, :id), message_payload[:message_id])
    return if source_id.blank?

    message = Message.find_by(inbox_id: inbox.id, source_id: source_id)
    return unless message

    message.update!(content: message_payload[:text])
  end

  TELEGRAM_MEDIA_TYPES = %w[photo document voice video video_note sticker].freeze

  def telegram_media_refs(inbox, message_payload)
    media_type = TELEGRAM_MEDIA_TYPES.find { |t| message_payload[t.to_sym].present? }
    return [] unless media_type

    media = message_payload[media_type.to_sym]
    file_id = media.is_a?(Array) ? media.last[:file_id] : media[:file_id] # `photo` arrives as an array of sizes; take the largest
    return [] if file_id.blank?

    url = TelegramBotApiService.new(channel: inbox.channel).file_url(file_id)
    return [] if url.blank?

    [{ file_type: telegram_media_file_type(media_type), external_url: url }]
  end

  def telegram_media_file_type(media_type)
    return "image" if media_type == "photo"
    return "video" if %w[video video_note].include?(media_type)
    return "audio" if media_type == "voice"

    "file"
  end

  # --- Phase 3 (heavy-infra-out-of-scope pass) private helpers --------

  def process_bandwidth_event!(event)
    case event[:type]
    when "message-received"
      process_bandwidth_inbound_message!(event[:message])
    when "message-delivered", "message-failed"
      process_bandwidth_status!(event)
    end
  end

  def process_bandwidth_inbound_message!(msg)
    return if msg.blank?

    to = Array(msg[:to]).first
    from = msg[:from]
    return if from.blank? || to.blank?

    channel = Channel::Sms.find_by(phone_number: to)
    return unless channel

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: "Channel::Sms")
    return unless inbox

    conversation = find_or_create_conversation!(inbox, contact_uuid: from, source_id: from, identifier_type: :phone)
    create_incoming_message!(conversation, content: msg[:text], sender_uuid: from,
                                            additional_attributes: { bandwidth_message_id: msg[:id] },
                                            external_refs: bandwidth_media_refs(msg))
  end

  # Bandwidth's `media` array is a list of already-hosted URLs (no
  # content-type given), unlike WhatsApp/Telegram's id-based media —
  # falls back to FileTypeHelper's generic "file" type.
  def bandwidth_media_refs(msg)
    Array(msg[:media]).filter_map do |url|
      next if url.blank?

      { file_type: FileTypeHelper.infer(nil), external_url: url }
    end
  end

  # Chatwoot: Sms::DeliveryStatusService (gap-audit §2 "provider delivery
  # receipts"). Correlates by source_id, which BandwidthSmsService's
  # #handle_response! stamps onto the outgoing Message from the send
  # response. Billing-refund handling on a failed send is dropped (no
  # billing subsystem in this build).
  def process_bandwidth_status!(event)
    provider_id = event.dig(:message, :id)
    return if provider_id.blank?

    new_status = event[:type] == "message-delivered" ? "delivered" : "failed"
    message = Message.find_by(source_id: provider_id.to_s)
    return unless message

    MessageStatusUpdateService.new(message, new_status).perform
  end

  def twilio_channel_from_params(params)
    return Channel::TwilioSms.find_by(messaging_service_sid: params[:MessagingServiceSid]) if params[:MessagingServiceSid].present?

    Channel::TwilioSms.find_by(phone_number: params[:To].to_s.delete_prefix("whatsapp:"))
  end

  def process_twilio_message!(channel, params)
    from = params[:From].to_s.delete_prefix("whatsapp:")
    return if from.blank?

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: "Channel::TwilioSms")
    return unless inbox

    conversation = find_or_create_conversation!(inbox, contact_uuid: from, source_id: from, identifier_type: :phone)
    create_incoming_message!(conversation, content: params[:Body], sender_uuid: from,
                                            additional_attributes: { twilio_message_sid: params[:MessageSid] },
                                            external_refs: twilio_media_refs(params))
  end

  def twilio_media_refs(params)
    count = params[:NumMedia].to_i
    return [] if count.zero?

    (0...count).filter_map do |i|
      url = params["MediaUrl#{i}"]
      next if url.blank?

      { file_type: FileTypeHelper.infer(params["MediaContentType#{i}"]), external_url: url }
    end
  end

  # Chatwoot: Twilio::DeliveryStatusService, minus GSM-7 segment-billing
  # bookkeeping (scope decision). `undelivered` folds into our "failed"
  # status (no separate state for it in Message::STATUSES); anything
  # else Twilio can report (queued/sending/receiving/received) isn't one
  # of our four statuses and is silently ignored, same as
  # MessageStatusUpdateService.valid_status_transition? would do anyway.
  def process_twilio_status!(message, raw_status)
    new_status = %w[failed undelivered].include?(raw_status.to_s) ? "failed" : raw_status.to_s
    return unless Message.statuses.key?(new_status)

    MessageStatusUpdateService.new(message, new_status).perform
  end

  # Shared by whatsapp_infobip/rcs_infobip — Infobip's unified webhook
  # shape: a `message` key means inbound, a `status` key means a DLR
  # update, and a top-level `seenAt` with no `status` key at all means a
  # "seen report" (read receipt) — see process_infobip_status_update!.
  def process_infobip_result!(result, channel_class:, lookup_column:, digits_only:)
    if result[:message].present?
      process_infobip_message!(result, channel_class: channel_class, lookup_column: lookup_column, digits_only: digits_only)
    elsif result[:status].present?
      process_infobip_status_update!(result)
    elsif result[:seenAt].present?
      # RCS gap analysis (rcs-infobip-channel-analysis.md §1c): Infobip's
      # "seen report" webhook (RCS read receipts) is a distinct event
      # from the DLR — it has no `status` object at all, just
      # {messageId, sender/to, sentAt, seenAt} — confirmed against
      # Floatchat-web-app's Rcs::WebhookProcessor ("confirmed against
      # real production payload"). Without this branch these events
      # matched neither `message` nor `status` above and were silently
      # dropped, so RCS conversations could never show a "read" state.
      process_infobip_status_update!(result, group_name_override: "SEEN")
    end
  end

  def process_infobip_message!(result, channel_class:, lookup_column:, digits_only:)
    to = result[:to] # our own sender address (phone digits for WhatsApp, sender_id for RCS)
    # Bug fix (rcs-infobip-channel-analysis.md §1b): this used to read
    # result[:from], but Infobip's real inbound-message webhook has no
    # `from` field at all — the contact's number is `sender` (confirmed
    # against Infobip's own docs: infobip.com/docs/tutorials/
    # set-up-webhook-notifications-for-messaging-events, e.g.
    # {"sender": "447415774332", "to": "ibpDemoPly", ...}). `from` was
    # always blank, so the guard below dropped every single inbound
    # message on this path (RCS confirmed; likely WhatsApp-Infobip too,
    # since this method is shared and Infobip's webhook shape is unified
    # across channels — not re-verified against a live WhatsApp payload
    # here, flagged for follow-up).
    from = result[:sender]
    return if from.blank? || to.blank?

    lookup_value = digits_only ? to.to_s.gsub(/\D/, "") : to.to_s
    channel = channel_class.find_by(lookup_column => lookup_value)
    return unless channel

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: channel_class.name)
    return unless inbox

    conversation = find_or_create_conversation!(inbox, contact_uuid: from.to_s, source_id: from.to_s, identifier_type: :phone)
    create_incoming_message!(conversation, content: result.dig(:message, :text), sender_uuid: from.to_s,
                                            additional_attributes: { infobip_message_id: result[:messageId] })
  end

  # Chatwoot: Whatsapp::Infobip::WebhookProcessor#process_status / the RCS
  # equivalent (gap-audit §2 "provider delivery receipts"). Correlates by
  # source_id, which InfobipWhatsappService/InfobipRcsService's
  # #handle_response! stamps onto the outgoing Message from the send
  # response. Billing-refund/broadcast-notify side effects and the
  # template-status branch are dropped (no billing subsystem / template
  # sync in this build).
  #
  # group_name_override: set by process_infobip_result! for a "seen
  # report" payload, which carries no `status.groupName` of its own.
  def process_infobip_status_update!(result, group_name_override: nil)
    provider_id = result[:messageId]
    group_name = group_name_override || result.dig(:status, :groupName)
    return if provider_id.blank? || group_name.blank?

    new_status = normalize_infobip_status(group_name)
    return if new_status.blank?

    message = Message.find_by(source_id: provider_id.to_s)
    return unless message

    MessageStatusUpdateService.new(message, new_status).perform
  end

  def normalize_infobip_status(group_name)
    case group_name.to_s.upcase
    when "DELIVERED" then "delivered"
    when "SEEN", "READ" then "read"
    when "REJECTED", "EXPIRED", "UNDELIVERABLE" then "failed"
    end
  end

  # Phase 7, task #5 — extracted to InboundMessageBuilder (see its
  # header comment) so lib/tasks/fetch_imap_emails.rake can build
  # inbound Conversations/Messages the exact same way this controller
  # does. Every call site below (find_or_create_conversation!(inbox,
  # ...), create_incoming_message!(conversation, ...)) is unchanged —
  # these are thin delegators, not a behavior change.
  #
  # Bug fix, found while wiring Facebook/Instagram/Telegram/Email/Web
  # Widget through this same path (contact-handling gap-fix): this
  # delegator's signature used to omit `identifier_type:`/
  # `display_name:` entirely, even though every phone-keyed call site
  # below (WhatsApp, SMS Bandwidth, Twilio, RCS Infobip — see their
  # process_*! methods) already passed them. Ruby raises
  # `ArgumentError: unknown keyword` for an omitted kwarg a caller
  # supplies, not a silent drop — so every one of those channels'
  # inbound webhooks was raising on this line, never actually reaching
  # ContactApiService despite #resolve_contact_uuid being fully wired.
  # Both are now optional passthroughs, defaulting to
  # InboundMessageBuilder.find_or_create_conversation!'s own defaults
  # (`identifier_type: :opaque, display_name: nil`) so call sites that
  # don't care (Web Widget's inline `:opaque` case, the generic API
  # channel) are unaffected.
  def find_or_create_conversation!(inbox, contact_uuid:, source_id:, identifier_type: :opaque, display_name: nil, social: nil)
    InboundMessageBuilder.find_or_create_conversation!(inbox, contact_uuid: contact_uuid, source_id: source_id, identifier_type: identifier_type, display_name: display_name, social: social)
  end

  def reuse_conversation?(inbox, conversation)
    InboundMessageBuilder.reuse_conversation?(inbox, conversation)
  end

  def create_incoming_message!(conversation, content:, sender_uuid:, additional_attributes: {}, content_attributes: {}, uploads: [], external_refs: [], source_id: nil, external_source_ids: {})
    InboundMessageBuilder.create_incoming_message!(
      conversation, content: content, sender_uuid: sender_uuid, additional_attributes: additional_attributes,
      content_attributes: content_attributes, uploads: uploads, external_refs: external_refs, source_id: source_id,
      external_source_ids: external_source_ids
    )
  end

  # Phase 7, task #5 — see #email above.
  def email_message_id_attrs(message_id)
    return {} if message_id.blank?

    { "email_message_id" => InboundMessageBuilder.normalize_message_id(message_id) }
  end

  def verify_hmac!(channel)
    signature = request.headers["X-Hmac-Signature"]
    expected = OpenSSL::HMAC.hexdigest("SHA256", channel.hmac_token, request.raw_post)
    return if ActiveSupport::SecurityUtils.secure_compare(signature.to_s, expected)

    render json: { success: false, error: { message: "invalid hmac signature" } }, status: :unauthorized
    throw :abort
  end

end
