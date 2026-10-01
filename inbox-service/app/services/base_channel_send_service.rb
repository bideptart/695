# Shared outbound-send template for the provider-calling *Service
# classes: WhatsappCloudApiService, TelegramBotApiService,
# FacebookMessengerService, InstagramMessengerService,
# BandwidthSmsService, TwilioSmsService, InfobipWhatsappService,
# InfobipRcsService. EmailSmtpService is deliberately NOT refactored
# onto this — see its own header comment for why (different
# constructor/entrypoint shape).
#
# Extracted (Phase 7, task #2) because every one of the eight services
# above independently duplicated the same three things:
#
#   1. A try/rescue around the actual provider HTTP call that records
#      the failure on the message via MessageStatusUpdateService rather
#      than letting it raise. (Api::Conversations::
#      MessagesController#deliver_to_channel! already wraps the whole
#      `channel.deliver_message!` call in its own rescue + log line, but
#      that alone never wrote a `status`/`external_error` onto the
#      message itself if a service's own code raised before reaching
#      its own handle_response! — e.g. the `raise ArgumentError` every
#      one of them does when the conversation has no contact_inbox to
#      deliver to. This base class's rescue now catches that class of
#      failure too, which the per-service code never did on its own.)
#   2. No check for `message.private?` or `message.message_type` before
#      sending. A real, latent bug found while extracting this:
#      Api::Conversations::MessagesController#create hardcodes
#      `message_type: :outgoing` regardless of the `private` flag an
#      agent can set on the very same request, and #deliver_to_channel!
#      calls `channel.deliver_message!` unconditionally — so a private/
#      internal note was pushed straight out to the provider for every
#      channel with an outbound send. Fixed in two places: this base
#      class's `#deliverable?` guard (for any channel refactored onto
#      it, and for any future direct caller of these service classes),
#      and — the actually-authoritative fix, since it covers
#      EmailSmtpService too — `#deliver_to_channel!` itself now skips
#      private messages before calling into any channel at all. See
#      that method's comment in messages_controller.rb.
#   3. No guard against a message_type this pipeline was never meant to
#      push (e.g. `activity`). Defensive — every current call site
#      (#create/#retry) only ever hands this an outgoing message anyway
#      — but costs nothing and protects a future caller that isn't as
#      careful.
#
# Subclasses keep their existing `def initialize(channel:)` and now
# implement a private `#send!(message)` (renamed from what used to be
# each subclass's own public `send_text!`) — the actual provider call
# plus that provider's own response/error-shape handling. That part
# genuinely differs enough per provider (Telegram's `{"ok": false}`
# shape, Twilio's `sid`, Infobip's
# `requestError.serviceException.text`, Meta's `error.message`, ...)
# that unifying it further wasn't worth the indirection — each
# subclass's own `handle_response!` stays put. `send_text!` itself is
# now this base class's template method; every existing caller
# (`Channel::Whatsapp#deliver_message!` etc.) still calls
# `XxxService.new(channel: self).send_text!(message)` — the *external*
# interface every channel model relies on is unchanged.
#
# Sidekiq wiring (background jobs) — `send_text!`'s only two callers in
# the whole codebase are Api::Conversations::MessagesController and
# MacroExecutionService's `deliver_to_channel!`, and both now go through
# MessageDeliveryJob instead of calling `channel.deliver_message!`
# inline (see that job's header comment for the full reasoning). That
# job wants Sidekiq to retry a TRANSIENT failure (a Faraday-level
# timeout/connection error — the request never got far enough to have a
# provider response at all) with backoff, but NOT retry something
# retrying can't fix (a 4xx-shaped provider response, already handled
# without raising by each subclass's own #handle_response! above; or the
# `raise ArgumentError` every #send! does for a missing contact_inbox).
# RETRYABLE_ERRORS below is exactly that first, narrower set — see the
# rescue order in #send_text!.
class BaseChannelSendService
  RETRYABLE_ERRORS = [Faraday::TimeoutError, Faraday::ConnectionFailed, Faraday::SSLError].freeze

  def initialize(channel:)
    @channel = channel
  end

  # @param message [Message] an outgoing Message to push to the provider.
  def send_text!(message)
    return unless deliverable?(message)

    send!(message)
  rescue *RETRYABLE_ERRORS
    # Re-raise unchanged rather than recording "failed" here — this is
    # the specific, narrow set of errors MessageDeliveryJob's retry_on
    # is meant to catch and retry with backoff. Recording a "failed"
    # status now, only to have a retry succeed a few seconds later,
    # would show the agent a false failure in between.
    raise
  rescue StandardError => e
    Rails.logger.error("inbox-api: #{self.class.name} outbound delivery failed for message #{message.id}: #{e.message}")
    MessageStatusUpdateService.new(message, "failed", e.message.to_s.truncate(500)).perform
  end

  private

  attr_reader :channel

  # Records a provider rejection where BOTH readers look: `external_error`
  # (column set by MessageStatusUpdateService / delivery-status webhooks)
  # and `additional_attributes["error"]`.
  def record_failure!(message, error)
    text = error.to_s.truncate(500)
    message.update!(
      status: "failed",
      external_error: text,
      additional_attributes: (message.additional_attributes || {}).merge("error" => text)
    )
  end

  # Subclasses implement this instead of the old public `send_text!`.
  def send!(_message)
    raise NotImplementedError, "#{self.class} must implement #send!"
  end

  def deliverable?(message)
    return false if message.private?
    return false unless %w[outgoing template].include?(message.message_type)

    true
  end
end
