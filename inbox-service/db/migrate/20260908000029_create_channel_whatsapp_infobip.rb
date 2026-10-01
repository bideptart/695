# Trimmed from Floatchat-web-app's `channel_whatsapp_infobip` table.
# `account_id` -> `company_uuid`. Deliberately a separate table/model from
# `channel_whatsapp` (the Meta Cloud API channel) rather than a third
# `provider` value on it — Infobip is its own BSP with its own API base
# URL, API key, sender lifecycle (`status`/`quality_rating`/
# `messaging_tier`), and webhook payload shape, none of which fit
# `channel_whatsapp`'s Cloud-API-specific columns.
class CreateChannelWhatsappInfobip < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_whatsapp_infobip do |t|
      t.string :company_uuid, null: false
      t.string :phone_number, null: false
      t.string :infobip_sender_id
      t.string :infobip_base_url, null: false
      t.text :infobip_api_key, null: false
      t.string :status, null: false, default: "pending_signup"
      t.string :quality_rating
      t.string :messaging_tier
      t.string :rejection_reason
      t.timestamps
    end
    add_index :channel_whatsapp_infobip, :phone_number, unique: true
    add_index :channel_whatsapp_infobip, :company_uuid
  end
end
