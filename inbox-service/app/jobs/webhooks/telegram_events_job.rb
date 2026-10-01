# Backgrounds Api::WebhooksController#telegram. Same `inbox_id`-not-
# `inbox` reasoning as Webhooks::WhatsappEventsJob's header comment — the
# controller still does the one cheap `Channel::Telegram.find_by!`/
# `Inbox.find_by!` lookup (the bot token IS the URL secret, so this
# lookup also doubles as auth) before enqueueing.
#
# Exactly one of `message:`/`edited_message:` is set, mirroring
# Api::WebhooksController#telegram's own `if params[:edited_message].present?`
# branch. `update_id:` is passed through explicitly for the same reason
# TelegramWebhookProcessing#process_telegram_message! takes it as an
# explicit keyword now instead of reading `params[:update_id]` directly
# (see that concern's header comment) — a job's `perform` has no
# `params` at all.
module Webhooks
  class TelegramEventsJob < ApplicationJob
    queue_as :webhooks

    include InboundWebhookHelpers
    include TelegramWebhookProcessing

    # No retry_on/discard_on — see MessengerEventsJob's header comment.
    def perform(inbox_id, message: nil, edited_message: nil, update_id: nil)
      inbox = Inbox.find_by(id: inbox_id)
      return unless inbox

      safely do
        if edited_message.present?
          process_telegram_edit!(inbox, edited_message.deep_symbolize_keys)
        elsif message.present?
          process_telegram_message!(inbox, message.deep_symbolize_keys, update_id: update_id)
        end
      end
    end
  end
end
