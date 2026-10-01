# Telegram Bot API inbound-processing logic — split out of the old
# monolithic Api::WebhooksController (same reason as
# WhatsappWebhookProcessing: needs to be `include`-able from both the
# controller and Webhooks::TelegramEventsJob).
#
# FIX (found while extracting this into a concern, not a behavior
# change on its own): #process_telegram_message! used to read
# `params[:update_id]` directly, relying on the implicit controller
# `params` that only exists inside an action. That works today but
# can't survive the move to a background job — a job's `perform` has no
# `params` at all, and Sidekiq-serialized job arguments come back with
# string keys regardless (see Webhooks::TelegramEventsJob's header
# comment), so this needed to become an explicit keyword argument
# either way. The controller action now passes `update_id:
# params[:update_id]` explicitly; the job will pass whatever its
# deep_symbolize_keys'd payload has at that key.
module TelegramWebhookProcessing
  private

  def process_telegram_message!(inbox, message_payload, update_id: nil)
    chat_id = message_payload.dig(:chat, :id)
    from = message_payload[:from]
    from_id = from&.dig(:id)
    return if from_id.blank?

    display_name = [from[:first_name], from[:last_name]].compact.join(" ").presence
    # Floatchat-web-app parity (social_telegram_user_name): save the
    # sender's @username as the contact's social handle, else the id.
    social = { telegram: from[:username].presence || from_id.to_s }

    conversation = find_or_create_conversation!(inbox, contact_uuid: from_id.to_s, source_id: from_id.to_s, identifier_type: :telegram, display_name: display_name, social: social)
    conversation.update!(additional_attributes: conversation.additional_attributes.merge("chat_id" => chat_id))

    text = message_payload[:text].to_s.strip
    if text.downcase == "/end"
      conversation.resolved!
      return
    end

    if text.downcase == "/start" && conversation.resolved?
      conversation = Conversation.create!(
        company_uuid: inbox.company_uuid,
        inbox_id: inbox.id,
        contact_inbox_id: conversation.contact_inbox_id,
        contact_uuid: conversation.contact_uuid
      )
      EventPublisher.conversation_created(conversation)
      WebhookDeliveryService.deliver("conversation_created", conversation.as_json, company_uuid: conversation.company_uuid, inbox_id: conversation.inbox_id)
      conversation.update!(additional_attributes: conversation.additional_attributes.merge("chat_id" => chat_id))
    end

    skip_reopen = TextCsatFlowService.active?(conversation)

    create_incoming_message!(conversation, content: message_payload[:text], sender_uuid: from_id.to_s,
                                            additional_attributes: { telegram_update_id: update_id },
                                            external_refs: telegram_media_refs(inbox, message_payload),
                                            source_id: telegram_source_id(chat_id, message_payload[:message_id]),
                                            skip_reopen: skip_reopen)

    TextCsatFlowService.process!(conversation, text) if skip_reopen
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
end
