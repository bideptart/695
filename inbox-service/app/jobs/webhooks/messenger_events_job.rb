# Backgrounds Api::FacebookWebhookController#receive and
# Api::InstagramWebhookController#receive — both just hand each
# `messaging[]` entry off to MessengerWebhookProcessing's
# #process_messenger_webhook_event!, which does its own channel/inbox
# resolution from the event payload itself (no inbox needs to be
# resolved by the caller first, unlike Webhooks::WhatsappEventsJob/
# TelegramEventsJob below).
#
# `channel_class_name` is a String, not the Channel::FacebookPage /
# Channel::Instagram class itself — ActiveJob's argument serializer
# doesn't have a native encoding for a bare Class (only for
# GlobalID::Identification-including instances, i.e. records), so this
# passes the class NAME and `#constantize`s it back on arrival, same
# trick used by InfobipEventsJob below for the same reason.
#
# `event` is a plain Hash and Sidekiq round-trips job arguments through
# JSON, so whatever symbol-keyed Hash the controller enqueues with comes
# back here with STRING keys — every method in MessengerWebhookProcessing
# reads `event[:sender][:id]`-style symbol keys (dig chains included), so
# this re-symbolizes before calling in, rather than adding indifferent-
# access handling to that whole concern.
module Webhooks
  class MessengerEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers
    include MessengerWebhookProcessing

    # No retry_on/discard_on — matches the original inline behavior this
    # replaces (`safely { process_messenger_webhook_event!(...) }` inside
    # the controller action's per-event loop): a malformed/unsupported
    # single event is caught and logged by `safely` (from
    # InboundWebhookHelpers) and the job completes successfully either
    # way, so a bad event doesn't churn Sidekiq's retry queue forever.
    def perform(event, channel_class_name:, lookup_column:)
      safely do
        process_messenger_webhook_event!(event.deep_symbolize_keys, channel_class: channel_class_name.constantize,
                                                                      lookup_column: lookup_column.to_sym)
      end
    end
  end
end
