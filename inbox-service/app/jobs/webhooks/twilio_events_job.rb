# Backgrounds the message-creation step of BOTH
# Api::WebhooksController#twilio_receive (inbound message) and
# #twilio_status (delivery-status callback). Channel/Message resolution
# AND the X-Twilio-Signature HMAC check
# (TwilioSmsService.verify_signature?) stay synchronous in the
# controller for both actions, before this job is ever enqueued — see
# TwilioWebhookProcessing's header comment for why that verification
# can't be deferred: an unverified payload would sit on the queue as
# though it were trusted.
#
# Exactly one of the two keyword pairs is set per job — `channel:`+
# `params:` for an inbound message (mirrors #twilio_receive), or
# `message:`+`raw_status:` for a status callback (mirrors
# #twilio_status). Both `channel` and `message` are passed as the
# resolved AR record, not an id — ActiveJob serializes either via
# GlobalID automatically, and unlike WhatsappEventsJob/TelegramEventsJob
# there's no "silently skip a since-deleted record" concern to design
# around here: both were just proven to own a valid, signature-verified
# request a moment ago in the same request/enqueue cycle, so a
# deserialization failure here would itself be the anomaly worth raising
# on rather than swallowing.
#
# FIX (found while writing this job, not a behavior change on its own):
# TwilioWebhookProcessing#process_twilio_message!/#twilio_media_refs read
# `params` with BOTH symbol keys (`params[:From]`, `params[:Body]`,
# `params[:NumMedia]`) AND a dynamically-built STRING key
# (`params["MediaUrl#{i}"]`, `params["MediaContentType#{i}"]`) — that
# only works today because `request.request_parameters` (what the
# controller currently passes in) is an ActiveSupport::HashWithIndifferentAccess-like
# object where both forms resolve the same entry. A plain
# `.deep_symbolize_keys` (the fix every other job in this directory
# uses for its Sidekiq-JSON-round-tripped Hash arguments) would silently
# break the MediaUrl/MediaContentType lookups — `params["MediaUrl0"]`
# stops finding `params[:MediaUrl0]`. `.with_indifferent_access` instead,
# so both access styles keep working exactly as they did inline.
module Webhooks
  class TwilioEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers
    include TwilioWebhookProcessing

    # No retry_on/discard_on — see MessengerEventsJob's header comment.
    def perform(channel: nil, params: nil, message: nil, raw_status: nil, error_code: nil, error_message: nil)
      safely do
        if channel && params
          process_twilio_message!(channel, params.with_indifferent_access)
        elsif message && raw_status
          process_twilio_status!(message, raw_status, error_code: error_code, error_message: error_message)
        end
      end
    end
  end
end
