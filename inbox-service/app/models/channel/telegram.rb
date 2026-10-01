# Trimmed from Floatchat-web-app's app/models/channel/telegram.rb.
# `account_id` -> `company_uuid`. The live `getMe` token check and the
# `setWebhook` registration that used to run in a `before_save` here now
# happen once, explicitly, in TelegramChannelSetupService — called by
# Api::InboxesController#create_channel! before this row is ever created,
# so an invalid bot token fails the request outright instead of silently
# saving a channel that will never receive a message (see that service's
# header comment for the full flow). `bot_name` is populated from the
# service's `getMe` result, not typed in by hand — see telegram-step.tsx.
# Still not ported: the Markdown->Telegram-HTML content conversion (kept
# as plain text for now; `TelegramBotApiService` is the place to add it
# back).
class Channel::Telegram < ApplicationRecord
  self.table_name = "channel_telegram"

  # Phase 7, task #1 — Reauthorizable (see its header comment). A
  # revoked/invalid bot_token is the same class of "provider rejected
  # our credential" failure as an expired OAuth token.
  include Reauthorizable

  encrypts :bot_token, deterministic: true

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true
  validates :bot_token, presence: true, uniqueness: true

  def name
    "Telegram"
  end

  def deliver_message!(message)
    TelegramBotApiService.new(channel: self).send_text!(message)
  end
end
