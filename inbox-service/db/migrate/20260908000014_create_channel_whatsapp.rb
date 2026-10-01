# Trimmed from Floatchat-web-app's `channel_whatsapp` table. `account_id`
# -> `company_uuid`. Only the `whatsapp_cloud` provider is kept — Chatwoot's
# `default` (360dialog) provider isn't relevant here since UCASS's Meta App
# credentials (plan §6a) are specifically for Meta's own WhatsApp Cloud
# API, not a BSP integration, so `provider_config` (jsonb) is flattened
# into explicit `phone_number_id`/`business_account_id`/`access_token`
# columns instead. `access_token` is Tier 2 (plan §6a): encrypted at rest,
# same mechanism as Channel::Email's imap/smtp passwords.
class CreateChannelWhatsapp < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_whatsapp do |t|
      t.string :company_uuid, null: false
      t.string :phone_number, null: false
      t.string :phone_number_id, null: false
      t.string :business_account_id, null: false
      t.text :access_token
      t.string :webhook_verify_token
      t.timestamps
    end
    add_index :channel_whatsapp, :phone_number, unique: true
    add_index :channel_whatsapp, :phone_number_id, unique: true
    add_index :channel_whatsapp, :company_uuid
  end
end
