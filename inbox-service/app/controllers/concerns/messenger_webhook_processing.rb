# The event-processing logic Facebook Messenger and Instagram DMs share
# -- same `entry[].messaging[]` envelope, same message/delivery/read
# shapes, different lookup column on the channel (`page_id` vs.
# `instagram_id`) and different id namespace for the sender (PSID vs.
# IGSID). Split out of what used to be one big Api::WebhooksController
# so Api::FacebookWebhookController and Api::InstagramWebhookController
# can both include this instead of one duplicating the other's logic.
#
# Depends on InboundWebhookHelpers (#find_or_create_conversation!,
# #create_incoming_message!) -- include that too wherever this is used.
module MessengerWebhookProcessing
  private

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
  # background job queue in this build).
  #
  # BUG FIX (2026-09-15): Facebook Messenger and Instagram DMs do NOT
  # actually share the same delivery/read payload shape, despite sharing
  # everything else about this envelope — confirmed against Meta's
  # current docs (developers.facebook.com/documentation/business-
  # messaging/instagram-messaging/webhooks) while fixing this:
  #
  #   - Facebook Messenger sends a watermark (ms epoch) for both
  #     `delivery` AND `read`: `"read": {"watermark": 1458668856253}` —
  #     everything up to that timestamp gets swept in one pass. Also has
  #     a genuine `delivery` event (`message_deliveries` field).
  #   - Instagram has NO delivery-confirmation event at all (no
  #     `message_deliveries`-equivalent field exists for the "instagram"
  #     webhook object) — only `messaging_seen` (read receipts), and its
  #     `read` payload carries a specific message id instead of a
  #     watermark: `"read": {"mid": "MESSAGE-ID"}`. So message status
  #     for Instagram can only ever go sent -> read, never through
  #     delivered -- that's a Meta API limitation, not a gap here.
  #
  # This used to blindly read `event.dig(:read, :watermark)` for both
  # channels, which is simply absent from Instagram's payload — so every
  # Instagram read receipt was silently a no-op before this fix.
  # `apply_watermark_status!` (Facebook's shape) and
  # `apply_read_receipt_by_mid!` (Instagram's shape) both delegate to
  # the same underlying sweep, `apply_status_from!` — a mid-based read
  # just resolves the watermark it needs from that specific message's
  # own `created_at` instead of taking one directly off the payload,
  # so both channels end up marking "this message and everything before
  # it in the conversation" as read, the same semantic either way.
  def process_messenger_delivery_status!(event, channel_class:, lookup_column:)
    recipient_id = event.dig(:recipient, :id) # our own Page/IG account id
    sender_id = event.dig(:sender, :id) # the contact — PSID/IGSID
    channel = channel_class.find_by(lookup_column => recipient_id)
    unless channel
      Rails.logger.warn("[MessengerWebhookProcessing] delivery/read status: no #{channel_class.name} found with #{lookup_column}=#{recipient_id.inspect} — dropping event")
      return
    end

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: channel_class.name)
    unless inbox
      Rails.logger.warn("[MessengerWebhookProcessing] delivery/read status: #{channel_class.name}##{channel.id} has no Inbox — dropping event")
      return
    end

    contact_inbox = ContactInbox.find_by(inbox_id: inbox.id, source_id: sender_id)
    conversation = contact_inbox&.current_conversation
    unless conversation
      Rails.logger.warn("[MessengerWebhookProcessing] delivery/read status: no conversation for source_id=#{sender_id.inspect} on inbox##{inbox.id} — dropping event")
      return
    end

    apply_watermark_status!(conversation, event.dig(:delivery, :watermark), "delivered")
    apply_watermark_status!(conversation, event.dig(:read, :watermark), "read")
    apply_read_receipt_by_mid!(conversation, event.dig(:read, :mid))
  end

  def apply_watermark_status!(conversation, watermark_ms, status)
    return if watermark_ms.blank?

    timestamp = Time.zone.at(watermark_ms.to_i / 1000.0)
    apply_status_from!(conversation, timestamp, status)
  end

  # Instagram's read-receipt shape (see this method's caller's header
  # comment) — no watermark, just the id of the last message the
  # contact has seen. `conversation.messages` already scopes the lookup
  # to the right company/inbox (via the channel/inbox/contact_inbox
  # chain #process_messenger_delivery_status! resolved above), so this
  # can't cross into another conversation's messages.
  # `InstagramMessengerService#handle_responses!` is what stores this
  # provider-assigned id as `source_id` on the outbound message in the
  # first place — see that method for the write side of this match.
  def apply_read_receipt_by_mid!(conversation, mid)
    return if mid.blank?

    message = conversation.messages.find_by(source_id: mid)
    unless message
      Rails.logger.warn("[MessengerWebhookProcessing] read receipt: no message with source_id=#{mid.inspect} on conversation##{conversation.id} — can't resolve a watermark from it")
      return
    end

    apply_status_from!(conversation, message.created_at, "read")
  end

  def apply_status_from!(conversation, timestamp, status)
    conversation.messages.where(status: %w[sent delivered]).where.not(message_type: :incoming)
                .where("messages.created_at <= ?", timestamp).find_each do |message|
      MessageStatusUpdateService.new(message, status).perform
    end
  end


  IDENTIFIER_TYPES = {
    "Channel::FacebookPage" => :facebook,
    "Channel::Instagram" => :instagram,
  }.freeze

  # Shared by Facebook Messenger and Instagram DMs — same envelope shape,
  # different lookup column on the channel and different id namespace for
  # the sender (PSID vs. IGSID).
  def process_messenger_event!(event, channel_class:, lookup_column:)
    if event[:message].blank? || event.dig(:message, :is_echo)
      Rails.logger.debug { "[MessengerWebhookProcessing] #{channel_class.name}: skipping event with no message / is_echo=true" }
      return
    end

    recipient_id = event.dig(:recipient, :id)
    channel = channel_class.find_by(lookup_column => recipient_id)
    unless channel
      Rails.logger.warn("[MessengerWebhookProcessing] no #{channel_class.name} found with #{lookup_column}=#{recipient_id.inspect} — dropping event. Known #{lookup_column} values: #{channel_class.pluck(lookup_column).inspect}")
      return
    end

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: channel_class.name)
    unless inbox
      Rails.logger.warn("[MessengerWebhookProcessing] #{channel_class.name}##{channel.id} (#{lookup_column}=#{recipient_id.inspect}) has no Inbox row — dropping event")
      return
    end

    sender_id = event.dig(:sender, :id)
    Rails.logger.info("[MessengerWebhookProcessing] #{channel_class.name}##{channel.id}: processing inbound message from sender_id=#{sender_id.inspect} on inbox##{inbox.id}")
    sender_name, sender_social = messenger_sender_profile(inbox, channel, sender_id)
    conversation = find_or_create_conversation!(inbox, contact_uuid: sender_id, source_id: sender_id,
                                                 identifier_type: IDENTIFIER_TYPES.fetch(channel_class.name, :opaque),
                                                 display_name: sender_name, social: sender_social)
    message = create_incoming_message!(conversation, content: event.dig(:message, :text), sender_uuid: sender_id,
                                            additional_attributes: { mid: event.dig(:message, :mid) },
                                            content_attributes: instagram_story_content_attributes(event),
                                            external_refs: messenger_media_refs(event) + story_media_refs(event))
    Rails.logger.info("[MessengerWebhookProcessing] created conversation##{conversation.id} / message##{message.id} for #{channel_class.name}##{channel.id}")
    message
  end

  # Real, checked bug fixed alongside the Sidekiq backgrounding pass: this
  # used to call find_or_create_conversation! with no display_name at all,
  # so a brand-new Facebook/Instagram contact never got a name from
  # anywhere — InboundMessageBuilder only asks contact-api for a real
  # Contact when identifier_type: :phone (never true here, see
  # ContactApiService's header comment), so the frontend's own contact-api
  # lookup always comes back empty and falls back to "Unknown Contact".
  #
  # Fetches the sender's real name from the Graph API — same thing real
  # Chatwoot's Facebook::IncomingMessageService/Instagram::
  # IncomingMessageService do on first contact — and only for a
  # genuinely NEW contact_inbox (the ContactInbox.exists? guard below):
  # once a name is cached on that row (see InboundMessageBuilder's create
  # block and ContactInbox#display_name), every later message from the
  # same sender_id reuses it instead of re-hitting Graph API per message.
  # `channel` is whichever class this event resolved to
  # (Channel::FacebookPage#page_access_token or
  # Channel::Instagram#access_token) — both expose the token this
  # needs, just under different attribute names.
  #
  # Falls back to a channel-appropriate placeholder (FALLBACK_SENDER_NAMES
  # below) when the Graph API comes back with nothing usable -- real
  # Chatwoot hits this same wall in production (see
  # MetaSenderProfileLookupService's header comment: Meta's Messenger
  # Platform User Profile API routinely 400s without pages_messaging
  # Advanced Access, confirmed directly against this app's own test page)
  # and falls back to a generic name rather than leaving the contact
  # nameless -- Messages::Facebook::MessageBuilder#process_contact_params_result
  # literally hardcodes "John Doe" for the same reason. Doing the same
  # here, just with a less arbitrary, channel-labeled placeholder --
  # leaving display_name nil would only surface the frontend's own
  # "Unknown Contact" fallback again (see inbox-mappers.ts).
  FALLBACK_SENDER_NAMES = {
    "Channel::FacebookPage" => "Facebook User",
    "Channel::Instagram" => "Instagram User",
  }.freeze

  def messenger_sender_display_name(inbox, channel, sender_id)
    messenger_sender_profile(inbox, channel, sender_id).first
  end

  # [display_name, social] for a NEW sender (both nil for a known one --
  # same ContactInbox.exists? guard as before, so Graph API is only hit
  # on first contact). `social` is what gets saved on the contact-api
  # contact's `social` sub-document (Floatchat-web-app parity:
  # `social_profiles`): the Instagram @username when Meta returns one,
  # else the IGSID; for Facebook -- which exposes no public username --
  # the page-scoped id (PSID).
  #
  # For an EXISTING sender whose social handle was never saved (contacts
  # created before this existed), the profile is looked up once more so
  # InboundMessageBuilder#sync_contact_social! can backfill it -- name
  # stays nil there, so the stored name is never overwritten.
  def messenger_sender_profile(inbox, channel, sender_id)
    existing = ContactInbox.exists?(inbox_id: inbox.id, source_id: sender_id)
    return [nil, nil] if existing && InboundMessageBuilder.social_synced?(inbox, sender_id)

    access_token = channel.respond_to?(:page_access_token) ? channel.page_access_token : channel.access_token
    profile = MetaSenderProfileLookupService.fetch_profile(sender_id: sender_id, access_token: access_token,
                                                            channel_class: channel.class) || {}
    name = existing ? nil : (profile[:name].presence || FALLBACK_SENDER_NAMES.fetch(channel.class.name, "Contact"))
    social = if channel.is_a?(Channel::Instagram)
               { instagram: profile[:username].presence || sender_id.to_s }
             else
               { facebook: sender_id.to_s }
             end
    [name, social]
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
end
