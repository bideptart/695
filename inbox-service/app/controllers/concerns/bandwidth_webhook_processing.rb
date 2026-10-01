# Bandwidth Messaging API v2 inbound-processing logic — split out of the
# old monolithic Api::WebhooksController (same reason as
# WhatsappWebhookProcessing: needs to be `include`-able from both the
# controller and Webhooks::SmsEventsJob).
module BandwidthWebhookProcessing
  private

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

    conversation = find_or_create_conversation!(inbox, contact_uuid: from, source_id: from, identifier_type: :phone,
                                                        display_name: phone_display_name(from))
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
end
