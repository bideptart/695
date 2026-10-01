# New table, no Floatchat-web-app equivalent by this exact name — Chatwoot's
# real `channel_sms` table backs `Channel::Sms`, a generic/Bandwidth SMS
# channel (Twilio SMS is its own table/model, `Channel::TwilioSms`, added
# alongside this one). `account_id` -> `company_uuid`, same substitution as
# every other channel table. `provider_config` (jsonb) holds Bandwidth's
# `account_id`/`api_key`/`api_secret`/`application_id` rather than one
# column per credential — matches Chatwoot's own `channel_sms.provider_config`
# jsonb column, which already exists to support more than one non-Twilio SMS
# provider without a schema change per provider.
class CreateChannelSms < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_sms do |t|
      t.string :company_uuid, null: false
      t.string :phone_number, null: false
      t.string :provider, null: false, default: "default"
      t.jsonb :provider_config, null: false, default: {}
      t.timestamps
    end
    add_index :channel_sms, :phone_number, unique: true
    add_index :channel_sms, :company_uuid
  end
end
