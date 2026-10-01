# Backgrounds Api::WebhooksController#sms (Bandwidth Messaging API v2).
# No inbox to resolve up front here, unlike WhatsappEventsJob/
# TelegramEventsJob — BandwidthWebhookProcessing#process_bandwidth_event!
# resolves the channel/inbox itself from the event's own `to` address
# (same self-contained shape as MessengerWebhookProcessing), so this job
# only needs the raw event.
#
# `event` is a plain Hash re-symbolized after Sidekiq's JSON round-trip
# (see MessengerEventsJob's header comment) — BandwidthWebhookProcessing
# reads symbol keys throughout (`event[:type]`, `msg[:to]`, `msg[:from]`,
# ...).
module Webhooks
  class SmsEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers
    include BandwidthWebhookProcessing

    # No retry_on/discard_on — see MessengerEventsJob's header comment.
    def perform(event)
      safely { process_bandwidth_event!(event.deep_symbolize_keys) }
    end
  end
end
