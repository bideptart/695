# One recipient of one WhatsApp broadcast — ported from Floatchat-web-app's
# bc_whatsapp_recipients. `provider_message_id` is Meta's message id from the
# send response, indexed for delivery-report matching when the WhatsApp
# webhook starts feeding statuses back (same join the source app does).
#
# The (whatsapp_campaign_id, status) index is what the per-recipient claim
# UPDATE and the settlement "anything still pending?" count both lean on.
class CreateWhatsappCampaignRecipients < ActiveRecord::Migration[7.1]
  def change
    create_table :whatsapp_campaign_recipients do |t|
      t.string :company_uuid, null: false
      t.bigint :whatsapp_campaign_id, null: false
      t.string :number, null: false, limit: 20
      t.string :status, null: false, default: "pending", limit: 20
      t.string :provider_message_id, limit: 200
      t.string :error_message, limit: 500
      t.decimal :cost, precision: 10, scale: 4, null: false, default: 0
      t.datetime :sent_at
      t.datetime :failed_at
      t.timestamps
    end
    add_index :whatsapp_campaign_recipients, :company_uuid
    add_index :whatsapp_campaign_recipients, %i[whatsapp_campaign_id status]
    add_index :whatsapp_campaign_recipients, :provider_message_id
    add_foreign_key :whatsapp_campaign_recipients, :whatsapp_campaigns, column: :whatsapp_campaign_id
  end
end
