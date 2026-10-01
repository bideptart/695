# Backgrounds Api::WebhooksController#whatsapp_infobip and #rcs_infobip
# — both just hand each `results[]` entry off to
# InfobipWebhookProcessing#process_infobip_result!, which (like
# MessengerWebhookProcessing/BandwidthWebhookProcessing) resolves the
# channel/inbox itself from the entry's own `to` address, so no inbox
# needs to be resolved by the caller first.
#
# `channel_class_name` (String, `#constantize`d back) instead of the
# Channel::WhatsappInfobip / Channel::RcsInfobip class itself, and
# `result` re-symbolized after Sidekiq's JSON round-trip — same reasons
# as Webhooks::MessengerEventsJob's header comment (a bare Class isn't a
# type ActiveJob's argument serializer natively encodes, and
# InfobipWebhookProcessing reads symbol keys throughout:
# `result[:message]`, `result[:from]`, `result.dig(:status, :groupName)`,
# ...).
module Webhooks
  class InfobipEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers
    include InfobipWebhookProcessing

    # No retry_on/discard_on — see MessengerEventsJob's header comment.
    def perform(result, channel_class_name:, lookup_column:, digits_only:)
      safely do
        process_infobip_result!(result.deep_symbolize_keys, channel_class: channel_class_name.constantize,
                                                              lookup_column: lookup_column.to_sym, digits_only: digits_only)
      end
    end
  end
end
