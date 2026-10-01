# Backgrounds the one outbound step of the agent-reply path that
# actually talks to an external provider: `channel.deliver_message!`
# (each Phase 2/3 channel model's own thin wrapper around
# `XxxService.new(channel: self).send_text!(message)` — see
# BaseChannelSendService's header comment). Two call sites enqueue this,
# both already resolving `channel`/`message` and doing their own
# cheap/no-I/O guards synchronously first (see each one's own comment
# for exactly what it still checks before enqueueing):
#   - Api::Conversations::MessagesController#deliver_to_channel! —
#     message.private? guard, MessageWindowService#can_reply? (a
#     window-closed message needs "failed" set immediately, not after a
#     queue delay).
#   - MacroExecutionService#deliver_to_channel! — just the `private:`
#     guard (already skips the window check inline, see its own header
#     comment).
#
# `channel` and `message` are passed as the resolved AR records, not
# ids — ActiveJob serializes either via GlobalID automatically. Unlike
# the inbound Webhooks::*EventsJob classes (app/jobs/webhooks/*) there's
# no "silently skip a since-deleted record" design question here: both
# were just built/loaded a moment ago in the same request, so a
# deserialization failure would itself be the anomaly worth raising on.
#
# retry_on — unlike every inbound Webhooks::*EventsJob (none of which
# retry; see their shared header-comment reasoning), an outbound send is
# a single real provider HTTP call, not a best-effort batch item, and a
# transient network failure here is exactly the case Sidekiq
# retry-with-backoff exists for. Scoped to
# BaseChannelSendService::RETRYABLE_ERRORS specifically (Faraday
# transport-level errors — a timeout/connection failure before any
# provider response came back at all) rather than bare StandardError:
# BaseChannelSendService#send_text! already catches everything else
# (a 4xx-shaped provider response, an ArgumentError for a missing
# contact_inbox, ...) and records "failed" on the message itself,
# without raising — see that class's header comment for why only this
# narrower set is left to reach here.
#
# On final exhaustion (the `retry_on` block below), THIS job records the
# "failed" status — BaseChannelSendService deliberately does NOT for
# these specific errors (see its #send_text!), so a message doesn't show
# as failed while a retry is still pending, but it still needs to land
# somewhere once retries genuinely run out.
class MessageDeliveryJob < ApplicationJob
  queue_as :deliveries

  retry_on(*BaseChannelSendService::RETRYABLE_ERRORS, wait: :polynomially_longer, attempts: 5) do |job, error|
    _channel, message = job.arguments
    Rails.logger.error("inbox-api: MessageDeliveryJob outbound delivery failed for message #{message&.id} after #{job.executions} attempt(s): #{error.class}: #{error.message}")
    MessageStatusUpdateService.new(message, "failed", error.message.to_s.truncate(500)).perform if message
  end

  def perform(channel, message)
    channel.deliver_message!(message)
  end
end
