# Twilio inbound-processing logic — split out of the old monolithic
# Api::WebhooksController (same reason as WhatsappWebhookProcessing:
# needs to be `include`-able from both the controller and
# Webhooks::TwilioEventsJob).
#
# #twilio_channel_from_params stays included here (not just in the job)
# because it's also needed SYNCHRONOUSLY in the controller action,
# before enqueueing anything — Twilio's request signature is verified
# against the resolved channel's auth_token
# (TwilioSmsService.verify_signature?) before the payload is trusted at
# all, and that verification can't be deferred into a job without
# accepting unverified payloads onto the queue. See
# Api::WebhooksController#twilio_receive.
module TwilioWebhookProcessing
  private

  def twilio_channel_from_params(params)
    return Channel::TwilioSms.find_by(messaging_service_sid: params[:MessagingServiceSid]) if params[:MessagingServiceSid].present?

    Channel::TwilioSms.find_by(phone_number: params[:To].to_s.delete_prefix("whatsapp:"))
  end

  def process_twilio_message!(channel, params)
    from = params[:From].to_s.delete_prefix("whatsapp:")
    return if from.blank?

    inbox = Inbox.find_by(channel_id: channel.id, channel_type: "Channel::TwilioSms")
    return unless inbox

    conversation = find_or_create_conversation!(inbox, contact_uuid: from, source_id: from, identifier_type: :phone,
                                                        display_name: phone_display_name(from))
    
    text = params[:Body].to_s.strip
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
    end

    skip_reopen = TextCsatFlowService.active?(conversation)

    create_incoming_message!(conversation, content: params[:Body], sender_uuid: from,
                                            additional_attributes: { twilio_message_sid: params[:MessageSid] },
                                            external_refs: twilio_media_refs(params, channel),
                                            skip_reopen: skip_reopen)

    TextCsatFlowService.process!(conversation, text) if skip_reopen
  end

  def twilio_media_refs(params, channel)
    count = params[:NumMedia].to_i
    return [] if count.zero?

    (0...count).filter_map do |i|
      url = params["MediaUrl#{i}"]
      next if url.blank?

      mime = params["MediaContentType#{i}"]
      user, secret = channel.api_key_sid.present? ? [channel.api_key_sid, channel.api_key_secret] : [channel.account_sid, channel.auth_token]
      { file_type: FileTypeHelper.infer(mime), external_url: url, mime_type: mime, auth: { basic: [user, secret] } }
    end
  end

  # Chatwoot: Twilio::DeliveryStatusService, minus GSM-7 segment-billing
  # bookkeeping (scope decision). `undelivered` folds into our "failed"
  # status (no separate state for it in Message::STATUSES); anything
  # else Twilio can report (queued/sending/receiving/received) isn't one
  # of our four statuses and is silently ignored, same as
  # MessageStatusUpdateService.valid_status_transition? would do anyway.
  def process_twilio_status!(message, raw_status, error_code: nil, error_message: nil)
    new_status = %w[failed undelivered].include?(raw_status.to_s) ? "failed" : raw_status.to_s
    return unless Message.statuses.key?(new_status)

    reason = TwilioSmsService.format_error(error_code, error_message) if new_status == "failed" && (error_code.present? || error_message.present?)
    MessageStatusUpdateService.new(message, new_status, reason).perform
  end
end
