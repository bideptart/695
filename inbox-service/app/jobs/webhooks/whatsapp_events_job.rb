# Backgrounds Api::WebhooksController#whatsapp_receive. Unlike
# Webhooks::MessengerEventsJob, WhatsApp's per-message/per-status
# processing methods (WhatsappWebhookProcessing#process_whatsapp_message!/
# #process_whatsapp_status!) take an already-resolved `inbox`, not a
# channel_class + lookup_column to resolve one from — WhatsApp's payload
# nests `messages`/`statuses` one level under `value.metadata.phone_number_id`,
# resolved once per `entry[].changes[]` rather than per message, so the
# controller keeps doing that one cheap lookup (Channel::Whatsapp.find_by
# + Inbox.find_by, no external I/O) before enqueueing — see
# Api::WebhooksController#whatsapp_receive.
#
# Takes `inbox_id` (an Integer, trivially JSON-safe) rather than the
# `inbox` record itself. ActiveJob *would* serialize an AR object fine
# via GlobalID, but deserializing a GlobalID for a since-deleted record
# raises ActiveJob::DeserializationError -- everywhere else in this
# webhook stack treats a since-vanished channel/inbox as a silent no-op
# (`next unless channel`, `return unless inbox`, ...), so this resolves
# the id back to a record itself and follows that same tolerant pattern
# instead of letting a job blow up (and retry, and blow up again) over a
# channel someone disconnected in the few seconds between enqueue and
# perform.
#
# Exactly one of `message:`/`status:` is set per job, mirroring the two
# separate `safely { process_whatsapp_message!/status! }` loops this
# replaces. Both are plain Hashes that came back from Sidekiq's JSON
# round-trip with string keys; WhatsappWebhookProcessing's methods read
# symbol keys throughout (`wa_message[:from]`, `.dig(:text, :body)`,
# `status_update[:id]`, ...), so both get re-symbolized before the call.
module Webhooks
  class WhatsappEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers
    include WhatsappWebhookProcessing

    # No retry_on/discard_on — see MessengerEventsJob's header comment;
    # same reasoning applies (a malformed event is caught by `safely`
    # and logged, not re-raised, so it doesn't churn Sidekiq retries).
    def perform(inbox_id, message: nil, status: nil, contacts: nil)
      inbox = Inbox.find_by(id: inbox_id)
      return unless inbox

      safely do
        if message.present?
          process_whatsapp_message!(inbox, message.deep_symbolize_keys, contacts: Array(contacts).map(&:deep_symbolize_keys))
        elsif status.present?
          process_whatsapp_status!(inbox, status.deep_symbolize_keys)
        end
      end
    end
  end
end
