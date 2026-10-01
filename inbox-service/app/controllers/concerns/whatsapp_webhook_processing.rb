# WhatsApp Cloud API inbound-processing logic — split out of the old
# monolithic Api::WebhooksController (same reason as
# MessengerWebhookProcessing/InboundWebhookHelpers: a controller-only
# private method can't be `include`d into a background job class, and
# this is about to be called from both Api::WebhooksController#whatsapp_receive
# AND Webhooks::WhatsappEventsJob once inbound processing moves off the
# request thread — see that job's header comment).
module WhatsappWebhookProcessing
  private

  WHATSAPP_MEDIA_TYPES = %w[image video audio document sticker].freeze

  def process_whatsapp_message!(inbox, wa_message, contacts: [])
    from = wa_message[:from]
    return if from.blank?

    conversation = find_or_create_conversation!(inbox, contact_uuid: from, source_id: from, identifier_type: :phone,
                                                 display_name: whatsapp_profile_name(from, contacts))
    content = wa_message.dig(:text, :body) || wa_message.dig(:button, :text) || wa_message.dig(:interactive, :button_reply, :title) || wa_message.dig(:interactive, :list_reply, :title)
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

    [{ file_type: FileTypeHelper.infer(media[:mime_type]), external_url: url, fallback_title: media[:caption],
       mime_type: media[:mime_type], filename: media[:filename], auth: { bearer: channel.access_token } }]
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

    # Cascade Broadcasting -- a cascade WhatsApp stack attempt has no
    # Message row (Broadcasting::Cascade::Dispatcher sends directly, unlike
    # RcsBroadcastJob's best-effort conversation mirror), so this must run
    # before the `return unless message` guard below, not after it.
    Broadcasting::Cascade::DlrResolver.resolve!(provider_message_id: provider_id, status: new_status)

    message = Message.find_by(inbox_id: inbox.id, source_id: provider_id)
    return unless message

    error = Array(status_update[:errors]).first
    reason = [error[:code], [error[:title], error.dig(:error_data, :details)].compact_blank.uniq.join(" - ")].compact_blank.join(": ") if error
    MessageStatusUpdateService.new(message, new_status, reason).perform
  end
end
