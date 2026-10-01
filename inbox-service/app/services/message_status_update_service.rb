# Equivalent of Chatwoot's Messages::StatusUpdateService, flat-named per
# this service's Zeitwerk-avoidance convention (see RedisAlfred).
class MessageStatusUpdateService
  def initialize(message, status, external_error = nil)
    @message = message
    @status = status
    @external_error = external_error
  end

  def perform
    return false unless valid_status_transition?

    update_message_status
    # Delivery Reports feature -- the three webhook-status concerns
    # (TwilioWebhookProcessing#process_twilio_status!,
    # WhatsappWebhookProcessing#process_whatsapp_status!,
    # InfobipWebhookProcessing#process_infobip_status_update!) all funnel
    # through here to apply a provider's DLR/read-receipt, but none of
    # them published anything afterward -- the status column changed, but
    # an agent's open conversation never got a socket event telling it to
    # refetch, so a tick (sent -> delivered -> read) or a failure only
    # ever appeared after something else happened to trigger a refresh.
    # message_created already does this same publish on the create path
    # (see EventPublisher's own methods); this is that same event for an
    # update rather than a new message, reusing the frontend's existing
    # omni_details listener (use-conversation-list.ts), which already
    # invalidates and refetches this conversation's messages on ANY
    # message.updated event -- no frontend change needed for this to work.
    EventPublisher.message_updated(message)
    true
  end

  private

  attr_reader :message, :status, :external_error

  def update_message_status
    message.update!(
      status: status,
      external_error: (status == "failed" ? external_error : nil)
    )
  end

  def valid_status_transition?
    return false unless Message.statuses.key?(status.to_s)

    # Don't allow changing from "read" back to "delivered".
    return false if message.read? && status == "delivered"

    true
  end
end
