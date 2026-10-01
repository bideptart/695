# WhatsApp's (both Meta Cloud API and Infobip) 24-hour customer-service
# messaging window: an outgoing message can only be sent freely when the
# conversation has had an incoming (contact) message within the last 24
# hours; outside that window WhatsApp itself only accepts pre-approved
# template/HSM sends, which this build doesn't manage (see
# Channel::Whatsapp/Channel::WhatsappInfobip's header comments — no
# template component/HSM sync here). Rather than let a doomed send hit
# the provider and fail there, this is checked up front in
# Api::Conversations::MessagesController#deliver_to_channel! so the
# message is still recorded (never silently dropped) but marked failed
# immediately with an explanatory external_error, matching how provider
# send failures are already recorded via MessageStatusUpdateService.
#
# Every other channel type has no such window (Web Widget/Email/API/SMS/
# RCS/Facebook/Instagram/Telegram all allow agent replies at any time),
# so #can_reply? is unconditionally true for them.
class MessageWindowService
  WINDOWED_CHANNEL_TYPES = %w[Channel::Whatsapp Channel::WhatsappInfobip].freeze

  def initialize(conversation:)
    @conversation = conversation
  end

  def can_reply?
    return true unless windowed_channel?

    conversation.messages.incoming.where("messages.created_at > ?", 24.hours.ago).exists?
  end

  private

  attr_reader :conversation

  def windowed_channel?
    return true if WINDOWED_CHANNEL_TYPES.include?(conversation.inbox.channel_type)

    # Twilio WhatsApp shares the 24h customer-service window; Twilio SMS does not.
    channel = conversation.inbox.channel
    channel.is_a?(Channel::TwilioSms) && channel.whatsapp?
  end
end
