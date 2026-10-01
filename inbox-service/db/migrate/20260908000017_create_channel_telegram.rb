# Trimmed from Floatchat-web-app's `channel_telegram` table. `account_id`
# -> `company_uuid`. `bot_token` is Tier 2 (plan §6a): encrypted at rest,
# *deterministic* (matching Chatwoot's own `encrypts :bot_token,
# deterministic: true`) so it can still be looked up by value (the
# inbound Telegram webhook URL embeds the bot token, see
# Api::WebhooksController#telegram) and carry a DB-level uniqueness
# constraint on the ciphertext.
class CreateChannelTelegram < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_telegram do |t|
      t.string :company_uuid, null: false
      t.string :bot_name
      t.text :bot_token, null: false
      t.timestamps
    end
    add_index :channel_telegram, :bot_token, unique: true
    add_index :channel_telegram, :company_uuid
  end
end
